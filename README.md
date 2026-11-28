# Solar System 3D

An accurate, fast, interactive 3D model of the Solar System: the planets, the important moons and the dwarf planets, with Hindu (Sanskrit) names shown as secondary labels.

Built with TypeScript, Three.js (WebGL) and astronomy-engine. A small zero-dependency Node server serves the app and proxies NASA JPL Horizons.

## Run

```bash
npm install
npm run serve      # builds, then serves on http://0.0.0.0:5501
```

`npm start` serves an existing build. Set `PORT=` to use another port.

## Features

- **Current positions by default.** The simulation runs in real time from "now".
- **Time travel.**
  - Play, pause or reverse, at speeds from real time to 100 years/s.
  - Step by a minute, hour, day, week, month or year.
  - Type an exact date and time, in local time or UTC.
  - Drag the scrubber (±1 hour … ±1000 years) to sweep through time.
- **Camera modes.**
  - **Orbit:** free 360° trackball rotation, pan and zoom around any body. A "keep ecliptic up" option is in Settings.
  - **Free fly:** move with WASD, R/F for up/down, Q/E to roll, and drag to look around. Speed adapts to the distance from the nearest surface.
  - **View from…:** see the sky from any planet or moon.
    - You can stand at its centre or at a latitude/longitude on its surface (with a real horizon), or use your geolocation.
    - The view can track a target. The field of view zooms down to arc-minutes, like a telescope.
- **Accuracy**, switchable in Settings:
  - **Analytic (offline):**
    - VSOP87 for the planets and Pluto, ELP for the Moon, L1.2 for the Galilean moons.
    - All other moons use a model fitted to 200 years of JPL Horizons data (1900–2100). Most are within about 0.2°.
    - The dwarf planets use JPL SBDB orbital elements.
  - **NASA JPL Horizons (online):** DE441 and satellite ephemerides, streamed and cached by the local server and interpolated with Hermite splines. The analytic model fills in while data loads.
- **Real lighting.**
  - Eclipse shadows with umbra and penumbra (try 2027-08-02 10:07 UTC).
  - Saturn's ring shadows, and Saturn's shadow on its rings.
  - Earth's night lights and clouds, plus atmosphere glow.
- **Scale.** True 1:1, or enhanced: each planet is enlarged together with its moon system, so proportions inside a system stay true.
- **Sky.**
  - The 5,000 brightest stars at their real positions and colours.
  - A Milky Way correctly aligned in galactic coordinates.
  - Constellation lines, a sidereal zodiac (Rashi) ring and an ecliptic grid.
- **Jyotish panel.** For the Navagrahas: sidereal Rashi, longitude, Nakshatra/pada and retrograde (℞) flags. It also shows Rahu and Ketu, the Tithi and Paksha, the Vara, and the Lahiri ayanamsa.
- **Info panel.** Distances, light time, RA/Dec, ecliptic coordinates, Rashi/Nakshatra, illuminated fraction, orbital speed, and the position source.
- **Shareable URLs.** The URL hash stores the time, focus body and camera mode.

Press **H** in the app for all keyboard and mouse controls.

## Data & credits

- Planet textures: Solar System Scope (CC BY 4.0).
- Star catalogue and constellation lines: d3-celestial (BSD).
- Ephemerides: NASA JPL Horizons, JPL satellite mean elements and SBDB.
- `scripts/fitmoons.ts` regenerates `public/data/moonfit.json` from Horizons.
- `scripts/compare.ts` validates the analytic positions against Horizons. It expects a server on port 5599: `PORT=5599 node server.mjs`.
