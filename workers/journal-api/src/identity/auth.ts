import { betterAuth } from "better-auth/minimal";
import { username } from "better-auth/plugins/username";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/auth-schema";
import type { Actor, Env } from "../env";
import { AppError } from "../http/errors";
import { readBytes, readJson } from "../http/input";
import { signupSchema, usernameSchema } from "./username";

function createAuth(env: Env) {
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32)
    throw new AppError("AUTH_UNAVAILABLE", 503, "Login belum tersedia.");
  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(drizzle(env.DB), {
      provider: "sqlite",
      schema,
      transaction: false,
    }),
    trustedOrigins: [env.ALLOWED_ORIGIN],
    plugins: [username({
      displayUsername: false,
      immutableUsername: true,
      usernameNormalization: value => value.trim().toLowerCase(),
      usernameValidator: value => usernameSchema.safeParse(value).success,
      validationOrder: { username: "post-normalization" },
    })],
    emailAndPassword: { enabled: true, minPasswordLength: 12, maxPasswordLength: 128 },
    session: { cookieCache: { enabled: false } },
    account: { accountLinking: { enabled: false } },
    user: { deleteUser: { enabled: false } },
    rateLimit: { enabled: true, storage: "database", window: 60, max: 60 },
    advanced: {
      useSecureCookies: env.BETTER_AUTH_URL.startsWith("https://"),
      defaultCookieAttributes: { sameSite: "lax", httpOnly: true },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    logger: { disabled: true },
  });
}

export async function handleAuth(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "POST" && url.pathname === "/api/auth/sign-up/username") {
    const input = signupSchema.parse(await readJson(request, false, 32 * 1024));
    url.pathname = "/api/auth/sign-up/email";
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    // Better Auth requires an email field; this is internal, never contact or authority.
    return createAuth(env).handler(new Request(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...input, name: input.username, email: `${input.username}@journal.invalid` }),
    }));
  }
  const allowed = request.method === "GET"
    ? url.pathname === "/api/auth/get-session"
    : ["/api/auth/sign-in/username", "/api/auth/sign-out", "/api/auth/change-password"].includes(url.pathname);
  if (!allowed) throw new AppError("NOT_FOUND", 404, "Tidak ditemukan.");
  return createAuth(env).handler(request.method === "POST"
    ? new Request(request, { body: await readBytes(request, 32 * 1024) })
    : request);
}

export async function requireActor(request: Request, env: Env): Promise<Actor> {
  const session = await createAuth(env).api.getSession({
    headers: request.headers,
    query: { disableCookieCache: true },
  });
  if (!session || !session.user.username)
    throw new AppError("UNAUTHENTICATED", 401, "Silakan masuk.");
  return {
    userId: session.user.id,
    username: session.user.username,
  };
}
