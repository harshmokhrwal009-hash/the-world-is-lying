const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true, game: "THE WORLD IS LYING" }));

const rooms = new Map();
const challenges = [
  {
    title: "THE EMPTY STATION",
    story: "A station camera shows a train arriving at 08:10. The station clock says 08:10 too. But the platform announcement claims the next train is in 20 minutes.",
    question: "Which detail is the contradiction?",
    clues: ["The camera and station clock show the same time.", "The announcement says the next train is in 20 minutes.", "The station has a platform."],
    answer: 1,
    explanation: "If a train has just arrived, the announcement may still be true—but the evidence does not prove it. The safest conclusion is that the announcement is the suspicious clue."
  },
  {
    title: "THE BACKWARDS WEATHER",
    story: "A town report says it rained all night. A garden sensor recorded completely dry soil at sunrise. A nearby river is at its usual level.",
    question: "What should you investigate first?",
    clues: ["Whether the garden sensor was working.", "The colour of the town hall roof.", "How many people live in the town."],
    answer: 0,
    explanation: "The sensor is the direct measurement that conflicts with the report. Check its reliability before deciding which source is wrong."
  },
  {
    title: "THE MISSING MINUTE",
    story: "Three witnesses describe a hallway event. One says it lasted two minutes, another says three, and a recording is labelled as a one-minute clip.",
    question: "Which evidence is strongest to verify next?",
    clues: ["The recording's original timestamp and duration.", "The witnesses' favourite colour.", "The hallway decoration."],
    answer: 0,
    explanation: "Check the original recording metadata. A label or memory can be mistaken, so verify the source before drawing a conclusion."
  }
];

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}
function publicRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    status: room.status,
    round: room.round,
    totalRounds: challenges.length,
    current: room.current ? {
      title: room.current.title,
      story: room.current.story,
      question: room.current.question,
      clues: room.current.clues
    } : null,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, score: p.score, answered: p.answered
    })),
    revealed: room.reveal,
    result: room.reveal && room.current ? {
      answer: room.current.answer,
      explanation: room.current.explanation
    } : null
  };
}
function sendRoom(room) {
  io.to(room.code).emit("room:update", publicRoom(room));
}
function cleanName(value) {
  return String(value || "Player").trim().replace(/[<>]/g, "").slice(0, 16) || "Player";
}

io.on("connection", socket => {
  socket.on("room:create", ({ name } = {}, done = () => {}) => {
    let code = makeCode();
    while (rooms.has(code)) code = makeCode();
    const room = {
      code, hostId: socket.id, status: "lobby", round: 0,
      current: null, players: new Map(), reveal: false
    };
    room.players.set(socket.id, { id: socket.id, name: cleanName(name), score: 0, answered: false });
    rooms.set(code, room);
    socket.join(code);
    done({ ok: true, code });
    sendRoom(room);
  });

  socket.on("room:join", ({ code, name } = {}, done = () => {}) => {
    code = String(code || "").trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return done({ ok: false, error: "Room not found. Check the code and try again." });
    if (room.status !== "lobby") return done({ ok: false, error: "This game has already started." });
    if (room.players.size >= 8) return done({ ok: false, error: "This room is full (8 players maximum)." });
    room.players.set(socket.id, { id: socket.id, name: cleanName(name), score: 0, answered: false });
    socket.join(code);
    done({ ok: true, code });
    sendRoom(room);
  });

  socket.on("game:start", ({ code } = {}, done = () => {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.hostId !== socket.id) return done({ ok: false, error: "Only the host can start the game." });
    if (room.players.size < 1) return done({ ok: false, error: "At least one player is needed." });
    room.status = "playing";
    room.round = 0;
    room.current = challenges[0];
    room.reveal = false;
    for (const p of room.players.values()) p.answered = false;
    done({ ok: true });
    sendRoom(room);
  });

  socket.on("game:answer", ({ code, choice } = {}, done = () => {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    const player = room && room.players.get(socket.id);
    if (!room || room.status !== "playing" || room.reveal || !player || player.answered) {
      return done({ ok: false, error: "You cannot answer right now." });
    }
    const selected = Number(choice);
    if (!Number.isInteger(selected) || selected < 0 || selected > 2) return done({ ok: false, error: "Choose one clue." });
    player.answered = true;
    const correct = selected === room.current.answer;
    if (correct) player.score += 100;
    done({ ok: true, correct, points: correct ? 100 : 0 });
    sendRoom(room);
  });

  socket.on("game:reveal", ({ code } = {}, done = () => {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.hostId !== socket.id || room.status !== "playing") return done({ ok: false });
    room.reveal = true;
    io.to(room.code).emit("game:result", {
      answer: room.current.answer,
      explanation: room.current.explanation,
      players: [...room.players.values()].map(p => ({ name: p.name, score: p.score }))
    });
    done({ ok: true });
    sendRoom(room);
  });

  socket.on("game:next", ({ code } = {}, done = () => {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.hostId !== socket.id || room.status !== "playing" || !room.reveal) return done({ ok: false });
    room.round += 1;
    if (room.round >= challenges.length) {
      room.status = "finished";
      room.current = null;
      done({ ok: true, finished: true });
      sendRoom(room);
      return;
    }
    room.current = challenges[room.round];
    room.reveal = false;
    for (const p of room.players.values()) p.answered = false;
    done({ ok: true });
    sendRoom(room);
  });

  socket.on("disconnect", () => {
    for (const [code, room] of rooms) {
      if (!room.players.has(socket.id)) continue;
      room.players.delete(socket.id);
      if (room.players.size === 0) {
        rooms.delete(code);
      } else {
        if (room.hostId === socket.id) room.hostId = room.players.keys().next().value;
        sendRoom(room);
      }
    }
  });
});

server.listen(PORT, () => console.log(`THE WORLD IS LYING running on port ${PORT}`));
