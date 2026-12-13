package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.Personnel;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.UUID;

public interface PersonnelRepository extends JpaRepository<Personnel, UUID> {

    Optional<Personnel> findByEmail(String email);
    boolean existsByEmail(String email);
}
