package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.DossierMedical;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface DossierMedicalRepository extends JpaRepository<DossierMedical, UUID> {
}
