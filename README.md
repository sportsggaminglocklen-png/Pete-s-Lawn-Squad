# Gridiron 27

An original American football game in Unreal Engine 5. Gameplay lives in one plugin,
`Plugins/Gridiron27`, which drops into Epic's Game Animation Sample without editing any of the sample's files.

**Status: Stage 1.** Field, one controllable player, football, broadcast camera.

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

`Tests/run.sh` checks field dimensions, ball flight and camera framing with any C++20 compiler; Unreal is not needed.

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

1. **Field, player, ball, camera** (this stage)
2. Passing and catching: receiver targeting, bullet/lob, hand placement
3. Tackling and blocking, one defender at a time
4. Downs, clock, scoring and possession
5. 11-on-11: formations, playbook, AI
6. Teams, players, ratings and uniforms as data, with an editor screen
7. Play Now
8. Franchise: schedule, rosters, season progression, saves

All team names, players, logos and art are original.
