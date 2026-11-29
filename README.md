# Solar System 3D

An accurate, fast, interactive 3D model of the Solar System: the planets, the important moons and the dwarf planets, with Hindu (Sanskrit) names shown as secondary labels.

Built with TypeScript, Three.js (WebGL) and astronomy-engine. A small zero-dependency Node server serves the app and proxies NASA JPL Horizons.

## Run

```bash
npm install
npm run serve      # builds, then serves on http://0.0.0.0:5501
```

`npm start` serves an existing build. Set `PORT=` to use another port.

### Docker / production

```bash
docker compose up -d                  # builds the image and serves http://<host>:5501
docker compose --profile tls up -d    # adds Caddy with automatic HTTPS for DOMAIN=… (needed for VR)
```

- The image is multi-stage and multi-arch (`linux/amd64`, optional `linux/arm64`). It runs as a non-root user on a read-only filesystem, with a `/healthz` health check.
- JPL Horizons responses are cached in the `horizons-cache` volume, so they survive upgrades.
- To run the image published by CI instead of building locally, copy `.env.example` to `.env` and set `PLANETS_IMAGE=ghcr.io/<owner>/<repo>:latest`. Then run `docker compose pull && docker compose up -d`.

### GitHub Actions (`.github/workflows/ci-cd.yml`)

- **Build:** every push and pull request type-checks, builds, smoke-tests the server and uploads `dist/` as an artifact.
- **Image:** pushes to `main` and `v*` tags publish `ghcr.io/<owner>/<repo>` with these tags: `latest`, branch, `sha-…`, and semver.
- **ARM:** `linux/arm64` is built when any of these is true:
  - you tick **arm64** on a manual run (*Run workflow*);
  - the build is for a `v*` tag;
  - the repository variable `BUILD_ARM64=true` is set.
- **Deploy:** optional, using `docker compose` over SSH. It runs on pushes to `main` when the variable `DEPLOY_ENABLED=true` is set, or on a manual run with **deploy** ticked.
  - Required secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`.
  - Optional secrets: `DEPLOY_PORT`, `DEPLOY_KNOWN_HOSTS`.
  - Optional variables: `DEPLOY_PATH` (default `/opt/planets`), and `COMPOSE_PROFILES=tls` to also run Caddy.
  - The job copies `docker-compose.yml` and pulls the exact `sha-…` image. It then restarts the stack and waits until it is healthy.
  - Set this up in the `production` environment.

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
- **VR mode (WebXR).** Works with Meta Quest 3/3S/Pro, Pico and other WebXR headsets: open the app over **https** in the headset browser and press **VR**.
  - **360° view.** You get the full sky, and the horizon always stays level (the ecliptic, or the local horizon on a surface).
  - **Panels stay out of the way.**
    - The time and mode menu sits low in your view: look down to use it.
    - Info and body-list panels sit to the sides and only follow you when you turn far away.
    - Panels you are not looking at fade back.
  - **Comfort.**
    - Selecting a far body fades briefly instead of flying there.
    - Turning uses 30° snap turns.
    - A tunnel vignette appears during stick or drag motion (switch it off with **Comfort**).
    - During fast time-lapses on a planet's surface, the sky is held steady rather than spinning around you.
  - **Controllers.**
    - Point and pull the trigger to select a body; tap twice (or press A/X) to go there.
    - Trigger or grip and drag to grab and turn the view.
    - Left stick orbits and zooms (in Free fly it moves you).
    - Right stick snap-turns (← →) and changes time speed (↑ ↓).
    - B/Y hides the menu. Clicking the right stick plays or pauses; clicking the left stick re-centres the panels.
  - **Hand tracking.** Pinch to select or press buttons. Pinch and drag to turn the view. Pinch with both hands and pull apart to zoom.
- **Surface view without the ground.** "View from… on surface" no longer draws the nearby ground, which would block the lower half of the sky. A horizon ring with N/E/S/W marks shows where the horizon is.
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
