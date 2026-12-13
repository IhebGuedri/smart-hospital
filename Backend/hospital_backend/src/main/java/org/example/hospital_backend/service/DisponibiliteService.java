package org.example.hospital_backend.service;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.SlotResponse;
import org.example.hospital_backend.entity.Doctor;
import org.example.hospital_backend.entity.StatutCreneau;
import org.example.hospital_backend.repository.CreneauRepository;
import org.example.hospital_backend.repository.DoctorRepository;
import org.example.hospital_backend.repository.IndisponibiliteRepository;
import org.example.hospital_backend.repository.RendezVousRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Calcule les créneaux LIBRES d'un médecin à partir de son emploi du temps :
 * grille de consultation (lun-ven, 08:30-12:00 et 14:00-17:00, 30 min) moins
 * les créneaux de l'emploi (RDV, réunions, gardes, indisponibilités), les
 * indisponibilités déclarées et les rendez-vous non annulés.
 */
@Service
@RequiredArgsConstructor
public class DisponibiliteService {

    public static final int SLOT_MINUTES = 30;
    private static final LocalTime[][] PLAGES = {
            {LocalTime.of(8, 30), LocalTime.of(12, 0)},
            {LocalTime.of(14, 0), LocalTime.of(17, 0)},
    };
    private static final DateTimeFormatter HHMM = DateTimeFormatter.ofPattern("HH:mm");

    private final DoctorRepository doctorRepository;
    private final CreneauRepository creneauRepository;
    private final IndisponibiliteRepository indisponibiliteRepository;
    private final RendezVousRepository rendezVousRepository;

    private record Busy(LocalDate date, LocalTime debut, LocalTime fin) {
        boolean overlaps(LocalDate d, LocalTime s, LocalTime e) {
            return date.equals(d) && debut.isBefore(e) && fin.isAfter(s);
        }
    }

    @Transactional(readOnly = true)
    public List<SlotResponse> freeSlots(UUID doctorId, LocalDate from, int days, int limit) {
        Doctor doctor = doctorRepository.findById(doctorId)
                .orElseThrow(() -> new IllegalArgumentException("Médecin introuvable avec l'ID: " + doctorId));
        LocalDate start = from != null ? from : LocalDate.now();
        LocalDate end = start.plusDays(Math.max(1, Math.min(days, 60)) - 1);

        List<Busy> busy = new ArrayList<>();
        creneauRepository.findDoctorCreneauxBetween(doctorId, start, end).stream()
                .filter(c -> c.getStatut() != StatutCreneau.ANNULE)
                .forEach(c -> busy.add(new Busy(c.getDate(), c.getHeureDebut(), c.getHeureFin())));
        indisponibiliteRepository.findDoctorIndisponibilitesBetween(doctorId, start, end)
                .forEach(i -> busy.add(i.isJourneeEntiere()
                        ? new Busy(i.getDate(), LocalTime.MIN, LocalTime.MAX)
                        : new Busy(i.getDate(), i.getHeureDebut(), i.getHeureFin())));
        rendezVousRepository.findDoctorRendezVousBetween(doctorId, start, end).stream()
                .filter(r -> !"ANNULE".equals(r.getStatut()) && r.getHeureDebut() != null && r.getHeureFin() != null)
                .forEach(r -> busy.add(new Busy(r.getDateRendezVous(), r.getHeureDebut(), r.getHeureFin())));

        // Pas de créneau dans moins d'une heure : le patient doit avoir le temps de venir.
        LocalDateTime earliest = LocalDateTime.now().plusHours(1);
        String spec = doctor.getSpeciality() != null ? doctor.getSpeciality().name() : null;
        List<SlotResponse> result = new ArrayList<>();
        for (LocalDate d = start; !d.isAfter(end); d = d.plusDays(1)) {
            if (d.getDayOfWeek() == DayOfWeek.SATURDAY || d.getDayOfWeek() == DayOfWeek.SUNDAY) continue;
            for (LocalTime[] plage : PLAGES) {
                for (LocalTime s = plage[0]; !s.plusMinutes(SLOT_MINUTES).isAfter(plage[1]); s = s.plusMinutes(SLOT_MINUTES)) {
                    LocalTime e = s.plusMinutes(SLOT_MINUTES);
                    if (d.atTime(s).isBefore(earliest)) continue;
                    final LocalDate day = d;
                    final LocalTime st = s;
                    if (busy.stream().anyMatch(b -> b.overlaps(day, st, e))) continue;
                    result.add(new SlotResponse(doctor.getId(), doctor.getName(), spec, d, s.format(HHMM), e.format(HHMM)));
                    if (result.size() >= limit) return result;
                }
            }
        }
        return result;
    }
}
