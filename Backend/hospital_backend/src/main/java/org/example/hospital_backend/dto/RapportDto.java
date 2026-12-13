package org.example.hospital_backend.dto;

import tools.jackson.databind.JsonNode;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

public record RapportDto(
        UUID id,
        UUID rendezVousId,
        LocalDate dateRendezVous,
        String heureDebut,
        UUID sessionChatId,
        String statut,
        String resume,
        JsonNode symptomes,
        JsonNode maladiesProbables,
        String sourceDiagnostic,
        String urgence,
        String specialite,
        String langue,
        String canal,
        String transcription,
        JsonNode questionsReponses,
        LocalDate dateGeneration,
        String maladieConfirmee,
        String decisionMedecin,
        JsonNode prescription,
        String resumeMedecin,
        String notesMedecin,
        LocalDateTime dateValidation,
        UUID valideParId,
        String valideParNom,
        PatientInfo patient
) {
    public record PatientInfo(
            UUID id,
            String nom,
            String prenom,
            String nomFamille,
            String cin,
            LocalDate dateNaissance,
            Integer age,
            String telephone
    ) {}
}
