package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.Symptome;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface SymptomeRepository extends JpaRepository<Symptome, UUID> {
}
