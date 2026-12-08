# DESIGN.md

## 1. Choosing the concept

Procedure from `PROMPT.md`: list genres, write ideas, score, rank, draw one of the top five
at random.

Scores are 1–5 on: **L** how impressive it can look with the tools I have (three.js, Blender
scripting, Poly Haven, local image generation; no 3D generator, no animator), **F** how good
it can feel to control, **Fi** how sure I am of finishing it at quality, **U** how instantly
a player understands it.

| # | Genre | Idea | L | F | Fi | U | Total |
|---|-------|------|---|---|----|---|-------|
| 1 | Arcade racing | Night rally hatchback on a wet mountain pass under lightning | 4 | 4 | 3 | 5 | 16 |
| 2 | Arcade racing | Dune buggy sprint across salt flats at golden hour against three rivals | 4 | 4 | 3 | 5 | 16 |
| 3 | Arcade racing | Ice-road truck time trial across a cracking frozen lake | 3 | 3 | 3 | 4 | 13 |
| 4 | Anti-gravity racer | Hover-sled time trial down a glacier canyon under an aurora | 5 | 4 | 4 | 5 | 18 |
| 5 | Anti-gravity racer | Maglev pod race through a rain-soaked night city | 4 | 4 | 3 | 4 | 15 |
| 6 | Boat racing | Jet-boat checkpoint run up a flooded mangrove river at dawn | 5 | 4 | 4 | 5 | 18 |
| 7 | Boat racing | Storm lifeboat: rescue survivors from big swells before the ship sinks | 5 | 4 | 3 | 4 | 16 |
| 8 | Arcade flight | Seaplane mail run through a sea-stack archipelago at sunset: rings, drops, landing | 5 | 4 | 4 | 5 | 18 |
| 9 | Arcade flight | Glider riding thermals the length of a desert canyon | 4 | 4 | 4 | 4 | 16 |
| 10 | Arcade flight | Crop duster putting out wildfires on a prairie | 3 | 3 | 3 | 3 | 12 |
| 11 | Space shooter | Salvage tug dogfighting scavenger drones in a gas giant's debris ring | 5 | 4 | 4 | 4 | 17 |
| 12 | Space shooter | Defend an asteroid mining rig from waves of raiders | 4 | 3 | 3 | 4 | 14 |
| 13 | Rail shooter | Gunship on rails through a storm canyon, drone swarms, a boss at the end | 5 | 4 | 4 | 5 | 18 |
| 14 | Rail shooter | Submersible through a bioluminescent trench shooting parasites off a whale | 5 | 3 | 4 | 4 | 16 |
| 15 | First-person shooter | Hold a lighthouse against crawling machines through one night | 3 | 4 | 3 | 5 | 15 |
| 16 | First-person shooter | Wave arena inside a working foundry | 3 | 4 | 3 | 5 | 15 |
| 17 | Action-adventure | Knight explores a ruined abbey, three keys, one guardian | 3 | 3 | 2 | 5 | 13 |
| 18 | Action-adventure | Robot gardener with a grapple restores a greenhouse | 3 | 3 | 2 | 4 | 12 |
| 19 | 3D platformer | Clockwork fox climbs a floating tower collecting gears | 4 | 4 | 2 | 5 | 15 |
| 20 | 3D platformer | Lantern-carrying frog hops across a night marsh | 4 | 3 | 2 | 5 | 14 |
| 21 | Marble roller | Glass marble down sky-high brass tracks to a bell at the bottom | 4 | 4 | 4 | 5 | 17 |
| 22 | Downhill sports | Snowboard descent from a summit to the village at dusk, avalanche behind | 5 | 4 | 4 | 5 | 18 |
| 23 | Downhill sports | Sandboard race down giant dunes | 4 | 4 | 4 | 4 | 16 |
| 24 | Vehicle combat | Tank skirmish through poppy fields and hedgerows | 4 | 3 | 3 | 5 | 15 |
| 25 | Vehicle combat | Hover-tank arena duel | 3 | 4 | 3 | 4 | 14 |
| 26 | Stealth | Cat burglar in a museum at night | 3 | 3 | 2 | 4 | 12 |
| 27 | Survival horror | Flashlight walk through a flooded subway | 4 | 3 | 3 | 4 | 14 |
| 28 | Tower defence | Defend a canyon dam with turrets | 3 | 3 | 3 | 4 | 13 |
| 29 | Driving / delivery | Postal van around a tiny island before the ferry leaves | 3 | 4 | 3 | 4 | 14 |
| 30 | Submarine exploration | Mini-sub explores a kelp-forest wreck and escapes with the cargo | 5 | 3 | 4 | 4 | 16 |
| 31 | Hack and slash | Arena duels against statues that wake | 3 | 3 | 2 | 4 | 12 |
| 32 | Rover / exploration | Rover trek across a red desert to a crashed probe | 4 | 3 | 4 | 3 | 14 |

### Top five (ties broken by table order, fixed before the draw)

1. Hover-sled time trial down a glacier canyon under an aurora (18)
2. Jet-boat checkpoint run up a flooded mangrove river at dawn (18)
3. Seaplane mail run through a sea-stack archipelago at sunset (18)
4. Gunship rail shooter through a storm canyon with a boss (18)
5. Snowboard descent from summit to village at dusk, avalanche behind (18)

Next in line were the salvage tug (17) and the marble roller (17).

### The draw

Command, run after the list above was written to this file:

```
node -e "console.log(1+require('crypto').randomInt(5))"
```

Result: **3** → the seaplane mail run.

## 2. The game: SALTWING — the evening mail

**Genre:** arcade flight, played straight. You fly a small floatplane; the game asks you to
fly through gates, drop cargo on targets and land.

**Place:** the Skerries, an archipelago of tall sea stacks, arches and a few inhabited
islands, in the last forty minutes of daylight. One place, one evening.

**One mechanic:** flying the *Saltwing* low and well. Everything the game asks for (gates,
mail drops, the landing) is a test of the same skill: putting the plane where you want it.

### What the player does, minute to minute

- **0:00** Title over the moored plane in the home harbour. Press a key: throttle up, the
  floats plane on the water, the plane lifts off toward a low sun.
- **0:30–2:00** First leg. Wind-sock gates teach turning and height. First drop is a wide,
  easy target: the harbour-mouth mail raft. A predicted-impact marker on the water shows
  where a sack dropped now would land.
- **2:00–9:00** Four more deliveries, each one asking a little more of the same skill:
  1. a fishing village jetty tucked under a cliff (descend, slow down, drop, climb out);
  2. a cove reached through a narrow channel and a rock arch (fly tight);
  3. a trawler under way (moving target);
  4. the weather station on top of the tallest stack (climb, drop from above).
  Gates between them are optional and refill boost. Every delivery lights that island's
  windows and rings its bell. Meanwhile the sun goes down: golden hour, sunset, blue dusk.
- **9:00–11:00** The lighthouse lamp comes on. Fly home along its beam and land on the water
  in the harbour, then taxi to the jetty.
- **Ending** The engine stops, the camera rises over the archipelago at dusk with every
  island you served lit up, and the evening's tally is shown: sacks delivered, accuracy,
  time, a rank. One more key returns to the title.

Hitting rock is a crash: a short tumble, then back in the air at the last gate with a time
penalty. Touching the sea is not a crash if you are slow and level: it is a seaplane, you can
land anywhere and take off again. There is no way to fail the whole run; the rank reflects how
well you flew.

### Controls

- Keyboard: `A`/`D` or ←/→ bank and turn, `W`/`S` or ↑/↓ pitch (`S` pulls up; `I` inverts),
  `Shift` boost, `C` slow down (flaps; not `Ctrl`, because Ctrl+W closes the tab), `Space` drop mail, `P`/`Esc` pause,
  `R` restart from the last gate.
- Mouse: optional. Click to capture the mouse, then the plane follows the pointer; left click
  drops, right click boosts.
- Touch: tilt the phone to steer (with a drag-anywhere stick as the fallback), one large DROP
  button under the right thumb, one BOOST button under the left. Throttle is automatic.

### What will make it striking

- A real sky: photographed CC0 HDRI skies (Poly Haven) cross-faded from golden hour to dusk,
  lighting everything through image-based lighting, with the sun low and in front of you.
- The sea: animated swell, sky reflection with a long sun glitter path, foam around every
  rock, spray and a wake from the floats.
- Tall rock stacks with real silhouettes, modelled in Blender, textured in world space so
  nothing smears, grass on top, dark and wet at the waterline, haze between them for depth.
- The plane, which is on screen the whole time: a detailed Blender model with panel lines,
  struts, floats, a spinning prop, moving control surfaces, nav lights, and paint that catches
  the sun.
- Motion: the camera leans and lags with the plane, speed pulls the field of view, wingtips
  trail vapour in hard turns, gulls scatter.
- Dusk pay-off: windows, harbour lamps and the lighthouse beam come on as the light goes.
- Sound: engine note that follows throttle and load, wind, water, bells, gulls, and a quiet
  generated score. All synthesised in the browser.

### What is left out

Combat, enemies, upgrades, multiple aircraft, free-roam side jobs, dialogue trees, weather
systems beyond haze and a little wind, multiplayer, saving. One route, one evening.

### Technical shape

- three.js on WebGL2, built with Vite, static output.
- Simulation at a fixed 60 Hz step with a seeded generator; rendering interpolates.
- Rock collision against the same meshes that are drawn (three-mesh-bvh).
- Test hooks: `?leg=N` starts at any delivery, `?tod=0..1` sets the time of day, `?pos=x,y,z`
  and `?hdg=` place the plane, `?end=1` shows the ending, `window.__game.step(n)` advances
  time. The automated playthrough presses real keys and uses only the step hook.
