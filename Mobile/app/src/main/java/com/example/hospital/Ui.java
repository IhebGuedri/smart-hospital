package com.example.hospital;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.text.Html;
import android.text.Spanned;
import android.text.TextUtils;
import android.view.View;
import android.widget.TextView;

import com.example.hospital.data.SessionStore;

import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

/** Petites fonctions partagées par les écrans. */
public final class Ui {
    private Ui() {}

    private static final String[] JOURS = {"dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."};

    public static boolean isArabic(String s) {
        if (s == null) return false;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '؀' && c <= 'ۿ') return true;
        }
        return false;
    }

    /** Aligne à droite et en RTL un texte arabe (noms lus sur la CIN, messages du patient). */
    public static void applyDirection(TextView v, String text) {
        boolean rtl = isArabic(text);
        v.setTextDirection(rtl ? View.TEXT_DIRECTION_RTL : View.TEXT_DIRECTION_FIRST_STRONG);
        v.setTextAlignment(rtl ? View.TEXT_ALIGNMENT_VIEW_END : View.TEXT_ALIGNMENT_VIEW_START);
    }

    /** "2026-11-27" -> "ven. 27/11" (sans java.time : minSdk 24). */
    public static String formatDate(String iso) {
        try {
            Date d = new SimpleDateFormat("yyyy-MM-dd", Locale.FRANCE).parse(iso);
            Calendar c = Calendar.getInstance();
            c.setTime(d);
            return JOURS[c.get(Calendar.DAY_OF_WEEK) - 1] + " " + new SimpleDateFormat("dd/MM", Locale.FRANCE).format(d);
        } catch (ParseException | NullPointerException e) {
            return iso;
        }
    }

    public static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.FRANCE).format(new Date());
    }

    /** Rend le **gras** et les retours à la ligne renvoyés par l'agent. */
    public static Spanned rich(String text) {
        String html = TextUtils.htmlEncode(text)
                .replaceAll("\\*\\*([^*]+)\\*\\*", "<b>$1</b>")
                .replace("\n", "<br>");
        return Html.fromHtml(html, Html.FROM_HTML_MODE_LEGACY);
    }

    public static int dp(Context c, int value) {
        return Math.round(value * c.getResources().getDisplayMetrics().density);
    }

    public static void showError(TextView v, String message) {
        v.setText(message);
        v.setVisibility(message == null || message.isEmpty() ? View.GONE : View.VISIBLE);
    }

    /** Remplit la barre du haut (include top_bar) : nom du patient, bouton de bascule, déconnexion. */
    public static void setupTopBar(Activity a, SessionStore store, String switchLabel, Class<?> switchTo) {
        ((TextView) a.findViewById(R.id.barStatus)).setText(store.wasCreated() ? "Dossier créé ✓" : "Connecté");
        TextView name = a.findViewById(R.id.barName);
        name.setText(store.getNom());
        TextView sw = a.findViewById(R.id.barSwitch);
        sw.setText(switchLabel);
        sw.setOnClickListener(v -> {
            a.startActivity(new Intent(a, switchTo).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT));
        });
        a.findViewById(R.id.barLogout).setOnClickListener(v -> logout(a, store));
    }

    /** Fin de session (déconnexion ou JWT expiré) : retour au scan de la CIN. */
    public static void logout(Activity a, SessionStore store) {
        store.clear();
        a.startActivity(new Intent(a, ScanActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        a.finish();
    }
}
