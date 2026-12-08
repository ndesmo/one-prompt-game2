# PROGRESS.md

## Where things stand

**Milestone: Playable (reached, session 1).** Working toward **The look**.

The game is *Saltwing — the evening mail*: an arcade floatplane mail run (see `DESIGN.md`).

### What works (grey-box)

- Take-off from water, arcade flight, landing on water, crash and rewind-respawn.
- Five deliveries (raft, village jetty, cove, moving trawler, summit) and the landing at home,
  with a title screen and an ending tally.
- Optional rings that refill boost, an aiming circle that predicts where a sack will land.
- Fixed 60 Hz simulation, seeded world.
- `npm run playthrough`: a bot presses real keys from the title to the ending (about 11 s).
- `node tools/shot.mjs <name> "<query>"`: a screenshot of any state in about 2 s.

### Test parameters

`?leg=N` start at delivery N (0–5, 5 is the landing) · `?tod=0..1` time of day ·
`?pos=x,y,z&hdg=deg` place the plane · `?manual=1` time only advances through
`__game.step(n)`.

### Tools checked (one real call each, session 1)

| Tool | Result |
|------|--------|
| Blender MCP `execute_blender_code` | works (Blender 5.3) |
| Blender MCP `search_assets` (Poly Haven) | works |
| Blender MCP `generate_3d` | **fails**: no 3D generator is switched on in the add-on. Working without it. |
| Local image generation (FLUX schnell) | works, about 47 s an image after a 66 s warm-up |
| Headless Chrome with the real GPU, for screenshots and the playthrough | works |

### Notes for the next session

- The dev server runs on port 5273 (`npm run dev`); 5173 was taken by something else on this
  machine.
- `Ctrl` must not be a game key (Ctrl+W closes the tab); slow-down is `C`.

### What is weak / next

Everything visual is placeholder: flat sky, flat sea, noise-lathe rocks, a box plane, no sound.
Next: the look milestone on the first leg (sky, sea, plane model from Blender, rocks, audio).
