package org.example.hospital_backend.service;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.HistoriqueItemDto;
import org.example.hospital_backend.dto.InternalRapportRequest;
import org.example.hospital_backend.dto.RapportDto;
import org.example.hospital_backend.dto.ValiderRapportRequest;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.PatientRepository;
import org.example.hospital_backend.repository.RapportMedicalRepository;
import org.example.hospital_backend.repository.RendezVousRepository;
import org.example.hospital_backend.repository.SessionChatRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/** Rapports médicaux : brouillon écrit par l'IA, validation par le médecin, historique du patient. */
@Service
@RequiredArgsConstructor
public class RapportService {

    private static final DateTimeFormatter TIME_FORMATTER = DateTimeFormatter.ofPattern("HH:mm");

    private final RapportMedicalRepository rapportRepository;
    private final RendezVousRepository rendezVousRepository;
    private final SessionChatRepository sessionChatRepository;
    private final PatientRepository patientRepository;
    private final ObjectMapper objectMapper;
    private final DossierMedicalUpdater dossierUpdater;

    /** Mode test : permet de valider un rapport avant l'heure du rendez-vous (VALIDATION_AVANT_RDV=true). */
    @org.springframework.beans.factory.annotation.Value("${app.validation-avant-rdv:false}")
    private boolean validationAvantRdv;

    // ------------------------------------------------------------------ IA (interne)

    /** Crée (ou met à jour, idempotent par rendez-vous) le brouillon IA. Renvoie l'id du rapport. */
    @Transactional
    public UUID upsertFromAi(InternalRapportRequest req) {
        if (req == null || req.rendezVousId() == null) {
            throw new IllegalArgumentException("rendezVousId est obligatoire.");
        }
        RendezVous rdv = rendezVousRepository.findById(req.rendezVousId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Rendez-vous introuvable : " + req.rendezVousId()));
        Patient patient = rdv.getPatient();
        if (patient == null) {
            throw new IllegalArgumentException("Ce rendez-vous n'est lié à aucun patient.");
        }

        RapportMedical rapport = rapportRepository.findByRendezVousId(rdv.getId()).orElse(null);
        boolean created = rapport == null;
        if (created) {
            rapport = new RapportMedical();
            rapport.setRendezVous(rdv);
            rapport.setPatient(patient);
            rapport.setStatut(StatutRapport.BROUILLON_IA);
        }

        // Champs IA : toujours rafraîchis par l'IA ; les champs médecin ne sont jamais touchés ici.
        rapport.setResume(req.resume());
        rapport.setSymptomes(toJson(req.symptomes()));
        rapport.setMaladiesProbables(toJson(req.maladiesProbables()));
        rapport.setSourceDiagnostic(req.sourceDiagnostic());
        rapport.setUrgence(req.urgence());
        rapport.setSpecialite(req.specialite());
        rapport.setLangue(req.langue());
        rapport.setCanal(req.canal());
        rapport.setTranscription(req.transcription());
        rapport.setQuestionsReponses(toJson(req.questionsReponses()));

        SessionChat session = rapport.getSessionChat();
        if (session == null) {
            session = new SessionChat();
            session.setPatient(patient);
            session.cloturer();
            session.setRapportMedical(rapport);
            rapport.setSessionChat(session);
            rapport = rapportRepository.save(rapport);
            sessionChatRepository.save(session);
        } else {
            rapport = rapportRepository.save(rapport);
        }
        return rapport.getId();
    }

    // ------------------------------------------------------------------ Médecin

    @Transactional(readOnly = true)
    public RapportDto getForDoctor(UUID rendezVousId, UUID doctorId) {
        RendezVous rdv = rdvOwnedBy(rendezVousId, doctorId);
        RapportMedical r = rapportRepository.findByRendezVousId(rdv.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Aucun rapport pour ce rendez-vous."));
        return toDto(r);
    }

    @Transactional
    public RapportDto validate(UUID rendezVousId, Doctor doctor, ValiderRapportRequest req) {
        RendezVous rdv = rdvOwnedBy(rendezVousId, doctor.getId());
        RapportMedical r = rapportRepository.findByRendezVousId(rdv.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Aucun rapport pour ce rendez-vous."));

        LocalDateTime debut = startOf(rdv);
        if (!validationAvantRdv && debut != null && debut.isAfter(LocalDateTime.now())) {
            throw new IllegalStateException("La consultation n'a pas encore eu lieu : le rapport ne peut pas être validé.");
        }
        if (req == null || req.maladieConfirmee() == null || req.maladieConfirmee().isBlank()) {
            throw new IllegalArgumentException("maladieConfirmee est obligatoire.");
        }

        r.setMaladieConfirmee(req.maladieConfirmee().trim());
        r.setResumeMedecin(req.resumeMedecin());
        r.setNotesMedecin(req.notesMedecin());
        if (req.symptomes() != null && !req.symptomes().isNull()) {
            r.setSymptomes(toJson(req.symptomes()));
        }
        r.setDecisionMedecin(decision(req.decision(), r.getMaladieConfirmee(), parse(r.getMaladiesProbables())));
        JsonNode prescription = dossierUpdater.cleanTreatments(req.prescription(), null, null, null);
        r.setPrescription(prescription.isEmpty() ? null : toJson(prescription));
        r.setStatut(StatutRapport.VALIDE);
        r.setDateValidation(LocalDateTime.now());
        r.setValidePar(doctor);

        // Mise à jour du dossier médical : informations de fond + médicaments prescrits.
        Patient patient = r.getPatient() != null ? r.getPatient() : rdv.getPatient();
        if (patient != null) {
            DossierMedical dossier = dossierUpdater.ensureDossier(patient);
            dossierUpdater.apply(dossier, req.dossier());
            dossierUpdater.replacePrescription(dossier, r.getId(), prescription, doctor.getName(), dateOf(rdv));
        }

        if (!"ANNULE".equals(rdv.getStatut())) {
            rdv.confirmer(); // StatutCreneau n'a pas de valeur "TERMINE" : la consultation est CONFIRME.
        }
        return toDto(rapportRepository.save(r));
    }

    @Transactional(readOnly = true)
    public List<HistoriqueItemDto> historiqueForDoctor(UUID patientId) {
        if (!patientRepository.existsById(patientId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Patient introuvable : " + patientId);
        }
        return historique(patientId, true);
    }

    // ------------------------------------------------------------------ Patient

    @Transactional(readOnly = true)
    public List<HistoriqueItemDto> historiqueForPatient(UUID patientId) {
        return historique(patientId, false);
    }

    // ------------------------------------------------------------------ helpers

    /** CONFIRME_IA si le médecin retient une des maladies prédites, MODIFIE sinon (sauf choix explicite). */
    static String decision(String requested, String maladieConfirmee, JsonNode predites) {
        if (requested != null) {
            String d = requested.trim().toUpperCase();
            if (d.equals("CONFIRME_IA") || d.equals("MODIFIE")) return d;
        }
        if (predites != null && predites.isArray() && maladieConfirmee != null) {
            String m = normalize(maladieConfirmee);
            for (JsonNode p : predites) {
                String nom = p.isObject() ? (p.has("nom") ? p.get("nom").asString() : null) : p.asString();
                if (nom != null && normalize(nom).equals(m)) return "CONFIRME_IA";
            }
        }
        return "MODIFIE";
    }

    private static String normalize(String s) {
        return java.text.Normalizer.normalize(s.trim().toLowerCase(), java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "");
    }

    List<HistoriqueItemDto> historique(UUID patientId, boolean withNotes) {
        return rapportRepository
                .findByPatientIdAndStatutOrderByDateValidationDesc(patientId, StatutRapport.VALIDE)
                .stream()
                .map(r -> {
                    RendezVous rdv = r.getRendezVous();
                    Doctor doc = r.getValidePar() != null ? r.getValidePar() : (rdv != null ? rdv.getDoctor() : null);
                    LocalDate date = rdv != null ? dateOf(rdv) : null;
                    if (date == null && r.getDateValidation() != null) date = r.getDateValidation().toLocalDate();
                    String specialite = doc != null && doc.getSpeciality() != null
                            ? doc.getSpeciality().name() : r.getSpecialite();
                    return new HistoriqueItemDto(
                            r.getId(),
                            rdv != null ? rdv.getId() : null,
                            date,
                            r.getDateValidation(),
                            r.getMaladieConfirmee(),
                            doc != null ? doc.getName() : null,
                            specialite,
                            r.getResumeMedecin(),
                            parse(r.getSymptomes()),
                            parse(r.getMaladiesProbables()),
                            r.getSourceDiagnostic(),
                            withNotes ? r.getNotesMedecin() : null,
                            r.getDecisionMedecin(),
                            parse(r.getPrescription())
                    );
                })
                .toList();
    }

    private RendezVous rdvOwnedBy(UUID rendezVousId, UUID doctorId) {
        RendezVous rdv = rendezVousRepository.findById(rendezVousId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Rendez-vous introuvable : " + rendezVousId));
        if (rdv.getDoctor() == null || !Objects.equals(rdv.getDoctor().getId(), doctorId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Ce rendez-vous appartient à un autre médecin.");
        }
        return rdv;
    }

    static LocalDate dateOf(RendezVous rdv) {
        if (rdv.getDateRendezVous() != null) return rdv.getDateRendezVous();
        return rdv.getDate() != null ? rdv.getDate().toLocalDate() : null;
    }

    private static LocalDateTime startOf(RendezVous rdv) {
        LocalDate d = dateOf(rdv);
        if (d == null) return null;
        LocalTime t = rdv.getHeureDebut() != null ? rdv.getHeureDebut()
                : (rdv.getDate() != null ? rdv.getDate().toLocalTime() : LocalTime.MIN);
        return LocalDateTime.of(d, t);
    }

    static RapportDto.PatientInfo patientInfo(Patient p) {
        return p == null ? null : new RapportDto.PatientInfo(
                p.getId(), p.getName(), p.getPrenom(), p.getNomFamille(), p.getCin(),
                p.getDateNaissance(), p.getAge(), p.getTelephone());
    }

    private RapportDto toDto(RapportMedical r) {
        RendezVous rdv = r.getRendezVous();
        Patient p = r.getPatient() != null ? r.getPatient() : (rdv != null ? rdv.getPatient() : null);
        RapportDto.PatientInfo info = patientInfo(p);
        Doctor v = r.getValidePar();
        return new RapportDto(
                r.getId(),
                rdv != null ? rdv.getId() : null,
                rdv != null ? dateOf(rdv) : null,
                rdv != null && rdv.getHeureDebut() != null ? rdv.getHeureDebut().format(TIME_FORMATTER) : null,
                r.getSessionChat() != null ? r.getSessionChat().getId() : null,
                r.getStatut() != null ? r.getStatut().name() : null,
                r.getResume(),
                parse(r.getSymptomes()),
                parse(r.getMaladiesProbables()),
                r.getSourceDiagnostic(),
                r.getUrgence(),
                r.getSpecialite(),
                r.getLangue(),
                r.getCanal(),
                r.getTranscription(),
                parse(r.getQuestionsReponses()),
                r.getDateGeneration(),
                r.getMaladieConfirmee(),
                r.getDecisionMedecin(),
                parse(r.getPrescription()),
                r.getResumeMedecin(),
                r.getNotesMedecin(),
                r.getDateValidation(),
                v != null ? v.getId() : null,
                v != null ? v.getName() : null,
                info
        );
    }

    private String toJson(JsonNode node) {
        if (node == null || node.isNull() || node.isMissingNode()) return null;
        return objectMapper.writeValueAsString(node);
    }

    /** Parse une colonne JSON ; une valeur non JSON est renvoyée telle quelle (chaîne). */
    private JsonNode parse(String json) {
        if (json == null || json.isBlank()) return null;
        try {
            return objectMapper.readTree(json);
        } catch (RuntimeException e) {
            return objectMapper.getNodeFactory().textNode(json);
        }
    }
}
