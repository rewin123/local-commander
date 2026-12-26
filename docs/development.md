# Developer notes

## Where to start

| Question | Entry points |
| --- | --- |
| How do orders travel? | [Simulation](../src/sim.ts), [signals](../src/signals.ts), [rehearsal](../src/rehearsal.ts) |
| What happens at a collision? | [Soldiers](../src/soldiers.ts), [crowd constraints](../src/physics.ts), [mounted impacts](../src/charge.ts) |
| How are individual soldiers drawn? | [Renderer](../src/gpu.ts), [weapon poses](../src/brace.ts), [gaits](../src/gait.ts) |
| How do replays work? | [Recorded tracks](../src/tape.ts), [live interpolation](../src/motion.ts), [charge cameras](../src/chargeView.ts) |
| Which systems use WebGPU? | [Grass backend](../src/grassBackend.ts), [tile selection](../src/grassTilesGPU.ts), [wear grid](../src/grassWear.ts) |

The browser reads local data packs on demand. A worker runs the battle simulation. The renderer and replay viewer share the same soldier IDs and action clocks. WebGL 2 draws the scene and handles individual combat. Grass processing can fall back to CPU tile selection and wear updates.

## Optional browser checks

Run the build and Node tests in the [README](../README.md) first. These extra checks use Python 3, Playwright for Python, and a hardware-accelerated Chromium executable named `chromium` on your path. Several tests use Vulkan on Linux.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install playwright
python tests/bilingual.py
python tests/charge_physics.py
python tests/charge_review.py --out tmp/review
```

The physics test compares a normal line, a braced formation, spent pila, a flank attack, a slow approach and a late order. The review test opens the shipped replays, switches formations and checks the cameras in both languages.

Use `python tests/grass_tiles_motion.py` on a machine with hardware WebGPU to compare grass tile lists against the CPU path. Use `python tests/water_motion.py` to check the reflected grass and shore.

## Recreate the charge recordings

```sh
python tools/record_charge.py --output tmp/charge --cases line wall
```

Compare the two reports in `tmp/charge/`. The `line/battle.js` and `wall/battle.js` outputs are replay payloads for `data/line.js` and `data/wall.js`. The top-level `battle.js` is the Russian executable bundle. Keep the two replay payloads together when changing the soldier data format.
