package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.OrientationSuggeree;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface OrientationSuggereeRepository extends JpaRepository<OrientationSuggeree, UUID> {
}
