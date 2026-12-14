package app.dockclock;

import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/**
 * Lets the app read the tablet's notifications once the user allows
 * "Notification access" in Android settings. MainActivity reads them
 * through {@link #active()} and hands them to the web page.
 */
public class NotifService extends NotificationListenerService {

    static volatile NotifService instance;

    @Override
    public void onListenerConnected() {
        instance = this;
    }

    @Override
    public void onListenerDisconnected() {
        instance = null;
    }

    static StatusBarNotification[] active() {
        NotifService s = instance;
        if (s == null) return new StatusBarNotification[0];
        try {
            StatusBarNotification[] list = s.getActiveNotifications();
            return list == null ? new StatusBarNotification[0] : list;
        } catch (Exception e) {
            return new StatusBarNotification[0];
        }
    }
}
