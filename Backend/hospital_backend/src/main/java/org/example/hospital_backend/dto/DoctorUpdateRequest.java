package org.example.hospital_backend.dto;

import org.example.hospital_backend.entity.Speciality;

public record DoctorUpdateRequest(
        String nom,
        String email,
        Integer age,
        Speciality specialite,
        String telephonePoste
) {}
