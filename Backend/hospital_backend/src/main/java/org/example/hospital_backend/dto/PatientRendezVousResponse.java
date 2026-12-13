package org.example.hospital_backend.dto;

import java.time.LocalDate;
import java.util.UUID;

public record PatientRendezVousResponse(
        UUID id,
        UUID doctorId,
        String doctorNom,
        String speciality,
        LocalDate date,
        String heureDebut,
        String heureFin,
        String statut,
        String motif,
        String lieuExamen
) {}
