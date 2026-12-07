import { z } from 'zod';

export const usernameSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,30}$/);
export const signupSchema = z.object({
  username: usernameSchema,
  password: z.string().min(12).max(128),
}).strict();
