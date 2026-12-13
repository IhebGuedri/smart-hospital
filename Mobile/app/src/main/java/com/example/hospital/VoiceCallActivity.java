package com.example.hospital;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioTrack;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.audiofx.NoiseSuppressor;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.example.hospital.data.Api;
import com.example.hospital.data.Models.ChatResult;
import com.example.hospital.data.Models.SlotOption;
import com.example.hospital.data.SessionStore;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.UUID;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * Appel vocal avec l'assistant : WebSocket ws://IP:8000/voice/ws relayé par le serveur vers Gemini Live.
 *  client -> serveur : {"type":"start","token","session_id"}, trames PCM16 LE mono 16 kHz (~40 ms),
 *                      {"type":"choose","index":n}, {"type":"stop"}
 *  serveur -> client : {"type":"ready"}, trames PCM16 LE mono 24 kHz, {"type":"transcript","role","text"},
 *                      {"type":"state",...vue}, {"type":"interrupted"}, {"type":"turn_complete"}, {"type":"error","detail"}
 */
public class VoiceCallActivity extends AppCompatActivity {

    public static final String EXTRA_SESSION_ID = "session_id";
    /** Renvoyés à ChatActivity : dernière réponse de l'agent et étape atteinte. */
    public static final String EXTRA_REPLY = "reply";
    public static final String EXTRA_STAGE = "stage";

    private static final int IN_RATE = 16000;
    private static final int OUT_RATE = 24000;
    private static final int FRAME_BYTES = IN_RATE / 25 * 2;   // 40 ms de PCM16 mono = 1280 octets

    private SessionStore store;
    private String token, sessionId;

    private TextView status, error;
    private LinearLayout messages, optionsBox;
    private ScrollView scroll;

    private WebSocket ws;
    private volatile boolean running = false;   // capture + lecture actives
    private boolean ended = false;

    private AudioRecord recorder;
    private AcousticEchoCanceler aec;
    private NoiseSuppressor ns;
    private Thread recordThread, playThread;
    private AudioTrack track;
    private final LinkedBlockingQueue<byte[]> playQueue = new LinkedBlockingQueue<>();

    private AudioManager audioManager;
    private int previousMode = AudioManager.MODE_NORMAL;
    private boolean previousSpeaker = false;
    private boolean audioModeSet = false;

    // transcription : les fragments consécutifs d'un même rôle vont dans la même bulle
    private TextView lastBubble;
    private String lastRole;
    private final StringBuilder lastText = new StringBuilder();

    private String lastReply, lastStage;

    private final ActivityResultLauncher<String> micPermission =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
                if (granted) connect();
                else fail("Le micro est nécessaire pour l'appel. Autorisez-le dans les réglages, ou utilisez le chat écrit.");
            });

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        store = new SessionStore(this);
        token = store.getToken();
        if (token == null) { Ui.logout(this, store); return; }
        sessionId = getIntent().getStringExtra(EXTRA_SESSION_ID);
        if (sessionId == null) sessionId = UUID.randomUUID().toString();

        setContentView(R.layout.activity_voice_call);
        status = findViewById(R.id.callStatus);
        error = findViewById(R.id.callError);
        messages = findViewById(R.id.callMessages);
        optionsBox = findViewById(R.id.callOptions);
        scroll = findViewById(R.id.callScroll);
        findViewById(R.id.btnHangup).setOnClickListener(v -> hangUp());
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() { hangUp(); }
        });

        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            connect();
        } else {
            status.setText("Autorisation du micro…");
            micPermission.launch(Manifest.permission.RECORD_AUDIO);
        }
    }

    // ------------------------------------------------------------------ WebSocket
    private void connect() {
        status.setText("Connexion…");
        Api api = store.api();
        ws = api.openVoice(new WebSocketListener() {
            @Override
            public void onOpen(WebSocket socket, Response response) {
                try {
                    socket.send(new JSONObject().put("type", "start").put("token", token)
                            .put("session_id", sessionId).toString());
                } catch (JSONException ignored) {
                }
            }

            @Override
            public void onMessage(WebSocket socket, ByteString bytes) {
                if (running) playQueue.offer(bytes.toByteArray());   // PCM16 24 kHz de l'assistant
            }

            @Override
            public void onMessage(WebSocket socket, String text) {
                JSONObject o;
                try {
                    o = new JSONObject(text);
                } catch (JSONException e) {
                    return;
                }
                if ("interrupted".equals(o.optString("type"))) interruptPlayback();   // sans attendre le thread UI
                runOnUiThread(() -> onServerMessage(o));
            }

            @Override
            public void onClosing(WebSocket socket, int code, String reason) {
                socket.close(1000, null);
                runOnUiThread(() -> onSocketClosed(code));
            }

            @Override
            public void onFailure(WebSocket socket, Throwable t, Response response) {
                runOnUiThread(() -> {
                    if (ended) return;
                    fail("Appel coupé : serveur injoignable ou connexion perdue.");
                });
            }
        });
    }

    private void onServerMessage(JSONObject o) {
        if (ended) return;
        switch (o.optString("type")) {
            case "ready":
                status.setText("En ligne — parlez, je vous écoute");
                startAudio();
                break;
            case "transcript":
                addTranscript(o.optString("role"), o.optString("text"));
                break;
            case "turn_complete":
                lastRole = null;   // la prochaine phrase ouvre une nouvelle bulle
                break;
            case "interrupted":
                lastRole = null;
                break;
            case "state":
                try {
                    onState(Api.parseView(o));
                } catch (JSONException ignored) {
                }
                break;
            case "error":
                fail(o.optString("detail", "Erreur pendant l'appel."));
                break;
            default:
                break;
        }
    }

    private void onSocketClosed(int code) {
        if (ended) return;
        if (code == 4401) { stopAll(); Ui.logout(this, store); return; }
        stopAll();
        status.setText("Appel terminé");
    }

    private void sendJson(JSONObject o) {
        if (ws != null) ws.send(o.toString());
    }

    private void choose(int index) {
        try {
            sendJson(new JSONObject().put("type", "choose").put("index", index));
        } catch (JSONException ignored) {
        }
        optionsBox.removeAllViews();
        optionsBox.setVisibility(View.GONE);
        status.setText("Réservation du créneau " + index + "…");
    }

    private void hangUp() {
        if (ws != null && !ended) {
            try {
                ws.send(new JSONObject().put("type", "stop").toString());
            } catch (JSONException ignored) {
            }
            ws.close(1000, "raccroché");
        }
        stopAll();
        Intent data = new Intent();
        data.putExtra(EXTRA_REPLY, lastReply);
        data.putExtra(EXTRA_STAGE, lastStage);
        setResult(RESULT_OK, data);
        finish();
    }

    private void fail(String message) {
        Ui.showError(error, message);
        status.setText("Appel terminé");
        stopAll();
        if (ws != null) ws.cancel();
    }

    // ------------------------------------------------------------------ état de l'agent (créneaux, RDV)
    private void onState(ChatResult r) {
        lastReply = r.reply;
        lastStage = r.stage;
        optionsBox.removeAllViews();
        if ("choix".equals(r.stage) && !r.options.isEmpty()) {
            for (SlotOption o : r.options) optionsBox.addView(slotCard(o), cardParams());
            optionsBox.setVisibility(View.VISIBLE);
            status.setText("Choisissez un créneau (à voix haute ou en touchant)");
        } else {
            optionsBox.setVisibility(View.GONE);
        }
        if (r.rendezVous != null && "termine".equals(r.stage)) {
            TextView t = new TextView(this);
            t.setText(Ui.rich("✅ **Rendez-vous confirmé**\nDr " + r.rendezVous.doctorNom + "\n"
                    + Ui.formatDate(r.rendezVous.date) + " · " + r.rendezVous.heureDebut
                    + (r.rendezVous.heureFin.isEmpty() ? "" : " – " + r.rendezVous.heureFin)));
            t.setTextColor(ContextCompat.getColor(this, R.color.ink));
            t.setBackgroundColor(ContextCompat.getColor(this, R.color.mint_bg));
            int p = Ui.dp(this, 14);
            t.setPadding(p, p, p, p);
            addRow(t);
            lastRole = null;
            status.setText("Rendez-vous réservé — vous pouvez raccrocher");
        }
    }

    private View slotCard(SlotOption o) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setBackgroundResource(R.drawable.bg_slot);
        int p = Ui.dp(this, 12);
        card.setPadding(p, p, p, p);

        TextView num = new TextView(this);
        num.setText(String.valueOf(o.index));
        num.setTextColor(ContextCompat.getColor(this, R.color.white));
        num.setGravity(Gravity.CENTER);
        num.setTypeface(null, android.graphics.Typeface.BOLD);
        num.setBackgroundResource(R.drawable.bg_circle);
        card.addView(num, new LinearLayout.LayoutParams(Ui.dp(this, 30), Ui.dp(this, 30)));

        TextView label = new TextView(this);
        label.setText(Ui.rich("**Dr " + o.doctorNom + "**\n" + Ui.formatDate(o.date) + " · " + o.heureDebut + " – " + o.heureFin));
        label.setTextColor(ContextCompat.getColor(this, R.color.ink));
        label.setPadding(Ui.dp(this, 12), 0, 0, 0);
        card.addView(label);

        card.setOnClickListener(v -> choose(o.index));
        return card;
    }

    private LinearLayout.LayoutParams cardParams() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Ui.dp(this, 8);
        return lp;
    }

    // ------------------------------------------------------------------ transcription
    private void addTranscript(String role, String text) {
        if (text == null || text.isEmpty()) return;
        boolean user = "user".equals(role);
        if (lastBubble != null && role.equals(lastRole)) {
            lastText.append(text);
        } else {
            lastText.setLength(0);
            lastText.append(text.trim());
            lastBubble = new TextView(this);
            lastBubble.setTextSize(15);
            lastBubble.setTextColor(ContextCompat.getColor(this, user ? R.color.white : R.color.ink));
            lastBubble.setBackgroundResource(user ? R.drawable.bg_bubble_user : R.drawable.bg_bubble_bot);
            int p = Ui.dp(this, 12);
            lastBubble.setPadding(p, p, p, p);
            lastBubble.setMaxWidth(Math.round(getResources().getDisplayMetrics().widthPixels * 0.8f));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.gravity = user ? Gravity.END : Gravity.START;
            lp.bottomMargin = Ui.dp(this, 10);
            messages.addView(lastBubble, lp);
            lastRole = role;
        }
        String s = lastText.toString();
        lastBubble.setText(s);
        Ui.applyDirection(lastBubble, s);
        scrollToEnd();
    }

    private void addRow(View v) {
        messages.addView(v, cardParams());
        scrollToEnd();
    }

    private void scrollToEnd() {
        scroll.post(() -> scroll.fullScroll(View.FOCUS_DOWN));
    }

    // ------------------------------------------------------------------ audio
    @SuppressLint("MissingPermission")   // vérifiée avant connect()
    @SuppressWarnings("deprecation")
    private void startAudio() {
        if (running) return;

        if (audioManager != null) {
            previousMode = audioManager.getMode();
            previousSpeaker = audioManager.isSpeakerphoneOn();
            audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
            audioManager.setSpeakerphoneOn(true);   // mains libres : le patient regarde les créneaux
            audioModeSet = true;
        }

        int minIn = AudioRecord.getMinBufferSize(IN_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        try {
            recorder = new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, IN_RATE,
                    AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(minIn, FRAME_BYTES * 4));
        } catch (RuntimeException e) {
            recorder = null;
        }
        if (recorder == null || recorder.getState() != AudioRecord.STATE_INITIALIZED) {
            fail("Impossible d'ouvrir le micro.");
            return;
        }
        if (AcousticEchoCanceler.isAvailable()) {
            aec = AcousticEchoCanceler.create(recorder.getAudioSessionId());
            if (aec != null) aec.setEnabled(true);
        }
        if (NoiseSuppressor.isAvailable()) {
            ns = NoiseSuppressor.create(recorder.getAudioSessionId());
            if (ns != null) ns.setEnabled(true);
        }

        int minOut = AudioTrack.getMinBufferSize(OUT_RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
        track = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build())
                .setAudioFormat(new AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(OUT_RATE)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build())
                .setTransferMode(AudioTrack.MODE_STREAM)
                .setBufferSizeInBytes(Math.max(minOut, OUT_RATE / 5 * 2))   // ~200 ms
                .build();
        track.play();

        running = true;
        final AudioRecord rec = recorder;
        final WebSocket socket = ws;
        recordThread = new Thread(() -> {
            byte[] buf = new byte[FRAME_BYTES];
            rec.startRecording();
            while (running) {
                int n = 0;
                while (running && n < FRAME_BYTES) {   // trame complète de 40 ms
                    int r = rec.read(buf, n, FRAME_BYTES - n);
                    if (r <= 0) break;
                    n += r;
                }
                if (!running || n <= 0) break;
                socket.send(ByteString.of(buf, 0, n));   // PCM16 little-endian (ordre natif Android)
            }
        }, "voice-mic");
        recordThread.start();

        final AudioTrack out = track;
        playThread = new Thread(() -> {
            while (running) {
                try {
                    byte[] chunk = playQueue.poll(200, TimeUnit.MILLISECONDS);
                    if (chunk != null && running) out.write(chunk, 0, chunk.length);
                } catch (InterruptedException e) {
                    return;
                } catch (IllegalStateException e) {
                    return;   // piste libérée pendant l'écriture
                }
            }
        }, "voice-speaker");
        playThread.start();
    }

    /** Le patient coupe la parole : on jette ce qui reste à jouer. */
    private void interruptPlayback() {
        playQueue.clear();
        AudioTrack t = track;
        if (t == null) return;
        try {
            t.pause();
            t.flush();
            t.play();
        } catch (IllegalStateException ignored) {
        }
    }

    @SuppressWarnings("deprecation")
    private void stopAll() {
        ended = true;
        running = false;
        playQueue.clear();
        if (recorder != null) {
            try { recorder.stop(); } catch (IllegalStateException ignored) { }   // débloque read()
        }
        if (recordThread != null) {
            try { recordThread.join(300); } catch (InterruptedException ignored) { }
            recordThread = null;
        }
        if (playThread != null) {
            playThread.interrupt();
            try { playThread.join(300); } catch (InterruptedException ignored) { }
            playThread = null;
        }
        if (recorder != null) {
            recorder.release();
            recorder = null;
        }
        if (aec != null) { aec.release(); aec = null; }
        if (ns != null) { ns.release(); ns = null; }
        if (track != null) {
            try { track.pause(); track.flush(); track.stop(); } catch (IllegalStateException ignored) { }
            track.release();
            track = null;
        }
        if (audioManager != null && audioModeSet) {
            audioModeSet = false;
            audioManager.setSpeakerphoneOn(previousSpeaker);
            audioManager.setMode(previousMode);
        }
    }

    @Override
    protected void onDestroy() {
        if (ws != null) ws.cancel();
        stopAll();
        super.onDestroy();
    }
}
