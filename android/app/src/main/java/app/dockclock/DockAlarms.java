package app.dockclock;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Alarms, timers and focus sessions set on the Timers page.
 * The page sends the list of times; Android rings them even when Dock is closed,
 * the tablet is locked or it restarted. When Dock is open on screen, the page rings by itself.
 */
final class DockAlarms {
    static final int NOTIF = 7301;
    private static final String CH_ALARM = "dock_ring";
    private static final String CH_CHIME = "dock_chime";
    private static final int MAX = 40;

    private DockAlarms() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("dock_alarms", Context.MODE_PRIVATE);
    }

    /** Save the page's list and set every time in it. */
    static void schedule(Context c, String json) {
        prefs(c).edit().putString("list", json == null ? "[]" : json).apply();
        apply(c);
    }

    /** Set the saved list again (after a restart or an app update). */
    static void apply(Context c) {
        SharedPreferences p = prefs(c);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        int old = p.getInt("count", 0);
        for (int i = 0; i < old; i++) {
            PendingIntent was = PendingIntent.getBroadcast(c, 9000 + i, ringIntent(c, i),
                    PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
            if (was != null) { am.cancel(was); was.cancel(); }
        }
        int n = 0;
        try {
            JSONArray list = new JSONArray(p.getString("list", "[]"));
            long now = System.currentTimeMillis();
            for (int i = 0; i < list.length() && n < MAX; i++) {
                JSONObject o = list.getJSONObject(i);
                long at = o.optLong("at", 0);
                if (at <= now) continue;
                Intent it = ringIntent(c, n);
                it.putExtra("label", o.optString("label", "Dock"));
                it.putExtra("kind", o.optString("kind", "alarm"));
                PendingIntent op = PendingIntent.getBroadcast(c, 9000 + n, it,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                setOne(c, am, at, op);
                n++;
            }
        } catch (Exception ignored) {
        }
        p.edit().putInt("count", n).apply();
    }

    private static Intent ringIntent(Context c, int i) {
        return new Intent(c, AlarmReceiver.class).setAction("app.dockclock.RING." + i);
    }

    private static void setOne(Context c, AlarmManager am, long at, PendingIntent op) {
        try {
            PendingIntent show = PendingIntent.getActivity(c, 8999, new Intent(c, MainActivity.class),
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), op);   // exact, even in deep sleep
            return;
        } catch (SecurityException ignored) {
        }
        try {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, op);
            return;
        } catch (SecurityException ignored) {
        }
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, op);             // may be a few minutes late
    }

    /** Ring with a full screen alert that opens Dock. */
    static void ring(Context c, String label, String kind) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        boolean chime = "focus".equals(kind);
        Uri sound = RingtoneManager.getDefaultUri(chime ? RingtoneManager.TYPE_NOTIFICATION : RingtoneManager.TYPE_ALARM);
        if (sound == null) sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        String ch = chime ? CH_CHIME : CH_ALARM;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(ch) == null) {
            NotificationChannel nc = new NotificationChannel(ch, chime ? "Focus timer" : "Alarms and timers",
                    NotificationManager.IMPORTANCE_HIGH);
            nc.setSound(sound, new AudioAttributes.Builder()
                    .setUsage(chime ? AudioAttributes.USAGE_NOTIFICATION : AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            nc.enableVibration(true);
            nc.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(nc);
        }
        Intent open = new Intent(c, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra("ring", true);
        PendingIntent pi = PendingIntent.getActivity(c, 8998, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, ch) : new Notification.Builder(c);
        b.setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle(label == null || label.isEmpty() ? "Dock" : label)
                .setContentText("Tap to open Dock")
                .setCategory(Notification.CATEGORY_ALARM)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(pi)
                .setAutoCancel(true);
        if (!chime) b.setFullScreenIntent(pi, true);
        if (Build.VERSION.SDK_INT < 26) {
            b.setPriority(Notification.PRIORITY_MAX).setDefaults(Notification.DEFAULT_VIBRATE)
                    .setSound(sound, AudioManager.STREAM_ALARM);
        }
        Notification n = b.build();
        if (!chime) n.flags |= Notification.FLAG_INSISTENT;   // keeps ringing until stopped
        try {
            nm.notify(NOTIF, n);
        } catch (SecurityException ignored) {                 // notifications not allowed
        }
    }

    static void stopRing(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(NOTIF);
    }
}
