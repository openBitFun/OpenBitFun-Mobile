package com.openbitfun.notifications;

import android.app.Application;
import android.content.Context;
import android.os.FileObserver;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;

public final class PushApplication extends Application {
    private FileObserver observer;
    private static File directory(Context app) {
        return new File(app.getFilesDir(), "nsh/" + app.getPackageName() + "/push");
    }
    static synchronized void write(Context app, String name, String value) {
        File dir = directory(app);
        if (name.equals("token") && !new File(dir, "enabled").exists()) return;
        try {
            Files.createDirectories(dir.toPath());
            File tmp = new File(dir, name + ".tmp");
            Files.write(tmp.toPath(), value.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            Files.move(tmp.toPath(), new File(dir, name).toPath(), StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException ignored) { /* Next registration retries. */ }
    }
    private void request() {
        if (!new File(directory(this), "enabled").exists() || FirebaseApp.getApps(this).isEmpty()) return;
        FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token -> write(this, "token", token));
    }
    @Override public void onCreate() {
        super.onCreate();
        File dir = directory(this);
        if (!dir.mkdirs() && !dir.isDirectory()) return;
        observer = new FileObserver(dir.getPath(), FileObserver.CLOSE_WRITE | FileObserver.MOVED_TO) {
            @Override public void onEvent(int event, String path) {
                if ("enabled".equals(path)) request();
            }
        };
        observer.startWatching();
        request();
    }
}
