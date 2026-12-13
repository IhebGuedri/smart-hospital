package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.Indisponibilite;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

public interface IndisponibiliteRepository extends JpaRepository<Indisponibilite, UUID> {

    @Query("SELECT i FROM Indisponibilite i WHERE i.doctor.id = :doctorId AND i.date BETWEEN :startDate AND :endDate ORDER BY i.date ASC, i.heureDebut ASC")
    List<Indisponibilite> findDoctorIndisponibilitesBetween(
            @Param("doctorId") UUID doctorId,
            @Param("startDate") LocalDate startDate,
            @Param("endDate") LocalDate endDate
    );

    @Query("SELECT i FROM Indisponibilite i WHERE i.doctor.id = :doctorId AND i.date = :date AND i.heureDebut < :heureFin AND i.heureFin > :heureDebut")
    List<Indisponibilite> findOverlappingIndisponibilites(
            @Param("doctorId") UUID doctorId,
            @Param("date") LocalDate date,
            @Param("heureDebut") LocalTime heureDebut,
            @Param("heureFin") LocalTime heureFin
    );

    List<Indisponibilite> findByDoctorId(UUID doctorId);
}
