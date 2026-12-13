package org.example.hospital_backend.service;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.dto.DoctorProfileResponse;
import org.example.hospital_backend.dto.DoctorResponse;
import org.example.hospital_backend.dto.DoctorUpdateRequest;
import org.example.hospital_backend.dto.PatientLoginRequest;
import org.example.hospital_backend.dto.StaffLoginRequest;
import org.example.hospital_backend.dto.TokenResponse;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.DoctorRepository;

import java.util.List;
import java.util.UUID;
import org.example.hospital_backend.repository.PatientRepository;
import org.example.hospital_backend.repository.PersonnelRepository;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class UserService {

    private final PatientRepository patientRepository;
    private final BCryptPasswordEncoder passwordEncoder=new BCryptPasswordEncoder(12);;
    private final PersonnelRepository personnelRepository;
    private final AuthenticationManager authenticationManager;
    private final JWTService jwtService;
    private final DoctorRepository doctorRepository;

    public String generateUniqueMatricule() {
        int year = java.time.Year.now().getValue();
        String candidate;
        do {
            int randomNum = java.util.concurrent.ThreadLocalRandom.current().nextInt(100, 999);
            candidate = String.format("MAT-%d-%03d", year, randomNum);
        } while (doctorRepository.existsByMatricule(candidate));
        return candidate;
    }

    public Personnel registerPersonnel(Personnel p) {
        if (personnelRepository.findByEmail(p.getEmail()).isPresent()) {
            throw new IllegalArgumentException("Email already used");
        }
        if (p instanceof Doctor d) {
            if (d.getMatricule() == null || d.getMatricule().isBlank() || doctorRepository.existsByMatricule(d.getMatricule())) {
                d.setMatricule(generateUniqueMatricule());
            }
        }
        p.setPassword(passwordEncoder.encode(p.getPassword()));
        return personnelRepository.save(p);
    }

    public Doctor createDoctor(Doctor doctor) {
        if (personnelRepository.findByEmail(doctor.getEmail()).isPresent()) {
            throw new IllegalArgumentException("Email already used");
        }
        if (doctor.getMatricule() == null || doctor.getMatricule().isBlank() || doctorRepository.existsByMatricule(doctor.getMatricule())) {
            doctor.setMatricule(generateUniqueMatricule());
        }
        doctor.setPassword(passwordEncoder.encode(doctor.getPassword()));
        return doctorRepository.save(doctor);
    }

    public Patient registerPatient(Patient p) {
        if (patientRepository.findByCin(p.getCin()).isPresent())
            throw new IllegalArgumentException("CIN already registered");
        return patientRepository.save(p);
    }

    public TokenResponse verify(StaffLoginRequest req) {
        authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(req.email(), req.password()));

        Personnel p = personnelRepository.findByEmail(req.email()).orElseThrow();
        return new TokenResponse(jwtService.generateToken(p.getEmail(), p.getRole()),
                p.getRole().name());
    }

    public TokenResponse verifyPatient(PatientLoginRequest req) {
        Patient p = patientRepository.findByCin(req.cin())
                .orElseThrow(() -> new BadCredentialsException("Invalid CIN"));
        return new TokenResponse(jwtService.generateToken(p.getCin(), Role.PATIENT),
                Role.PATIENT.name());
    }

    public DoctorProfileResponse getProfileByEmail(String userEmail) {
        if (userEmail == null || userEmail.isBlank()) {
            throw new IllegalArgumentException("Identifiant requis");
        }
        String idClean = userEmail.trim();

        return doctorRepository.findByEmail(idClean)
                .map(doctor -> new DoctorProfileResponse(
                        doctor.getId(),
                        doctor.getName(),
                        doctor.getAge(),
                        doctor.getEmail(),
                        doctor.getRole(),
                        doctor.getSpeciality(),
                        null
                ))
                .orElseGet(() -> personnelRepository.findByEmail(idClean)
                        .map(personnel -> new DoctorProfileResponse(
                                personnel.getId(),
                                personnel.getName(),
                                personnel.getAge(),
                                personnel.getEmail(),
                                personnel.getRole(),
                                null,
                                null
                        ))
                        .orElseGet(() -> patientRepository.findByCin(idClean)
                                .map(patient -> new DoctorProfileResponse(
                                        patient.getId(),
                                        patient.getName(),
                                        patient.getAge(),
                                        null,
                                        patient.getRole() != null ? patient.getRole() : Role.PATIENT,
                                        null,
                                        patient.getCin()
                                ))
                                .orElseThrow(() -> new RuntimeException("Utilisateur non trouvé avec l'identifiant : " + idClean))
                        )
                );
    }

    public List<DoctorResponse> getAllDoctors() {
        return doctorRepository.findAll().stream()
                .map(d -> {
                    String matricule = d.getMatricule();
                    if (matricule == null || matricule.isBlank()) {
                        matricule = "MAT-" + (d.getId() != null ? d.getId().toString().replace("-", "").substring(0, 7).toUpperCase() : "2025-001");
                    }
                    return new DoctorResponse(
                            d.getId(),
                            d.getName(),
                            d.getEmail(),
                            d.getAge(),
                            d.getRole(),
                            d.getSpeciality(),
                            d.getTelephonePoste(),
                            matricule
                    );
                })
                .toList();
    }

    public DoctorResponse updateDoctor(UUID id, DoctorUpdateRequest req) {
        Doctor doctor = doctorRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Médecin non trouvé avec l'id : " + id));

        if (req.nom() != null && !req.nom().isBlank()) {
            doctor.setName(req.nom());
        }
        if (req.email() != null && !req.email().isBlank()) {
            personnelRepository.findByEmail(req.email()).ifPresent(other -> {
                if (!other.getId().equals(doctor.getId())) {
                    throw new IllegalArgumentException("Email already used");
                }
            });
            doctor.setEmail(req.email());
        }
        if (req.age() != null && req.age() > 0) {
            doctor.setAge(req.age());
        }
        if (req.specialite() != null) {
            doctor.setSpeciality(req.specialite());
        }
        if (req.telephonePoste() != null) {
            doctor.setTelephonePoste(req.telephonePoste());
        }

        Doctor saved = doctorRepository.save(doctor);
        String matricule = saved.getMatricule();
        if (matricule == null || matricule.isBlank()) {
            matricule = "MAT-" + (saved.getId() != null ? saved.getId().toString().replace("-", "").substring(0, 7).toUpperCase() : "2025-001");
        }

        return new DoctorResponse(
                saved.getId(),
                saved.getName(),
                saved.getEmail(),
                saved.getAge(),
                saved.getRole(),
                saved.getSpeciality(),
                saved.getTelephonePoste(),
                matricule
        );
    }

    public void deleteDoctor(UUID id) {
        doctorRepository.deleteById(id);
    }
}