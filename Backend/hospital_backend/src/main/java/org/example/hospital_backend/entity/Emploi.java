package org.example.hospital_backend.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Entity
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@Table(name = "emplois")
public class Emploi {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "doctor_id", unique = true, nullable = false)
    @JsonIgnore
    private Doctor doctor;

    @OneToMany(mappedBy = "emploi", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("date ASC, heureDebut ASC")
    @Builder.Default
    private List<Creneau> creneaux = new ArrayList<>();

    public void addCreneau(Creneau creneau) {
        if (creneaux == null) {
            creneaux = new ArrayList<>();
        }
        creneaux.add(creneau);
        creneau.setEmploi(this);
    }

    public void removeCreneau(Creneau creneau) {
        if (creneaux != null) {
            creneaux.remove(creneau);
            creneau.setEmploi(null);
        }
    }
}
