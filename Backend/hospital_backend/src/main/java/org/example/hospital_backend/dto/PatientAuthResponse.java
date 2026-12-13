package org.example.hospital_backend.dto;

import java.util.UUID;

public record PatientAuthResponse(String token, String role, UUID patientId, String nom, boolean created) {}
