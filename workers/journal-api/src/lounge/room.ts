import { DurableObject } from "cloudflare:workers";
import { z } from "zod";
import type { Env } from "../env";
import { allowed, resolve, rules, validState, type Value } from "./rules";
import type { SeatIdentity } from "./service";
import { isGuest } from "./store";

const MAX_MESSAGE_BYTES = 4096;
const ACTS_PER_SECOND = 10; // act + release are menu clicks, not a stream
const CHAT_INTERVAL = 1000;
const STRIKE_LIMIT = 20; // dropped messages per window before the socket is closed
const STRIKE_WINDOW = 10000;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const coordinate = z.number().min(-100).max(100);
const clientMessage = z.discriminatedUnion("t", [
  z
    .object({
      t: z.literal("hello"),
      look: z
        .object({
          gender: z.enum(["male", "female"]),
          outfit: hex,
          skin: hex,
          hat: z.boolean(),
          // Optional since the wider wardrobe, so older clients still join.
          hair: hex.optional(),
          pants: hex.optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      t: z.literal("presence"),
      p: z.tuple([coordinate, coordinate, coordinate]),
      yaw: coordinate,
      moving: z.boolean(),
    })
    .strict(),
  z
    .object({
      t: z.literal("act"),
      action: z.string().min(1).max(64),
      target: z.string().min(1).max(160).optional(),
      value: z.union([z.string().max(64), z.number(), z.boolean()]).optional(),
    })
    .strict(),
  z.object({ t: z.literal("release") }).strict(),
  z.object({ t: z.literal("chat"), text: z.string() }).strict(),
]);
type ClientMessage = z.infer<typeof clientMessage>;
type Act = Extract<ClientMessage, { t: "act" }>;
type Look = Extract<ClientMessage, { t: "hello" }>["look"];

/** Survives hibernation as the socket attachment. `look` is set by hello (joined). */
interface Seat extends SeatIdentity {
  look: Look | null;
  presence: { p: [number, number, number]; yaw: number; moving: boolean } | null;
  state: Record<string, Value>;
  occupying: string | null;
  left?: boolean;
}
interface Window {
  start: number;
  count: number;
}
/** Per user, so reconnecting does not reset a limit. Memory only: a hibernated room was idle. */
interface Meter {
  presence: Window;
  acts: Window;
  strikes: Window;
  chatAt: number;
}
/** Counts one event in a window that starts at the first event after the previous one ended. */
function take(window: Window, max: number, now: number, span = 1000) {
  if (now - window.start >= span) {
    window.start = now;
    window.count = 0;
  }
  return ++window.count <= max;
}
interface Chat {
  id: string;
  username: string;
  text: string;
  at: number;
}

export class IslandRoom extends DurableObject<Env> {
  // Never stored: chat and non-persistent object state are lost when the room empties or is evicted.
  private chat: Chat[] = [];
  private transient = new Map<string, Record<string, Value>>();
  private meters = new Map<string, Meter>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS object_state (target TEXT NOT NULL, field TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (target, field))",
    );
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/kick" && request.method === "POST") {
      const { userId } = await request.json<{ userId: string }>();
      for (const [ws, seat] of this.seats())
        if (seat.id === userId) this.leave(ws, seat, "removed");
      return new Response(null, { status: 204 });
    }
    if (path !== "/connect" || request.headers.get("Upgrade") !== "websocket")
      return new Response(null, { status: 404 });
    const identity = JSON.parse(
      request.headers.get("X-Lounge-Seat") ?? "",
    ) as SeatIdentity;
    const seat: Seat = {
      id: identity.id,
      username: identity.username,
      role: identity.role,
      ownerId: identity.ownerId,
      owner: identity.owner,
      look: null,
      presence: null,
      state: {},
      occupying: null,
    };
    const current = this.seats();
    const full =
      current.filter(([, other]) => other.id !== seat.id).length >=
      rules.limits.players;
    const pair = new WebSocketPair();
    if (full) {
      // A plain (never hibernated) socket, so the browser learns why before the close.
      pair[1].accept();
      pair[1].send(JSON.stringify({ t: "bye", reason: "full" }));
      pair[1].close(1000, "full");
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment(seat);
    for (const [ws, other] of current)
      if (other.id === seat.id) this.leave(ws, other, "replaced");
    // The Worker checked access before forwarding; re-check after accepting so a guest
    // removed in between is closed here or by the removal's disconnect request.
    if (
      seat.role === "guest" &&
      !(await isGuest(this.env.DB, seat.ownerId, seat.id))
    )
      this.leave(pair[1], seat, "removed");
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const seat = ws.deserializeAttachment() as Seat | null;
    if (!seat || seat.left) return;
    const now = Date.now();
    let meter = this.meters.get(seat.id);
    if (!meter) {
      const fresh = () => ({ start: 0, count: 0 });
      meter = { presence: fresh(), acts: fresh(), strikes: fresh(), chatAt: 0 };
      this.meters.set(seat.id, meter);
    }
    const msg = parse(message);
    // Anything but hello before joining, or hello again, is invalid.
    if (!msg || (msg.t === "hello") !== (seat.look === null))
      return this.strike(ws, seat, meter, now);
    switch (msg.t) {
      case "hello": {
        seat.look = msg.look;
        ws.serializeAttachment(seat);
        this.send(ws, this.welcome(seat));
        this.broadcast({ t: "join", player: view(seat) }, ws);
        return;
      }
      case "presence": {
        if (!take(meter.presence, rules.limits.presencePerSecond, now))
          return this.strike(ws, seat, meter, now);
        seat.presence = { p: msg.p, yaw: msg.yaw, moving: msg.moving };
        ws.serializeAttachment(seat);
        this.broadcast({ t: "presence", id: seat.id, ...seat.presence }, ws);
        return;
      }
      case "chat": {
        const text = msg.text.trim();
        const length = [...text].length;
        if (
          length < 1 ||
          length > rules.limits.chatLength ||
          now - meter.chatAt < CHAT_INTERVAL
        )
          return this.strike(ws, seat, meter, now);
        meter.chatAt = now;
        const line: Chat = { id: seat.id, username: seat.username, text, at: now };
        this.chat.push(line);
        this.chat.splice(0, this.chat.length - rules.limits.chatHistory);
        this.broadcast({ t: "chat", ...line });
        return;
      }
      case "release": {
        if (!take(meter.acts, ACTS_PER_SECOND, now))
          return this.strike(ws, seat, meter, now);
        const target = seat.occupying;
        if (!target) return;
        seat.occupying = null;
        ws.serializeAttachment(seat);
        this.broadcast(this.object(target));
        return;
      }
      case "act": {
        if (!take(meter.acts, ACTS_PER_SECOND, now))
          return this.strike(ws, seat, meter, now);
        return this.act(ws, seat, msg);
      }
    }
  }

  async webSocketClose(ws: WebSocket) {
    const seat = ws.deserializeAttachment() as Seat | null;
    if (seat) this.leave(ws, seat);
    try {
      ws.close(1000);
    } catch {
      // Already closed by the runtime's automatic close reply.
    }
  }

  async webSocketError(ws: WebSocket) {
    const seat = ws.deserializeAttachment() as Seat | null;
    if (seat) this.leave(ws, seat);
  }

  private act(ws: WebSocket, seat: Seat, msg: Act) {
    const target = msg.target ?? null;
    const deny = (reason: "full" | "forbidden" | "invalid") =>
      this.send(ws, { t: "denied", action: msg.action, target, reason });
    const resolved = resolve(msg.action, msg.target);
    if (!resolved) return deny("invalid");
    const { action, type } = resolved;
    switch (action.effect) {
      case "presence": {
        if (!action.field || !allowed(action.values, msg.value))
          return deny("invalid");
        seat.state = { ...seat.state, [action.field]: msg.value };
        ws.serializeAttachment(seat);
        this.broadcast({ t: "player", id: seat.id, state: seat.state });
        return;
      }
      case "emote":
        this.broadcast({ t: "emote", id: seat.id, action: msg.action, target });
        return;
      case "occupy": {
        if (!type || !target || !type.slots || type.slots < 1)
          return deny("invalid");
        if (seat.occupying !== target) {
          const targets = this.targets();
          if (!targets.has(target) && targets.size >= rules.limits.objects)
            return deny("full");
          if (this.occupants(target).length >= type.slots) return deny("full");
          const previous = seat.occupying;
          seat.occupying = target;
          ws.serializeAttachment(seat);
          if (previous) this.broadcast(this.object(previous));
        }
        this.broadcast(this.object(target));
        return;
      }
      case "state": {
        const field = action.field;
        if (
          !type ||
          !target ||
          !field ||
          !type.state ||
          !Object.hasOwn(type.state, field) ||
          (action.who !== "owner" && action.who !== "guest")
        )
          return deny("invalid");
        if (action.who === "owner" && seat.role !== "owner")
          return deny("forbidden");
        if (!validState(action, msg.value)) return deny("invalid");
        const targets = this.targets();
        if (!targets.has(target) && targets.size >= rules.limits.objects)
          return deny("full");
        const value = msg.value as Value;
        const transient = this.transient.get(target) ?? {};
        if (action.persist) {
          this.ctx.storage.sql.exec(
            "INSERT INTO object_state (target, field, value) VALUES (?, ?, ?) ON CONFLICT (target, field) DO UPDATE SET value = excluded.value",
            target,
            field,
            JSON.stringify(value),
          );
          delete transient[field];
        } else transient[field] = value;
        if (Object.keys(transient).length) this.transient.set(target, transient);
        else this.transient.delete(target);
        this.broadcast(this.object(target));
        return;
      }
      default:
        // `local` actions never reach the server; unknown effects are not executable.
        return deny("invalid");
    }
  }

  /** Releases occupancy, tells the others, and optionally says `bye` and closes. */
  private leave(ws: WebSocket, seat: Seat, reason?: string, code = 1000) {
    if (seat.left) return;
    seat.left = true;
    try {
      ws.serializeAttachment(seat);
      if (reason) {
        this.send(ws, { t: "bye", reason });
        ws.close(code, reason);
      }
    } catch {
      // The socket is already closing.
    }
    if (seat.look) {
      if (seat.occupying) this.broadcast(this.object(seat.occupying));
      this.broadcast({ t: "leave", id: seat.id });
    }
    if (this.seats().length === 0) {
      this.chat = [];
      this.transient.clear();
    }
  }

  private strike(ws: WebSocket, seat: Seat, meter: Meter, now: number) {
    if (!take(meter.strikes, STRIKE_LIMIT, now, STRIKE_WINDOW))
      this.leave(ws, seat, "abuse", 1008);
  }

  private seats(): [WebSocket, Seat][] {
    const seats: [WebSocket, Seat][] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const seat = ws.deserializeAttachment() as Seat | null;
      if (seat && !seat.left) seats.push([ws, seat]);
    }
    return seats;
  }

  private occupants(target: string): string[] {
    return this.seats()
      .filter(([, seat]) => seat.occupying === target)
      .map(([, seat]) => seat.id);
  }

  private stored(target?: string): Map<string, Record<string, Value>> {
    const rows = this.ctx.storage.sql
      .exec<{ target: string; field: string; value: string }>(
        target === undefined
          ? "SELECT target, field, value FROM object_state"
          : "SELECT target, field, value FROM object_state WHERE target = ?",
        ...(target === undefined ? [] : [target]),
      )
      .toArray();
    const state = new Map<string, Record<string, Value>>();
    for (const row of rows)
      state.set(row.target, {
        ...state.get(row.target),
        [row.field]: JSON.parse(row.value) as Value,
      });
    return state;
  }

  /** Distinct targets the room tracks, capped at `limits.objects`. */
  private targets(): Set<string> {
    const targets = new Set(this.stored().keys());
    for (const target of this.transient.keys()) targets.add(target);
    for (const [, seat] of this.seats())
      if (seat.occupying) targets.add(seat.occupying);
    return targets;
  }

  private objectState(target: string) {
    return {
      occupants: this.occupants(target),
      state: {
        ...this.stored(target).get(target),
        ...this.transient.get(target),
      },
    };
  }

  private object(target: string) {
    return { t: "objects", target, ...this.objectState(target) };
  }

  private welcome(seat: Seat) {
    const objects: Record<string, ReturnType<IslandRoom["objectState"]>> = {};
    for (const target of this.targets()) objects[target] = this.objectState(target);
    return {
      t: "welcome",
      you: seat.id,
      owner: seat.owner,
      players: this.seats()
        .filter(([, other]) => other.look)
        .map(([, other]) => view(other)),
      objects,
      chat: this.chat,
    };
  }

  private send(ws: WebSocket, message: object) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // A closing socket is cleaned up by its close event.
    }
  }

  /** To every joined player, optionally except one. */
  private broadcast(message: object, except?: WebSocket) {
    const text = JSON.stringify(message);
    for (const [ws, seat] of this.seats())
      if (ws !== except && seat.look)
        try {
          ws.send(text);
        } catch {
          // Closing.
        }
  }
}

function view(seat: Seat) {
  return {
    id: seat.id,
    username: seat.username,
    role: seat.role,
    look: seat.look,
    presence: seat.presence,
    state: seat.state,
    occupying: seat.occupying,
  };
}

function parse(message: string | ArrayBuffer): ClientMessage | null {
  // Binary frames and anything over 4 KiB of UTF-8 are dropped unparsed.
  if (
    typeof message !== "string" ||
    message.length > MAX_MESSAGE_BYTES ||
    new TextEncoder().encode(message).byteLength > MAX_MESSAGE_BYTES
  )
    return null;
  try {
    const parsed = clientMessage.safeParse(JSON.parse(message));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
