export const MOMENT_LIFE_MS = 259200000;

export interface MomentView {
  id: string;
  createdAt: number;
  expiresAt: number;
  text: string | null;
  mediaId: string | null;
  sticker: "palm" | "sun" | "cloud" | null;
  background: "mint" | "peach" | "lilac" | null;
}

export interface MomentPushMessage {
  v: 1;
  momentId: string;
  ownerId: string;
  kind: "created" | "replaced";
  updatedAt: number;
}
