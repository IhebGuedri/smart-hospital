package org.example.hospital_backend.dto;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record DoctorAgendaResponse(
        UUID doctorId,
        String doctorNom,
        String specialite,
        LocalDate startDate,
        LocalDate endDate,
        List<AgendaItemDto> items,
        List<AgendaItemDto> creneaux,
        long totalCreneaux,
        long confirmeCount,
        long enAttenteCount,
        long urgenceIaCount,
        long indisponibleCount,
        int tauxOccupation
) {
    public DoctorAgendaResponse(
            UUID doctorId,
            String doctorNom,
            String specialite,
            LocalDate startDate,
            LocalDate endDate,
            List<AgendaItemDto> items,
            long totalCreneaux,
            long confirmeCount,
            long enAttenteCount,
            long urgenceIaCount,
            long indisponibleCount,
            int tauxOccupation
    ) {
        this(doctorId, doctorNom, specialite, startDate, endDate, items, items, totalCreneaux, confirmeCount, enAttenteCount, urgenceIaCount, indisponibleCount, tauxOccupation);
    }
}
