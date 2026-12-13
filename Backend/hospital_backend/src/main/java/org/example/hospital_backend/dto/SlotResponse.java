package org.example.hospital_backend.dto;

import java.time.LocalDate;
import java.util.UUID;

/** Créneau libre dans l'emploi du temps d'un médecin. */
public record SlotResponse(UUID doctorId, String doctorNom, String speciality, LocalDate date, String heureDebut, String heureFin) {}
