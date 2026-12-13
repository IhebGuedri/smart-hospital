package org.example.hospital_backend.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

/**
 * Dossier médical du patient. Les consultations validées (diagnostic, ordonnance) sont lues dans
 * RapportMedical ; ici on garde les informations de fond, mises à jour par le médecin.
 */
@Entity
@Getter
@Setter
@NoArgsConstructor
public class DossierMedical {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    /** Antécédents médicaux / chirurgicaux (texte libre, une ligne par antécédent). */
    @Column(columnDefinition = "TEXT")
    private String antecedents;

    /** Allergies connues (texte libre, une ligne par allergie). */
    @Column(columnDefinition = "TEXT")
    private String allergies;

    /** Maladies chroniques (texte libre, une ligne par maladie). */
    @Column(columnDefinition = "TEXT")
    private String maladiesChroniques;

    private String groupeSanguin;

    /**
     * Tableau JSON des traitements en cours :
     * [{medicament, dosage, posologie, duree, rapportId, date, medecin}].
     * Les médicaments prescrits à la validation d'un rapport y sont ajoutés automatiquement.
     */
    @Column(columnDefinition = "TEXT")
    private String traitementsEnCours;

    private LocalDate dateCreation;

    private LocalDateTime dateMiseAJour;

    @OneToOne(mappedBy = "dossierMedical")
    private Patient patient;

    @PrePersist
    protected void onCreate() {
        if (dateCreation == null) dateCreation = LocalDate.now();
    }
}
