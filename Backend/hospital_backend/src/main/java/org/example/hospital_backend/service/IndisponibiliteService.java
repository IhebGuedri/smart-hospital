package org.example.hospital_backend.service;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.AgendaItemDto;
import org.example.hospital_backend.dto.CreateIndisponibiliteRequest;
import org.example.hospital_backend.dto.DoctorAgendaResponse;
import org.example.hospital_backend.dto.IndisponibiliteResponse;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class IndisponibiliteService {

    private final IndisponibiliteRepository indisponibiliteRepository;
    private final RendezVousRepository rendezVousRepository;
    private final DoctorRepository doctorRepository;
    private final CreneauRepository creneauRepository;
    private final EmploiRepository emploiRepository;
    private final RapportMedicalRepository rapportMedicalRepository;

    /** Remplit une semaine vide avec des patients fictifs (démo). Désactivé par défaut : DEMO_AGENDA=true. */
    @org.springframework.beans.factory.annotation.Value("${app.demo-agenda:false}")
    private boolean demoAgenda;

    private static final DateTimeFormatter TIME_FORMATTER = DateTimeFormatter.ofPattern("HH:mm");
    private static final String DEFAULT_PHOTO = "https://lh3.googleusercontent.com/aida-public/AB6AXuCA6L6YO50a9sDzyWAFDyk4SQnUK9ZckBJxzzdF2U7jzQQjxwqMVRIEsAmLfxL-4IkQLg_urZ9INazvO2pOATgvI0xOonY_i363DDJjvXWFeOZX8Rf2YiYn8EY1WetaEoyXcE8X0XcTCGBeVmO4KnDSjGu4T4NUqgYoW_Kk1SDOgNRGRWsrjyausjZF9gARHo4yBC1MjbULIEIDhdXxZrkixWD22MJhdf034RuEWrLrNNKNLHci84HM";

    @Transactional
    public List<IndisponibiliteResponse> addIndisponibilite(UUID doctorId, CreateIndisponibiliteRequest req) {
        Doctor doctor = doctorRepository.findById(doctorId)
                .orElseThrow(() -> new IllegalArgumentException("Médecin introuvable avec l'ID: " + doctorId));

        LocalDate startDate = req.getEffectiveDate();
        LocalDate endDate = req.endDate() != null ? req.endDate() : startDate;
        LocalTime startTime = req.getEffectiveStart();
        LocalTime endTime = req.getEffectiveEnd();

        if (endTime.isBefore(startTime)) {
            throw new IllegalArgumentException("L'heure de fin doit être postérieure à l'heure de début.");
        }

        List<LocalDate> targetDates = new ArrayList<>();
        String recurrence = req.recurrence() != null ? req.recurrence().toLowerCase() : "none";

        if ("daily".equals(recurrence)) {
            LocalDate cur = startDate;
            while (!cur.isAfter(endDate)) {
                if (cur.getDayOfWeek() != DayOfWeek.SATURDAY && cur.getDayOfWeek() != DayOfWeek.SUNDAY) {
                    targetDates.add(cur);
                }
                cur = cur.plusDays(1);
            }
        } else if ("weekly".equals(recurrence)) {
            LocalDate cur = startDate;
            while (!cur.isAfter(endDate)) {
                targetDates.add(cur);
                cur = cur.plusWeeks(1);
            }
        } else {
            targetDates.add(startDate);
        }

        // Conflict checks across all target dates
        for (LocalDate date : targetDates) {
            // 1. Conflict with patient appointments
            List<RendezVous> overlappingRdv = rendezVousRepository.findOverlappingRendezVous(doctorId, date, startTime, endTime);
            if (!overlappingRdv.isEmpty()) {
                throw new IllegalStateException("Conflit : un rendez-vous patient existe déjà le " + date + " entre " + startTime + " et " + endTime + ".");
            }

            // 2. Conflict with existing unavailabilities
            List<Indisponibilite> overlappingIndispo = indisponibiliteRepository.findOverlappingIndisponibilites(doctorId, date, startTime, endTime);
            if (!overlappingIndispo.isEmpty()) {
                throw new IllegalStateException("Un créneau d'indisponibilité est déjà enregistré le " + date + " entre " + startTime + " et " + endTime + ".");
            }
        }

        String motif = req.getEffectiveMotif();
        String titre = req.titre() != null && !req.titre().isBlank() ? req.titre() : motif;
        String lieu = req.lieuExamen() != null && !req.lieuExamen().isBlank() ? req.lieuExamen() : "Service Médical";
        boolean journeeEntiere = Boolean.TRUE.equals(req.journeeEntiere());

        List<IndisponibiliteResponse> responses = new ArrayList<>();
        for (LocalDate date : targetDates) {
            Indisponibilite indispo = Indisponibilite.builder()
                    .doctor(doctor)
                    .date(date)
                    .heureDebut(startTime)
                    .heureFin(endTime)
                    .motif(motif)
                    .titre(titre)
                    .lieuExamen(lieu)
                    .journeeEntiere(journeeEntiere)
                    .build();

            Indisponibilite saved = indisponibiliteRepository.save(indispo);
            responses.add(mapToIndisponibiliteResponse(saved));

            // Also synchronize with Emploi/Creneau if present
            emploiRepository.findByDoctorId(doctorId).ifPresent(emploi -> {
                TypeCreneau type = motif.toLowerCase().contains("garde") ? TypeCreneau.GARDE
                        : (motif.toLowerCase().contains("staff") || motif.toLowerCase().contains("réunion") ? TypeCreneau.REUNION : TypeCreneau.INDISPONIBILITE);
                Creneau creneau = Creneau.builder()
                        .emploi(emploi)
                        .date(date)
                        .heureDebut(startTime)
                        .heureFin(endTime)
                        .type(type)
                        .statut(StatutCreneau.INDISPONIBLE)
                        .titre(titre)
                        .motif(motif)
                        .lieuExamen(lieu)
                        .build();
                creneauRepository.save(creneau);
            });
        }

        return responses;
    }

    @Transactional
    public void deleteIndisponibilite(UUID id) {
        Indisponibilite indispo = indisponibiliteRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Indisponibilité introuvable avec l'ID: " + id));

        // Clean matching creneau in Emploi if existing
        creneauRepository.findAll().stream()
                .filter(c -> c.getEmploi() != null && c.getEmploi().getDoctor() != null
                        && c.getEmploi().getDoctor().getId().equals(indispo.getDoctor().getId())
                        && c.getDate().equals(indispo.getDate())
                        && c.getHeureDebut().equals(indispo.getHeureDebut())
                        && c.getType() != TypeCreneau.RENDEZ_VOUS)
                .findFirst()
                .ifPresent(creneauRepository::delete);

        indisponibiliteRepository.delete(indispo);
    }

    @Transactional
    public DoctorAgendaResponse getDoctorAgenda(UUID doctorId, LocalDate startDate, LocalDate endDate) {
        Doctor doctor = doctorRepository.findById(doctorId)
                .orElseThrow(() -> new IllegalArgumentException("Médecin introuvable avec l'ID: " + doctorId));

        LocalDate now = LocalDate.now();
        LocalDate start = (startDate != null) ? startDate : now.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        LocalDate end = (endDate != null) ? endDate : start.plusDays(6);

        List<Indisponibilite> indispos = indisponibiliteRepository.findDoctorIndisponibilitesBetween(doctorId, start, end);
        List<RendezVous> rendezVousList = rendezVousRepository.findDoctorRendezVousBetween(doctorId, start, end);

        // If this week is completely empty for this doctor, seed realistic medical schedule
        if (demoAgenda && indispos.isEmpty() && rendezVousList.isEmpty()) {
            seedWeekAgenda(doctor, start);
            indispos = indisponibiliteRepository.findDoctorIndisponibilitesBetween(doctorId, start, end);
            rendezVousList = rendezVousRepository.findDoctorRendezVousBetween(doctorId, start, end);
        }

        List<AgendaItemDto> unifiedItems = new ArrayList<>();

        // 1. Map Indisponibilités
        for (Indisponibilite ind : indispos) {
            String typeStr = "INDISPONIBILITE";
            String lower = ind.getMotif().toLowerCase();
            if (lower.contains("garde")) {
                typeStr = "GARDE";
            } else if (lower.contains("staff") || lower.contains("réunion")) {
                typeStr = "REUNION";
            }

            unifiedItems.add(new AgendaItemDto(
                    ind.getId(),
                    typeStr,
                    ind.getDate(),
                    ind.getHeureDebut() != null ? ind.getHeureDebut().format(TIME_FORMATTER) : "08:00",
                    ind.getHeureFin() != null ? ind.getHeureFin().format(TIME_FORMATTER) : "18:00",
                    "INDISPONIBLE",
                    ind.getTitre() != null ? ind.getTitre() : ind.getMotif(),
                    ind.getMotif(),
                    ind.getLieuExamen(),
                    null,
                    ind.getId(),
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null
            ));
        }

        // 2. Map RendezVous (Patient Bookings)
        Map<UUID, RapportMedical> rapports = rapportMedicalRepository
                .findByRendezVousIdIn(rendezVousList.stream().map(RendezVous::getId).toList())
                .stream()
                .filter(r -> r.getRendezVous() != null)
                .collect(Collectors.toMap(r -> r.getRendezVous().getId(), Function.identity(), (a, b) -> a));
        // Photo / âge saisis à la réservation (créneau lié au rendez-vous)
        Map<UUID, Creneau> creneaux = creneauRepository.findDoctorCreneauxBetween(doctorId, start, end).stream()
                .filter(c -> c.getRendezVous() != null)
                .collect(Collectors.toMap(c -> c.getRendezVous().getId(), Function.identity(), (a, b) -> a));
        for (RendezVous rdv : rendezVousList) {
            RapportMedical rapport = rapports.get(rdv.getId());
            Creneau creneau = creneaux.get(rdv.getId());
            Patient patient = rdv.getPatient();
            DossierMedical dossier = patient != null ? patient.getDossierMedical() : null;
            String statut = rdv.getStatut() != null ? rdv.getStatut() : "CONFIRME";
            unifiedItems.add(new AgendaItemDto(
                    rdv.getId(),
                    "RENDEZ_VOUS",
                    rdv.getDateRendezVous() != null ? rdv.getDateRendezVous() : rdv.getDate().toLocalDate(),
                    rdv.getHeureDebut() != null ? rdv.getHeureDebut().format(TIME_FORMATTER) : "09:00",
                    rdv.getHeureFin() != null ? rdv.getHeureFin().format(TIME_FORMATTER) : "09:30",
                    statut,
                    patientName(rdv),
                    rdv.getMotif(),
                    rdv.getLieuExamen(),
                    rdv.getId(),
                    null,
                    rdv.getPatient() != null ? rdv.getPatient().getId() : null,
                    patientName(rdv),
                    rdv.getDossierNumero() != null ? rdv.getDossierNumero()
                            : dossier != null && dossier.getId() != null
                            ? "DM-" + dossier.getId().toString().substring(0, 8).toUpperCase() : null,
                    patientAge(patient, creneau),
                    dossier != null ? blankToNull(dossier.getGroupeSanguin()) : null,
                    dossier != null ? oneLine(dossier.getAllergies()) : null,
                    creneau != null ? blankToNull(creneau.getPatientPhoto()) : null,
                    rdv.getScoreGrace(),
                    rdv.getPulse(),
                    rdv.getBp(),
                    rdv.getSpo2(),
                    rapport != null ? rapport.getId() : null,
                    rapport != null && rapport.getStatut() != null ? rapport.getStatut().name() : null
            ));
        }

        // Sort chronologically by date and start time
        unifiedItems.sort(Comparator.comparing(AgendaItemDto::date).thenComparing(AgendaItemDto::heureDebut));

        long total = unifiedItems.size();
        long confirme = unifiedItems.stream().filter(i -> "CONFIRME".equals(i.statut())).count();
        long enAttente = unifiedItems.stream().filter(i -> "EN_ATTENTE".equals(i.statut())).count();
        long urgenceIa = unifiedItems.stream().filter(i -> "URGENCE_IA".equals(i.statut())).count();
        long indisponible = unifiedItems.stream().filter(i -> "INDISPONIBLE".equals(i.statut())).count();

        // Taux d'occupation réel : minutes occupées / plage ouvrée (5 jours x 08:00-18:00)
        long minutesOccupees = unifiedItems.stream()
                .filter(i -> !"ANNULE".equals(i.statut()))
                .mapToLong(i -> minutesBetween(i.heureDebut(), i.heureFin()))
                .sum();
        int tauxOccupation = (int) Math.min(100, Math.round(minutesOccupees * 100.0 / (5 * 10 * 60)));

        return new DoctorAgendaResponse(
                doctor.getId(),
                doctor.getName(),
                doctor.getSpeciality() != null ? doctor.getSpeciality().name() : "CARDIOLOGY",
                start,
                end,
                unifiedItems,
                total,
                confirme,
                enAttente,
                urgenceIa,
                indisponible,
                tauxOccupation
        );
    }

    private static String patientName(RendezVous rdv) {
        if (rdv.getPatientNom() != null && !rdv.getPatientNom().isBlank()) return rdv.getPatientNom();
        Patient p = rdv.getPatient();
        if (p == null) return "Patient";
        String full = ((p.getPrenom() != null ? p.getPrenom() : "") + " "
                + (p.getNomFamille() != null ? p.getNomFamille() : "")).trim();
        return full.isEmpty() ? (p.getName() != null ? p.getName() : "Patient") : full;
    }

    private static String patientAge(Patient p, Creneau creneau) {
        if (p != null && p.getDateNaissance() != null) {
            return java.time.Period.between(p.getDateNaissance(), LocalDate.now()).getYears() + " ans";
        }
        if (p != null && p.getAge() > 0) return p.getAge() + " ans";
        return creneau != null ? blankToNull(creneau.getPatientAge()) : null;
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    /** Allergies du dossier (JSON ou texte, une par ligne) en une ligne lisible. */
    private static String oneLine(String s) {
        if (s == null || s.isBlank()) return null;
        String t = s.replaceAll("[\\[\\]\"]", "").replaceAll("\\s*[\\n,;]+\\s*", ", ").trim();
        t = t.replaceAll("^,\\s*|,\\s*$", "");
        return t.isEmpty() ? null : t;
    }

    private static long minutesBetween(String debut, String fin) {
        try {
            long m = java.time.Duration.between(LocalTime.parse(debut), LocalTime.parse(fin)).toMinutes();
            return Math.max(0, m);
        } catch (Exception e) {
            return 0;
        }
    }

    public IndisponibiliteResponse mapToIndisponibiliteResponse(Indisponibilite i) {
        return new IndisponibiliteResponse(
                i.getId(),
                i.getDoctor() != null ? i.getDoctor().getId() : null,
                i.getDate(),
                i.getHeureDebut() != null ? i.getHeureDebut().format(TIME_FORMATTER) : null,
                i.getHeureFin() != null ? i.getHeureFin().format(TIME_FORMATTER) : null,
                i.getMotif(),
                i.getTitre(),
                i.getLieuExamen(),
                i.isJourneeEntiere()
        );
    }

    private void seedWeekAgenda(Doctor doctor, LocalDate monday) {
        LocalDate lun = monday;
        LocalDate mar = monday.plusDays(1);
        LocalDate mer = monday.plusDays(2);
        LocalDate jeu = monday.plusDays(3);
        LocalDate ven = monday.plusDays(4);

        // 1. Seed Unavailabilities for Doctor (Doctor personal blocked slots)
        List<Indisponibilite> indispoSeeds = List.of(
                Indisponibilite.builder()
                        .doctor(doctor).date(mar).heureDebut(LocalTime.of(8, 0)).heureFin(LocalTime.of(9, 0))
                        .titre("Staff Clinique").motif("Staff Clinique & Commission médicale").lieuExamen("Salle de réunion 3B").build(),

                Indisponibilite.builder()
                        .doctor(doctor).date(jeu).heureDebut(LocalTime.of(16, 30)).heureFin(LocalTime.of(18, 0))
                        .titre("Garde Urgences B").motif("Garde d'urgence / Réanimation").lieuExamen("Urgences Cardiologie").build(),

                Indisponibilite.builder()
                        .doctor(doctor).date(ven).heureDebut(LocalTime.of(9, 0)).heureFin(LocalTime.of(11, 0))
                        .titre("Enseignement Fac").motif("Enseignement universitaire (Faculté de Médecine)").lieuExamen("Amphi B Cardiologie").build()
        );
        indisponibiliteRepository.saveAll(indispoSeeds);

        // 2. Seed Patient RendezVous (Patient Bookings)
        List<RendezVous> rdvSeeds = List.of(
                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(lun).heureDebut(LocalTime.of(8, 0)).heureFin(LocalTime.of(8, 45))
                        .statut("CONFIRME").patientNom("Yasmine Dridi").motif("Bilan post-infarctus")
                        .lieuExamen("Box Consultation 1").dossierNumero("#DOS-2024-712").pulse("78").bp("120/80").spo2("99%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(lun).heureDebut(LocalTime.of(9, 0)).heureFin(LocalTime.of(9, 30))
                        .statut("CONFIRME").patientNom("Driss Hamda").motif("Hypertension sévère")
                        .lieuExamen("Box Consultation 1").dossierNumero("#DOS-2024-654").pulse("86").bp("160/100").spo2("97%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(lun).heureDebut(LocalTime.of(11, 0)).heureFin(LocalTime.of(11, 45))
                        .statut("CONFIRME").patientNom("Kalthoum Riahi").motif("Suivi post-pose stent")
                        .lieuExamen("Box Consultation 2").dossierNumero("#DOS-2024-521").pulse("72").bp("125/82").spo2("98%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(mar).heureDebut(LocalTime.of(9, 0)).heureFin(LocalTime.of(9, 45))
                        .statut("CONFIRME").patientNom("Driss Mansour").motif("Échographie doppler")
                        .lieuExamen("Salle Écho B").dossierNumero("#DOS-2024-811").pulse("80").bp("130/85").spo2("98%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(mar).heureDebut(LocalTime.of(10, 0)).heureFin(LocalTime.of(10, 30))
                        .statut("URGENCE_IA").patientNom("Amine Trabelsi")
                        .motif("Douleur thoracique aiguë irradiant vers le bras gauche survenue il y a 45 min avec sensation d'oppression")
                        .lieuExamen("Box Triage 2 - Salle ECG 04").dossierNumero("#DOS-2024-892")
                        .scoreGrace(142).pulse("104").bp("155/95").spo2("96%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(mar).heureDebut(LocalTime.of(11, 0)).heureFin(LocalTime.of(11, 30))
                        .statut("CONFIRME").patientNom("Hatem Jaziri").motif("Contrôle TA")
                        .lieuExamen("Box Consultation 1").dossierNumero("#DOS-2024-743").pulse("76").bp("135/88").spo2("99%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(mar).heureDebut(LocalTime.of(16, 30)).heureFin(LocalTime.of(17, 15))
                        .statut("CONFIRME").patientNom("Sonia Mahjoub").motif("Synthèse thérapeutique")
                        .lieuExamen("Box Consultation 2").dossierNumero("#DOS-2024-904").pulse("70").bp("118/75").spo2("99%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(mer).heureDebut(LocalTime.of(9, 0)).heureFin(LocalTime.of(9, 30))
                        .statut("CONFIRME").patientNom("Nadia Zargouni").motif("Consultation suivie")
                        .lieuExamen("Box Consultation 1").dossierNumero("#DOS-2024-342").pulse("74").bp("122/80").spo2("98%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(mer).heureDebut(LocalTime.of(10, 0)).heureFin(LocalTime.of(10, 45))
                        .statut("CONFIRME").patientNom("Mounir Belhaj").motif("Épreuve d'effort")
                        .lieuExamen("Salle Épreuves").dossierNumero("#DOS-2024-419").pulse("82").bp("128/84").spo2("97%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(mer).heureDebut(LocalTime.of(16, 30)).heureFin(LocalTime.of(17, 0))
                        .statut("CONFIRME").patientNom("Moncef Ayari").motif("Bilan lipidique")
                        .lieuExamen("Box Consultation 1").dossierNumero("#DOS-2024-601").pulse("75").bp("130/82").spo2("98%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(jeu).heureDebut(LocalTime.of(8, 15)).heureFin(LocalTime.of(8, 45))
                        .statut("CONFIRME").patientNom("Salma Karray").motif("Contrôle Holter")
                        .lieuExamen("Box Consultation 1").dossierNumero("#DOS-2024-780").pulse("68").bp("115/72").spo2("99%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(jeu).heureDebut(LocalTime.of(9, 15)).heureFin(LocalTime.of(9, 45))
                        .statut("EN_ATTENTE").patientNom("Bilel Mehiri").motif("Attente avis ECG")
                        .lieuExamen("Box Consultation 2").dossierNumero("#DOS-2024-814").pulse("88").bp("140/90").spo2("97%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(jeu).heureDebut(LocalTime.of(10, 0)).heureFin(LocalTime.of(10, 30))
                        .statut("CONFIRME").patientNom("Sami Ferchichi").motif("Visite régulière")
                        .lieuExamen("Box Consultation 1").dossierNumero("#DOS-2024-389").pulse("72").bp("124/78").spo2("98%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(jeu).heureDebut(LocalTime.of(11, 0)).heureFin(LocalTime.of(11, 45))
                        .statut("CONFIRME").patientNom("Chokri Ben Amor").motif("Échocardiographie")
                        .lieuExamen("Salle Écho A").dossierNumero("#DOS-2024-490").pulse("79").bp("132/85").spo2("98%").build(),

                RendezVous.builder()
                        .doctor(doctor).dateRendezVous(ven).heureDebut(LocalTime.of(11, 0)).heureFin(LocalTime.of(11, 30))
                        .statut("CONFIRME").patientNom("Manel Saidi").motif("Bilan valvulaire")
                        .lieuExamen("Box Consultation 1").dossierNumero("#DOS-2024-991").pulse("76").bp("120/78").spo2("99%").build()
        );
        rendezVousRepository.saveAll(rdvSeeds);
    }
}
