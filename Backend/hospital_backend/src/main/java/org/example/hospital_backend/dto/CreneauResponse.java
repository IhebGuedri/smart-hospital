package org.example.hospital_backend.dto;

import org.example.hospital_backend.entity.StatutCreneau;
import org.example.hospital_backend.entity.TypeCreneau;

import java.time.LocalDate;
import java.util.UUID;

public record CreneauResponse(
        UUID id,
        UUID emploiId,
        UUID doctorId,
        LocalDate date,
        String heureDebut,
        String heureFin,
        TypeCreneau type,
        StatutCreneau statut,
        String titre,
        String motif,
        String lieuExamen,
        UUID rendezVousId,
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
        String spo2
) {}
