package org.example.hospital_backend.dto;

import tools.jackson.databind.JsonNode;

/**
 * Corps de PUT /medecins/me/rendez-vous/{id}/rapport.
 * <ul>
 *   <li>decision : CONFIRME_IA | MODIFIE (optionnel : déduit en comparant maladieConfirmee aux prédictions)</li>
 *   <li>prescription : [{medicament, dosage, posologie, duree}] (optionnel), ajoutée aux traitements du dossier</li>
 *   <li>dossier : mise à jour du dossier médical (optionnel, champs null = inchangés)</li>
 * </ul>
 */
public record ValiderRapportRequest(
        String maladieConfirmee,
        String resumeMedecin,
        String notesMedecin,
        JsonNode symptomes,
        String decision,
        JsonNode prescription,
        DossierUpdateRequest dossier
) {
    public ValiderRapportRequest(String maladieConfirmee, String resumeMedecin, String notesMedecin, JsonNode symptomes) {
        this(maladieConfirmee, resumeMedecin, notesMedecin, symptomes, null, null, null);
    }
}
