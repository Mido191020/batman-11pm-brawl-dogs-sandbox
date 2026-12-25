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
  static MAX_ROOM_PLAYERS = 4;
  static SEAT_PIDS = ["p1", "p2", "p3", "p4"];
  static GUEST_EVENT_KINDS = new Set(["emote", "rematch_req"]);
  static HOST_EVENT_KINDS = new Set(["fx", "match_end", "emote", "rematch_req"]);
  static RATE_WINDOW_MS = 1000;
  static RATE_MAX_MSGS = 400;

  static formatPlayer(meta) {
    return {
      pid: meta.pid,
      role: meta.role,
      name: meta.name || meta.role,
      suit: meta.suit || "vigilante",
      batStyle: meta.batStyle || null
    };
  }

  async fetch(request) {
    const url = new URL(request.url);
    const upgradeHeader = request.headers.get("Upgrade");
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
      return new Response("Expected Upgrade: websocket", { status: 426, headers: CORS_HEADERS });
    }

    const code = sanitizeRoomCode(url.pathname.split("/").pop());
    if (!code) {
      return new Response(JSON.stringify({ type: "error", message: "Invalid room code" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }
    const existing = this.ctx.getWebSockets().filter((s) => {
      const m = s.deserializeAttachment();
      return m && !m.disconnected;
    });
    const inActiveMatch = existing.some((s) => !!s.deserializeAttachment()?.inMatch);
    if (existing.length >= BrawlRoom.MAX_ROOM_PLAYERS || inActiveMatch) {
      const reason = inActiveMatch ? "Match already in progress" : "Room is full";
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      server.send(JSON.stringify({ type: "error", message: reason }));
      server.close(1008, reason);
      return new Response(null, { status: 101, webSocket: client });
    }

    const usedPids = new Set(existing.map((s) => s.deserializeAttachment()?.pid));
    const hasHost = existing.some((s) => s.deserializeAttachment()?.role === "host");
    const role = hasHost ? "guest" : "host";
    const pid = !hasHost && !usedPids.has("p1")
      ? "p1"
      : (BrawlRoom.SEAT_PIDS.find((id) => !usedPids.has(id)) || `p${existing.length + 1}`);

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      pid,
      role,
      code,
      name: role === "host" ? "Host" : pid.toUpperCase(),
      suit: "vigilante",
      batStyle: null,
      inMatch: false,
      disconnected: false
    });

    server.send(JSON.stringify({ type: "welcome", pid, role, code }));
    this.broadcastRoomState(code);

    return new Response(null, { status: 101, webSocket: client });
  }

  getRoomPlayers() {
    const players = [];
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment();
      if (meta && !meta.disconnected) players.push(BrawlRoom.formatPlayer(meta));
    }
    players.sort((a, b) => BrawlRoom.SEAT_PIDS.indexOf(a.pid) - BrawlRoom.SEAT_PIDS.indexOf(b.pid));
    return players;
  }

  broadcast(payload, excludeWs = null) {
    const raw = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      const meta = ws.deserializeAttachment();
      if (meta && meta.disconnected) continue;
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
      if (meta && !meta.disconnected && meta.role === role) return ws;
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
    let meta = ws.deserializeAttachment();
    if (!meta || meta.disconnected || !msg || !msg.type) return;

    const now = Date.now();
    const rateMap = this._rateMap || (this._rateMap = new WeakMap());
    const rate = rateMap.get(ws) || { rateStart: now, rateCount: 0 };
    const rateStart = Number.isFinite(rate.rateStart) ? rate.rateStart : now;
    const inSameWindow = (now - rateStart) < BrawlRoom.RATE_WINDOW_MS;
    const rateCount = inSameWindow ? (Number(rate.rateCount) || 0) + 1 : 1;
    const nextRateStart = inSameWindow ? rateStart : now;
    rateMap.set(ws, { rateStart: nextRateStart, rateCount });
    if (rateCount > BrawlRoom.RATE_MAX_MSGS) {
      return;
    }

    if (msg.type === "join") {
      if (meta.inMatch === true) return;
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
      if (meta.inMatch) return;
      const liveSockets = this.ctx.getWebSockets().filter((s) => {
        const m = s.deserializeAttachment();
        return m && !m.disconnected;
      });
      if (liveSockets.length < 2 || liveSockets.length > BrawlRoom.MAX_ROOM_PLAYERS) return;
      for (const s of liveSockets) {
        const m = s.deserializeAttachment();
        if (m && !m.disconnected) s.serializeAttachment({ ...m, inMatch: true });
      }
      this.broadcast({
        type: "start",
        arena: String(msg.arena || "gotham_tower"),
        seed: Number(msg.seed) || 1,
        players: this.getRoomPlayers()
      });
      return;
    }

    if (msg.type === "input") {
      if (meta.role !== "guest") return;
      const hostWs = this.findByRole("host");
      if (hostWs) {
        try {
          // Stamp authoritative sender pid from attachment; ignore any guest-supplied pid.
          hostWs.send(JSON.stringify({ ...msg, type: "input", pid: meta.pid }));
        } catch (_) {}
      }
      return;
    }

    if (msg.type === "state") {
      if (meta.role !== "host") return;
      const liveGuests = this.ctx.getWebSockets().filter((s) => {
        const m = s.deserializeAttachment();
        return m && !m.disconnected && m.role === "guest";
      });
      for (const s of liveGuests) {
        try {
          s.send(message);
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
      if (!BrawlRoom.HOST_EVENT_KINDS.has(msg.kind)) return;
      if ((msg.kind === "match_end" || msg.kind === "fx") && meta.role !== "host") return;
      if (meta.role !== "host" && !BrawlRoom.GUEST_EVENT_KINDS.has(msg.kind)) return;
      if (msg.kind === "match_end") {
        if (!meta.inMatch) return;
        const liveSockets = this.ctx.getWebSockets().filter((s) => {
          const m = s.deserializeAttachment();
          return m && !m.disconnected;
        });
        for (const s of liveSockets) {
          const m = s.deserializeAttachment();
          s.serializeAttachment({ ...m, inMatch: false });
        }
      }
      const eventPayload = {
        type: "event",
        kind: msg.kind,
        from: meta.role,
        pid: meta.pid
      };
      if (msg.kind === "emote" && (msg.emote === "laugh" || msg.emote === "batman" || msg.emote === "shock")) {
        eventPayload.emote = msg.emote;
      }
      if (meta.role === "host") {
        if (msg.kind === "fx") {
          eventPayload.fx = String(msg.fx || "").slice(0, 16);
          eventPayload.x = Number.isFinite(Number(msg.x)) ? Number(msg.x) : 0;
          eventPayload.y = Number.isFinite(Number(msg.y)) ? Number(msg.y) : 0;
          if (msg.color !== undefined) eventPayload.color = String(msg.color).slice(0, 16);
          if (msg.label !== undefined) eventPayload.label = String(msg.label).slice(0, 24);
          eventPayload.heavy = !!msg.heavy;
        } else if (msg.kind === "match_end") {
          eventPayload.winnerId = String(msg.winnerId || "").slice(0, 16);
          if (msg.reason !== undefined) eventPayload.reason = String(msg.reason).slice(0, 80);
        }
      }
      this.broadcast(eventPayload, ws);
    }
  }

  handleDisconnect(ws) {
    const meta = ws.deserializeAttachment();
    if (!meta || meta.disconnected) return;
    // The same socket may receive both an error and a close notification.
    ws.serializeAttachment({ ...meta, disconnected: true });
    const wasInMatch = !!meta.inMatch;
    // The closing socket is already marked disconnected above, so live sockets exclude it.
    const remaining = this.ctx.getWebSockets()
      .filter((s) => {
        const m = s.deserializeAttachment();
        return m && !m.disconnected;
      })
      .map((s) => ({ ws: s, meta: s.deserializeAttachment() }));
    remaining.sort((a, b) => BrawlRoom.SEAT_PIDS.indexOf(a.meta.pid) - BrawlRoom.SEAT_PIDS.indexOf(b.meta.pid));
    const endMatchForAll = meta.role === "host" || remaining.length < 2;
    if (endMatchForAll) {
      for (const entry of remaining) {
        if (entry.meta.inMatch) {
          entry.meta = { ...entry.meta, inMatch: false };
          entry.ws.serializeAttachment(entry.meta);
        }
      }
    }
    // Only promote surviving Guest to Host in lobby/post-match (never mid-match!)
    if (!wasInMatch && meta.role === "host" && remaining.length > 0 && !remaining[0].meta.inMatch) {
      const survivor = remaining[0];
      const promoted = { ...survivor.meta, role: "host", pid: "p1", inMatch: false };
      survivor.ws.serializeAttachment(promoted);
      survivor.meta = promoted;
      try {
        survivor.ws.send(JSON.stringify({ type: "welcome", pid: "p1", role: "host", code: meta.code }));
      } catch (_) {}
    }
    this.broadcast({ type: "peer_left", role: meta.role, pid: meta.pid }, ws);
    this.broadcast({
      type: "room_state",
      code: meta.code,
      players: remaining.map(({ meta: m }) => BrawlRoom.formatPlayer(m))
    }, ws);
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
