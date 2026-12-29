const socket = io();
const $ = id => document.getElementById(id);
let roomCode = "";
let isHost = false;
let latestRoom = null;
let hasAnswered = false;

function showScreen(id) {
  ["home", "lobby", "game", "finished"].forEach(name => $(name).classList.toggle("hidden", name !== id));
}
function nameValue() { return $("playerName").value.trim() || "Investigator"; }
function showError(id, message) { $(id).textContent = message || ""; }
function renderPlayers(target, players, scores = true) {
  target.innerHTML = "";
  [...players].sort((a,b) => b.score - a.score).forEach((p, index) => {
    const row = document.createElement("div");
    row.className = "player";
    const left = document.createElement("span");
    left.textContent = (index === 0 && scores ? "★ " : "") + p.name + (p.id === socket.id ? " (YOU)" : "");
    const right = document.createElement("span");
    right.className = scores ? "score" : "";
    right.textContent = scores ? p.score + " PTS" : (p.answered ? "ANSWERED" : "THINKING");
    row.append(left, right);
    target.appendChild(row);
  });
}
function createRoom() {
  showError("homeError", "");
  socket.emit("room:create", { name: nameValue() }, result => {
    if (!result?.ok) return showError("homeError", "Could not create a room. Please try again.");
    roomCode = result.code;
    isHost = true;
    showScreen("lobby");
  });
}
function joinRoom() {
  showError("homeError", "");
  const code = $("roomCode").value.trim().toUpperCase();
  if (code.length !== 5) return showError("homeError", "Enter the five-character room code.");
  socket.emit("room:join", { code, name: nameValue() }, result => {
    if (!result?.ok) return showError("homeError", result?.error || "Could not join room.");
    roomCode = result.code;
    isHost = false;
    showScreen("lobby");
  });
}
$("createBtn").addEventListener("click", createRoom);
$("joinBtn").addEventListener("click", joinRoom);
$("roomCode").addEventListener("input", e => e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,5));
$("startBtn").addEventListener("click", () => socket.emit("game:start", { code: roomCode }, r => { if (!r?.ok) $("lobbyNote").textContent = "Could not start the game."; }));
$("revealBtn").addEventListener("click", () => socket.emit("game:reveal", { code: roomCode }));
$("nextBtn").addEventListener("click", () => socket.emit("game:next", { code: roomCode }));
$("homeBtn").addEventListener("click", () => { roomCode = ""; latestRoom = null; showScreen("home"); });
socket.on("room:update", room => {
  latestRoom = room;
  roomCode = room.code;
  $("roomCodeLabel").textContent = room.code;
  $("bigRoomCode").textContent = room.code;
  $("gameRoomCode").textContent = room.code;
  $("playerCount").textContent = room.players.length + " / 8";
  isHost = room.hostId === socket.id;
  if (room.status === "lobby") {
    showScreen("lobby");
    renderPlayers($("playerList"), room.players);
    $("startBtn").classList.toggle("hidden", !isHost);
    $("lobbyNote").textContent = isHost ? "You are the host. Start when everyone is ready." : "Waiting for the host to start the investigation.";
  } else if (room.status === "playing") {
    showScreen("game");
    $("roundNumber").textContent = String(room.round + 1).padStart(2,"0") + " / " + room.totalRounds;
    $("caseTitle").textContent = room.current.title;
    $("storyText").textContent = room.current.story;
    $("questionText").textContent = room.current.question;
    const me = room.players.find(p => p.id === socket.id);
    $("revealBtn").classList.toggle("hidden", !isHost || room.revealed);
    $("nextBtn").classList.toggle("hidden", !isHost || !room.revealed);
    $("resultBox").classList.toggle("hidden", !room.revealed);
    $("resultBox").textContent = room.result ? "CASE NOTES: " + room.result.explanation : "";
    $("answerStatus").textContent = room.revealed ? "The findings are in." : (me?.answered ? "Your answer is locked. Wait for the reveal." : "Choose the clue that seems least reliable.");
    renderPlayers($("gamePlayers"), room.players);
    $("yourScore").textContent = room.players.find(p => p.id === socket.id)?.score || 0;
    if (!window.currentRound || window.currentRound !== room.round) {
      window.currentRound = room.round;
      hasAnswered = false;
      $("choices").innerHTML = "";
      room.current.clues.forEach((clue, index) => {
        const button = document.createElement("button");
        button.className = "choice";
        const number = document.createElement("span");
        number.textContent = "0" + (index + 1);
        const text = document.createElement("div");
        text.textContent = clue;
        button.append(number, text);
        button.addEventListener("click", () => {
          if (hasAnswered) return;
          hasAnswered = true;
          document.querySelectorAll(".choice").forEach(b => b.disabled = true);
          button.classList.add("selected");
          socket.emit("game:answer", { code: roomCode, choice: index }, result => {
            $("answerStatus").textContent = result?.correct ? "Correct. +100 points." : result?.error || "Not quite. Wait for the reveal.";
          });
        });
        $("choices").appendChild(button);
      });
    }
  } else if (room.status === "finished") {
    showScreen("finished");
    renderPlayers($("finalPlayers"), room.players);
  }
});
socket.on("game:result", result => {
  $("resultBox").classList.remove("hidden");
  $("resultBox").textContent = "CASE NOTES: " + result.explanation;
  $("answerStatus").textContent = "The findings are in.";
  $("revealBtn").classList.add("hidden");
  $("nextBtn").classList.toggle("hidden", !isHost);
  if (latestRoom) renderPlayers($("gamePlayers"), latestRoom.players);
});
socket.on("connect_error", () => showError("homeError", "Connection problem. Refresh the page and try again."));
