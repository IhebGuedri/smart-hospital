package org.example.hospital_backend.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

import java.util.ArrayList;
import java.util.List;

@Entity
@Data
@EqualsAndHashCode(callSuper = true, exclude = {"diagnostics", "emploi", "admin", "indisponibilites", "rendezVousList"})
@ToString(callSuper = true, exclude = {"diagnostics", "emploi", "admin", "indisponibilites", "rendezVousList"})
public class Doctor extends Personnel {

    private Speciality speciality;

    @Column(unique = true)
    private String matricule;

    @Column(name = "telephone_poste")
    private String telephonePoste;

    @OneToMany(mappedBy = "doctor", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Diagnostic> diagnostics = new ArrayList<>();

    @ManyToOne
    @JoinColumn(name = "admin_id")
    private Admin admin;

    @OneToOne(mappedBy = "doctor", cascade = CascadeType.ALL, orphanRemoval = true)
    @JsonIgnore
    private Emploi emploi;

    @OneToMany(mappedBy = "doctor", cascade = CascadeType.ALL, orphanRemoval = true)
    @JsonIgnore
    private List<Indisponibilite> indisponibilites = new ArrayList<>();

    @OneToMany(mappedBy = "doctor", cascade = CascadeType.ALL, orphanRemoval = true)
    @JsonIgnore
    private List<RendezVous> rendezVousList = new ArrayList<>();
}
