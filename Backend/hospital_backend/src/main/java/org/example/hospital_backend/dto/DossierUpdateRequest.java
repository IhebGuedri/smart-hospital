package org.example.hospital_backend.dto;

import tools.jackson.databind.JsonNode;

/** Mise à jour du dossier médical par le médecin. Un champ null n'est pas modifié. */
public record DossierUpdateRequest(
        String groupeSanguin,
        String allergies,
        String antecedents,
        String maladiesChroniques,
        /** Remplace la liste des traitements en cours : [{medicament, dosage, posologie, duree, ...}]. */
        JsonNode traitementsEnCours
) {}
