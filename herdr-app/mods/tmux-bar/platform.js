// The mods import this. It only picks the file for the system you're on:
// platform/windows.js, platform/linux.js or platform/macos.js.
// MASTER COPY: after editing anything in lib/, run `sh lib/sync.sh`.
import { home, window, readTextFile } from "herdr";
import * as windows from "./platform/windows.js";
import * as linux from "./platform/linux.js";
import * as macos from "./platform/macos.js";

export { attempt, firstOf, slashes } from "./platform/common.js";

// "windows" | "macos" | "linux". window() is null during `herdr-app check`.
export function os() {
  const p = window()?.platform;
  if (p) return p;
  const h = home();
  if (/^[A-Za-z]:/.test(h)) return "windows";
  return h.startsWith("/Users/") ? "macos" : "linux";
}
const system = () => ({ windows, linux, macos })[os()];

// The first of these tools that is installed on this computer, or null.
export async function findTool(...names) {
  for (const name of names) if (await system().findTool(name)) return name;
  return null;
}

export const isDir = (path) => system().isDir(path);
export async function firstDir(paths) {
  for (const p of paths) if (await isDir(p)) return p;
  return null;
}

// Folders under `root`, relative, with "/" separators.
export const listDirs = (root, { depth = 4, skip = [] } = {}) =>
  system().listDirs(root, { depth, skip });
export const dirSize = (path) => system().dirSize(path);
export const projectFolders = (options) => system().projectFolders(options);
export const createMeters = () => system().createMeters();
export const sshEvery = () => system().sshEvery;
export const sshSessions = () => system().sshSessions();
export const isAbsolute = (p) => system().isAbsolute(p);
export const isInside = (path, parent) => system().isInside(path, parent);
export const extraDirs = (name) => system().extraDirs(name);
export const keyStyle = () => system().keyStyle;
export const hidesCommand = (name) => system().hidesCommand(name);

export async function resolveHost(host) {
  if (!/^[A-Za-z0-9._:-]+$/.test(host)) return null;
  return system().resolveHost(host);
}

export async function monospaceFonts() {
  const names = await system().monospaceFonts();
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

// A tab that closes when `program` quits. Remote machines are Unix.
export const openProgramTab = (program, { folder, machine, cx }) =>
  (machine ? linux : system()).openProgramTab(program, { folder, cx });

// Lines in a text file, or null.
export async function lineCount(path, on) {
  try {
    const text = await readTextFile(path, { on });
    return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
  } catch {
    return null;
  }
}
