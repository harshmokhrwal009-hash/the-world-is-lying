# THE WORLD IS LYING

A browser-based, third-person multiplayer tournament where up to 16 players compete across seven reality-bending stages.

## Current playable prototype

- Three-dimensional browser scene powered by Three.js.
- Third-person camera with mouse look.
- Keyboard movement: WASD / arrow keys.
- Space to jump; Shift to sprint or boost.
- Multiplayer rooms with five-character invite codes.
- Up to 16 players in a tournament.
- Seven different stages:
  1. The Impossible Run — floating sky-city parkour.
  2. The Living Objects — seekers hunt runners in a warehouse.
  3. The Last Island — survive across floating islands.
  4. Neon Overdrive — fast neon circuit race.
  5. The Memory Maze — memorize and cross a safe-tile route.
  6. Gravity Nightmare — floor-to-ceiling gravity course.
  7. The Reality Breaker — final race for the Reality Champion title.
- Server-managed qualification, elimination, timers and winner selection.
- A third-person player avatar and live remote-player positions.
- A cinematic dark sci-fi interface and procedural 3D environments.

## Controls

- **W / A / S / D** or arrow keys: move.
- **Mouse:** look around (click the 3D view to capture the mouse).
- **Space:** jump.
- **Shift:** sprint; in Neon Overdrive it also activates a short boost.

## Run locally

You need Node.js 18 or newer.

1. Clone or download this repository.
2. Open a terminal in the project folder.
3. Install the server dependencies:

   ```bash
   npm install
   ```

4. Start the server:

   ```bash
   npm start
   ```

5. Open http://localhost:3000.
6. Open the same address in another browser or device to test multiplayer.

The browser loads Three.js from jsDelivr, so an internet connection is needed for the 3D client.

## Project files

- `server.js` — Express, Socket.IO rooms, 16-player limit, stage timers and tournament qualification.
- `public/index.html` — home, lobby and game HUD.
- `public/styles.css` — responsive cinematic interface.
- `public/client.js` — Three.js world, third-person movement, stage maps and multiplayer client.
- `package.json` — server dependencies and start command.

## Prototype limitations

This is the first playable foundation, not a finished commercial game. The environments are procedurally built from 3D geometry rather than custom high-detail art assets. Movement and collision are lightweight browser-game physics. The tournament server currently stores rooms in memory, so active matches reset if the server restarts. Reconnection recovery, persistent accounts, matchmaking, audio, mobile touch controls, optimized assets and advanced anti-cheat are future work.
