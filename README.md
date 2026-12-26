# Local Commander

[**Play in your browser**](https://rewin123.github.io/local-commander/) · [Field guide](GUIDE-EN.md) · [Русская версия](https://rewin123.github.io/local-commander/ru.html)

A first-person battle simulator set in ancient Rome. Pick either side at Pharsalus or Gergovia. At the war council, decide what each unit should do when it hears the trumpet. Then ride out with your retinue and try to keep the battle on plan.

From a ridge you can see both wings. Down among the shields you can shout to nearby troops. A runner can take a detailed order across the field, but the report they bring back may already be out of date.

[![Infantry and cavalry moments before contact in the in-game replay](docs/charge.jpg)](https://rewin123.github.io/local-commander/#line)

## Day one at Pharsalus

[Watch the 32-second field report](https://github.com/rewin123/local-commander/releases/download/v0.3.5/Local-Commander-Day-One-EN.mp4) · [Download the game](https://github.com/rewin123/local-commander/releases/tag/v0.3.5)

My trumpet call reached the cavalry 6.1 seconds after I gave the order. I rode out to check on them and ran straight into Pompey’s horsemen. The replay shows how I lost the battle with 3,041 men still fit to fight.

## Try it

- **Fight a battle.** Choose Pharsalus and Caesar, keep the historical armies and enter the War Council. Rehearse the first trumpet call. In battle, hold **C**, press **1** twice and release **C**. Watch how different units respond to the same signal.
- **Compare two charges.** Open [Cavalry charge](https://rewin123.github.io/local-commander/#line), select **Overhead**, press **Impact** and pause with **Space** at eight seconds. **Show braced** switches to the same instant with the infantry prepared for cavalry.

## Run locally

Use a desktop browser with hardware acceleration, a keyboard and a mouse. The game needs WebGL 2 with `EXT_color_buffer_float`. WebGPU is optional for grass processing.

Download and extract the [repository ZIP](https://github.com/rewin123/local-commander/archive/refs/heads/main.zip). Open `index.html` for English or `ru.html` for Russian. Keep the directory structure intact. The game runs locally with bundled assets. Online play downloads large asset packs as needed, so the first battle can take time to load.

If your browser restricts local files, run the following command in this directory and open [localhost](http://127.0.0.1:8107/).

```sh
python3 -m http.server 8107 --bind 127.0.0.1
```

## Build and test

The checked-in browser bundles are ready to play. To change the TypeScript or rebuild both languages, use Node.js 26 and npm. Installing dependencies requires registry access or a populated npm cache.

```sh
npm ci
npm run build
npm test
```

The [source](src/) includes the simulation worker, individual soldier physics, command interface and Three.js renderer. The repository ships processed models, animations, terrain and replay data. Original Blender scenes and the art production workspace are separate. The code build uses the existing assets in `data/`.

[Developer notes](docs/development.md) · [Translation guide](LOCALIZATION.md) · [Credits and third-party notices](NOTICE.md)
