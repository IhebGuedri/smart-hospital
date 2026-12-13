package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.RapportMedical;
import org.example.hospital_backend.entity.StatutRapport;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface RapportMedicalRepository extends JpaRepository<RapportMedical, UUID> {
    Optional<RapportMedical> findByRendezVousId(UUID rendezVousId);

    List<RapportMedical> findByRendezVousIdIn(Collection<UUID> rendezVousIds);

    List<RapportMedical> findByPatientIdAndStatutOrderByDateValidationDesc(UUID patientId, StatutRapport statut);

    List<RapportMedical> findByPatientIdAndStatut(UUID patientId, StatutRapport statut);
}
