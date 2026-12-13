package org.example.hospital_backend.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Getter
@Setter
@NoArgsConstructor
public class OrientationSuggeree {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(columnDefinition = "TEXT")
    private String recommandation;

    private LocalDate dateSuggestion;

    @ManyToOne(optional = false)
    @JoinColumn(name = "session_chat_id")
    private SessionChat sessionChat;

    // OrientationSuggeree 1 --- aboutir --- 1 RendezVous
    @OneToOne(cascade = CascadeType.ALL)
    @JoinColumn(name = "rendez_vous_id")
    private RendezVous rendezVous;

    @PrePersist
    protected void onCreate() {
        dateSuggestion = LocalDate.now();
    }
}