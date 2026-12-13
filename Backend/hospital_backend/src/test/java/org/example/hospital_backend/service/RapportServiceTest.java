package org.example.hospital_backend.service;

import org.example.hospital_backend.dto.RapportDto;
import org.example.hospital_backend.dto.ValiderRapportRequest;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.PatientRepository;
import org.example.hospital_backend.repository.RapportMedicalRepository;
import org.example.hospital_backend.repository.RendezVousRepository;
import org.example.hospital_backend.repository.SessionChatRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class RapportServiceTest {

    private final RapportMedicalRepository rapportRepo = mock(RapportMedicalRepository.class);
    private final RendezVousRepository rdvRepo = mock(RendezVousRepository.class);
    private final ObjectMapper mapper = new ObjectMapper();
    private RapportService service;

    private Doctor doctor;
    private RendezVous rdv;
    private RapportMedical rapport;

    @BeforeEach
    void setUp() {
        service = new RapportService(rapportRepo, rdvRepo, mock(SessionChatRepository.class),
                mock(PatientRepository.class), mapper, new DossierMedicalUpdater(mapper));
        doctor = new Doctor();
        doctor.setId(UUID.randomUUID());
        doctor.setName("Dr Test");
        Patient patient = new Patient();
        patient.setId(UUID.randomUUID());
        rdv = new RendezVous();
        rdv.setId(UUID.randomUUID());
        rdv.setDoctor(doctor);
        rdv.setPatient(patient);
        rdv.setStatut("EN_ATTENTE");
        rdv.setDateRendezVous(LocalDate.now().minusDays(1));
        rdv.setHeureDebut(LocalTime.of(9, 0));
        rapport = new RapportMedical();
        rapport.setId(UUID.randomUUID());
        rapport.setRendezVous(rdv);
        rapport.setPatient(patient);
        rapport.setStatut(StatutRapport.BROUILLON_IA);
        rapport.setResume("resume IA");
        rapport.setMaladiesProbables("[{\"nom\":\"grippe\"}]");
        rapport.setSourceDiagnostic("modele");
        rapport.setSymptomes("[\"fievre\"]");
        when(rdvRepo.findById(rdv.getId())).thenReturn(Optional.of(rdv));
        when(rapportRepo.findByRendezVousId(rdv.getId())).thenReturn(Optional.of(rapport));
        when(rapportRepo.save(any())).thenAnswer(i -> i.getArgument(0));
    }

    @Test
    void validateSetsDoctorFieldsAndKeepsAiFields() {
        var req = new ValiderRapportRequest("angine", "resume medecin", "notes",
                mapper.valueToTree(List.of("fievre", "toux")));
        RapportDto dto = service.validate(rdv.getId(), doctor, req);

        assertEquals("VALIDE", dto.statut());
        assertEquals("angine", dto.maladieConfirmee());
        assertEquals("Dr Test", dto.valideParNom());
        assertNotNull(dto.dateValidation());
        assertEquals("resume IA", dto.resume());
        assertEquals("modele", dto.sourceDiagnostic());
        assertEquals("grippe", dto.maladiesProbables().get(0).get("nom").asString());
        assertEquals(2, dto.symptomes().size());
        assertEquals("CONFIRME", rdv.getStatut());

        // re-editable once VALIDE
        RapportDto again = service.validate(rdv.getId(), doctor,
                new ValiderRapportRequest("bronchite", null, null, null));
        assertEquals("bronchite", again.maladieConfirmee());
        assertEquals(2, again.symptomes().size());
    }

    @Test
    void validateFutureRdvIsConflict() {
        rdv.setDateRendezVous(LocalDate.now().plusDays(1));
        assertThrows(IllegalStateException.class, () ->
                service.validate(rdv.getId(), doctor, new ValiderRapportRequest("x", null, null, null)));
    }

    @Test
    void otherDoctorIsForbidden() {
        var ex = assertThrows(ResponseStatusException.class, () ->
                service.getForDoctor(rdv.getId(), UUID.randomUUID()));
        assertEquals(403, ex.getStatusCode().value());
    }

    @Test
    void validateConfirmingPredictionMarksConfirmeIa() {
        RapportDto dto = service.validate(rdv.getId(), doctor, new ValiderRapportRequest("Grippe", null, null, null));
        assertEquals("CONFIRME_IA", dto.decisionMedecin());
    }

    @Test
    void validateWithOtherDiseaseMarksModifie() {
        RapportDto dto = service.validate(rdv.getId(), doctor, new ValiderRapportRequest("angine", null, null, null));
        assertEquals("MODIFIE", dto.decisionMedecin());
    }

    @Test
    void validatePrescriptionUpdatesDossierWithoutDuplicates() {
        var presc = mapper.valueToTree(List.of(
                java.util.Map.of("medicament", "Paracétamol", "dosage", "1 g", "posologie", "3x/jour", "duree", "5 jours"),
                java.util.Map.of("medicament", "  ", "dosage", "vide")));
        var dossier = new org.example.hospital_backend.dto.DossierUpdateRequest("O+", "Pénicilline", null, null, null);
        var req = new ValiderRapportRequest("angine", null, null, null, "MODIFIE", presc, dossier);

        RapportDto dto = service.validate(rdv.getId(), doctor, req);
        service.validate(rdv.getId(), doctor, req); // re-validation : pas de doublon

        assertEquals(1, dto.prescription().size());
        DossierMedical d = rdv.getPatient().getDossierMedical();
        assertNotNull(d);
        assertEquals("O+", d.getGroupeSanguin());
        assertEquals("Pénicilline", d.getAllergies());
        var traitements = mapper.readTree(d.getTraitementsEnCours());
        assertEquals(1, traitements.size());
        assertEquals("Paracétamol", traitements.get(0).get("medicament").asString());
        assertEquals(rapport.getId().toString(), traitements.get(0).get("rapportId").asString());
        assertEquals("Dr Test", traitements.get(0).get("medecin").asString());
    }
}
