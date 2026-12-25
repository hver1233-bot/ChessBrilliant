const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true, methods: ["GET", "POST"] }, pingInterval: 25000, pingTimeout: 20000 });
const PORT = process.env.PORT || 3000;
const rooms = new Map();
app.get("/health", (_req, res) => res.json({ ok: true, rooms: rooms.size }));
app.use(express.static(__dirname));
app.get("/", (_req, res) => res.sendFile(__dirname + "/chess_3d_pro.html"));
function makeCode() { let code; do { code = crypto.randomBytes(3).toString("hex").toUpperCase(); } while (rooms.has(code)); return code; }
function cleanRoom(code) { return String(code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8); }
function attachPlayer(socket, room, color) {
  room.players[color] = socket.id; socket.data.roomCode = room.code; socket.data.color = color; socket.join(room.code);
  socket.emit("roomJoined", { roomCode: room.code, color, state: room.state, opponentConnected: !!room.players[color === "w" ? "b" : "w"] });
  socket.to(room.code).emit("opponentStatus", { connected: true });
}
io.on("connection", (socket) => {
  socket.on("createRoom", (initialState, reply) => {
    const code = makeCode();
    const room = { code, players: { w: null, b: null }, turn: "w", state: initialState || null, updatedAt: Date.now() };
    rooms.set(code, room); attachPlayer(socket, room, "w");
    if (typeof reply === "function") reply({ ok: true, roomCode: code });
  });
  socket.on("joinRoom", (rawCode, reply) => {
    const code = cleanRoom(rawCode), room = rooms.get(code);
    if (!room) return typeof reply === "function" && reply({ ok: false, error: "Комната не найдена. Проверь код." });
    const color = !room.players.b ? "b" : (!room.players.w ? "w" : null);
    if (!color) return typeof reply === "function" && reply({ ok: false, error: "В этой комнате уже два игрока." });
    attachPlayer(socket, room, color);
    if (typeof reply === "function") reply({ ok: true, roomCode: code, color });
  });
  socket.on("reconnectRoom", ({ roomCode, color } = {}, reply) => {
    const code = cleanRoom(roomCode), room = rooms.get(code);
    if (!room || !["w", "b"].includes(color)) return typeof reply === "function" && reply({ ok: false, error: "Не удалось восстановить комнату." });
    if (room.players[color] && room.players[color] !== socket.id) return typeof reply === "function" && reply({ ok: false, error: "Это место уже занято другим подключением." });
    attachPlayer(socket, room, color);
    if (typeof reply === "function") reply({ ok: true, roomCode: code, color });
  });
  socket.on("state", (payload) => {
    const code = socket.data.roomCode, color = socket.data.color, room = rooms.get(code);
    if (!room || !color || room.players[color] !== socket.id) return;
    const state = payload && payload.state;
    if (!state || !Array.isArray(state.board) || state.board.length !== 8) return;
    if (room.turn !== color || state.turn !== (color === "w" ? "b" : "w")) {
      socket.emit("syncError", { message: "Ход уже изменился. Синхронизируем позицию." });
      socket.emit("stateUpdate", { state: room.state }); return;
    }
    room.state = state; room.turn = state.turn; room.updatedAt = Date.now();
    socket.to(code).emit("stateUpdate", { state, lastMove: payload.lastMove || null });
  });
  socket.on("leaveRoom", () => {
    const code = socket.data.roomCode, color = socket.data.color, room = rooms.get(code);
    if (room && color && room.players[color] === socket.id) room.players[color] = null;
    socket.leave(code); socket.to(code).emit("opponentStatus", { connected: false });
    socket.data.roomCode = null; socket.data.color = null;
  });
  socket.on("disconnect", () => {
    const code = socket.data.roomCode, color = socket.data.color, room = rooms.get(code);
    if (room && color && room.players[color] === socket.id) room.players[color] = null;
    if (room) socket.to(code).emit("opponentStatus", { connected: false });
  });
});
server.listen(PORT, "0.0.0.0", () => console.log("ChessBrilliant multiplayer server listening on " + PORT));
