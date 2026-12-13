package org.example.hospital_backend.controller;

import org.example.hospital_backend.dto.DoctorProfileResponse;
import org.example.hospital_backend.service.UserService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;

@RestController
@RequestMapping({"/api/me", "/me"})
public class UserProfileController {

    private final UserService userService;

    public UserProfileController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping
    public ResponseEntity<DoctorProfileResponse> getMyProfile(Principal principal, Authentication authentication) {
        String identifier = principal != null ? principal.getName() : (authentication != null ? authentication.getName() : null);
        if (identifier == null || identifier.isBlank()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        try {
            DoctorProfileResponse profile = userService.getProfileByEmail(identifier);
            return ResponseEntity.ok(profile);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).build();
        } catch (RuntimeException e) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).build();
        }
    }
}