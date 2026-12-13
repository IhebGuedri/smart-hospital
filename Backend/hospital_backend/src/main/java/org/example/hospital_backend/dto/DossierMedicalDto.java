package org.example.hospital_backend.dto;

import tools.jackson.databind.JsonNode;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

/** Dossier médical complet (vue patient ou médecin ; les notes privées du médecin ne sont pas envoyées au patient). */
public record DossierMedicalDto(
        UUID dossierId,
        RapportDto.PatientInfo patient,
        String groupeSanguin,
        String allergies,
        String antecedents,
        String maladiesChroniques,
        JsonNode traitementsEnCours,
        LocalDate dateCreation,
        LocalDateTime dateMiseAJour,
        List<HistoriqueItemDto> consultations,
        /** Rapports IA encore à valider (vue médecin uniquement, sinon vide). */
        List<RapportEnAttente> rapportsEnAttente
) {
    public record RapportEnAttente(UUID rapportId, UUID rendezVousId, LocalDate date, String heureDebut,
                                   String medecinNom, String specialite, String urgence) {}
}
