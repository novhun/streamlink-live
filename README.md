<p align="center">
  <img src="logo.webp" alt="StreamLink Live" width="220" />
</p>

# StreamLink Live

A desktop studio for live streaming and screen recording. Up to four phones join as Wi-Fi cameras from their browser, with nothing to install, and network cameras join by their address.

## What you need

- macOS 13 or later (14.2 or later to capture the computer's own sound), or Windows 10 or later
- [Node.js](https://nodejs.org) 22.12 or later
- [Python](https://www.python.org/downloads/) 3.10 or later

FFmpeg comes with the setup.

## Run it

### macOS

```sh
cd ~/Desktop/streamlink-live
npm run setup
npm run dev
```

macOS asks for permissions the first time:

| Permission | Used for |
| --- | --- |
| Microphone, Camera | The mixer's microphone, and local webcams |
| Screen & System Audio Recording | Display and window capture, and desktop audio |
| Local Network | The phone's camera |

When you start the app from a terminal, macOS gives the permission to the **terminal app**. After you allow screen recording, quit the terminal and open it again.

If the firewall is on (System Settings > Network > Firewall), allow incoming connections for Python.

### Windows

In PowerShell:

```powershell
cd streamlink-live
npm run setup
npm run dev
```

When Windows Firewall asks about Python, allow **private networks**. If the phone can't connect, check that Windows lists your Wi-Fi as a private network.

## Connect a phone camera

1. Put the phone on the same Wi-Fi as the computer. Guest networks often block devices from each other.
2. Scan the QR code in the **Wi-Fi Camera** panel with the phone's camera app, and open the link in Safari or Chrome.
3. The browser warns about the certificate, because it comes from your computer and not from a public company.
   - **Safari:** Show Details, then visit this website.
   - **Chrome:** Advanced, then Proceed.
4. Tap **Start camera** and allow the camera and microphone.

The QR code contains a 6-digit pairing code. If you type the address by hand, the page asks for it. Up to four phones can be connected at once.

Each phone gets a camera number, from 1 to 4, in the order that they connect, and keeps it when it reconnects. To show another phone in a scene, add another **Wi-Fi Camera (Phone)** source and choose its number. All phones share the **Wi-Fi Camera Audio** channel in the mixer. **Wi-Fi Camera > New pairing code** makes the old code useless.

### Remove the certificate warning (optional)

The app creates its own certificate authority on your computer. It is limited to private network addresses, so it can't be used for websites. Once the phone trusts it, the warning is gone, also after your computer's address changes.

**iPhone and iPad**

1. In Safari, open `https://<computer's address>:8443/ca.crt`, or tap **Install the certificate** on the camera page. Allow the download.
2. Settings > General > VPN & Device Management > StreamLink Live > **Install**.
3. Settings > General > About > Certificate Trust Settings > turn on **StreamLink Live**.

**Android**

1. In Chrome, open the same address and download the file.
2. In Settings, search for **CA certificate**, then choose **Install anyway** and select `streamlink-live-ca.crt`. The menu's place differs between phone makers.

To undo this, remove the profile (iPhone) or the user certificate (Android).

## Connect a network camera

Choose **Add network camera** in the Wi-Fi Camera panel. There are two ways to connect one:

- **Search** finds cameras with ONVIF on your network. If the camera has a login, enter it first. Then select the camera.
- **By address:** choose the camera type and enter its IP address, or paste the full stream address. The camera's app or your router shows the IP address.

| Camera | Address | Note |
| --- | --- | --- |
| TP-Link Tapo | `rtsp://IP:554/stream1` (smaller: `stream2`) | Create a camera account in the Tapo app first |
| Reolink | `rtsp://IP:554/Preview_01_main` (smaller: `Preview_01_sub`) | Turn on RTSP in the camera's network settings |
| Hikvision | `rtsp://IP:554/Streaming/Channels/101` (smaller: `102`) | |
| Dahua | `rtsp://IP:554/cam/realmonitor?channel=1&subtype=0` (smaller: `subtype=1`) | |
| EZVIZ | `rtsp://IP:554/ch1/main` | Some models only |
| "IP Webcam" app on Android | `http://IP:8080/video` | |

Addresses differ between models. If one doesn't work, look for "RTSP" in the camera's manual.

- The camera must offer RTSP, ONVIF, MJPEG, HLS, RTMP or SRT. Cameras that only work through their maker's cloud app can't connect.
- The picture is shown without the camera's sound.
- If the camera drops out, the app reconnects by itself.

## See all scenes at once

Press **Multiview** below the picture, or Ctrl/Cmd+Shift+M. Every scene is shown live. Red marks the scene that is on air, and green marks the preview in studio mode.

- Click a scene, or press its number (1 to 9), to go to it.
- In studio mode, a click puts the scene in the preview, and a double-click puts it on air.

## Stream and record

- **Stream:** Settings > Stream. Choose the service and paste your stream key. YouTube and Facebook addresses are filled in. TikTok gives each account its own address, so copy it from TikTok.
- **Record:** Settings > Recording. Choose MKV if a crash or power cut must not cost you the recording.
- **SRT:** the FFmpeg that comes with the setup has SRT on Windows but not on macOS. On macOS, install an FFmpeg build that includes SRT so that `ffmpeg` is on your `PATH`. The app then uses that build for SRT.
- **Virtual camera:** the operating system needs a camera driver, and the app uses the one from [OBS Studio](https://obsproject.com). Install OBS (30 or later on macOS), start its virtual camera once, stop it, and close OBS.
- **Desktop audio:** if system sound can't be captured, choose another input in Settings > Audio, such as a loopback device like BlackHole.

## Where things are saved

| | macOS | Windows |
| --- | --- | --- |
| Config, certificates, images | `~/Library/Application Support/StreamLink Live` | `%APPDATA%\StreamLink Live` |
| Recordings, unless changed | `~/Movies/StreamLink Live` | `%USERPROFILE%\Videos\StreamLink Live` |

`config.json` holds your scenes, mixer and settings. It also holds your **stream key** and network camera passwords as plain text, so don't share that file.

## Build an installer

Run this on the system that you build for:

```sh
npm run dist
```

It bundles FFmpeg and the backend, then writes a `.dmg` or `.exe` installer to `apps/desktop/release`. The result isn't signed. To give it to others, sign it with your own Apple or Windows certificate ([guide](https://www.electron.build/code-signing)). The bundled FFmpeg is under the GPL, which has terms for sharing it.

## How it works

```
streamlink-live/
├── apps/
│   ├── desktop/                 Electron + React + TypeScript
│   │   ├── electron/            Main process, preload bridge, backend launcher
│   │   ├── src/components/      SceneList, SourceList, Canvas, AudioMixer, WifiCamCard, ...
│   │   ├── src/hooks/           useWebRTC, useAudioMeter, useTelemetry, ...
│   │   ├── src/lib/             Compositor, audio engine, media sources, outputs
│   │   └── src/store/           Zustand: saved studio state, and live state
│   └── backend/                 FastAPI
│       ├── main.py              LAN server (HTTPS) and control server (localhost)
│       ├── signaling.py         WebRTC signaling
│       ├── ip_camera.py         Reads network cameras with FFmpeg
│       ├── onvif.py             Finds network cameras
│       ├── ffmpeg_ctrl.py       Encoder detection, record, stream, statistics
│       ├── virtual_cam.py       Virtual camera
│       ├── cert_gen.py          Local certificates
│       └── static/cam.html      The phone's camera page
└── scripts/                     Setup, FFmpeg and backend bundling
```

1. The desktop app draws the scene on a 1920 × 1080 canvas and mixes sound at 48 kHz with Web Audio.
2. It sends the result to the backend over a local WebSocket as a high-bitrate stream.
3. FFmpeg encodes that with the best encoder that works on the computer: VideoToolbox on macOS, NVENC or AMF on Windows, otherwise x264.
4. Each phone's video goes to the desktop app directly over WebRTC. No STUN, TURN or internet connection is used.
5. FFmpeg reads network cameras, and the backend passes their newest frame to the desktop app.

Only the phone page and its signaling are open to your network, on port 8443 (or the next free port). Everything that controls the studio listens on `127.0.0.1`, and needs a secret that changes on each start.

## Develop

```sh
npm run typecheck
npm test
```

Set `STREAMLINK_LOG=debug` to see FFmpeg's log in the terminal.
