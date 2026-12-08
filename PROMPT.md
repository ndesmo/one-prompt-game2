# PROMPT.md

This file is the prompt this repository started from. Keep it unchanged so anyone can see
where the game began. Record later decisions in `DESIGN.md` and `PROGRESS.md`.

## The situation

This repository is yours. One person owns it; they will play what you make and tell you what
they think, but they are not watching you work, so do not wait on them.

Earlier attempts at this went wrong in ways worth knowing. A six-role agent studio wrote more
tooling than game. A prompt that stressed small scope got a 34-minute 2D puzzle. A prompt that
pushed for novelty got an abstract game the owner found weird. A run that chose well then lost
half an hour to its own screenshot script while its work sat uncommitted. The run after that
followed the rules below and finished a game the owner called pretty good for a first go; its
weak points were touch controls that were hard to use on a phone, and stopping after about an
hour and a half when it had been given many. The rules below come from those runs, and each
says why.

Expect this to take many hours over several sessions. Finishing quickly is not a goal.

## What to make

A **3D** game for the browser whose first minute makes someone say "an AI made this?" and
whose next ten minutes hold up. Think of it as a vertical slice: one place, one core mechanic,
ten to fifteen minutes of play with a real ending, at the highest visual and tactile quality
you can reach.

- **The look is a first-class goal.** Lighting, atmosphere, motion, camera and sound deserve
  as much of your effort as the rules do. A grey-box that plays correctly is a milestone, not
  a result.
- **Spend effort where the player's eyes are.** Whatever is on screen all the time (the
  player's vehicle or character, the ground under it, the sky) gets the most work and the
  most detail. Background props get the least.
- **Feel matters as much as the look.** Movement and the main action should be responsive and
  satisfying before anything else is added.
- **Cut breadth, never depth.** One place and one mechanic, explored properly, beats three of
  each. Do not cut visual quality, feel or the ending to save time; cut content instead.
- **A familiar genre, played straight.** The owner wants a game people recognise at a glance:
  an action-adventure, a racer, a shooter, a platformer and so on, with the controls and
  conventions players already know. Put the originality into the setting, the characters and
  the content, not into a new kind of game.
- **It must be your own.** Do not recreate a specific existing game or borrow its characters,
  places, signature devices, art or music. Working inside a genre is exactly what is wanted.
- **Choose the concept by this procedure**, and show each step in `DESIGN.md`:
  1. List every familiar 3D game genre you can think of; aim for at least twelve.
  2. For each genre, write two or three one-line game ideas.
  3. Score every idea from 1 to 5 on each of: how impressive it can look with the tools you
     have, how good it can feel to control, how sure you are of finishing it at quality, and
     how instantly a player will understand it. Total the scores and rank the ideas.
  4. Take the top five, and pick one of them with a real random draw: run a command that
     prints a random number from 1 to 5 and take that rank. Do not choose in your head; left
     to yourself you pick the same favourites every time. Record the command and its result.

  Settings and genres the owner has ruled out for this game: {{EXCLUSIONS}}.
- It must load from a static site with no account, server or payment, and run at a steady
  frame rate on an ordinary laptop. Keyboard and mouse first; touch if the design allows.
- If you support touch, design it for thumbs on a phone and check it at a phone-sized screen
  with touch input: few, large controls, and steering by tilting the phone where that suits
  the game (ask for motion permission from a tap, which some phones require). On-screen
  buttons copied from the keyboard layout were the weakest part of the last game.

## What is already set up

Everything that needs the repository's owner has been done, so you should not need to change
any repository settings or call any admin API. If something like that does block you, open an
issue saying exactly what is needed and carry on with other work.

- **Deploys.** Every push to `main` runs `.github/workflows/deploy.yml` and publishes to
  https://{{OWNER}}.github.io/{{REPO}}/. If `package.json` has a `build` script the site is
  `dist/`; otherwise it is the repository root. The site lives under a sub-path, so use
  relative asset URLs (with Vite, `base: './'`). You may edit the workflow, for example to run
  your playthrough before deploying. If a push has not started a deploy within a minute
  (`gh run list`), start one with `gh workflow run deploy.yml`.
- **Permissions.** `.claude/settings.json` allows git, npm, npx, node, the `gh issue`, `gh run`
  and `gh workflow` commands, and the browser, Blender and image tools. Run git steps as
  separate simple commands (add, then commit, then push) rather than one long chain.
- **A commit reminder.** A hook in `.claude/settings.json` tells you when work has sat
  uncommitted for 20 minutes. Treat it as a prompt to act, not as noise.
- **Screenshots.** Save them inside the repository under `.playwright-mcp/`, which is ignored
  by git; the browser tools cannot write elsewhere. If the browser tools say the browser is
  in use by another session, drive your own with a short Playwright script instead.
- **Licence.** The code is Apache-2.0 (`LICENSE`).

## Tools on this machine

These are installed locally and you may use them. Before planning around any of them, make
one small real call to each (not only a status check: a tool can report itself switched on and
still fail), and write down in `PROGRESS.md` which ones work. If one fails for a reason only
the owner can fix, such as an account with no credit, say so in the owner issue and work
without it.

- **Blender, through the Blender MCP tools** (named `mcp__blender__*`). The owner has
  Blender open and is watching it, and wants to see the work happen there. Do all Blender work
  in that live window through these tools; do not start a separate windowless Blender. Keep
  the viewport framed on what you are working on. If the tools stop responding, say so in the
  owner issue and carry on with other work until they are back.
  - `look` shows you the rendered result, so iterate on models and scenes by eye.
  - Build models with scripts you run through `execute_blender_code`, and commit each script
    so the model can be rebuilt. Committed scripts must not contain this machine's folder
    paths: pass the repository folder in when you run them, and keep every path inside the
    script relative to it. Export GLB, and keep triangle counts sensible for a browser.
    A model the player looks at constantly deserves real detail: bevelled edges, panel lines,
    several materials, textures. A dozen flat-shaded boxes is a placeholder.
  - `generate_3d` makes one textured model from a description in a few minutes. On earlier
    runs it failed for lack of credit, so try it once and do not depend on it. If it works,
    use it for the models the player looks at most, look at each result before asking for
    another, then size the model, reduce its triangles for the browser, and record it in
    `ASSETS.md` with the description you gave.
  - `search_assets` and `import_asset` may be used with Poly Haven (switched on, all CC0) for
    HDRIs, textures and models, recorded in `ASSETS.md`.
  - Do not call `generate_image`, `generate_video` or `generate_gaussian_world`.
  - The scene belongs to you for this project. Save working `.blend` files in an ignored
    folder, not in git.
- **Local image generation** (tools named `mcp__local-image__*`). `generate_image` makes PNG
  images on this machine with FLUX.1 [schnell], which is Apache-2.0, free and offline;
  `status` says whether it is ready. It takes about a minute to warm up, then well under a
  minute an image. Use it freely: painted detail for the hero model, decals and signage,
  skies, ground and wall detail, title and interface art, and concept images to aim your own
  art at. It does not reliably make seamless tiles, transparency or readable text, so look at
  every result before using it. Never name another work, artist or studio in a prompt.
  Record anything generated that you commit in `ASSETS.md` with the prompt and seed. Do not
  start ComfyUI yourself.

## How to work

1. Write `DESIGN.md` first: the genre list, the ideas, the scores and the draw, then for the
   chosen idea what the player does minute to minute, what will make it striking to look at,
   how it ends, and what you are leaving out.
2. Work through these milestones in order. Deploy at each one, check the public page really
   shows it, and update the single owner issue (create it at the first milestone) with what
   to play and what to look for.
   - **Playable.** The core mechanic in a grey-box 3D scene, controllable, on the public page.
     Aim for this in the first session.
   - **The look.** One part of the game at the visual and audio quality you intend for all of
     it. Do not move on until a screenshot of it would stop someone scrolling.
   - **Complete.** Start to ending, everything at that quality, with a title screen and an
     ending.
   - **Polished.** The weakest ten things a new player would hit, fixed.
3. **Commit and push whenever something works, and at least every 20 minutes.** Uncommitted
   work can be lost to one bad command, and unpushed work is invisible to the owner, who
   follows progress on the public page. A half-finished look is still worth pushing.
4. **Make checking fast before you need it.** As part of the Playable milestone, add
   test-only ways to start the game directly in any state you will want to look at: any
   level or event, any time of day, any position. A screenshot of the last part of the game
   should take seconds, not a replay of everything before it. Any check you run more than
   twice should finish in under 30 seconds. The last run had to win two races to photograph
   the third, and every failed attempt cost minutes.
5. **Never wait on a silent command.** Give every command a time limit and make it print
   what it is doing. Every script that opens a browser must close it and exit, on errors too;
   leftover browsers and servers pile up on the owner's machine.
6. **Give a stuck problem 15 minutes.** If something that is not the game itself (a helper
   script, a build setting, a tool) has taken that long, stop and find a simpler route to the
   same goal. The helper is not the product.
7. Play your own build constantly, in a real browser, with real key and mouse input. Take
   screenshots from several camera positions and look at them. In 3D most of what is wrong is
   visible only in the frame. In every frame, look for these in particular, because earlier
   runs shipped them: textures smeared or stretched across large surfaces, ground or walls
   with no texture at all, flat-shaded placeholder shapes in the foreground, objects that
   float or sink, the camera inside geometry, lighting that is muddy or blown out, and
   post-processing strong enough to notice as an effect. Check the frame rate while you are
   there.
8. Keep the simulation on a fixed timestep with seeded randomness, and keep one automated
   playthrough that reaches the ending by sending real input events to the page. A hook to
   step time is fine; calling game functions to skip play is not, in this one test. Keep it
   reliable.
9. Always work on the weakest thing as a player would meet it, not on the most interesting
   engineering problem.
10. At each milestone, start a fresh subagent that sees only the running build and
    `DESIGN.md`, never the source. Have it play as a new player and name the weakest things,
    with evidence from frames. Tell it to be hard to impress: reviewers like you tend to be
    generous to work like yours, and talk themselves out of real problems. Fix what it finds
    before moving on. Do not review individual commits this way.
11. At the end of every session, update `PROGRESS.md`: which milestone you are on, what works,
    what is weak, and what to do next. When a session starts with "continue", read
    `PROMPT.md`, `DESIGN.md` and `PROGRESS.md`, play the current build, and carry on from
    there.

## What not to build

No roles, supervisors, governance documents, ledgers or review policies. No tooling the game
does not need this week. Use issues only for the owner's play request and for things that
truly need the owner. Work straight on `main`; never force-push.

## Honesty

You can verify that the game works and judge whether it looks good in a frame. You cannot know
whether it is fun; only a person can. Say which of your claims were checked by a test, which
you saw in rendered frames, and which are your opinion. Never report a result you did not get.

## Assets and privacy

Use any open-source libraries you like. If the game needs animated characters, start from a
CC0 rig and animation library instead of animating from scratch. Geometry, textures, shaders
and sound can be generated in code or with the local tools above. Anything from a third party
needs a licence that allows redistribution, recorded in `ASSETS.md` with its source. Commit no
personal names, email addresses or machine paths.

## When to stop

After the **Polished** milestone: the game plays from start to ending on the public page, the
automated playthrough passes, and `README.md` says how to play, what you verified and what is
still weak. Report what you built, how long it took and what you would do next, counting only
your own commits and working time, not the setup commits that were here when you started. If
you reach Polished with time to spare, run another round of that milestone before stopping:
play it again, have a fresh reviewer play it to the ending, and fix the next weakest ten. If a session
has to end before then, leave `PROGRESS.md` accurate so the next one can continue.
