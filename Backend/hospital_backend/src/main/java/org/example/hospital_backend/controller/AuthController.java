package org.example.hospital_backend.controller;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.DoctorRegisterRequest;
import org.example.hospital_backend.dto.PatientLoginRequest;
import org.example.hospital_backend.dto.PatientRegisterRequest;
import org.example.hospital_backend.dto.CinAuthRequest;
import org.example.hospital_backend.dto.PatientAuthResponse;
import org.example.hospital_backend.service.PatientService;
import org.example.hospital_backend.dto.TokenResponse;
import org.example.hospital_backend.dto.UserResponse;
import org.example.hospital_backend.entity.Doctor;
import org.example.hospital_backend.entity.Patient;
import org.example.hospital_backend.entity.Personnel;
import org.example.hospital_backend.entity.Role;
import org.example.hospital_backend.service.UserService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/auth")
@RequiredArgsConstructor
public class AuthController {

    private final UserService userService;
    private final PatientService patientService;

    /** Application mobile : CIN scannée -> connexion, ou création du dossier puis connexion. */
    @PostMapping("/patient/cin")
    public PatientAuthResponse authenticateWithCin(@RequestBody CinAuthRequest req) {
        return patientService.authenticateByCin(req);
    }

    @PostMapping("/register/patient")
    public UserResponse registerPatient(@RequestBody PatientRegisterRequest req){
        Patient p = new Patient();
        p.setName(req.nom());
        p.setAge(req.age());
        p.setDateNaissance(req.dateNaissance());
        p.setCin(req.cin());
        p.setRole(Role.PATIENT);
        Patient saved = userService.registerPatient(p);
        return new UserResponse(saved.getId(), saved.getName(), "PATIENT");
    }
    @PostMapping("/login/patient")
    public TokenResponse loginPatient(@RequestBody PatientLoginRequest req) {
        return userService.verifyPatient(req);
    }

    @PostMapping("/register/doctor")
    public UserResponse registerDoctor(@RequestBody DoctorRegisterRequest req) {
        Doctor d = new Doctor();
        d.setName(req.nom());
        d.setEmail(req.email());
        d.setAge(req.age() > 0 ? req.age() : 35);
        d.setPassword(req.password() != null && !req.password().isBlank() ? req.password() : "Pass1234!");
        d.setSpeciality(req.specialite());
        d.setTelephonePoste(req.telephonePoste());
        d.setRole(Role.DOCTOR);
        Personnel saved = userService.registerPersonnel(d);
        return new UserResponse(saved.getId(), saved.getName(), "DOCTOR");
    }
}
