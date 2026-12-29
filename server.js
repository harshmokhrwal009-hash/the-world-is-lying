const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
const PORT = process.env.PORT || 3000;

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true, game: "THE WORLD IS LYING", mode: "action-adventure" }));

const rooms = new Map();
const ENEMY_IDS = ["sentinel-1","sentinel-2","sentinel-3","sentinel-4","sentinel-5"];
const START_ENEMIES = Object.fromEntries(ENEMY_IDS.map(id => [id, 100]));

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}
function cleanName(value) {
  return String(value || "Player").trim().replace(/[<>]/g, "").slice(0, 16) || "Player";
}
function publicRoom(room) {
  return {
    code: room.code, hostId: room.hostId, status: room.status,
    mission: room.mission, players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, x: p.x, y: p.y, z: p.z, yaw: p.yaw, health: p.health
    })),
    enemies: room.enemies
  };
}
function sendRoom(room) { io.to(room.code).emit("room:update", publicRoom(room)); }

io.on("connection", socket => {
  socket.on("room:create", ({ name } = {}, done = () => {}) => {
    let code = makeCode();
    while (rooms.has(code)) code = makeCode();
    const room = {
      code, hostId: socket.id, status: "lobby", mission: "THE LOST CITY",
      players: new Map(), enemies: { ...START_ENEMIES }
    };
    room.players.set(socket.id, { id: socket.id, name: cleanName(name), x: 0, y: 0, z: 12, yaw: 0, health: 100 });
    rooms.set(code, room);
    socket.join(code);
    done({ ok: true, code });
    sendRoom(room);
  });

  socket.on("room:join", ({ code, name } = {}, done = () => {}) => {
    code = String(code || "").trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return done({ ok: false, error: "Room not found. Check the code." });
    if (room.status !== "lobby") return done({ ok: false, error: "This mission has already started." });
    if (room.players.size >= 4) return done({ ok: false, error: "This co-op room is full (4 players maximum)." });
    room.players.set(socket.id, { id: socket.id, name: cleanName(name), x: Math.random()*3-1.5, y: 0, z: 12, yaw: 0, health: 100 });
    socket.join(code);
    done({ ok: true, code });
    sendRoom(room);
  });

  socket.on("game:start", ({ code } = {}, done = () => {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.hostId !== socket.id) return done({ ok: false, error: "Only the room host can start." });
    if (room.status !== "lobby") return done({ ok: false, error: "Mission already started." });
    room.status = "playing";
    room.enemies = { ...START_ENEMIES };
    for (const p of room.players.values()) { p.x = Math.random()*3-1.5; p.y = 0; p.z = 12; p.health = 100; }
    done({ ok: true });
    sendRoom(room);
  });

  socket.on("player:update", ({ code, x, y, z, yaw, health } = {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    const player = room && room.players.get(socket.id);
    if (!room || room.status !== "playing" || !player) return;
    const safe = (n, min, max) => Number.isFinite(Number(n)) ? Math.max(min, Math.min(max, Number(n))) : 0;
    player.x = safe(x, -250, 250); player.y = safe(y, -20, 80); player.z = safe(z, -250, 250);
    player.yaw = safe(yaw, -100, 100); player.health = safe(health, 0, 100);
    socket.to(room.code).volatile.emit("player:position", player);
  });

  socket.on("enemy:damage", ({ code, enemyId, amount } = {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.status !== "playing" || !room.players.has(socket.id) || !ENEMY_IDS.includes(enemyId)) return;
    const damage = Math.max(0, Math.min(60, Number(amount) || 0));
    room.enemies[enemyId] = Math.max(0, (room.enemies[enemyId] ?? 100) - damage);
    io.to(room.code).emit("enemy:update", { enemyId, health: room.enemies[enemyId] });
    if (Object.values(room.enemies).every(h => h <= 0)) {
      io.to(room.code).emit("core:unlocked", { mission: room.mission });
    }
  });

  socket.on("mission:extract", ({ code } = {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.status !== "playing" || !room.players.has(socket.id)) return;
    if (!Object.values(room.enemies).every(h => h <= 0)) return;
    room.status = "completed";
    io.to(room.code).emit("mission:complete", { mission: room.mission });
    sendRoom(room);
  });

  socket.on("disconnect", () => {
    for (const [code, room] of rooms) {
      if (!room.players.has(socket.id)) continue;
      room.players.delete(socket.id);
      if (room.players.size === 0) rooms.delete(code);
      else {
        if (room.hostId === socket.id) room.hostId = room.players.keys().next().value;
        sendRoom(room);
      }
    }
  });
});

server.listen(PORT, () => console.log(`THE WORLD IS LYING action server running on port ${PORT}`));
