# Rocket3D

Rocket3D is a fast arcade voxel flight game for the web, inspired by the feel
of 1990s cave-flying games like `Wings` (1996) and `AUTS` (1995). It is an
original open-source implementation rebuilt as a fully 3D WebGL game: pixel
becomes voxel, and the player flies a small rocket through cave systems,
chambers, and destructible underground spaces.

![Three rockets fight over a mountain lake, with an explosion between them](docs/images/highfall.jpg)

**[Play it in your browser](https://rocket3d-demo.jphd3v.workers.dev)**. It needs a computer with a keyboard
or, better, a gamepad. There is nothing to install and no account.

The first version was mostly an engine. The goal was to make the voxel world
feel worth flying through before adding anything else. Now there is a game in it
too: five-minute dogfights with up to eight rockets. The best part of the old
games was playing against other people, so you can share the screen with a
friend. The computer flies the other rockets.

## Levels

The picture above is Highfall, a tall valley of gorges and waterfalls. These are
the other four:

<p align="center">
  <img src="docs/images/nightvein.jpg" width="400" alt="Nightvein: a dark cave with a lake of glowing crystals">
  <img src="docs/images/maelstrom.jpg" width="400" alt="Maelstrom: rockets circle a giant whirlpool in the eye of a storm">
  <img src="docs/images/borealis.jpg" width="400" alt="Borealis: a frozen valley under northern lights and a ringed planet">
  <img src="docs/images/solstice.jpg" width="400" alt="Solstice: a valley in spring, with a machine of golden rings">
</p>

## Features

- Everything can be shot apart. Rubble piles up, cut-off rock and trees fall, and
  plants catch fire
- Free flight with inertia, turbo, crash damage and smoke
- Bullets and flares, and three specials that you pick before the fight: from
  homing missiles and mines to a black hole that eats the cave around it
- Everybody for themselves, up to four teams, or two teams that fight over bases
- Wind, portals, lava, whirlpools and storms that change how you fly
- A hand-painted look with brush strokes, ink outlines and speed lines
- Music and sounds made up by the game as you fly, without any recordings

<p align="center">
  <img src="docs/images/split-screen.jpg" width="400" alt="Two players side by side on a split screen">
  <img src="docs/images/menu.jpg" width="400" alt="The start menu: a red rocket hunts a blue one through a cave with a waterfall">
</p>

## Controls

A gamepad is the best way to play. These are the names of the Xbox buttons:

|                         | Keyboard   | Gamepad      |
| ----------------------- | ---------- | ------------ |
| Pitch and roll          | Arrow keys | Left stick   |
| Thrust                  | Space      | RT           |
| Turbo                   | Shift      | LT           |
| Bullets                 | X          | A            |
| Special weapon          | C          | B            |
| Next special            | V          | X            |
| Flares against missiles | E          | LB           |
| Pause / menu            | P / Esc    | Start / Back |

CONTROLS in the menu shows the rest. Browsers see a gamepad only after you press a
button on it, and keep the sound off until you press a key or click once.

I play with a PlayStation 4 controller and an 8BitDo Pro 2 in Firefox. If yours
has its buttons in the wrong places, change them in the menu under SETUP.

Explosions and lightning flash. Be careful if flashing light can give you seizures.

## Running it yourself

You need [Node.js](https://nodejs.org) in the version that `.nvmrc` names, or a
later one.

```sh
npm install
npm run dev
```

The project uses Three.js, Vite, JavaScript modules and Web Workers.

- [Architecture](docs/architecture.md): how the world, the picture, the game and
  the sound work
- [Hosting](docs/hosting.md): how to put the game on a server, also with online
  play for you and your friends
- [Glossary](docs/glossary.md): the words that the code uses

## Development & Disclaimer

This project was developed largely through AI-assisted coding workflows, driven by
a clear vision of what I wanted to create. It is a hobby project, not a hardened
product, and surely still has bugs.

## License and copyright

Rocket3D is released under the **GNU Affero General Public License v3.0**. See
[LICENSE.txt](LICENSE.txt) for the full text.

Copyright 2026 onwards JPH.

**NO WARRANTY**: This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
FITNESS FOR A PARTICULAR PURPOSE.

The game is built with [three.js](https://threejs.org) and
[stats.js](https://github.com/mrdoob/stats.js) (MIT License). The typeface is
[Exo 2](https://github.com/googlefonts/Exo-2.0), copyright 2013 The Exo 2 Project
Authors, under the [SIL Open Font License 1.1](public/assets/fonts/LICENSE.txt).
