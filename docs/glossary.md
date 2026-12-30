# Rocket3D

A browser-based voxel flight game.

## Language

**Pad**:
A round deck with a column of light over it, which repairs any ship that flies slowly inside.
_Avoid_: landing, docking.

**Base**:
A pad that belongs to the team whose guards are on it, and is free without any. It works only for that team.
_Avoid_: flag, zone, control point.

**Ship**:
A rocket with its flight, damage and weapons, whoever flies it.

**View**:
What one player sees and hears of their ship: a picture on the screen with its camera and instruments. Two players on one computer have a view each.
_Avoid_: viewport, player screen.

**Livery**:
The name and colors of a ship.

**Rival**:
A computer-flown rocket that looks and flies like the player's. It roams, attacks, breaks off, and hunts a ship that went out of sight.
_Avoid_: enemy, drone.

**Dogfight**:
A match of five minutes with points for bringing ships down, all against all or in teams. Without a match, ships fly freely.

**Team**:
Ships that fight together. They share a livery and their points, and their weapons spare each other.
_Avoid_: group, squad.

**Side**:
Who can win a dogfight: a team or, all against all, a single ship.

**Opponent**:
A ship of another team, whoever flies it.

**Room**:
Where players at different computers meet to fly in the same level. Known by its name.
_Avoid_: lobby, server, session.

**Family code**:
The one password that lets a player into any room.

**Seat**:
The place of a player in a room, 0 to 7. It decides the color of the ship.

**Remote ship**:
A ship that somebody flies at another computer.

**Special**:
Any weapon but the bullets. A pilot takes three along and has one of them ready.
_Avoid_: secondary, power-up.

**Loadout**:
The three specials that a pilot takes along.

**Trooper**:
A little soldier that a ship drops on a parachute. It fights on its own for that ship.
_Avoid_: enemy, unit.

**Guard**:
A trooper with a base as its post. All guards of a base are its garrison.

**Cannon**:
The gun on the pad of a base, which works as long as the base has guards.
_Avoid_: turret, flak.

**Leader**:
The one ship with the most points in a dogfight. It is worth double, and the arrow that points to it has a golden rim.

**Flyers**:
A level's flocks of birds, bats, butterflies or fireflies. Decoration, never a threat.

**Flora**:
The ferns, glowing lanterns and hanging strands that grow on a level's moss and grass, and the creepers: long leafy bunches that hang from rock.
_Avoid_: mushroom.

**Motes**:
Small things drifting in a level's air, such as petals, that make speed visible.

**Backdrop**:
The painted scenery far outside a level, in rings that give parallax. Ships never reach it.

**Window**:
A hole in the outer wall of a cave level that shows the backdrop.

**Impact frame**:
One inverted black-and-white picture shown when something blows up nearby.

**Liquid**:
A flat surface of water or lava. Water can be flown through; lava hurts.

**Element**:
A part of a level that moves ships or shows where they are: a wind, a vent, a black hole, a portal, a storm, a whirlpool or the veins. Ships can throw black holes as well.
_Avoid_: hazard, trap, power-up.

**Wind**:
A stream of air along a path that carries ships with it.

**Vent**:
A shaft of hot air over lava. Some vents erupt from time to time.

**Portal**:
Two rings that lead into each other.

**Vein**:
A seam of light that sleeps in dark rock. It wakes in the color of a ship that passes, and in every wave of light that runs through the rock.

**Heart**:
The place in a level with veins from which a wave of light runs out at every beat.

**Fall**:
Falling water or lava. Ships can fly through it; a lava fall burns.

**Stamp**:
A voxel shape, such as a crystal or a tree, rasterized onto the base terrain.

**Rubble**:
Voxels that a blast throws out. Most of it settles and becomes terrain again.
_Avoid_: loot, particles.

**Loose part**:
Terrain that a blast has cut off from everything that held it. It falls.

**Scorch**:
What heat does to terrain: plants and wood catch fire, rock turns to embers and then to char.

**Tile, section, chunk**:
The units of generation, re-meshing and voxel storage, from large to small. Sizes are in `src/world/dimensions.js`.
