package org.example.hospital_backend.dto;

import java.time.LocalDate;
import java.util.UUID;

/** Ligne de la liste « Mes patients » du médecin. */
public record PatientSummaryDto(
        UUID id,
        String nom,
        String cin,
        int age,
        LocalDate dernierRendezVous,
        LocalDate prochainRendezVous,
        long rapportsEnAttente
) {}
