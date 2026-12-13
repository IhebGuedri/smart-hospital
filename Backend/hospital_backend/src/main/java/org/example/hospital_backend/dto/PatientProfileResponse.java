package org.example.hospital_backend.dto;

import java.time.LocalDate;
import java.util.UUID;

public record PatientProfileResponse(
        UUID id,
        String nom,
        String prenom,
        String nomFamille,
        String cin,
        LocalDate dateNaissance,
        int age,
        String lieuNaissance,
        String filiation,
        String telephone,
        String sexe          // "M" | "F" | null
) {}
