package org.example.hospital_backend.dto;


import java.util.UUID;

public record UserResponse(UUID id, String name, String role) {}
