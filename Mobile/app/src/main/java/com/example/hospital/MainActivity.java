package com.example.hospital;

import android.content.Intent;
import android.os.Bundle;

import androidx.appcompat.app.AppCompatActivity;

import com.example.hospital.data.SessionStore;

/** Point d'entrée : patient déjà connecté -> assistant, sinon -> scan de la CIN. */
public class MainActivity extends AppCompatActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        boolean connected = new SessionStore(this).getToken() != null;
        startActivity(new Intent(this, connected ? ChatActivity.class : ScanActivity.class));
        finish();
    }
}
