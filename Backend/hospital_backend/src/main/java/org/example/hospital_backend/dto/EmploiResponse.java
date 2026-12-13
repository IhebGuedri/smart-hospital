package org.example.hospital_backend.dto;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record EmploiResponse(
        UUID id,
        UUID doctorId,
        String doctorNom,
        String specialite,
        LocalDate startDate,
        LocalDate endDate,
        List<CreneauResponse> creneaux,
        long totalCreneaux,
        long confirmeCount,
        long enAttenteCount,
        long urgenceIaCount,
        long indisponibleCount,
        int tauxOccupation
) {}
