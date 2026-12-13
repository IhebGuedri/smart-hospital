package com.example.hospital;

import android.content.Intent;
import android.content.res.ColorStateList;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.example.hospital.data.Async;
import com.example.hospital.data.Models.AuthResult;
import com.example.hospital.data.Models.ScanResult;
import com.example.hospital.data.SessionStore;
import com.google.android.material.button.MaterialButton;
import com.google.android.material.textfield.TextInputEditText;
import com.google.android.material.textfield.TextInputLayout;

import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Étape 2 : le patient relit les champs lus par l'OCR, puis connexion ou création du dossier. */
public class VerifyActivity extends AppCompatActivity {

    public static final String EXTRA_SCAN = "scan";

    private SessionStore store;
    private TextInputEditText cin, prenom, nom, naissance, lieu, filiation, sexe, tel;
    private TextView error;
    private MaterialButton btnSubmit;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_verify);
        store = new SessionStore(this);
        ScanResult s = (ScanResult) getIntent().getSerializableExtra(EXTRA_SCAN);
        if (s == null) s = new ScanResult();

        LinearLayout fields = findViewById(R.id.fields);
        cin = addField(fields, "Numéro de CIN *", s.cin, s.warnings.contains("cin"), InputType.TYPE_CLASS_NUMBER, "");
        prenom = addField(fields, "Prénom (الإسم) *", s.prenom, s.warnings.contains("prenom"), InputType.TYPE_CLASS_TEXT, "");
        nom = addField(fields, "Nom (اللقب) *", s.nom, s.warnings.contains("nom"), InputType.TYPE_CLASS_TEXT, "");
        naissance = addField(fields, "Date de naissance", isoToFr(s.dateNaissance), s.warnings.contains("dateNaissance"),
                InputType.TYPE_CLASS_DATETIME, "JJ/MM/AAAA");
        lieu = addField(fields, "Lieu de naissance (مكانها)", s.lieuNaissance, false, InputType.TYPE_CLASS_TEXT, "");
        filiation = addField(fields, "Filiation (بن / بنت)", s.filiation, false, InputType.TYPE_CLASS_TEXT, "");
        // Sexe déduit de la filiation (بنت = fille de -> F, بن = fils de -> H), modifiable
        String f0 = s.filiation == null ? "" : s.filiation;
        String sexe0 = f0.contains("بنت") ? "F" : f0.matches("(?s).*(^|\s)بن(\s|$).*") ? "H" : "";
        sexe = addField(fields, "Sexe (H / F) *", sexe0, false, InputType.TYPE_CLASS_TEXT, "H ou F");
        tel = addField(fields, "Téléphone (rappels)", "", false, InputType.TYPE_CLASS_PHONE, "+216 98 123 456");

        error = findViewById(R.id.error);
        btnSubmit = findViewById(R.id.btnSubmit);
        btnSubmit.setOnClickListener(v -> submit());
        findViewById(R.id.btnBack).setOnClickListener(v -> finish());
    }

    /** Champ Material ; surligné en orange si la lecture OCR n'est pas sûre ; RTL si arabe. */
    private TextInputEditText addField(LinearLayout parent, String label, String value, boolean warn, int type, String hint) {
        TextInputLayout layout = new TextInputLayout(this, null,
                com.google.android.material.R.attr.textInputOutlinedStyle);
        layout.setHint(label);
        layout.setBoxStrokeColor(ContextCompat.getColor(this, R.color.teal));
        if (warn) {
            layout.setBoxBackgroundColor(ContextCompat.getColor(this, R.color.warn_bg));
            layout.setHelperText("À vérifier : la lecture automatique n'est pas sûre.");
            layout.setHelperTextColor(ColorStateList.valueOf(ContextCompat.getColor(this, R.color.warn)));
        }
        if (!hint.isEmpty()) layout.setPlaceholderText(hint);

        TextInputEditText edit = new TextInputEditText(layout.getContext());
        edit.setInputType(type);
        edit.setSingleLine(true);
        edit.setText(value);
        Ui.applyDirection(edit, value);
        edit.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) {}
            @Override public void afterTextChanged(Editable e) { Ui.applyDirection(edit, e.toString()); }
        });
        layout.addView(edit);

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Ui.dp(this, 10);
        parent.addView(layout, lp);
        return edit;
    }

    private static String text(TextInputEditText e) {
        return e.getText() == null ? "" : e.getText().toString().trim();
    }

    private static String isoToFr(String iso) {
        if (iso == null || iso.length() != 10) return "";
        return iso.substring(8) + "/" + iso.substring(5, 7) + "/" + iso.substring(0, 4);
    }

    /** "14/06/1988" -> "1988-06-14", ou null si invalide / dans le futur. */
    private static String frToIso(String fr) {
        SimpleDateFormat in = new SimpleDateFormat("dd/MM/yyyy", Locale.FRANCE);
        in.setLenient(false);
        try {
            Date d = in.parse(fr);
            if (d == null || d.after(new Date()) || !fr.matches("\\d{2}/\\d{2}/\\d{4}")) return null;
            return new SimpleDateFormat("yyyy-MM-dd", Locale.FRANCE).format(d);
        } catch (ParseException e) {
            return null;
        }
    }

    private void submit() {
        Ui.showError(error, "");
        String digits = text(cin).replaceAll("\\D", "");
        if (digits.length() != 8) { Ui.showError(error, "Le numéro de CIN doit contenir 8 chiffres."); return; }
        String date = text(naissance);
        String iso = date.isEmpty() ? null : frToIso(date);
        if (!date.isEmpty() && iso == null) { Ui.showError(error, "Date de naissance invalide (JJ/MM/AAAA)."); return; }
        String sx = text(sexe).trim().toUpperCase();
        if (!sx.equals("H") && !sx.equals("F") && !sx.equals("M")) { Ui.showError(error, "Indiquez votre sexe : H ou F."); return; }
        if (text(nom).isEmpty() && text(prenom).isEmpty()) { Ui.showError(error, "Indiquez au moins votre nom ou prénom."); return; }

        btnSubmit.setEnabled(false);
        btnSubmit.setText("Connexion…");
        Async.run(() -> store.api().authWithCin(digits, text(prenom), text(nom), iso, text(lieu), text(filiation), text(tel), sx),
                (AuthResult a) -> {
                    store.save(a);
                    startActivity(new Intent(this, ChatActivity.class)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
                    finish();
                },
                e -> {
                    btnSubmit.setEnabled(true);
                    btnSubmit.setText("Valider et continuer");
                    Ui.showError(error, e.getMessage());
                });
    }
}
