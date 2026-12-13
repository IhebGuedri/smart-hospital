package org.example.hospital_backend.dto;

import org.example.hospital_backend.entity.StatutCreneau;

public record UpdateStatutRequest(
        StatutCreneau statut
) {}
