/**
 * Tests for the legend grid layout (extensions/editorhint-mini/legend.ts).
 * Run: npm test
 */
import test from "node:test";
import assert from "node:assert/strict";
import { visibleWidth } from "@earendil-works/pi-tui";
import { formatKeys, renderLegendGrid, type LegendRow, type LegendStyle } from "../extensions/editorhint-mini/legend.ts";

const PLAIN: LegendStyle = { key: (text) => text, label: (text) => text };
const strip = (line: string) => line.replace(/\x1b\[[0-9;]*m/g, "");

test("formatKeys: blank entries are skipped, the rest join with a slash", () => {
	assert.equal(formatKeys(["ctrl+left", "ctrl+right"]), "ctrl+left/ctrl+right");
	assert.equal(formatKeys(["ctrl+w", "  "]), "ctrl+w");
	assert.equal(formatKeys([]), "");
});

const GRID: readonly LegendRow[] = [
	[[{ keys: ["ctrl+left/ctrl+right"], label: "word" }], [{ keys: ["ctrl+w/alt+d"], label: "del word" }], [{ keys: ["ctrl+u/ctrl+k"], label: "del line" }]],
	[
		[{ keys: ["ctrl+j"], label: "newline" }],
		[{ keys: ["ctrl+g"], label: "editor" }],
		[
			{ keys: ["ctrl+l"], label: "model" },
			{ keys: ["shift+tab"], label: "thinking" },
		],
	],
];

test("renderLegendGrid: columns are as wide as the widest cell in that column", () => {
	const lines = renderLegendGrid(GRID, 120, PLAIN);
	assert.equal(lines.length, 2);
	assert.deepEqual(lines, [
		"ctrl+left/ctrl+right word   ctrl+w/alt+d del word   ctrl+u/ctrl+k del line",
		"ctrl+j newline              ctrl+g editor           ctrl+l model  shift+tab thinking",
	]);
	// every column starts at the same offset in both rows
	assert.equal(lines[1]!.indexOf("ctrl+g editor"), lines[0]!.indexOf("ctrl+w/alt+d del word"));
	assert.equal(lines[1]!.indexOf("ctrl+l model"), lines[0]!.indexOf("ctrl+u/ctrl+k del line"));
});

test("renderLegendGrid: columns that do not fit are dropped from the right", () => {
	const lines = renderLegendGrid(GRID, 70, PLAIN);
	assert.deepEqual(lines, [
		"ctrl+left/ctrl+right word   ctrl+w/alt+d del word",
		"ctrl+j newline              ctrl+g editor",
	]);
	for (const line of lines) assert.ok(visibleWidth(line) <= 70);

	const lines2 = renderLegendGrid(GRID, 40, PLAIN);
	assert.deepEqual(lines2, ["ctrl+left/ctrl+right word", "ctrl+j newline"]);
	for (const line of lines2) assert.ok(visibleWidth(line) <= 40);
});

test("renderLegendGrid: a cell wider than the whole row is truncated, never wrapped", () => {
	const lines = renderLegendGrid(GRID, 12, PLAIN);
	assert.equal(lines.length, 2);
	for (const line of lines) assert.ok(visibleWidth(line) <= 12, `width ${visibleWidth(line)}`);
	assert.ok(lines[0]!.startsWith("ctrl+left"), lines[0]!);
});

test("renderLegendGrid: rows that run out of room still occupy a line", () => {
	const lines = renderLegendGrid(GRID, 4, PLAIN);
	assert.equal(lines.length, 2);
	for (const line of lines) assert.ok(visibleWidth(line) <= 4);
});

test("renderLegendGrid: several hints in one cell stay together", () => {
	const lines = renderLegendGrid(
		[[[{ keys: ["ctrl+l"], label: "model" }, { keys: ["shift+tab"], label: "thinking" }]]],
		80,
		PLAIN,
	);
	assert.deepEqual(lines, ["ctrl+l model  shift+tab thinking"]);
});

test("renderLegendGrid: a hint without keys renders as its label", () => {
	const lines = renderLegendGrid([[[{ keys: [], label: "8 chars" }]]], 40, PLAIN);
	assert.deepEqual(lines, ["8 chars"]);
});

test("renderLegendGrid: styling does not affect the width budget or the alignment", () => {
	const ansi: LegendStyle = {
		key: (text) => `\x1b[2m${text}\x1b[22m`,
		label: (text) => `\x1b[90m${text}\x1b[39m`,
	};
	const lines = renderLegendGrid(GRID, 120, ansi);
	assert.equal(lines.length, 2);
	for (const line of lines) assert.ok(visibleWidth(line) <= 120);
	assert.equal(
		lines[0]!.indexOf("\x1b[2mctrl+u/ctrl+k"),
		lines[1]!.indexOf("\x1b[2mctrl+l"),
		"third column starts at the same visible offset in both rows",
	);
	assert.equal(strip(lines[1]!), "ctrl+j newline              ctrl+g editor           ctrl+l model  shift+tab thinking");
});

test("renderLegendGrid: zero width yields empty rows", () => {
	assert.deepEqual(renderLegendGrid(GRID, 0, PLAIN), ["", ""]);
});

test("renderLegendGrid: no rows yields no lines", () => {
	assert.deepEqual(renderLegendGrid([], 40, PLAIN), []);
});
