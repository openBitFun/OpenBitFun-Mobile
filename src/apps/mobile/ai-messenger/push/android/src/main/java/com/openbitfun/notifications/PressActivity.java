package com.openbitfun.notifications;

import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;

public final class PressActivity extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String event = getIntent().getStringExtra("obfPush");
        if (event != null && event.matches("[0-9a-f]{32}"))
            PushApplication.write(this, "press", event);
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch != null) startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        finish();
    }
}
