package org.example.hospital_backend.dto;

import java.time.LocalDate;

/**
 * Données envoyées par l'application mobile après le scan de la CIN (OCR).
 * Si la CIN existe : connexion. Sinon : création du patient avec ces champs, puis connexion.
 */
public record CinAuthRequest(
        String cin,
        String nom,
        String prenom,
        LocalDate dateNaissance,
        String lieuNaissance,
        String filiation,
        String telephone,
        String sexe          // "M" | "F" (optionnel : déduit de la filiation sinon)
) {
    public CinAuthRequest(String cin, String nom, String prenom, LocalDate dateNaissance, String lieuNaissance,
                          String filiation, String telephone) {
        this(cin, nom, prenom, dateNaissance, lieuNaissance, filiation, telephone, null);
    }
}
