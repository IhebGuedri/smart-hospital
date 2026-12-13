package org.example.hospital_backend.service;

import org.example.hospital_backend.dto.CreneauResponse;
import org.example.hospital_backend.dto.CreateRendezVousRequest;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class RendezVousServiceTest {

    @Mock
    private RendezVousRepository rendezVousRepository;

    @Mock
    private IndisponibiliteRepository indisponibiliteRepository;

    @Mock
    private CreneauRepository creneauRepository;

    @Mock
    private DoctorRepository doctorRepository;

    @Mock
    private PatientRepository patientRepository;

    @Mock
    private EmploiService emploiService;

    @InjectMocks
    private RendezVousService rendezVousService;

    private Doctor doctor;
    private Emploi emploi;
    private UUID doctorId;

    @BeforeEach
    void setUp() {
        doctorId = UUID.randomUUID();
        doctor = new Doctor();
        doctor.setId(doctorId);
        doctor.setName("Dr. Khaoula Dimessi");

        emploi = new Emploi();
        emploi.setId(UUID.randomUUID());
        emploi.setDoctor(doctor);
    }

    @Test
    void testCreateRendezVous_SuccessAndAutoSyncWithEmploi() {
        when(doctorRepository.findById(doctorId)).thenReturn(Optional.of(doctor));
        when(emploiService.getOrCreateEmploi(doctorId)).thenReturn(emploi);

        LocalDate date = LocalDate.now();
        LocalTime start = LocalTime.of(10, 0);
        LocalTime end = LocalTime.of(10, 30);

        when(indisponibiliteRepository.findOverlappingIndisponibilites(doctorId, date, start, end))
                .thenReturn(Collections.emptyList());
        when(rendezVousRepository.findOverlappingRendezVous(doctorId, date, start, end))
                .thenReturn(Collections.emptyList());
        when(creneauRepository.findOverlappingCreneaux(doctorId, date, start, end))
                .thenReturn(Collections.emptyList());

        when(rendezVousRepository.save(any(RendezVous.class))).thenAnswer(inv -> {
            RendezVous r = inv.getArgument(0);
            r.setId(UUID.randomUUID());
            return r;
        });

        when(creneauRepository.save(any(Creneau.class))).thenAnswer(inv -> {
            Creneau c = inv.getArgument(0);
            c.setId(UUID.randomUUID());
            return c;
        });

        when(emploiService.mapToCreneauResponse(any(Creneau.class))).thenAnswer(inv -> {
            Creneau c = inv.getArgument(0);
            return new CreneauResponse(
                    c.getId(),
                    emploi.getId(),
                    doctorId,
                    c.getDate(),
                    c.getHeureDebut().toString(),
                    c.getHeureFin().toString(),
                    c.getType(),
                    c.getStatut(),
                    c.getTitre(),
                    c.getMotif(),
                    c.getLieuExamen(),
                    c.getRendezVous() != null ? c.getRendezVous().getId() : null,
                    null,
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
        });

        CreateRendezVousRequest req = new CreateRendezVousRequest(
                doctorId,
                null,
                "Amine Trabelsi",
                date,
                start,
                end,
                "Douleur thoracique",
                "Box Triage 2",
                StatutCreneau.URGENCE_IA,
                "#DOS-2024-892",
                "42 ans",
                "Groupe O+",
                "Pénicilline",
                null,
                142,
                "104",
                "155/95",
                "96%"
        );

        CreneauResponse res = rendezVousService.createRendezVous(req);

        assertNotNull(res);
        assertEquals("Amine Trabelsi", res.patientNom());
        assertEquals(StatutCreneau.URGENCE_IA, res.statut());
        assertEquals(TypeCreneau.RENDEZ_VOUS, res.type());

        verify(rendezVousRepository, times(1)).save(any(RendezVous.class));
        verify(creneauRepository, times(1)).save(any(Creneau.class));
    }

    @Test
    void testCreateRendezVous_DoctorUnavailabilityPreventsBooking() {
        when(doctorRepository.findById(doctorId)).thenReturn(Optional.of(doctor));

        LocalDate date = LocalDate.now();
        LocalTime start = LocalTime.of(10, 0);
        LocalTime end = LocalTime.of(10, 30);

        Indisponibilite indispo = Indisponibilite.builder()
                .id(UUID.randomUUID())
                .date(date)
                .heureDebut(start)
                .heureFin(end)
                .motif("Congé")
                .build();

        when(indisponibiliteRepository.findOverlappingIndisponibilites(doctorId, date, start, end))
                .thenReturn(List.of(indispo));

        CreateRendezVousRequest req = new CreateRendezVousRequest(
                doctorId,
                null,
                "Patient Test",
                date,
                start,
                end,
                "Consultation",
                "Box 1",
                StatutCreneau.CONFIRME,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null
        );

        assertThrows(IllegalStateException.class, () -> rendezVousService.createRendezVous(req));
        verify(rendezVousRepository, never()).save(any());
        verify(creneauRepository, never()).save(any());
    }
}
