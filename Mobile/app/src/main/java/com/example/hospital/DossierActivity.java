package com.example.hospital;

import android.graphics.Typeface;
import android.os.Bundle;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.example.hospital.data.ApiException;
import com.example.hospital.data.Async;
import com.example.hospital.data.SessionStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Mon dossier médical (lecture seule) : groupe sanguin, allergies, maladies chroniques, antécédents,
 * traitements en cours et consultations validées par les médecins (diagnostic, ordonnance).
 */
public class DossierActivity extends AppCompatActivity {

    private SessionStore store;
    private String token;
    private LinearLayout list;
    private TextView error;
    private SwipeRefreshLayout refresh;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        store = new SessionStore(this);
        token = store.getToken();
        if (token == null) { Ui.logout(this, store); return; }

        setContentView(R.layout.activity_dossier);
        Ui.setupTopBar(this, store, "Mes RDV", RendezVousActivity.class);
        list = findViewById(R.id.list);
        error = findViewById(R.id.error);
        refresh = findViewById(R.id.refresh);
        refresh.setColorSchemeResources(R.color.teal);
        refresh.setOnRefreshListener(this::load);
        load();
    }

    private void load() {
        refresh.setRefreshing(true);
        Ui.showError(error, "");
        Async.run(() -> store.api().myDossier(token), this::render, e -> {
            refresh.setRefreshing(false);
            if (e instanceof ApiException && (((ApiException) e).status == 401 || ((ApiException) e).status == 403)) {
                Ui.logout(this, store);
                return;
            }
            Ui.showError(error, e.getMessage());
        });
    }

    private void render(JSONObject d) {
        refresh.setRefreshing(false);
        list.removeAllViews();

        // Informations de fond
        LinearLayout info = card();
        info.addView(title("Informations médicales"));
        row(info, "Groupe sanguin", str(d, "groupeSanguin"));
        row(info, "Allergies", lines(str(d, "allergies")));
        row(info, "Maladies chroniques", lines(str(d, "maladiesChroniques")));
        row(info, "Antécédents", lines(str(d, "antecedents")));
        list.addView(info);

        // Traitements en cours
        LinearLayout trt = card();
        trt.addView(title("Traitements en cours"));
        JSONArray t = d.optJSONArray("traitementsEnCours");
        if (t == null || t.length() == 0) trt.addView(text("Aucun traitement en cours.", R.color.muted, 14));
        else for (int i = 0; i < t.length(); i++) trt.addView(medicament(t.optJSONObject(i)));
        list.addView(trt);

        // Consultations validées
        JSONArray c = d.optJSONArray("consultations");
        TextView h = title("Consultations");
        h.setPadding(0, Ui.dp(this, 20), 0, 0);
        list.addView(h);
        if (c == null || c.length() == 0) {
            list.addView(text("Vos consultations apparaîtront ici une fois validées par votre médecin.", R.color.muted, 14));
        } else {
            for (int i = 0; i < c.length(); i++) list.addView(consultation(c.optJSONObject(i)));
        }
    }

    private View consultation(JSONObject c) {
        LinearLayout v = card();
        TextView diag = text(orDash(str(c, "maladieConfirmee")), R.color.ink, 17);
        diag.setTypeface(null, Typeface.BOLD);
        v.addView(diag);
        String date = str(c, "date");
        String medecin = str(c, "medecinNom");
        v.addView(text((date != null ? Ui.formatDate(date) : "") + (medecin != null ? " · Dr " + medecin : ""), R.color.muted, 14));
        if ("CONFIRME_IA".equals(str(c, "decisionMedecin"))) {
            v.addView(text("✓ Pré-diagnostic de l'assistant confirmé par le médecin", R.color.teal, 13));
        }
        String resume = str(c, "resumeMedecin");
        if (resume != null) {
            TextView r = text(resume, R.color.ink, 14);
            Ui.applyDirection(r, resume);
            v.addView(r);
        }
        JSONArray p = c.optJSONArray("prescription");
        if (p != null && p.length() > 0) {
            TextView o = text("Ordonnance", R.color.ink, 14);
            o.setTypeface(null, Typeface.BOLD);
            o.setPadding(0, Ui.dp(this, 8), 0, 0);
            v.addView(o);
            for (int i = 0; i < p.length(); i++) v.addView(medicament(p.optJSONObject(i)));
        }
        return v;
    }

    private View medicament(JSONObject m) {
        if (m == null) return new View(this);
        List<String> parts = new ArrayList<>();
        for (String k : new String[]{"posologie", "duree"}) {
            String s = str(m, k);
            if (s != null) parts.add("duree".equals(k) ? "pendant " + s : s);
        }
        String name = orDash(str(m, "medicament")) + (str(m, "dosage") != null ? " " + str(m, "dosage") : "");
        TextView t = text("💊 " + name + (parts.isEmpty() ? "" : "\n     " + String.join(" · ", parts)), R.color.ink, 14);
        t.setPadding(0, Ui.dp(this, 6), 0, 0);
        return t;
    }

    // ------------------------------------------------------------------ vues

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setBackgroundResource(R.drawable.bg_card);
        int p = Ui.dp(this, 16);
        c.setPadding(p, p, p, p);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Ui.dp(this, 12);
        c.setLayoutParams(lp);
        return c;
    }

    private TextView title(String s) {
        TextView t = text(s, R.color.ink, 18);
        t.setTypeface(null, Typeface.BOLD);
        return t;
    }

    private void row(LinearLayout parent, String label, String value) {
        TextView l = text(label, R.color.muted, 13);
        l.setPadding(0, Ui.dp(this, 8), 0, 0);
        parent.addView(l);
        TextView v = text(orDash(value), R.color.ink, 15);
        Ui.applyDirection(v, value);
        parent.addView(v);
    }

    private TextView text(String s, int color, int sp) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextColor(ContextCompat.getColor(this, color));
        t.setTextSize(sp);
        t.setPadding(0, Ui.dp(this, 3), 0, 0);
        return t;
    }

    private static String str(JSONObject o, String key) {
        if (o == null || o.isNull(key)) return null;
        String s = o.optString(key, "").trim();
        return s.isEmpty() ? null : s;
    }

    /** Une ligne par élément, préfixée d'une puce. */
    private static String lines(String s) {
        if (s == null) return null;
        StringBuilder b = new StringBuilder();
        for (String part : s.split("[\\n;]")) {
            if (part.trim().isEmpty()) continue;
            if (b.length() > 0) b.append('\n');
            b.append("• ").append(part.trim());
        }
        return b.length() == 0 ? null : b.toString();
    }

    private static String orDash(String s) {
        return s == null ? "—" : s;
    }
}
