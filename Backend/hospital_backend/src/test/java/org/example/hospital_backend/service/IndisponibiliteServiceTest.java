package org.example.hospital_backend.service;

import org.example.hospital_backend.dto.CreateIndisponibiliteRequest;
import org.example.hospital_backend.dto.DoctorAgendaResponse;
import org.example.hospital_backend.dto.IndisponibiliteResponse;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.*;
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
class IndisponibiliteServiceTest {

    @Mock
    private IndisponibiliteRepository indisponibiliteRepository;

    @Mock
    private RendezVousRepository rendezVousRepository;

    @Mock
    private DoctorRepository doctorRepository;

    @Mock
    private CreneauRepository creneauRepository;

    @Mock
    private EmploiRepository emploiRepository;

    @Mock
    private org.example.hospital_backend.repository.RapportMedicalRepository rapportMedicalRepository;

    @InjectMocks
    private IndisponibiliteService indisponibiliteService;

    private Doctor doctor;
    private UUID doctorId;

    @BeforeEach
    void setUp() {
        doctorId = UUID.randomUUID();
        doctor = new Doctor();
        doctor.setId(doctorId);
        doctor.setName("Dr. Khaoula Dimessi");
        doctor.setSpeciality(Speciality.CARDIOLOGY);
    }

    @Test
    void testAddIndisponibilite_Success() {
        when(doctorRepository.findById(doctorId)).thenReturn(Optional.of(doctor));

        LocalDate date = LocalDate.now();
        LocalTime start = LocalTime.of(14, 0);
        LocalTime end = LocalTime.of(16, 0);

        when(rendezVousRepository.findOverlappingRendezVous(doctorId, date, start, end))
                .thenReturn(Collections.emptyList());
        when(indisponibiliteRepository.findOverlappingIndisponibilites(doctorId, date, start, end))
                .thenReturn(Collections.emptyList());
        when(emploiRepository.findByDoctorId(doctorId)).thenReturn(Optional.empty());

        when(indisponibiliteRepository.save(any(Indisponibilite.class))).thenAnswer(inv -> {
            Indisponibilite i = inv.getArgument(0);
            i.setId(UUID.randomUUID());
            return i;
        });

        CreateIndisponibiliteRequest req = new CreateIndisponibiliteRequest(
                date, date, date, start, end, start, end, "Congé", "Congé", "Congé annuel", null, false, "none"
        );

        List<IndisponibiliteResponse> res = indisponibiliteService.addIndisponibilite(doctorId, req);

        assertNotNull(res);
        assertEquals(1, res.size());
        assertEquals("Congé", res.get(0).motif());
        verify(indisponibiliteRepository, times(1)).save(any(Indisponibilite.class));
    }

    @Test
    void testAddIndisponibilite_ConflictWithPatientAppointmentThrowsException() {
        when(doctorRepository.findById(doctorId)).thenReturn(Optional.of(doctor));

        LocalDate date = LocalDate.now();
        LocalTime start = LocalTime.of(10, 0);
        LocalTime end = LocalTime.of(11, 0);

        RendezVous conflictingRdv = RendezVous.builder()
                .id(UUID.randomUUID())
                .dateRendezVous(date)
                .heureDebut(LocalTime.of(10, 0))
                .heureFin(LocalTime.of(10, 30))
                .statut("CONFIRME")
                .build();

        when(rendezVousRepository.findOverlappingRendezVous(doctorId, date, start, end))
                .thenReturn(List.of(conflictingRdv));

        CreateIndisponibiliteRequest req = new CreateIndisponibiliteRequest(
                date, date, date, start, end, start, end, "Réunion", "Réunion", "Réunion", null, false, "none"
        );

        assertThrows(IllegalStateException.class, () -> indisponibiliteService.addIndisponibilite(doctorId, req));
        verify(indisponibiliteRepository, never()).save(any());
    }

    @Test
    void testAddIndisponibilite_ConflictWithExistingUnavailabilityThrowsException() {
        when(doctorRepository.findById(doctorId)).thenReturn(Optional.of(doctor));

        LocalDate date = LocalDate.now();
        LocalTime start = LocalTime.of(8, 0);
        LocalTime end = LocalTime.of(9, 0);

        when(rendezVousRepository.findOverlappingRendezVous(doctorId, date, start, end))
                .thenReturn(Collections.emptyList());

        Indisponibilite existingIndispo = Indisponibilite.builder()
                .id(UUID.randomUUID())
                .date(date)
                .heureDebut(start)
                .heureFin(end)
                .motif("Garde")
                .build();

        when(indisponibiliteRepository.findOverlappingIndisponibilites(doctorId, date, start, end))
                .thenReturn(List.of(existingIndispo));

        CreateIndisponibiliteRequest req = new CreateIndisponibiliteRequest(
                date, date, date, start, end, start, end, "Staff", "Staff", "Staff", null, false, "none"
        );

        assertThrows(IllegalStateException.class, () -> indisponibiliteService.addIndisponibilite(doctorId, req));
        verify(indisponibiliteRepository, never()).save(any());
    }

    @Test
    void testDeleteIndisponibilite() {
        UUID id = UUID.randomUUID();
        Indisponibilite indispo = Indisponibilite.builder()
                .id(id)
                .doctor(doctor)
                .date(LocalDate.now())
                .heureDebut(LocalTime.of(9, 0))
                .heureFin(LocalTime.of(10, 0))
                .motif("Absence")
                .build();

        when(indisponibiliteRepository.findById(id)).thenReturn(Optional.of(indispo));
        when(creneauRepository.findAll()).thenReturn(Collections.emptyList());

        indisponibiliteService.deleteIndisponibilite(id);

        verify(indisponibiliteRepository, times(1)).delete(indispo);
    }

    @Test
    void testGetDoctorAgenda_CombinesAppointmentsAndUnavailabilities() {
        when(doctorRepository.findById(doctorId)).thenReturn(Optional.of(doctor));

        LocalDate monday = LocalDate.now().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        LocalDate sunday = monday.plusDays(6);

        Indisponibilite ind = Indisponibilite.builder()
                .id(UUID.randomUUID())
                .doctor(doctor)
                .date(monday)
                .heureDebut(LocalTime.of(8, 0))
                .heureFin(LocalTime.of(9, 0))
                .motif("Staff Clinique")
                .titre("Staff Clinique")
                .lieuExamen("Salle 3B")
                .build();

        RendezVous rdv = RendezVous.builder()
                .id(UUID.randomUUID())
                .doctor(doctor)
                .dateRendezVous(monday)
                .heureDebut(LocalTime.of(9, 0))
                .heureFin(LocalTime.of(9, 30))
                .statut("CONFIRME")
                .patientNom("Yasmine Dridi")
                .motif("Bilan")
                .build();

        when(indisponibiliteRepository.findDoctorIndisponibilitesBetween(doctorId, monday, sunday))
                .thenReturn(List.of(ind));
        when(rendezVousRepository.findDoctorRendezVousBetween(doctorId, monday, sunday))
                .thenReturn(List.of(rdv));

        DoctorAgendaResponse response = indisponibiliteService.getDoctorAgenda(doctorId, monday, sunday);

        assertNotNull(response);
        assertEquals(2, response.totalCreneaux());
        assertEquals(1, response.confirmeCount());
        assertEquals(1, response.indisponibleCount());
        assertEquals(2, response.items().size());
        assertEquals("REUNION", response.items().get(0).type());
        assertEquals("RENDEZ_VOUS", response.items().get(1).type());
    }
}
