package org.example.hospital_backend.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Getter
@Setter
@NoArgsConstructor
public class ImageMedicale {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    private String type;

    private LocalDate dateUpload;

    @ManyToOne(optional = true)
    @JoinColumn(name = "patient_id")
    private Patient patient;
}