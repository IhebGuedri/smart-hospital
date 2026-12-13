package org.example.hospital_backend.dto;

import java.time.LocalDate;
import java.util.UUID;

public record IndisponibiliteResponse(
        UUID id,
        UUID doctorId,
        LocalDate date,
        String heureDebut,
        String heureFin,
        String motif,
        String titre,
        String lieuExamen,
        boolean journeeEntiere
) {}
