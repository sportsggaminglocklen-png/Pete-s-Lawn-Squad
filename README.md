# Gridiron 27

An original American football game. The rules, players' decisions, ball flight and tackling are engine-independent C++;
two front ends draw it:

| Front end | State |
|---|---|
| **`Web/`: playable 3D game** (three.js, WebGL 2) | One offense, one defense, one complete passing play, a night stadium, menus, keyboard, gamepad and touch |
| **`Plugins/Gridiron27`: Unreal Engine 5 plugin** | Stage 1 only: field, one player, ball, camera. Not yet compiled in Unreal. Does not use the new play code yet |

## The playable slice

- 11 on 11 with the pass play "Levels": five receivers on routes, five blockers, four rushers, man coverage with two deep safeties.
- Throws are solved against the real ball flight, drag included. Catches, drops, break-ups, interceptions, sacks, broken tackles, cuts, dives.
- Downs, distance, clock, four quarters, score. Throw to one receiver too often and his defender starts to expect it.
- Skinned player models with captured human motion, blended with inverse kinematics for stances, blocking, throwing and catching.

**Not built:** Franchise, running plays, other plays and formations, kicking, extra points, the opponent's drives, interception returns,
fumbles, penalties, playing on defense, commentary, player ratings on screen. Every new drive starts on your own 25.

Run it with any static file server, for example `python3 -m http.server -d Web/site`, then open http://localhost:8000.
Controls are listed in the game under Settings.

### Building the web version

The built files are committed, so this is only needed after a change.

| Command | Makes | Needs |
|---|---|---|
| `Web/build.sh` | `core.wasm` from the C++ core | `pip install ziglang` |
| `Web/tools/build_character.py`, then `build_lods.mjs` | Player models | numpy, scipy; `npm install meshoptimizer` |
| `Web/tools/build_motion.py` | Animation clips | numpy, h5py |
| `Web/tools/build_textures.py` | Skin textures | Pillow |
| `Web/tools/build_single.mjs out.html` | The whole game as one file that opens without a server | `npm install esbuild three@0.170.0` |

The asset scripts read source data from the folder in `GRIDIRON_ASSETS`: the npm package `ara3d-data` unpacked as `ara3d-data/`, and
DeepMind's CMU motion file `cmu_2020_dfe3e9e0.h5` as `cmu.h5` with the `dm_control` Python wheel unpacked as `dmc/`.

### Credits

- Body shapes, skin and eyes: [MakeHuman](http://www.makehumancommunity.org/) (CC0). Helmets, pads, uniforms and team marks are original.
- Motion: the data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.
  Converted from the version published with DeepMind's dm_control (Apache 2.0). The motion data may be used in products but not resold by itself.
- Lettering: Saira Condensed (SIL Open Font License, `Web/site/fonts/LICENSE.txt`). Rendering: three.js (MIT).

# Unreal plugin

Gameplay lives in one plugin, `Plugins/Gridiron27`, which drops into Epic's Game Animation Sample without editing any of the sample's files.

## Setup

You need Unreal Engine 5 and a C++ compiler (Windows: Visual Studio with the "Game development with C++" workload).

**With the Game Animation Sample (the real game):**

1. Create the sample project from Fab / the Epic Games Launcher.
2. Copy `Plugins/Gridiron27` into that project's `Plugins` folder (create it if needed).
3. Open the project and accept the prompt to build the missing module.
4. File > New Level > Empty Level. In World Settings set GameMode Override to `GridironPracticeGameMode`. Press Play.

**Without the sample (placeholder block player):** open `Gridiron27Standalone.uproject` and press Play.
It is marked for 5.7; for another version, right-click it > Switch Unreal Engine version.

The Output Log (`LogGridiron`) says which player was used. If the sample's character is not found, put its path in the
project's `Config/DefaultGame.ini`. It must be the CMC (Character Movement) character, not the Mover one:

```ini
[/Script/Gridiron27.GridironPracticeGameMode]
+PreferredPawnClasses=/Game/Blueprints/SandboxCharacter_CMC.SandboxCharacter_CMC_C
```

This repository is public, so keep the sample's own content out of it.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Move | WASD | Left stick |
| Sprint | Left Shift | Right trigger |
| Throw | Space | A / Cross |
| Reset | R | Y / Triangle |

These take priority over the sample's jump and traversal on the same buttons. Sprint applies to the placeholder player;
the sample character uses its own sprint control.

## Tests

`Tests/run.sh` checks field dimensions, ball flight and camera framing, and plays thousands of downs and 30 whole games to check the
rules and that results stay believable. Any C++20 compiler; Unreal is not needed.

Stage 1 checklist, in the editor:

- [ ] Field has coloured turf, end zones, white lines, numbers and two yellow goalposts (all grey means the placeholder material failed)
- [ ] Player starts on the own 25 holding the ball, facing downfield
- [ ] W runs up the screen, D runs right; keyboard and gamepad both work
- [ ] Camera follows smoothly and keeps the player in view, including in the corners
- [ ] SPOT on the HUD matches the painted numbers
- [ ] Throw goes about 30-40 yards in the facing direction, spirals, bounces and stops
- [ ] Running over the ball on the ground picks it up; R resets
- [ ] Player cannot leave the green surround
- [ ] With the sample: character animates, and the ball sits in the right hand (adjust `HandOffset` on the ball)

## Code

| Path (under `Plugins/Gridiron27/Source/Gridiron27`) | Purpose |
|---|---|
| `Public/Core/` | Field layout, ball physics and camera maths. No Unreal includes, so it is testable anywhere |
| `GridironPracticeGameMode` | Builds the level and picks the player character |
| `GridironPlayerController` | Input and view |
| `GridironField`, `GridironBall`, `GridironPlayer`, `GridironBroadcastCamera` | Actors |

## Roadmap

1. **Field, player, ball, camera** (done)
2. **One complete play, 11 on 11, in a finished stadium** (this stage, web)
3. More plays and a play-call screen, running plays, the opponent's possessions, kicking
4. Playing on defense; ratings that differ by player
5. The same core driving Unreal: `Core/PlaySim.h` behind MetaHuman-class characters and motion matching
6. Franchise: schedule, rosters, season progression, saves

All team names, players, logos and art are original.
