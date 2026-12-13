package com.example.hospital.data;

import android.os.Handler;
import android.os.Looper;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Exécute un appel réseau en arrière-plan et rend le résultat sur le thread UI. */
public final class Async {
    private Async() {}

    private static final ExecutorService POOL = Executors.newCachedThreadPool();
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    public interface Task<T> { T run() throws Exception; }
    public interface Success<T> { void on(T value); }
    public interface Failure { void on(Exception error); }

    public static <T> void run(Task<T> task, Success<T> ok, Failure ko) {
        POOL.execute(() -> {
            try {
                T value = task.run();
                MAIN.post(() -> ok.on(value));
            } catch (Exception e) {
                MAIN.post(() -> ko.on(e));
            }
        });
    }
}
