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

// Random per-tab id. It lets a dropped player reclaim the same seat, and it is
// never sent to the other players.
function sanitizeSid(raw) {
  const sid = String(raw || "");
  return /^[A-Za-z0-9]{8,32}$/.test(sid) ? sid : null;
}

// A trim colour makes every player's browser paint and keep new pictures. Only real colours pass.
function cleanTrim(raw) {
  return typeof raw === "string" && /^(#[0-9a-fA-F]{6})?$/.test(raw) ? raw : "";
}

export class BrawlRoom extends DurableObject {
  static MAX_ROOM_PLAYERS = 4;
  static SEAT_PIDS = ["p1", "p2", "p3", "p4"];
  static GUEST_EVENT_KINDS = new Set(["emote", "rematch_req"]);
  static HOST_EVENT_KINDS = new Set(["fx", "match_end", "emote", "rematch_req"]);
  static RATE_WINDOW_MS = 1000;
  static RATE_MAX_MSGS = 400;
  // Current clients ping every 2-5s. A socket silent for this long is a dead phone.
  static GHOST_MS = 30000;
  static GHOST_SWEEP_MS = 5000;
  // The time of the last message is kept with the socket, so it outlives a sleeping room.
  static SEEN_SAVE_MS = 10000;

  static formatPlayer(meta) {
    return {
      pid: meta.pid,
      role: meta.role,
      name: meta.name || meta.role,
      suit: meta.suit || "vigilante",
      batStyle: meta.batStyle || null,
      playing: !!meta.inMatch
    };
  }

  liveSockets() {
    return this.ctx.getWebSockets().filter((s) => {
      const m = s.deserializeAttachment();
      return m && !m.disconnected;
    });
  }

  // Runs on traffic, never on a timer, so an idle room can still hibernate.
  dropGhosts(now) {
    if (now - (this._sweptAt || 0) < BrawlRoom.GHOST_SWEEP_MS) return;
    this._sweptAt = now;
    for (const s of this.liveSockets()) {
      const m = s.deserializeAttachment();
      // Older clients do not ping in the lobby, so silence proves nothing there.
      if (!m || m.disconnected || !m.sid) continue;
      const last = Math.max(Number(m.lastSeenAt) || 0, this._seen?.get(s) || 0);
      // After hibernation the persisted timestamp may lag real activity by nearly
      // SEEN_SAVE_MS. Only the in-memory timestamp can use the exact deadline.
      const grace = this._seen?.has(s) ? 0 : BrawlRoom.SEEN_SAVE_MS;
      if (!last) {
        s.serializeAttachment({ ...m, lastSeenAt: now });
        (this._seen || (this._seen = new WeakMap())).set(s, now);
      } else if (now - last > BrawlRoom.GHOST_MS + grace) {
        this.handleDisconnect(s);
        try { s.close(1001, "Timed out"); } catch (_) {}
      }
    }
  }

  // The same browser tab came back before the server noticed the old socket die.
  dropStaleTwin(sid) {
    for (const s of this.liveSockets()) {
      const m = s.deserializeAttachment();
      if (!m || m.disconnected || m.sid !== sid) continue;
      this.handleDisconnect(s);
      try {
        s.send(JSON.stringify({ type: "error", message: "This seat was opened in another tab" }));
        s.close(1008, "Replaced");
      } catch (_) {}
    }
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
    const now = Date.now();
    const sid = sanitizeSid(url.searchParams?.get("sid"));
    this.dropGhosts(now);
    if (sid) this.dropStaleTwin(sid);

    const existing = this.liveSockets();
    if (existing.length >= BrawlRoom.MAX_ROOM_PLAYERS) {
      const reason = "Room is full";
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      server.send(JSON.stringify({ type: "error", message: reason }));
      server.close(1008, reason);
      return new Response(null, { status: 101, webSocket: client });
    }

    const usedPids = new Set(existing.map((s) => s.deserializeAttachment()?.pid));
    const hostWs = this.findByRole("host");
    const hostMeta = hostWs ? hostWs.deserializeAttachment() : null;
    // Only the host socket carries the running match: losing the host ends it.
    const match = (hostMeta && hostMeta.match) || null;
    const isFree = (id) => !usedPids.has(id);
    const resumePid = match && sid
      ? BrawlRoom.SEAT_PIDS.find((id) => match.sids[id] === sid && isFree(id)) || null
      : null;

    const role = hostWs ? "guest" : "host";
    // A late joiner avoids seats a dropped fighter may still come back to.
    const pid = resumePid
      || (!hostWs && isFree("p1") ? "p1" : null)
      || (match && BrawlRoom.SEAT_PIDS.find((id) => isFree(id) && !match.sids[id]))
      || BrawlRoom.SEAT_PIDS.find(isFree)
      || `p${existing.length + 1}`;
    const seat = resumePid ? match.players.find((p) => p.pid === resumePid) : null;

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      pid,
      role,
      code,
      sid,
      name: seat ? seat.name : (role === "host" ? "Host" : pid.toUpperCase()),
      suit: seat ? seat.suit : "vigilante",
      batStyle: seat ? seat.batStyle : null,
      inMatch: !!resumePid,
      disconnected: false,
      lastSeenAt: now
    });
    (this._seen || (this._seen = new WeakMap())).set(server, now);

    server.send(JSON.stringify({ type: "welcome", pid, role, code }));
    if (resumePid) {
      hostWs.serializeAttachment({ ...hostMeta, inMatch: true });
      server.send(JSON.stringify({ type: "resume", arena: match.arena, seed: match.seed, players: match.players }));
      this.broadcast({ type: "peer_back", pid }, server);
    } else if (match && match.sids[pid]) {
      // The dropped fighter's seat now belongs to someone else.
      hostWs.serializeAttachment({ ...hostMeta, match: { ...match, sids: { ...match.sids, [pid]: "" } } });
    }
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

  broadcast(payload, excludeWs = null, onlyPlaying = false) {
    const raw = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      const meta = ws.deserializeAttachment();
      if (meta && meta.disconnected) continue;
      if (onlyPlaying && !(meta && meta.inMatch)) continue;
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
    // Exact in memory, and at most every 10 s with the socket: 60 messages a second must not mean 60 writes.
    (this._seen || (this._seen = new WeakMap())).set(ws, now);
    if (now - (Number(meta.lastSeenAt) || 0) >= BrawlRoom.SEEN_SAVE_MS) {
      meta = { ...meta, lastSeenAt: now };
      ws.serializeAttachment(meta);
    }

    if (msg.type === "join") {
      if (meta.inMatch === true) return;
      const rawStyle = msg.batStyle && typeof msg.batStyle === "object" ? msg.batStyle : null;
      const safeBatStyle = rawStyle ? {
        ears: String(rawStyle.ears || "classic").slice(0, 16),
        emblem: String(rawStyle.emblem || "wing").slice(0, 16),
        trim: cleanTrim(rawStyle.trim)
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
      this.dropGhosts(now);
      const liveSockets = this.liveSockets();
      if (liveSockets.length < 2 || liveSockets.length > BrawlRoom.MAX_ROOM_PLAYERS) return;
      for (const s of liveSockets) {
        const m = s.deserializeAttachment();
        if (m && !m.disconnected) s.serializeAttachment({ ...m, inMatch: true });
      }
      const match = {
        arena: String(msg.arena || "gotham_tower").slice(0, 24),
        seed: Number(msg.seed) || 1,
        players: this.getRoomPlayers()
      };
      const sids = {};
      for (const s of liveSockets) {
        const m = s.deserializeAttachment();
        if (m && m.role === "guest") sids[m.pid] = m.sid || "";
      }
      ws.serializeAttachment({ ...ws.deserializeAttachment(), match: { ...match, sids } });
      this.broadcast({ type: "start", ...match });
      return;
    }

    if (msg.type === "input") {
      if (meta.role !== "guest" || !meta.inMatch) return;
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
        return m && !m.disconnected && m.role === "guest" && m.inMatch;
      });
      for (const s of liveGuests) {
        try {
          s.send(message);
        } catch (_) {}
      }
      return;
    }

    if (msg.type === "ping") {
      this.dropGhosts(now);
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
        if (!meta.inMatch) {
          // The last rival had already gone. Nobody can come back to a finished match.
          if (meta.match) ws.serializeAttachment({ ...meta, match: null });
          return;
        }
        for (const s of this.liveSockets()) {
          const m = s.deserializeAttachment();
          s.serializeAttachment({ ...m, inMatch: false, match: null });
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
      // People waiting for the next round must not hear hits from this one.
      this.broadcast(eventPayload, ws, msg.kind === "fx");
    }
  }

  handleDisconnect(ws) {
    const meta = ws.deserializeAttachment();
    if (!meta || meta.disconnected) return;
    // The same socket may receive both an error and a close notification.
    ws.serializeAttachment({ ...meta, disconnected: true });
    const wasInMatch = !!meta.inMatch;
    // The closing socket is already marked disconnected above, so live sockets exclude it.
    const remaining = this.liveSockets()
      .map((s) => ({ ws: s, meta: s.deserializeAttachment() }));
    remaining.sort((a, b) => BrawlRoom.SEAT_PIDS.indexOf(a.meta.pid) - BrawlRoom.SEAT_PIDS.indexOf(b.meta.pid));
    const stillPlaying = remaining.filter((entry) => entry.meta.inMatch).length;
    const endMatchForAll = meta.role === "host" || stillPlaying < 2;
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
    this.broadcast({ type: "peer_left", role: meta.role, pid: meta.pid, playing: wasInMatch }, ws);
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
