package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.Doctor;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional; // <-- Importez Optional
import java.util.UUID;

public interface DoctorRepository extends JpaRepository<Doctor, UUID> {
    Optional<Doctor> findByEmail(String userEmail);
    Optional<Doctor> findByMatricule(String matricule);
    boolean existsByMatricule(String matricule);
}