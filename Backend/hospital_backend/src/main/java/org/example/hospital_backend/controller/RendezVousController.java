package org.example.hospital_backend.controller;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.CreneauResponse;
import org.example.hospital_backend.dto.CreateRendezVousRequest;
import org.example.hospital_backend.dto.UpdateStatutRequest;
import org.example.hospital_backend.service.RendezVousService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping({"/api/rendez-vous", "/rendez-vous"})
@RequiredArgsConstructor
@CrossOrigin(origins = {"http://localhost:5173", "http://localhost:3000"}, allowCredentials = "true")
public class RendezVousController {

    private final RendezVousService rendezVousService;

    @PostMapping
    public ResponseEntity<CreneauResponse> createRendezVous(@RequestBody CreateRendezVousRequest req) {
        CreneauResponse response = rendezVousService.createRendezVous(req);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PatchMapping("/{id}/statut")
    public ResponseEntity<CreneauResponse> updateStatut(
            @PathVariable UUID id,
            @RequestBody UpdateStatutRequest req
    ) {
        CreneauResponse response = rendezVousService.updateRendezVousStatut(id, req.statut());
        return ResponseEntity.ok(response);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> cancelRendezVous(@PathVariable UUID id) {
        rendezVousService.cancelRendezVous(id);
        return ResponseEntity.noContent().build();
    }
}
