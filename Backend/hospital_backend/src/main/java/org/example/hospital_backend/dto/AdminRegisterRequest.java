package org.example.hospital_backend.dto;

public record AdminRegisterRequest(String name, int age, String email, String password) {}