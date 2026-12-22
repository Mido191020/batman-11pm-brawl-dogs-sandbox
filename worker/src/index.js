import { DurableObject } from "cloudflare:workers";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function sanitizeRoomCode(raw) {
  const cleaned = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.length < 4 || cleaned.length > 8) return null;
  return cleaned;
}

export class BrawlRoom extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    const upgradeHeader = request.headers.get("Upgrade");
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
      return new Response("Expected Upgrade: websocket", { status: 426, headers: CORS_HEADERS });
    }

    const code = sanitizeRoomCode(url.pathname.split("/").pop()) || "ROOM";
    const existing = this.ctx.getWebSockets();
    if (existing.length >= 2) {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      server.send(JSON.stringify({ type: "error", message: "Room is full" }));
      server.close(1008, "Room is full");
      return new Response(null, { status: 101, webSocket: client });
    }

    const hasHost = existing.some((s) => {
      const meta = s.deserializeAttachment();
      return meta && meta.role === "host";
    });
    const role = hasHost ? "guest" : "host";
    const pid = role === "host" ? "p1" : "p2";

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      pid,
      role,
      code,
      name: role === "host" ? "Host" : "Guest",
      suit: "vigilante",
      batStyle: null
    });

    server.send(JSON.stringify({ type: "welcome", pid, role, code }));
    this.broadcastRoomState(code);

    return new Response(null, { status: 101, webSocket: client });
  }

  getRoomPlayers() {
    const players = [];
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment();
      if (meta) {
        players.push({
          pid: meta.pid,
          role: meta.role,
          name: meta.name || meta.role,
          suit: meta.suit || "vigilante",
          batStyle: meta.batStyle || null
        });
      }
    }
    return players;
  }

  broadcast(payload, excludeWs = null) {
    const raw = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      try {
        ws.send(raw);
      } catch (_) {}
    }
  }

  broadcastRoomState(code) {
    this.broadcast({
      type: "room_state",
      code,
      players: this.getRoomPlayers()
    });
  }

  findByRole(role) {
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment();
      if (meta && meta.role === role) return ws;
    }
    return null;
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== "string" || message.length > 4096) return;
    let msg;
    try {
      msg = JSON.parse(message);
    } catch (_) {
      return;
    }
    const meta = ws.deserializeAttachment();
    if (!meta || !msg || !msg.type) return;

    if (msg.type === "join") {
      const rawStyle = msg.batStyle && typeof msg.batStyle === "object" ? msg.batStyle : null;
      const safeBatStyle = rawStyle ? {
        ears: String(rawStyle.ears || "classic").slice(0, 16),
        emblem: String(rawStyle.emblem || "wing").slice(0, 16),
        trim: String(rawStyle.trim || "").slice(0, 16)
      } : null;
      const updated = {
        ...meta,
        name: String(msg.name || meta.name || meta.role).trim().slice(0, 16) || meta.role,
        suit: String(msg.suit || "vigilante").slice(0, 24),
        batStyle: safeBatStyle
      };
      ws.serializeAttachment(updated);
      this.broadcastRoomState(meta.code);
      return;
    }

    if (msg.type === "start") {
      if (meta.role !== "host") return;
      this.broadcast({
        type: "start",
        arena: String(msg.arena || "gotham_tower"),
        seed: Number(msg.seed) || 1
      });
      return;
    }

    if (msg.type === "input") {
      if (meta.role !== "guest") return;
      const hostWs = this.findByRole("host");
      if (hostWs) {
        try {
          hostWs.send(JSON.stringify({ ...msg, type: "input" }));
        } catch (_) {}
      }
      return;
    }

    if (msg.type === "state") {
      if (meta.role !== "host") return;
      const guestWs = this.findByRole("guest");
      if (guestWs) {
        try {
          guestWs.send(JSON.stringify({ ...msg, type: "state" }));
        } catch (_) {}
      }
      return;
    }

    if (msg.type === "ping") {
      try {
        ws.send(JSON.stringify({ type: "pong", t: Number(msg.t) || 0 }));
      } catch (_) {}
      return;
    }

    if (msg.type === "event") {
      this.broadcast({ ...msg, type: "event", from: meta.role }, ws);
    }
  }

  handleDisconnect(ws) {
    const meta = ws.deserializeAttachment();
    if (!meta) return;
    this.broadcast({ type: "peer_left", role: meta.role }, ws);
    const players = [];
    for (const s of this.ctx.getWebSockets()) {
      if (s === ws) continue;
      const m = s.deserializeAttachment();
      if (m) players.push({ pid: m.pid, role: m.role, name: m.name || m.role, suit: m.suit || "vigilante", batStyle: m.batStyle || null });
    }
    this.broadcast({ type: "room_state", code: meta.code, players }, ws);
  }

  async webSocketClose(ws) {
    this.handleDisconnect(ws);
  }

  async webSocketError(ws) {
    this.handleDisconnect(ws);
    try { ws.close(1011, "error"); } catch (_) {}
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return new Response("ok", { status: 200, headers: CORS_HEADERS });
    }

    const match = url.pathname.match(/^\/room\/([A-Za-z0-9]{4,8})$/);
    if (match) {
      const code = sanitizeRoomCode(match[1]);
      if (!code) {
        return new Response("Invalid room code", { status: 400, headers: CORS_HEADERS });
      }
      const upgradeHeader = request.headers.get("Upgrade");
      if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
        return new Response("Expected Upgrade: websocket", { status: 426, headers: CORS_HEADERS });
      }
      const id = env.ROOMS.idFromName(code);
      const stub = env.ROOMS.get(id);
      return stub.fetch(request);
    }

    return new Response("batman-11pm-rooms ready", { status: 200, headers: CORS_HEADERS });
  }
};
