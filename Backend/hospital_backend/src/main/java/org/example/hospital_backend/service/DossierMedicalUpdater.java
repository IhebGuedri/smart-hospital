package org.example.hospital_backend.service;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.DossierUpdateRequest;
import org.example.hospital_backend.entity.DossierMedical;
import org.example.hospital_backend.entity.Patient;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

/** Écritures sur le dossier médical, partagées par la validation des rapports et l'édition directe du dossier. */
@Component
@RequiredArgsConstructor
public class DossierMedicalUpdater {

    private static final String[] PRESCRIPTION_FIELDS = {"medicament", "dosage", "posologie", "duree"};

    private final ObjectMapper objectMapper;

    /** Renvoie le dossier du patient, en le créant s'il n'existe pas (cascade via Patient). */
    public DossierMedical ensureDossier(Patient patient) {
        DossierMedical d = patient.getDossierMedical();
        if (d == null) {
            d = new DossierMedical();
            d.setDateCreation(LocalDate.now());
            patient.setDossierMedical(d);
        }
        return d;
    }

    /** Applique les champs non null de la requête. */
    public void apply(DossierMedical d, DossierUpdateRequest req) {
        if (req == null) return;
        if (req.groupeSanguin() != null) d.setGroupeSanguin(blankToNull(req.groupeSanguin()));
        if (req.allergies() != null) d.setAllergies(blankToNull(req.allergies()));
        if (req.antecedents() != null) d.setAntecedents(blankToNull(req.antecedents()));
        if (req.maladiesChroniques() != null) d.setMaladiesChroniques(blankToNull(req.maladiesChroniques()));
        if (req.traitementsEnCours() != null && !req.traitementsEnCours().isNull()) {
            d.setTraitementsEnCours(objectMapper.writeValueAsString(cleanTreatments(req.traitementsEnCours(), null, null, null)));
        }
        d.setDateMiseAJour(LocalDateTime.now());
    }

    /**
     * Remplace dans les traitements en cours les lignes issues de ce rapport par la nouvelle ordonnance
     * (re-valider un rapport ne duplique donc pas les médicaments).
     */
    public void replacePrescription(DossierMedical d, UUID rapportId, JsonNode prescription, String medecin, LocalDate date) {
        ArrayNode current = objectMapper.createArrayNode();
        JsonNode existing = parse(d.getTraitementsEnCours());
        if (existing != null && existing.isArray()) {
            for (JsonNode t : existing) {
                if (!(t.has("rapportId") && t.get("rapportId").asString().equals(String.valueOf(rapportId)))) {
                    current.add(t);
                }
            }
        }
        current.addAll(cleanTreatments(prescription, rapportId, medecin, date));
        d.setTraitementsEnCours(current.isEmpty() ? null : objectMapper.writeValueAsString(current));
        d.setDateMiseAJour(LocalDateTime.now());
    }

    /** Garde les lignes qui ont un nom de médicament ; normalise les champs en texte. */
    public ArrayNode cleanTreatments(JsonNode items, UUID rapportId, String medecin, LocalDate date) {
        ArrayNode out = objectMapper.createArrayNode();
        if (items == null || !items.isArray()) return out;
        for (JsonNode it : items) {
            if (it == null || !it.isObject()) continue;
            String med = text(it, "medicament");
            if (med == null) continue;
            ObjectNode o = objectMapper.createObjectNode();
            for (String f : PRESCRIPTION_FIELDS) {
                String v = text(it, f);
                if (v != null) o.put(f, v);
            }
            // Métadonnées : celles passées en paramètre, sinon celles déjà présentes (édition directe).
            putMeta(o, "rapportId", rapportId != null ? rapportId.toString() : text(it, "rapportId"));
            putMeta(o, "medecin", medecin != null ? medecin : text(it, "medecin"));
            putMeta(o, "date", date != null ? date.toString() : text(it, "date"));
            out.add(o);
        }
        return out;
    }

    public JsonNode parse(String json) {
        if (json == null || json.isBlank()) return null;
        try {
            return objectMapper.readTree(json);
        } catch (RuntimeException e) {
            return objectMapper.getNodeFactory().textNode(json);
        }
    }

    private static void putMeta(ObjectNode o, String k, String v) {
        if (v != null && !v.isBlank()) o.put(k, v);
    }

    private static String text(JsonNode n, String field) {
        JsonNode v = n.get(field);
        if (v == null || v.isNull()) return null;
        String s = v.asString().trim();
        return s.isEmpty() ? null : s;
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
