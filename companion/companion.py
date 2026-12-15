#!/usr/bin/env python3
"""
Dock companion: runs on your laptop and feeds the Dock app on your tablet.

What it sends: the song playing now (with play/pause/next/previous), the weather,
laptop notifications (Windows), and your screen for "Extend screen".

Install (Windows):
    pip install websockets mss pillow pynput winsdk psutil

Run:
    python companion.py                 (weather city found from your internet connection)
    python companion.py --city Delhi    (or pick the city yourself)

Connect the tablet, any of these:
  USB cable  :  adb reverse tcp:8765 tcp:8765        (app address 127.0.0.1:8765, the default)
  Wi-Fi      :  type the laptop IP in the app menu, like 192.168.1.20:8765
  Bluetooth  :  pair tablet and laptop in Windows Bluetooth settings, then in Dock pick
                Bluetooth and choose the laptop in Menu > Bluetooth laptop.
                Bluetooth carries music, weather and notifications. Screen needs USB or Wi-Fi.

Laptop notifications: the first time, Windows asks to let Python read notifications. Allow it
(Settings > Privacy & security > Notifications).
Linux: music via `playerctl`; Bluetooth and notifications are Windows only.
"""
import asyncio
import json
import platform
import shutil
import subprocess
import sys

import io
import os
import re
import secrets
import shutil
import struct
import threading
import time
from pathlib import Path


# ---------------------------------------------------------------- events (the window app listens to these)
def _print_event(kind, data):
    if kind == "log":
        log(data.get("text", ""))


ON_EVENT = _print_event


def emit(kind, **data):
    try:
        ON_EVENT(kind, data)
    except Exception:
        pass


def log(*parts):
    emit("log", text=" ".join(str(p) for p in parts))

try:
    import websockets
except ImportError:
    sys.exit("Please run:  pip install websockets mss pillow pynput winsdk")

try:
    import mss
    from PIL import Image
    HAVE_SCREEN = True
    MSS = getattr(mss, "MSS", None) or mss.mss
except ImportError:
    HAVE_SCREEN = False
    log("Screen sharing is off. To turn it on run:  pip install mss pillow pynput")

try:
    from pynput.mouse import Button, Controller
    MOUSE = Controller()
except BaseException:  # no display, or library missing
    MOUSE = None

PORT = 8765
SYSTEM = platform.system()
WINDOWS = SYSTEM == "Windows"
NO_WINDOW = 0x08000000 if WINDOWS else 0  # run helper programs without flashing a console

# ---------------------------------------------------------------- settings and pairing
APP_DIR = Path(os.environ.get("APPDATA") or (Path.home() / ".config")) / "DockCompanion"
FEATURES = ["music", "notifications", "stats", "weather", "screen", "audio", "bluetooth"]
CONFIG = {k: True for k in FEATURES}
CONFIG["city"] = ""
CONFIG.update(sync=False, sync_adjust=0, sync_speaker="")
STATE = {"code": "", "paired": {}}   # paired: token -> {"name", "added"}

WORDS = ("AMBER BLUE BOLT CEDAR CLOUD CORAL DELTA EMBER FALCON FROST GLOW HAWK IRIS JADE KITE LEMON "
         "LUNA MAPLE MINT NOVA OAK ONYX ORBIT PEARL PIXEL PLUM QUARTZ RAVEN RIVER RUBY SAGE SOLAR "
         "SPARK STORM TIGER TULIP VELVET WAVE ZEN").split()


def new_code():
    return f"{secrets.choice(WORDS)}-{secrets.choice(WORDS)}-{secrets.randbelow(90) + 10}"


def norm_code(s):
    return re.sub(r"[^A-Z0-9]", "", str(s or "").upper())


def load_state():
    try:
        d = json.loads((APP_DIR / "state.json").read_text(encoding="utf-8"))
        STATE["code"] = d.get("code") or ""
        STATE["paired"] = d.get("paired") or {}
        STATE["id"] = d.get("id") or ""
        for k, v in (d.get("config") or {}).items():
            if k in CONFIG:
                CONFIG[k] = v
    except Exception:
        pass
    if not STATE["code"]:
        STATE["code"] = new_code()
        save_state()
    if not STATE.get("id"):
        STATE["id"] = secrets.token_hex(6)      # lets a tablet find this laptop again if its address changes
        save_state()


def save_state():
    try:
        APP_DIR.mkdir(parents=True, exist_ok=True)
        (APP_DIR / "state.json").write_text(json.dumps(
            {"code": STATE["code"], "paired": STATE["paired"], "config": CONFIG, "id": STATE.get("id", "")},
            indent=2), encoding="utf-8")
    except Exception as e:
        log("could not save settings:", e)


# ---------------------------------------------------------------- song cover art
# The cover of the song that is playing, made small (256 px JPEG) and sent once per song.
ART = {"key": None, "data": None, "tries": 0, "at": 0.0}


def make_art(raw):
    """Square, 256 px JPEG as a data: URL, or None."""
    try:
        from PIL import Image
        import base64
        im = Image.open(io.BytesIO(raw)).convert("RGB")
        w, h = im.size
        # some apps letterbox the cover in black bars: trim them first
        try:
            from PIL import ImageChops
            bg = Image.new("RGB", im.size, (0, 0, 0))
            box = ImageChops.difference(im, bg).convert("L").point(lambda v: 255 if v > 18 else 0).getbbox()
            if box and (box[2] - box[0]) * (box[3] - box[1]) > 0.3 * w * h:
                im = im.crop(box)
                w, h = im.size
        except Exception:
            pass
        side = min(w, h)
        im = im.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2)).resize((256, 256), Image.LANCZOS)
        out = io.BytesIO()
        im.save(out, "JPEG", quality=80)
        return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()
    except Exception as e:
        log("cover art could not be read:", e)
        return None


async def fetch_art(key, loader):
    """Fetch the cover once per song. Apps often add it a moment after the song starts, so try
    a few times, 2 seconds apart. Returns the key when there is a cover to show."""
    if ART["key"] != key:
        ART.update(key=key, data=None, tries=0, at=0.0)
    if ART["data"] is None and ART["tries"] < 4 and time.time() - ART["at"] > 2:
        ART["tries"] += 1
        ART["at"] = time.time()
        try:
            raw = await loader()
            if raw:
                ART["data"] = await asyncio.to_thread(make_art, raw)
        except Exception as e:
            log("cover art:", e)
    return key if ART["data"] else None


# ---------------------------------------------------------------- Windows
async def win_session():
    from winsdk.windows.media.control import (
        GlobalSystemMediaTransportControlsSessionManager as Manager,
    )
    mgr = await Manager.request_async()
    return mgr.get_current_session()


async def win_state():
    s = await win_session()
    if not s:
        return None
    props = await s.try_get_media_properties_async()
    pb = s.get_playback_info()
    tl = s.get_timeline_properties()
    key = f"{props.title}|{props.artist}|{props.album_title}"
    art = await fetch_art(key, lambda: win_thumb(props)) if props.title else None
    return {
        "art": art,
        "title": props.title, "artist": props.artist, "album": props.album_title,
        "playing": int(pb.playback_status) == 4,  # 4 = playing
        "position": tl.position.total_seconds(),
        "duration": tl.end_time.total_seconds(),
        "app": (s.source_app_user_model_id or "").split("!")[0].replace(".exe", ""),
    }


async def win_thumb(props):
    """The cover picture Windows keeps for the playing song (Spotify, browsers, Apple Music...)."""
    ref = props.thumbnail
    if ref is None:
        return None
    from winsdk.windows.storage.streams import Buffer, DataReader, InputStreamOptions
    stream = await ref.open_read_async()
    size = int(stream.size or 0)
    if not size or size > 8_000_000:
        return None
    buf = Buffer(size)
    await stream.read_async(buf, buf.capacity, InputStreamOptions.READ_AHEAD)
    reader = DataReader.from_buffer(buf)
    data = bytearray(buf.length)
    reader.read_bytes(data)
    return bytes(data)


async def win_cmd(action):
    s = await win_session()
    if not s:
        return
    if action == "play_pause":
        await s.try_toggle_play_pause_async()
    elif action == "next":
        await s.try_skip_next_async()
    elif action == "previous":
        await s.try_skip_previous_async()


# ---------------------------------------------------------------- Linux
def run(*args):
    return subprocess.run(args, capture_output=True, text=True, timeout=3).stdout.strip()


async def linux_state():
    if not shutil.which("playerctl"):
        return None
    status = run("playerctl", "status")
    if not status:
        return None
    fmt = run("playerctl", "metadata", "--format",
              "{{title}}\t{{artist}}\t{{album}}\t{{mpris:length}}\t{{playerName}}\t{{mpris:artUrl}}")
    title, artist, album, length, player, art_url = (fmt.split("\t") + [""] * 6)[:6]

    async def load():
        if art_url.startswith("file://"):
            from urllib.parse import unquote, urlparse
            return Path(unquote(urlparse(art_url).path)).read_bytes()
        return None
    art = await fetch_art(f"{title}|{artist}|{album}", load) if title else None
    try:
        pos = float(run("playerctl", "position"))
    except ValueError:
        pos = 0.0
    return {
        "art": art,
        "title": title, "artist": artist, "album": album,
        "playing": status == "Playing", "position": pos,
        "duration": (int(length) / 1_000_000) if length.isdigit() else 0,
        "app": player.capitalize(),
    }


async def linux_cmd(action):
    name = {"play_pause": "play-pause", "next": "next", "previous": "previous"}.get(action)
    if name and shutil.which("playerctl"):
        run("playerctl", name)


# ---------------------------------------------------------------- server
get_state = win_state if SYSTEM == "Windows" else linux_state
do_cmd = win_cmd if SYSTEM == "Windows" else linux_cmd


# ---------------------------------------------------------------- screen
def list_monitors():
    """0 = all screens together, 1 = main screen, 2.. = the others (an added virtual display is last)."""
    try:
        return _list_monitors()
    except Exception:
        return []


def _list_monitors():
    with MSS() as sct:
        return [{"i": i, "w": m["width"], "h": m["height"], "left": m["left"], "top": m["top"]}
                for i, m in enumerate(sct.monitors)]


CURSOR = [(0, 0), (0, 17), (4, 13), (7, 20), (10, 19), (7, 12), (12, 12)]


def mouse_pos():
    if MOUSE is None:
        return None
    try:
        return MOUSE.position
    except Exception:
        return None


def draw_cursor(img, mon, scale=1.0):
    """Screen capture leaves out the mouse pointer, so draw it in."""
    pos = mouse_pos()
    if not pos:
        return
    x, y = (pos[0] - mon["left"]) * scale, (pos[1] - mon["top"]) * scale
    if not (0 <= x < img.width and 0 <= y < img.height):
        return
    from PIL import ImageDraw
    k = max(1, round(img.height / 700))
    pts = [(x + px * k * 1.3, y + py * k * 1.3) for px, py in CURSOR]
    d = ImageDraw.Draw(img)
    d.polygon(pts, fill=(255, 255, 255), outline=(0, 0, 0))


# Fast screen capture on Windows: Desktop Duplication (dxcam) is several times faster than the
# older GDI method that mss uses, and it tells us when nothing changed so no frame is sent.
try:
    import dxcam
    import numpy as _np
    HAVE_DXCAM = WINDOWS
except Exception:
    dxcam = None
    HAVE_DXCAM = False
_DX = {}


def _dx_camera(index, mon):
    """dxcam camera for mss monitor `index` (1 = main), or None if it can't be matched."""
    if not HAVE_DXCAM or index < 1:
        return None
    if index in _DX:
        return _DX[index]
    cam = None
    try:
        cam = dxcam.create(output_idx=index - 1, output_color="BGRA")
        frame = None
        for _ in range(10):
            frame = cam.grab()
            if frame is not None:
                break
            time.sleep(0.02)
        if frame is None or frame.shape[1] != mon["width"] or frame.shape[0] != mon["height"]:
            cam = None   # outputs are numbered differently on this PC: use mss for this screen
    except Exception as e:
        log("fast capture not available, using normal capture:", e)
        cam = None
    _DX[index] = cam
    return cam


class Grabber:
    """Captures one screen, adds the mouse pointer, shrinks it and makes a JPEG."""

    def __init__(self):
        self.sct = MSS()
        self.last = None          # last captured picture (BGRA bytes + size), reused when nothing changed
        self.last_key = None
        self.last_mouse = None

    def close(self):
        try:
            self.sct.close()
        except Exception:
            pass

    def jpeg(self, index, width, quality):
        mons = self.sct.monitors
        mon = mons[index] if index < len(mons) else mons[1]
        key = (index, width, quality)
        cam = _dx_camera(index, mon)
        raw = None
        if cam is not None:
            frame = cam.grab()                       # None means the screen did not change
            if frame is not None:
                raw = (frame.tobytes(), (frame.shape[1], frame.shape[0]))
        else:
            shot = self.sct.grab(mon)
            raw = (shot.bgra, shot.size)
        mouse = mouse_pos()
        if raw is None:
            if self.last is None or (mouse == self.last_mouse and key == self.last_key):
                return None                          # nothing new to send
            raw = self.last
        self.last, self.last_key, self.last_mouse = raw, key, mouse
        img = Image.frombuffer("RGB", raw[1], raw[0], "raw", "BGRX", 0, 1)
        if img.width > width:
            img = img.resize((width, int(img.height * width / img.width)), Image.BILINEAR, reducing_gap=2.0)
            scale = width / raw[1][0]
        else:
            img = img.copy()
            scale = 1.0
        draw_cursor(img, mon, scale)
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=quality)
        return buf.getvalue()


def grab_jpeg(sct, index, width, quality):
    """Kept for the terminal tools; the stream uses Grabber."""
    g = Grabber()
    try:
        return g.jpeg(index, width, quality)
    finally:
        g.close()


def scroll(amount):
    if MOUSE is not None:
        MOUSE.scroll(0, int(amount))


def move_mouse(kind, monitor, nx, ny):
    if MOUSE is None:
        return
    with MSS() as sct:
        mon = sct.monitors[monitor] if monitor < len(sct.monitors) else sct.monitors[1]
    x = int(mon["left"] + nx * (mon["width"] - 1))
    y = int(mon["top"] + ny * (mon["height"] - 1))
    MOUSE.position = (x, y)
    if kind == "click":
        MOUSE.click(Button.left)
    elif kind == "right":
        MOUSE.click(Button.right)
    elif kind == "down":
        MOUSE.press(Button.left)
    elif kind == "up":
        MOUSE.release(Button.left)
    # "hover" and "move" only move the pointer


# ---------------------------------------------------------------- weather
WMO = {0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy", 45: "Fog", 48: "Fog",
       51: "Drizzle", 53: "Drizzle", 55: "Drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle",
       61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
       71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Showers",
       81: "Showers", 82: "Heavy showers", 85: "Snow showers", 86: "Snow showers",
       95: "Thunderstorm", 96: "Thunderstorm", 99: "Thunderstorm"}


def http_json(url):
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": "dock-companion/1.2"})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read().decode())


def find_place(city):
    from urllib.parse import quote
    if city:
        res = http_json(f"https://geocoding-api.open-meteo.com/v1/search?count=1&name={quote(city)}")
        hit = (res.get("results") or [None])[0]
        if hit:
            return hit["latitude"], hit["longitude"], hit["name"]
        log(f"weather: city '{city}' not found")
        return None
    res = http_json("https://ipapi.co/json/")  # rough location from your internet connection
    return res["latitude"], res["longitude"], res.get("city", "")


def get_weather(place):
    lat, lon, name = place
    d = http_json("https://api.open-meteo.com/v1/forecast"
                  f"?latitude={lat}&longitude={lon}&current=temperature_2m,weather_code"
                  "&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1")
    code = int(d["current"]["weather_code"])
    return {"type": "weather", "temp": d["current"]["temperature_2m"], "code": code,
            "text": WMO.get(code, ""), "city": name,
            "high": d["daily"]["temperature_2m_max"][0], "low": d["daily"]["temperature_2m_min"][0]}


# ---------------------------------------------------------------- Windows notifications
async def win_notifications_reader():
    """Returns an async function that lists current toasts, or None if not allowed."""
    from winsdk.windows.ui.notifications.management import (
        UserNotificationListener, UserNotificationListenerAccessStatus)
    from winsdk.windows.ui.notifications import NotificationKinds, KnownNotificationBindings
    lst = UserNotificationListener.current
    status = await lst.request_access_async()
    if status != UserNotificationListenerAccessStatus.ALLOWED:
        log("notifications: not allowed. Turn on notification access for Dock Companion in "
              "Settings > Privacy & security > Notifications, then restart.")
        return None

    async def read():
        out = []
        for n in await lst.get_notifications_async(NotificationKinds.TOAST):
            try:
                app = n.app_info.display_info.display_name
            except Exception:
                app = "Windows"
            try:
                b = n.notification.visual.get_binding(KnownNotificationBindings.toast_generic)
                texts = [t.text for t in b.get_text_elements()] if b else []
            except Exception:
                texts = []
            if not texts:
                continue
            try:
                t = int(n.creation_time.timestamp() * 1000)
            except Exception:
                t = int(time.time() * 1000)
            out.append({"app": app, "title": texts[0], "text": " ".join(texts[1:]), "time": t})
        out.sort(key=lambda x: -x["time"])
        return out[:10]
    return read


# ---------------------------------------------------------------- sessions (one per connected tablet)
SESSIONS = set()   # only tablets that have paired
LATEST = {}        # last weather / notifications message, sent to new tablets straight away
LOOP = None        # the asyncio loop the server runs on


async def broadcast(msg):
    LATEST[msg["type"]] = msg
    for s in list(SESSIONS):
        await s.send_json(msg)


def emit_tablets():
    emit("tablets", list=[{"name": s.name, "via": s.via} for s in SESSIONS])


class Session:
    can_screen = False
    can_audio = False
    via = "?"

    def __init__(self):
        self.authed = False
        self.token = None
        self.name = "Tablet"
        self.tries = 0
        self.block_until = 0.0

    async def send_json(self, obj):
        raise NotImplementedError

    async def start(self):
        SESSIONS.add(self)
        for msg in LATEST.values():
            await self.send_json(msg)
        emit_tablets()

    def stop(self):
        SESSIONS.discard(self)
        audio_unsubscribe(self)
        rid = getattr(self, "pending", None)
        if rid and APPROVALS["pending"].pop(rid, None):
            emit("approve_cancel", id=rid)
        emit_tablets()

    async def pair_request(self):
        """Pair without a code: the laptop asks the person to Allow or Deny."""
        if not APPROVALS["enabled"]:
            await self.send_json({"type": "pair_failed", "code_needed": True,
                                  "reason": "Type the pairing code shown on the laptop."})
            return
        rid = secrets.token_hex(4)
        APPROVALS["pending"][rid] = self
        self.pending = rid
        emit("approve_request", id=rid, name=self.name)
        await self.send_json({"type": "pair_wait", "laptop": platform.node() or "Laptop"})

    # ---- pairing: nothing else is answered until the tablet has paired
    async def pairing(self, data):
        self.name = str(data.get("name") or "Tablet")[:40]
        self.role = data.get("role") or "main"   # "audio" = the tablet's separate sound connection
        if data.get("type") == "hello":
            tok = data.get("token")
            if tok and tok in STATE["paired"]:
                await self.accept(tok, new=False)
            else:
                await self.send_json({"type": "need_pair", "laptop": platform.node() or "Laptop",
                                      "approve": APPROVALS["enabled"]})
            return
        if data.get("type") == "pair_request":
            await self.pair_request()
            return
        if data.get("type") == "pair_cancel":          # the tablet closed its pairing screen
            rid = getattr(self, "pending", None)
            if rid and APPROVALS["pending"].pop(rid, None):
                self.pending = None
                emit("approve_cancel", id=rid)
            return
        now = time.time()
        if now < self.block_until:
            await self.send_json({"type": "pair_failed", "reason": "Too many wrong codes. Wait 30 seconds."})
            return
        if norm_code(data.get("code")) and norm_code(data.get("code")) == norm_code(STATE["code"]):
            tok = secrets.token_urlsafe(24)
            STATE["paired"][tok] = {"name": self.name, "added": int(now)}
            save_state()
            log(f"paired with {self.name}")
            await self.accept(tok, new=True)
            ensure_notifications()      # Windows asks for notification access now
            emit("paired_list")
        else:
            self.tries += 1
            if self.tries >= 5:
                self.block_until, self.tries = now + 30, 0
            await self.send_json({"type": "pair_failed",
                                  "reason": "That code does not match. Check the code in Dock Companion on your laptop."})

    async def accept(self, tok, new):
        self.authed, self.token = True, tok
        if getattr(self, "role", "main") == "audio":
            # sound-only connection: no status messages, only sound, pings and delay reports
            await self.send_json({"type": "paired", "token": tok, "new": False, "role": "audio"})
            return
        await self.send_json({"type": "paired", "token": tok, "new": new, "laptop": platform.node() or "Laptop",
                              "features": {k: CONFIG[k] for k in FEATURES}})
        await self.start()
        if self.can_screen and HAVE_SCREEN:
            await self.send_json({"type": "monitors", "list": list_monitors()})

    async def kick(self):
        self.authed = False
        await self.send_json({"type": "unpaired"})
        self.stop()

    async def handle(self, data):
        kind = data.get("type")
        if kind in ("hello", "pair", "pair_request", "pair_cancel"):
            await self.pairing(data)
            return
        if not self.authed:
            return
        if kind == "cmd" and CONFIG["music"]:
            await do_cmd(data.get("action"))
        elif kind == "audio":
            self.audio_ts = bool(data.get("ts"))       # new tablets: sound comes with the laptop's time
            await self.set_audio(bool(data.get("on")))
        elif kind == "need_extend":
            emit("need_extend", name=self.name)
            await self.send_json({"type": "extend_setup", "state": "asked" if WINDOWS else "manual"})
        elif kind == "tablet_info":
            try:
                emit("tablet_screen", w=int(data.get("w", 0)), h=int(data.get("h", 0)), name=self.name)
            except (TypeError, ValueError):
                pass
        elif kind == "touch" and HAVE_SCREEN and self.can_screen and CONFIG["screen"]:
            if data.get("kind") == "scroll":
                await asyncio.to_thread(scroll, -int(data.get("amount", 0)))
            else:
                await asyncio.to_thread(move_mouse, data.get("kind"), int(data.get("monitor", 1)),
                                        float(data.get("x", 0)), float(data.get("y", 0)))

    async def set_audio(self, on):
        if on:
            await self.send_json({"type": "audio_state", "on": False,
                                  "reason": "Sound needs USB or Wi-Fi. Bluetooth is too slow for it."})


class WsSession(Session):
    can_screen = True
    can_audio = True
    via = "USB / Wi-Fi"

    def __init__(self, ws):
        super().__init__()
        self.ws = ws
        self.screen = {"on": False, "monitor": 1, "width": 1280, "quality": 60, "fps": 20}
        self.inflight = asyncio.Semaphore(2)   # screen pictures on the way to the tablet
        self.aq = asyncio.Queue(maxsize=60)    # sound waiting to go out: 1.2 s, so a Wi-Fi stall loses nothing
        self.apump = None
        self.audio_ts = False

    async def send_json(self, obj):
        try:
            await self.ws.send(json.dumps(obj))
        except Exception:
            pass

    async def stream(self):
        """Sends screen pictures. Two can be on the way at once, so the laptop captures the next
        one while the tablet is still drawing the last: smooth, but never more than two behind."""
        screen = self.screen
        import concurrent.futures
        ex = concurrent.futures.ThreadPoolExecutor(max_workers=1)   # Windows capture must stay on one thread
        loop = asyncio.get_running_loop()
        grabber = await loop.run_in_executor(ex, Grabber)
        try:
            while True:
                if not (screen["on"] and self.authed and CONFIG["screen"]):
                    await asyncio.sleep(0.1)
                    continue
                try:
                    await asyncio.wait_for(self.inflight.acquire(), timeout=1.0)
                except asyncio.TimeoutError:
                    self.inflight = asyncio.Semaphore(2)   # an ack got lost: start counting again
                    continue
                t0 = time.time()
                try:
                    data = await loop.run_in_executor(ex, grabber.jpeg, screen["monitor"], screen["width"], screen["quality"])
                    if data is None:                       # nothing changed on screen
                        self.inflight.release()
                        await asyncio.sleep(1.0 / 60)
                        continue
                    await self.ws.send(b"\x01" + data)    # 1 = screen picture
                except websockets.ConnectionClosed:
                    return
                except Exception as e:
                    self.inflight.release()
                    log("screen failed:", e)
                    await asyncio.sleep(1)
                await asyncio.sleep(max(0.0, 1.0 / screen["fps"] - (time.time() - t0)))
        finally:
            try:
                await loop.run_in_executor(ex, grabber.close)
            finally:
                ex.shutdown(wait=False)

    async def pump_audio(self):
        while True:
            chunk = await self.aq.get()
            try:
                await self.ws.send(chunk)                     # 2 = sound, 48 kHz stereo 16-bit
            except Exception:
                return

    def push_audio(self, chunk):
        try:
            self.aq.put_nowait(chunk)
        except asyncio.QueueFull:   # tablet is behind: drop the oldest so sound stays close to live
            try:
                self.aq.get_nowait()
                self.aq.put_nowait(chunk)
            except Exception:
                pass

    async def set_audio(self, on):
        if not on:
            audio_unsubscribe(self)
            await self.send_json({"type": "audio_state", "on": False})
            return
        if not HAVE_AUDIO:
            await self.send_json({"type": "audio_state", "on": False,
                                  "reason": "Sound sharing needs the Dock Companion app on a Windows laptop."})
            return
        if not CONFIG["audio"]:
            await self.send_json({"type": "audio_state", "on": False,
                                  "reason": "Sound sharing is turned off in Dock Companion on the laptop."})
            return
        if not self.apump or self.apump.done():
            self.apump = asyncio.create_task(self.pump_audio())
        audio_subscribe(self)
        await self.send_json({"type": "audio_state", "on": True, "sync": sync_active(), "rate": RATE, "channels": CH,
                              "d": AUDIO["D"] or None})

    def stop(self):
        super().stop()
        if self.apump:
            self.apump.cancel()

    async def handle(self, data):
        kind = data.get("type")
        if kind == "ack":
            if self.inflight._value < 2:
                self.inflight.release()
        elif kind == "ping":
            await self.send_json({"type": "pong", "t": data.get("t"), "lt": lclock_ms()})
        elif kind == "audio_need" and self.authed:
            try:
                AUDIO["need"][self] = max(0.0, min(1500.0, float(data.get("ms", 0))))
            except (TypeError, ValueError):
                return
            if update_play_delay():
                await tell_play_delay()
        elif kind == "audio_latency" and self.authed:
            try:
                AUDIO["lat"][self] = max(0.0, min(1500.0, float(data.get("ms", 0))))
            except (TypeError, ValueError):
                pass
        elif kind == "screen":
            if not (self.authed and HAVE_SCREEN):
                return
            if not CONFIG["screen"]:
                await self.send_json({"type": "screen_off", "reason": "Screen sharing is turned off in Dock Companion."})
                return
            sc = self.screen
            sc["on"] = bool(data.get("on"))
            for k in ("monitor", "width", "quality", "fps"):
                if k in data:
                    sc[k] = int(data[k]) if k == "monitor" else max(1, int(data[k]))
            sc["fps"] = min(sc["fps"], 60)
            sc["quality"] = min(sc["quality"], 90)
            if sc["on"]:
                await self.send_json({"type": "monitors", "list": list_monitors()})
        else:
            await super().handle(data)


async def ws_handler(ws):
    s = WsSession(ws)
    stask = asyncio.create_task(s.stream()) if HAVE_SCREEN else None
    try:
        async for raw in ws:
            if isinstance(raw, bytes):
                continue
            try:
                await s.handle(json.loads(raw))
            except ValueError:
                continue
    finally:
        s.stop()
        if stask:
            stask.cancel()


# ---------------------------------------------------------------- laptop sound to the tablet (Windows)
try:
    import numpy as np
except Exception:
    np = None
try:
    import soundcard
    HAVE_AUDIO = WINDOWS and np is not None
except Exception:
    soundcard = None
    HAVE_AUDIO = False

RATE, CH, BLOCK = 48000, 2, 960        # 20 ms chunks of 48 kHz stereo
_CLK0 = time.time() - time.perf_counter()


def lclock_ms():
    """The laptop's clock in ms. Steady (never jumps when Windows sets the time). Every bit of
    sound is stamped with it, and the tablet learns it from pings, so both can play each moment
    at the same agreed time."""
    return (_CLK0 + time.perf_counter()) * 1000.0


LAPTOP_OUT_MS = 12                     # time from the end of Windows' sound buffer to the speaker (measured buffer is added)
BT_OUT_MS = 180                        # Bluetooth speakers and headphones are much slower
# mode: None, "loopback" (copy what the laptop plays) or "router" (sound comes in through VB-Cable,
# goes to the tablet, and plays on the real speakers after a delay so both play together)
AUDIO = {"subs": set(), "mode": None, "stop": None, "delay_ms": 0.0, "lat": {}, "wake": None, "status": "",
         "need": {}, "D": 0, "low_since": None}
PLAY_MIN_MS, PLAY_MAX_MS = 80, 1200     # the agreed "play this long after it was recorded" time


def _com_init():
    if WINDOWS:
        try:   # Windows sound APIs need COM set up on every thread that uses them
            import ctypes
            ctypes.windll.ole32.CoInitializeEx(None, 0)
        except Exception:
            pass


def is_cable(name):
    n = (name or "").lower()
    return "cable input" in n or "cable output" in n or "vb-audio" in n


def list_speakers():
    """Real speakers and headphones (VB-Cable left out)."""
    _com_init()
    try:
        return [sp.name for sp in soundcard.all_speakers() if not is_cable(sp.name)]
    except Exception:
        return []


def sound_setup():
    """What the laptop's sound setup looks like right now: (cable installed, cable is the Windows output)."""
    _com_init()
    try:
        installed = any("cable output" in m.name.lower() for m in soundcard.all_microphones())
        default = soundcard.default_speaker().name
        return installed, is_cable(default)
    except Exception:
        return False, False


# ---- switch Windows' sound output by itself (a normal per-user setting: no administrator needed)
def _policy_config():
    import comtypes
    from comtypes import GUID, IUnknown, COMMETHOD, HRESULT, CLSCTX_ALL
    from ctypes import c_int, c_wchar_p

    class IPolicyConfig(IUnknown):
        _iid_ = GUID("{f8679f50-850a-41cf-9c72-430f290290c8}")
        # the slots before SetDefaultEndpoint are never called; they only keep the table in order
        _methods_ = [COMMETHOD([], HRESULT, n) for n in (
            "GetMixFormat", "GetDeviceFormat", "ResetDeviceFormat", "SetDeviceFormat", "GetProcessingPeriod",
            "SetProcessingPeriod", "GetShareMode", "SetShareMode", "GetPropertyValue", "SetPropertyValue")] + [
            COMMETHOD([], HRESULT, "SetDefaultEndpoint", (["in"], c_wchar_p, "wszDeviceId"), (["in"], c_int, "eRole")),
            COMMETHOD([], HRESULT, "SetEndpointVisibility")]
    comtypes.CoInitialize()
    return comtypes.CoCreateInstance(GUID("{870af99c-171d-4f9e-af0d-e63df40c2bc9}"), interface=IPolicyConfig,
                                     clsctx=CLSCTX_ALL)


def set_default_output(speaker):
    """Makes `speaker` the Windows sound output for media, games and calls."""
    _com_init()
    policy = _policy_config()
    for role in (0, 1, 2):          # console, multimedia, communications
        policy.SetDefaultEndpoint(speaker.id, role)
    return True


def switch_to_cable():
    _com_init()
    cable = next((sp for sp in soundcard.all_speakers() if "cable input" in sp.name.lower()), None)
    if cable is None:
        return False
    current = soundcard.default_speaker()
    if not is_cable(current.name) and not CONFIG.get("sync_speaker"):
        CONFIG["sync_speaker"] = current.name     # remember where to go back to
        save_state()
    set_default_output(cable)
    log("Windows sound output set to VB-Cable")
    return True


def switch_to_speakers():
    _com_init()
    spk = _pick_speaker()
    if spk is None:
        return False
    set_default_output(spk)
    log("Windows sound output set back to", spk.name)
    return True


def restore_speakers_now():
    """Called when the app quits: never leave the laptop silent on VB-Cable."""
    if not HAVE_AUDIO:
        return
    try:
        if sound_setup()[1]:
            switch_to_speakers()
    except Exception:
        pass


def _pick_speaker():
    names = list_speakers()
    want = CONFIG.get("sync_speaker") or ""
    name = want if want in names else (names[0] if names else None)
    if not name:
        return None
    return next(sp for sp in soundcard.all_speakers() if sp.name == name)


def to_pcm(data):
    return (np.clip(data, -1.0, 1.0) * 32767).astype("<i2").tobytes()


def _ts_subs():
    return [s for s in AUDIO["subs"] if getattr(s, "audio_ts", False)]


def update_play_delay():
    """Sync: pick one fixed delay D. A sound recorded at laptop time t plays at t + D on the tablet
    AND on the laptop speakers. D only grows when a tablet says it needs more (a slow Wi-Fi), and
    shrinks after 30 calm seconds, so it hardly ever changes and both stay locked together.
    Returns True when D changed."""
    needs = [v for s, v in AUDIO["need"].items() if s in AUDIO["subs"]]
    if not needs:
        return False
    want = max(needs)
    D = AUDIO["D"]
    step = lambda ms: int(-(-ms // 20) * 20)            # round up to 20 ms
    new = D
    if not D or want > D:
        new = step(want + 30)
        AUDIO["low_since"] = None
    elif want < D - 120:
        now = time.time()
        if AUDIO["low_since"] is None:
            AUDIO["low_since"] = now
        elif now - AUDIO["low_since"] > 30:
            new = step(want + 40)
            AUDIO["low_since"] = None
    else:
        AUDIO["low_since"] = None
    new = max(PLAY_MIN_MS, min(PLAY_MAX_MS, new))
    if new == D:
        return False
    AUDIO["D"] = new
    AUDIO["delay_ms"] = target_delay_ms()
    log(f"sync: play delay {D} -> {new} ms")
    return True


async def tell_play_delay():
    for s in _ts_subs():
        await s.send_json({"type": "audio_sync", "d": AUDIO["D"]})


def target_delay_ms():
    """Sync: how long after recording the laptop speakers play each moment (ms). With a new tablet
    app this is the shared delay D, so both play together. The fine-tune slider moves the laptop
    (positive = the laptop waits longer, for a tablet that sounds late)."""
    if not (CONFIG.get("sync") and AUDIO["subs"]):
        return 0.0
    adjust = int(CONFIG.get("sync_adjust", 0))
    if _ts_subs() and AUDIO["D"]:
        return float(max(0, min(PLAY_MAX_MS + 400, AUDIO["D"] + adjust)))
    if not AUDIO["lat"]:
        return 0.0
    tablet = max(AUDIO["lat"].values())              # older tablet app: follow what it reports
    return float(max(0, min(800, tablet + adjust)))


def laptop_out_ms(name):
    """Time the chosen laptop speakers add after Windows' buffer (a guess; the slider fixes the rest)."""
    n = (name or "").lower()
    bt = any(k in n for k in ("bluetooth", "airpods", "buds", "headphones (", "hands-free", "wh-", "wf-", "jbl", "boat"))
    return BT_OUT_MS if bt else LAPTOP_OUT_MS


class Timeline:
    """Sync: sound waiting for the laptop speakers, kept as a continuous timeline of laptop time.
    read() returns the sound that belongs to a given moment. Small errors are fixed by playing up
    to 0.6% faster or slower (you can't hear it), big ones by a short skip or pause. Because it
    steers by the clock, the laptop cannot slowly drift away from the tablet, even though
    VB-Cable and the real speakers run on slightly different clocks."""

    def __init__(self, seconds=3.0):
        from collections import deque
        self.cap = int(RATE * seconds)
        self.buf = np.zeros((self.cap, CH), dtype="float32")
        self.w = 0                 # frames written in total
        self.r = 0.0               # read position (in the same count)
        self.anchors = deque()     # (frame number, laptop time of that frame)
        self.next_ts = None
        self.skips = self.holds = self.under = 0
        self.err = 0.0

    def _put(self, d):
        n = len(d)
        i = self.w % self.cap
        first = min(n, self.cap - i)
        self.buf[i:i + first] = d[:first]
        if first < n:
            self.buf[:n - first] = d[first:]
        self.w += n

    def write(self, data, stamp):
        if self.next_ts is not None:
            gap = stamp - self.next_ts
            if 25 < gap < 1000:                      # sound went missing: keep the timeline continuous
                self._put(np.zeros((int(gap * RATE / 1000), CH), dtype="float32"))
        if self.w + len(data) - self.r > self.cap - RATE // 10:
            self.r = float(self.w - RATE)            # far too much waiting: keep the last second
        self.anchors.append((self.w, stamp))
        while len(self.anchors) > 400:
            self.anchors.popleft()
        self._put(data)
        self.next_ts = stamp + len(data) * 1000.0 / RATE

    def stamp_at(self, pos):
        a = self.anchors
        while len(a) > 1 and a[1][0] <= pos:
            a.popleft()
        if not a or a[0][0] > pos:
            return None
        return a[0][1] + (pos - a[0][0]) * 1000.0 / RATE

    def read(self, n, want):
        """n frames for the speakers; want = laptop time that should be heard at the first one."""
        silent = np.zeros((n, CH), dtype="float32")
        cur = self.stamp_at(self.r)
        if cur is None:
            return silent
        err = cur - want                             # > 0: too early, < 0: too late
        if err < -30:                                # late: skip ahead
            self.r = min(float(self.w), self.r - err * RATE / 1000.0)
            self.skips += 1
            cur = self.stamp_at(self.r)
            if cur is None:
                return silent
            err = cur - want
        if err > 30:                                 # early: wait for the moment
            self.holds += 1
            return silent
        step = 1.0 - max(-0.006, min(0.006, err * 0.0006))
        if self.w - self.r < n * step + 2:           # not here yet
            self.under += 1
            return silent
        self.err = self.err * 0.95 + err * 0.05
        pos = self.r + np.arange(n) * step
        i0 = np.floor(pos).astype(np.int64)
        f = (pos - i0)[:, None].astype("float32")
        a = self.buf[i0 % self.cap]
        b = self.buf[(i0 + 1) % self.cap]
        self.r += n * step
        return a + (b - a) * f


def realtime_thread():
    """Asks Windows to treat this thread like a music app's audio thread, so it is never late."""
    if not WINDOWS:
        return
    import ctypes
    try:
        idx = ctypes.c_ulong(0)
        if ctypes.windll.avrt.AvSetMmThreadCharacteristicsW("Pro Audio", ctypes.byref(idx)):
            return
    except Exception:
        pass
    try:
        ctypes.windll.kernel32.SetThreadPriority(ctypes.windll.kernel32.GetCurrentThread(), 15)  # time critical
    except Exception:
        pass


def no_power_throttling():
    """Windows slows down apps hidden in the tray to save power; that made the sound late. Opt out."""
    if not WINDOWS:
        return
    import ctypes

    class _State(ctypes.Structure):
        _fields_ = [("Version", ctypes.c_ulong), ("ControlMask", ctypes.c_ulong), ("StateMask", ctypes.c_ulong)]
    st = _State(1, 0x1 | 0x4, 0)      # execution speed + timer resolution: not throttled
    try:
        ctypes.windll.kernel32.SetProcessInformation(ctypes.windll.kernel32.GetCurrentProcess(), 4,
                                                     ctypes.byref(st), ctypes.sizeof(st))
    except Exception:
        pass


def paced_blocks(rec, stop_evt):
    """Yields 20 ms blocks in real time. Windows sends nothing while the laptop is silent; then we
    send silence instead, so the tablet's timing stays steady and its buffer doesn't keep growing."""
    import queue as _q
    q = _q.Queue(maxsize=50)

    def reader():
        _com_init()
        realtime_thread()
        while not stop_evt.is_set():
            try:
                block = rec.record(numframes=BLOCK)
                q.put((block, lclock_ms() - BLOCK * 1000.0 / RATE), timeout=1)   # stamp = when it was recorded
            except _q.Full:
                pass
            except Exception as e:
                q.put(e)
                return
    threading.Thread(target=reader, daemon=True).start()
    silence = np.zeros((BLOCK, CH), dtype="float32")
    step = BLOCK / RATE
    next_silence = None
    stamp = None
    while not stop_evt.is_set():
        try:
            wait = 0.06 if next_silence is None else max(0.0, next_silence - time.time())
            item = q.get(timeout=wait)
            if isinstance(item, Exception):
                raise item
            next_silence = None
            block, stamp = item
            yield block, True, stamp
        except _q.Empty:
            if next_silence is None:
                next_silence = time.time()
            now = lclock_ms() - step * 1000.0
            stamp = now if stamp is None or abs(stamp + step * 1000.0 - now) > 60 else stamp + step * 1000.0
            yield silence, False, stamp          # False = filled-in silence, not real sound
            next_silence += step


def run_loopback(stop_evt, sink):
    """Records what the laptop is playing (WASAPI loopback) in 20 ms chunks."""
    import warnings
    warnings.filterwarnings("ignore")
    spk = soundcard.default_speaker()
    mic = soundcard.get_microphone(id=str(spk.name), include_loopback=True)
    with mic.recorder(samplerate=RATE, channels=CH) as rec:
        for data, _real, stamp in paced_blocks(rec, stop_evt):
            if AUDIO["subs"]:
                sink(to_pcm(data), stamp)


def run_router(stop_evt, sink):
    """Sync mode: sound arrives through VB-Cable. Send it to the tablet now, and play it on the
    real speakers after AUDIO['delay_ms'], so laptop and tablet sound at the same moment."""
    import warnings
    warnings.filterwarnings("ignore")
    mic = next((m for m in soundcard.all_microphones() if "cable output" in m.name.lower()), None)
    spk = _pick_speaker()
    if mic is None:
        raise RuntimeError("VB-Cable not found")
    if spk is None:
        raise RuntimeError("no laptop speakers found")
    log("sync: playing on", spk.name)
    line = Timeline()
    AUDIO["line"] = line
    out_ms = laptop_out_ms(spk.name)
    # an 80 ms Windows buffer, kept about 50 ms full; how full it is gets measured, so it is counted exactly
    with mic.recorder(samplerate=RATE, channels=CH) as rec, \
            spk.player(samplerate=RATE, channels=CH, blocksize=int(RATE * 0.08)) as out:
        cap = getattr(out, "buffersize", 0) or int(RATE * 0.08)
        keep = max(int(RATE * 0.02), min(cap - 96, int(RATE * 0.05)))
        for data, real, stamp in paced_blocks(rec, stop_evt):
            if real:
                AUDIO["beat"] = time.time()     # the watchdog only counts real sound from VB-Cable
            if AUDIO["subs"]:
                sink(to_pcm(data), stamp)
            line.write(data, stamp)
            try:
                pad = int(out.currentpadding)
            except Exception:
                pad = keep // 2
            n = keep - pad
            if n < 48:
                continue
            heard = lclock_ms() + pad * 1000.0 / RATE + out_ms    # when the next sound we write is heard
            # 45 ms is the least the laptop needs (sound arrives in 20 ms pieces)
            play_ms = max(45.0, AUDIO["delay_ms"]) if AUDIO["subs"] else 45.0
            out.play(line.read(n, heard - play_ms))


def _audio_thread(stop_evt, mode):
    loop = LOOP
    _com_init()
    realtime_thread()
    if WINDOWS:
        try:
            import ctypes
            ctypes.windll.winmm.timeBeginPeriod(1)     # precise timing only while sound is shared
        except Exception:
            pass

    def sink(pcm, stamp):
        loop.call_soon_threadsafe(_fan_out, pcm, stamp)
    try:
        (run_router if mode == "router" else run_loopback)(stop_evt, sink)
    except Exception as e:
        import traceback
        msg = str(e) or type(e).__name__
        log(f"sound ({mode}) failed:", msg)
        log(traceback.format_exc(limit=3))
        loop.call_soon_threadsafe(lambda: asyncio.ensure_future(_audio_failed(mode, msg)))
    finally:
        if WINDOWS:
            try:
                import ctypes
                ctypes.windll.winmm.timeEndPeriod(1)
            except Exception:
                pass


def _fan_out(pcm, stamp):
    plain = stamped = None
    for s in list(AUDIO["subs"]):
        if getattr(s, "audio_ts", False):
            # 3 = sound with the laptop time it was recorded (8 bytes), for exact sync
            stamped = stamped or b"\x03" + struct.pack("<d", stamp) + pcm
            s.push_audio(stamped)
        else:
            plain = plain or b"\x02" + pcm              # 2 = sound only (older tablet app)
            s.push_audio(plain)


async def _audio_failed(mode, reason):
    if AUDIO["mode"] == mode:
        AUDIO.update(mode=None, stop=None)
    if mode == "router":
        sync_failed(reason)
        return
    for s in list(AUDIO["subs"]):
        await s.send_json({"type": "audio_state", "on": False, "reason": "Could not record laptop sound: " + reason})
    AUDIO["subs"].clear()
    emit("audio", on=False)


def sync_failed(reason):
    """Sync stopped working: switch it off and put the sound back on the real speakers."""
    CONFIG["sync"] = False
    save_state()
    AUDIO["fail"] = f"Sync stopped ({reason}), so sound is back on your laptop speakers. Turn it on to try again."
    log("sync stopped:", reason)
    emit("sync_off", reason=reason)
    _wake_sound()


def _wake_sound():
    if AUDIO["wake"]:
        AUDIO["wake"].set()


def audio_subscribe(s):
    AUDIO["subs"].add(s)
    _wake_sound()
    emit("audio", on=True)


def audio_unsubscribe(s):
    AUDIO["subs"].discard(s)
    AUDIO["lat"].pop(s, None)
    AUDIO["need"].pop(s, None)
    if not AUDIO["subs"]:
        AUDIO["D"] = 0
    _wake_sound()
    if not AUDIO["subs"]:
        emit("audio", on=False)


def sync_active():
    return AUDIO["mode"] == "router" and bool(CONFIG.get("sync"))


async def tell_tablets_sync():
    for s in list(AUDIO["subs"]):
        await s.send_json({"type": "audio_state", "on": True, "sync": sync_active(), "rate": RATE, "channels": CH,
                           "d": AUDIO["D"] or None})


async def sound_supervisor():
    """Every second: decide how laptop sound should flow, start or stop the recorder, and set
    the sync delay from what the tablets report."""
    AUDIO["wake"] = asyncio.Event()
    last_status, last_spk, was_sync = None, None, False
    setup, setup_at, spk_at, spk = (False, False), 0.0, 0.0, []
    while True:
        installed, cable_default = (False, False)
        if HAVE_AUDIO:
            busy = bool(AUDIO["subs"]) or CONFIG.get("sync") or AUDIO["mode"] == "router"
            if AUDIO["wake"].is_set() or time.time() - setup_at > (3 if busy else 10):
                setup, setup_at = await asyncio.to_thread(sound_setup), time.time()
            installed, cable_default = setup
            want_sync = bool(CONFIG.get("sync"))
            try:
                if want_sync and installed and not cable_default and not AUDIO.get("no_switch"):
                    if await asyncio.to_thread(switch_to_cable):
                        cable_default, setup_at = True, 0.0
                elif not want_sync and cable_default:
                    if await asyncio.to_thread(switch_to_speakers):
                        cable_default, setup_at = False, 0.0
            except Exception as e:
                # Windows refused the switch: fall back to the manual steps in the status line
                AUDIO["no_switch"] = True
                log("could not switch the sound output by itself:", e)
            # watchdog: VB-Cable stopped delivering sound
            if AUDIO["mode"] == "router" and time.time() - AUDIO.get("beat", time.time()) > 3:
                if AUDIO["stop"]:
                    AUDIO["stop"].set()
                AUDIO.update(mode=None, stop=None)
                sync_failed("no sound was coming through VB-Cable")
                continue
        if cable_default:
            desired = "router"          # sound goes into VB-Cable: we must play it, or the laptop is silent
        elif AUDIO["subs"] and HAVE_AUDIO:
            desired = "loopback"
        else:
            desired = None
        if desired != AUDIO["mode"]:
            if AUDIO["stop"]:
                AUDIO["stop"].set()
            AUDIO.update(mode=desired, stop=None)
            if desired:
                AUDIO["beat"] = time.time() + 2          # give the recorder a moment to start
                AUDIO["stop"] = threading.Event()
                threading.Thread(target=_audio_thread, args=(AUDIO["stop"], desired), daemon=True).start()
                log("sound:", "sync router on" if desired == "router" else "sharing on")
        if update_play_delay():
            await tell_play_delay()
        AUDIO["delay_ms"] = target_delay_ms()
        if sync_active() != was_sync:
            was_sync = sync_active()
            await tell_tablets_sync()

        # status for the laptop app
        if not HAVE_AUDIO:
            status = "Sync works in the Windows laptop app."
        elif not CONFIG.get("sync"):
            status = AUDIO.get("fail") or "Off."
        elif not installed:
            status = "Step 1: install VB-Cable (button below), then restart the laptop."
        elif not cable_default:
            status = ("Step 2: in Windows sound settings, set Output to \"CABLE Input\"." if AUDIO.get("no_switch")
                      else "Switching Windows sound to VB-Cable...")
        elif not AUDIO["subs"]:
            status = "Ready. On the tablet, tap \"Play on tablet too\"."
        elif not AUDIO["lat"] and not AUDIO["D"]:
            status = "Measuring the tablet's delay..."
        elif AUDIO["D"] and _ts_subs():
            status = f"Locked in sync: both play {AUDIO['D']} ms after the sound starts."
        else:
            status = f"In sync: laptop speakers wait {int(round(AUDIO['delay_ms'] / 10) * 10)} ms for the tablet."
        if status != last_status:
            last_status = status
            AUDIO["status"] = status
            emit("sync", text=status)
        if HAVE_AUDIO and time.time() - spk_at > 30:
            spk, spk_at = await asyncio.to_thread(list_speakers), time.time()
        if spk != last_spk:
            last_spk = spk
            emit("speakers", list=spk, current=CONFIG.get("sync_speaker") or (spk[0] if spk else ""))
        AUDIO["wake"].clear()
        try:
            await asyncio.wait_for(AUDIO["wake"].wait(), timeout=2.0)
        except asyncio.TimeoutError:
            pass


# ---------------------------------------------------------------- Bluetooth (Windows)
SERVICE_UUID = "7a1d0c4e-2b1f-4c6a-9d5e-d0c0c1ac0001"  # must match BtLink.java
_bt_keep = []  # keeps the Windows objects alive


class BtSession(Session):
    via = "Bluetooth"

    def __init__(self, sock):
        super().__init__()
        from winsdk.windows.storage.streams import (
            DataReader, DataWriter, InputStreamOptions, UnicodeEncoding)
        self.sock = sock
        self.reader = DataReader(sock.input_stream)
        self.reader.input_stream_options = InputStreamOptions.PARTIAL
        self.reader.unicode_encoding = UnicodeEncoding.UTF8
        self.writer = DataWriter(sock.output_stream)
        self.writer.unicode_encoding = UnicodeEncoding.UTF8
        self.lock = asyncio.Lock()
        self.alive = True

    async def send_json(self, obj):
        if not self.alive:
            return
        async with self.lock:
            try:
                self.writer.write_string(json.dumps(obj, ensure_ascii=True) + "\n")
                await self.writer.store_async()
            except Exception:
                self.alive = False

    async def run(self):
        log("Bluetooth: tablet connected")
        buf = ""
        try:
            while self.alive:
                n = await self.reader.load_async(1024)
                if not n:
                    break
                buf += self.reader.read_string(n)
                while "\n" in buf:
                    line, buf = buf.split("\n", 1)
                    if line.strip():
                        try:
                            await self.handle(json.loads(line))
                        except ValueError:
                            pass
        except Exception as e:
            log("Bluetooth: link dropped:", e)
        finally:
            self.alive = False
            self.stop()
            try:
                self.sock.close()
            except Exception:
                pass
            log("Bluetooth: tablet disconnected")


async def bt_serve():
    import uuid
    from winsdk.windows.devices.bluetooth.rfcomm import RfcommServiceProvider, RfcommServiceId
    from winsdk.windows.networking.sockets import StreamSocketListener, SocketProtectionLevel
    from winsdk.windows.storage.streams import DataWriter, UnicodeEncoding
    loop = asyncio.get_running_loop()
    provider = await RfcommServiceProvider.create_async(RfcommServiceId.from_uuid(uuid.UUID(SERVICE_UUID)))
    listener = StreamSocketListener()

    def on_conn(_sender, args):
        sock = args.socket
        loop.call_soon_threadsafe(lambda: asyncio.ensure_future(BtSession(sock).run()))

    token = listener.add_connection_received(on_conn)
    await listener.bind_service_name_async(
        provider.service_id.as_string(), SocketProtectionLevel.BLUETOOTH_ENCRYPTION_ALLOW_NULL_AUTHENTICATION)
    name = "Dock companion"
    w = DataWriter()
    w.unicode_encoding = UnicodeEncoding.UTF8
    w.write_byte(0x25)
    w.write_byte(len(name))
    w.write_string(name)
    provider.sdp_raw_attributes.insert(0x100, w.detach_buffer())
    provider.start_advertising(listener)
    _bt_keep.extend([provider, listener, token])
    log("Bluetooth: ready")
    emit("bt", on=True)


# ---------------------------------------------------------------- USB: set up the cable link by itself
ADB_ZIP = "https://dl.google.com/android/repository/platform-tools-latest-windows.zip"


def find_adb():
    exe = "adb.exe" if WINDOWS else "adb"
    local = APP_DIR / "platform-tools" / exe
    if local.exists():
        return str(local)
    return shutil.which("adb")


def download_adb():
    """One-time download of Google's USB helper (adb) into the app's own folder."""
    import urllib.request
    import zipfile
    APP_DIR.mkdir(parents=True, exist_ok=True)
    tmp = APP_DIR / "platform-tools.zip"
    urllib.request.urlretrieve(ADB_ZIP, tmp)
    with zipfile.ZipFile(tmp) as z:
        z.extractall(APP_DIR)
    tmp.unlink(missing_ok=True)
    return find_adb()


def run_adb(adb, *args):
    r = subprocess.run([adb, *args], capture_output=True, text=True, timeout=15, creationflags=NO_WINDOW)
    return r.stdout


async def adb_loop():
    adb = find_adb()
    if not adb and WINDOWS:
        emit("usb", text="Getting the USB helper (one time)...")
        try:
            adb = await asyncio.to_thread(download_adb)
        except Exception as e:
            log("USB helper download failed:", e)
    if not adb:
        emit("usb", text="USB not available. Use Wi-Fi or Bluetooth.")
        return
    ready = set()
    while True:
        try:
            out = await asyncio.to_thread(run_adb, adb, "devices")
            devs = [l.split("\t") for l in out.splitlines()[1:] if "\t" in l]
            if not devs:
                ready.clear()
                emit("usb", text="Plug in the tablet with a USB cable (USB debugging on)")
            for serial, state in devs:
                if state == "unauthorized":
                    emit("usb", text="On the tablet, tap Allow for USB debugging")
                elif state == "device" and serial not in ready:
                    await asyncio.to_thread(run_adb, adb, "-s", serial, "reverse", "tcp:%d" % PORT, "tcp:%d" % PORT)
                    ready.add(serial)
                    emit("usb", text="Tablet on USB: ready")
                    log("USB: tablet ready", serial)
            for gone in ready - {d[0] for d in devs}:
                ready.discard(gone)
        except Exception as e:
            emit("usb", text="USB check failed: " + str(e)[:80])
        await asyncio.sleep(5)


def wifi_address():
    import socket
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))   # no data is sent; this only picks the Wi-Fi interface
        ip = s.getsockname()[0]
        s.close()
        return f"{ip}:{PORT}"
    except Exception:
        return ""


# ---------------------------------------------------------------- laptop stats
try:
    import psutil
    psutil.cpu_percent(None)  # first call starts the measurement
except ImportError:
    psutil = None


def read_stats():
    out = {"type": "stats", "cpu": psutil.cpu_percent(None), "ram": psutil.virtual_memory().percent,
           "bat": None, "charging": False}
    try:
        b = psutil.sensors_battery()
        if b:
            out["bat"], out["charging"] = b.percent, bool(b.power_plugged)
    except Exception:
        pass
    return out


async def screens_loop():
    """Tells the app (and tablets) when a screen is added or removed, e.g. after installing a virtual display."""
    last = None
    while True:
        try:
            mons = await asyncio.to_thread(list_monitors) if HAVE_SCREEN else []
            n = max(1, len(mons) - 1)
            if n != last:
                last = n
                emit("screens", count=n)
                for s in list(SESSIONS):
                    if s.can_screen:
                        await s.send_json({"type": "monitors", "list": mons})
        except Exception as e:
            log("screen check failed:", e)
        await asyncio.sleep(5)


async def stats_loop():
    while True:
        if SESSIONS and CONFIG["stats"]:
            try:
                msg = await asyncio.to_thread(read_stats)
                for s in list(SESSIONS):
                    await s.send_json(msg)
            except Exception as e:
                log("stats failed:", e)
        await asyncio.sleep(2)


# ---------------------------------------------------------------- background loops
async def music_loop():
    was_on = True
    while True:
        if not SESSIONS:                 # nobody to tell: don't ask Windows every second (saves battery)
            await asyncio.sleep(2)
            continue
        if CONFIG["music"]:
            try:
                st = await get_state()
            except Exception as e:
                log("music read failed:", e)
                st = None
            msg = {"type": "now_playing", **(st or {"title": "", "playing": False})}
            was_on = True
        else:
            msg = {"type": "now_playing", "title": "", "playing": False} if was_on else None
            was_on = False
        if msg and SESSIONS:
            for s in list(SESSIONS):
                # the cover goes once per song to each tablet, before the song info that points to it
                if msg.get("art") and getattr(s, "art_sent", None) != msg["art"] and ART["key"] == msg["art"]:
                    await s.send_json({"type": "art", "key": msg["art"], "src": ART["data"]})
                    s.art_sent = msg["art"]
                await s.send_json(msg)
        await asyncio.sleep(1)


async def weather_loop():
    place, place_city, next_at = None, None, 0
    while True:
        city = (CONFIG.get("city") or "").strip()
        if CONFIG["weather"] and (time.time() >= next_at or city != place_city):
            try:
                if place is None or city != place_city:
                    place, place_city = await asyncio.to_thread(find_place, city), city
                if place:
                    w = await asyncio.to_thread(get_weather, place)
                    await broadcast(w)
                    emit("weather", text=f"{w['city']} {round(w['temp'])}° {w['text']}")
                next_at = time.time() + (15 * 60 if place else 60)
            except Exception as e:
                log("weather failed (will retry):", e)
                place_city, next_at = city, time.time() + 60
        await asyncio.sleep(2)


_notif_started = False


def ensure_notifications():
    """Starts reading Windows notifications; Windows asks for access the first time."""
    global _notif_started
    if _notif_started or not WINDOWS or LOOP is None:
        return
    _notif_started = True
    LOOP.call_soon_threadsafe(lambda: asyncio.ensure_future(notif_loop()))


async def notif_loop():
    try:
        read = await win_notifications_reader()
    except Exception as e:
        log("notifications: not available on this PC:", e)
        emit("notif", status="unavailable")
        return
    if read is None:
        emit("notif", status="denied")
        return
    emit("notif", status="on")
    last = None
    while True:
        if not SESSIONS:
            last = None
            await asyncio.sleep(5)
            continue
        try:
            items = await read() if CONFIG["notifications"] else []
            if items != last:
                last = items
                await broadcast({"type": "notifications", "list": items})
        except Exception as e:
            log("notifications read failed:", e)
        await asyncio.sleep(3)


# ---------------------------------------------------------------- pairing by "Allow" on the laptop
APPROVALS = {"enabled": False, "pending": {}}   # enabled by the window app (it shows the Allow popup)


async def approve(rid, ok):
    s = APPROVALS["pending"].pop(rid, None)
    if s is None:
        return
    s.pending = None
    if not ok:
        await s.send_json({"type": "pair_failed", "reason": "The laptop said no."})
        return
    tok = secrets.token_urlsafe(24)
    STATE["paired"][tok] = {"name": s.name, "added": int(time.time())}
    save_state()
    log(f"paired with {s.name} (allowed on the laptop)")
    await s.accept(tok, new=True)
    ensure_notifications()
    emit("paired_list")


# ---------------------------------------------------------------- Wi-Fi discovery: tablets ask "any Dock here?"
DISCOVERY_PORT = 8766


class _Discovery(asyncio.DatagramProtocol):
    def connection_made(self, transport):
        self.t = transport

    def datagram_received(self, data, addr):
        if not data.startswith(b"DOCK?"):
            return
        reply = {"dock": 1, "name": platform.node() or "Laptop", "port": PORT, "id": STATE.get("id", ""),
                 "paired": len(STATE["paired"])}
        try:
            self.t.sendto(json.dumps(reply).encode(), addr)
        except Exception:
            pass


async def start_discovery():
    loop = asyncio.get_running_loop()
    try:
        await loop.create_datagram_endpoint(_Discovery, local_addr=("0.0.0.0", DISCOVERY_PORT), allow_broadcast=True)
        log(f"Wi-Fi discovery on (UDP {DISCOVERY_PORT})")
    except Exception as e:
        log("Wi-Fi discovery could not start:", e)


# ---------------------------------------------------------------- extended screen: install the virtual screen driver
VDD_ID = "VirtualDrivers.Virtual-Display-Driver"
VDD_RELEASES = "https://github.com/VirtualDrivers/Virtual-Display-Driver/releases"


def install_vdd():
    """Installs Virtual Display Driver with winget, as administrator (Windows shows its permission
    prompt once). Waits until it is done. Returns (ok, reason)."""
    if not WINDOWS:
        return False, "only on Windows"
    if not shutil.which("winget"):
        return False, "winget is not on this PC"
    import ctypes
    from ctypes import wintypes

    class SHELLEXECUTEINFO(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("fMask", ctypes.c_ulong), ("hwnd", wintypes.HWND),
                    ("lpVerb", wintypes.LPCWSTR), ("lpFile", wintypes.LPCWSTR), ("lpParameters", wintypes.LPCWSTR),
                    ("lpDirectory", wintypes.LPCWSTR), ("nShow", ctypes.c_int), ("hInstApp", wintypes.HINSTANCE),
                    ("lpIDList", ctypes.c_void_p), ("lpClass", wintypes.LPCWSTR), ("hkeyClass", wintypes.HKEY),
                    ("dwHotKey", wintypes.DWORD), ("hIconOrMonitor", wintypes.HANDLE), ("hProcess", wintypes.HANDLE)]

    cmd = (f"winget install --id={VDD_ID} -e --silent --accept-package-agreements "
           f"--accept-source-agreements; exit $LASTEXITCODE")
    sei = SHELLEXECUTEINFO()
    sei.cbSize = ctypes.sizeof(sei)
    sei.fMask = 0x40                       # keep a handle to the process so we can wait for it
    sei.lpVerb = "runas"                   # run as administrator: Windows asks the person once
    sei.lpFile = "powershell.exe"
    sei.lpParameters = f'-NoProfile -ExecutionPolicy Bypass -Command "{cmd}"'
    sei.nShow = 0                          # no console window
    if not ctypes.windll.shell32.ShellExecuteExW(ctypes.byref(sei)):
        err = ctypes.windll.kernel32.GetLastError()
        return False, "cancelled" if err == 1223 else f"could not start the installer ({err})"
    ctypes.windll.kernel32.WaitForSingleObject(sei.hProcess, 15 * 60 * 1000)
    code = wintypes.DWORD()
    ctypes.windll.kernel32.GetExitCodeProcess(sei.hProcess, ctypes.byref(code))
    ctypes.windll.kernel32.CloseHandle(sei.hProcess)
    c = ctypes.c_int32(code.value).value
    if c == 0:
        return True, "installed"
    if c in (-1978335189, -1978335135):    # winget: already installed / nothing newer
        return True, "already installed"
    return False, f"the installer stopped (code {c})"


async def _extend_status(state):
    for s in list(SESSIONS):
        if s.can_screen:
            await s.send_json({"type": "extend_setup", "state": state})


def extend_status(state):
    """Tells the tablet how the setup on the laptop is going."""
    call(_extend_status, state)


def screen_count():
    return max(1, len(list_monitors()) - 1)


# ---------------------------------------------------------------- calls from the window app (any thread)
def call(fn, *args):
    if LOOP:
        LOOP.call_soon_threadsafe(lambda: asyncio.ensure_future(fn(*args)) if asyncio.iscoroutinefunction(fn) else fn(*args))


async def forget_device(token):
    STATE["paired"].pop(token, None)
    save_state()
    for s in list(SESSIONS) + list(AUDIO["subs"]):
        if s.token == token:
            await s.kick()
    emit("paired_list")


def set_feature(key, value):
    CONFIG[key] = value
    save_state()
    if key == "sync" and value:
        AUDIO["fail"] = ""
        AUDIO["no_switch"] = False
    if key in ("sync", "sync_speaker", "sync_adjust") and LOOP:
        if key == "sync_speaker" and AUDIO["mode"] == "router" and AUDIO["stop"]:
            AUDIO["stop"].set()                         # restart the router on the new speakers
            AUDIO.update(mode=None, stop=None)
        LOOP.call_soon_threadsafe(_wake_sound)
    if key == "audio" and not value:
        for s in list(AUDIO["subs"]):
            call(s.set_audio, False)


# ---------------------------------------------------------------- start
async def serve():
    global LOOP
    LOOP = asyncio.get_running_loop()
    load_state()
    no_power_throttling()
    async with websockets.serve(ws_handler, "0.0.0.0", PORT, max_size=2 ** 20, compression=None,
                                write_limit=2 ** 20):
        emit("running", port=PORT, code=STATE["code"], wifi=wifi_address())
        log(f"Dock companion running on port {PORT} ({SYSTEM}).")
        tasks = [asyncio.create_task(screens_loop())] + [asyncio.create_task(music_loop()), asyncio.create_task(weather_loop()),
                 asyncio.create_task(adb_loop()), asyncio.create_task(sound_supervisor())]
        if psutil:
            tasks.append(asyncio.create_task(stats_loop()))
        await start_discovery()
        if STATE["paired"]:
            ensure_notifications()
        if WINDOWS and CONFIG["bluetooth"]:
            try:
                await bt_serve()
            except Exception as e:
                log("Bluetooth: could not start (is Bluetooth on?):", e)
                emit("bt", on=False)
        else:
            emit("bt", on=False)
        await asyncio.Future()


import atexit
atexit.register(restore_speakers_now)


def main():
    import argparse
    ap = argparse.ArgumentParser(description="Dock companion (terminal version; most people use the Dock Companion app)")
    ap.add_argument("--city", help="weather city, for example Delhi (default: found automatically)")
    ap.add_argument("--no-bluetooth", action="store_true")
    ap.add_argument("--no-weather", action="store_true")
    ap.add_argument("--new-code", action="store_true", help="make a new pairing code")
    args = ap.parse_args()
    load_state()
    if args.city is not None:
        CONFIG["city"] = args.city
    if args.no_bluetooth:
        CONFIG["bluetooth"] = False
    if args.no_weather:
        CONFIG["weather"] = False
    if args.new_code:
        STATE["code"] = new_code()
    save_state()
    print("=" * 46)
    print(f"  Pairing code:  {STATE['code']}")
    print("  Type it in Dock on your tablet.")
    print("=" * 46)

    def show(kind, data):
        if kind == "log":
            print(data.get("text", ""))
        elif kind in ("usb", "weather"):
            print(f"{kind}: {data.get('text')}")
        elif kind == "tablets":
            print("tablets connected:", ", ".join(f"{t['name']} ({t['via']})" for t in data["list"]) or "none")
    global ON_EVENT
    ON_EVENT = show
    try:
        asyncio.run(serve())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
