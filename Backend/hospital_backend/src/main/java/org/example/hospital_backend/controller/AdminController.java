package org.example.hospital_backend.controller;

import lombok.AllArgsConstructor;
import org.example.hospital_backend.dto.DoctorRegisterRequest;
import org.example.hospital_backend.dto.DoctorResponse;
import org.example.hospital_backend.dto.DoctorUpdateRequest;
import org.example.hospital_backend.entity.Doctor;
import org.example.hospital_backend.entity.Personnel;
import org.example.hospital_backend.entity.Speciality;
import org.example.hospital_backend.entity.Role;
import org.example.hospital_backend.service.UserService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping({"/admin", "/api/admin"})
@AllArgsConstructor
public class AdminController {

    private final UserService userService;

    public record SpecialityOption(String key, String label, String service) {}

    @GetMapping("/specialities")
    @PreAuthorize("hasRole('ADMIN')")
    public List<SpecialityOption> getSpecialities() {
        return List.of(
            new SpecialityOption(Speciality.CARDIOLOGY.name(), "Cardiologie", "Service de Cardiologie & Soins Intensifs"),
            new SpecialityOption(Speciality.DERMATOLOGY.name(), "Dermatologie", "Service de Dermatologie & Vénérologie"),
            new SpecialityOption(Speciality.NEUROLOGY.name(), "Neurologie", "Service de Neurologie & Neurovasculaire"),
            new SpecialityOption(Speciality.PEDIATRICS.name(), "Pédiatrie", "Service de Pédiatrie & Néonatalogie"),
            new SpecialityOption(Speciality.ORTHOPEDICS.name(), "Orthopédie", "Service de Chirurgie Orthopédique & Traumatologie"),
            new SpecialityOption(Speciality.GYNECOLOGY.name(), "Gynécologie", "Service de Gynécologie & Obstétrique"),
            new SpecialityOption(Speciality.ONCOLOGY.name(), "Oncologie", "Service d'Oncologie Médicale & Chimiothérapie"),
            new SpecialityOption(Speciality.PSYCHIATRY.name(), "Psychiatrie", "Service de Psychiatrie & Santé Mentale"),
            new SpecialityOption(Speciality.RADIOLOGY.name(), "Radiologie", "Service d'Imagerie Médicale & Radiologie Interventionnelle"),
            new SpecialityOption(Speciality.UROLOGY.name(), "Urologie", "Service d'Urologie & Néphrologie"),
            new SpecialityOption(Speciality.SURGERY.name(), "Chirurgie", "Service de Chirurgie Générale & Viscérale"),
            new SpecialityOption(Speciality.EMERGENCY.name(), "Urgences", "Service des Urgences & Triage Médico-Chirurgical"),
            new SpecialityOption(Speciality.GENERAL_MEDICINE.name(), "Médecine générale", "Service de Médecine Générale & Consultations"),
            new SpecialityOption(Speciality.GASTROENTEROLOGY.name(), "Gastro-entérologie", "Service de Gastro-entérologie & Hépatologie"),
            new SpecialityOption(Speciality.PULMONOLOGY.name(), "Pneumologie", "Service de Pneumologie & Allergologie"),
            new SpecialityOption(Speciality.OPHTHALMOLOGY.name(), "Ophtalmologie", "Service d'Ophtalmologie"),
            new SpecialityOption(Speciality.ENT.name(), "ORL", "Service d'Oto-Rhino-Laryngologie"),
            new SpecialityOption(Speciality.ENDOCRINOLOGY.name(), "Endocrinologie", "Service d'Endocrinologie & Diabétologie")
        );
    }

    @GetMapping("/doctors")
    @PreAuthorize("hasRole('ADMIN')")
    public List<DoctorResponse> getAllDoctors() {
        return userService.getAllDoctors();
    }

    // protected: only an admin can create/register doctors
    @PostMapping({"/doctors", "/register/doctor"})
    @PreAuthorize("hasRole('ADMIN')")
    public DoctorResponse createDoctor(@RequestBody DoctorRegisterRequest req) {
        Doctor d = new Doctor();
        d.setName(req.nom());
        d.setEmail(req.email());
        d.setAge(req.age() > 0 ? req.age() : 35);
        d.setPassword(req.password() != null && !req.password().isBlank() ? req.password() : "Pass1234!");
        d.setSpeciality(req.specialite());
        d.setTelephonePoste(req.telephonePoste());
        d.setMatricule(req.matricule());
        d.setRole(Role.DOCTOR);
        Doctor savedDoctor = userService.createDoctor(d);
        return new DoctorResponse(
                savedDoctor.getId(),
                savedDoctor.getName(),
                savedDoctor.getEmail(),
                savedDoctor.getAge(),
                savedDoctor.getRole(),
                savedDoctor.getSpeciality(),
                savedDoctor.getTelephonePoste(),
                savedDoctor.getMatricule()
        );
    }

    @PutMapping("/doctors/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public DoctorResponse updateDoctor(@PathVariable UUID id, @RequestBody DoctorUpdateRequest req) {
        return userService.updateDoctor(id, req);
    }

    @DeleteMapping("/doctors/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Void> deleteDoctor(@PathVariable UUID id) {
        userService.deleteDoctor(id);
        return ResponseEntity.noContent().build();
    }
}