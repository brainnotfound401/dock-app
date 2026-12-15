package app.dockclock;

import android.content.Intent;
import android.service.dreams.DreamService;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Dock as the tablet's screen saver. In Android settings choose Screen saver > Dock and
 * "When to start: while charging", and the full dock appears whenever the tablet is plugged in,
 * even when it is locked or has just restarted.
 */
public class DockDream extends DreamService {

    private WebView web;
    /** True while the screen saver shows Dock. Then the page rings alarms itself. */
    static volatile boolean sRunning;

    @Override
    public void onAttachedToWindow() {
        super.onAttachedToWindow();
        setInteractive(true);      // taps work: music buttons, slideshow, extend screen
        setFullscreen(true);
        setScreenBright(true);     // normal brightness, not dimmed

        web = new WebView(this);
        web.setBackgroundColor(0xFF000000);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                return DockUtil.asset(DockDream.this, req.getUrl());
            }
        });
        web.addJavascriptInterface(new DreamBridge(), "DockNative");
        web.loadUrl("https://" + DockUtil.HOST + "/index.html");
        setContentView(web);
        sRunning = true;
    }

    @Override
    public void onDetachedFromWindow() {
        sRunning = false;
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDetachedFromWindow();
    }

    /** The parts of DockNative that work inside a screen saver (no Bluetooth or photo picker here). */
    private class DreamBridge {
        @JavascriptInterface
        public boolean isDream() {
            return true;
        }

        @JavascriptInterface
        public void setAlarms(String json) {
            DockAlarms.schedule(DockDream.this, json);
        }

        @JavascriptInterface
        public void stopNativeRing() {
            DockAlarms.stopRing(DockDream.this);
        }

        @JavascriptInterface
        public boolean isForeground() {
            return true;
        }

        @JavascriptInterface
        public boolean hasNotificationAccess() {
            return DockUtil.hasNotificationAccess(DockDream.this);
        }

        @JavascriptInterface
        public String getNotifications() {
            return DockUtil.notificationsJson(DockDream.this);
        }

        @JavascriptInterface
        public void openNotificationAccess() {
            Intent i = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        }

        @JavascriptInterface
        public String getBattery() {
            return DockUtil.battery(DockDream.this);
        }

        @JavascriptInterface
        public String deviceName() {
            return DockUtil.deviceName();
        }
    }
}
