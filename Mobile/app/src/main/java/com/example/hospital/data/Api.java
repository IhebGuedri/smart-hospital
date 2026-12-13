package com.example.hospital.data;

import com.example.hospital.data.Models.AuthResult;
import com.example.hospital.data.Models.ChatResult;
import com.example.hospital.data.Models.RendezVous;
import com.example.hospital.data.Models.ScanResult;
import com.example.hospital.data.Models.SlotOption;
import com.example.hospital.data.Models.Triage;

import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.MultipartBody;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okhttp3.sse.EventSource;
import okhttp3.sse.EventSourceListener;
import okhttp3.sse.EventSources;

/**
 * Client des deux serveurs du PC (méthodes bloquantes : à appeler hors du thread UI, voir {@link Async}).
 *  - Spring Boot  http://IP:8080  : connexion par CIN, rendez-vous
 *  - Service IA   http://IP:8000  : OCR de la CIN, chatbot + agent LangGraph (aussi en SSE), appel vocal (WebSocket)
 */
public class Api {

    private static final MediaType JSON = MediaType.get("application/json; charset=utf-8");
    private static final MediaType JPEG = MediaType.get("image/jpeg");

    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)   // premier scan (chargement de l'OCR) et analyse IA
            .writeTimeout(60, TimeUnit.SECONDS)
            .build();

    /** Appel vocal : pas de délai de lecture (le serveur peut se taire longtemps), ping régulier. */
    private static final OkHttpClient WS_CLIENT = CLIENT.newBuilder()
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .pingInterval(20, TimeUnit.SECONDS)
            .build();

    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private final String host;

    public Api(String host) {
        this.host = host;
    }

    private String springUrl() { return "http://" + host + ":8080"; }
    private String aiUrl() { return "http://" + host + ":8000"; }

    private String call(String method, String url, String token, RequestBody body) throws ApiException {
        Request.Builder rb = new Request.Builder().url(url).method(method, body);
        if (token != null) rb.header("Authorization", "Bearer " + token);
        try (Response res = CLIENT.newCall(rb.build()).execute()) {
            String text = res.body() != null ? res.body().string() : "";
            if (!res.isSuccessful()) {
                String msg = "Erreur " + res.code();
                try {
                    JSONObject o = new JSONObject(text);
                    String m = o.optString("detail", o.optString("message", ""));
                    if (!m.isEmpty()) msg = m;
                } catch (JSONException ignored) {
                }
                throw new ApiException(res.code(), msg);
            }
            return text;
        } catch (IOException e) {
            throw new ApiException(0, "Serveur injoignable (" + host + "). Vérifiez l'adresse du PC et le Wi-Fi.");
        }
    }

    private static String str(JSONObject o, String key) {
        return o.isNull(key) ? null : o.optString(key, null);
    }

    // ------------------------------------------------------------------ OCR
    public ScanResult scanCin(byte[] jpeg) throws ApiException {
        RequestBody body = new MultipartBody.Builder().setType(MultipartBody.FORM)
                .addFormDataPart("image", "cin.jpg", RequestBody.create(jpeg, JPEG))
                .build();
        try {
            JSONObject o = new JSONObject(call("POST", aiUrl() + "/ocr/cin", null, body));
            JSONObject f = o.getJSONObject("fields");
            ScanResult r = new ScanResult();
            r.cin = f.optString("cin");
            r.nom = f.optString("nom");
            r.prenom = f.optString("prenom");
            r.filiation = f.optString("filiation");
            r.lieuNaissance = f.optString("lieuNaissance");
            r.dateNaissance = str(f, "dateNaissance");
            JSONArray w = o.optJSONArray("warnings");
            if (w != null) for (int i = 0; i < w.length(); i++) r.warnings.add(w.getString(i));
            return r;
        } catch (JSONException e) {
            throw new ApiException(500, "Réponse OCR invalide.");
        }
    }

    // ------------------------------------------------------------------ Connexion / inscription par CIN
    public AuthResult authWithCin(String cin, String prenom, String nom, String dateNaissanceIso,
                                  String lieuNaissance, String filiation, String telephone, String sexe) throws ApiException {
        try {
            JSONObject p = new JSONObject()
                    .put("cin", cin).put("prenom", prenom).put("nom", nom)
                    .put("dateNaissance", dateNaissanceIso != null ? dateNaissanceIso : JSONObject.NULL)
                    .put("lieuNaissance", lieuNaissance).put("filiation", filiation).put("telephone", telephone).put("sexe", sexe);
            JSONObject o = new JSONObject(call("POST", springUrl() + "/auth/patient/cin", null,
                    RequestBody.create(p.toString(), JSON)));
            AuthResult a = new AuthResult();
            a.token = o.getString("token");
            a.patientId = o.optString("patientId");
            a.nom = o.optString("nom");
            a.created = o.optBoolean("created");
            return a;
        } catch (JSONException e) {
            throw new ApiException(500, "Réponse de connexion invalide.");
        }
    }

    // ------------------------------------------------------------------ Chat (agent LangGraph)
    public ChatResult chat(String token, String sessionId, String message) throws ApiException {
        try {
            JSONObject p = new JSONObject().put("session_id", sessionId).put("message", message);
            return parseView(new JSONObject(call("POST", aiUrl() + "/chat", token, RequestBody.create(p.toString(), JSON))));
        } catch (JSONException e) {
            throw new ApiException(500, "Réponse de l'assistant invalide.");
        }
    }

    /** Vue renvoyée par /chat, l'événement SSE {@code done} et le message vocal {@code state}. */
    public static ChatResult parseView(JSONObject o) throws JSONException {
        ChatResult r = new ChatResult();
        r.reply = o.optString("reply");
        r.stage = o.optString("stage", "triage");
        JSONArray opts = o.optJSONArray("options");
        if (opts != null) for (int i = 0; i < opts.length(); i++) {
            JSONObject s = opts.getJSONObject(i);
            SlotOption so = new SlotOption();
            so.index = s.getInt("index");
            so.doctorNom = s.optString("doctorNom");
            so.date = s.optString("date");
            so.heureDebut = s.optString("heureDebut");
            so.heureFin = s.optString("heureFin");
            r.options.add(so);
        }
        JSONObject t = o.optJSONObject("triage");
        if (t != null) {
            r.triage = new Triage();
            r.triage.maladie = t.optString("maladie");
            r.triage.urgence = t.optString("urgence");
            r.triage.conclu = t.optBoolean("conclu");
        }
        JSONObject rdv = o.optJSONObject("rendez_vous");
        if (rdv != null) {
            r.rendezVous = new RendezVous();
            r.rendezVous.id = rdv.optString("id");
            r.rendezVous.doctorNom = rdv.optString("doctorNom");
            r.rendezVous.date = rdv.optString("date");
            r.rendezVous.heureDebut = rdv.optString("heureDebut");
            r.rendezVous.heureFin = rdv.optString("heureFin");
            r.rendezVous.statut = rdv.optString("statut");
        }
        return r;
    }

    /** Rappels du chat en streaming, tous appelés sur le thread UI. */
    public interface ChatStreamListener {
        void onStep(String node, String label);
        void onToken(String t);
        void onDone(ChatResult result);
        /** {@code received} : au moins un événement était arrivé avant l'échec (sinon on peut se rabattre sur /chat). */
        void onError(ApiException error, boolean received);
    }

    /**
     * POST /chat/stream en Server-Sent Events : step {node,label} · token {t} · done {vue} · error {status,detail} · ping.
     * Non bloquant ; renvoie la source pour pouvoir l'annuler ({@link EventSource#cancel()}).
     */
    public EventSource chatStream(String token, String sessionId, String message, ChatStreamListener l) {
        String body;
        try {
            body = new JSONObject().put("session_id", sessionId).put("message", message).toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        Request.Builder rb = new Request.Builder().url(aiUrl() + "/chat/stream")
                .header("Accept", "text/event-stream")
                .post(RequestBody.create(body, JSON));
        if (token != null) rb.header("Authorization", "Bearer " + token);

        final boolean[] received = {false};
        final boolean[] finished = {false};
        EventSourceListener listener = new EventSourceListener() {
            @Override
            public void onEvent(EventSource es, String id, String type, String data) {
                received[0] = true;
                if (type == null || "ping".equals(type)) return;
                try {
                    switch (type) {
                        case "token": {
                            String t = new JSONObject(data).optString("t");
                            MAIN.post(() -> { if (!finished[0]) l.onToken(t); });
                            break;
                        }
                        case "step": {
                            JSONObject o = new JSONObject(data);
                            String node = o.optString("node"), label = o.optString("label");
                            MAIN.post(() -> { if (!finished[0]) l.onStep(node, label); });
                            break;
                        }
                        case "done": {
                            ChatResult r = parseView(new JSONObject(data));
                            finish(() -> l.onDone(r));
                            es.cancel();
                            break;
                        }
                        case "error": {
                            JSONObject o = new JSONObject(data);
                            ApiException e = new ApiException(o.optInt("status", 500),
                                    o.optString("detail", "L'assistant ne répond pas."));
                            finish(() -> l.onError(e, true));
                            es.cancel();
                            break;
                        }
                        default:
                            break;
                    }
                } catch (JSONException e) {
                    finish(() -> l.onError(new ApiException(500, "Réponse de l'assistant invalide."), true));
                    es.cancel();
                }
            }

            @Override
            public void onClosed(EventSource es) {
                finish(() -> l.onError(new ApiException(0, "Connexion interrompue avant la fin de la réponse."), received[0]));
            }

            @Override
            public void onFailure(EventSource es, Throwable t, Response res) {
                ApiException e;
                if (res != null && !res.isSuccessful()) {
                    String msg = "Erreur " + res.code();
                    try {
                        String text = res.body() != null ? res.body().string() : "";
                        String m = new JSONObject(text).optString("detail", "");
                        if (!m.isEmpty()) msg = m;
                    } catch (Exception ignored) {
                    }
                    e = new ApiException(res.code(), msg);
                } else {
                    e = new ApiException(0, "Serveur injoignable (" + host + "). Vérifiez l'adresse du PC et le Wi-Fi.");
                }
                ApiException err = e;
                finish(() -> l.onError(err, received[0]));
            }

            private void finish(Runnable r) {
                MAIN.post(() -> {
                    if (finished[0]) return;
                    finished[0] = true;
                    r.run();
                });
            }
        };
        return EventSources.createFactory(CLIENT).newEventSource(rb.build(), listener);
    }

    // ------------------------------------------------------------------ Appel vocal (WebSocket -> Gemini Live)
    /** ws://IP:8000/voice/ws (wss si le service IA passe un jour en https). */
    public String voiceWsUrl() {
        return aiUrl().replaceFirst("^http", "ws") + "/voice/ws";
    }

    /** Ouvre le WebSocket de l'appel vocal ; le client envoie ensuite {"type":"start",...}. */
    public WebSocket openVoice(WebSocketListener listener) {
        Request req = new Request.Builder().url(voiceWsUrl()).build();
        return WS_CLIENT.newWebSocket(req, listener);
    }

    // ------------------------------------------------------------------ Rendez-vous
    public List<RendezVous> myRendezVous(String token) throws ApiException {
        try {
            JSONArray a = new JSONArray(call("GET", springUrl() + "/patient/rendez-vous", token, null));
            List<RendezVous> list = new ArrayList<>();
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                RendezVous r = new RendezVous();
                r.id = o.getString("id");
                r.doctorNom = o.optString("doctorNom");
                r.speciality = str(o, "speciality");
                r.date = o.optString("date");
                r.heureDebut = o.optString("heureDebut");
                r.heureFin = o.optString("heureFin");
                r.statut = o.optString("statut");
                r.motif = o.optString("motif");
                r.lieuExamen = str(o, "lieuExamen");
                list.add(r);
            }
            return list;
        } catch (JSONException e) {
            throw new ApiException(500, "Réponse rendez-vous invalide.");
        }
    }

    public void cancelRendezVous(String token, String id) throws ApiException {
        call("DELETE", springUrl() + "/patient/rendez-vous/" + id, token, null);
    }

    // ------------------------------------------------------------------ Dossier médical
    /** GET /patient/dossier : dossier du patient connecté (JSON brut, rendu par DossierActivity). */
    public JSONObject myDossier(String token) throws ApiException {
        try {
            return new JSONObject(call("GET", springUrl() + "/patient/dossier", token, null));
        } catch (JSONException e) {
            throw new ApiException(500, "Réponse dossier invalide.");
        }
    }
}
