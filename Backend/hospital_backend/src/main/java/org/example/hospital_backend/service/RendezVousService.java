package org.example.hospital_backend.service;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.CreneauResponse;
import org.example.hospital_backend.dto.CreateRendezVousRequest;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class RendezVousService {

    private final RendezVousRepository rendezVousRepository;
    private final IndisponibiliteRepository indisponibiliteRepository;
    private final CreneauRepository creneauRepository;
    private final DoctorRepository doctorRepository;
    private final PatientRepository patientRepository;
    private final EmploiService emploiService;

    @Transactional
    public CreneauResponse createRendezVous(CreateRendezVousRequest req) {
        if (req.doctorId() == null) {
            throw new IllegalArgumentException("L'identifiant du médecin est obligatoire.");
        }
        Doctor doctor = doctorRepository.findById(req.doctorId())
                .orElseThrow(() -> new IllegalArgumentException("Médecin introuvable avec l'ID: " + req.doctorId()));

        LocalDate date = req.date() != null ? req.date() : LocalDate.now();
        LocalTime heureDebut = req.heureDebut() != null ? req.heureDebut() : LocalTime.of(9, 0);
        LocalTime heureFin = req.heureFin() != null ? req.heureFin() : heureDebut.plusMinutes(30);

        if (heureFin.isBefore(heureDebut)) {
            throw new IllegalArgumentException("L'heure de fin doit être postérieure à l'heure de début.");
        }

        // 1. Conflict check against doctor unavailabilities
        List<Indisponibilite> indispoConflicts = indisponibiliteRepository.findOverlappingIndisponibilites(doctor.getId(), date, heureDebut, heureFin);
        if (!indispoConflicts.isEmpty()) {
            throw new IllegalStateException("Le médecin est indisponible sur ce créneau (congé, réunion ou indisponibilité enregistrée).");
        }

        // 2. Conflict check against existing active patient appointments
        List<RendezVous> rdvConflicts = rendezVousRepository.findOverlappingRendezVous(doctor.getId(), date, heureDebut, heureFin);
        if (!rdvConflicts.isEmpty()) {
            throw new IllegalStateException("Le médecin a déjà un rendez-vous patient sur ce créneau (" + heureDebut + " - " + heureFin + ").");
        }

        // Also check creneaux in Emploi if present
        List<Creneau> conflicts = creneauRepository.findOverlappingCreneaux(doctor.getId(), date, heureDebut, heureFin);
        if (!conflicts.isEmpty()) {
            throw new IllegalStateException("Le créneau est déjà occupé dans l'emploi du temps.");
        }

        Patient patient = null;
        if (req.patientId() != null) {
            patient = patientRepository.findById(req.patientId()).orElse(null);
        }

        StatutCreneau statut = req.statut() != null ? req.statut() : StatutCreneau.EN_ATTENTE;
        String lieuExamen = req.lieuExamen() != null && !req.lieuExamen().isBlank() ? req.lieuExamen().trim() : null;
        String motif = req.motif() != null && !req.motif().isBlank() ? req.motif() : "Consultation médicale";
        String patientNom = req.patientNom() != null ? req.patientNom() : (patient != null ? patient.getName() : "Patient");

        // 1. Create and persist RendezVous
        RendezVous rdv = RendezVous.builder()
                .doctor(doctor)
                .patient(patient)
                .date(date.atTime(heureDebut))
                .dateRendezVous(date)
                .heureDebut(heureDebut)
                .heureFin(heureFin)
                .statut(statut.name())
                .motif(motif)
                .lieuExamen(lieuExamen)
                .patientNom(patientNom)
                // Pas de valeurs inventées : seulement ce qui est saisi (le dossier réel est lié via le patient)
                .dossierNumero(blankToNull(req.dossierNumero()))
                .scoreGrace(req.scoreGrace())
                .pulse(blankToNull(req.pulse()))
                .bp(blankToNull(req.bp()))
                .spo2(blankToNull(req.spo2()))
                .build();

        RendezVous savedRdv = rendezVousRepository.save(rdv);

        // 2. Automatically insert corresponding slot in that doctor's Emploi
        Emploi emploi = emploiService.getOrCreateEmploi(req.doctorId());
        Creneau creneau = Creneau.builder()
                .emploi(emploi)
                .date(date)
                .heureDebut(heureDebut)
                .heureFin(heureFin)
                .type(TypeCreneau.RENDEZ_VOUS)
                .statut(statut)
                .titre(patientNom)
                .motif(motif)
                .lieuExamen(lieuExamen)
                .rendezVous(savedRdv)
                .patient(patient)
                .patientNom(patientNom)
                .patientAge(blankToNull(req.patientAge()) != null ? req.patientAge().trim()
                        : patient != null && patient.getDateNaissance() != null
                        ? java.time.Period.between(patient.getDateNaissance(), LocalDate.now()).getYears() + " ans"
                        : patient != null && patient.getAge() > 0 ? patient.getAge() + " ans" : null)
                .dossierNumero(savedRdv.getDossierNumero())
                .bloodGroup(blankToNull(req.bloodGroup()))
                .allergy(blankToNull(req.allergy()))
                .patientPhoto(blankToNull(req.patientPhoto()))
                .scoreGrace(req.scoreGrace())
                .pulse(savedRdv.getPulse())
                .bp(savedRdv.getBp())
                .spo2(savedRdv.getSpo2())
                .build();

        Creneau savedCreneau = creneauRepository.save(creneau);

        return emploiService.mapToCreneauResponse(savedCreneau);
    }

    @Transactional
    public CreneauResponse updateRendezVousStatut(UUID rendezVousId, StatutCreneau statut) {
        RendezVous rdv = rendezVousRepository.findById(rendezVousId)
                .orElseThrow(() -> new IllegalArgumentException("Rendez-vous introuvable avec l'ID: " + rendezVousId));

        rdv.setStatut(statut.name());
        rendezVousRepository.save(rdv);

        return creneauRepository.findAll().stream()
                .filter(c -> c.getRendezVous() != null && c.getRendezVous().getId().equals(rendezVousId))
                .findFirst()
                .map(c -> {
                    c.setStatut(statut);
                    Creneau saved = creneauRepository.save(c);
                    return emploiService.mapToCreneauResponse(saved);
                })
                .orElse(null);
    }

    @Transactional
    public void cancelRendezVous(UUID rendezVousId) {
        RendezVous rdv = rendezVousRepository.findById(rendezVousId)
                .orElseThrow(() -> new IllegalArgumentException("Rendez-vous introuvable avec l'ID: " + rendezVousId));

        rdv.annuler();
        rendezVousRepository.save(rdv);

        creneauRepository.findAll().stream()
                .filter(c -> c.getRendezVous() != null && c.getRendezVous().getId().equals(rendezVousId))
                .findFirst()
                .ifPresent(creneauRepository::delete);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
