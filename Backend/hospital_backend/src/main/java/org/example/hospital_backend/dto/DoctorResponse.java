package org.example.hospital_backend.dto;

import org.example.hospital_backend.entity.Role;
import org.example.hospital_backend.entity.Speciality;

import java.util.UUID;

public record DoctorResponse(
        UUID id,
        String name,
        String email,
        int age,
        Role role,
        Speciality speciality,
        String telephonePoste,
        String matricule
) {
    public DoctorResponse(UUID id, String name, String email, int age, Role role, Speciality speciality, String telephonePoste) {
        this(id, name, email, age, role, speciality, telephonePoste, null);
    }

    public DoctorResponse(UUID id, String name, String email, int age, Role role, Speciality speciality) {
        this(id, name, email, age, role, speciality, null, null);
    }
}
