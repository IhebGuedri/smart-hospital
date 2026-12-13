package org.example.hospital_backend.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

@Entity
@Getter
@Setter
@NoArgsConstructor
public class Patient extends User {

    private LocalDate dateNaissance;


    @Column(unique = true, nullable = false)
    private String cin;

    // Champs lus sur la CIN par l'OCR (application mobile)
    private String prenom;
    private String nomFamille;
    private String lieuNaissance;
    private String filiation;
    // "M" | "F" : saisi à l'inscription, sinon déduit de la filiation de la CIN (بن = fils de, بنت = fille de)
    private String sexe;
    private String telephone;

    // Patient 1 --- posséder --- 1 DossierMedical
    @OneToOne(cascade = CascadeType.ALL)
    @JoinColumn(name = "dossier_medical_id")
    private DossierMedical dossierMedical;

    // Patient 1 --- ouvrir --- * SessionChat
    @OneToMany(mappedBy = "patient")
    private List<SessionChat> sessions = new ArrayList<>();

    // Patient 1 --- avoir --- * Symptome
    @OneToMany(mappedBy = "patient", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Symptome> symptomes = new ArrayList<>();

    // Patient 1 --- avoir --- * ImageMedicale
    @OneToMany(mappedBy = "patient", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Symptome> ImageMedicale = new ArrayList<>();

    @Override
    public String getLoginIdentifier() {
        return "";
    }
}