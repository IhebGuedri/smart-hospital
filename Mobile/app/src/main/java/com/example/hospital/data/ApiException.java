package com.example.hospital.data;

/** Erreur renvoyée par Spring ou le service IA (status 0 = serveur injoignable). */
public class ApiException extends Exception {
    public final int status;

    public ApiException(int status, String message) {
        super(message);
        this.status = status;
    }
}
