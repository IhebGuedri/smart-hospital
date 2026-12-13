package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.Creneau;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

public interface CreneauRepository extends JpaRepository<Creneau, UUID> {

    @Query("SELECT c FROM Creneau c WHERE c.emploi.doctor.id = :doctorId AND c.date BETWEEN :startDate AND :endDate ORDER BY c.date ASC, c.heureDebut ASC")
    List<Creneau> findDoctorCreneauxBetween(
            @Param("doctorId") UUID doctorId,
            @Param("startDate") LocalDate startDate,
            @Param("endDate") LocalDate endDate
    );

    @Query("SELECT c FROM Creneau c WHERE c.emploi.id = :emploiId AND c.date BETWEEN :startDate AND :endDate ORDER BY c.date ASC, c.heureDebut ASC")
    List<Creneau> findByEmploiIdAndDateBetween(
            @Param("emploiId") UUID emploiId,
            @Param("startDate") LocalDate startDate,
            @Param("endDate") LocalDate endDate
    );

    @Query("SELECT c FROM Creneau c WHERE c.emploi.doctor.id = :doctorId AND c.date = :date AND c.heureDebut < :heureFin AND c.heureFin > :heureDebut")
    List<Creneau> findOverlappingCreneaux(
            @Param("doctorId") UUID doctorId,
            @Param("date") LocalDate date,
            @Param("heureDebut") LocalTime heureDebut,
            @Param("heureFin") LocalTime heureFin
    );

    @Query("SELECT c FROM Creneau c WHERE c.emploi.doctor.id = :doctorId AND c.date = :date AND c.heureDebut < :heureFin AND c.heureFin > :heureDebut AND (:excludeId IS NULL OR c.id != :excludeId)")
    List<Creneau> findOverlappingCreneauxExcluding(
            @Param("doctorId") UUID doctorId,
            @Param("date") LocalDate date,
            @Param("heureDebut") LocalTime heureDebut,
            @Param("heureFin") LocalTime heureFin,
            @Param("excludeId") UUID excludeId
    );

    void deleteByRendezVousId(UUID rendezVousId);
}
