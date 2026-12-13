package org.example.hospital_backend.controller;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.InternalRapportRequest;
import org.example.hospital_backend.service.RapportService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

/**
 * Endpoints service-à-service appelés par le service IA (FastAPI).
 * Pas de JWT : protégé par l'en-tête X-Internal-Key (voir InternalKeyFilter).
 */
@RestController
@RequestMapping("/internal")
@RequiredArgsConstructor
public class InternalController {

    private final RapportService rapportService;

    /** POST /internal/rapports — crée ou met à jour (par rendezVousId) le brouillon IA. */
    @PostMapping("/rapports")
    public ResponseEntity<Map<String, UUID>> upsertRapport(@RequestBody InternalRapportRequest req) {
        UUID id = rapportService.upsertFromAi(req);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("id", id));
    }
}
