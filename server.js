const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
const PORT = process.env.PORT || 3000;

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true, game: "THE WORLD IS LYING" }));

const STAGES = [
  { name: "THE IMPOSSIBLE RUN", mode: "race", description: "Sprint across a broken sky-city. Jump gaps, dodge moving barriers and reach the portal.", qualify: 12, duration: 75 },
  { name: "THE LIVING OBJECTS", mode: "hide", description: "Two seekers hunt the runners inside a shifting warehouse. Stay out of reach until the clock ends.", qualify: 9, duration: 65 },
  { name: "THE LAST ISLAND", mode: "survival", description: "Stay on the floating islands as the arena becomes more dangerous. Falling means elimination.", qualify: 7, duration: 65 },
  { name: "NEON OVERDRIVE", mode: "race", description: "Race the neon circuit. Hold SHIFT for a short boost and take the cleanest line to the finish.", qualify: 5, duration: 75 },
  { name: "THE MEMORY MAZE", mode: "memory", description: "Memorize the safe tiles, then cross the disappearing grid. One wrong tile and you're out.", qualify: 3, duration: 70 },
  { name: "GRAVITY NIGHTMARE", mode: "gravity", description: "Gravity flips between floor and ceiling. Adapt, jump and reach the exit before everyone else.", qualify: 2, duration: 75 },
  { name: "THE REALITY BREAKER", mode: "final", description: "The final two face the unstable course. Reach the central portal first to become Reality Champion.", qualify: 1, duration: 90 }
];

const rooms = new Map();
function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}
function cleanName(value) {
  return String(value || "Player").trim().replace(/[<>]/g, "").slice(0, 16) || "Player";
}
function activePlayers(room) {
  return [...room.players.values()].filter(p => p.alive);
}
function publicRoom(room) {
  const stage = STAGES[room.stageIndex] || null;
  return {
    code: room.code, hostId: room.hostId, status: room.status,
    stageIndex: room.stageIndex, totalStages: STAGES.length, stage,
    stageStartedAt: room.stageStartedAt, stageDeadline: room.stageDeadline,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, score: p.score, alive: p.alive,
      finished: p.finished, progress: p.progress, role: p.role, tags: p.tags,
      x: p.x, y: p.y, z: p.z
    })),
    activeCount: activePlayers(room).length,
    winnerId: room.winnerId,
    lastStageResult: room.lastStageResult
  };
}
function sendRoom(room) {
  io.to(room.code).emit("room:update", publicRoom(room));
}
function sendPositions(room) {
  io.to(room.code).volatile.emit("players:positions", [...room.players.values()].map(p => ({
    id: p.id, x: p.x, y: p.y, z: p.z, alive: p.alive, role: p.role, finished: p.finished
  })));
}
function rankPlayers(players) {
  return [...players].sort((a, b) =>
    Number(b.finished) - Number(a.finished) ||
    b.progress - a.progress ||
    b.tags - a.tags ||
    b.score - a.score
  );
}
function clearStageTimer(room) {
  if (room.timer) clearTimeout(room.timer);
  room.timer = null;
}
function startStage(room, index, qualifiedIds) {
  clearStageTimer(room);
  room.stageIndex = index;
  room.status = "playing";
  room.stageStartedAt = Date.now();
  const stage = STAGES[index];
  room.stageDeadline = room.stageStartedAt + stage.duration * 1000;
  room.lastStageResult = null;
  const active = [...room.players.values()].filter(p => qualifiedIds.has(p.id));
  for (const p of room.players.values()) {
    p.alive = qualifiedIds.has(p.id);
    p.finished = false;
    p.progress = 0;
    p.tags = 0;
    p.role = "runner";
    p.x = (Math.random() - 0.5) * 4;
    p.y = 1;
    // Spawn safely on the first platform instead of beyond its edge.
    p.z = 18 + Math.random() * 2;
  }
  if (index === 1 && active.length > 2) {
    const shuffled = [...active].sort(() => Math.random() - 0.5);
    shuffled.slice(0, 2).forEach(p => { p.role = "seeker"; });
  }
  sendRoom(room);
  room.timer = setTimeout(() => finishStage(room.code), stage.duration * 1000);
  if (room.timer.unref) room.timer.unref();
}
function finishStage(code) {
  const room = rooms.get(code);
  if (!room || room.status !== "playing") return;
  clearStageTimer(room);
  const stage = STAGES[room.stageIndex];
  const ranked = rankPlayers(activePlayers(room));
  const qualified = ranked.slice(0, stage.qualify);
  if (room.stageIndex === STAGES.length - 1) {
    const winner = qualified[0] || rankPlayers([...room.players.values()])[0];
    room.winnerId = winner ? winner.id : null;
    room.status = "finished";
    room.lastStageResult = { stage: stage.name, qualified: winner ? [winner.id] : [] };
    if (winner) winner.score += 1000;
    sendRoom(room);
    return;
  }
  const qualifiedIds = new Set(qualified.map(p => p.id));
  for (const p of room.players.values()) {
    if (!qualifiedIds.has(p.id)) p.alive = false;
    else p.score += 100;
  }
  room.lastStageResult = { stage: stage.name, qualified: qualified.map(p => p.id) };
  startStage(room, room.stageIndex + 1, qualifiedIds);
}
function maybeAdvance(room) {
  if (room.status !== "playing") return;
  const stage = STAGES[room.stageIndex];
  const active = activePlayers(room);
  const finished = active.filter(p => p.finished).length;
  if (stage.mode === "race" || stage.mode === "gravity" || stage.mode === "memory" || stage.mode === "final") {
    if (finished >= stage.qualify) finishStage(room.code);
  } else if (active.length <= stage.qualify) {
    finishStage(room.code);
  }
}

io.on("connection", socket => {
  socket.on("room:create", ({ name } = {}, done = () => {}) => {
    let code = makeCode();
    while (rooms.has(code)) code = makeCode();
    const room = {
      code, hostId: socket.id, status: "lobby", stageIndex: -1,
      stageStartedAt: null, stageDeadline: null, timer: null,
      players: new Map(), winnerId: null, lastStageResult: null
    };
    room.players.set(socket.id, {
      id: socket.id, name: cleanName(name), score: 0, alive: true,
      finished: false, progress: 0, role: "runner", tags: 0, x: 0, y: 1, z: 22
    });
    rooms.set(code, room);
    socket.join(code);
    done({ ok: true, code });
    sendRoom(room);
  });

  socket.on("room:join", ({ code, name } = {}, done = () => {}) => {
    code = String(code || "").trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return done({ ok: false, error: "Room not found. Check the code." });
    if (room.status !== "lobby") return done({ ok: false, error: "This tournament has already started." });
    if (room.players.size >= 16) return done({ ok: false, error: "This tournament is full (16 players maximum)." });
    room.players.set(socket.id, {
      id: socket.id, name: cleanName(name), score: 0, alive: true,
      finished: false, progress: 0, role: "runner", tags: 0, x: 0, y: 1, z: 22
    });
    socket.join(code);
    done({ ok: true, code });
    sendRoom(room);
  });

  socket.on("game:start", ({ code } = {}, done = () => {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.hostId !== socket.id) return done({ ok: false, error: "Only the host can start." });
    if (room.players.size < 2) return done({ ok: false, error: "At least 2 players are needed." });
    const ids = new Set(room.players.keys());
    done({ ok: true });
    startStage(room, 0, ids);
  });

  socket.on("player:update", ({ code, x, y, z, progress, alive, finished } = {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    const player = room && room.players.get(socket.id);
    if (!room || room.status !== "playing" || !player || !player.alive) return;
    const safe = n => Number.isFinite(Number(n)) ? Math.max(-200, Math.min(200, Number(n))) : 0;
    player.x = safe(x); player.y = safe(y); player.z = safe(z);
    player.progress = Math.max(player.progress, Math.max(0, Math.min(100, safe(progress))));
    if (alive === false) player.alive = false;
    if (finished === true) {
      player.finished = true;
      player.progress = 100;
      player.score += 25;
    }
    if (room.stageIndex === 1 && player.role === "seeker" && player.alive) {
      for (const target of activePlayers(room)) {
        if (target.id === player.id || target.role === "seeker") continue;
        const distance = Math.hypot(player.x - target.x, player.y - target.y, player.z - target.z);
        if (distance < 2.5) {
          target.alive = false;
          player.tags += 1;
          player.score += 50;
        }
      }
    }
    maybeAdvance(room);
    sendPositions(room);
  });

  socket.on("disconnect", () => {
    for (const [code, room] of rooms) {
      if (!room.players.has(socket.id)) continue;
      room.players.delete(socket.id);
      if (room.players.size === 0) {
        clearStageTimer(room);
        rooms.delete(code);
      } else {
        if (room.hostId === socket.id) room.hostId = room.players.keys().next().value;
        if (room.status === "playing") maybeAdvance(room);
        sendRoom(room);
      }
    }
  });
});

server.listen(PORT, () => console.log(`THE WORLD IS LYING running on port ${PORT}`));
