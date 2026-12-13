package org.example.hospital_backend.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Getter
@Setter
@NoArgsConstructor
public class RapportMedical {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    /** Résumé rédigé par l'IA (jamais écrasé par le médecin). */
    @Column(columnDefinition = "TEXT")
    private String resume;

    private LocalDate dateGeneration;

    @OneToOne(mappedBy = "rapportMedical")
    private SessionChat sessionChat;

    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "rendez_vous_id", unique = true)
    private RendezVous rendezVous;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "patient_id")
    private Patient patient;

    /** Tableau JSON des symptômes (en français). */
    @Column(columnDefinition = "TEXT")
    private String symptomes;

    /** Tableau JSON des maladies probables prédites (IA, jamais écrasé). */
    @Column(columnDefinition = "TEXT")
    private String maladiesProbables;

    /** "modele" | "llm_provisoire" */
    private String sourceDiagnostic;

    private String urgence;

    private String specialite;

    /** derja | fr | en */
    private String langue;

    /** TEXTE | VOIX */
    private String canal;

    @Column(columnDefinition = "TEXT")
    private String transcription;

    /** Tableau JSON [{question, reponse}] : questions posées par mediassist et réponses du patient (FR, Gemini). */
    @Column(columnDefinition = "TEXT")
    private String questionsReponses;

    @Enumerated(EnumType.STRING)
    private StatutRapport statut;

    private String maladieConfirmee;

    /** CONFIRME_IA (le médecin retient la prédiction du modèle) | MODIFIE (autre diagnostic). */
    private String decisionMedecin;

    /** Tableau JSON de l'ordonnance : [{medicament, dosage, posologie, duree}]. */
    @Column(columnDefinition = "TEXT")
    private String prescription;

    @Column(columnDefinition = "TEXT")
    private String resumeMedecin;

    @Column(columnDefinition = "TEXT")
    private String notesMedecin;

    private LocalDateTime dateValidation;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "valide_par_id")
    private Doctor validePar;

    @PrePersist
    protected void onCreate() {
        if (dateGeneration == null) dateGeneration = LocalDate.now();
        if (statut == null) statut = StatutRapport.BROUILLON_IA;
    }
}
