import test from "node:test";
import assert from "node:assert/strict";
import { unfoldPasteMarkers } from "../extensions/editorhint-mini/unfold.ts";

const PASTES = new Map<number, string>([
	[1, "alpha\nbeta"],
	[2, "single"],
]);

test("unfold replaces every marker with its stored content", () => {
	const result = unfoldPasteMarkers(["before [paste #1 +2 lines] mid [paste #2 6 chars] after"], PASTES, {
		line: 0,
		col: 0,
	});
	assert.deepEqual(result.lines, ["before alpha", "beta mid single after"]);
	assert.equal(result.unfolded, 2);
	assert.deepEqual([...result.usedIds], [1, 2]);
});

test("unfold leaves markers with unknown ids untouched", () => {
	const result = unfoldPasteMarkers(["[paste #9 +3 lines]"], PASTES, { line: 0, col: 0 });
	assert.deepEqual(result.lines, ["[paste #9 +3 lines]"]);
	assert.equal(result.unfolded, 0);
	assert.deepEqual([...result.usedIds], []);
});

test("unfold moves a cursor past a marker onto the expanded tail", () => {
	// cursor at the end of "x [paste #1 +2 lines]" -> end of "x alpha\nbeta"
	const result = unfoldPasteMarkers(["x [paste #1 +2 lines]"], PASTES, { line: 0, col: 21 });
	assert.deepEqual(result.lines, ["x alpha", "beta"]);
	assert.deepEqual(result.cursor, { line: 1, col: 4 });
});

test("unfold keeps a cursor on an earlier line and shifts later lines down", () => {
	const result = unfoldPasteMarkers(["[paste #1 +2 lines]", "tail"], PASTES, { line: 1, col: 2 });
	assert.deepEqual(result.lines, ["alpha", "beta", "tail"]);
	assert.deepEqual(result.cursor, { line: 2, col: 2 });
});
