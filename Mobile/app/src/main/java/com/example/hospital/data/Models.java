package com.example.hospital.data;

import java.io.Serializable;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Objets échangés avec les serveurs. */
public final class Models {
    private Models() {}

    /** Champs lus sur la CIN par l'OCR (Serializable : passés d'un écran à l'autre). */
    public static class ScanResult implements Serializable {
        public String cin = "", nom = "", prenom = "", filiation = "", lieuNaissance = "";
        public String dateNaissance;            // ISO "1962-11-06" ou null
        public Set<String> warnings = new HashSet<>();   // champs à vérifier
    }

    public static class AuthResult {
        public String token, patientId, nom;
        public boolean created;
    }

    public static class SlotOption {
        public int index;
        public String doctorNom, date, heureDebut, heureFin;
    }

    public static class Triage {
        public String maladie, urgence;
        public boolean conclu;
    }

    public static class ChatResult {
        public String reply = "", stage = "triage";
        public List<SlotOption> options = new ArrayList<>();
        public Triage triage;
        public RendezVous rendezVous;   // présent une fois la réservation faite (stage "termine")
    }

    public static class RendezVous {
        public String id, doctorNom, speciality, date, heureDebut, heureFin, statut, motif, lieuExamen;
    }
}
