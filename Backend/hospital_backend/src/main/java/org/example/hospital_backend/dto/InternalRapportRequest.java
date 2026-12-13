package org.example.hospital_backend.dto;

import tools.jackson.databind.JsonNode;

import java.util.UUID;

/** Corps de POST /internal/rapports envoyé par le service IA (FastAPI). */
public record InternalRapportRequest(
        UUID rendezVousId,
        String resume,
        JsonNode symptomes,
        JsonNode maladiesProbables,
        String sourceDiagnostic,
        String urgence,
        String specialite,
        String langue,
        String canal,
        String transcription,
        /** [{question, reponse}] en français : questions de mediassist et réponses du patient. */
        JsonNode questionsReponses
) {}
