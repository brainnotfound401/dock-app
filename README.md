# Dock

**Most people:** download the tablet app (`dock.apk`) and the laptop app (`DockCompanion.exe`) from the
download site, open both, and type the pairing code from the laptop into the tablet. No terminal needed.
The laptop app sets up the USB link by itself (it downloads Google's adb helper once into
`%APPDATA%\DockCompanion`). Everything below is for developers.

Tablet dock app: LED clock, photo slideshow, notifications, and laptop music control.

```
web/         the app itself (HTML, CSS, JS). Also works as an installable web app.
android/     Android wrapper (WebView + notification access). Builds dock.apk.
companion/   laptop app: companion.py (core, also runs in a terminal) + dock_app.py (the window app, built into DockCompanion.exe).
site/        the download page.
.github/     workflow: builds the APK and publishes the site on GitHub Pages.
```

## Timers page (swipe left)

Swipe left on the dock (or tap the second dot at the bottom) for **Timer**, **Stopwatch**, **Alarm** and **Focus** (work blocks with short and long breaks). Swipe right to go back. A running timer, focus block, stopwatch or the next alarm shows as a small chip in the top bar, and the page goes back to the clock by itself after 3 minutes untouched.

In the Android app, alarms and timers ring even when Dock is closed, the tablet is locked or it restarted. Allow notifications when Android asks, so the alarm screen can show. In a browser, they only ring while the page is open.

## Get the APK and the download website (no installs on your computer)

1. Create a new GitHub repository and push this folder to its `main` branch.
2. In the repository go to **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Open the **Actions** tab. The workflow "Build APK and publish download site" runs by itself
   (or press **Run workflow**). It takes about 5 minutes.
4. Your site is at `https://<your-username>.github.io/<repo-name>/`.
   The APK is at `.../dock.apk`.

## Build locally instead

Install Android Studio (or the Android SDK, Java 17 and Gradle 8.9), then:

```
cd android
gradle assembleDebug
```

The APK is `android/app/build/outputs/apk/debug/app-debug.apk`.

## Laptop companion

See the header of `companion/companion.py`.

## Extend your laptop screen to the tablet

Dock streams a laptop screen to the tablet and sends your touches and mouse back.
To get a real *extra* screen (not just a copy), your laptop first needs a second, virtual monitor:

- **Windows**: install the free, open-source **Virtual Display Driver**
  (github.com/VirtualDrivers/Virtual-Display-Driver). Then open
  Settings > System > Display, pick the new screen, choose **Extend these displays**,
  drag it where the tablet sits, and set a resolution close to your tablet (for example 1920x1200).
- **Mac**: **BetterDisplay** (free version) can create a virtual screen. Then arrange it in
  System Settings > Displays.
- **Linux**: depends on your graphics driver. With Intel graphics on X11 you can often use
  `xrandr` with a VIRTUAL output; otherwise look at the `evdi` driver.

Then:

1. `pip install websockets mss pillow pynput` and run `python companion.py`.
   It lists the screens it found. The virtual one is usually the last.
2. Cable in, `adb reverse tcp:8765 tcp:8765`.
3. In Dock tap **Extend screen** (top bar). It opens the last screen automatically.
   Use the number buttons at the top to switch screens, **Smooth** (up to 60 fps) or **Sharp** (clearer, up to 30 fps).

Controls on the tablet:

| Do this on the tablet         | Laptop does        |
|-------------------------------|--------------------|
| Tap                           | Left click         |
| Drag                          | Click and drag     |
| Press and hold                | Right click        |
| Two fingers up/down           | Scroll             |
| Mouse plugged into tablet     | Moves the pointer, right click and wheel work |

Your laptop's own mouse and keyboard work on the extended screen as normal, and the pointer is shown on the tablet.
Untick **Touch** to only watch. With no virtual display, Extend shows your main screen (mirror).

## Bluetooth (Windows): music, weather and notifications without a cable

1. On the laptop: `pip install websockets winsdk psutil` (plus `mss pillow pynput` for the screen), then `python companion.py`.
   It prints `Bluetooth: ready`. Add `--city Delhi` to choose the weather city yourself.
2. Pair the tablet and the laptop once (Windows Settings > Bluetooth & devices > Add device).
3. In Dock tap **Bluetooth**, open the menu, and pick your laptop under **Bluetooth laptop**.
   Android asks for Bluetooth permission the first time; allow it.
4. Song, play/pause/next/previous, weather and laptop notifications now come over Bluetooth.
   It reconnects by itself every 5 seconds if the link drops.

Laptop notifications: Windows asks once to let Python read notifications. If it does not, turn it on in
Settings > Privacy & security > Notifications. Tablet notifications still come from Android
(Menu > Notification access). The panel shows both, with a small laptop or tablet badge.

Extend screen needs USB or Wi-Fi. Bluetooth is too slow for video.

## Sync sound (laptop and tablet play together)

Windows can't delay other apps' sound, so sync uses the free VB-Cable virtual audio device:
Windows output -> VB-Cable -> Dock Companion -> (now) tablet and (after a measured delay) the real laptop speakers.
Every 20 ms piece of sound is stamped with the laptop's clock. The tablet learns the difference between its clock
and the laptop's from quick pings, and tells the laptop how much delay it needs (its worst recent Wi-Fi lateness plus
its speaker delay). The laptop picks one fixed delay D, and both play each moment at exactly "recorded + D". Each side
steers by the clock (playing up to 0.6% faster or slower, which you can't hear), so neither can drift: not with
changing Wi-Fi, and not because VB-Cable and the real speakers run on slightly different clocks. D grows at once when
Wi-Fi gets worse and shrinks after 30 calm seconds. A slider in the app fine-tunes the laptop by up to 400 ms
(useful for Bluetooth speakers, whose delay Windows can't report).
The app switches the Windows output to VB-Cable when sync is turned on, and back to the real speakers when sync is
turned off, when sync stops working (a recording error, or no sound from VB-Cable for 3 seconds), and when the app quits.
If the app is killed while on VB-Cable, it switches back at the next start. No administrator rights are needed.

## Website

`site/index.html` is the product page: a scroll story through one day with Dock. `site/setup.html` is the full setup guide.
The moving background is PatternWaves from React Bits (reactbits.dev), turned into plain JavaScript in `site/patternwaves.js`,
using ogl (public domain) bundled as `site/vendor/ogl.mjs`. Check the React Bits licence before selling, and keep the credit in the footer.
The screenshots in `site/img` are real Dock screens with made-up demo content (song, names, photos).
