package com.example.hospital.data;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Base64;

import com.example.hospital.BuildConfig;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;

/** Session patient (JWT valable 1 h) et adresse du PC, gardées dans les SharedPreferences. */
public class SessionStore {

    /**
     * Adresse du PC par défaut : 10.0.2.2 dans l'émulateur, sinon l'IP Wi-Fi du PC qui a compilé l'APK
     * (BuildConfig.DEV_HOST, voir app/build.gradle.kts). Modifiable dans l'écran de scan.
     */
    public static final String DEFAULT_HOST = isEmulator() ? "10.0.2.2" : BuildConfig.DEV_HOST;

    private static boolean isEmulator() {
        return Build.FINGERPRINT.startsWith("generic") || Build.FINGERPRINT.contains("emulator")
                || Build.MODEL.contains("sdk_gphone") || Build.MODEL.contains("Emulator")
                || Build.HARDWARE.contains("ranchu") || Build.HARDWARE.contains("goldfish");
    }

    private final SharedPreferences prefs;

    public SessionStore(Context context) {
        prefs = context.getSharedPreferences("hopital", Context.MODE_PRIVATE);
    }

    public String getHost() {
        String h = prefs.getString("host", null);
        // 10.0.2.2 ne marche que dans l'émulateur : sur un téléphone on repasse à l'IP du PC
        if (h == null || h.isEmpty() || ("10.0.2.2".equals(h) && !isEmulator())) return DEFAULT_HOST;
        return h;
    }

    public void setHost(String host) { prefs.edit().putString("host", host.trim()).apply(); }

    public Api api() { return new Api(getHost()); }

    public void save(Models.AuthResult a) {
        prefs.edit().putString("token", a.token).putString("patientId", a.patientId)
                .putString("nom", a.nom).putBoolean("created", a.created).apply();
    }

    /** Jeton valide, ou null si absent / expiré (le patient doit rescanner sa CIN). */
    public String getToken() {
        String token = prefs.getString("token", null);
        if (token == null) return null;
        if (isExpired(token)) {
            clear();
            return null;
        }
        return token;
    }

    public String getNom() { return prefs.getString("nom", ""); }

    public boolean wasCreated() { return prefs.getBoolean("created", false); }

    public void clear() {
        prefs.edit().remove("token").remove("patientId").remove("nom").remove("created").apply();
    }

    private static boolean isExpired(String token) {
        try {
            String payload = new String(Base64.decode(token.split("\\.")[1],
                    Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP), StandardCharsets.UTF_8);
            return new JSONObject(payload).getLong("exp") * 1000 <= System.currentTimeMillis();
        } catch (Exception e) {
            return true;
        }
    }
}
