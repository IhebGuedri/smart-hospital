package org.example.hospital_backend.dto;

import java.time.LocalDate;

public record PatientRegisterRequest(String nom, int age, LocalDate dateNaissance, String cin) {}

