package org.example.hospital_backend.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Entity
@Getter
@Setter
@NoArgsConstructor
public class SessionChat {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    private LocalDateTime dateDebut;

    private String statut;

    // Patient 1 --- ouvrir --- * SessionChat
    @ManyToOne(optional = false)
    @JoinColumn(name = "patient_id")
    private Patient patient;

    // SessionChat 1 --- générer --- 0..1 RapportMedical
    @OneToOne(cascade = CascadeType.ALL)
    @JoinColumn(name = "rapport_medical_id")
    private RapportMedical rapportMedical;

    // SessionChat 1 --- générer --- 1..* OrientationSuggeree
    @OneToMany(mappedBy = "sessionChat", cascade = CascadeType.ALL)
    private List<OrientationSuggeree> orientations = new ArrayList<>();

    @PrePersist
    protected void onCreate() {
        dateDebut = LocalDateTime.now();
    }

    public void cloturer() {
        this.statut = "CLOTUREE";
    }
}