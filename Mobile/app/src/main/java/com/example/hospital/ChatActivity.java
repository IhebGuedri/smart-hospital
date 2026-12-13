package com.example.hospital;

import android.content.Intent;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.example.hospital.data.Api;
import com.example.hospital.data.ApiException;
import com.example.hospital.data.Async;
import com.example.hospital.data.Models.ChatResult;
import com.example.hospital.data.Models.SlotOption;
import com.example.hospital.data.SessionStore;
import com.google.android.material.button.MaterialButton;

import java.util.UUID;

import okhttp3.sse.EventSource;

/** Étape 3 : chatbot (modèle personnel) + agent LangGraph qui choisit le médecin et réserve. */
public class ChatActivity extends AppCompatActivity {

    private SessionStore store;
    private String token;
    private String sessionId = UUID.randomUUID().toString();
    private int userMessages = 0;
    private boolean busy = false;

    private LinearLayout messages;
    private ScrollView scroll;
    private EditText input;
    private MaterialButton btnSend, btnRestart;
    private View inputBar;
    private TextView triage;
    private View typing;      // indicateur "l'assistant écrit…"
    private View optionsView; // boutons des créneaux proposés
    private TextView typingLabel;           // texte de l'indicateur (mis à jour par les étapes SSE)
    private TextView streamBubble;          // bulle de l'assistant en cours de streaming
    private final StringBuilder streamText = new StringBuilder();
    private EventSource stream;
    private final ActivityResultLauncher<Intent> callLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), this::onCallEnded);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        store = new SessionStore(this);
        token = store.getToken();
        if (token == null) { Ui.logout(this, store); return; }

        setContentView(R.layout.activity_chat);
        Ui.setupTopBar(this, store, "Mes RDV", RendezVousActivity.class);
        messages = findViewById(R.id.messages);
        scroll = findViewById(R.id.scroll);
        input = findViewById(R.id.input);
        btnSend = findViewById(R.id.btnSend);
        btnRestart = findViewById(R.id.btnRestart);
        inputBar = findViewById(R.id.inputBar);
        triage = findViewById(R.id.triage);

        btnSend.setOnClickListener(v -> send(input.getText().toString()));
        input.setOnEditorActionListener((v, id, ev) -> {
            if (id == EditorInfo.IME_ACTION_SEND) { send(input.getText().toString()); return true; }
            return false;
        });
        btnRestart.setOnClickListener(v -> restart());
        findViewById(R.id.btnCall).setOnClickListener(v -> startCall());
        restart();
    }

    private void restart() {
        if (stream != null) { stream.cancel(); stream = null; }
        if (busy) setBusy(false);
        removeOptions();
        sessionId = UUID.randomUUID().toString();
        userMessages = 0;
        messages.removeAllViews();
        triage.setVisibility(View.GONE);
        setStage("triage");
        addBubble(false, "Bonjour " + store.getNom() + " 👋\nJe suis l'assistant de l'hôpital. Décrivez-moi ce qui "
                + "ne va pas : je vous poserai quelques questions, puis je vous trouverai le bon médecin et un rendez-vous.");
    }

    private void setStage(String stage) {
        boolean done = "termine".equals(stage);
        inputBar.setVisibility(done ? View.GONE : View.VISIBLE);
        btnRestart.setVisibility(done ? View.VISIBLE : View.GONE);
        input.setHint("choix".equals(stage) ? "Numéro du créneau ou « autre »" : "Décrivez vos symptômes…");
    }

    private void send(String raw) {
        String msg = raw.trim();
        if (msg.isEmpty() || busy) return;
        input.setText("");
        removeOptions();
        addBubble(true, msg);
        userMessages++;
        setBusy(true);
        streamText.setLength(0);
        streamBubble = null;
        stream = store.api().chatStream(token, sessionId, msg, new Api.ChatStreamListener() {
            @Override
            public void onStep(String node, String label) {
                if (typingLabel != null && label != null && !label.isEmpty()) typingLabel.setText(label);
            }

            @Override
            public void onToken(String t) {
                streamText.append(t);
                if (streamBubble == null) {
                    streamBubble = addBubble(false, streamText.toString());
                    if (typing != null) { messages.removeView(typing); messages.addView(typing); }  // indicateur sous la bulle
                } else {
                    streamBubble.setText(Ui.rich(streamText.toString()));
                    Ui.applyDirection(streamBubble, streamText.toString());
                    scrollToEnd();
                }
            }

            @Override
            public void onDone(ChatResult r) {
                stream = null;
                showResult(r);
            }

            @Override
            public void onError(ApiException e, boolean received) {
                stream = null;
                if (e.status == 401) { Ui.logout(ChatActivity.this, store); return; }
                if (!received) { sendClassic(msg); return; }   // /chat/stream indisponible : ancien POST /chat
                failed(e, msg);
            }
        });
    }

    /** Repli : POST /chat (réponse complète d'un coup). */
    private void sendClassic(String msg) {
        Async.run(() -> store.api().chat(token, sessionId, msg), this::showResult, e -> {
            if (e instanceof ApiException && ((ApiException) e).status == 401) { Ui.logout(this, store); return; }
            failed(e, msg);
        });
    }

    private void showResult(ChatResult r) {
        setBusy(false);
        // la vue finale fait foi : elle remplace le texte reçu jeton par jeton
        if (streamBubble != null) {
            streamBubble.setText(Ui.rich(r.reply));
            Ui.applyDirection(streamBubble, r.reply);
            streamBubble = null;
        } else {
            addBubble(false, r.reply);
        }
        setStage(r.stage);
        if (r.triage != null && r.triage.conclu) showTriage(r.triage.maladie, "ELEVEE".equals(r.triage.urgence));
        if ("choix".equals(r.stage) && !r.options.isEmpty()) showOptions(r);
    }

    private void failed(Exception e, String msg) {
        setBusy(false);
        if (streamBubble != null) { messages.removeView(streamBubble); streamBubble = null; }
        addError(e.getMessage() != null ? e.getMessage() : "L'assistant ne répond pas.");
        input.setText(msg);   // le patient peut renvoyer son message
    }

    private void startCall() {
        if (busy) return;
        if (stream != null) { stream.cancel(); stream = null; }
        callLauncher.launch(new Intent(this, VoiceCallActivity.class)
                .putExtra(VoiceCallActivity.EXTRA_SESSION_ID, sessionId));
    }

    /** Retour de l'appel : même session côté agent, on affiche où on en est. */
    private void onCallEnded(ActivityResult res) {
        Intent d = res.getData();
        if (d == null) return;
        String reply = d.getStringExtra(VoiceCallActivity.EXTRA_REPLY);
        String stage = d.getStringExtra(VoiceCallActivity.EXTRA_STAGE);
        if (reply == null || reply.isEmpty()) return;
        removeOptions();
        addBubble(false, "📞 " + reply);
        if (stage != null) setStage(stage);
    }

    @Override
    protected void onDestroy() {
        if (stream != null) stream.cancel();
        super.onDestroy();
    }

    private void setBusy(boolean b) {
        busy = b;
        btnSend.setEnabled(!b);
        if (b) {
            LinearLayout row = new LinearLayout(this);
            row.setGravity(Gravity.CENTER_VERTICAL);
            ProgressBar pb = new ProgressBar(this);
            pb.setIndeterminateTintList(ContextCompat.getColorStateList(this, R.color.teal));
            row.addView(pb, new LinearLayout.LayoutParams(Ui.dp(this, 20), Ui.dp(this, 20)));
            TextView t = new TextView(this);
            t.setText(userMessages >= 2 ? "Analyse et recherche d'un médecin…" : "L'assistant écrit…");
            typingLabel = t;
            t.setTextColor(ContextCompat.getColor(this, R.color.muted));
            t.setPadding(Ui.dp(this, 8), 0, 0, 0);
            row.addView(t);
            typing = row;
            addRow(row);
        } else if (typing != null) {
            messages.removeView(typing);
            typing = null;
            typingLabel = null;
        }
    }

    private void showTriage(String maladie, boolean urgent) {
        triage.setText((urgent ? "⚠️ Urgence : " : "Orientation : ") + maladie);
        triage.setTextColor(ContextCompat.getColor(this, urgent ? R.color.danger : R.color.ink));
        triage.setBackgroundColor(ContextCompat.getColor(this, urgent ? R.color.danger_bg : R.color.mint_bg));
        triage.setVisibility(View.VISIBLE);
    }

    /** Un bouton par créneau proposé par l'agent + "Autres horaires". */
    private void showOptions(ChatResult r) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        for (SlotOption o : r.options) {
            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.HORIZONTAL);
            card.setGravity(Gravity.CENTER_VERTICAL);
            card.setBackgroundResource(R.drawable.bg_slot);
            int p = Ui.dp(this, 14);
            card.setPadding(p, p, p, p);

            TextView num = new TextView(this);
            num.setText(String.valueOf(o.index));
            num.setTextColor(ContextCompat.getColor(this, R.color.white));
            num.setGravity(Gravity.CENTER);
            num.setTypeface(null, android.graphics.Typeface.BOLD);
            num.setBackgroundResource(R.drawable.bg_circle);
            card.addView(num, new LinearLayout.LayoutParams(Ui.dp(this, 32), Ui.dp(this, 32)));

            TextView label = new TextView(this);
            label.setText(Ui.rich("**Dr " + o.doctorNom + "**\n" + Ui.formatDate(o.date) + " · " + o.heureDebut + " – " + o.heureFin));
            label.setTextColor(ContextCompat.getColor(this, R.color.ink));
            label.setPadding(Ui.dp(this, 12), 0, 0, 0);
            card.addView(label);

            card.setOnClickListener(v -> send(String.valueOf(o.index)));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = Ui.dp(this, 8);
            box.addView(card, lp);
        }
        MaterialButton other = new MaterialButton(this, null, com.google.android.material.R.attr.materialButtonOutlinedStyle);
        other.setText("Autres horaires");
        other.setAllCaps(false);
        other.setTextColor(ContextCompat.getColor(this, R.color.ink));
        other.setOnClickListener(v -> send("autre"));
        box.addView(other, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Ui.dp(this, 52)));
        optionsView = box;
        addRow(box);
    }

    private void removeOptions() {
        if (optionsView != null) {
            messages.removeView(optionsView);
            optionsView = null;
        }
    }

    private TextView addBubble(boolean fromUser, String text) {
        TextView t = new TextView(this);
        t.setText(Ui.rich(text));
        t.setTextSize(15);
        t.setLineSpacing(Ui.dp(this, 3), 1f);
        t.setTextColor(ContextCompat.getColor(this, fromUser ? R.color.white : R.color.ink));
        t.setBackgroundResource(fromUser ? R.drawable.bg_bubble_user : R.drawable.bg_bubble_bot);
        int p = Ui.dp(this, 12);
        t.setPadding(p, p, p, p);
        t.setMaxWidth(Math.round(getResources().getDisplayMetrics().widthPixels * 0.8f));
        Ui.applyDirection(t, text);

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.gravity = fromUser ? Gravity.END : Gravity.START;
        lp.bottomMargin = Ui.dp(this, 10);
        messages.addView(t, lp);
        scrollToEnd();
        return t;
    }

    private void addError(String message) {
        TextView t = new TextView(this);
        t.setBackgroundResource(R.drawable.bg_error);
        t.setTextColor(ContextCompat.getColor(this, R.color.danger));
        int p = Ui.dp(this, 12);
        t.setPadding(p, p, p, p);
        t.setText(message);
        addRow(t);
    }

    private void addRow(View v) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Ui.dp(this, 10);
        messages.addView(v, lp);
        scrollToEnd();
    }

    private void scrollToEnd() {
        scroll.post(() -> scroll.fullScroll(View.FOCUS_DOWN));
    }
}
