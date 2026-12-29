# JORJ1989F38: Alien Abduction Simulator

**Alien Abduction Simulator**. Fly a flying saucer over six moonlit places, beam up cows, campers and the odd pickup, and be gone by sunrise.

- 100 animated abduction stories, about 40 seconds each, with a narrator you can switch off
- 100 case-file missions based on those reports, plus 12 contracts and free flight
- Four views, including a cabin with three 3D aliens
- Keyboard and mouse, controller or touch
- Opens in a window 45% of the size of your screen. The row under it, or Settings, makes it bigger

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
