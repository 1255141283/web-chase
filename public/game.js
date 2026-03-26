(function () {
  const socket = window.io();
  const canvas = document.getElementById("board");
  const ctx = canvas.getContext("2d");

  const BOARD = { cols: 9, rows: 10, cell: 74, paddingX: 64, paddingY: 66 };
  const PIECE_LABELS = {
    king: "帅",
    advisor: "仕",
    elephant: "相",
    horse: "马",
    rook: "车",
    cannon: "炮",
    pawn: "兵",
    black_king: "将",
    black_advisor: "士",
    black_elephant: "象",
    black_pawn: "卒",
  };
  const PIECE_VALUES = {
    king: 10000,
    advisor: 120,
    elephant: 120,
    horse: 350,
    rook: 650,
    cannon: 350,
    pawn: 140,
  };

  const app = {
    mode: "local",
    mySide: "red",
    roomId: "",
    onlineRole: null,
    onlinePlayers: [],
    selected: null,
    game: null,
    aiDepth: 2,
    aiSide: "black",
    status: "等待落子",
  };

  const modeTabs = document.getElementById("modeTabs");
  const modePanels = {
    local: document.getElementById("modeLocal"),
    ai: document.getElementById("modeAi"),
    online: document.getElementById("modeOnline"),
  };
  const modeLabel = document.getElementById("modeLabel");
  const turnLabel = document.getElementById("turnLabel");
  const statusLabel = document.getElementById("statusLabel");
  const onlineLabel = document.getElementById("onlineLabel");
  const lastMoveLabel = document.getElementById("lastMoveLabel");
  const moveList = document.getElementById("moveList");
  const rematchButton = document.getElementById("rematchButton");

  function makeInitialBoard() {
    const board = Array.from({ length: BOARD.rows }, () =>
      Array.from({ length: BOARD.cols }, () => null)
    );
    const place = (x, y, side, type) => {
      board[y][x] = { side, type };
    };

    ["rook", "horse", "elephant", "advisor", "king", "advisor", "elephant", "horse", "rook"].forEach(
      (type, x) => place(x, 9, "red", type)
    );
    place(1, 7, "red", "cannon");
    place(7, 7, "red", "cannon");
    [0, 2, 4, 6, 8].forEach((x) => place(x, 6, "red", "pawn"));

    ["rook", "horse", "elephant", "advisor", "king", "advisor", "elephant", "horse", "rook"].forEach(
      (type, x) => place(x, 0, "black", type)
    );
    place(1, 2, "black", "cannon");
    place(7, 2, "black", "cannon");
    [0, 2, 4, 6, 8].forEach((x) => place(x, 3, "black", "pawn"));

    return board;
  }

  function cloneBoard(board) {
    return board.map((row) => row.map((piece) => (piece ? { ...piece } : null)));
  }

  function createGame() {
    return {
      board: makeInitialBoard(),
      turn: "red",
      winner: null,
      history: [],
      checked: null,
    };
  }

  function inBounds(x, y) {
    return x >= 0 && x < BOARD.cols && y >= 0 && y < BOARD.rows;
  }

  function getPiece(board, x, y) {
    return inBounds(x, y) ? board[y][x] : null;
  }

  function setPiece(board, x, y, piece) {
    board[y][x] = piece;
  }

  function sideName(side) {
    return side === "red" ? "红方" : "黑方";
  }

  function crossedRiver(side, y) {
    return side === "red" ? y <= 4 : y >= 5;
  }

  function palaceContains(side, x, y) {
    const minY = side === "red" ? 7 : 0;
    const maxY = side === "red" ? 9 : 2;
    return x >= 3 && x <= 5 && y >= minY && y <= maxY;
  }

  function getPieceLabel(piece) {
    if (!piece) return "";
    if (piece.side === "black") {
      return PIECE_LABELS[`black_${piece.type}`] || PIECE_LABELS[piece.type];
    }
    return PIECE_LABELS[piece.type];
  }

  function findKing(board, side) {
    for (let y = 0; y < BOARD.rows; y += 1) {
      for (let x = 0; x < BOARD.cols; x += 1) {
        const piece = board[y][x];
        if (piece && piece.side === side && piece.type === "king") {
          return { x, y };
        }
      }
    }
    return null;
  }

  function pathClearStraight(board, from, to) {
    if (from.x !== to.x && from.y !== to.y) {
      return null;
    }
    const cells = [];
    if (from.x === to.x) {
      const step = from.y < to.y ? 1 : -1;
      for (let y = from.y + step; y !== to.y; y += step) {
        if (board[y][from.x]) cells.push(board[y][from.x]);
      }
    } else {
      const step = from.x < to.x ? 1 : -1;
      for (let x = from.x + step; x !== to.x; x += step) {
        if (board[from.y][x]) cells.push(board[from.y][x]);
      }
    }
    return cells;
  }

  function facingKings(board) {
    const red = findKing(board, "red");
    const black = findKing(board, "black");
    if (!red || !black || red.x !== black.x) return false;
    for (let y = Math.min(red.y, black.y) + 1; y < Math.max(red.y, black.y); y += 1) {
      if (board[y][red.x]) return false;
    }
    return true;
  }

  function isPseudoLegalMove(board, from, to) {
    if (!inBounds(from.x, from.y) || !inBounds(to.x, to.y)) return false;
    const piece = getPiece(board, from.x, from.y);
    const target = getPiece(board, to.x, to.y);
    if (!piece || (target && target.side === piece.side)) return false;

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    switch (piece.type) {
      case "king":
        if (target && target.type === "king" && from.x === to.x) {
          return pathClearStraight(board, from, to).length === 0;
        }
        return palaceContains(piece.side, to.x, to.y) && absDx + absDy === 1;
      case "advisor":
        return palaceContains(piece.side, to.x, to.y) && absDx === 1 && absDy === 1;
      case "elephant":
        if (absDx !== 2 || absDy !== 2) return false;
        if (piece.side === "red" && to.y < 5) return false;
        if (piece.side === "black" && to.y > 4) return false;
        return !getPiece(board, from.x + dx / 2, from.y + dy / 2);
      case "horse":
        if (!((absDx === 1 && absDy === 2) || (absDx === 2 && absDy === 1))) return false;
        if (absDx === 2) return !getPiece(board, from.x + dx / 2, from.y);
        return !getPiece(board, from.x, from.y + dy / 2);
      case "rook": {
        const blockers = pathClearStraight(board, from, to);
        return blockers !== null && blockers.length === 0;
      }
      case "cannon": {
        const blockers = pathClearStraight(board, from, to);
        if (blockers === null) return false;
        if (target) return blockers.length === 1;
        return blockers.length === 0;
      }
      case "pawn":
        if (piece.side === "red") {
          if (dy === -1 && dx === 0) return true;
          return crossedRiver(piece.side, from.y) && dy === 0 && absDx === 1;
        }
        if (dy === 1 && dx === 0) return true;
        return crossedRiver(piece.side, from.y) && dy === 0 && absDx === 1;
      default:
        return false;
    }
  }

  function applyMoveToBoard(board, from, to) {
    const nextBoard = cloneBoard(board);
    const moving = getPiece(nextBoard, from.x, from.y);
    const captured = getPiece(nextBoard, to.x, to.y);
    setPiece(nextBoard, from.x, from.y, null);
    setPiece(nextBoard, to.x, to.y, moving);
    return { board: nextBoard, captured };
  }

  function isInCheck(board, side) {
    const kingPos = findKing(board, side);
    if (!kingPos) return true;
    if (facingKings(board)) return true;
    const opponent = side === "red" ? "black" : "red";
    for (let y = 0; y < BOARD.rows; y += 1) {
      for (let x = 0; x < BOARD.cols; x += 1) {
        const piece = board[y][x];
        if (piece && piece.side === opponent && isPseudoLegalMove(board, { x, y }, kingPos)) {
          return true;
        }
      }
    }
    return false;
  }

  function getLegalMoves(board, side) {
    const moves = [];
    for (let y = 0; y < BOARD.rows; y += 1) {
      for (let x = 0; x < BOARD.cols; x += 1) {
        const piece = board[y][x];
        if (!piece || piece.side !== side) continue;
        for (let ty = 0; ty < BOARD.rows; ty += 1) {
          for (let tx = 0; tx < BOARD.cols; tx += 1) {
            const from = { x, y };
            const to = { x: tx, y: ty };
            if (!isPseudoLegalMove(board, from, to)) continue;
            const candidate = applyMoveToBoard(board, from, to).board;
            if (!isInCheck(candidate, side)) moves.push({ from, to });
          }
        }
      }
    }
    return moves;
  }

  function posLabel(pos) {
    return `${pos.x + 1}${String.fromCharCode(65 + pos.y)}`;
  }

  function moveNotation(move, piece, captured) {
    const sideLabel = piece.side === "red" ? "红" : "黑";
    const captureLabel = captured ? `吃${getPieceLabel(captured)}` : "走";
    return `${sideLabel}${getPieceLabel(piece)} ${posLabel(move.from)}-${posLabel(move.to)} ${captureLabel}`;
  }

  function makeMove(game, from, to) {
    const piece = getPiece(game.board, from.x, from.y);
    if (!piece || piece.side !== game.turn || game.winner) return null;
    if (!isPseudoLegalMove(game.board, from, to)) return null;

    const applied = applyMoveToBoard(game.board, from, to);
    if (isInCheck(applied.board, piece.side)) return null;

    const opponent = piece.side === "red" ? "black" : "red";
    const legalAfter = getLegalMoves(applied.board, opponent);
    const winner = legalAfter.length === 0 ? piece.side : null;
    const checked = !winner && isInCheck(applied.board, opponent) ? opponent : null;
    const entry = {
      from,
      to,
      piece,
      captured: applied.captured,
      notation: moveNotation({ from, to }, piece, applied.captured),
    };

    return {
      board: applied.board,
      turn: opponent,
      winner,
      checked,
      history: [...game.history, entry],
    };
  }

  function evaluateBoard(board, side) {
    let score = 0;
    for (let y = 0; y < BOARD.rows; y += 1) {
      for (let x = 0; x < BOARD.cols; x += 1) {
        const piece = board[y][x];
        if (!piece) continue;
        const base = PIECE_VALUES[piece.type];
        const advance = piece.type === "pawn" ? (piece.side === "red" ? 9 - y : y) * 12 : 0;
        const signed = base + advance;
        score += piece.side === side ? signed : -signed;
      }
    }
    return score;
  }

  function minimax(board, turn, depth, rootSide, alpha, beta) {
    const moves = getLegalMoves(board, turn);
    if (depth === 0 || moves.length === 0) {
      if (moves.length === 0) {
        return { score: turn === rootSide ? -99999 : 99999, move: null };
      }
      return { score: evaluateBoard(board, rootSide), move: null };
    }

    let bestMove = null;
    if (turn === rootSide) {
      let bestScore = -Infinity;
      for (const move of moves) {
        const nextBoard = applyMoveToBoard(board, move.from, move.to).board;
        const result = minimax(
          nextBoard,
          turn === "red" ? "black" : "red",
          depth - 1,
          rootSide,
          alpha,
          beta
        );
        if (result.score > bestScore) {
          bestScore = result.score;
          bestMove = move;
        }
        alpha = Math.max(alpha, bestScore);
        if (beta <= alpha) break;
      }
      return { score: bestScore, move: bestMove };
    }

    let bestScore = Infinity;
    for (const move of moves) {
      const nextBoard = applyMoveToBoard(board, move.from, move.to).board;
      const result = minimax(
        nextBoard,
        turn === "red" ? "black" : "red",
        depth - 1,
        rootSide,
        alpha,
        beta
      );
      if (result.score < bestScore) {
        bestScore = result.score;
        bestMove = move;
      }
      beta = Math.min(beta, bestScore);
      if (beta <= alpha) break;
    }
    return { score: bestScore, move: bestMove };
  }

  function aiMoveIfNeeded() {
    if (app.mode !== "ai" || app.game.winner || app.game.turn !== app.aiSide) return;
    app.status = "AI 思考中...";
    syncUi();
    window.setTimeout(() => {
      const result = minimax(app.game.board, app.aiSide, app.aiDepth, app.aiSide, -Infinity, Infinity);
      if (!result.move) return;
      const next = makeMove(app.game, result.move.from, result.move.to);
      if (!next) return;
      app.game = next;
      app.status = next.winner
        ? `${sideName(next.winner)}获胜`
        : next.checked
          ? `${sideName(next.checked)}被将军`
          : "等待落子";
      syncUi();
    }, 220);
  }

  function onlineMatchReady() {
    return app.onlineRole === "player" && app.onlinePlayers.length === 2;
  }

  function resetGame() {
    app.selected = null;
    app.game = createGame();
    app.status = app.mode === "online" ? "等待对方加入" : "等待落子";
    syncUi();
    pushOnlineState();
    if (app.mode === "ai" && app.mySide !== app.game.turn) aiMoveIfNeeded();
  }

  function canControlSide(side) {
    if (app.mode === "local") return true;
    if (app.mode === "ai") return app.mySide === side;
    if (app.mode === "online") return onlineMatchReady() && app.mySide === side;
    return false;
  }

  function eventToCell(event) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (event.clientX - rect.left) * scaleX;
    const y = (event.clientY - rect.top) * scaleY;
    const col = Math.round((x - BOARD.paddingX) / BOARD.cell);
    const row = Math.round((y - BOARD.paddingY) / BOARD.cell);
    if (!inBounds(col, row)) return null;
    const snapX = BOARD.paddingX + col * BOARD.cell;
    const snapY = BOARD.paddingY + row * BOARD.cell;
    if (Math.abs(x - snapX) > BOARD.cell * 0.42 || Math.abs(y - snapY) > BOARD.cell * 0.42) return null;
    return { x: col, y: row };
  }

  function handleBoardClick(event) {
    const pos = eventToCell(event);
    if (!pos) return;
    if (app.mode === "online" && !onlineMatchReady()) {
      app.status = "等待对方加入后开始";
      syncUi();
      return;
    }

    const piece = getPiece(app.game.board, pos.x, pos.y);
    const currentTurn = app.game.turn;
    if (!canControlSide(currentTurn) || app.game.winner) return;

    if (app.selected) {
      const next = makeMove(app.game, app.selected, pos);
      if (next) {
        app.game = next;
        app.selected = null;
        app.status = next.winner
          ? `${sideName(next.winner)}获胜`
          : next.checked
            ? `${sideName(next.checked)}被将军`
            : "等待落子";
        syncUi();
        pushOnlineState();
        aiMoveIfNeeded();
        return;
      }
    }

    if (piece && piece.side === currentTurn && canControlSide(piece.side)) {
      app.selected = pos;
    } else {
      app.selected = null;
    }
    draw();
  }

  function drawBoardGrid() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#e6c89b";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#8d5b2e";
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);

    ctx.lineWidth = 2;
    for (let row = 0; row < BOARD.rows; row += 1) {
      const y = BOARD.paddingY + row * BOARD.cell;
      ctx.beginPath();
      ctx.moveTo(BOARD.paddingX, y);
      ctx.lineTo(BOARD.paddingX + BOARD.cell * (BOARD.cols - 1), y);
      ctx.stroke();
    }

    for (let col = 0; col < BOARD.cols; col += 1) {
      const x = BOARD.paddingX + col * BOARD.cell;
      ctx.beginPath();
      ctx.moveTo(x, BOARD.paddingY);
      ctx.lineTo(x, BOARD.paddingY + BOARD.cell * 4);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, BOARD.paddingY + BOARD.cell * 5);
      ctx.lineTo(x, BOARD.paddingY + BOARD.cell * 9);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(BOARD.paddingX + BOARD.cell * 3, BOARD.paddingY);
    ctx.lineTo(BOARD.paddingX + BOARD.cell * 5, BOARD.paddingY + BOARD.cell * 2);
    ctx.moveTo(BOARD.paddingX + BOARD.cell * 5, BOARD.paddingY);
    ctx.lineTo(BOARD.paddingX + BOARD.cell * 3, BOARD.paddingY + BOARD.cell * 2);
    ctx.moveTo(BOARD.paddingX + BOARD.cell * 3, BOARD.paddingY + BOARD.cell * 7);
    ctx.lineTo(BOARD.paddingX + BOARD.cell * 5, BOARD.paddingY + BOARD.cell * 9);
    ctx.moveTo(BOARD.paddingX + BOARD.cell * 5, BOARD.paddingY + BOARD.cell * 7);
    ctx.lineTo(BOARD.paddingX + BOARD.cell * 3, BOARD.paddingY + BOARD.cell * 9);
    ctx.stroke();

    ctx.fillStyle = "rgba(111, 57, 15, 0.14)";
    ctx.fillRect(BOARD.paddingX, BOARD.paddingY + BOARD.cell * 4, BOARD.cell * 8, BOARD.cell);
    ctx.fillStyle = "#7d4021";
    ctx.font = "700 34px 'Noto Serif SC'";
    ctx.textAlign = "center";
    ctx.fillText("楚 河", BOARD.paddingX + BOARD.cell * 2, BOARD.paddingY + BOARD.cell * 4.65);
    ctx.fillText("汉 界", BOARD.paddingX + BOARD.cell * 6, BOARD.paddingY + BOARD.cell * 4.65);
  }

  function drawPiece(x, y, piece, selected) {
    const cx = BOARD.paddingX + x * BOARD.cell;
    const cy = BOARD.paddingY + y * BOARD.cell;
    ctx.beginPath();
    ctx.fillStyle = selected ? "#f5e2bf" : "#f8ebd0";
    ctx.strokeStyle = piece.side === "red" ? "#a63324" : "#2e2a27";
    ctx.lineWidth = selected ? 5 : 3;
    ctx.arc(cx, cy, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.strokeStyle = "rgba(93, 56, 30, 0.25)";
    ctx.lineWidth = 1.5;
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = piece.side === "red" ? "#ad3b2e" : "#242221";
    ctx.font = "700 28px 'Noto Serif SC'";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(getPieceLabel(piece), cx, cy + 1);
  }

  function drawHints() {
    if (!app.selected) return;
    for (let y = 0; y < BOARD.rows; y += 1) {
      for (let x = 0; x < BOARD.cols; x += 1) {
        if (!makeMove(app.game, app.selected, { x, y })) continue;
        ctx.beginPath();
        ctx.fillStyle = "rgba(68, 126, 82, 0.35)";
        ctx.arc(BOARD.paddingX + x * BOARD.cell, BOARD.paddingY + y * BOARD.cell, 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function draw() {
    drawBoardGrid();
    drawHints();
    for (let y = 0; y < BOARD.rows; y += 1) {
      for (let x = 0; x < BOARD.cols; x += 1) {
        const piece = app.game.board[y][x];
        if (!piece) continue;
        const selected = app.selected && app.selected.x === x && app.selected.y === y;
        drawPiece(x, y, piece, selected);
      }
    }
  }

  function syncMoveList() {
    moveList.innerHTML = "";
    app.game.history
      .slice()
      .reverse()
      .forEach((move) => {
        const item = document.createElement("li");
        item.textContent = move.notation;
        moveList.appendChild(item);
      });
    lastMoveLabel.textContent = app.game.history.length
      ? app.game.history[app.game.history.length - 1].notation
      : "暂无";
  }

  function syncUi() {
    const modeNames = {
      local: "本地双人",
      ai: "人机对战",
      online: "联机房间",
    };
    if (app.mode === "online" && app.onlineRole === "player" && app.onlinePlayers.length < 2 && !app.game.winner) {
      app.status = "等待对方加入";
    }
    modeLabel.textContent = modeNames[app.mode];
    turnLabel.textContent = app.game.winner ? `${sideName(app.game.winner)}胜` : sideName(app.game.turn);
    statusLabel.textContent = app.status;
    onlineLabel.textContent =
      app.mode === "online" && app.roomId
        ? `${app.roomId} / ${app.onlineRole === "watcher" ? "观战" : sideName(app.mySide)}`
        : "未加入房间";
    rematchButton.classList.toggle("hidden", !app.game.winner);
    syncMoveList();
    draw();
  }

  function exportState() {
    return {
      board: app.game.board,
      turn: app.game.turn,
      winner: app.game.winner,
      history: app.game.history,
      checked: app.game.checked,
    };
  }

  function hydrateState(state) {
    app.selected = null;
    app.game = {
      board: state.board,
      turn: state.turn,
      winner: state.winner,
      history: state.history || [],
      checked: state.checked || null,
    };
    app.status = state.winner
      ? `${sideName(state.winner)}获胜`
      : state.checked
        ? `${sideName(state.checked)}被将军`
        : "等待落子";
    syncUi();
  }

  function pushOnlineState() {
    if (app.mode !== "online" || !app.roomId || !onlineMatchReady()) return;
    socket.emit("room:update", {
      roomId: app.roomId,
      state: exportState(),
    });
  }

  function randomRoomId() {
    const seed = Math.random().toString(36).slice(2, 8).toUpperCase();
    return `ROOM-${seed}`;
  }

  function switchToOnlinePanel() {
    app.mode = "online";
    document.querySelectorAll(".tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.mode === "online");
    });
    Object.entries(modePanels).forEach(([mode, panel]) => {
      panel.classList.toggle("hidden", mode !== "online");
    });
  }

  function joinOnlineRoom(roomId) {
    const name = document.getElementById("playerName").value.trim();
    if (!roomId) {
      app.status = "请输入房间号";
      syncUi();
      return;
    }
    app.roomId = roomId;
    socket.emit("room:join", { roomId, name });
  }

  function bindEvents() {
    modeTabs.addEventListener("click", (event) => {
      const button = event.target.closest(".tab");
      if (!button) return;
      const nextMode = button.dataset.mode;
      document.querySelectorAll(".tab").forEach((tab) => {
        tab.classList.toggle("active", tab === button);
      });
      Object.entries(modePanels).forEach(([mode, panel]) => {
        panel.classList.toggle("hidden", mode !== nextMode);
      });
      app.mode = nextMode;
      app.onlineRole = null;
      app.roomId = "";
      app.selected = null;
      resetGame();
    });

    document.getElementById("restartLocal").addEventListener("click", () => {
      app.mode = "local";
      resetGame();
    });

    document.getElementById("restartAi").addEventListener("click", () => {
      app.mode = "ai";
      app.mySide = document.getElementById("aiSide").value;
      app.aiSide = app.mySide === "red" ? "black" : "red";
      app.aiDepth = Number(document.getElementById("aiDepth").value);
      resetGame();
    });

    document.getElementById("createRoom").addEventListener("click", async () => {
      switchToOnlinePanel();
      const roomIdInput = document.getElementById("roomId");
      const nextRoomId = roomIdInput.value.trim() || randomRoomId();
      roomIdInput.value = nextRoomId;
      joinOnlineRoom(nextRoomId);

      const url = `${window.location.origin}/?room=${encodeURIComponent(nextRoomId)}`;
      try {
        await navigator.clipboard.writeText(url);
        app.status = "房间已创建，链接已复制";
      } catch (_error) {
        app.status = `房间已创建：${nextRoomId}`;
      }
      syncUi();
    });

    document.getElementById("joinRoom").addEventListener("click", () => {
      switchToOnlinePanel();
      joinOnlineRoom(document.getElementById("roomId").value.trim());
    });

    document.getElementById("roomId").addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        switchToOnlinePanel();
        joinOnlineRoom(event.currentTarget.value.trim());
      }
    });

    document.getElementById("copyRoomLink").addEventListener("click", async () => {
      const roomId = document.getElementById("roomId").value.trim();
      if (!roomId) {
        app.status = "先输入房间号";
        syncUi();
        return;
      }
      const url = `${window.location.origin}/?room=${encodeURIComponent(roomId)}`;
      try {
        await navigator.clipboard.writeText(url);
        app.status = "房间链接已复制";
      } catch (_error) {
        app.status = url;
      }
      syncUi();
    });

    document.getElementById("resetMatch").addEventListener("click", () => {
      if (app.mode === "online" && app.onlineRole !== "player") {
        app.status = "观战模式不能重置对局";
        syncUi();
        return;
      }
      app.selected = null;
      resetGame();
    });

    rematchButton.addEventListener("click", () => {
      if (!app.game.winner) return;
      if (app.mode === "online" && app.onlineRole !== "player") {
        app.status = "观战模式不能开始新对局";
        syncUi();
        return;
      }
      app.selected = null;
      resetGame();
    });

    canvas.addEventListener("click", handleBoardClick);

    socket.on("connect", () => {
      const params = new URLSearchParams(window.location.search);
      const roomId = params.get("room");
      if (roomId) document.getElementById("roomId").value = roomId;
    });

    socket.on("room:joined", ({ room, role, side }) => {
      app.mode = "online";
      app.roomId = room.roomId;
      app.onlineRole = role;
      app.mySide = side || app.mySide;
      app.onlinePlayers = room.players;

      if (room.state) {
        hydrateState(room.state);
        return;
      }

      app.game = createGame();
      if (role === "watcher") {
        app.status = "正在观战";
      } else if (room.players.length < 2) {
        app.status = "等待对方加入";
      } else {
        app.status = "双方已就绪，红方先行";
      }
      syncUi();
    });

    socket.on("room:sync", (state) => {
      hydrateState(state);
    });

    socket.on("room:state", (room) => {
      if (room.roomId !== app.roomId) return;
      app.onlinePlayers = room.players;
      if (app.onlineRole === "watcher") {
        app.status = "正在观战";
      } else if (room.players.length < 2) {
        app.status = "等待对方加入";
      } else if (!room.state || app.game.history.length === 0) {
        app.status = "双方已就绪，红方先行";
      }
      syncUi();
    });

    socket.on("room:error", (message) => {
      app.status = message;
      syncUi();
    });
  }

  app.game = createGame();
  bindEvents();
  syncUi();
})();
