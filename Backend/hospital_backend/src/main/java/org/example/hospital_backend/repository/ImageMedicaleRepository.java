package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.ImageMedicale;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface ImageMedicaleRepository extends JpaRepository<ImageMedicale, UUID> {
}
