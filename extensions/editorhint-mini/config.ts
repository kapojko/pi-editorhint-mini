/**
 * editorhint-mini — config resolution and defaults.
 *
 * Defaults are resolved at use time. The config file is never created or
 * populated automatically: only keys the user sets explicitly via
 * /editorhint config-* are written, so an unset key always follows the
 * DEFAULT_* value — a future default change applies to every install
 * without pinning.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const AGENT_DIR = join(homedir(), ".pi", "agent");
export const CONFIG_PATH = join(AGENT_DIR, "editorhint-mini.json");

/**
 * Each feature is a boolean switch; `undefined` means "not pinned", i.e. the
 * default. Only `true`/`false` are ever written; anything else in the file is
 * ignored on read.
 */
export interface EditorHintConfig {
	/** Key legend (hints panel) under the editor. Default on. */
	hints?: boolean;
	/** Shift+arrow selection and the copy/cut/paste-over actions. Default on. */
	copy?: boolean;
	/** Other custom keybindings (currently alt+k delete line). Default on. */
	keys?: boolean;
}

/** Default for every feature when the config does not pin one. */
export const DEFAULT_ENABLED = true;

/** True when the feature with this configured value is active. */
export function enabled(value: boolean | undefined): boolean {
	return value ?? DEFAULT_ENABLED;
}

export function hintsEnabled(config: EditorHintConfig): boolean {
	return enabled(config.hints);
}

export function copyEnabled(config: EditorHintConfig): boolean {
	return enabled(config.copy);
}

export function keysEnabled(config: EditorHintConfig): boolean {
	return enabled(config.keys);
}

/**
 * Read the raw config from `path`; missing file, invalid JSON or a non-object
 * payload -> {} (all defaults). Non-boolean values for known keys are dropped
 * so a hand-edited file cannot pin a feature to a truthy string.
 */
export async function readConfigFrom(path: string): Promise<EditorHintConfig> {
	let raw: unknown;
	try {
		raw = JSON.parse(await readFile(path, "utf8"));
	} catch {
		return {};
	}
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
	const config: EditorHintConfig = {};
	for (const key of ["hints", "copy", "keys"] as const) {
		const value = (raw as Record<string, unknown>)[key];
		if (typeof value === "boolean") config[key] = value;
	}
	return config;
}

export async function readConfig(): Promise<EditorHintConfig> {
	return readConfigFrom(CONFIG_PATH);
}

/**
 * Merge an explicit user patch into the config file at `path`. Only keys the
 * user set are ever written; defaults are never materialized here, so the
 * file is created empty of scaffolding — the first write creates it with
 * exactly the changed keys.
 */
export async function writeConfigTo(path: string, patch: Partial<EditorHintConfig>): Promise<void> {
	const merged: EditorHintConfig = { ...(await readConfigFrom(path)), ...patch };
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, JSON.stringify(merged, null, "\t") + "\n", "utf8");
}

export async function writeConfig(patch: Partial<EditorHintConfig>): Promise<void> {
	await writeConfigTo(CONFIG_PATH, patch);
}