# JORJ1989F38: Alien Abduction Simulator

**Alien Abduction Simulator**. Fly a flying saucer over six moonlit places, beam up cows, campers and the odd pickup, and be gone by sunrise.

- 100 animated abduction stories, about 40 seconds each, with a narrator you can switch off
- 100 case-file missions based on those reports, plus 12 contracts and free flight
- Four views, including a cabin with three 3D aliens
- Keyboard and mouse, controller or touch
- Opens in a window half as wide and half as high as your screen. The row under it, or Settings, makes it bigger
- Six realism passes: surfaces and light, ground and plants, sky and weather, people and creatures, cars and buildings, and motion, camera and sound. `CHANGES.md` lists what each one did

The reports are real, and each one names its source in the game. None has been proven, and the films imagine the parts the reports leave out.

Part of [J@ck's Projects](https://jorj1989f.github.io/JORJ1989F10/).

| Title | Folder |
| --- | --- |
| Alien Abduction Simulator | `games/alien-abduction/` |

## Turn the site on

1. Open **Settings**, then **Pages** in this repository.
2. Under **Branch**, choose **main** and **/ (root)**, then **Save**.
3. After a few minutes it is at https://jorj1989f.github.io/JORJ1989F38/games/alien-abduction/

Everything the game needs is in its folder, so it also plays with no connection. Browsers block this kind of page when it is opened straight from a disk, so run a small server in this folder first, such as `python3 -m http.server`, and open http://localhost:8000/games/alien-abduction/

## What is inside

| Folder | What it holds |
| --- | --- |
| `games/alien-abduction/js/` | The game. `stories.js` has the hundred storyboards, `cases.js` the reports and missions |
| `games/alien-abduction/img/` | Pictures for the menus and one still from each story |
| `games/alien-abduction/art/` | Cover, banner and screenshots for the library |
| `games/alien-abduction/lib/` | three.js 0.170 (MIT) |
| `games/alien-abduction/fonts/` | Staatliches and Barlow Semi Condensed (SIL Open Font License) |

Produced by Jack Orville Rose Jr 2026

## The play box, 4K and the F10 menu

Every game page here loads `games/shared/screen.js` first. It starts the game in a box half as wide and half as high as the screen, sets the picture to 4K detail (full screen is 3840 x 2160, the box is its share of that), and lowers the detail by itself if a game runs slow. Phones and tablets fill the screen and keep the game's own detail.

**Big picture** (fills the window) and **Full screen** are buttons under the box, in the top right corner when there is no box, and Alt+Enter works everywhere. A game with its own box tells `screen.js` about it through `window.Box` (`set()` with either `third` or `mode`).

Press F10, or the button under the box, for the options menu (`games/shared/options.js`): more than 200 settings that work in every game. They cover game speed (slow motion to 8x, pause, frame by frame), shaders and filters (2x to 12x upscaling, SuperEagle, 2xSaI, xBR, CRT screens, palettes, art styles; `games/shared/shaders.js`), world mods for 3D games, sound, key and controller remapping, turbo, on-screen readouts, pictures, video recording and presets. Everything starts as the game was made.

Save states are in the same menu: they keep the game's saved progress in slots in your browser, and can be exported to a file and imported again, for one game or for all of them. Loading one restarts the game from that progress.

Adding a game: put `<script src="../shared/screen.js" data-game="folder-name"></script>` straight after `<head>`.
