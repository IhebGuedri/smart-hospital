package com.example.hospital;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.TextView;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.FileProvider;

import com.example.hospital.data.Async;
import com.example.hospital.data.Models.ScanResult;
import com.example.hospital.data.SessionStore;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;

/** Étape 1 : photo du recto de la CIN -> OCR (YOLO + PaddleOCR) sur le service IA. */
public class ScanActivity extends AppCompatActivity {

    private SessionStore store;
    private Uri photoUri;
    private ImageView preview;
    private View overlay, hint, btnCamera, btnGallery;
    private TextView error, server;

    // L'appareil photo écrit dans photoUri (FileProvider déclaré dans le manifeste)
    private final ActivityResultLauncher<Uri> takePicture =
            registerForActivityResult(new ActivityResultContracts.TakePicture(), ok -> {
                if (ok) analyse(photoUri);
            });
    private final ActivityResultLauncher<String> pickImage =
            registerForActivityResult(new ActivityResultContracts.GetContent(), uri -> {
                if (uri != null) analyse(uri);
            });

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_scan);
        store = new SessionStore(this);

        preview = findViewById(R.id.preview);
        overlay = findViewById(R.id.overlay);
        hint = findViewById(R.id.hint);
        error = findViewById(R.id.error);
        server = findViewById(R.id.server);
        btnCamera = findViewById(R.id.btnCamera);
        btnGallery = findViewById(R.id.btnGallery);

        File dir = new File(getCacheDir(), "cin");
        dir.mkdirs();
        photoUri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", new File(dir, "cin.jpg"));

        btnCamera.setOnClickListener(v -> takePicture.launch(photoUri));
        btnGallery.setOnClickListener(v -> pickImage.launch("image/*"));
        server.setOnClickListener(v -> editServer());
        refreshServerLabel();
    }

    private void refreshServerLabel() {
        server.setText("Serveur : " + store.getHost() + "  (modifier)");
    }

    /** Adresse du PC qui fait tourner Spring (8080) et le service IA (8000). */
    private void editServer() {
        EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(store.getHost());
        int pad = Ui.dp(this, 20);
        input.setPadding(pad, pad, pad, pad);
        new AlertDialog.Builder(this)
                .setTitle("Adresse IP du PC")
                .setMessage("Émulateur : 10.0.2.2\nTéléphone : IP Wi-Fi du PC (commande ipconfig)")
                .setView(input)
                .setPositiveButton("Enregistrer", (d, w) -> {
                    store.setHost(input.getText().toString());
                    refreshServerLabel();
                })
                .setNegativeButton("Annuler", null)
                .show();
    }

    private void setBusy(boolean busy) {
        overlay.setVisibility(busy ? View.VISIBLE : View.GONE);
        btnCamera.setEnabled(!busy);
        btnGallery.setEnabled(!busy);
    }

    private void analyse(Uri uri) {
        Ui.showError(error, "");
        setBusy(true);
        Async.run(() -> {
            byte[] bytes = readAll(uri);
            Bitmap thumb = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, sample(4));
            runOnUiThread(() -> {
                preview.setImageBitmap(thumb);
                preview.setVisibility(View.VISIBLE);
                hint.setVisibility(View.GONE);
            });
            return store.api().scanCin(bytes);   // l'orientation EXIF est corrigée côté serveur
        }, (ScanResult result) -> {
            setBusy(false);
            startActivity(new Intent(this, VerifyActivity.class).putExtra(VerifyActivity.EXTRA_SCAN, result));
        }, e -> {
            setBusy(false);
            Ui.showError(error, e.getMessage() != null ? e.getMessage() : "Lecture impossible.");
        });
    }

    private byte[] readAll(Uri uri) throws Exception {
        try (InputStream in = getContentResolver().openInputStream(uri);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }

    private static BitmapFactory.Options sample(int size) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inSampleSize = size;
        return o;
    }
}
