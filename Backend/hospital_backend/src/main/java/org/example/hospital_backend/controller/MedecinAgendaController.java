package org.example.hospital_backend.controller;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.*;
import org.example.hospital_backend.entity.Doctor;
import org.example.hospital_backend.entity.StatutCreneau;
import org.example.hospital_backend.repository.DoctorRepository;
import org.example.hospital_backend.service.DossierService;
import org.example.hospital_backend.service.IndisponibiliteService;
import org.example.hospital_backend.service.RapportService;
import org.example.hospital_backend.service.RendezVousService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping({"/api/medecins", "/medecins"})
@RequiredArgsConstructor
@CrossOrigin(origins = {"http://localhost:5173", "http://localhost:3000"}, allowCredentials = "true")
public class MedecinAgendaController {

    private final IndisponibiliteService indisponibiliteService;
    private final RendezVousService rendezVousService;
    private final DoctorRepository doctorRepository;
    private final RapportService rapportService;
    private final DossierService dossierService;

    private Doctor currentDoctor(Principal principal) {
        if (principal == null || principal.getName() == null) {
            throw new IllegalArgumentException("Utilisateur non authentifié.");
        }
        return doctorRepository.findByEmail(principal.getName().trim())
                .orElseThrow(() -> new IllegalArgumentException("Profil médecin non trouvé pour : " + principal.getName()));
    }

    private UUID resolveDoctorId(String doctorIdStr, Principal principal) {
        if ("me".equalsIgnoreCase(doctorIdStr)) {
            if (principal == null || principal.getName() == null) {
                throw new IllegalArgumentException("Utilisateur non authentifié.");
            }
            Doctor doc = doctorRepository.findByEmail(principal.getName().trim())
                    .orElseThrow(() -> new IllegalArgumentException("Profil médecin non trouvé pour : " + principal.getName()));
            return doc.getId();
        }
        return UUID.fromString(doctorIdStr);
    }

    /**
     * Combined Calendar: Merges both doctor Indisponibilite and patient RendezVous
     * GET /api/medecins/{doctorId}/agenda?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
     */
    @GetMapping({"/{doctorId}/agenda", "/me/agenda"})
    public ResponseEntity<DoctorAgendaResponse> getDoctorAgenda(
            @PathVariable(value = "doctorId", required = false) String doctorIdStr,
            @RequestParam(value = "startDate", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate startDate,
            @RequestParam(value = "endDate", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate endDate,
            Principal principal
    ) {
        String idToResolve = doctorIdStr != null ? doctorIdStr : "me";
        UUID doctorId = resolveDoctorId(idToResolve, principal);
        DoctorAgendaResponse agenda = indisponibiliteService.getDoctorAgenda(doctorId, startDate, endDate);
        return ResponseEntity.ok(agenda);
    }

    /**
     * POST /api/medecins/{doctorId}/indisponibilites
     * Add doctor unavailability / days off / blocked hours
     */
    @PostMapping({"/{doctorId}/indisponibilites", "/me/indisponibilites"})
    public ResponseEntity<List<IndisponibiliteResponse>> addIndisponibilite(
            @PathVariable(value = "doctorId", required = false) String doctorIdStr,
            @RequestBody CreateIndisponibiliteRequest req,
            Principal principal
    ) {
        String idToResolve = doctorIdStr != null ? doctorIdStr : "me";
        UUID doctorId = resolveDoctorId(idToResolve, principal);
        List<IndisponibiliteResponse> responses = indisponibiliteService.addIndisponibilite(doctorId, req);
        return ResponseEntity.status(HttpStatus.CREATED).body(responses);
    }

    /**
     * DELETE /api/medecins/indisponibilites/{id}
     * Remove doctor unavailability slot
     */
    @DeleteMapping("/indisponibilites/{id}")
    public ResponseEntity<Void> deleteIndisponibilite(@PathVariable UUID id) {
        indisponibiliteService.deleteIndisponibilite(id);
        return ResponseEntity.noContent().build();
    }

    /**
     * POST /api/medecins/{doctorId}/rendez-vous
     * Book patient appointment with doctor
     */
    @PostMapping({"/{doctorId}/rendez-vous", "/me/rendez-vous"})
    public ResponseEntity<CreneauResponse> createRendezVous(
            @PathVariable(value = "doctorId", required = false) String doctorIdStr,
            @RequestBody CreateRendezVousRequest req,
            Principal principal
    ) {
        String idToResolve = doctorIdStr != null ? doctorIdStr : "me";
        UUID doctorId = resolveDoctorId(idToResolve, principal);

        CreateRendezVousRequest finalReq = new CreateRendezVousRequest(
                doctorId,
                req.patientId(),
                req.patientNom(),
                req.date(),
                req.heureDebut(),
                req.heureFin(),
                req.motif(),
                req.lieuExamen(),
                req.statut(),
                req.dossierNumero(),
                req.patientAge(),
                req.bloodGroup(),
                req.allergy(),
                req.patientPhoto(),
                req.scoreGrace(),
                req.pulse(),
                req.bp(),
                req.spo2()
        );

        CreneauResponse res = rendezVousService.createRendezVous(finalReq);
        return ResponseEntity.status(HttpStatus.CREATED).body(res);
    }

    /**
     * PATCH /api/medecins/rendez-vous/{id}/statut
     * Update appointment status (e.g. CONFIRME, ANNULE)
     */
    @PatchMapping("/rendez-vous/{id}/statut")
    public ResponseEntity<CreneauResponse> updateRendezVousStatut(
            @PathVariable UUID id,
            @RequestBody UpdateStatutRequest req
    ) {
        StatutCreneau st = req.statut() != null ? req.statut() : StatutCreneau.CONFIRME;
        CreneauResponse res = rendezVousService.updateRendezVousStatut(id, st);
        return ResponseEntity.ok(res);
    }

    /**
     * GET /medecins/me/rendez-vous/{id}/rapport
     * Rapport (brouillon IA ou validé) du rendez-vous. 404 si aucun, 403 si autre médecin.
     */
    @GetMapping("/me/rendez-vous/{id}/rapport")
    @PreAuthorize("hasRole('DOCTOR')")
    public RapportDto getRapport(@PathVariable UUID id, Principal principal) {
        return rapportService.getForDoctor(id, currentDoctor(principal).getId());
    }

    /**
     * PUT /medecins/me/rendez-vous/{id}/rapport
     * Valide (ou re-modifie) le rapport après la consultation. 409 si le rendez-vous est dans le futur.
     * Les champs IA (resume, maladiesProbables, sourceDiagnostic) ne sont jamais écrasés.
     */
    @PutMapping("/me/rendez-vous/{id}/rapport")
    @PreAuthorize("hasRole('DOCTOR')")
    public RapportDto validerRapport(@PathVariable UUID id, @RequestBody ValiderRapportRequest req, Principal principal) {
        return rapportService.validate(id, currentDoctor(principal), req);
    }

    /** GET /medecins/patients/{patientId}/historique — rapports validés du patient (plus récent d'abord). */
    @GetMapping("/patients/{patientId}/historique")
    @PreAuthorize("hasAnyRole('DOCTOR','ADMIN')")
    public List<HistoriqueItemDto> historiquePatient(@PathVariable UUID patientId) {
        return rapportService.historiqueForDoctor(patientId);
    }

    /** GET /medecins/me/patients — patients ayant un rendez-vous avec le médecin connecté. */
    @GetMapping("/me/patients")
    @PreAuthorize("hasRole('DOCTOR')")
    public List<PatientSummaryDto> mesPatients(Principal principal) {
        return dossierService.patientsOf(currentDoctor(principal));
    }

    /** GET /medecins/patients/{patientId}/dossier — dossier médical complet (403 si aucun RDV avec ce patient). */
    @GetMapping("/patients/{patientId}/dossier")
    @PreAuthorize("hasRole('DOCTOR')")
    public DossierMedicalDto dossierPatient(@PathVariable UUID patientId, Principal principal) {
        return dossierService.forDoctor(patientId, currentDoctor(principal));
    }

    /** PUT /medecins/patients/{patientId}/dossier — met à jour antécédents, allergies, traitements… */
    @PutMapping("/patients/{patientId}/dossier")
    @PreAuthorize("hasRole('DOCTOR')")
    public DossierMedicalDto majDossier(@PathVariable UUID patientId, @RequestBody DossierUpdateRequest req,
                                        Principal principal) {
        return dossierService.update(patientId, currentDoctor(principal), req);
    }
}
