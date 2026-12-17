# Ruin Isle for agents

A small 3D sword adventure in the browser: three.js, plain ES modules, esbuild. Game text is English, docs are Russian.

## Where the rules are

- `.agents/project-workflow.md`: branches, PRs, what to check for which change.
- `docs/architecture.md`: layers, the level interface, the run.
- `docs/decisions.md`: what the author decided. `docs/testing.md`: every check and what it covers.
- Never push to `main`. Work on a branch, open a pull request.

## Test a change

```
npm ci
npm test                 # rules, levels, pace, lab: under 10 s
npm run fights           # every bot against every fight and level; exit 1 on a fault
npm run build && npm run smoke
```

A change to enemies, levels or fights must keep `npm run fights` clean. A fault prints rule, seed and tick: repeat it with `node tools/fights.mjs --fight NAME --bot NAME --seeds N`.

## Play by hand

The game stands still between commands, so think as long as you need.

```
uv run tools/play.py start [--device pc|phone|phone-wide|webkit|pad] [--at meadow:court] [--seed 7]
uv run tools/play.py look                     # picture path and the same in words
uv run tools/play.py do "forward 1.2, jump, left+strike 0.3, turn right 45, wait 0.5"
uv run tools/play.py press Escape | tap "Resume" | menu down | menu confirm
uv run tools/play.py run walker --until step=court --for 40
uv run tools/play.py state hero | events 30 | errors
uv run tools/play.py stop
```

- `look` uses clock hours on the screen: 12 o'clock is where `forward` walks.
- A warning says when it lands, whether you are in it, and the way out.
- Open the picture that `look` prints when the words are not enough.
- `errors` lists browser errors. Every answer says when there are new ones.

## Measure speed

`npm run bench` measures this computer in the sizes of `tools/devices.json`. Open `/?lab=bench` on any device for the same test by hand.

## What you may not claim

- An emulated phone size is not a phone. Playwright WebKit is not Safari.
- No iPhone has been measured by an agent. Do not touch the author's phone.
- A screenshot is not a playtest, and a passing node test is not a frame rate.
- Say what you did not check.
