/**
 * Tests for config resolution, the no-scaffold file policy and merge-patch
 * writes (extensions/editorhint-mini/config.ts). Run: npm test
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	DEFAULT_ENABLED,
	copyEnabled,
	enabled,
	hintsEnabled,
	keysEnabled,
	readConfigFrom,
	writeConfigTo,
	type EditorHintConfig,
} from "../extensions/editorhint-mini/config.ts";

test("defaults: every feature is on when the config does not pin it", () => {
	assert.equal(DEFAULT_ENABLED, true);
	assert.equal(enabled(undefined), true);
	const empty: EditorHintConfig = {};
	assert.equal(hintsEnabled(empty), true);
	assert.equal(copyEnabled(empty), true);
	assert.equal(keysEnabled(empty), true);
});

test("defaults: explicit false turns a feature off", () => {
	assert.equal(hintsEnabled({ hints: false }), false);
	assert.equal(copyEnabled({ copy: false }), false);
	assert.equal(keysEnabled({ keys: false }), false);
	// unset keys keep following the default next to a pinned one
	assert.equal(copyEnabled({ hints: false }), true);
	assert.equal(hintsEnabled({ hints: true }), true);
});

test("readConfigFrom: missing file or invalid JSON -> {} (all defaults)", async () => {
	const dir = await mkdtemp(join(tmpdir(), "editorhint-config-"));
	try {
		assert.deepEqual(await readConfigFrom(join(dir, "missing.json")), {});
		const broken = join(dir, "broken.json");
		await writeFile(broken, "not json{");
		assert.deepEqual(await readConfigFrom(broken), {});
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("readConfigFrom: non-object payloads and non-boolean values are ignored", async () => {
	const dir = await mkdtemp(join(tmpdir(), "editorhint-config-"));
	try {
		const cases: Array<[string, unknown]> = [
			["array", [1, 2]],
			["string", "hints"],
			["null", null],
		];
		for (const [name, payload] of cases) {
			const path = join(dir, `${name}.json`);
			await writeFile(path, JSON.stringify(payload));
			assert.deepEqual(await readConfigFrom(path), {}, name);
		}
		const weird = join(dir, "weird.json");
		await writeFile(weird, JSON.stringify({ hints: "off", copy: 1, keys: true, other: false }));
		assert.deepEqual(await readConfigFrom(weird), { keys: true });
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("writeConfigTo: no scaffold — only the changed keys are written", async () => {
	const dir = await mkdtemp(join(tmpdir(), "editorhint-config-"));
	try {
		const path = join(dir, "nested", "editorhint-mini.json");
		await writeConfigTo(path, { hints: false });
		const written = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
		assert.deepEqual(written, { hints: false }, "defaults are never materialized");
		assert.deepEqual(await readConfigFrom(path), { hints: false });
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("writeConfigTo: merge-patch keeps earlier changes and overwrites the same key", async () => {
	const dir = await mkdtemp(join(tmpdir(), "editorhint-config-"));
	try {
		const path = join(dir, "editorhint-mini.json");
		await writeConfigTo(path, { hints: false, copy: false });
		await writeConfigTo(path, { keys: false });
		assert.deepEqual(await readConfigFrom(path), { hints: false, copy: false, keys: false });
		await writeConfigTo(path, { hints: true });
		assert.deepEqual(await readConfigFrom(path), { hints: true, copy: false, keys: false });
		assert.equal(hintsEnabled(await readConfigFrom(path)), true);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});