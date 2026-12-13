package org.example.hospital_backend.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.UUID;

@Entity
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@Table(name = "creneaux")
public class Creneau {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "emploi_id", nullable = false)
    @JsonIgnore
    private Emploi emploi;

    @Column(nullable = false)
    private LocalDate date;

    @Column(nullable = false)
    private LocalTime heureDebut;

    @Column(nullable = false)
    private LocalTime heureFin;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private TypeCreneau type;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private StatutCreneau statut;

    private String titre;

    @Column(columnDefinition = "TEXT")
    private String motif;

    private String lieuExamen;

    @OneToOne(fetch = FetchType.LAZY, cascade = {CascadeType.PERSIST, CascadeType.MERGE})
    @JoinColumn(name = "rendez_vous_id")
    @JsonIgnore
    private RendezVous rendezVous;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "patient_id")
    @JsonIgnore
    private Patient patient;

    // Fields for patient display and clinical metrics
    private String patientNom;
    private String patientAge;
    private String dossierNumero;
    private String bloodGroup;
    private String allergy;
    private Integer scoreGrace;
    private String pulse;
    private String bp;
    private String spo2;
    @Column(columnDefinition = "TEXT") // les URLs de photo dépassent 255 caractères
    private String patientPhoto;
}
