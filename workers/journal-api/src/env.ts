import type { MomentPushMessage } from "./moments/types";

export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  ISLAND_ROOM: DurableObjectNamespace;
  MOMENT_PUSH: Queue<MomentPushMessage>;
  PUSH_SINK?: "1";
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  ALLOWED_ORIGIN: string;
}
export interface Actor {
  userId: string;
  username: string;
}
export interface RequestContext {
  db: D1Database;
  actor: Actor;
  now: number;
}
export type AppEnv = {
  Bindings: Env;
  Variables: { actor: Actor; requestId: string };
};
export interface PageInput {
  limit?: number;
  cursor?: string;
}
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
