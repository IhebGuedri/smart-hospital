package org.example.hospital_backend.service;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.*;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.DoctorRepository;
import org.example.hospital_backend.repository.PatientRepository;
import org.example.hospital_backend.repository.RendezVousRepository;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.Period;
import java.time.format.DateTimeFormatter;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class PatientService {

    private static final DateTimeFormatter HHMM = DateTimeFormatter.ofPattern("HH:mm");

    private final PatientRepository patientRepository;
    private final DoctorRepository doctorRepository;
    private final RendezVousRepository rendezVousRepository;
    private final RendezVousService rendezVousService;
    private final JWTService jwtService;

    /** Connexion par CIN scannée ; crée le patient s'il n'existe pas encore. */
    @Transactional
    public PatientAuthResponse authenticateByCin(CinAuthRequest req) {
        String cin = normalizeCin(req.cin());
        boolean created = false;
        Patient patient = patientRepository.findByCin(cin).orElse(null);
        if (patient == null) {
            if (isBlank(req.nom()) && isBlank(req.prenom())) {
                throw new IllegalArgumentException("Nom et prénom requis pour créer le dossier patient.");
            }
            patient = new Patient();
            patient.setCin(cin);
            patient.setRole(Role.PATIENT);
            created = true;
        }
        // Les champs relus par le patient complètent ou corrigent le dossier.
        if (!isBlank(req.prenom())) patient.setPrenom(req.prenom().trim());
        if (!isBlank(req.nom())) patient.setNomFamille(req.nom().trim());
        if (!isBlank(req.lieuNaissance())) patient.setLieuNaissance(req.lieuNaissance().trim());
        if (!isBlank(req.filiation())) patient.setFiliation(req.filiation().trim());
        if (!isBlank(req.telephone())) patient.setTelephone(req.telephone().trim());
        String sexe = normalizeSexe(req.sexe());
        if (sexe != null) patient.setSexe(sexe);
        else if (patient.getSexe() == null) patient.setSexe(inferSexe(patient.getFiliation()));
        if (req.dateNaissance() != null) {
            if (req.dateNaissance().isAfter(LocalDate.now())) {
                throw new IllegalArgumentException("Date de naissance invalide.");
            }
            patient.setDateNaissance(req.dateNaissance());
            patient.setAge(Period.between(req.dateNaissance(), LocalDate.now()).getYears());
        }
        String fullName = (nz(patient.getPrenom()) + " " + nz(patient.getNomFamille())).trim();
        if (!fullName.isEmpty()) patient.setName(fullName);
        if (patient.getName() == null) patient.setName("Patient " + cin);

        Patient saved = patientRepository.save(patient);
        String token = jwtService.generateToken(saved.getCin(), Role.PATIENT);
        return new PatientAuthResponse(token, Role.PATIENT.name(), saved.getId(), saved.getName(), created);
    }

    public Patient currentPatient(String cin) {
        return patientRepository.findByCin(cin)
                .orElseThrow(() -> new BadCredentialsException("Patient introuvable pour ce jeton."));
    }

    public PatientProfileResponse profile(String cin) {
        Patient p = currentPatient(cin);
        return new PatientProfileResponse(p.getId(), p.getName(), p.getPrenom(), p.getNomFamille(), p.getCin(),
                p.getDateNaissance(), p.getAge(), p.getLieuNaissance(), p.getFiliation(), p.getTelephone(),
                p.getSexe() != null ? p.getSexe() : inferSexe(p.getFiliation()));
    }

    /** "M"/"F" (accepte aussi homme/femme, male/female, H). */
    static String normalizeSexe(String s) {
        if (s == null) return null;
        String v = s.trim().toUpperCase(Locale.ROOT);
        if (v.isEmpty()) return null;
        if (v.equals("M") || v.equals("H") || v.startsWith("MAS") || v.startsWith("HOM") || v.equals("MALE")) return "M";
        if (v.equals("F") || v.startsWith("FEM") || v.equals("FEMALE")) return "F";
        return null;
    }

    /** Filiation de la CIN tunisienne : « بنت … » / « bent » = fille de -> F ; « بن … » / « ben » = fils de -> M. */
    static String inferSexe(String filiation) {
        if (filiation == null || filiation.isBlank()) return null;
        String f = " " + filiation.trim().toLowerCase(Locale.ROOT).replaceAll("[\\s,.-]+", " ") + " ";
        if (f.contains("بنت") || f.matches(".* (bent|bint|fille) .*")) return "F";
        if (f.matches(".*(^| )بن( |$).*") || f.matches(".* (ben|bin|ibn|fils) .*")) return "M";
        return null;
    }

    public List<DoctorResponse> doctors(String speciality) {
        Speciality spec = null;
        if (!isBlank(speciality)) {
            try {
                spec = Speciality.valueOf(speciality.trim().toUpperCase(Locale.ROOT));
            } catch (IllegalArgumentException e) {
                throw new IllegalArgumentException("Spécialité inconnue : " + speciality);
            }
        }
        final Speciality wanted = spec;
        // Ni email ni matricule exposés au patient.
        return doctorRepository.findAll().stream()
                .filter(d -> wanted == null || d.getSpeciality() == wanted)
                .sorted(Comparator.comparing(Doctor::getName, Comparator.nullsLast(String::compareTo)))
                .map(d -> new DoctorResponse(d.getId(), d.getName(), null, d.getAge(), d.getRole(), d.getSpeciality(), d.getTelephonePoste(), null))
                .toList();
    }

    @Transactional
    public PatientRendezVousResponse book(String cin, PatientBookingRequest req) {
        Patient patient = currentPatient(cin);
        if (req.doctorId() == null || req.date() == null || req.heureDebut() == null) {
            throw new IllegalArgumentException("Médecin, date et heure sont obligatoires.");
        }
        if (req.date().atTime(req.heureDebut()).isBefore(LocalDateTime.now())) {
            throw new IllegalArgumentException("Impossible de réserver un créneau passé.");
        }
        boolean urgent = "ELEVEE".equalsIgnoreCase(nz(req.urgence()));
        LocalTime fin = req.heureDebut().plusMinutes(DisponibiliteService.SLOT_MINUTES);
        CreneauResponse c = rendezVousService.createRendezVous(new CreateRendezVousRequest(
                req.doctorId(), patient.getId(), patient.getName(), req.date(), req.heureDebut(), fin,
                isBlank(req.motif()) ? "Consultation (orientation assistant IA)" : req.motif(),
                null,
                urgent ? StatutCreneau.URGENCE_IA : StatutCreneau.EN_ATTENTE,
                null,
                patient.getAge() > 0 ? patient.getAge() + " ans" : null,
                "Non renseigné", "Non renseignée",
                "", // pas de photo : la valeur par défaut (URL de 298 caractères) dépasse varchar(255)
                null, null, null, null));
        return rendezVousRepository.findById(c.rendezVousId()).map(this::toResponse).orElseThrow();
    }

    @Transactional(readOnly = true)
    public List<PatientRendezVousResponse> myRendezVous(String cin) {
        Patient patient = currentPatient(cin);
        return rendezVousRepository.findByPatientId(patient.getId()).stream()
                .sorted(Comparator.comparing(RendezVous::getDateRendezVous, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(RendezVous::getHeureDebut, Comparator.nullsLast(Comparator.naturalOrder())))
                .map(this::toResponse)
                .toList();
    }

    @Transactional
    public void cancel(String cin, UUID rendezVousId) {
        Patient patient = currentPatient(cin);
        RendezVous rdv = rendezVousRepository.findById(rendezVousId)
                .orElseThrow(() -> new IllegalArgumentException("Rendez-vous introuvable."));
        if (rdv.getPatient() == null || !rdv.getPatient().getId().equals(patient.getId())) {
            throw new IllegalArgumentException("Ce rendez-vous ne vous appartient pas.");
        }
        rendezVousService.cancelRendezVous(rendezVousId);
    }

    private PatientRendezVousResponse toResponse(RendezVous r) {
        Doctor d = r.getDoctor();
        return new PatientRendezVousResponse(
                r.getId(),
                d != null ? d.getId() : null,
                d != null ? d.getName() : null,
                d != null && d.getSpeciality() != null ? d.getSpeciality().name() : null,
                r.getDateRendezVous(),
                r.getHeureDebut() != null ? r.getHeureDebut().format(HHMM) : null,
                r.getHeureFin() != null ? r.getHeureFin().format(HHMM) : null,
                r.getStatut(),
                r.getMotif(),
                r.getLieuExamen());
    }

    private static String normalizeCin(String cin) {
        String digits = cin == null ? "" : cin.replaceAll("\\D", "");
        if (digits.length() != 8) {
            throw new IllegalArgumentException("Le numéro de CIN doit contenir 8 chiffres.");
        }
        return digits;
    }

    private static boolean isBlank(String s) { return s == null || s.isBlank(); }
    private static String nz(String s) { return s == null ? "" : s; }
}
