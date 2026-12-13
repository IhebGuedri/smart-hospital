package org.example.hospital_backend.controller;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Gestion du robot guide, réservée à l'administrateur : enregistrer un trajet, tester Aller / Retour,
 * renommer, supprimer, lier une salle à un médecin, STOP, suivi des guidages.
 * Relais vers le serveur du robot (robot_mqtt/raspberry/app.py) avec la clé X-Robot-Key :
 * le principe de navigation (enregistrement à la télécommande puis rejeu du trajet) ne change pas.
 */
@RestController
@RequestMapping({"/admin/robot", "/api/admin/robot"})
@PreAuthorize("hasRole('ADMIN')")
public class RobotAdminController {

    private static final Pattern ERROR = Pattern.compile("\"error\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"");

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();
    private final String robotUrl;
    private final String robotKey;

    public RobotAdminController(@Value("${robot.url:http://localhost:5000}") String robotUrl,
                                @Value("${robot.api-key:}") String robotKey) {
        this.robotUrl = robotUrl.replaceAll("/+$", "");
        this.robotKey = robotKey;
    }

    @GetMapping("/state")
    public ResponseEntity<String> state() { return forward("GET", "/api/state", null); }

    @PostMapping("/record/start")
    public ResponseEntity<String> recordStart(@RequestBody String body) { return forward("POST", "/api/record/start", body); }

    @PostMapping("/record/stop")
    public ResponseEntity<String> recordStop() { return forward("POST", "/api/record/stop", "{}"); }

    @PostMapping("/stop")
    public ResponseEntity<String> stop() { return forward("POST", "/api/stop", "{}"); }

    @PostMapping("/ping")
    public ResponseEntity<String> ping() { return forward("POST", "/api/ping", "{}"); }

    @PostMapping("/guide/reset")
    public ResponseEntity<String> guideReset() { return forward("POST", "/api/guide/reset", "{}"); }

    @PostMapping("/rooms/{id}/go")
    public ResponseEntity<String> go(@PathVariable int id) { return forward("POST", "/api/rooms/" + id + "/go", "{}"); }

    @PostMapping("/rooms/{id}/return")
    public ResponseEntity<String> back(@PathVariable int id) { return forward("POST", "/api/rooms/" + id + "/return", "{}"); }

    @PostMapping("/rooms/{id}/rename")
    public ResponseEntity<String> rename(@PathVariable int id, @RequestBody String body) {
        return forward("POST", "/api/rooms/" + id + "/rename", body);
    }

    @PostMapping("/rooms/{id}/doctor")
    public ResponseEntity<String> doctor(@PathVariable int id, @RequestBody String body) {
        return forward("POST", "/api/rooms/" + id + "/doctor", body);
    }

    @DeleteMapping("/rooms/{id}")
    public ResponseEntity<String> delete(@PathVariable int id) { return forward("DELETE", "/api/rooms/" + id, null); }

    private ResponseEntity<String> forward(String method, String path, String body) {
        HttpRequest.Builder req = HttpRequest.newBuilder(URI.create(robotUrl + path))
                .timeout(Duration.ofSeconds(8))
                .header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody()
                        : HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8));
        if (!robotKey.isBlank()) req.header("X-Robot-Key", robotKey);
        try {
            HttpResponse<String> res = http.send(req.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            String out = res.body();
            if (res.statusCode() >= 400) {   // {"error": "..."} du robot -> {"message": "..."} (format du front)
                Matcher m = ERROR.matcher(out == null ? "" : out);
                out = "{\"message\":\"" + (m.find() ? m.group(1) : "Erreur du robot (HTTP " + res.statusCode() + ").") + "\"}";
            }
            return ResponseEntity.status(res.statusCode()).contentType(MediaType.APPLICATION_JSON).body(out);
        } catch (IOException e) {
            return unavailable();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return unavailable();
        }
    }

    private ResponseEntity<String> unavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).contentType(MediaType.APPLICATION_JSON)
                .body("{\"message\":\"Serveur du robot injoignable (" + robotUrl + "). Vérifie que robot_mqtt/raspberry/app.py tourne.\"}");
    }
}
