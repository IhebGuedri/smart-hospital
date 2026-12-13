package org.example.hospital_backend.dto;


import org.example.hospital_backend.entity.Speciality;

public record DoctorRegisterRequest(
        String nom,
        String email,
        int age,
        String password,
        Speciality specialite,
        String telephonePoste,
        String matricule
) {
    public DoctorRegisterRequest(String nom, String email, int age, String password, Speciality specialite, String telephonePoste) {
        this(nom, email, age, password, specialite, telephonePoste, null);
    }

    public DoctorRegisterRequest(String nom, String email, int age, String password, Speciality specialite) {
        this(nom, email, age, password, specialite, null, null);
    }
}