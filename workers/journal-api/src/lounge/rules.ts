// The shared registry is the only source of interactable types, actions, effects and limits.
// The room knows generic effects; a new action that reuses one needs no server change.
import registry from "../../../../shared/lounge-rules.json";

export type Value = string | number | boolean;
export interface ActionRule {
  effect: string;
  field?: string;
  values?: Record<string, string> | string[];
  type?: string;
  min?: number;
  max?: number;
  who?: string;
  persist?: boolean;
}
export interface InteractableRule {
  actions: string[];
  slots?: number;
  state?: Record<string, unknown>;
}
export interface LoungeRules {
  limits: {
    players: number;
    chatLength: number;
    chatHistory: number;
    presencePerSecond: number;
    objects: number;
  };
  interactables: Record<string, InteractableRule>;
  actions: Record<string, ActionRule>;
}
export const rules: LoungeRules = registry;

const targetPattern = /^([^:]{1,64}):([A-Za-z0-9._-]{1,64})$/;

/** The action and, when a target is given, its declared type; null when the registry does not allow it. */
export function resolve(
  actionId: string,
  target: string | undefined,
): { action: ActionRule; type: InteractableRule | null } | null {
  if (!Object.hasOwn(rules.actions, actionId)) return null;
  const action = rules.actions[actionId];
  if (target === undefined) return { action, type: null };
  const match = targetPattern.exec(target);
  if (!match || !Object.hasOwn(rules.interactables, match[1])) return null;
  const type = rules.interactables[match[1]];
  return type.actions.includes(actionId) ? { action, type } : null;
}

export function allowed(
  values: ActionRule["values"],
  value: unknown,
): value is string {
  if (typeof value !== "string") return false;
  return Array.isArray(values)
    ? values.includes(value)
    : !!values && Object.hasOwn(values, value);
}

/** A `state` value must match the action's declared type. */
export function validState(action: ActionRule, value: unknown): boolean {
  switch (action.type) {
    case "boolean":
      return typeof value === "boolean";
    case "enum":
      return allowed(action.values, value);
    case "number":
      return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        (action.min === undefined || value >= action.min) &&
        (action.max === undefined || value <= action.max)
      );
    default:
      return false;
  }
}
