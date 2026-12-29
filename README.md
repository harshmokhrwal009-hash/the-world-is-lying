# THE WORLD IS LYING

A multiplayer mystery browser game where players investigate strange reports, compare clues, and decide which evidence deserves further scrutiny.

## Current prototype

- Create a private room or join with a five-character code.
- Play with up to 8 people in a room.
- Host-controlled rounds and case reveals.
- Three mystery cases in the first prototype.
- Live player list and scoring (+100 for a correct answer).
- Final ranking.
- Responsive dark, futuristic interface.

## Run locally

You need Node.js 18 or newer.

1. Clone or download this repository.
2. Open a terminal in the project folder.
3. Install dependencies:

   ```bash
   npm install
   ```

4. Start the server:

   ```bash
   npm start
   ```

5. Open http://localhost:3000 in your browser.
6. Open the same address in another browser/device on the same network to test multiplayer locally.

## Project files

- `server.js` — Express and Socket.IO multiplayer server.
- `public/index.html` — game screens and interface.
- `public/styles.css` — visual design and responsive layout.
- `public/client.js` — browser-side multiplayer interactions.
- `package.json` — dependencies and run scripts.

## Important

This is an early playable prototype. It currently stores rooms in server memory, so rooms and scores reset when the server restarts. Public online multiplayer requires deploying the Node.js server to a host that supports persistent WebSocket connections.
