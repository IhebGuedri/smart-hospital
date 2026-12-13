package org.example.hospital_backend.dto;

import org.example.hospital_backend.entity.StatutCreneau;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.UUID;

public record CreateRendezVousRequest(
        UUID doctorId,
        UUID patientId,
        String patientNom,
        LocalDate date,
        LocalTime heureDebut,
        LocalTime heureFin,
        String motif,
        String lieuExamen,
        StatutCreneau statut,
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
