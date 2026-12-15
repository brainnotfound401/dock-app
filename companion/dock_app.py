"""
Dock Companion: the laptop app for Dock. Double-click to run; no terminal needed.

It shows a pairing code for the tablet, sets up the USB cable link by itself, and sends
the playing song, laptop notifications, PC stats, weather, the screen and the laptop's
sound to the tablet. Each feature can be switched off.
"""
import asyncio
import os
import queue
import sys
import threading
import time
import tkinter as tk
import webbrowser
from tkinter import ttk

import companion as core

BG, CARD, LINE, FG, MUTED, ACCENT, GOOD, WARN = "#0b0b0c", "#151517", "#26262a", "#f3f3f0", "#9a9aa2", "#5de1ff", "#3ddc84", "#ffb86b"
FEATURE_TEXT = {
    "music": ("Song and music controls", "Shows what's playing and lets the tablet play, pause and skip"),
    "audio": ("Play sound on the tablet too", "Sends laptop sound to the tablet speakers (USB or Wi-Fi)"),
    "notifications": ("Laptop notifications", "Shows Windows notifications on the tablet"),
    "stats": ("CPU, RAM and battery", "Shows laptop stats under the clock"),
    "weather": ("Weather", "Sends the weather to the tablet"),
    "screen": ("Extend screen and touch", "Lets the tablet show a laptop screen and control the mouse"),
    "bluetooth": ("Bluetooth link", "Lets the tablet connect without a cable (applies after restart)"),
}
VDD_URL = "https://github.com/VirtualDrivers/Virtual-Display-Driver/releases"
VBCABLE_URL = "https://vb-audio.com/Cable/"


def resource(name):
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, name)


# ---------------------------------------------------------------- start with Windows
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"


def launch_command():
    if getattr(sys, "frozen", False):
        return f'"{sys.executable}" --minimized'
    pyw = sys.executable.replace("python.exe", "pythonw.exe")
    return f'"{pyw}" "{os.path.abspath(__file__)}" --minimized'


def autostart_get():
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            winreg.QueryValueEx(k, "DockCompanion")
            return True
    except Exception:
        return False


def autostart_set(on):
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as k:
            if on:
                winreg.SetValueEx(k, "DockCompanion", 0, winreg.REG_SZ, launch_command())
            else:
                try:
                    winreg.DeleteValue(k, "DockCompanion")
                except FileNotFoundError:
                    pass
        return True
    except Exception:
        return False


# ---------------------------------------------------------------- window
AUDIO_STATUS_DEFAULT = "Checking sound setup..."


class App:
    def __init__(self, start_hidden=False):
        self.events = queue.Queue()
        core.ON_EVENT = lambda kind, data: self.events.put((kind, data))
        core.APPROVALS["enabled"] = True        # tablets can ask to connect; we show an Allow popup
        self.asks = {}
        core.load_state()

        self.root = root = tk.Tk()
        root.title("Dock Companion")
        root.configure(bg=BG)
        root.geometry("480x760")
        root.minsize(440, 600)
        try:
            root.iconbitmap(resource("icon.ico"))
        except Exception:
            pass
        root.protocol("WM_DELETE_WINDOW", self.hide)

        style = ttk.Style()
        try:
            style.theme_use("clam")
        except Exception:
            pass
        style.configure("Dock.TCheckbutton", background=CARD, foreground=FG, font=("Segoe UI", 10, "bold"))
        style.map("Dock.TCheckbutton", background=[("active", CARD)])
        style.configure("Vertical.TScrollbar", background=CARD, troughcolor=BG, bordercolor=BG, arrowcolor=MUTED)

        # scrollable page
        outer = tk.Frame(root, bg=BG)
        outer.pack(fill="both", expand=True)
        canvas = tk.Canvas(outer, bg=BG, highlightthickness=0)
        bar = ttk.Scrollbar(outer, orient="vertical", command=canvas.yview)
        self.page = tk.Frame(canvas, bg=BG)
        self.page.bind("<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))
        win = canvas.create_window((0, 0), window=self.page, anchor="nw")
        canvas.bind("<Configure>", lambda e: canvas.itemconfigure(win, width=e.width))
        canvas.configure(yscrollcommand=bar.set)
        canvas.pack(side="left", fill="both", expand=True)
        bar.pack(side="right", fill="y")
        root.bind_all("<MouseWheel>", lambda e: canvas.yview_scroll(int(-e.delta / 120), "units"))

        p = self.page
        head = tk.Frame(p, bg=BG)
        head.pack(fill="x", padx=20, pady=(18, 6))
        tk.Label(head, text="Dock Companion", bg=BG, fg=FG, font=("Segoe UI", 18, "bold")).pack(anchor="w")
        self.status = tk.Label(head, text="Starting...", bg=BG, fg=MUTED, font=("Segoe UI", 10))
        self.status.pack(anchor="w")

        # pairing
        c = self.card("Pair your tablet")
        tk.Label(c, text="In Dock on the tablet, type this code:", bg=CARD, fg=MUTED, font=("Segoe UI", 10)).pack(anchor="w")
        self.code = tk.Label(c, text=core.STATE["code"], bg=CARD, fg=ACCENT, font=("Consolas", 24, "bold"))
        self.code.pack(anchor="w", pady=(4, 6))
        row = tk.Frame(c, bg=CARD)
        row.pack(fill="x")
        self.button(row, "New code", self.new_code).pack(side="left")
        tk.Label(c, text="A new code stops the old one working. Tablets already paired stay paired.", bg=CARD, fg=MUTED,
                 font=("Segoe UI", 9), wraplength=400, justify="left").pack(anchor="w", pady=(6, 0))

        # connection
        c = self.card("Connection")
        self.usb = self.line(c, "USB: checking...")
        self.wifi = self.line(c, "Wi-Fi address: ...")
        self.bt = self.line(c, "Bluetooth: starting...")
        self.now = self.line(c, "Tablets connected now: none", fg=FG)

        # paired tablets
        self.paired_card = self.card("Paired tablets")
        self.paired_box = tk.Frame(self.paired_card, bg=CARD)
        self.paired_box.pack(fill="x")
        self.draw_paired()

        # features
        c = self.card("What to send to the tablet")
        self.vars = {}
        for key in FEATURE_TEXT:
            title, sub = FEATURE_TEXT[key]
            v = tk.BooleanVar(value=bool(core.CONFIG.get(key, True)))
            self.vars[key] = v
            ttk.Checkbutton(c, text=title, variable=v, style="Dock.TCheckbutton",
                            command=lambda k=key: core.set_feature(k, self.vars[k].get())).pack(anchor="w", pady=(6, 0))
            tk.Label(c, text=sub, bg=CARD, fg=MUTED, font=("Segoe UI", 9)).pack(anchor="w", padx=(22, 0))
            if key == "audio":
                self.build_sync(c)
            if key == "weather":
                r = tk.Frame(c, bg=CARD)
                r.pack(anchor="w", padx=(22, 0), pady=(4, 0))
                tk.Label(r, text="City:", bg=CARD, fg=MUTED, font=("Segoe UI", 9)).pack(side="left")
                self.city = tk.Entry(r, width=18, bg="#0f0f11", fg=FG, insertbackground=FG, relief="flat",
                                     highlightthickness=1, highlightbackground=LINE, highlightcolor=ACCENT)
                self.city.insert(0, core.CONFIG.get("city", ""))
                self.city.pack(side="left", padx=6, ipady=3)
                self.city.bind("<Return>", self.save_city)
                self.city.bind("<FocusOut>", self.save_city)
                tk.Label(r, text="(empty = automatic)", bg=CARD, fg=MUTED, font=("Segoe UI", 9)).pack(side="left")
            if key == "notifications":
                self.notif = tk.Label(c, text="", bg=CARD, fg=MUTED, font=("Segoe UI", 9))
                self.notif.pack(anchor="w", padx=(22, 0))
                self.notif_btn = self.button(c, "Open Windows notification settings",
                                             lambda: os.startfile("ms-settings:privacy-notifications") if hasattr(os, "startfile") else None)
            if key == "screen":
                self.build_extend(c)

        # app
        c = self.card("App")
        self.auto = tk.BooleanVar(value=autostart_get())
        ttk.Checkbutton(c, text="Start with Windows", variable=self.auto, style="Dock.TCheckbutton",
                        command=lambda: autostart_set(self.auto.get())).pack(anchor="w")
        tk.Label(c, text="Closing this window keeps Dock Companion running in the tray (near the clock).",
                 bg=CARD, fg=MUTED, font=("Segoe UI", 9), wraplength=400, justify="left").pack(anchor="w", pady=(6, 0))
        self.button(c, "Quit Dock Companion", self.quit).pack(anchor="w", pady=(8, 0))
        self.log = tk.Label(p, text="", bg=BG, fg="#5b5b63", font=("Segoe UI", 8), wraplength=430, justify="left")
        self.log.pack(anchor="w", padx=20, pady=(0, 16))

        self.tray = None
        self.start_tray()
        threading.Thread(target=self.run_core, daemon=True).start()
        root.after(200, self.poll)
        if start_hidden and self.tray:
            root.withdraw()

    def build_sync(self, c):
        box = tk.Frame(c, bg="#111113", highlightthickness=1, highlightbackground=LINE)
        box.pack(fill="x", padx=(22, 0), pady=(8, 2))
        inner = tk.Frame(box, bg="#111113")
        inner.pack(fill="x", padx=12, pady=10)
        self.sync_var = tk.BooleanVar(value=bool(core.CONFIG.get("sync")))
        style = ttk.Style()
        style.configure("Sync.TCheckbutton", background="#111113", foreground=FG, font=("Segoe UI", 10, "bold"))
        style.map("Sync.TCheckbutton", background=[("active", "#111113")])
        ttk.Checkbutton(inner, text="Sync laptop and tablet sound", variable=self.sync_var, style="Sync.TCheckbutton",
                        command=lambda: core.set_feature("sync", self.sync_var.get())).pack(anchor="w")
        tk.Label(inner, text="The laptop speakers wait for the tablet so both play at the same moment. "
                             "Needs the free VB-Cable. The app switches Windows sound to it, and back to your speakers if sync stops.",
                 bg="#111113", fg=MUTED, font=("Segoe UI", 9), wraplength=360, justify="left").pack(anchor="w", pady=(2, 6))
        self.sync_status = tk.Label(inner, text=AUDIO_STATUS_DEFAULT, bg="#111113", fg=WARN, font=("Segoe UI", 9, "bold"),
                                    wraplength=360, justify="left")
        self.sync_status.pack(anchor="w")
        row = tk.Frame(inner, bg="#111113")
        row.pack(anchor="w", pady=(8, 0))
        self.button(row, "Get VB-Cable", lambda: webbrowser.open(VBCABLE_URL)).pack(side="left")
        self.button(row, "Open sound settings",
                    lambda: os.startfile("ms-settings:sound") if hasattr(os, "startfile") else None).pack(side="left", padx=6)
        r = tk.Frame(inner, bg="#111113")
        r.pack(anchor="w", fill="x", pady=(10, 0))
        tk.Label(r, text="Laptop speakers:", bg="#111113", fg=MUTED, font=("Segoe UI", 9)).pack(side="left")
        self.spk_var = tk.StringVar(value=core.CONFIG.get("sync_speaker", ""))
        self.spk_combo = ttk.Combobox(r, textvariable=self.spk_var, state="readonly", width=30, values=[])
        self.spk_combo.pack(side="left", padx=6)
        self.spk_combo.bind("<<ComboboxSelected>>", lambda e: core.set_feature("sync_speaker", self.spk_var.get()))
        tk.Label(inner, text="Fine-tune (if the tablet still sounds early or late):", bg="#111113", fg=MUTED,
                 font=("Segoe UI", 9)).pack(anchor="w", pady=(10, 0))
        r2 = tk.Frame(inner, bg="#111113")
        r2.pack(anchor="w", fill="x")
        tk.Label(r2, text="tablet early", bg="#111113", fg=MUTED, font=("Segoe UI", 8)).pack(side="left")
        self.adj = tk.Scale(r2, from_=-400, to=400, resolution=10, orient="horizontal", length=200, showvalue=True,
                            bg="#111113", fg=FG, troughcolor="#26262a", highlightthickness=0, bd=0,
                            command=lambda v: core.set_feature("sync_adjust", int(float(v))))
        self.adj.set(int(core.CONFIG.get("sync_adjust", 0)))
        self.adj.pack(side="left", padx=6)
        tk.Label(r2, text="tablet late", bg="#111113", fg=MUTED, font=("Segoe UI", 8)).pack(side="left")

    def build_extend(self, c):
        """Setup steps for a real extended screen (not a copy)."""
        box = tk.Frame(c, bg="#111113", highlightthickness=1, highlightbackground=LINE)
        box.pack(fill="x", padx=(22, 0), pady=(8, 2))
        inner = tk.Frame(box, bg="#111113")
        inner.pack(fill="x", padx=12, pady=10)
        tk.Label(inner, text="Extended screen (tablet as a second screen)", bg="#111113", fg=FG,
                 font=("Segoe UI", 10, "bold")).pack(anchor="w")
        tk.Label(inner, text="Mirror works straight away. To extend, Windows needs a second screen, "
                             "which a small free driver adds. Do this once:",
                 bg="#111113", fg=MUTED, font=("Segoe UI", 9), wraplength=360, justify="left").pack(anchor="w", pady=(2, 8))
        self.screens = tk.Label(inner, text="Screens found: checking...", bg="#111113", fg=MUTED,
                                font=("Segoe UI", 9, "bold"), wraplength=360, justify="left")
        self.screens.pack(anchor="w", pady=(0, 6))
        steps = [
            ("1. Install Virtual Display Driver (Windows asks for permission once)", "Download",
             lambda: webbrowser.open(VDD_URL)),
            ("2. In Display settings choose \"Extend these displays\" and set the new screen to the tablet's size",
             "Open display settings", lambda: os.startfile("ms-settings:display") if hasattr(os, "startfile") else None),
        ]
        for text, btn, cmd in steps:
            r = tk.Frame(inner, bg="#111113")
            r.pack(fill="x", pady=3)
            tk.Label(r, text=text, bg="#111113", fg=FG, font=("Segoe UI", 9), wraplength=230, justify="left").pack(side="left")
            self.button(r, btn, cmd).pack(side="right")
        self.tab_size = tk.Label(inner, text="Tablet size: connect the tablet to see it", bg="#111113", fg=MUTED,
                                 font=("Segoe UI", 9), wraplength=360, justify="left")
        self.tab_size.pack(anchor="w", pady=(6, 0))
        tk.Label(inner, text="3. On the tablet, tap Extend. Drag windows onto the new screen.", bg="#111113", fg=FG,
                 font=("Segoe UI", 9), wraplength=360, justify="left").pack(anchor="w", pady=(6, 0))

    # ---- popup: a tablet on the Wi-Fi wants to connect
    def ask_allow(self, rid, name):
        w = tk.Toplevel(self.root)
        self.asks[rid] = w
        w.title("Dock Companion")
        w.configure(bg=CARD)
        w.resizable(False, False)
        try:
            w.iconbitmap(resource("icon.ico"))
        except Exception:
            pass
        f = tk.Frame(w, bg=CARD)
        f.pack(fill="both", expand=True, padx=24, pady=20)
        tk.Label(f, text=f"Allow {name} to connect?", bg=CARD, fg=FG, font=("Segoe UI", 14, "bold"),
                 wraplength=400, justify="left").pack(anchor="w")
        tk.Label(f, text="It will see what's playing and your notifications, and can control music, the mouse "
                         "and the extended screen. Only allow your own tablet. You won't be asked again for it.",
                 bg=CARD, fg=MUTED, font=("Segoe UI", 10), wraplength=400, justify="left").pack(anchor="w", pady=(8, 14))
        row = tk.Frame(f, bg=CARD)
        row.pack(fill="x")

        def answer(ok):
            self.asks.pop(rid, None)
            core.call(core.approve, rid, ok)
            if w.winfo_exists():
                w.destroy()
        allow = self.button(row, "Allow", lambda: answer(True))
        allow.config(bg=ACCENT, fg="#001018", activebackground="#8fefff")
        allow.pack(side="right", padx=(8, 0))
        self.button(row, "Don't allow", lambda: answer(False)).pack(side="right")
        w.protocol("WM_DELETE_WINDOW", lambda: answer(False))
        w.update_idletasks()
        w.geometry(f"+{max(0, (w.winfo_screenwidth() - w.winfo_reqwidth()) // 2)}+"
                   f"{max(0, (w.winfo_screenheight() - w.winfo_reqheight()) // 3)}")
        self.bring_up(w)
        if self.root.state() == "withdrawn":
            self.show_tray_note(f"{name} wants to connect. Open Dock Companion to allow it.")

    # ---- popup: install the driver for the extended screen
    def ask_extend(self, tablet):
        self.screen_n = getattr(self, "screen_n", 1)
        if self.screen_n >= 2:
            return                                         # already has a second screen
        if getattr(self, "ext_win", None) is not None and self.ext_win.winfo_exists():
            self.bring_up(self.ext_win)
            return
        if time.time() - getattr(self, "ext_declined", 0) < 600:
            core.extend_status("declined")
            return
        w = self.ext_win = tk.Toplevel(self.root)
        w.title("Extended screen")
        w.configure(bg=CARD)
        w.resizable(False, False)
        try:
            w.iconbitmap(resource("icon.ico"))
        except Exception:
            pass
        f = tk.Frame(w, bg=CARD)
        f.pack(fill="both", expand=True, padx=24, pady=20)
        tk.Label(f, text="Use the tablet as a second screen?", bg=CARD, fg=FG,
                 font=("Segoe UI", 14, "bold")).pack(anchor="w")
        self.ext_text = tk.Label(f, text=(f"{tablet} wants to extend this laptop's screen. Windows needs a second "
                                          "screen for that, which the free Virtual Display Driver adds.\n\n"
                                          "Click Install. Windows will ask \"Do you want to allow this app to make "
                                          "changes?\" once. Click Yes."),
                                 bg=CARD, fg=MUTED, font=("Segoe UI", 10), wraplength=400, justify="left")
        self.ext_text.pack(anchor="w", pady=(8, 14))
        self.ext_btns = tk.Frame(f, bg=CARD)
        self.ext_btns.pack(fill="x")
        self.set_ext_buttons([("Not now", self.ext_later), ("Install", self.ext_install)])
        w.protocol("WM_DELETE_WINDOW", self.ext_later)
        w.update_idletasks()                       # open in the middle of the screen
        x = (w.winfo_screenwidth() - w.winfo_reqwidth()) // 2
        y = (w.winfo_screenheight() - w.winfo_reqheight()) // 3
        w.geometry(f"+{max(0, x)}+{max(0, y)}")
        self.bring_up(w)
        if self.root.state() == "withdrawn":
            self.show_tray_note("Your tablet wants to extend the screen. Open Dock Companion.")

    def set_ext_buttons(self, buttons):
        for b in self.ext_btns.winfo_children():
            b.destroy()
        for i, (text, cmd) in enumerate(reversed(buttons)):
            b = self.button(self.ext_btns, text, cmd)
            if i == 0:
                b.config(bg=ACCENT, fg="#001018", activebackground="#8fefff")
            b.pack(side="right", padx=(8, 0))

    def bring_up(self, w):
        w.deiconify()
        w.lift()
        w.attributes("-topmost", True)
        w.after(1500, lambda: w.winfo_exists() and w.attributes("-topmost", False))
        w.focus_force()

    def ext_later(self):
        self.ext_declined = time.time()
        core.extend_status("declined")
        if self.ext_win is not None and self.ext_win.winfo_exists():
            self.ext_win.destroy()
        self.ext_win = None

    def ext_install(self):
        self.ext_text.config(text="Installing... If Windows asks \"Do you want to allow this app to make changes?\", "
                                  "click Yes.\n\nThis can take a minute.", fg=FG)
        self.set_ext_buttons([])
        core.extend_status("installing")

        def work():
            try:
                ok, reason = core.install_vdd()
            except Exception as e:
                ok, reason = False, str(e)
            self.events.put(("vdd_result", {"ok": ok, "reason": reason}))
        threading.Thread(target=work, daemon=True).start()

    def extend_result(self, ok, reason):
        if self.ext_win is None or not self.ext_win.winfo_exists():
            return
        if not ok:
            core.extend_status("failed")
            msg = ("Installing was cancelled." if reason == "cancelled" else
                   f"It could not be installed by itself ({reason}).")
            self.ext_text.config(text=msg + "\n\nYou can install it from its website instead: download the latest "
                                 "release, extract it, run VDC.exe as administrator and click Install. Then restart.",
                                 fg=WARN)
            self.set_ext_buttons([("Close", self.ext_later),
                                  ("Open download page", lambda: webbrowser.open(core.VDD_RELEASES))])
            return
        # give Windows a few seconds to show the new screen, then decide what to say
        self.ext_text.config(text="Installed. Checking for the new screen...", fg=FG)
        self.root.after(6000, self.extend_check)

    def extend_check(self):
        if self.ext_win is None or not self.ext_win.winfo_exists():
            return
        n = core.screen_count()
        if n >= 2:
            core.extend_status("ready")
            self.ext_text.config(text="Done. The second screen is ready and the tablet will show it now.\n\n"
                                      "In Windows Display settings you can set it to the tablet's size and choose "
                                      "where it sits. If anything looks wrong, restart the laptop.", fg=GOOD)
            self.set_ext_buttons([("Restart later", self.ext_close), ("Open display settings",
                                  lambda: os.startfile("ms-settings:display") if hasattr(os, "startfile") else None)])
        else:
            core.extend_status("restart")
            self.ext_text.config(text="Installed. Restart your laptop to finish setting up the second screen.\n\n"
                                      "Save your work first. Dock Companion opens by itself after the restart; "
                                      "then tap Extend on the tablet again.", fg=FG)
            self.set_ext_buttons([("Later", self.ext_close), ("Restart now", self.ext_restart)])

    def ext_close(self):
        if self.ext_win is not None and self.ext_win.winfo_exists():
            self.ext_win.destroy()
        self.ext_win = None

    def ext_restart(self):
        if autostart_set(True):                    # open again by itself after the restart
            self.auto.set(True)
        try:
            import subprocess
            subprocess.run(["shutdown", "/r", "/t", "30", "/c", "Dock Companion: restarting to finish the second screen setup."],
                           creationflags=0x08000000)
        except Exception:
            pass
        self.ext_text.config(text="Restarting in 30 seconds. Save your work now.", fg=WARN)
        self.set_ext_buttons([("Cancel restart", self.ext_cancel_restart)])

    def ext_cancel_restart(self):
        try:
            import subprocess
            subprocess.run(["shutdown", "/a"], creationflags=0x08000000)
        except Exception:
            pass
        self.ext_text.config(text="Restart cancelled. Restart the laptop yourself later to finish.", fg=FG)
        self.set_ext_buttons([("Close", self.ext_close)])

    # ---- small helpers
    def card(self, title):
        f = tk.Frame(self.page, bg=CARD, highlightthickness=1, highlightbackground=LINE)
        f.pack(fill="x", padx=16, pady=8)
        inner = tk.Frame(f, bg=CARD)
        inner.pack(fill="x", padx=16, pady=14)
        tk.Label(inner, text=title.upper(), bg=CARD, fg=MUTED, font=("Segoe UI", 9, "bold")).pack(anchor="w", pady=(0, 6))
        return inner

    def line(self, parent, text, fg=MUTED):
        l = tk.Label(parent, text=text, bg=CARD, fg=fg, font=("Segoe UI", 10), anchor="w", justify="left", wraplength=400)
        l.pack(anchor="w", pady=1)
        return l

    def button(self, parent, text, cmd):
        return tk.Button(parent, text=text, command=cmd, bg="#232327", fg=FG, activebackground="#2e2e33",
                         activeforeground=FG, relief="flat", padx=12, pady=5, font=("Segoe UI", 9, "bold"), cursor="hand2")

    def draw_paired(self):
        for w in self.paired_box.winfo_children():
            w.destroy()
        if not core.STATE["paired"]:
            tk.Label(self.paired_box, text="No tablets yet. Pair one with the code above.", bg=CARD, fg=MUTED,
                     font=("Segoe UI", 10)).pack(anchor="w")
            return
        for tok, info in list(core.STATE["paired"].items()):
            r = tk.Frame(self.paired_box, bg=CARD)
            r.pack(fill="x", pady=2)
            tk.Label(r, text=info.get("name", "Tablet"), bg=CARD, fg=FG, font=("Segoe UI", 10)).pack(side="left")
            self.button(r, "Remove", lambda t=tok: core.call(core.forget_device, t)).pack(side="right")

    def save_city(self, _e=None):
        v = self.city.get().strip()
        if v != core.CONFIG.get("city", ""):
            core.set_feature("city", v)

    def new_code(self):
        core.STATE["code"] = core.new_code()
        core.save_state()
        self.code.config(text=core.STATE["code"])

    # ---- background server
    def run_core(self):
        try:
            asyncio.run(core.serve())
        except OSError as e:
            self.events.put(("fatal", {"text": "Could not start. Dock Companion may already be running "
                                               "(check the tray), or port 8765 is in use.\n" + str(e)}))
        except Exception as e:
            self.events.put(("fatal", {"text": "Stopped: " + str(e)}))

    def poll(self):
        try:
            while True:
                kind, d = self.events.get_nowait()
                self.on_event(kind, d)
        except queue.Empty:
            pass
        self.root.after(250, self.poll)

    def on_event(self, kind, d):
        if kind == "running":
            self.status.config(text=f"● Running", fg=GOOD)
            self.code.config(text=d.get("code") or core.STATE["code"])
            self.wifi.config(text=f"Wi-Fi address (type in Dock if not using USB): {d.get('wifi') or 'not on Wi-Fi'}")
        elif kind == "usb":
            self.usb.config(text="USB: " + d["text"], fg=GOOD if "ready" in d["text"] else MUTED)
        elif kind == "bt":
            self.bt.config(text="Bluetooth: ready" if d.get("on") else "Bluetooth: off or not available",
                           fg=GOOD if d.get("on") else MUTED)
        elif kind == "tablets":
            names = ", ".join(f"{t['name']} ({t['via']})" for t in d["list"])
            self.now.config(text="Tablets connected now: " + (names or "none"), fg=GOOD if names else FG)
        elif kind == "paired_list":
            self.draw_paired()
        elif kind == "notif":
            st = d.get("status")
            self.notif.config(text={"on": "Allowed", "denied": "Not allowed yet. Turn on notification access for Dock Companion.",
                                    "unavailable": "Not available on this PC"}.get(st, ""),
                              fg=GOOD if st == "on" else WARN)
            if st == "denied":
                self.notif_btn.pack(anchor="w", padx=(22, 0), pady=(4, 0), after=self.notif)
            else:
                self.notif_btn.pack_forget()
        elif kind == "screens":
            n = d.get("count", 1)
            self.screen_n = n
            if n >= 2:
                self.screens.config(text=f"✓ Screens found: {n}. Extend is ready (it uses the last screen).", fg=GOOD)
            else:
                self.screens.config(text="Screens found: 1. Do steps 1 and 2 to add the second screen.", fg=WARN)
        elif kind == "approve_request":
            self.ask_allow(d["id"], d.get("name") or "A tablet")
        elif kind == "approve_cancel":
            w = self.asks.pop(d["id"], None)
            if w is not None and w.winfo_exists():
                w.destroy()
        elif kind == "need_extend":
            self.ask_extend(d.get("name") or "Your tablet")
        elif kind == "vdd_result":
            self.extend_result(d["ok"], d["reason"])
        elif kind == "tablet_screen":
            self.tab_size.config(text=f"Tablet size: {d['w']} x {d['h']} ({d.get('name', 'tablet')}). "
                                      f"Set the new screen to this, or the closest size Windows offers.", fg=FG)
        elif kind == "weather":
            pass
        elif kind == "audio":
            pass
        elif kind == "sync":
            t = d.get("text", "")
            self.sync_status.config(text=t, fg=GOOD if t.startswith(("In sync", "Ready")) else (MUTED if t.startswith("Off") else WARN))
        elif kind == "sync_off":
            self.sync_var.set(False)
            self.show_tray_note("Sync stopped. Sound is back on your laptop speakers.")
        elif kind == "speakers":
            self.spk_combo.config(values=d.get("list", []))
            if not self.spk_var.get() and d.get("current"):
                self.spk_var.set(d["current"])
        elif kind == "log":
            self.log.config(text=d.get("text", ""))
        elif kind == "fatal":
            self.status.config(text="● Not running", fg=WARN)
            self.log.config(text=d["text"], fg=WARN)
            self.show()

    # ---- tray
    def start_tray(self):
        try:
            import pystray
            from PIL import Image
            img = Image.open(resource("icon.png"))
            menu = pystray.Menu(pystray.MenuItem("Open Dock Companion", lambda: self.root.after(0, self.show), default=True),
                                pystray.MenuItem("Quit", lambda: self.root.after(0, self.quit)))
            self.tray = pystray.Icon("DockCompanion", img, "Dock Companion", menu)
            self.tray.run_detached()
        except Exception:
            self.tray = None

    def show_tray_note(self, text):
        try:
            if self.tray and self.root.state() == "withdrawn":
                self.tray.notify(text, "Dock Companion")
        except Exception:
            pass

    def show(self):
        self.root.deiconify()
        self.root.lift()
        self.root.focus_force()

    def hide(self):
        if self.tray:
            self.root.withdraw()
        else:
            self.root.iconify()

    def quit(self):
        try:
            core.restore_speakers_now()      # never leave the laptop silent on VB-Cable
        except Exception:
            pass
        try:
            if self.tray:
                self.tray.stop()
        finally:
            self.root.destroy()
            os._exit(0)


if __name__ == "__main__":
    App(start_hidden="--minimized" in sys.argv).root.mainloop()
