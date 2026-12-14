package app.dockclock;

import android.app.Notification;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import android.webkit.WebResourceResponse;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;

/** Small helpers shared by the app screen and the screen saver. */
final class DockUtil {
    static final String HOST = "appassets.androidplatform.net";

    private DockUtil() {
    }

    static String mime(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        return "application/octet-stream";
    }

    /** Serves the bundled web app at https://HOST/... */
    static WebResourceResponse asset(Context c, Uri u) {
        if (!HOST.equals(u.getHost())) return null;
        String path = u.getPath();
        if (path == null || path.equals("/")) path = "/index.html";
        try {
            InputStream in = c.getAssets().open(path.substring(1));
            return new WebResourceResponse(mime(path), "utf-8", in);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not found",
                    null, new java.io.ByteArrayInputStream(new byte[0]));
        }
    }

    static boolean hasNotificationAccess(Context c) {
        String flat = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        return flat != null && flat.contains(c.getPackageName());
    }

    static String notificationsJson(Context c) {
        JSONArray out = new JSONArray();
        try {
            StatusBarNotification[] list = NotifService.active();
            java.util.Arrays.sort(list, (a, b) -> Long.compare(b.getPostTime(), a.getPostTime()));
            PackageManager pm = c.getPackageManager();
            for (StatusBarNotification sbn : list) {
                Notification n = sbn.getNotification();
                if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) continue;
                if (sbn.getPackageName().equals(c.getPackageName())) continue;
                CharSequence title = n.extras.getCharSequence(Notification.EXTRA_TITLE);
                CharSequence text = n.extras.getCharSequence(Notification.EXTRA_TEXT);
                if (title == null && text == null) continue;
                String app;
                try {
                    ApplicationInfo ai = pm.getApplicationInfo(sbn.getPackageName(), 0);
                    app = String.valueOf(pm.getApplicationLabel(ai));
                } catch (Exception e) {
                    app = sbn.getPackageName();
                }
                JSONObject o = new JSONObject();
                o.put("app", app);
                o.put("title", title == null ? app : title.toString());
                o.put("text", text == null ? "" : text.toString());
                o.put("time", sbn.getPostTime());
                out.put(o);
            }
        } catch (Exception ignored) {
        }
        return out.toString();
    }

    static String battery(Context c) {
        Intent i = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (i == null) return "0,0";
        int level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        int status = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        boolean charging = status == BatteryManager.BATTERY_STATUS_CHARGING
                || status == BatteryManager.BATTERY_STATUS_FULL;
        return Math.round(level * 100f / scale) + "," + (charging ? 1 : 0);
    }

    static String deviceName() {
        String m = Build.MODEL == null ? "Tablet" : Build.MODEL;
        String b = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
        return m.toLowerCase().startsWith(b.toLowerCase()) ? m : (b + " " + m).trim();
    }
}
