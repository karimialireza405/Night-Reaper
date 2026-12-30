# Night Reaper — Inferno Update

[Download Night-Reaper.html](https://github.com/karimialireza405/Night-Reaper/releases/download/v0.2.0/Night-Reaper.html) · v0.2.0 · Open offline in a WebGL 2 browser.

An original Three.js aerial arcade game. Fly an automated orbit over a fictional desert valley while controlling the optics and weapons. The first shot starts **Operation Dust Veil**. Destroy four diamond-marked sites and twenty tanks in four minutes, or continue in free play after the round.

The development build expands the valley into five regions. Open MAP with Tab and click a sector to move between the command post, quarry, solar field, airstrip and evaporation ponds. The three cannons have a short launch delay and individually animated arcs. The download above remains the original v0.2.0 release. To play these changes, use the latest Check game artifact for this branch or build the HTML locally.

![Dust Veil in white-hot vision](docs/inferno/v0.2.0/whot.png)

## بازی

برای اجرا، فایل **Night-Reaper.html** را از [بخش نسخه‌ها](https://github.com/karimialireza405/Night-Reaper/releases) دانلود کن و با مرورگری که WebGL 2 دارد باز کن. همهٔ مدل‌ها، صداها و فونت‌ها داخل بازی ساخته یا بارگذاری می‌شوند و برای بازی به اینترنت نیاز نداری.

در نسخهٔ توسعه با **Tab** یا **MAP** نقشه را باز کن. روی هر منطقه بزن تا دوربین به آنجا برود. گلوله‌ها با کمی مکث شلیک می‌شوند و هر گلوله مسیر و زمان برخورد خودش را دارد. این تغییرات در خروجی ساخت شاخهٔ توسعه هستند.

زمان با اولین شلیک شروع می‌شود. در چهار دقیقه ۴ ساختمان مشخص‌شده با لوزی و ۲۰ تانک را منهدم کن. برای پیدا کردن هدف‌های خارج از قاب روی نقشه بزن. بعد از پایان مأموریت با **Free Play** می‌توانی همان نقشه را بدون محدودیت زمانی ادامه بدهی.

بازی با نمای کلاسیک شروع می‌شود. با **C** رابط را عوض کن و با **V** بین چهار حالت دید جابه‌جا شو. کلیدهای **4** و **5** برای انتخاب WISP و EMBER هستند. با **G** دوربین تعقیب را روشن یا خاموش کن. در موبایل، برای حرکت انگشتت را روی تصویر بکش، برای شلیک روی هدف بزن یا دکمهٔ **FIRE** را نگه دار. لمس دوبارهٔ سلاح فعال آن را بارگذاری می‌کند.

## Controls

| Action | Input |
| --- | --- |
| Aim and fire | Move the mouse and hold left click or Space |
| Pan | WASD, arrows or right drag. Hold Shift to speed up keyboard movement |
| Jump to sector | Click the map. In Classic, toggle the map with Tab or MAP |
| Zoom 1×–30× | Wheel over the scene or use + and − |
| Select 25 / 40 / 105 mm | 1 / 2 / 3 or click a weapon |
| WISP tracking missile / EMBER arcing rocket | 4 / 5 |
| Toggle follow camera | G |
| Reload | R or select the active weapon again |
| White hot / black hot / night vision / daylight | V |
| Classic (default) / Modern display | C or pause menu. Append `?hud=modern` to start in Modern |
| Mute / fullscreen | M / F |
| Pause, Persian briefing, quality and restart | Esc, P or ? |

![Daylight view of a hit on the outpost](docs/inferno/v0.2.0/expansion.png)

## Local development

Use Node.js 24 and npm. A modern WebGL 2 browser with hardware acceleration is recommended. On slower devices set render quality to Low in the pause menu.

```sh
npm ci
npm run dev
```

Open the URL Vite prints. To check the game and build a standalone HTML file:

```sh
npm test
npm run build
npm run preview
```

The build produces identical `dist/index.html` and `dist/Night-Reaper.html` files. Download and open the built HTML, or serve it over HTTP. The source `index.html` needs Vite. GitHub Actions runs the unit tests and build, then uploads the HTML artifact on every push and pull request.

Optional browser checks after building use a local Chromium executable. Set the environment variable `CHROMIUM` if it is outside `/usr/bin/chromium`. These checks use software rendering and may take a few minutes.

```sh
npm run smoke
npm run controls
npm run integration
npm run capture
npm run detail
# Run separately from other heavy workloads
npm run benchmark
```

Screenshots and benchmark results go to `test-results/`. In Vite development mode, append `?qa` to inspect `window.simulation`. The standalone build omits this interface.

## Implementation

- `terrain.ts`, `palms.ts`, `buildings.ts` generate the valley, roads, groves, and 80 destructible structures. The scene uses cached sun shadows and swaps damaged sites for rubble.
- `units.ts` simulates 2,000 troops, 200 tanks, 100 trucks and 12 armored personnel carriers, with patrol groups and seven convoy circuits. Instancing, simplified wide-angle models and camera culling reduce rendering work.
- `sensor.ts` handles a WebGL 2 render target, simulated heat signatures, grain and the day view. The thermal view is artistic and the combat model uses fictional arcade values.
- `mission.ts` owns the countdown, reloads, blast damage, scoring and transition to free play. `main.ts` connects it to camera motion, picking and input.
- `hud.ts`, `fx.ts` and `audio.ts` draw the overlays and provide smoke, flashes, debris effects and synthesized sound. No external game assets or remote services are required at runtime.

Inferno includes one map. Models are procedural, damage uses simplified hitboxes, and no fixed frame rate is guaranteed. See [third-party notices](THIRD_PARTY.txt) for Three.js and the bundled fonts.
