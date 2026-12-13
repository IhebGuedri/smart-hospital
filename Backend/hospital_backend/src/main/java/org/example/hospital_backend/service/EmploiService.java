package org.example.hospital_backend.service;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.CreneauResponse;
import org.example.hospital_backend.dto.EmploiResponse;
import org.example.hospital_backend.dto.IndisponibiliteRequest;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.CreneauRepository;
import org.example.hospital_backend.repository.DoctorRepository;
import org.example.hospital_backend.repository.EmploiRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class EmploiService {

    private final EmploiRepository emploiRepository;
    private final CreneauRepository creneauRepository;
    private final DoctorRepository doctorRepository;

    /** Remplit une semaine vide avec des patients fictifs (démo). Désactivé par défaut : DEMO_AGENDA=true. */
    @org.springframework.beans.factory.annotation.Value("${app.demo-agenda:false}")
    private boolean demoAgenda;

    private static final DateTimeFormatter TIME_FORMATTER = DateTimeFormatter.ofPattern("HH:mm");

    @Transactional
    public Emploi getOrCreateEmploi(UUID doctorId) {
        Doctor doctor = doctorRepository.findById(doctorId)
                .orElseThrow(() -> new IllegalArgumentException("Médecin introuvable avec l'ID: " + doctorId));

        return emploiRepository.findByDoctorId(doctorId).orElseGet(() -> {
            Emploi emploi = new Emploi();
            emploi.setDoctor(doctor);
            Emploi saved = emploiRepository.save(emploi);
            doctor.setEmploi(saved);
            doctorRepository.save(doctor);
            return saved;
        });
    }

    @Transactional
    public EmploiResponse getDoctorSchedule(UUID doctorId, LocalDate startDate, LocalDate endDate) {
        Doctor doctor = doctorRepository.findById(doctorId)
                .orElseThrow(() -> new IllegalArgumentException("Médecin introuvable avec l'ID: " + doctorId));

        Emploi emploi = getOrCreateEmploi(doctorId);

        LocalDate now = LocalDate.now();
        LocalDate start = (startDate != null) ? startDate : now.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        LocalDate end = (endDate != null) ? endDate : start.plusDays(6);

        List<Creneau> creneaux = creneauRepository.findDoctorCreneauxBetween(doctorId, start, end);

        // If no creneaux exist for this week, seed initial realistic schedule for the doctor
        if (demoAgenda && creneaux.isEmpty()) {
            seedWeekSchedule(emploi, start);
            creneaux = creneauRepository.findDoctorCreneauxBetween(doctorId, start, end);
        }

        List<CreneauResponse> dtoList = creneaux.stream()
                .map(this::mapToCreneauResponse)
                .toList();

        long total = dtoList.size();
        long confirme = dtoList.stream().filter(c -> c.statut() == StatutCreneau.CONFIRME).count();
        long enAttente = dtoList.stream().filter(c -> c.statut() == StatutCreneau.EN_ATTENTE).count();
        long urgenceIa = dtoList.stream().filter(c -> c.statut() == StatutCreneau.URGENCE_IA).count();
        long indisponible = dtoList.stream().filter(c -> c.statut() == StatutCreneau.INDISPONIBLE).count();

        // 25 working slots per week (5 days * 5 major slots: 08:00, 09:00, 10:00, 11:00, 16:30)
        int tauxOccupation = (int) Math.min(100, Math.round(((double) total / 25.0) * 100));
        if (tauxOccupation == 0 && total > 0) {
            tauxOccupation = 75;
        }

        return new EmploiResponse(
                emploi.getId(),
                doctor.getId(),
                doctor.getName(),
                doctor.getSpeciality() != null ? doctor.getSpeciality().name() : "Général",
                start,
                end,
                dtoList,
                total,
                confirme,
                enAttente,
                urgenceIa,
                indisponible,
                tauxOccupation
        );
    }

    @Transactional
    public List<CreneauResponse> addIndisponibilite(UUID doctorId, IndisponibiliteRequest req) {
        Emploi emploi = getOrCreateEmploi(doctorId);

        LocalDate startDate = req.startDate() != null ? req.startDate() : LocalDate.now();
        LocalDate endDate = req.endDate() != null ? req.endDate() : startDate;
        LocalTime startTime = req.startTime() != null ? req.startTime() : LocalTime.of(8, 0);
        LocalTime endTime = req.endTime() != null ? req.endTime() : startTime.plusHours(1);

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
            // none
            targetDates.add(startDate);
        }

        // Overlap verification for all dates
        for (LocalDate date : targetDates) {
            List<Creneau> overlapping = creneauRepository.findOverlappingCreneaux(doctorId, date, startTime, endTime);
            if (!overlapping.isEmpty()) {
                throw new IllegalStateException("Conflit d'horaire détecté le " + date + " entre " + startTime + " et " + endTime + " : un créneau existe déjà.");
            }
        }

        String reason = req.reason() != null && !req.reason().isBlank() ? req.reason() : "Indisponibilité";
        String titre = req.titre() != null && !req.titre().isBlank() ? req.titre() : reason;

        TypeCreneau type = req.type();
        if (type == null) {
            String lower = reason.toLowerCase();
            if (lower.contains("garde")) {
                type = TypeCreneau.GARDE;
            } else if (lower.contains("staff") || lower.contains("réunion")) {
                type = TypeCreneau.REUNION;
            } else {
                type = TypeCreneau.INDISPONIBILITE;
            }
        }

        List<CreneauResponse> result = new ArrayList<>();
        for (LocalDate date : targetDates) {
            Creneau creneau = Creneau.builder()
                    .emploi(emploi)
                    .date(date)
                    .heureDebut(startTime)
                    .heureFin(endTime)
                    .type(type)
                    .statut(StatutCreneau.INDISPONIBLE)
                    .titre(titre)
                    .motif(reason)
                    .lieuExamen(req.lieuExamen() != null ? req.lieuExamen() : "Service Médical")
                    .build();

            Creneau saved = creneauRepository.save(creneau);
            result.add(mapToCreneauResponse(saved));
        }

        return result;
    }

    @Transactional
    public CreneauResponse updateCreneauStatut(UUID creneauId, StatutCreneau newStatut) {
        Creneau creneau = creneauRepository.findById(creneauId)
                .orElseThrow(() -> new IllegalArgumentException("Créneau introuvable avec l'ID: " + creneauId));

        creneau.setStatut(newStatut);
        if (creneau.getRendezVous() != null) {
            creneau.getRendezVous().setStatut(newStatut.name());
        }

        Creneau saved = creneauRepository.save(creneau);
        return mapToCreneauResponse(saved);
    }

    @Transactional
    public void deleteCreneau(UUID creneauId) {
        Creneau creneau = creneauRepository.findById(creneauId)
                .orElseThrow(() -> new IllegalArgumentException("Créneau introuvable avec l'ID: " + creneauId));

        if (creneau.getRendezVous() != null) {
            creneau.getRendezVous().setStatut("ANNULE");
        }
        creneauRepository.delete(creneau);
    }

    public CreneauResponse mapToCreneauResponse(Creneau c) {
        return new CreneauResponse(
                c.getId(),
                c.getEmploi() != null ? c.getEmploi().getId() : null,
                c.getEmploi() != null && c.getEmploi().getDoctor() != null ? c.getEmploi().getDoctor().getId() : null,
                c.getDate(),
                c.getHeureDebut() != null ? c.getHeureDebut().format(TIME_FORMATTER) : null,
                c.getHeureFin() != null ? c.getHeureFin().format(TIME_FORMATTER) : null,
                c.getType(),
                c.getStatut(),
                c.getTitre(),
                c.getMotif(),
                c.getLieuExamen(),
                c.getRendezVous() != null ? c.getRendezVous().getId() : null,
                c.getPatient() != null ? c.getPatient().getId() : null,
                c.getPatientNom(),
                c.getDossierNumero(),
                c.getPatientAge(),
                c.getBloodGroup(),
                c.getAllergy(),
                c.getPatientPhoto(),
                c.getScoreGrace(),
                c.getPulse(),
                c.getBp(),
                c.getSpo2()
        );
    }

    private void seedWeekSchedule(Emploi emploi, LocalDate monday) {
        LocalDate lun = monday;
        LocalDate mar = monday.plusDays(1);
        LocalDate mer = monday.plusDays(2);
        LocalDate jeu = monday.plusDays(3);
        LocalDate ven = monday.plusDays(4);

        String samplePhoto = "https://lh3.googleusercontent.com/aida-public/AB6AXuCA6L6YO50a9sDzyWAFDyk4SQnUK9ZckBJxzzdF2U7jzQQjxwqMVRIEsAmLfxL-4IkQLg_urZ9INazvO2pOATgvI0xOonY_i363DDJjvXWFeOZX8Rf2YiYn8EY1WetaEoyXcE8X0XcTCGBeVmO4KnDSjGu4T4NUqgYoW_Kk1SDOgNRGRWsrjyausjZF9gARHo4yBC1MjbULIEIDhdXxZrkixWD22MJhdf034RuEWrLrNNKNLHci84HM";

        List<Creneau> seeds = List.of(
                // Lundi
                Creneau.builder()
                        .emploi(emploi).date(lun).heureDebut(LocalTime.of(8, 0)).heureFin(LocalTime.of(8, 45))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Yasmine Dridi")
                        .motif("Bilan post-infarctus - Suivi cardiologique semestriel et contrôle post-infarctus")
                        .lieuExamen("Box Consultation 1").patientNom("Yasmine Dridi").patientAge("34 ans")
                        .dossierNumero("#DOS-2024-712").bloodGroup("Groupe A+").allergy("Aucune")
                        .pulse("78").bp("120/80").spo2("99%").patientPhoto(samplePhoto).build(),

                Creneau.builder()
                        .emploi(emploi).date(lun).heureDebut(LocalTime.of(9, 0)).heureFin(LocalTime.of(9, 30))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Driss Hamda")
                        .motif("Hypertension sévère").lieuExamen("Box Consultation 1").patientNom("Driss Hamda")
                        .patientAge("58 ans").dossierNumero("#DOS-2024-654").bloodGroup("Groupe B+")
                        .pulse("86").bp("160/100").spo2("97%").patientPhoto(samplePhoto).build(),

                Creneau.builder()
                        .emploi(emploi).date(lun).heureDebut(LocalTime.of(11, 0)).heureFin(LocalTime.of(11, 45))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Kalthoum Riahi")
                        .motif("Suivi post-pose stent").lieuExamen("Box Consultation 2").patientNom("Kalthoum Riahi")
                        .patientAge("62 ans").dossierNumero("#DOS-2024-521").bloodGroup("Groupe O+")
                        .pulse("72").bp("125/82").spo2("98%").patientPhoto(samplePhoto).build(),

                // Mardi
                Creneau.builder()
                        .emploi(emploi).date(mar).heureDebut(LocalTime.of(8, 0)).heureFin(LocalTime.of(9, 0))
                        .type(TypeCreneau.REUNION).statut(StatutCreneau.INDISPONIBLE).titre("Staff Clinique")
                        .motif("Staff Clinique & Commission médicale").lieuExamen("Salle de réunion 3B").build(),

                Creneau.builder()
                        .emploi(emploi).date(mar).heureDebut(LocalTime.of(9, 0)).heureFin(LocalTime.of(9, 45))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Driss Mansour")
                        .motif("Échographie doppler").lieuExamen("Salle Écho B").patientNom("Driss Mansour")
                        .patientAge("47 ans").dossierNumero("#DOS-2024-811").bloodGroup("Groupe AB+")
                        .pulse("80").bp("130/85").spo2("98%").patientPhoto(samplePhoto).build(),

                Creneau.builder()
                        .emploi(emploi).date(mar).heureDebut(LocalTime.of(10, 0)).heureFin(LocalTime.of(10, 30))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.URGENCE_IA).titre("Amine Trabelsi")
                        .motif("Douleur thoracique aiguë irradiant vers le bras gauche survenue il y a 45 min avec sensation d'oppression")
                        .lieuExamen("Box Triage 2 - Salle ECG 04").patientNom("Amine Trabelsi").patientAge("42 ans")
                        .dossierNumero("#DOS-2024-892").bloodGroup("Groupe O+").allergy("Allergie : Pénicilline")
                        .scoreGrace(142).pulse("104").bp("155/95").spo2("96%").patientPhoto(samplePhoto).build(),

                Creneau.builder()
                        .emploi(emploi).date(mar).heureDebut(LocalTime.of(11, 0)).heureFin(LocalTime.of(11, 30))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Hatem Jaziri")
                        .motif("Contrôle TA").lieuExamen("Box Consultation 1").patientNom("Hatem Jaziri")
                        .patientAge("51 ans").dossierNumero("#DOS-2024-743").bloodGroup("Groupe A-")
                        .pulse("76").bp("135/88").spo2("99%").patientPhoto(samplePhoto).build(),

                Creneau.builder()
                        .emploi(emploi).date(mar).heureDebut(LocalTime.of(16, 30)).heureFin(LocalTime.of(17, 15))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Sonia Mahjoub")
                        .motif("Synthèse thérapeutique").lieuExamen("Box Consultation 2").patientNom("Sonia Mahjoub")
                        .patientAge("39 ans").dossierNumero("#DOS-2024-904").bloodGroup("Groupe B+")
                        .pulse("70").bp("118/75").spo2("99%").patientPhoto(samplePhoto).build(),

                // Mercredi
                Creneau.builder()
                        .emploi(emploi).date(mer).heureDebut(LocalTime.of(9, 0)).heureFin(LocalTime.of(9, 30))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Nadia Zargouni")
                        .motif("Consultation suivie").lieuExamen("Box Consultation 1").patientNom("Nadia Zargouni")
                        .patientAge("55 ans").dossierNumero("#DOS-2024-342").bloodGroup("Groupe O+")
                        .pulse("74").bp("122/80").spo2("98%").patientPhoto(samplePhoto).build(),

                Creneau.builder()
                        .emploi(emploi).date(mer).heureDebut(LocalTime.of(10, 0)).heureFin(LocalTime.of(10, 45))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Mounir Belhaj")
                        .motif("Épreuve d'effort").lieuExamen("Salle Épreuves").patientNom("Mounir Belhaj")
                        .patientAge("59 ans").dossierNumero("#DOS-2024-419").bloodGroup("Groupe A+")
                        .pulse("82").bp("128/84").spo2("97%").patientPhoto(samplePhoto).build(),

                Creneau.builder()
                        .emploi(emploi).date(mer).heureDebut(LocalTime.of(16, 30)).heureFin(LocalTime.of(17, 0))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Moncef Ayari")
                        .motif("Bilan lipidique").lieuExamen("Box Consultation 1").patientNom("Moncef Ayari")
                        .patientAge("64 ans").dossierNumero("#DOS-2024-601").bloodGroup("Groupe O-")
                        .pulse("75").bp("130/82").spo2("98%").patientPhoto(samplePhoto).build(),

                // Jeudi
                Creneau.builder()
                        .emploi(emploi).date(jeu).heureDebut(LocalTime.of(8, 15)).heureFin(LocalTime.of(8, 45))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Salma Karray")
                        .motif("Contrôle Holter").lieuExamen("Box Consultation 1").patientNom("Salma Karray")
                        .patientAge("43 ans").dossierNumero("#DOS-2024-780").bloodGroup("Groupe B-")
                        .pulse("68").bp("115/72").spo2("99%").patientPhoto(samplePhoto).build(),

                Creneau.builder()
                        .emploi(emploi).date(jeu).heureDebut(LocalTime.of(9, 15)).heureFin(LocalTime.of(9, 45))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.EN_ATTENTE).titre("Bilel Mehiri")
                        .motif("Attente avis ECG").lieuExamen("Box Consultation 2").patientNom("Bilel Mehiri")
                        .patientAge("36 ans").dossierNumero("#DOS-2024-814").bloodGroup("Groupe AB-")
                        .pulse("88").bp("140/90").spo2("97%").patientPhoto(samplePhoto).build(),

                Creneau.builder()
                        .emploi(emploi).date(jeu).heureDebut(LocalTime.of(10, 0)).heureFin(LocalTime.of(10, 30))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Sami Ferchichi")
                        .motif("Visite régulière").lieuExamen("Box Consultation 1").patientNom("Sami Ferchichi")
                        .patientAge("52 ans").dossierNumero("#DOS-2024-389").bloodGroup("Groupe O+")
                        .pulse("72").bp("124/78").spo2("98%").patientPhoto(samplePhoto).build(),

                Creneau.builder()
                        .emploi(emploi).date(jeu).heureDebut(LocalTime.of(11, 0)).heureFin(LocalTime.of(11, 45))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Chokri Ben Amor")
                        .motif("Échocardiographie").lieuExamen("Salle Écho A").patientNom("Chokri Ben Amor")
                        .patientAge("60 ans").dossierNumero("#DOS-2024-490").bloodGroup("Groupe A+")
                        .pulse("79").bp("132/85").spo2("98%").patientPhoto(samplePhoto).build(),

                Creneau.builder()
                        .emploi(emploi).date(jeu).heureDebut(LocalTime.of(16, 30)).heureFin(LocalTime.of(18, 0))
                        .type(TypeCreneau.GARDE).statut(StatutCreneau.INDISPONIBLE).titre("Garde Urgences B")
                        .motif("Prise de relais").lieuExamen("Urgences Cardiologie").build(),

                // Vendredi
                Creneau.builder()
                        .emploi(emploi).date(ven).heureDebut(LocalTime.of(9, 0)).heureFin(LocalTime.of(11, 0))
                        .type(TypeCreneau.INDISPONIBILITE).statut(StatutCreneau.INDISPONIBLE).titre("Enseignement Fac")
                        .motif("Enseignement universitaire (Faculté de Médecine)").lieuExamen("Amphi B Cardiologie").build(),

                Creneau.builder()
                        .emploi(emploi).date(ven).heureDebut(LocalTime.of(11, 0)).heureFin(LocalTime.of(11, 30))
                        .type(TypeCreneau.RENDEZ_VOUS).statut(StatutCreneau.CONFIRME).titre("Manel Saidi")
                        .motif("Bilan valvulaire").lieuExamen("Box Consultation 1").patientNom("Manel Saidi")
                        .patientAge("41 ans").dossierNumero("#DOS-2024-991").bloodGroup("Groupe O+")
                        .pulse("76").bp("120/78").spo2("99%").patientPhoto(samplePhoto).build()
        );

        creneauRepository.saveAll(seeds);
    }
}
