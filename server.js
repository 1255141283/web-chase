const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const rooms = new Map();

function makeRoom(roomId) {
  return {
    roomId,
    players: [],
    watchers: [],
    state: null,
  };
}

function getOrCreateRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, makeRoom(roomId));
  }
  return rooms.get(roomId);
}

function summarizeRoom(room) {
  return {
    roomId: room.roomId,
    players: room.players.map((player) => ({
      id: player.id,
      side: player.side,
      name: player.name,
    })),
    watcherCount: room.watchers.length,
    state: room.state,
  };
}

function cleanupRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) {
    return;
  }
  if (room.players.length === 0 && room.watchers.length === 0) {
    rooms.delete(roomId);
  }
}

app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

io.on("connection", (socket) => {
  socket.on("room:list", () => {
    socket.emit(
      "room:list",
      Array.from(rooms.values()).map((room) => summarizeRoom(room))
    );
  });

  socket.on("room:join", ({ roomId, name }) => {
    if (!roomId) {
      socket.emit("room:error", "房间号不能为空");
      return;
    }

    const normalizedRoomId = String(roomId).trim().slice(0, 24);
    const playerName = String(name || "玩家").trim().slice(0, 16) || "玩家";
    const room = getOrCreateRoom(normalizedRoomId);
    const existing = room.players.find((player) => player.id === socket.id);

    if (existing) {
      socket.emit("room:joined", {
        room: summarizeRoom(room),
        role: "player",
        side: existing.side,
      });
      return;
    }

    let role = "watcher";
    let side = null;
    if (room.players.length < 2) {
      side = room.players.some((player) => player.side === "red") ? "black" : "red";
      room.players.push({ id: socket.id, side, name: playerName });
      role = "player";
    } else {
      room.watchers.push({ id: socket.id, name: playerName });
    }

    socket.join(normalizedRoomId);
    socket.data.roomId = normalizedRoomId;
    socket.data.role = role;
    socket.data.side = side;

    io.to(normalizedRoomId).emit("room:state", summarizeRoom(room));
    socket.emit("room:joined", { room: summarizeRoom(room), role, side });
  });

  socket.on("room:update", ({ roomId, state }) => {
    const activeRoomId = socket.data.roomId;
    if (!activeRoomId || activeRoomId !== roomId) {
      socket.emit("room:error", "房间状态不同步，请重新加入房间");
      return;
    }

    const room = rooms.get(roomId);
    if (!room) {
      socket.emit("room:error", "房间不存在");
      return;
    }

    const player = room.players.find((entry) => entry.id === socket.id);
    if (!player) {
      socket.emit("room:error", "观战者不能操作棋局");
      return;
    }

    if (room.players.length < 2) {
      socket.emit("room:error", "等待另一位玩家加入后再开始");
      return;
    }

    room.state = state;
    socket.to(roomId).emit("room:sync", state);
    io.to(roomId).emit("room:state", summarizeRoom(room));
  });

  socket.on("disconnect", () => {
    const roomId = socket.data.roomId;
    if (!roomId) {
      return;
    }
    const room = rooms.get(roomId);
    if (!room) {
      return;
    }

    room.players = room.players.filter((player) => player.id !== socket.id);
    room.watchers = room.watchers.filter((watcher) => watcher.id !== socket.id);

    if (room.players.length > 0) {
      io.to(roomId).emit("room:state", summarizeRoom(room));
    }
    cleanupRoom(roomId);
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => {
  console.log(`Chinese chess server listening on http://localhost:${port}`);
});
