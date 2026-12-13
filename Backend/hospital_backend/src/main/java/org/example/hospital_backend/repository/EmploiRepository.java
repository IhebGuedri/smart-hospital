package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.Emploi;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;
import java.util.UUID;

public interface EmploiRepository extends JpaRepository<Emploi, UUID> {
    Optional<Emploi> findByDoctorId(UUID doctorId);

    @Query("SELECT e FROM Emploi e WHERE e.doctor.email = :email")
    Optional<Emploi> findByDoctorEmail(@Param("email") String email);
}
