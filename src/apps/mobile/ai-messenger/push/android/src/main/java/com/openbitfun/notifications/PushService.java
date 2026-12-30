package com.openbitfun.notifications;

import com.google.firebase.messaging.FirebaseMessagingService;

public final class PushService extends FirebaseMessagingService {
    @Override public void onNewToken(String token) {
        PushApplication.write(this, "token", token);
    }
    // FCM displays background notifications. The foreground IM stream owns banners.
}
