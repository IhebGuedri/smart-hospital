package org.example.hospital_backend.service;

import org.example.hospital_backend.dto.CreneauResponse;
import org.example.hospital_backend.dto.EmploiResponse;
import org.example.hospital_backend.dto.IndisponibiliteRequest;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.CreneauRepository;
import org.example.hospital_backend.repository.DoctorRepository;
import org.example.hospital_backend.repository.EmploiRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.temporal.TemporalAdjusters;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class EmploiServiceTest {

    @Mock
    private EmploiRepository emploiRepository;

    @Mock
    private CreneauRepository creneauRepository;

    @Mock
    private DoctorRepository doctorRepository;

    @InjectMocks
    private EmploiService emploiService;

    private Doctor doctor;
    private Emploi emploi;
    private UUID doctorId;
    private UUID emploiId;

    @BeforeEach
    void setUp() {
        doctorId = UUID.randomUUID();
        emploiId = UUID.randomUUID();

        doctor = new Doctor();
        doctor.setId(doctorId);
        doctor.setName("Dr. Khaoula Dimessi");
        doctor.setSpeciality(Speciality.CARDIOLOGY);

        emploi = new Emploi();
        emploi.setId(emploiId);
        emploi.setDoctor(doctor);
    }

    @Test
    void testGetOrCreateEmploi_WhenExisting() {
        when(doctorRepository.findById(doctorId)).thenReturn(Optional.of(doctor));
        when(emploiRepository.findByDoctorId(doctorId)).thenReturn(Optional.of(emploi));

        Emploi result = emploiService.getOrCreateEmploi(doctorId);

        assertNotNull(result);
        assertEquals(emploiId, result.getId());
        verify(emploiRepository, never()).save(any());
    }

    @Test
    void testGetDoctorSchedule_WithExistingCreneaux() {
        when(doctorRepository.findById(doctorId)).thenReturn(Optional.of(doctor));
        when(emploiRepository.findByDoctorId(doctorId)).thenReturn(Optional.of(emploi));

        LocalDate monday = LocalDate.now().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        LocalDate sunday = monday.plusDays(6);

        Creneau c1 = Creneau.builder()
                .id(UUID.randomUUID())
                .emploi(emploi)
                .date(monday)
                .heureDebut(LocalTime.of(8, 0))
                .heureFin(LocalTime.of(8, 45))
                .type(TypeCreneau.RENDEZ_VOUS)
                .statut(StatutCreneau.CONFIRME)
                .titre("Patient Test")
                .build();

        when(creneauRepository.findDoctorCreneauxBetween(doctorId, monday, sunday))
                .thenReturn(List.of(c1));

        EmploiResponse response = emploiService.getDoctorSchedule(doctorId, monday, sunday);

        assertNotNull(response);
        assertEquals(1, response.totalCreneaux());
        assertEquals(1, response.confirmeCount());
        assertEquals(0, response.enAttenteCount());
    }

    @Test
    void testAddIndisponibilite_Success() {
        when(doctorRepository.findById(doctorId)).thenReturn(Optional.of(doctor));
        when(emploiRepository.findByDoctorId(doctorId)).thenReturn(Optional.of(emploi));

        LocalDate date = LocalDate.now();
        LocalTime start = LocalTime.of(14, 0);
        LocalTime end = LocalTime.of(16, 0);

        when(creneauRepository.findOverlappingCreneaux(doctorId, date, start, end))
                .thenReturn(Collections.emptyList());

        when(creneauRepository.save(any(Creneau.class))).thenAnswer(invocation -> {
            Creneau c = invocation.getArgument(0);
            c.setId(UUID.randomUUID());
            return c;
        });

        IndisponibiliteRequest req = new IndisponibiliteRequest(
                date, date, start, end, "Staff clinique", "Staff clinique", "none", TypeCreneau.REUNION, "Salle 3B"
        );

        List<CreneauResponse> created = emploiService.addIndisponibilite(doctorId, req);

        assertFalse(created.isEmpty());
        assertEquals(1, created.size());
        assertEquals(StatutCreneau.INDISPONIBLE, created.get(0).statut());
    }

    @Test
    void testAddIndisponibilite_ConflictThrowsException() {
        when(doctorRepository.findById(doctorId)).thenReturn(Optional.of(doctor));
        when(emploiRepository.findByDoctorId(doctorId)).thenReturn(Optional.of(emploi));

        LocalDate date = LocalDate.now();
        LocalTime start = LocalTime.of(14, 0);
        LocalTime end = LocalTime.of(16, 0);

        Creneau existing = Creneau.builder()
                .id(UUID.randomUUID())
                .emploi(emploi)
                .date(date)
                .heureDebut(LocalTime.of(14, 30))
                .heureFin(LocalTime.of(15, 0))
                .build();

        when(creneauRepository.findOverlappingCreneaux(doctorId, date, start, end))
                .thenReturn(List.of(existing));

        IndisponibiliteRequest req = new IndisponibiliteRequest(
                date, date, start, end, "Réunion", "Réunion", "none", TypeCreneau.REUNION, "Salle 1"
        );

        assertThrows(IllegalStateException.class, () -> emploiService.addIndisponibilite(doctorId, req));
    }

    @Test
    void testUpdateCreneauStatut() {
        UUID creneauId = UUID.randomUUID();
        Creneau c = Creneau.builder()
                .id(creneauId)
                .emploi(emploi)
                .date(LocalDate.now())
                .heureDebut(LocalTime.of(9, 0))
                .heureFin(LocalTime.of(9, 30))
                .type(TypeCreneau.RENDEZ_VOUS)
                .statut(StatutCreneau.EN_ATTENTE)
                .build();

        when(creneauRepository.findById(creneauId)).thenReturn(Optional.of(c));
        when(creneauRepository.save(any(Creneau.class))).thenAnswer(inv -> inv.getArgument(0));

        CreneauResponse updated = emploiService.updateCreneauStatut(creneauId, StatutCreneau.CONFIRME);

        assertNotNull(updated);
        assertEquals(StatutCreneau.CONFIRME, updated.statut());
    }
}
