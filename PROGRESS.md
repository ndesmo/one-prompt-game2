# Progress

Read this first in a new session. `PROMPT.md` is the brief; `DESIGN.md` is the game.

## Where things stand

Milestones: **Playable** done · **The look** done (deployed, reviewer run started) · **Complete** in progress · **Polished** not started.

The game is *Saltwing — the evening mail*: fly a floatplane round five deliveries in an archipelago of sea stacks while the day goes from gold to dusk, then land in the harbour. Everything in the design is in the build: full route, ending, title, sound, touch controls.

Public page: https://ndesmo.github.io/one-prompt-game2/ (deploys on every push to `main`, about 40 s).
Owner's issue: #1 (play request). Update it at each milestone.

## What exists

| Part | File | State |
|---|---|---|
| Rules, flight, deliveries, ending | `src/sim.js` | Done. Fixed 60 Hz step, seeded. Holding slow near the sea makes the plane settle, which is how you land. |
| World layout | `src/world.js` | Done. 5 targets, ~110 stacks, 3 rings per leg. Start is beside the harbour pontoon. |
| Sky, haze, time of day | `src/atmos.js`, `src/sky.js` | Done. Three CC0 HDRI skies cross-faded. |
| Sea | `src/ocean.js` | Done. Swell, detail normals, glitter, shoreline foam from a baked map. |
| Plane | `src/planeModel.js`, `tools/blender/build_plane.py` | Done. |
| Stacks | `src/rocks.js`, `tools/blender/build_rocks.py` | Done. 8 variants, mesh collision. |
| Harbour, lighthouse, village, raft, trawler, station, cove | `src/props.js`, `tools/blender/build_props.py` | Done. Lamps and windows come up at dusk; lighthouse beam; mesh collision for the plane. |
| Effects | `src/fx.js`, `src/markers.js`, `src/birds.js` | Wakes, spray, vapour, sacks, signal smoke, rings, gulls. |
| Sound | `src/audio.js` | All synthesised: engine, wind, water, bells, gulls, slow score. **Never heard by me** — only checked that it runs and produces signal. |
| Controls | `src/input.js` | Keyboard; mouse drag (right button drops); touch: tilt, thumb drag, DROP/BOOST/SLOW. |
| Title, ending, HUD | `index.html`, `src/style.css`, `src/hud.js`, `src/view.js` | Orbiting title camera, ending camera looks at the lit harbour, ending card. |

## How to work on it

- `npm run dev` serves on **port 5273** (5173 is taken by another app on this machine).
- `node tools/shot.mjs <name> "<query>" [--keys "Space,ShiftLeft:3800"] [--eval js] [--wait ms] [--w --h --touch]` takes a screenshot of any state into `.playwright-mcp/`. Query parameters: `leg=0..5`, `tod=0..1`, `pos=x,y,z`, `hdg=degrees` (90 = west), `touch=1`, `manual=1`.
- `node tools/playthrough.mjs` plays start to ending with real key presses (about 17 s). `GAME_URL=<public url>` runs it against the deployed page.
- `node tools/touchtest.mjs` checks the touch controls at phone size with real touch events and synthetic tilt events.
- Blender scripts run in the owner's live Blender through the MCP tool: `REPO = r"<repo folder>"; exec(open(REPO + "/tools/blender/<script>.py").read(), {"REPO": REPO})`. Never commit the folder path.
- Ctrl is deliberately not a game key (Ctrl+W closes the tab).

## Tools checked this session

| Tool | Result |
|---|---|
| Blender MCP `execute_blender_code`, `look` | Work (Blender 5.3). All three model scripts ran there. |
| Blender MCP `generate_3d` | Fails: no 3D generator enabled. Everything is script-built instead. |
| Local FLUX image generation | Works, but nothing in the build uses it so far. |
| Headless Chrome with GPU (playwright-core) | Works, 100+ fps alone. Frame rate readings drop to ~45 when a second browser is using the GPU. |
| Poly Haven | Works (skies and textures, CC0, listed in `ASSETS.md`). |

## Verified, and how

- Start to ending by real key presses: `tools/playthrough.mjs` passes locally and against the public page (5 deliveries, 0 crashes, 487 s of game time).
- Touch: `tools/touchtest.mjs` passes (tap start, hold BOOST takes off, thumb drag banks, DROP drops, tilt banks) — in headless Chrome with emulated touch. **Not tried on a real phone.**
- Looks: judged from screenshots of title, take-off, each destination, dusk and ending.
- Sound: runs without errors and the output level is non-zero. Not listened to.

## Next

1. Fix what the fresh-player reviewer found (run started at The look milestone).
2. Re-measure frame rate with nothing else on the GPU.
3. Complete milestone: update issue #1, second reviewer run to the ending.
4. Polished: weakest ten, README.md, final report.
