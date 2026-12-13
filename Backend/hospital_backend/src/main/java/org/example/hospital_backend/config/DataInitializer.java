package org.example.hospital_backend.config;

import lombok.RequiredArgsConstructor;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.repository.*;
import org.springframework.boot.CommandLineRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;

@Component
@RequiredArgsConstructor
public class DataInitializer implements CommandLineRunner {

    private final PersonnelRepository personnelRepository;
    private final DoctorRepository doctorRepository;
    private final AdminRepository adminRepository;
    private final PatientRepository patientRepository;
    private final PasswordEncoder passwordEncoder;
    private final JdbcTemplate jdbcTemplate;

    /** Mot de passe des comptes de démonstration (app.seed.password / SEED_PASSWORD). */
    @org.springframework.beans.factory.annotation.Value("${app.seed.password:}")
    private String configuredSeedPassword;
    private String seedPassword;

    /** Mot de passe configuré, sinon un mot de passe aléatoire affiché une seule fois dans les logs. */
    private String seedPassword() {
        if (seedPassword == null) {
            if (configuredSeedPassword != null && !configuredSeedPassword.isBlank()) {
                seedPassword = configuredSeedPassword;
            } else {
                byte[] b = new byte[12];
                new java.security.SecureRandom().nextBytes(b);
                seedPassword = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(b);
                org.slf4j.LoggerFactory.getLogger(DataInitializer.class).warn(
                        "SEED_PASSWORD absent : comptes de démonstration créés avec le mot de passe « {} »", seedPassword);
            }
        }
        return seedPassword;
    }

    @Override
    @Transactional
    public void run(String... args) {
        // Speciality est stockée en ordinal : Hibernate a créé "check (speciality between 0 and 11)".
        // ddl-auto=update ne met pas cette contrainte à jour quand on ajoute des spécialités => on la retire.
        try {
            jdbcTemplate.execute("ALTER TABLE doctor DROP CONSTRAINT IF EXISTS doctor_speciality_check");
        } catch (Exception ignored) {
            // table pas encore créée ou autre SGBD : rien à faire
        }
        // ddl-auto=update n'élargit pas une colonne existante : varchar(255) -> TEXT pour la photo patient
        // (sinon la semaine de démonstration de l'emploi et chaque réservation échouent).
        try {
            jdbcTemplate.execute("ALTER TABLE creneaux ALTER COLUMN patient_photo TYPE TEXT");
        } catch (Exception ignored) {
        }
        // Seed Admin if not exists
        if (personnelRepository.findByEmail("Admin@Admin.com").isEmpty()) {
            Admin admin = new Admin();
            admin.setName("Iheb Guedri");
            admin.setAge(24);
            admin.setEmail("Admin@Admin.com");
            admin.setPassword(passwordEncoder.encode(seedPassword()));
            admin.setRole(Role.ADMIN);
            adminRepository.save(admin);
        }

        // Seed Dr. Khaoula Dimessi if not exists
        if (doctorRepository.findByEmail("Khaoula@Khaoula.com").isEmpty()) {
            Doctor d1 = new Doctor();
            d1.setName("Khaoula Dimessi");
            d1.setEmail("Khaoula@Khaoula.com");
            d1.setAge(38);
            d1.setPassword(passwordEncoder.encode(seedPassword()));
            d1.setRole(Role.DOCTOR);
            d1.setSpeciality(Speciality.CARDIOLOGY);
            d1.setTelephonePoste("+216 20945940");
            d1.setMatricule("MAT-2026-560");
            doctorRepository.save(d1);
        }

        // Seed Dr. Achref Youssef if not exists
        if (doctorRepository.findByEmail("Achref@Achref.com").isEmpty()) {
            Doctor d2 = new Doctor();
            d2.setName("Achref Youssef");
            d2.setEmail("Achref@Achref.com");
            d2.setAge(38);
            d2.setPassword(passwordEncoder.encode(seedPassword()));
            d2.setRole(Role.DOCTOR);
            d2.setSpeciality(Speciality.CARDIOLOGY);
            d2.setTelephonePoste("+216 22222222");
            d2.setMatricule("MAT-2026-904");
            doctorRepository.save(d2);
        }

        // Un médecin par spécialité courante, pour que l'agent d'orientation IA trouve toujours quelqu'un.
        seedDoctor("Sami Ben Ammar", "Sami@Sami.com", Speciality.GENERAL_MEDICINE, "MAT-2026-101");
        seedDoctor("Leila Gharbi", "Leila@Leila.com", Speciality.DERMATOLOGY, "MAT-2026-102");
        seedDoctor("Karim Jebali", "Karim@Karim.com", Speciality.NEUROLOGY, "MAT-2026-103");
        seedDoctor("Nour Hammami", "Nour@Nour.com", Speciality.GASTROENTEROLOGY, "MAT-2026-104");
        seedDoctor("Mehdi Toumi", "Mehdi@Mehdi.com", Speciality.PULMONOLOGY, "MAT-2026-105");
        seedDoctor("Ines Bouazizi", "Ines@Ines.com", Speciality.PEDIATRICS, "MAT-2026-106");
        seedDoctor("Walid Chaabane", "Walid@Walid.com", Speciality.ORTHOPEDICS, "MAT-2026-107");
        seedDoctor("Rim Sassi", "Rim@Rim.com", Speciality.ENT, "MAT-2026-108");
        seedDoctor("Hela Mrad", "Hela@Hela.com", Speciality.GYNECOLOGY, "MAT-2026-109");
        seedDoctor("Youssef Kefi", "Youssef@Youssef.com", Speciality.EMERGENCY, "MAT-2026-110");

        // Seed Patient Aline ji if not exists
        if (patientRepository.findByCin("122222258").isEmpty()) {
            Patient p = new Patient();
            p.setName("Aline ji");
            p.setAge(24);
            p.setDateNaissance(LocalDate.of(2002, 10, 11));
            p.setCin("122222258");
            p.setRole(Role.PATIENT);
            patientRepository.save(p);
        }
    }

    private void seedDoctor(String name, String email, Speciality speciality, String matricule) {
        if (doctorRepository.findByEmail(email).isPresent()) return;
        Doctor d = new Doctor();
        d.setName(name);
        d.setEmail(email);
        d.setAge(40);
        d.setPassword(passwordEncoder.encode(seedPassword()));
        d.setRole(Role.DOCTOR);
        d.setSpeciality(speciality);
        d.setTelephonePoste("+216 71 000 000");
        d.setMatricule(matricule);
        doctorRepository.save(d);
    }
}
