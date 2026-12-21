/**
 * Tests for the legend bar layout (extensions/editorhint-mini/legend.ts).
 * Run: npm test
 */
import test from "node:test";
import assert from "node:assert/strict";
import { visibleWidth } from "@earendil-works/pi-tui";
import { formatKeys, renderLegendRows, type LegendStyle } from "../extensions/editorhint-mini/legend.ts";

const PLAIN: LegendStyle = { key: (text) => text, label: (text) => text };

test("formatKeys: blank entries are skipped, the rest join with a slash", () => {
	assert.equal(formatKeys(["ctrl+left", "ctrl+right"]), "ctrl+left/ctrl+right");
	assert.equal(formatKeys(["ctrl+w", "  "]), "ctrl+w");
	assert.equal(formatKeys([]), "");
});

test("renderLegendRows: one layout line per input row, hints in order", () => {
	const lines = renderLegendRows(
		[[{ keys: ["ctrl+a"], label: "one" }, { keys: ["ctrl+b"], label: "two" }]],
		80,
		PLAIN,
	);
	assert.deepEqual(lines, ["ctrl+a one   ctrl+b two"]);
});

test("renderLegendRows: trailing hints that do not fit are dropped, never wrapped", () => {
	const rows = [
		[
			{ keys: ["ctrl+l"], label: "model" },
			{ keys: ["ctrl+o"], label: "tools" },
			{ keys: ["ctrl+g"], label: "editor" },
		],
	];
	const wide = renderLegendRows(rows, 80, PLAIN);
	assert.equal(wide.length, 1);
	assert.deepEqual(wide, ["ctrl+l model   ctrl+o tools   ctrl+g editor"]);

	const narrow = renderLegendRows(rows, 27, PLAIN);
	assert.deepEqual(narrow, ["ctrl+l model   ctrl+o tools"]);
	assert.ok(visibleWidth(narrow[0]!) <= 27);

	const tiny = renderLegendRows(rows, 12, PLAIN);
	assert.deepEqual(tiny, ["ctrl+l model"]);
	assert.ok(visibleWidth(tiny[0]!) <= 12);
});

test("renderLegendRows: a hint without keys renders as its label", () => {
	const lines = renderLegendRows([[{ keys: [], label: "12 chars" }]], 40, PLAIN);
	assert.deepEqual(lines, ["12 chars"]);
});

test("renderLegendRows: a single hint wider than the row is truncated", () => {
	const lines = renderLegendRows([[{ keys: ["shift+left/right/up/down"], label: "select" }]], 20, PLAIN);
	assert.equal(lines.length, 1);
	assert.ok(visibleWidth(lines[0]!) <= 20, `width ${visibleWidth(lines[0]!)}`);
	assert.ok(lines[0]!.startsWith("shift+left/right"), lines[0]!);
});

test("renderLegendRows: rows that run out of room still occupy a line", () => {
	const lines = renderLegendRows(
		[
			[{ keys: ["ctrl+a"], label: "first" }],
			[{ keys: ["ctrl+shift+something"], label: "long" }],
		],
		6,
		PLAIN,
	);
	assert.equal(lines.length, 2);
	for (const line of lines) assert.ok(visibleWidth(line) <= 6);
});

test("renderLegendRows: styling does not affect the width budget", () => {
	const ansi: LegendStyle = {
		key: (text) => `\x1b[2m${text}\x1b[22m`,
		label: (text) => `\x1b[90m${text}\x1b[39m`,
	};
	const rows = [
		[
			{ keys: ["ctrl+left/ctrl+right"], label: "word" },
			{ keys: ["ctrl+w"], label: "del word" },
		],
	];
	const lines = renderLegendRows(rows, 44, ansi);
	assert.equal(lines.length, 1);
	assert.ok(visibleWidth(lines[0]!) <= 44);
	// the full text is still there, only hidden behind ANSI codes
	const stripped = lines[0]!.replace(/\x1b\[[0-9;]*m/g, "");
	assert.equal(stripped, "ctrl+left/ctrl+right word   ctrl+w del word");
});

test("renderLegendRows: zero width yields no rows", () => {
	assert.deepEqual(renderLegendRows([[{ keys: ["a"], label: "b" }]], 0, PLAIN), []);
});
