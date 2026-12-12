import type { Snapshot } from "./tree";

/**
 * A copy of the user's snapshot kept on this device, so the app can open at once
 * and refresh from the server in the background. It is per user and removed on
 * sign-out. (This is a fast start, not offline mode: changes still need the server.)
 */
const PREFIX = "tal-cache:v1:";
export const cacheKey = (userId: string) => PREFIX + userId;

export function serializeSnapshot(s: Snapshot): string {
  return JSON.stringify(s);
}

/** Parse a saved copy (dates come back as strings); null when missing or unusable. */
export function parseSnapshot(raw: string | null): Snapshot | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    if (!s || !Array.isArray(s.tags) || !Array.isArray(s.items) || !Array.isArray(s.links)) return null;
    return {
      tags: s.tags,
      items: s.items.map((i: Snapshot["items"][number]) => ({ ...i, createdAt: new Date(i.createdAt) })),
      links: s.links.map((l: Snapshot["links"][number]) => ({
        ...l,
        completedAt: l.completedAt ? new Date(l.completedAt) : null,
      })),
    };
  } catch {
    return null;
  }
}

export function readCache(userId: string): Snapshot | null {
  try {
    return parseSnapshot(localStorage.getItem(cacheKey(userId)));
  } catch {
    return null;
  }
}

export function writeCache(userId: string, s: Snapshot) {
  try {
    localStorage.setItem(cacheKey(userId), serializeSnapshot(s));
  } catch {
    /* storage full or blocked: the app just starts from the server next time */
  }
}

/** Remove every saved copy (sign-out). */
export function clearCache() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
}
