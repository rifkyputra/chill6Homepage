import type { Env } from "../env";
import type { MomentPushMessage } from "./types";

export async function publishMomentPush(env: Env, message: MomentPushMessage): Promise<void> {
  if (env.PUSH_SINK === "1")
    await env.DB.prepare("INSERT INTO moment_push_sink(body) VALUES (?)")
      .bind(JSON.stringify(message)).run();
  if (env.MOMENT_PUSH) await env.MOMENT_PUSH.send(message);
}
