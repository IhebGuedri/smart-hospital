package org.example.hospital_backend.dto;

import java.time.LocalDate;
import java.time.LocalTime;

public record CreateIndisponibiliteRequest(
        LocalDate date,
        LocalDate startDate,
        LocalDate endDate,
        LocalTime heureDebut,
        LocalTime heureFin,
        LocalTime startTime,
        LocalTime endTime,
        String motif,
        String reason,
        String titre,
        String lieuExamen,
        Boolean journeeEntiere,
        String recurrence
) {
    public LocalDate getEffectiveDate() {
        if (date != null) return date;
        if (startDate != null) return startDate;
        return LocalDate.now();
    }

    public LocalTime getEffectiveStart() {
        if (heureDebut != null) return heureDebut;
        if (startTime != null) return startTime;
        if (Boolean.TRUE.equals(journeeEntiere)) return LocalTime.of(8, 0);
        return LocalTime.of(8, 0);
    }

    public LocalTime getEffectiveEnd() {
        if (heureFin != null) return heureFin;
        if (endTime != null) return endTime;
        if (Boolean.TRUE.equals(journeeEntiere)) return LocalTime.of(18, 0);
        return LocalTime.of(18, 0);
    }

    public String getEffectiveMotif() {
        if (motif != null && !motif.isBlank()) return motif;
        if (reason != null && !reason.isBlank()) return reason;
        return "Indisponibilité";
    }
}
