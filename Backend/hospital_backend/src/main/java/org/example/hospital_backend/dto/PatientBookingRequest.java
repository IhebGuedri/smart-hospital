package org.example.hospital_backend.dto;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.UUID;

/**
 * Réservation faite par le patient connecté (ou par l'agent IA en son nom).
 * urgence : FAIBLE | MOYENNE | ELEVEE (ELEVEE => statut URGENCE_IA dans l'agenda du médecin).
 */
public record PatientBookingRequest(
        UUID doctorId,
        LocalDate date,
        LocalTime heureDebut,
        String motif,
        String urgence
) {}
