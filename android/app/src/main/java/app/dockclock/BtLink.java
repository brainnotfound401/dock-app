package app.dockclock;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/**
 * Classic Bluetooth (RFCOMM) link to companion.py on the laptop.
 * Messages are one JSON object per line, the same ones used over USB.
 */
public class BtLink {

    /** Must match SERVICE_UUID in companion.py */
    static final UUID SERVICE = UUID.fromString("7a1d0c4e-2b1f-4c6a-9d5e-d0c0c1ac0001");

    public interface Listener {
        void onState(String state);   // connecting, connected, closed, error:...

        void onLine(String line);
    }

    private final Listener listener;
    private volatile BluetoothSocket socket;
    private volatile OutputStream out;
    private volatile Thread thread;

    BtLink(Listener l) {
        listener = l;
    }

    @SuppressLint("MissingPermission")
    synchronized void connect(String address) {
        close();
        final BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        if (adapter == null) {
            listener.onState("error:no bluetooth");
            return;
        }
        if (!adapter.isEnabled()) {
            listener.onState("error:bluetooth is off");
            return;
        }
        final BluetoothDevice device;
        try {
            device = adapter.getRemoteDevice(address);
        } catch (Exception e) {
            listener.onState("error:bad address");
            return;
        }
        listener.onState("connecting");
        Thread t = new Thread(() -> {
            BluetoothSocket s = null;
            try {
                adapter.cancelDiscovery();
                s = device.createRfcommSocketToServiceRecord(SERVICE);
                s.connect();
                socket = s;
                out = s.getOutputStream();
                listener.onState("connected");
                BufferedReader in = new BufferedReader(
                        new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
                String line;
                while ((line = in.readLine()) != null) {
                    if (!line.isEmpty()) listener.onLine(line);
                }
                listener.onState("closed");
            } catch (Exception e) {
                if (thread == Thread.currentThread()) listener.onState("error:" + e.getMessage());
            } finally {
                try {
                    if (s != null) s.close();
                } catch (Exception ignored) {
                }
            }
        }, "dock-bt");
        thread = t;
        t.start();
    }

    void send(String line) {
        OutputStream o = out;
        if (o == null) return;
        new Thread(() -> {
            try {
                synchronized (BtLink.this) {
                    o.write((line + "\n").getBytes(StandardCharsets.UTF_8));
                    o.flush();
                }
            } catch (Exception ignored) {
            }
        }).start();
    }

    synchronized void close() {
        thread = null;
        out = null;
        BluetoothSocket s = socket;
        socket = null;
        if (s != null) {
            try {
                s.close();
            } catch (Exception ignored) {
            }
        }
    }
}
