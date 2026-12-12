import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { gzipSync } from "node:zlib";
import type { WebSocket as MiniflareSocket } from "miniflare";
import { runtime, origin, type Runtime, type TestUser } from "./helpers/runtime";
import real from "../../../shared/lounge-rules.json";

// The production registry plus actions that use the remaining generic effects. The room
// code is unchanged; only the bundled registry differs.
const rules = {
  ...real,
  limits: { ...real.limits, objects: 4, chatHistory: 3 },
  interactables: {
    ...real.interactables,
    person: {
      ...real.interactables.person,
      actions: [...real.interactables.person.actions, "wave"],
    },
    lamp: {
      category: "passive",
      label: "Lampu",
      objects: ["lamp"],
      state: { on: false, color: "warm", level: 1 },
      actions: ["toggle", "tint", "dim", "bogus"],
    },
  },
  actions: {
    ...real.actions,
    wave: { label: "Lambai", icon: "wave", effect: "emote" },
    toggle: { label: "Nyalakan", icon: "lamp", effect: "state", field: "on", type: "boolean", who: "owner", persist: true },
    tint: { label: "Warna", icon: "lamp", effect: "state", field: "color", type: "enum", values: { warm: "Hangat", cool: "Sejuk" }, who: "guest" },
    dim: { label: "Redup", icon: "lamp", effect: "state", field: "level", type: "number", min: 0, max: 3, who: "guest" },
    bogus: { label: "Rusak", icon: "lamp", effect: "state", field: "missing", type: "boolean", who: "guest" },
  },
};
const look = { gender: "female", outfit: "#336699", skin: "#ffcc99", hat: true };
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- protocol messages are asserted structurally
type Message = Record<string, any> & { t: string };
interface ErrorBody {
  error: { code: string; message: string };
}

class Client {
  queue: Message[] = [];
  closed: Promise<{ code: number; reason: string }>;
  private wake: (() => void)[] = [];
  constructor(public ws: MiniflareSocket) {
    ws.addEventListener("message", (event) => {
      this.queue.push(JSON.parse(String(event.data)) as Message);
      this.wake.splice(0).forEach((resolve) => resolve());
    });
    this.closed = new Promise((resolve) =>
      ws.addEventListener("close", (event) =>
        resolve({ code: event.code, reason: event.reason }),
      ),
    );
    ws.accept();
  }
  send(message: unknown) {
    this.ws.send(typeof message === "string" ? message : JSON.stringify(message));
  }
  /** Removes and returns the first queued message of type `t`, waiting for it if needed. */
  async next(t: string, timeout = 5000): Promise<Message> {
    const deadline = Date.now() + timeout;
    for (;;) {
      const index = this.queue.findIndex((message) => message.t === t);
      if (index >= 0) return this.queue.splice(index, 1)[0];
      if (Date.now() > deadline)
        throw new Error(`No ${t} message; queued ${JSON.stringify(this.queue)}`);
      await new Promise<void>((resolve) => {
        this.wake.push(resolve);
        setTimeout(resolve, 50);
      });
    }
  }
  count(t: string) {
    return this.queue.filter((message) => message.t === t).length;
  }
  close() {
    this.ws.close(1000);
  }
}

let rt: Runtime;
beforeAll(async () => {
  rt = await runtime({ loungeRules: rules });
}, 30000);
afterAll(async () => {
  await rt.close();
});
const user = () => rt.user(crypto.randomUUID());
async function addGuest(owner: TestUser, username: string) {
  return rt.request("/v1/lounge/guests", owner.cookie, "POST", { username });
}
async function room(owner: TestUser, ...guests: TestUser[]) {
  for (const guest of guests)
    expect((await addGuest(owner, guest.username)).status).toBe(201);
}
async function upgrade(
  person: TestUser | null,
  owner: string,
  headers: Record<string, string> = { Origin: origin },
) {
  const all: Record<string, string> = { Upgrade: "websocket", ...headers };
  if (person) all.Cookie = person.cookie;
  return rt.mf.dispatchFetch(
    `http://localhost/v1/lounge/islands/${owner}/room`,
    { headers: all },
  );
}
async function connect(person: TestUser, owner: TestUser) {
  const response = await upgrade(person, owner.username);
  expect(response.status).toBe(101);
  return new Client(response.webSocket!);
}
async function join(person: TestUser, owner: TestUser) {
  const client = await connect(person, owner);
  client.send({ t: "hello", look });
  return { client, welcome: await client.next("welcome") };
}
async function upload(person: TestUser, body: Uint8Array, type = "application/gzip", extra: Record<string, string> = {}) {
  return (await rt.mf.dispatchFetch("http://localhost/v1/lounge/island", {
    method: "PUT",
    headers: { Origin: origin, Cookie: person.cookie, "Content-Type": type, ...extra },
    body,
  })) as unknown as Response;
}
const island = (extra: Record<string, unknown> = {}) =>
  gzipSync(JSON.stringify({ format: "chill6.lounge", version: 2, ...extra }));

describe("guest list", () => {
  test("owner_adds_lists_and_removes_guests_idempotently", async () => {
    const owner = await user(),
      guest = await user();
    const added = await addGuest(owner, `  ${guest.username.toUpperCase()} `);
    expect(added.status).toBe(201);
    expect(added.headers.get("cache-control")).toContain("no-store");
    const body = await added.json<{ username: string; addedAt: number }>();
    expect(body.username).toBe(guest.username);
    const again = await addGuest(owner, guest.username);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(body);
    const list = await rt.request("/v1/lounge/guests", owner.cookie);
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ items: [body] });
    for (let n = 0; n < 2; n++)
      expect(
        (await rt.request(`/v1/lounge/guests/${guest.username}`, owner.cookie, "DELETE")).status,
      ).toBe(204);
    expect(await (await rt.request("/v1/lounge/guests", owner.cookie)).json()).toEqual({ items: [] });
  });

  test("sixth_guest_is_rejected", async () => {
    const owner = await user();
    for (let n = 0; n < 5; n++)
      expect((await addGuest(owner, (await user()).username)).status).toBe(201);
    const sixth = await addGuest(owner, (await user()).username);
    expect(sixth.status).toBe(409);
    const { error } = await sixth.json<ErrorBody>();
    expect(error.code).toBe("GUEST_LIMIT");
    expect(error.message).toBe("Tamu paling banyak 5 orang.");
  });

  test("guest_input_rejects_unknown_self_malformed_extra_and_cross_origin", async () => {
    const owner = await user(),
      guest = await user();
    const unknown = await addGuest(owner, "nobody_registered_here");
    expect(unknown.status).toBe(404);
    expect((await unknown.json<ErrorBody>()).error.code).toBe("USER_NOT_FOUND");
    const self = await addGuest(owner, owner.username);
    expect(self.status).toBe(400);
    expect((await self.json<ErrorBody>()).error.message).toMatch(/sendiri/);
    for (const body of [{ username: "not a name" }, { username: guest.username, role: "owner" }, {}])
      expect((await rt.request("/v1/lounge/guests", owner.cookie, "POST", body)).status).toBe(400);
    expect(
      (await rt.request("/v1/lounge/guests", owner.cookie, "POST", { username: guest.username }, { Origin: "https://evil.example" })).status,
    ).toBe(403);
    expect((await rt.request("/v1/lounge/guests", undefined, "POST", { username: guest.username })).status).toBe(401);
    expect((await rt.request("/v1/lounge/guests")).status).toBe(401);
    expect(
      (await rt.request(`/v1/lounge/guests/${guest.username}`, owner.cookie, "DELETE", undefined, { Origin: "https://evil.example" })).status,
    ).toBe(403);
    expect((await rt.request("/v1/lounge/guests/NOT@VALID", owner.cookie, "DELETE")).status).toBe(400);
    expect(await rt.db.prepare("SELECT count(*) AS n FROM lounge_guests WHERE owner_id=?").bind(owner.id).first()).toEqual({ n: 0 });
  });

  test("another_user_cannot_read_or_change_an_owners_list", async () => {
    const owner = await user(),
      guest = await user(),
      other = await user();
    await room(owner, guest);
    expect(await (await rt.request("/v1/lounge/guests", other.cookie)).json()).toEqual({ items: [] });
    expect(await (await rt.request("/v1/lounge/guests", guest.cookie)).json()).toEqual({ items: [] });
    // DELETE only ever addresses the actor's own list.
    expect((await rt.request(`/v1/lounge/guests/${guest.username}`, other.cookie, "DELETE")).status).toBe(204);
    expect((await rt.request(`/v1/lounge/guests/${guest.username}`, guest.cookie, "DELETE")).status).toBe(204);
    const list = await (await rt.request("/v1/lounge/guests", owner.cookie)).json<{ items: { username: string }[] }>();
    expect(list.items.map((item) => item.username)).toEqual([guest.username]);
    await expect(
      rt.db.prepare("INSERT INTO lounge_guests (owner_id,guest_id,added_at) VALUES (?,?,1)").bind(owner.id, owner.id).run(),
    ).rejects.toThrow();
    await expect(
      rt.db.prepare("INSERT INTO lounge_guests (owner_id,guest_id,added_at) VALUES (?,?,1)").bind(owner.id, "missing-user").run(),
    ).rejects.toThrow();
  });

  test("guest_cap_is_enforced_in_sql_and_existing_guests_stay_idempotent", async () => {
    const owner = await user(),
      extra = await user();
    const guests = await Promise.all(Array.from({ length: 5 }, () => user()));
    await rt.db.batch(
      guests.map((guest, index) =>
        rt.db.prepare("INSERT INTO lounge_guests (owner_id,guest_id,added_at) VALUES (?,?,?)").bind(owner.id, guest.id, index + 1),
      ),
    );
    const full = await addGuest(owner, extra.username);
    expect(full.status).toBe(409);
    expect((await full.json<ErrorBody>()).error.code).toBe("GUEST_LIMIT");
    expect((await addGuest(owner, guests[3].username)).status).toBe(200);
    const list = await (await rt.request("/v1/lounge/guests", owner.cookie)).json<{ items: { username: string; addedAt: number }[] }>();
    expect(list.items).toHaveLength(5);
    expect(list.items[0]).toEqual({ username: guests[4].username, addedAt: 5 });
    expect((await rt.request(`/v1/lounge/guests/${guests[0].username}`, owner.cookie, "DELETE")).status).toBe(204);
    expect((await addGuest(owner, extra.username)).status).toBe(201);
  });

  test("visits_list_owners_who_added_you_with_snapshot_time", async () => {
    const first = await user(),
      second = await user(),
      visitor = await user();
    await room(first, visitor);
    await room(second, visitor);
    expect((await upload(second, island())).status).toBe(200);
    const visits = await (await rt.request("/v1/lounge/visits", visitor.cookie)).json<{ items: { owner: string; updatedAt: number | null }[] }>();
    expect(visits.items).toHaveLength(2);
    expect(visits.items).toContainEqual({ owner: first.username, updatedAt: null });
    expect(visits.items.find((item) => item.owner === second.username)?.updatedAt).toEqual(expect.any(Number));
    expect(await (await rt.request("/v1/lounge/visits", first.cookie)).json()).toEqual({ items: [] });
    await rt.request(`/v1/lounge/guests/${visitor.username}`, first.cookie, "DELETE");
    const after = await (await rt.request("/v1/lounge/visits", visitor.cookie)).json<{ items: { owner: string }[] }>();
    expect(after.items.map((item) => item.owner)).toEqual([second.username]);
  });
});

describe("island snapshot", () => {
  test("owner_uploads_and_only_owner_or_guest_downloads_exact_bytes", async () => {
    const owner = await user(),
      guest = await user(),
      outsider = await user(),
      empty = await user();
    await room(owner, guest);
    await room(empty, guest);
    const bytes = island({ name: "pulau" });
    const response = await upload(owner, bytes);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const result = await response.json<{ updatedAt: number; byteSize: number }>();
    expect(result).toEqual({ updatedAt: expect.any(Number), byteSize: bytes.byteLength });
    for (const reader of [owner, guest]) {
      const download = await rt.request(`/v1/lounge/islands/${owner.username}`, reader.cookie);
      expect(download.status).toBe(200);
      expect(download.headers.get("content-type")).toBe("application/gzip");
      expect(download.headers.get("cache-control")).toContain("private");
      expect(Buffer.from(await download.arrayBuffer()).equals(bytes)).toBe(true);
    }
    expect((await rt.request(`/v1/lounge/islands/${owner.username}`, outsider.cookie)).status).toBe(404);
    expect((await rt.request(`/v1/lounge/islands/${owner.username}`)).status).toBe(401);
    expect((await rt.request(`/v1/lounge/islands/${empty.username}`, guest.cookie)).status).toBe(404);
    expect((await rt.request("/v1/lounge/islands/nobody_registered_here", owner.cookie)).status).toBe(404);
    expect((await rt.request("/v1/lounge/islands/BAD@NAME", owner.cookie)).status).toBe(404);
    await rt.request(`/v1/lounge/guests/${guest.username}`, owner.cookie, "DELETE");
    expect((await rt.request(`/v1/lounge/islands/${owner.username}`, guest.cookie)).status).toBe(404);
    const replaced = island({ name: "baru" });
    expect((await upload(owner, replaced)).status).toBe(200);
    const latest = await rt.request(`/v1/lounge/islands/${owner.username}`, owner.cookie);
    expect(Buffer.from(await latest.arrayBuffer()).equals(replaced)).toBe(true);
    const keys = (await (await rt.mf.getR2Bucket("MEDIA")).list({ prefix: "lounge/" })).objects.map((object) => object.key);
    expect(keys).toContain(`lounge/islands/${owner.id}.json.gz`);
    expect(JSON.stringify(result)).not.toContain("lounge/");
  });

  test("snapshot_rejects_wrong_type_non_gzip_bad_json_wrong_format_and_corruption", async () => {
    const owner = await user();
    const cases: [Uint8Array, string?][] = [
      [island(), "application/json"],
      [new TextEncoder().encode(JSON.stringify({ format: "chill6.lounge" }))],
      [gzipSync("not json")],
      [gzipSync(Buffer.from([0xff, 0xfe, 0x7b, 0x7d]))],
      [gzipSync(JSON.stringify({ format: "other" }))],
      [gzipSync(JSON.stringify(["chill6.lounge"]))],
      [gzipSync("null")],
      [island().subarray(0, 20)],
    ];
    for (const [body, type] of cases) {
      const response = await upload(owner, body, type);
      expect(response.status).toBe(400);
      expect((await response.json<ErrorBody>()).error.code).toBe("INVALID_INPUT");
    }
    expect((await upload(owner, island(), "application/gzip", { Origin: "https://evil.example" })).status).toBe(403);
    expect(await rt.db.prepare("SELECT owner_id FROM lounge_islands WHERE owner_id=?").bind(owner.id).first()).toBeNull();
  });

  test("snapshot_limits_compressed_and_inflated_size", async () => {
    const owner = await user();
    const random = new Uint8Array(1024 * 1024 + 1);
    for (let offset = 0; offset < random.length; offset += 65536)
      crypto.getRandomValues(random.subarray(offset, offset + 65536));
    const big = await upload(owner, random);
    expect(big.status).toBe(413);
    const bomb = gzipSync(JSON.stringify({ format: "chill6.lounge", pad: " ".repeat(6 * 1024 * 1024) }));
    expect(bomb.byteLength).toBeLessThan(1024 * 1024);
    expect((await upload(owner, bomb)).status).toBe(413);
    const fits = gzipSync(JSON.stringify({ format: "chill6.lounge", pad: " ".repeat(5 * 1024 * 1024) }));
    expect((await upload(owner, fits)).status).toBe(200);
  });
});

describe("room", () => {
  test("upgrade_requires_exact_origin_session_access_and_websocket", async () => {
    const owner = await user(),
      guest = await user(),
      outsider = await user();
    await room(owner, guest);
    const refused: Record<string, string>[] = [{ Origin: "https://evil.example" }, { Origin: `${origin}/` }, {}];
    for (const headers of refused) {
      const response = await upgrade(guest, owner.username, headers);
      expect(response.status).toBe(403);
      expect(response.webSocket).toBeNull();
    }
    expect((await upgrade(null, owner.username)).status).toBe(401);
    expect((await upgrade(outsider, owner.username)).status).toBe(404);
    expect((await upgrade(guest, "nobody_registered_here")).status).toBe(404);
    const plain = await rt.request(`/v1/lounge/islands/${owner.username}/room`, guest.cookie);
    expect(plain.status).toBe(426);
    for (const person of [owner, guest]) {
      const client = await connect(person, owner);
      client.close();
      await client.closed;
    }
  });

  test("welcome_join_and_leave", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const a = await connect(owner, owner);
    a.send({ t: "presence", p: [1, 2, 3], yaw: 0, moving: false }); // before hello: dropped
    a.send({ t: "hello", look: { ...look, outfit: "blue" } }); // invalid colour: dropped
    a.send({ t: "hello", look: { ...look, extra: 1 } }); // unknown field: dropped
    a.send({ t: "hello", look });
    const welcome = await a.next("welcome");
    expect(welcome).toEqual({
      t: "welcome",
      you: owner.id,
      owner: owner.username,
      players: [{ id: owner.id, username: owner.username, role: "owner", look, presence: null, state: {}, occupying: null }],
      objects: {},
      chat: [],
    });
    const { client: b, welcome: second } = await join(guest, owner);
    expect(second.you).toBe(guest.id);
    expect(second.owner).toBe(owner.username);
    expect(second.players.map((player: Message) => [player.id, player.role]).sort()).toEqual(
      [
        [owner.id, "owner"],
        [guest.id, "guest"],
      ].sort(),
    );
    expect((await a.next("join")).player).toEqual({
      id: guest.id, username: guest.username, role: "guest", look, presence: null, state: {}, occupying: null,
    });
    b.send({ t: "hello", look }); // a second hello is invalid
    b.send({ t: "act", action: "no_such_action" });
    await b.next("denied");
    expect(b.count("welcome")).toBe(0);
    expect(a.count("join")).toBe(0);
    b.close();
    expect(await a.next("leave")).toEqual({ t: "leave", id: guest.id });
    a.close();
  });

  test("presence_is_validated_relayed_to_others_and_rate_limited", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    await a.next("join");
    for (const bad of [
      { t: "presence", p: [1, 2], yaw: 0, moving: false },
      { t: "presence", p: [1, 2, 101], yaw: 0, moving: false },
      { t: "presence", p: [1, 2, 3], yaw: -100.5, moving: false },
      { t: "presence", p: [1, 2, 3], yaw: 0, moving: "yes" },
      { t: "presence", p: [1, 2, "3"], yaw: 0, moving: false },
    ])
      a.send(bad);
    a.send('{"t":"presence","p":[1,2,1e400],"yaw":0,"moving":false}');
    a.send({ t: "presence", p: [1.5, -2, 100], yaw: 3.1, moving: true });
    expect(await b.next("presence")).toEqual({ t: "presence", id: owner.id, p: [1.5, -2, 100], yaw: 3.1, moving: true });
    expect(a.count("presence")).toBe(0);
    const { welcome } = await join(await (async () => {
      const third = await user();
      await room(owner, third);
      return third;
    })(), owner);
    expect(welcome.players.find((player: Message) => player.id === owner.id).presence).toEqual({ p: [1.5, -2, 100], yaw: 3.1, moving: true });
    // A fresh socket has a fresh one-second window.
    const { client: c } = await join(guest, owner);
    for (let n = 0; n < 20; n++) c.send({ t: "presence", p: [n, 0, 0], yaw: 0, moving: true });
    c.send({ t: "act", action: "wave" });
    await a.next("emote");
    expect(a.count("presence")).toBe(rules.limits.presencePerSecond);
    expect(a.queue.filter((message) => message.t === "presence").map((message) => message.p[0])).toEqual(
      Array.from({ length: rules.limits.presencePerSecond }, (_, n) => n),
    );
    await b.closed;
  });

  test("presence_effect_sets_player_state_from_registry_values", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    a.send({ t: "act", action: "pose", value: "dance" });
    expect(await a.next("denied")).toEqual({ t: "denied", action: "pose", target: null, reason: "invalid" });
    a.send({ t: "act", action: "pose", value: "toString" });
    expect((await a.next("denied")).reason).toBe("invalid");
    a.send({ t: "act", action: "pose", value: "wave" });
    for (const client of [a, b])
      expect(await client.next("player")).toEqual({ t: "player", id: owner.id, state: { pose: "wave" } });
    a.send({ t: "act", action: "pose", target: "person:self-avatar", value: "open" });
    expect((await b.next("player")).state).toEqual({ pose: "open" });
    b.close();
    const again = await join(guest, owner);
    expect(again.welcome.players.find((player: Message) => player.id === owner.id).state).toEqual({ pose: "open" });
  });

  test("wardrobe_hair_and_pants_are_optional_colours", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const a = await connect(owner, owner);
    a.send({ t: "hello", look: { ...look, hair: "brown" } }); // invalid colour: dropped
    const dressed = { ...look, hair: "#1f1a17", pants: "#2f3b4f" };
    a.send({ t: "hello", look: dressed });
    expect((await a.next("welcome")).players[0].look).toEqual(dressed);
    const { welcome } = await join(guest, owner); // the older look without hair/pants still joins
    expect(welcome.players.find((player: Message) => player.id === guest.id).look).toEqual(look);
  });

  test("dance_shares_the_pose_field_with_its_own_value", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    a.send({ t: "act", action: "dance", value: "disco" });
    expect(await b.next("player")).toEqual({ t: "player", id: owner.id, state: { pose: "disco" } });
    a.send({ t: "act", action: "pose", value: "disco" });
    expect((await a.next("denied")).reason).toBe("invalid");
    a.send({ t: "act", action: "dance", value: "wave" });
    expect((await a.next("denied")).reason).toBe("invalid");
    a.send({ t: "act", action: "pose", value: "stand" });
    expect((await b.next("player")).state).toEqual({ pose: "stand" });
  });

  test("emote_is_relayed_and_never_stored", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    b.send({ t: "act", action: "wave", target: "person:abc-123" });
    for (const client of [a, b])
      expect(await client.next("emote")).toEqual({ t: "emote", id: guest.id, action: "wave", target: "person:abc-123" });
    b.send({ t: "act", action: "wave" });
    expect((await a.next("emote")).target).toBeNull();
    b.send({ t: "act", action: "wave", target: "swing:abc" });
    expect((await b.next("denied")).reason).toBe("invalid");
    b.close();
    expect((await join(guest, owner)).welcome.objects).toEqual({});
  });

  test("occupy_claims_slots_denies_full_and_releases_on_release_move_and_close", async () => {
    const owner = await user(),
      guest = await user(),
      third = await user();
    await room(owner, guest, third);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    a.send({ t: "act", action: "ride", target: "swing:s1" });
    for (const client of [a, b])
      expect(await client.next("objects")).toEqual({ t: "objects", target: "swing:s1", occupants: [owner.id], state: {} });
    b.send({ t: "act", action: "ride", target: "swing:s1" });
    expect(await b.next("denied")).toEqual({ t: "denied", action: "ride", target: "swing:s1", reason: "full" });
    a.send({ t: "release" });
    for (const client of [a, b])
      expect((await client.next("objects")).occupants).toEqual([]);
    b.send({ t: "act", action: "ride", target: "swing:s1" });
    expect((await a.next("objects")).occupants).toEqual([guest.id]);
    b.send({ t: "act", action: "ride", target: "swing:s2" });
    expect(await a.next("objects")).toMatchObject({ target: "swing:s1", occupants: [] });
    expect(await a.next("objects")).toMatchObject({ target: "swing:s2", occupants: [guest.id] });
    const { welcome } = await join(third, owner);
    expect(welcome.objects).toEqual({ "swing:s2": { occupants: [guest.id], state: {} } });
    expect(welcome.players.find((player: Message) => player.id === guest.id).occupying).toBe("swing:s2");
    for (const [action, target] of [["ride", undefined], ["ride", "bench:b1"], ["ride", "person:p1"]]) {
      a.send({ t: "act", action, target });
      expect((await a.next("denied")).reason).toBe("invalid");
    }
    b.close();
    expect(await a.next("objects")).toEqual({ t: "objects", target: "swing:s2", occupants: [], state: {} });
    expect(await a.next("leave")).toEqual({ t: "leave", id: guest.id });
  });

  test("bench_seats_two_and_turns_the_third_away", async () => {
    const owner = await user(),
      guest = await user(),
      third = await user();
    await room(owner, guest, third);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    const { client: c } = await join(third, owner);
    a.send({ t: "act", action: "sit", target: "bench:b1" });
    expect((await c.next("objects")).occupants).toEqual([owner.id]);
    b.send({ t: "act", action: "sit", target: "bench:b1" });
    expect((await c.next("objects")).occupants.sort()).toEqual([owner.id, guest.id].sort());
    c.send({ t: "act", action: "sit", target: "bench:b1" });
    expect(await c.next("denied")).toEqual({ t: "denied", action: "sit", target: "bench:b1", reason: "full" });
    a.send({ t: "release" });
    expect((await c.next("objects")).occupants).toEqual([guest.id]);
    c.send({ t: "act", action: "sit", target: "bench:b1" });
    expect((await c.next("objects")).occupants.sort()).toEqual([guest.id, third.id].sort());
    c.send({ t: "act", action: "sit", target: "swing:s1" });
    expect((await c.next("denied")).reason).toBe("invalid");
  });

  test("state_effect_checks_permission_type_and_persists_only_marked_fields", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    b.send({ t: "act", action: "toggle", target: "lamp:l1", value: true });
    expect(await b.next("denied")).toEqual({ t: "denied", action: "toggle", target: "lamp:l1", reason: "forbidden" });
    a.send({ t: "act", action: "toggle", target: "lamp:l1", value: "yes" });
    expect((await a.next("denied")).reason).toBe("invalid");
    a.send({ t: "act", action: "toggle", value: true });
    expect((await a.next("denied")).reason).toBe("invalid");
    a.send({ t: "act", action: "toggle", target: "lamp:l1", value: true });
    for (const client of [a, b])
      expect(await client.next("objects")).toEqual({ t: "objects", target: "lamp:l1", occupants: [], state: { on: true } });
    for (const [action, value] of [["tint", "purple"], ["tint", 1], ["dim", 4], ["dim", -1], ["dim", "2"], ["bogus", true]] as const) {
      b.send({ t: "act", action, target: "lamp:l1", value });
      expect((await b.next("denied")).reason).toBe("invalid");
    }
    b.send({ t: "act", action: "tint", target: "lamp:l1", value: "cool" });
    expect((await a.next("objects")).state).toEqual({ on: true, color: "cool" });
    b.send({ t: "act", action: "dim", target: "lamp:l1", value: 2.5 });
    expect((await a.next("objects")).state).toEqual({ on: true, color: "cool", level: 2.5 });
    const { client: c, welcome } = await join(owner, owner); // replaces a
    expect(welcome.objects).toEqual({ "lamp:l1": { occupants: [], state: { on: true, color: "cool", level: 2.5 } } });
    await a.closed;
    b.close();
    c.close();
    await b.closed;
    await c.closed;
    const later = await join(guest, owner);
    expect(later.welcome.objects).toEqual({ "lamp:l1": { occupants: [], state: { on: true } } });
  });

  test("objects_are_capped_at_the_registry_limit", async () => {
    const owner = await user();
    const { client: a } = await join(owner, owner);
    for (let n = 1; n <= rules.limits.objects; n++) {
      a.send({ t: "act", action: "toggle", target: `lamp:o${n}`, value: true });
      await a.next("objects");
    }
    a.send({ t: "act", action: "toggle", target: "lamp:o9", value: true });
    expect(await a.next("denied")).toEqual({ t: "denied", action: "toggle", target: "lamp:o9", reason: "full" });
    a.send({ t: "act", action: "ride", target: "swing:new" });
    expect((await a.next("denied")).reason).toBe("full");
    a.send({ t: "act", action: "toggle", target: "lamp:o1", value: false });
    expect((await a.next("objects")).state).toEqual({ on: false });
  });

  test("registry_rejects_local_unknown_and_disallowed_actions", async () => {
    const owner = await user();
    const { client: a } = await join(owner, owner);
    for (const act of [
      { action: "journal", target: "person:me" },
      { action: "journal" },
      { action: "fly" },
      { action: "__proto__" },
      { action: "pose", target: "dragon:x", value: "wave" },
      { action: "pose", target: "person", value: "wave" },
      { action: "pose", target: "person:a b", value: "wave" },
      { action: "ride", target: "tree:t1" },
    ]) {
      a.send({ t: "act", ...act });
      expect(await a.next("denied")).toEqual({ t: "denied", action: act.action, target: act.target ?? null, reason: "invalid" });
    }
  });

  test("chat_is_relayed_bounded_rate_limited_and_forgotten_when_room_empties", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    a.send({ t: "chat", text: "  halo  " });
    a.send({ t: "chat", text: "terlalu cepat" });
    // A later receipt on this socket's ordered stream fences the rejected chat.
    a.send({ t: "presence", p: [0, 0, 0], yaw: 0, moving: false });
    for (const client of [a, b])
      expect(await client.next("chat")).toEqual({ t: "chat", id: owner.id, username: owner.username, text: "halo", at: expect.any(Number) });
    await b.next("presence");
    b.send({ t: "chat", text: "   " });
    b.send({ t: "chat", text: "x".repeat(rules.limits.chatLength + 1) });
    b.send({ t: "chat", text: "😀".repeat(rules.limits.chatLength) });
    // Each recipient has its own delivery queue: one receipt cannot fence the
    // other socket's echo. Await both, then assert no duplicate/invalid chats.
    for (const client of [a, b])
      expect(await client.next("chat")).toEqual({
        t: "chat", id: guest.id, username: guest.username,
        text: "😀".repeat(rules.limits.chatLength), at: expect.any(Number),
      });
    expect(a.count("chat") + b.count("chat")).toBe(0);
    const { welcome } = await join(guest, owner); // b replaced, room never empty
    expect(welcome.chat.map((line: Message) => line.text)).toEqual(["halo", "😀".repeat(rules.limits.chatLength)]);
    await b.closed;
    a.close();
    await a.closed;
    const latest = await join(owner, owner);
    expect(latest.welcome.players.map((player: Message) => player.id).sort()).toEqual([guest.id, owner.id].sort());
    expect(latest.welcome.chat).toHaveLength(2);
    const sockets = [latest.client];
    // Empty the room completely: chat is in memory only.
    const guestSocket = (await join(guest, owner)).client;
    sockets.push(guestSocket);
    for (const socket of sockets) socket.close();
    await Promise.all(sockets.map((socket) => socket.closed));
    expect((await join(owner, owner)).welcome.chat).toEqual([]);
  });

  test("chat_history_keeps_the_registry_number_of_lines", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    for (let n = 0; n < 4; n++) {
      if (n === 2) await new Promise((resolve) => setTimeout(resolve, 1050));
      (n % 2 ? b : a).send({ t: "chat", text: `baris ${n}` });
      expect((await a.next("chat")).text).toBe(`baris ${n}`);
    }
    const { welcome } = await join(owner, owner);
    expect(welcome.chat.map((line: Message) => line.text)).toEqual(["baris 1", "baris 2", "baris 3"]);
    await b.next("chat");
  });

  test("acts_are_rate_limited_per_user", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    for (let n = 0; n < 15; n++) b.send({ t: "act", action: "wave", target: `person:p${n}` });
    b.send({ t: "chat", text: "selesai" });
    await a.next("chat");
    expect(a.queue.filter((message) => message.t === "emote").map((message) => message.target)).toEqual(
      Array.from({ length: 10 }, (_, n) => `person:p${n}`),
    );
  });

  test("six_total_share_the_island_five_share_a_door_and_the_seventh_is_refused", async () => {
    expect(rules.limits.players).toBe(6);
    const doorSlots = rules.interactables.door.slots;
    expect(doorSlots).toBe(5);
    const owner = await user();
    const guests = await Promise.all(Array.from({ length: rules.limits.players }, () => user()));
    await room(owner, ...guests.slice(0, rules.limits.players - 1));
    // A legacy sixth guest row retains island access, but not a seventh room slot.
    await rt.db.prepare("INSERT INTO lounge_guests (owner_id,guest_id,added_at) VALUES (?,?,1)").bind(owner.id, guests.at(-1)!.id).run();
    const { client: host } = await join(owner, owner);
    const clients = [host];
    for (const guest of guests.slice(0, -1)) clients.push((await join(guest, owner)).client);
    const target = `door:${crypto.randomUUID()}`;
    const members = [owner, ...guests.slice(0, -1)];
    for (const [index, client] of clients.slice(0, doorSlots).entries()) {
      client.send({ t: "act", action: "enter", target });
      const grant = await host.next("objects");
      expect(grant.target).toBe(target);
      expect(grant.occupants.sort()).toEqual(members.slice(0, index + 1).map((member) => member.id).sort());
    }
    clients.at(-1)!.send({ t: "act", action: "enter", target });
    expect(await clients.at(-1)!.next("denied")).toEqual({ t: "denied", action: "enter", target, reason: "full" });
    const extra = await connect(guests.at(-1)!, owner);
    expect(await extra.next("bye")).toEqual({ t: "bye", reason: "full" });
    expect((await extra.closed).code).toBe(1000);
    clients[1].close();
    await host.next("leave");
    const { welcome } = await join(guests.at(-1)!, owner);
    expect(welcome.players).toHaveLength(rules.limits.players);
    expect(welcome.objects[target].occupants.sort()).toEqual(
      members.slice(0, doorSlots).filter((member) => member !== guests[0]).map((member) => member.id).sort(),
    );
    // A full room still lets an already connected user replace their own socket.
    expect((await join(owner, owner)).welcome.players).toHaveLength(rules.limits.players);
    expect(await host.next("bye")).toEqual({ t: "bye", reason: "replaced" });
  });

  test("same_user_replaces_the_previous_socket", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const { client: a } = await join(owner, owner);
    const { client: first } = await join(guest, owner);
    first.send({ t: "act", action: "ride", target: "swing:s1" });
    await a.next("objects");
    await a.next("join");
    const { client: second, welcome } = await join(guest, owner);
    expect(await first.next("bye")).toEqual({ t: "bye", reason: "replaced" });
    expect((await first.closed).code).toBe(1000);
    expect(await a.next("objects")).toMatchObject({ target: "swing:s1", occupants: [] });
    expect(await a.next("leave")).toEqual({ t: "leave", id: guest.id });
    expect((await a.next("join")).player.id).toBe(guest.id);
    expect(welcome.players.map((player: Message) => player.id).sort()).toEqual([owner.id, guest.id].sort());
    second.send({ t: "chat", text: "masih di sini" });
    expect((await a.next("chat")).text).toBe("masih di sini");
  });

  test("removing_a_guest_disconnects_them", async () => {
    const owner = await user(),
      guest = await user(),
      other = await user();
    await room(owner, guest, other);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    const { client: c } = await join(other, owner);
    b.send({ t: "act", action: "ride", target: "swing:s1" });
    await a.next("objects");
    expect((await rt.request(`/v1/lounge/guests/${guest.username}`, owner.cookie, "DELETE")).status).toBe(204);
    expect(await b.next("bye")).toEqual({ t: "bye", reason: "removed" });
    await b.closed;
    expect(await a.next("objects")).toMatchObject({ target: "swing:s1", occupants: [] });
    expect(await a.next("leave")).toEqual({ t: "leave", id: guest.id });
    expect((await upgrade(guest, owner.username)).status).toBe(404);
    c.send({ t: "chat", text: "tetap" });
    expect((await a.next("chat")).text).toBe("tetap");
    // An offline or already removed guest is a no-op.
    expect((await rt.request(`/v1/lounge/guests/${guest.username}`, owner.cookie, "DELETE")).status).toBe(204);
  });

  test("oversize_binary_and_flooded_messages_are_dropped_then_closed", async () => {
    const owner = await user(),
      guest = await user();
    await room(owner, guest);
    const { client: a } = await join(owner, owner);
    const { client: b } = await join(guest, owner);
    b.send({ t: "chat", text: "x".repeat(4100) });
    b.ws.send(new Uint8Array([123, 125]));
    b.send(JSON.stringify({ t: "chat", text: "ok" }).padEnd(4097, " "));
    b.send({ t: "chat", text: "ok" });
    expect((await a.next("chat")).text).toBe("ok");
    expect(a.count("chat")).toBe(0);
    for (let n = 0; n < 25; n++) b.send("{not json");
    expect(await b.next("bye")).toEqual({ t: "bye", reason: "abuse" });
    expect((await b.closed).code).toBe(1008);
    expect(await a.next("leave")).toEqual({ t: "leave", id: guest.id });
  });
});

describe("production registry", () => {
  let production: Runtime;
  beforeAll(async () => {
    production = await runtime();
  }, 30000);
  afterAll(async () => {
    await production.close();
  });
  test("fixture_only_actions_are_not_executable_with_the_shared_registry", async () => {
    const owner = await production.user("registry_owner");
    const response = await production.mf.dispatchFetch(
      `http://localhost/v1/lounge/islands/${owner.username}/room`,
      { headers: { Upgrade: "websocket", Origin: origin, Cookie: owner.cookie } },
    );
    expect(response.status).toBe(101);
    const a = new Client(response.webSocket!);
    a.send({ t: "hello", look });
    await a.next("welcome");
    a.send({ t: "act", action: "wave" });
    expect((await a.next("denied")).reason).toBe("invalid");
    a.send({ t: "act", action: "ride", target: "swing:s1" });
    expect((await a.next("objects")).occupants).toEqual([owner.id]);
  });
});
