# Night Reaper

An original Three.js aerial arcade game. Fly an automated orbit over a fictional desert outpost while controlling the optics and weapons. The first shot starts **Operation Dust Veil**. Destroy four diamond-marked sites and twenty tanks in four minutes, or continue in free play after the round.

![Dust Veil in white-hot vision](docs/thermal.png)

## بازی

برای اجرا، فایل **Night-Reaper.html** را از [بخش نسخه‌ها](https://github.com/karimialireza405/Night-Reaper/releases) دانلود کن و با مرورگری که WebGL 2 دارد باز کن. همهٔ مدل‌ها، صداها و فونت‌ها داخل بازی ساخته یا بارگذاری می‌شوند و برای بازی به اینترنت نیاز نداری.

زمان با اولین شلیک شروع می‌شود. در چهار دقیقه ۴ ساختمان مشخص‌شده با لوزی و ۲۰ تانک را منهدم کن. برای پیدا کردن هدف‌های خارج از قاب روی نقشه بزن. بعد از پایان مأموریت با **Free Play** می‌توانی همان نقشه را بدون محدودیت زمانی ادامه بدهی.

برای نمای کلاسیک کلید **C** را بزن یا در منوی توقف، **HUD** را روی **Classic** بگذار. در موبایل، برای حرکت انگشتت را روی تصویر بکش، برای شلیک روی هدف بزن یا دکمهٔ **FIRE** را نگه دار. لمس دوبارهٔ سلاح فعال آن را بارگذاری می‌کند.

## Controls

| Action | Input |
| --- | --- |
| Aim and fire | Move the mouse and hold left click or Space |
| Pan | WASD, arrows or right drag. Hold Shift to speed up keyboard movement |
| Jump to sector | Click the map. In Classic, toggle the map with Tab or MAP |
| Zoom 1×–12× | Wheel over the scene or use + and − |
| Select 25 / 40 / 105 mm | 1 / 2 / 3 or click a weapon |
| Reload | R or select the active weapon again |
| White hot / black hot / daylight | V |
| Modern / Classic display | C or pause menu. Append `?hud=classic` to start in Classic |
| Mute / fullscreen | M / F |
| Pause, Persian briefing, quality and restart | Esc, P or ? |

![Classic sensor display](docs/classic.png)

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

The build produces `dist/index.html`. Download and open the built HTML, or serve it over HTTP. The source `index.html` needs Vite. GitHub Actions runs the unit tests and build, then uploads the HTML artifact on every push and pull request.

Optional browser checks after building use a local Chromium executable. Set the environment variable `CHROMIUM` if it is outside `/usr/bin/chromium`. These checks use software rendering and may take a few minutes.

```sh
npm run smoke
node tests/controls.mjs
```

## Implementation

- `terrain.ts`, `palms.ts`, `buildings.ts` generate the valley, roads, groves, and 80 destructible structures. The scene uses cached sun shadows and swaps damaged sites for rubble.
- `units.ts` simulates 2,000 troops, 200 tanks and 100 trucks, with patrol groups and three convoy circuits. Instancing, simplified wide-angle models and camera culling reduce rendering work.
- `sensor.ts` handles a WebGL 2 render target, simulated heat signatures, grain and the day view. The thermal view is artistic and the combat model uses fictional arcade values.
- `mission.ts` owns the countdown, reloads, blast damage, scoring and transition to free play. `main.ts` connects it to camera motion, picking and input.
- `hud.ts`, `fx.ts` and `audio.ts` draw the overlays and provide smoke, flashes, debris effects and synthesized sound. No external game assets or remote services are required at runtime.

This is a playable first version with one map. Models are procedural, damage uses simplified hitboxes, and no fixed frame rate is guaranteed. See [third-party notices](THIRD_PARTY.txt) for Three.js and the bundled fonts.
