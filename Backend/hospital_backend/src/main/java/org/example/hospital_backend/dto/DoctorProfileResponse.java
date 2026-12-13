package org.example.hospital_backend.dto;

import org.example.hospital_backend.entity.Role;
import org.example.hospital_backend.entity.Speciality;

import java.util.UUID;

public record DoctorProfileResponse(
        UUID id,
        String nom,
        int age,
        String email,
        Role role,
        Speciality specialite,
        String cin
) {
    public DoctorProfileResponse(String nom, int age, String email, Role role, Speciality specialite) {
        this(null, nom, age, email, role, specialite, null);
    }
}
