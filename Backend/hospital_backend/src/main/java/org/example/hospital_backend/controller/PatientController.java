package org.example.hospital_backend.controller;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.*;
import org.example.hospital_backend.service.DisponibiliteService;
import org.example.hospital_backend.service.DossierService;
import org.example.hospital_backend.service.PatientService;
import org.example.hospital_backend.service.RapportService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * API du patient connecté (application mobile + agent LangGraph qui agit avec le jeton du patient).
 * Protégé par SecurityConfig : /patient/** => ROLE_PATIENT. Le sujet du JWT patient est sa CIN.
 */
@RestController
@RequestMapping({"/patient", "/api/patient"})
@RequiredArgsConstructor
public class PatientController {

    private final PatientService patientService;
    private final DisponibiliteService disponibiliteService;
    private final RapportService rapportService;
    private final DossierService dossierService;

    @GetMapping("/me")
    public PatientProfileResponse me(Principal principal) {
        return patientService.profile(principal.getName());
    }

    /** GET /patient/doctors?speciality=CARDIOLOGY */
    @GetMapping("/doctors")
    public List<DoctorResponse> doctors(@RequestParam(value = "speciality", required = false) String speciality) {
        return patientService.doctors(speciality);
    }

    /** GET /patient/doctors/{id}/disponibilites?from=2026-11-27&days=14&limit=20 */
    @GetMapping("/doctors/{doctorId}/disponibilites")
    public List<SlotResponse> disponibilites(
            @PathVariable UUID doctorId,
            @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(value = "days", defaultValue = "14") int days,
            @RequestParam(value = "limit", defaultValue = "20") int limit) {
        return disponibiliteService.freeSlots(doctorId, from, days, Math.max(1, Math.min(limit, 200)));
    }

    @PostMapping("/rendez-vous")
    public ResponseEntity<PatientRendezVousResponse> book(@RequestBody PatientBookingRequest req, Principal principal) {
        return ResponseEntity.status(HttpStatus.CREATED).body(patientService.book(principal.getName(), req));
    }

    @GetMapping("/rendez-vous")
    public List<PatientRendezVousResponse> myRendezVous(Principal principal) {
        return patientService.myRendezVous(principal.getName());
    }

    @DeleteMapping("/rendez-vous/{id}")
    public ResponseEntity<Void> cancel(@PathVariable UUID id, Principal principal) {
        patientService.cancel(principal.getName(), id);
        return ResponseEntity.noContent().build();
    }

    /** GET /patient/historique — consultations validées du patient connecté (sans les notes privées du médecin). */
    @GetMapping("/historique")
    public List<HistoriqueItemDto> historique(Principal principal) {
        return rapportService.historiqueForPatient(patientService.currentPatient(principal.getName()).getId());
    }

    /** GET /patient/dossier — dossier médical du patient connecté (consultations, ordonnances, allergies…). */
    @GetMapping("/dossier")
    public DossierMedicalDto dossier(Principal principal) {
        return dossierService.forPatient(patientService.currentPatient(principal.getName()).getId());
    }
}
