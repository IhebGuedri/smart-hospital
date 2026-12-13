package org.example.hospital_backend.dto;

import java.time.LocalDate;
import java.util.UUID;

public record AgendaItemDto(
        UUID id,
        String type, // "RENDEZ_VOUS", "INDISPONIBILITE", "REUNION", "GARDE"
        LocalDate date,
        String heureDebut,
        String heureFin,
        String statut, // "CONFIRME", "EN_ATTENTE", "URGENCE_IA", "INDISPONIBLE", "ANNULE"
        String titre,
        String motif,
        String lieuExamen,
        UUID rendezVousId,
        UUID indisponibiliteId,
        UUID patientId,
        String patientNom,
        String dossierNumero,
        String patientAge,
        String bloodGroup,
        String allergy,
        String patientPhoto,
        Integer scoreGrace,
        String pulse,
        String bp,
        String spo2,
        UUID rapportId,       // rapport médical lié au rendez-vous, s'il existe
        String rapportStatut  // "BROUILLON_IA" | "VALIDE" | null
) {}
