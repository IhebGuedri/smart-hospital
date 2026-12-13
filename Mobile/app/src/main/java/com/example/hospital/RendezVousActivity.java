package com.example.hospital;

import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.example.hospital.data.ApiException;
import com.example.hospital.data.Async;
import com.example.hospital.data.Models.RendezVous;
import com.example.hospital.data.SessionStore;

import java.util.ArrayList;
import java.util.List;

/** Mes rendez-vous : à venir (annulables) puis passés / annulés. Tirer vers le bas pour actualiser. */
public class RendezVousActivity extends AppCompatActivity {

    private SessionStore store;
    private String token;
    private LinearLayout list;
    private TextView error, empty;
    private SwipeRefreshLayout refresh;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        store = new SessionStore(this);
        token = store.getToken();
        if (token == null) { Ui.logout(this, store); return; }

        setContentView(R.layout.activity_rendezvous);
        Ui.setupTopBar(this, store, "Assistant", ChatActivity.class);
        list = findViewById(R.id.list);
        error = findViewById(R.id.error);
        empty = findViewById(R.id.empty);
        refresh = findViewById(R.id.refresh);
        refresh.setColorSchemeResources(R.color.teal);
        refresh.setOnRefreshListener(this::load);
        findViewById(R.id.openDossier).setOnClickListener(v ->
                startActivity(new android.content.Intent(this, DossierActivity.class)));
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (token != null) load();   // un RDV vient peut-être d'être pris dans l'assistant
    }

    private void load() {
        refresh.setRefreshing(true);
        Ui.showError(error, "");
        Async.run(() -> store.api().myRendezVous(token), this::render, e -> {
            refresh.setRefreshing(false);
            if (e instanceof ApiException && (((ApiException) e).status == 401 || ((ApiException) e).status == 403)) {
                Ui.logout(this, store);
                return;
            }
            Ui.showError(error, e.getMessage());
        });
    }

    private void render(List<RendezVous> items) {
        refresh.setRefreshing(false);
        list.removeAllViews();
        String today = Ui.today();
        List<RendezVous> upcoming = new ArrayList<>(), past = new ArrayList<>();
        for (RendezVous r : items) {
            if (!"ANNULE".equals(r.statut) && r.date.compareTo(today) >= 0) upcoming.add(r); else past.add(r);
        }
        empty.setVisibility(upcoming.isEmpty() ? View.VISIBLE : View.GONE);
        for (RendezVous r : upcoming) list.addView(card(r, true));
        for (RendezVous r : past) list.addView(card(r, false));
    }

    private View card(RendezVous r, boolean upcoming) {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setBackgroundResource(R.drawable.bg_card);
        int p = Ui.dp(this, 16);
        c.setPadding(p, p, p, p);
        c.setAlpha(upcoming ? 1f : 0.6f);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Ui.dp(this, 12);
        c.setLayoutParams(lp);

        LinearLayout head = new LinearLayout(this);
        head.setGravity(android.view.Gravity.CENTER_VERTICAL);
        TextView doctor = text("Dr " + r.doctorNom, R.color.ink, 18);
        doctor.setTypeface(null, Typeface.BOLD);
        head.addView(doctor, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        head.addView(badge(r.statut));
        c.addView(head);

        c.addView(text(Ui.formatDate(r.date) + " · " + r.heureDebut + " – " + r.heureFin, R.color.ink, 15));
        TextView motif = text(r.motif, R.color.muted, 14);
        motif.setMaxLines(3);
        Ui.applyDirection(motif, r.motif);
        c.addView(motif);
        if (r.lieuExamen != null) c.addView(text("📍 " + r.lieuExamen, R.color.muted, 13));

        if (upcoming) {
            TextView cancel = text("Annuler", R.color.danger, 15);
            cancel.setTypeface(null, Typeface.BOLD);
            cancel.setPadding(0, Ui.dp(this, 8), 0, 0);
            cancel.setOnClickListener(v -> confirmCancel(r));
            c.addView(cancel);
        }
        return c;
    }

    private TextView text(String s, int color, int sp) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextColor(ContextCompat.getColor(this, color));
        t.setTextSize(sp);
        t.setPadding(0, Ui.dp(this, 3), 0, 0);
        return t;
    }

    private TextView badge(String statut) {
        String label; int bg, fg;
        switch (statut == null ? "" : statut) {
            case "CONFIRME": label = "Confirmé"; bg = 0xFFDFF1EE; fg = 0xFF186464; break;
            case "URGENCE_IA": label = "Urgence signalée"; bg = 0xFFFCEDEC; fg = 0xFFB3261E; break;
            case "ANNULE": label = "Annulé"; bg = 0xFFEEF0F0; fg = 0xFF5F7C7E; break;
            default: label = "En attente"; bg = 0xFFFFF6E5; fg = 0xFF8A5A00;
        }
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextColor(fg);
        t.setTextSize(12);
        t.setTypeface(null, Typeface.BOLD);
        GradientDrawable d = new GradientDrawable();
        d.setColor(bg);
        d.setCornerRadius(Ui.dp(this, 6));
        t.setBackground(d);
        t.setPadding(Ui.dp(this, 8), Ui.dp(this, 3), Ui.dp(this, 8), Ui.dp(this, 3));
        return t;
    }

    private void confirmCancel(RendezVous r) {
        new AlertDialog.Builder(this)
                .setTitle("Annuler le rendez-vous")
                .setMessage("Annuler le rendez-vous du " + Ui.formatDate(r.date) + " à " + r.heureDebut + " avec Dr " + r.doctorNom + " ?")
                .setPositiveButton("Oui, annuler", (d, w) -> Async.run(() -> {
                    store.api().cancelRendezVous(token, r.id);
                    return true;
                }, ok -> load(), e -> Ui.showError(error, e.getMessage())))
                .setNegativeButton("Non", null)
                .show();
    }
}
