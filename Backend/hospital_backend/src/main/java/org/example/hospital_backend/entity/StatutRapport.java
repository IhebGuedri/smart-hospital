package org.example.hospital_backend.entity;

/** Cycle de vie d'un rapport médical : brouillon écrit par l'IA, puis validé par le médecin. */
public enum StatutRapport {
    BROUILLON_IA,
    VALIDE
}
