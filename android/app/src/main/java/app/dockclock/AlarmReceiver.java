package app.dockclock;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Called by Android when an alarm or timer is due, and after the tablet restarts. */
public class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String a = i.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) {
            DockAlarms.apply(c);
            return;
        }
        // Dock is on screen: the page rings by itself with its own sound
        if (MainActivity.sResumed || DockDream.sRunning) return;
        DockAlarms.ring(c, i.getStringExtra("label"), i.getStringExtra("kind"));
    }
}
