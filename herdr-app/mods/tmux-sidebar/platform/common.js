// Used by all three systems.
import { exec } from "herdr";

export const slashes = (p) => p.replace(/\\/g, "/");

// The result of a command, or null if it is missing, failed or timed out.
export async function attempt(command, args = [], options = {}) {
  try {
    const r = await exec(command, args, options);
    return r.code === 0 ? r : null;
  } catch {
    return null;
  }
}

// Fallback chain: the first of these [command, args] that works, or null.
export async function firstOf(candidates, options = {}) {
  for (const [command, args] of candidates) {
    const r = await attempt(command, args, options);
    if (r) return r;
  }
  return null;
}

export const lines = (r) =>
  (r?.stdout ?? "")
    .split("\n")
    .map((l) => slashes(l.trim()).replace(/^\.\//, "").replace(/\/$/, ""))
    .filter(Boolean);
