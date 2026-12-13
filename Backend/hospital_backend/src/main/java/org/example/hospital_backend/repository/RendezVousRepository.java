package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.RendezVous;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

public interface RendezVousRepository extends JpaRepository<RendezVous, UUID> {
    List<RendezVous> findByDoctorId(UUID doctorId);
    List<RendezVous> findByPatientId(UUID patientId);

    boolean existsByDoctorIdAndPatientId(UUID doctorId, UUID patientId);

    List<RendezVous> findByDoctorIdAndPatientIsNotNull(UUID doctorId);

    @Query("SELECT r FROM RendezVous r WHERE r.doctor.id = :doctorId AND r.dateRendezVous BETWEEN :startDate AND :endDate ORDER BY r.dateRendezVous ASC, r.heureDebut ASC")
    List<RendezVous> findDoctorRendezVousBetween(
            @Param("doctorId") UUID doctorId,
            @Param("startDate") LocalDate startDate,
            @Param("endDate") LocalDate endDate
    );

    @Query("SELECT r FROM RendezVous r WHERE r.doctor.id = :doctorId AND r.dateRendezVous = :date AND r.heureDebut < :heureFin AND r.heureFin > :heureDebut AND (r.statut IS NULL OR r.statut != 'ANNULE')")
    List<RendezVous> findOverlappingRendezVous(
            @Param("doctorId") UUID doctorId,
            @Param("date") LocalDate date,
            @Param("heureDebut") LocalTime heureDebut,
            @Param("heureFin") LocalTime heureFin
    );
}
