# Architecture

Rocket3D is plain JavaScript on Three.js, built with Vite. There is no engine and
no framework in between, and hardly any classes: modules export functions that
return objects.

## From the page to the first frame

`index.html` only holds a frame with `game.html`. A new level loads the frame anew
and leaves the outer page alone, because browsers would otherwise forget that the
player has allowed sound and the full screen.

`src/main.js` reads from the address who flies and where, shows the start menu if
it says nothing, builds the level and hands over to `src/game-loop.js`. Physics
runs in fixed steps, 60 a second. Drawing interpolates between them, so the game
is the same at any frame rate.

A **ship** (`game/player-ship.js`) flies and shoots and knows nothing of cameras. A
**view** (`game/player-view.js`) is what one player sees, hears and feels. That is
why the same ship can be flown by a player, by the computer or by somebody at
another computer, and why two views fit on one screen.

## The world

One unit is one voxel, for the terrain, the ships and the collisions alike.

A level is generated, meshed and lit in Web Workers while the loading screen is up,
and then stays in memory. Each worker builds its own tile without knowing the
others, so everything in a level has to follow from its position alone.

| Where                                                 | What                                                    |
| ----------------------------------------------------- | ------------------------------------------------------- |
| `world/tile-generator.js`                             | samples the density field of the level                  |
| `world/stamps.js`, `world/trees.js`                   | add shapes: crystals, trees, ruins                      |
| `world/mesher.js`                                     | turns voxels into triangles                             |
| `world/light-baker.js`                                | bakes light from the sky, bounced light and glow        |
| `world/voxel-world.js`                                | owns the voxels, their changes and the levels of detail |
| `world/craters.js`                                    | blows the holes                                         |
| `game/debris.js`, `game/collapse.js`, `game/fires.js` | let rubble roll, loose rock fall and plants burn        |

During flight only what is shot at is meshed again. Everything that changes the
terrain goes through `game/terrain.js`.

## Levels

Each level is one file in `src/levels/`: a density field, and lists of places for
starts, pads, winds, portals, lights and weather. Each has one idea that changes how
ships fly, not only how it looks: height in Highfall, darkness in Nightvein, the
whirlpool in Maelstrom, breaking ice in Borealis.

`src/elements/` has the parts of a level that move ships, such as winds, black holes
and storms. Each file has the look of an element and its effect together.

To look at a level without flying, open
`/game.html?review=1&level=<id>`. `npm run review:capture -- <id>` takes pictures
from all its viewpoints.

## The picture

`render/pipeline.js` draws the scene in high dynamic range, then liquids, air and
bloom. Three passes give the game its hand-painted look: one maps the tones, one
turns the picture into brush strokes and draws ink along the edges in depth, and the
last adds speed lines and the frames that invert when something blows up.

The levels are drawn as columns of many voxel sections, because draw calls cost more
than triangles. On a slow computer the picture gets fewer pixels
(`render/adaptive-resolution.js`).

## The game

`game/match.js` has the rules of a match and knows nothing of screens, sound or keys.
`game/bases.js` adds the bases that teams fight over.

`game/rivals.js` runs the ships of the computer, with `rival-pilot.js` as their brain
and `rival-helm.js` as their hands. They fly with the same physics and weapons as a
player, have to notice a ship before they attack it, and lose ships that get out of
sight.

Each weapon is a file in `src/weapons/`. What they share, such as aim, recoil and
what a blast does, is in `gunnery.js`.

## Sound

All of it is synthesized with Web Audio while the game runs. `src/audio/` has the
engines, shots and the mixing desk. The rock around the ship sets the echo.

`src/audio/music/` composes the music bar by bar, from how fast you fly and how much
of a fight it is. Its scenes add layers over one theme.

## Online play

This part is not in the public demo. `server/room.js` runs on Cloudflare and gives
each player a seat in a room. It checks messages and passes them on, but never knows
the level.

Every computer flies its own ship and decides what its own shots hit. Changes of the
terrain are only sent, and everybody makes them when they come back from the server,
in the same order, so that the levels stay the same. One player's computer, the host,
decides about the match and about everything that is left to chance. When the host
leaves, another one takes over.

## Working on the code

`npm run check` runs the formatter, the linters and a search for unused code. There
are no automated tests: the game is checked by flying it, by pictures of the levels
and with `npm run benchmark`, which measures a match of eight ships.

Code that runs in every frame follows a few rules:

- It creates no objects, but reuses vectors, arrays and pools.
- It creates and removes nothing in the scene. The number of lights never changes,
  because Three.js would build all shaders anew.
- Searches that cost much run now and then, not in each frame.
