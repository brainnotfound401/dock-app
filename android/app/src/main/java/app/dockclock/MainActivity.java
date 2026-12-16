package app.dockclock;

import android.app.Activity;
import android.app.Notification;
import android.content.ComponentName;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.BatteryManager;
import android.os.Bundle;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.ValueCallback;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.content.ClipData;
import android.net.Uri;
import java.io.InputStream;
import java.util.ArrayList;
import android.content.Context;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends Activity {

    private WebView web;
    private ValueCallback<android.net.Uri[]> filePathCallback;
    private static final int PICK = 41;
    private static final int BT_PERM = 42;
    private static final String HOST = "appassets.androidplatform.net";
    private android.content.SharedPreferences prefs;
    private android.net.wifi.WifiManager.WifiLock wifiLock;
    private static final int NOTIF_PERM = 43;
    /** True while Dock is on screen. Then the page rings alarms itself. */
    static volatile boolean sResumed;

    /** Always on: keep the screen awake, and show the dock over the lock screen. */
    private void applyAlwaysOn() {
        boolean keepOn = prefs.getBoolean("keepOn", true);
        boolean overLock = prefs.getBoolean("overLock", true);
        if (keepOn) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(overLock);
            setTurnScreenOn(overLock);
        } else {
            int f = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON;
            if (overLock) getWindow().addFlags(f);
            else getWindow().clearFlags(f);
        }
    }

    private static String mime(String path) {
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
    private BtLink bt;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("dock", MODE_PRIVATE);
        applyAlwaysOn();

        web = new WebView(this);
        web.setBackgroundColor(0xFF000000);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // lets the page reach the laptop at ws://127.0.0.1 or a Wi-Fi address
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        // Serve the app from a real https address instead of file://, so saved photos
        // (IndexedDB), photo previews and settings work reliably in Android's WebView.
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                String path = u.getPath();
                if (path == null || path.equals("/")) path = "/index.html";
                try {
                    InputStream in = getAssets().open(path.substring(1));
                    return new WebResourceResponse(mime(path), "utf-8", in);
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not found",
                            null, new java.io.ByteArrayInputStream(new byte[0]));
                }
            }
        });

        bt = new BtLink(new BtLink.Listener() {
            @Override
            public void onState(String state) {
                callJs("onBtState", state);
            }

            @Override
            public void onLine(String line) {
                callJs("onBtLine", line);
            }
        });

        web.addJavascriptInterface(new Bridge(), "DockNative");
        web.setWebChromeClient(new WebChromeClient() {
            // lets the <input type="file"> photo pickers in the page open Android's picker
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<android.net.Uri[]> cb, FileChooserParams p) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = cb;
                try {
                    Intent pick = p.createIntent();
                    if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)
                        pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(pick, PICK);
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });

        web.loadUrl("https://" + HOST + "/index.html");
        wakeForRing(getIntent());
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        wakeForRing(i);
    }

    /** Opened by a ringing alarm: show over the lock screen and turn the screen on. */
    private void wakeForRing(Intent i) {
        if (i == null || !i.getBooleanExtra("ring", false)) return;
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        sResumed = true;
        if (web != null) callJs("onDockResume", "");
    }

    @Override
    protected void onPause() {
        sResumed = false;
        super.onPause();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == PICK && filePathCallback != null) {
            Uri[] picked = null;
            if (res == RESULT_OK && data != null) {
                ArrayList<Uri> list = new ArrayList<>();
                ClipData clip = data.getClipData();       // several photos picked at once
                if (clip != null) {
                    for (int i = 0; i < clip.getItemCount(); i++) list.add(clip.getItemAt(i).getUri());
                } else if (data.getData() != null) {      // one photo
                    list.add(data.getData());
                }
                if (!list.isEmpty()) picked = list.toArray(new Uri[0]);
            }
            filePathCallback.onReceiveValue(picked);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    private void callJs(String fn, String arg) {
        final String js = "window." + fn + " && window." + fn + "(" + JSONObject.quote(arg) + ")";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    private boolean btAllowed() {
        return Build.VERSION.SDK_INT < 31
                || checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    protected void onDestroy() {
        if (bt != null) bt.close();
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        // a dock app should not close by accident: ignore the back button
    }

    /** Functions the web page can call as window.DockNative.* */
    private class Bridge {

        // ---- Timers page: alarms, timers and focus ----
        @JavascriptInterface
        public void setAlarms(String json) {
            DockAlarms.schedule(MainActivity.this, json);
        }

        @JavascriptInterface
        public void stopNativeRing() {
            DockAlarms.stopRing(MainActivity.this);
            runOnUiThread(() -> applyAlwaysOn());
        }

        @JavascriptInterface
        public boolean isForeground() {
            return sResumed;
        }

        /** "ok", or "ask" when Android needs permission to show the alarm screen. */
        @JavascriptInterface
        public String alarmPermission() {
            if (Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                return "ask";
            return "ok";
        }

        @JavascriptInterface
        public void requestAlarmPermission() {
            if (Build.VERSION.SDK_INT >= 33)
                runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIF_PERM));
        }

        @JavascriptInterface
        public boolean hasNotificationAccess() {
            String flat = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
            return flat != null && flat.contains(getPackageName());
        }

        @JavascriptInterface
        public void openNotificationAccess() {
            Intent i = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        }

        /** Swiped away in Dock: clear it on the tablet too. */
        @JavascriptInterface
        public boolean dismissNotification(String key) {
            return NotifService.dismiss(key);
        }

        /** JSON list: [{app,title,text,time,key,clearable}] newest first */
        @JavascriptInterface
        public String getNotifications() {
            JSONArray out = new JSONArray();
            try {
                StatusBarNotification[] list = NotifService.active();
                java.util.Arrays.sort(list, (a, c) -> Long.compare(c.getPostTime(), a.getPostTime()));
                PackageManager pm = getPackageManager();
                for (StatusBarNotification sbn : list) {
                    Notification n = sbn.getNotification();
                    if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) continue;
                    if (sbn.getPackageName().equals(getPackageName())) continue;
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
                    o.put("key", sbn.getKey());              // to clear it with a swipe
                    o.put("clearable", sbn.isClearable());
                    out.put(o);
                }
            } catch (Exception ignored) {
            }
            return out.toString();
        }

        /** Paired Bluetooth devices: [{name,address}] or {error:"..."} */
        @SuppressLint("MissingPermission")
        @JavascriptInterface
        public String btDevices() {
            try {
                if (!btAllowed()) {
                    runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT}, BT_PERM));
                    return "{\"error\":\"Allow Bluetooth permission, then open the menu again\"}";
                }
                BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
                if (a == null) return "{\"error\":\"This tablet has no Bluetooth\"}";
                if (!a.isEnabled()) return "{\"error\":\"Turn on Bluetooth first\"}";
                JSONArray out = new JSONArray();
                for (BluetoothDevice d : a.getBondedDevices()) {
                    JSONObject o = new JSONObject();
                    o.put("name", d.getName() == null ? d.getAddress() : d.getName());
                    o.put("address", d.getAddress());
                    out.put(o);
                }
                return out.toString();
            } catch (Exception e) {
                return "{\"error\":\"Bluetooth error\"}";
            }
        }

        @JavascriptInterface
        public void btConnect(String address) {
            if (!btAllowed()) {
                runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT}, BT_PERM));
                callJs("onBtState", "error:permission");
                return;
            }
            bt.connect(address);
        }

        @JavascriptInterface
        public boolean isDream() {
            return false;
        }

        /** Stops Android's Wi-Fi power saving (which delivers data in bursts) while sound or the screen streams. */
        @JavascriptInterface
        public void setLowLatency(boolean on) {
            runOnUiThread(() -> {
                try {
                    if (wifiLock == null) {
                        android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager)
                                getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                        int mode = Build.VERSION.SDK_INT >= 29
                                ? android.net.wifi.WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                                : android.net.wifi.WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                        wifiLock = wm.createWifiLock(mode, "dock:stream");
                        wifiLock.setReferenceCounted(false);
                    }
                    if (on) wifiLock.acquire();
                    else if (wifiLock.isHeld()) wifiLock.release();
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public boolean getKeepOn() {
            return prefs.getBoolean("keepOn", true);
        }

        @JavascriptInterface
        public void setKeepOn(boolean on) {
            prefs.edit().putBoolean("keepOn", on).apply();
            runOnUiThread(MainActivity.this::applyAlwaysOn);
        }

        @JavascriptInterface
        public boolean getOverLock() {
            return prefs.getBoolean("overLock", true);
        }

        @JavascriptInterface
        public void setOverLock(boolean on) {
            prefs.edit().putBoolean("overLock", on).apply();
            runOnUiThread(MainActivity.this::applyAlwaysOn);
        }

        /** Opens Android's screen saver settings so Dock can start by itself while charging */
        @JavascriptInterface
        public void openScreenSaverSettings() {
            Intent i = new Intent(Settings.ACTION_DREAM_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                startActivity(i);
            } catch (Exception e) {
                Intent d = new Intent(Settings.ACTION_DISPLAY_SETTINGS);
                d.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(d);
            }
        }

        /**
         * Asks the Wi-Fi "any Dock Companion here?" and reports the laptops that answer, as
         * window.onLaptops([{name, ip, port, id}]) about 2.5 seconds later.
         */
        @JavascriptInterface
        public void scanLaptops() {
            new Thread(() -> {
                JSONArray found = new JSONArray();
                java.util.Set<String> seen = new java.util.HashSet<>();
                java.net.DatagramSocket sock = null;
                try {
                    sock = new java.net.DatagramSocket();
                    sock.setBroadcast(true);
                    sock.setSoTimeout(250);
                    byte[] ask = "DOCK?".getBytes("UTF-8");
                    java.util.List<java.net.InetAddress> targets = new java.util.ArrayList<>();
                    targets.add(java.net.InetAddress.getByName("255.255.255.255"));
                    for (java.net.NetworkInterface ni : java.util.Collections.list(java.net.NetworkInterface.getNetworkInterfaces())) {
                        if (!ni.isUp() || ni.isLoopback()) continue;
                        for (java.net.InterfaceAddress ia : ni.getInterfaceAddresses()) {
                            if (ia.getBroadcast() != null) targets.add(ia.getBroadcast());
                        }
                    }
                    long end = System.currentTimeMillis() + 2500;
                    long nextSend = 0;
                    byte[] buf = new byte[1024];
                    while (System.currentTimeMillis() < end) {
                        if (System.currentTimeMillis() >= nextSend) {       // ask three times, in case one is lost
                            for (java.net.InetAddress t : targets) {
                                try {
                                    sock.send(new java.net.DatagramPacket(ask, ask.length, t, 8766));
                                } catch (Exception ignored) {
                                }
                            }
                            nextSend = System.currentTimeMillis() + 800;
                        }
                        try {
                            java.net.DatagramPacket p = new java.net.DatagramPacket(buf, buf.length);
                            sock.receive(p);
                            JSONObject o = new JSONObject(new String(p.getData(), 0, p.getLength(), "UTF-8"));
                            if (o.optInt("dock") != 1) continue;
                            String ip = p.getAddress().getHostAddress();
                            String key = o.optString("id", ip);
                            if (!seen.add(key)) continue;
                            JSONObject r = new JSONObject();
                            r.put("name", o.optString("name", ip));
                            r.put("ip", ip);
                            r.put("port", o.optInt("port", 8765));
                            r.put("id", o.optString("id", ""));
                            found.put(r);
                        } catch (java.net.SocketTimeoutException ignored) {
                        }
                    }
                } catch (Exception e) {
                    // no Wi-Fi or blocked: report what we have (maybe nothing)
                } finally {
                    if (sock != null) sock.close();
                }
                callJs("onLaptops", found.toString());
            }, "dock-scan").start();
        }

        /** Shown on the laptop's list of paired tablets */
        @JavascriptInterface
        public String deviceName() {
            String m = Build.MODEL == null ? "Tablet" : Build.MODEL;
            String b = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
            return m.toLowerCase().startsWith(b.toLowerCase()) ? m : (b + " " + m).trim();
        }

        @JavascriptInterface
        public boolean btPermission() {
            return btAllowed();
        }

        @JavascriptInterface
        public void requestBt() {
            if (!btAllowed()) {
                runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT}, BT_PERM));
            }
        }

        @JavascriptInterface
        public void btSend(String line) {
            bt.send(line);
        }

        @JavascriptInterface
        public void btDisconnect() {
            bt.close();
        }

        /** "82,1" = 82 percent, charging */
        @JavascriptInterface
        public String getBattery() {
            Intent i = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (i == null) return "0,0";
            int level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
            int scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
            int status = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
            boolean charging = status == BatteryManager.BATTERY_STATUS_CHARGING
                    || status == BatteryManager.BATTERY_STATUS_FULL;
            return Math.round(level * 100f / scale) + "," + (charging ? 1 : 0);
        }
    }
}
