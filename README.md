# One-prompt game template

A starting point for having one Claude Code agent build a complete 3D browser game on its own:
a prompt, the repository setup that keeps it from getting stuck, and a script that prepares a
fresh repository in one command.

It came out of five attempts. A six-role agent "studio" wrote more tooling than game; three
single-prompt runs each failed in a different way (too small, too abstract, an hour lost to its
own helper scripts); the fifth, with the prompt and setup here, produced a finished, deployed
3D game in about an hour and a half of agent work. The first person to play it called it
"pretty good for a first go". That is one run and one player, so treat this as a working
minimum, not a proven recipe.

## What is in here

| File | What it does |
|---|---|
| `PROMPT.md` | The whole brief: what to make, how to choose the concept (a scored list of familiar genres, then a random draw from the top five), the tools, the working rules and when to stop. Each rule says which earlier failure it comes from. |
| `.claude/settings.json` | Lets the agent use git, npm, node, `gh issue/run/workflow`, the browser, Blender and image tools without asking; denies force-pushes and repository admin commands; tells auto mode that pushing to `main` is intended here. |
| `.claude/hooks/commit-reminder.mjs` | Reminds the agent when work has sat uncommitted for 20 minutes. Silent otherwise. |
| `.github/workflows/deploy.yml` | Publishes to GitHub Pages on every push to `main` (`dist/` if there is a build script, otherwise the repository root). |
| `tools/new-game.ps1` | Makes a new repository from this template, ready to start. |

## Start a game

You need Claude Code, git, Node, and the GitHub CLI signed in. Clone this template once, then:

```powershell
.\tools\new-game.ps1 my-game
.\tools\new-game.ps1 my-game -Exclude "anything by the sea; racing games"
```

The script creates a public repository `my-game` from the template, switches on GitHub Pages,
fills your account, the repository name and your exclusions into `PROMPT.md`, removes this
README and the script from the new repository, and pushes. Then open Claude Code in the new
folder in auto mode and say **Read PROMPT.md and begin.** In later sessions say **continue**.

The agent opens one issue asking you to play. Your reply there, or in a "continue" message, is
the only feedback it gets on whether the game is any good to play.

## The tools the prompt expects

The "Tools on this machine" part of `PROMPT.md` describes one particular machine. Edit it in
the new repository before you start, and delete what you do not have. The agent tests each
tool once and works without any that fail, so a missing tool costs quality, not the run.

- **Blender, through a Blender MCP server**, open and connected, with the Poly Haven library
  switched on. The agent builds models by script in the Blender window you can watch. Clear a
  scene by deleting objects; File > New switches the add-on's libraries off again.
- **A local image generator** exposed as MCP tools named `mcp__local-image__*` (here, FLUX.1
  [schnell] through ComfyUI). This server is not part of the template.
- **Playwright browser tools**, from the Playwright plugin for Claude Code.

## What to change between games

- `-Exclude`: settings or genres you have already had or do not want.
- "The situation" in `PROMPT.md`: the short history of earlier runs. Add a sentence for what
  went wrong in yours; the agent takes those more seriously than bare rules.
- Leave the rest alone unless a run shows you a problem. Every part was added because a run
  failed without it, and anything that looks unnecessary is cheap to keep.

## Known limits

- The setup script has had its steps checked separately but not yet run from start to finish.
- GitHub Pages on a private repository needs a paid plan, so new games are public.
- The agent can check that the game works and judge frames. It cannot hear the audio it wrote
  or tell whether the game is fun.
- The run this is based on stopped as soon as it reached its last milestone. The prompt now
  asks for another polishing round; whether that is enough is untested.

Licence: Apache-2.0.
