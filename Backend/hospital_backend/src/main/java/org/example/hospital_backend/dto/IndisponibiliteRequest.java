package org.example.hospital_backend.dto;

import org.example.hospital_backend.entity.TypeCreneau;

import java.time.LocalDate;
import java.time.LocalTime;

public record IndisponibiliteRequest(
        LocalDate startDate,
        LocalDate endDate,
        LocalTime startTime,
        LocalTime endTime,
        String reason,
        String titre,
        String recurrence, // "none", "daily", "weekly"
        TypeCreneau type,
        String lieuExamen
) {}
