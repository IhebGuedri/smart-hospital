package org.example.hospital_backend.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.UUID;

@Entity
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RendezVous {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    private LocalDateTime date;

    private LocalDate dateRendezVous;

    private LocalTime heureDebut;

    private LocalTime heureFin;

    private String statut; // "CONFIRME", "EN_ATTENTE", "URGENCE_IA", "ANNULE"

    @Column(columnDefinition = "TEXT")
    private String motif;

    private String lieuExamen;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "doctor_id")
    @JsonIgnore
    private Doctor doctor;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "patient_id")
    @JsonIgnore
    private Patient patient;

    private String patientNom;

    private String dossierNumero;

    private Integer scoreGrace;

    private String pulse;

    private String bp;

    private String spo2;

    @OneToOne(mappedBy = "rendezVous")
    private OrientationSuggeree orientationSuggeree;

    public void confirmer() {
        this.statut = "CONFIRME";
    }

    public void annuler() {
        this.statut = "ANNULE";
    }
}
