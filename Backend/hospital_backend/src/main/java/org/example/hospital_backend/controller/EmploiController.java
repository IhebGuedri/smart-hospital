package org.example.hospital_backend.controller;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.*;
import org.example.hospital_backend.entity.Doctor;
import org.example.hospital_backend.repository.DoctorRepository;
import org.example.hospital_backend.service.EmploiService;
import org.example.hospital_backend.service.RendezVousService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping({"/api/emplois", "/emplois"})
@RequiredArgsConstructor
@CrossOrigin(origins = {"http://localhost:5173", "http://localhost:3000"}, allowCredentials = "true")
public class EmploiController {

    private final EmploiService emploiService;
    private final RendezVousService rendezVousService;
    private final DoctorRepository doctorRepository;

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

    @GetMapping({"/doctor/{doctorId}", "/me"})
    public ResponseEntity<EmploiResponse> getDoctorSchedule(
            @PathVariable(value = "doctorId", required = false) String doctorIdStr,
            @RequestParam(value = "startDate", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate startDate,
            @RequestParam(value = "endDate", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate endDate,
            Principal principal
    ) {
        String idToResolve = doctorIdStr != null ? doctorIdStr : "me";
        UUID doctorId = resolveDoctorId(idToResolve, principal);
        EmploiResponse response = emploiService.getDoctorSchedule(doctorId, startDate, endDate);
        return ResponseEntity.ok(response);
    }

    @PostMapping({"/doctor/{doctorId}/indisponibilite", "/me/indisponibilite"})
    public ResponseEntity<List<CreneauResponse>> addIndisponibilite(
            @PathVariable(value = "doctorId", required = false) String doctorIdStr,
            @RequestBody IndisponibiliteRequest req,
            Principal principal
    ) {
        String idToResolve = doctorIdStr != null ? doctorIdStr : "me";
        UUID doctorId = resolveDoctorId(idToResolve, principal);
        List<CreneauResponse> created = emploiService.addIndisponibilite(doctorId, req);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PostMapping({"/doctor/{doctorId}/rendez-vous", "/me/rendez-vous"})
    public ResponseEntity<CreneauResponse> createDoctorRendezVous(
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

        CreneauResponse created = rendezVousService.createRendezVous(finalReq);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PatchMapping("/creneaux/{creneauId}/statut")
    public ResponseEntity<CreneauResponse> updateStatut(
            @PathVariable UUID creneauId,
            @RequestBody UpdateStatutRequest req
    ) {
        if (req.statut() == null) {
            return ResponseEntity.badRequest().build();
        }
        CreneauResponse updated = emploiService.updateCreneauStatut(creneauId, req.statut());
        return ResponseEntity.ok(updated);
    }

    @DeleteMapping("/creneaux/{creneauId}")
    public ResponseEntity<Void> deleteCreneau(@PathVariable UUID creneauId) {
        emploiService.deleteCreneau(creneauId);
        return ResponseEntity.noContent().build();
    }
}
