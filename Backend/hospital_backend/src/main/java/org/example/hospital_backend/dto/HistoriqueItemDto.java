package org.example.hospital_backend.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import tools.jackson.databind.JsonNode;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

/**
 * Entrée de l'historique validé d'un patient. notesMedecin est null (et omis) pour la vue patient.
 * maladiesProbables + sourceDiagnostic permettent de comparer la prédiction IA au diagnostic réel
 * (decisionMedecin = CONFIRME_IA | MODIFIE).
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record HistoriqueItemDto(
        UUID rapportId,
        UUID rendezVousId,
        LocalDate date,
        LocalDateTime dateValidation,
        String maladieConfirmee,
        String medecinNom,
        String specialite,
        String resumeMedecin,
        JsonNode symptomes,
        JsonNode maladiesProbables,
        String sourceDiagnostic,
        String notesMedecin,
        String decisionMedecin,
        JsonNode prescription
) {}
