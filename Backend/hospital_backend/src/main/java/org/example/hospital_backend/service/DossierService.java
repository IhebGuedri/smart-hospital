package org.example.hospital_backend.service;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.DossierMedicalDto;
import org.example.hospital_backend.dto.DossierUpdateRequest;
import org.example.hospital_backend.dto.PatientSummaryDto;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.PatientRepository;
import org.example.hospital_backend.repository.RapportMedicalRepository;
import org.example.hospital_backend.repository.RendezVousRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Dossier médical : lecture par le patient (sans notes privées) et par ses médecins,
 * mise à jour par un médecin qui a (ou a eu) un rendez-vous avec le patient.
 */
@Service
@RequiredArgsConstructor
public class DossierService {

    private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");

    private final PatientRepository patientRepository;
    private final RendezVousRepository rendezVousRepository;
    private final RapportMedicalRepository rapportRepository;
    private final RapportService rapportService;
    private final DossierMedicalUpdater updater;

    @Transactional(readOnly = true)
    public DossierMedicalDto forPatient(UUID patientId) {
        return toDto(patient(patientId), false);
    }

    @Transactional(readOnly = true)
    public DossierMedicalDto forDoctor(UUID patientId, Doctor doctor) {
        Patient p = patient(patientId);
        checkAccess(doctor, p);
        return toDto(p, true);
    }

    @Transactional
    public DossierMedicalDto update(UUID patientId, Doctor doctor, DossierUpdateRequest req) {
        Patient p = patient(patientId);
        checkAccess(doctor, p);
        updater.apply(updater.ensureDossier(p), req);
        patientRepository.save(p);
        return toDto(p, true);
    }

    /** Patients ayant au moins un rendez-vous avec ce médecin (plus récent d'abord). */
    @Transactional(readOnly = true)
    public List<PatientSummaryDto> patientsOf(Doctor doctor) {
        LocalDate today = LocalDate.now();
        Map<UUID, List<RendezVous>> byPatient = new LinkedHashMap<>();
        for (RendezVous r : rendezVousRepository.findByDoctorIdAndPatientIsNotNull(doctor.getId())) {
            byPatient.computeIfAbsent(r.getPatient().getId(), k -> new ArrayList<>()).add(r);
        }
        List<PatientSummaryDto> out = new ArrayList<>();
        for (List<RendezVous> rdvs : byPatient.values()) {
            Patient p = rdvs.get(0).getPatient();
            LocalDate dernier = null, prochain = null;
            for (RendezVous r : rdvs) {
                if ("ANNULE".equals(r.getStatut())) continue;
                LocalDate d = RapportService.dateOf(r);
                if (d == null) continue;
                if (d.isBefore(today)) { if (dernier == null || d.isAfter(dernier)) dernier = d; }
                else if (prochain == null || d.isBefore(prochain)) prochain = d;
            }
            long enAttente = rapportRepository.findByPatientIdAndStatut(p.getId(), StatutRapport.BROUILLON_IA).stream()
                    .filter(r -> r.getRendezVous() != null && r.getRendezVous().getDoctor() != null
                            && doctor.getId().equals(r.getRendezVous().getDoctor().getId()))
                    .count();
            out.add(new PatientSummaryDto(p.getId(), p.getName(), p.getCin(), p.getAge(), dernier, prochain, enAttente));
        }
        out.sort(Comparator.comparing((PatientSummaryDto s) -> s.prochainRendezVous() != null ? s.prochainRendezVous()
                        : s.dernierRendezVous() != null ? s.dernierRendezVous() : LocalDate.MIN).reversed());
        return out;
    }

    // ------------------------------------------------------------------ helpers

    private Patient patient(UUID id) {
        return patientRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Patient introuvable : " + id));
    }

    private void checkAccess(Doctor doctor, Patient p) {
        if (!rendezVousRepository.existsByDoctorIdAndPatientId(doctor.getId(), p.getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Ce patient n'a aucun rendez-vous avec vous : dossier non accessible.");
        }
    }

    private DossierMedicalDto toDto(Patient p, boolean doctorView) {
        DossierMedical d = p.getDossierMedical();
        List<DossierMedicalDto.RapportEnAttente> pending = !doctorView ? List.of()
                : rapportRepository.findByPatientIdAndStatut(p.getId(), StatutRapport.BROUILLON_IA).stream()
                .filter(r -> r.getRendezVous() != null)
                .map(r -> {
                    RendezVous rdv = r.getRendezVous();
                    Doctor doc = rdv.getDoctor();
                    return new DossierMedicalDto.RapportEnAttente(r.getId(), rdv.getId(), RapportService.dateOf(rdv),
                            rdv.getHeureDebut() != null ? rdv.getHeureDebut().format(HH_MM) : null,
                            doc != null ? doc.getName() : null,
                            doc != null && doc.getSpeciality() != null ? doc.getSpeciality().name() : r.getSpecialite(),
                            r.getUrgence());
                })
                .sorted(Comparator.comparing(DossierMedicalDto.RapportEnAttente::date,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();
        return new DossierMedicalDto(
                d != null ? d.getId() : null,
                RapportService.patientInfo(p),
                d != null ? d.getGroupeSanguin() : null,
                d != null ? d.getAllergies() : null,
                d != null ? d.getAntecedents() : null,
                d != null ? d.getMaladiesChroniques() : null,
                d != null ? updater.parse(d.getTraitementsEnCours()) : null,
                d != null ? d.getDateCreation() : null,
                d != null ? d.getDateMiseAJour() : null,
                rapportService.historique(p.getId(), doctorView),
                pending
        );
    }
}
