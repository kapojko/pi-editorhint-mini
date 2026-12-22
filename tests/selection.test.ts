/**
 * Tests for selection geometry (extensions/editorhint-mini/selection.ts).
 * Run: npm test
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
	cursorCell,
	deleteLinesFromLines,
	deleteRangeFromLines,
	highlightSpans,
	lineRangeForDeletion,
	normalizeRange,
	rangeCharCount,
	rangeIsEmpty,
	rangeText,
	sameSnapshot,
	type VisualLine,
} from "../extensions/editorhint-mini/selection.ts";

const pos = (line: number, col: number) => ({ line, col });

test("normalizeRange: document order regardless of direction", () => {
	assert.deepEqual(normalizeRange(pos(0, 2), pos(0, 6)), { start: pos(0, 2), end: pos(0, 6) });
	assert.deepEqual(normalizeRange(pos(0, 6), pos(0, 2)), { start: pos(0, 2), end: pos(0, 6) });
	assert.deepEqual(normalizeRange(pos(2, 1), pos(0, 4)), { start: pos(0, 4), end: pos(2, 1) });
	assert.deepEqual(normalizeRange(pos(1, 1), pos(1, 1)), { start: pos(1, 1), end: pos(1, 1) });
});

test("rangeIsEmpty", () => {
	assert.equal(rangeIsEmpty({ start: pos(0, 1), end: pos(0, 1) }), true);
	assert.equal(rangeIsEmpty({ start: pos(0, 1), end: pos(0, 2) }), false);
	assert.equal(rangeIsEmpty({ start: pos(0, 1), end: pos(1, 0) }), false);
});

test("rangeCharCount: single line, multi line, empty", () => {
	assert.equal(rangeCharCount(["hello"], { start: pos(0, 0), end: pos(0, 5) }), 5);
	assert.equal(rangeCharCount(["hello"], { start: pos(0, 2), end: pos(0, 2) }), 0);
	// "ello" + newline + "wo" = 7 code points
	assert.equal(rangeCharCount(["hello", "world"], { start: pos(0, 1), end: pos(1, 2) }), 7);
	// whole document of two lines: 5 + 1 + 5
	assert.equal(rangeCharCount(["hello", "world"], { start: pos(0, 0), end: pos(1, 5) }), 11);
	// empty middle line still counts its newline
	assert.equal(rangeCharCount(["ab", "", "cd"], { start: pos(0, 1), end: pos(2, 1) }), 4);
	assert.equal(rangeCharCount(["he🙂llo"], { start: pos(0, 0), end: pos(0, 7) }), 6);
});

test("sameSnapshot: text and caret must both match", () => {
	const snapshot = { text: "abc", cursor: pos(0, 1) };
	assert.equal(sameSnapshot(snapshot, { text: "abc", cursor: pos(0, 1) }), true);
	assert.equal(sameSnapshot(snapshot, { text: "abcd", cursor: pos(0, 1) }), false);
	assert.equal(sameSnapshot(snapshot, { text: "abc", cursor: pos(0, 2) }), false);
});

test("cursorCell: caret inside a row", () => {
	const visual: VisualLine[] = [{ logicalLine: 0, startCol: 0, length: 5 }];
	assert.deepEqual(cursorCell(["hello"], visual, pos(0, 2)), { visualRow: 0, col: 2, length: 1 });
});

test("cursorCell: caret at the end of a wrapped segment belongs to the last segment", () => {
	const visual: VisualLine[] = [
		{ logicalLine: 0, startCol: 0, length: 4 },
		{ logicalLine: 0, startCol: 4, length: 4 },
	];
	assert.deepEqual(cursorCell(["abcdefgh"], visual, pos(0, 4)), { visualRow: 1, col: 0, length: 1 });
	// end of the logical line, measured in columns
	assert.deepEqual(cursorCell(["abcdefgh"], visual, pos(0, 8)), { visualRow: 1, col: 4, length: 1 });
});

test("cursorCell: a wide character occupies two columns", () => {
	const visual: VisualLine[] = [{ logicalLine: 0, startCol: 0, length: 3 }];
	assert.deepEqual(cursorCell(["日本a"], visual, pos(0, 1)), { visualRow: 0, col: 2, length: 2 });
});

test("highlightSpans: forward selection on one row", () => {
	const spans = highlightSpans({
		lines: ["hello world"],
		range: { start: pos(0, 0), end: pos(0, 5) },
		visualLines: [{ logicalLine: 0, startCol: 0, length: 11 }],
		scrollOffset: 0,
		visibleCount: 1,
	});
	assert.deepEqual(spans, [{ row: 0, col: 0, length: 5 }]);
});

test("highlightSpans: the caret cell is carved out of the span", () => {
	// Backward selection: the caret sits on the first selected character.
	const spans = highlightSpans({
		lines: ["hello world"],
		range: { start: pos(0, 0), end: pos(0, 5) },
		visualLines: [{ logicalLine: 0, startCol: 0, length: 11 }],
		scrollOffset: 0,
		visibleCount: 1,
		cursor: { visualRow: 0, col: 0, length: 1 },
	});
	assert.deepEqual(spans, [{ row: 0, col: 1, length: 4 }]);

	// Caret in the middle of the span splits it in two.
	const middle = highlightSpans({
		lines: ["hello world"],
		range: { start: pos(0, 0), end: pos(0, 5) },
		visualLines: [{ logicalLine: 0, startCol: 0, length: 11 }],
		scrollOffset: 0,
		visibleCount: 1,
		cursor: { visualRow: 0, col: 2, length: 1 },
	});
	assert.deepEqual(middle, [
		{ row: 0, col: 0, length: 2 },
		{ row: 0, col: 3, length: 2 },
	]);
});

test("highlightSpans: selection across lines", () => {
	const spans = highlightSpans({
		lines: ["abc", "def"],
		range: { start: pos(0, 1), end: pos(1, 2) },
		visualLines: [
			{ logicalLine: 0, startCol: 0, length: 3 },
			{ logicalLine: 1, startCol: 0, length: 3 },
		],
		scrollOffset: 0,
		visibleCount: 2,
	});
	assert.deepEqual(spans, [
		{ row: 0, col: 1, length: 2 },
		{ row: 1, col: 0, length: 2 },
	]);
});

test("highlightSpans: selection on a wrapped line", () => {
	const visualLines: VisualLine[] = [
		{ logicalLine: 0, startCol: 0, length: 4 },
		{ logicalLine: 0, startCol: 4, length: 4 },
		{ logicalLine: 0, startCol: 8, length: 2 },
	];
	const spans = highlightSpans({
		lines: ["abcdefghij"],
		range: { start: pos(0, 2), end: pos(0, 9) },
		visualLines,
		scrollOffset: 0,
		visibleCount: 3,
	});
	assert.deepEqual(spans, [
		{ row: 0, col: 2, length: 2 },
		{ row: 1, col: 0, length: 4 },
		{ row: 2, col: 0, length: 1 },
	]);
});

test("highlightSpans: scrollOffset shifts rows and off-screen spans are dropped", () => {
	const visualLines: VisualLine[] = [
		{ logicalLine: 0, startCol: 0, length: 4 },
		{ logicalLine: 0, startCol: 4, length: 4 },
		{ logicalLine: 0, startCol: 8, length: 2 },
	];
	const spans = highlightSpans({
		lines: ["abcdefghij"],
		range: { start: pos(0, 2), end: pos(0, 9) },
		visualLines,
		scrollOffset: 1,
		visibleCount: 1,
	});
	assert.deepEqual(spans, [{ row: 0, col: 0, length: 4 }]);
});

test("highlightSpans: wide characters are measured in columns", () => {
	const spans = highlightSpans({
		lines: ["日本語abc"],
		range: { start: pos(0, 0), end: pos(0, 2) },
		visualLines: [{ logicalLine: 0, startCol: 0, length: 6 }],
		scrollOffset: 0,
		visibleCount: 1,
	});
	// "日本" is four columns wide
	assert.deepEqual(spans, [{ row: 0, col: 0, length: 4 }]);
});

test("rangeText: the text a range covers, lines joined with newlines", () => {
	assert.equal(rangeText(["hello world"], { start: pos(0, 0), end: pos(0, 5) }), "hello");
	assert.equal(rangeText(["hello world"], { start: pos(0, 2), end: pos(0, 2) }), "");
	assert.equal(rangeText(["hello", "world"], { start: pos(0, 1), end: pos(1, 2) }), "ello\nwo");
	assert.equal(rangeText(["aa", "", "cc"], { start: pos(0, 1), end: pos(2, 1) }), "a\n\nc");
});

test("deleteRangeFromLines: same line, caret lands at the range start", () => {
	const lines = ["hello world"];
	assert.deepEqual(deleteRangeFromLines(lines, { start: pos(0, 0), end: pos(0, 6) }), {
		lines: ["world"],
		cursor: pos(0, 0),
	});
	assert.deepEqual(deleteRangeFromLines(lines, { start: pos(0, 2), end: pos(0, 6) }), {
		lines: ["heworld"],
		cursor: pos(0, 2),
	});
	// the input is never mutated
	assert.deepEqual(lines, ["hello world"]);
});

test("deleteRangeFromLines: across lines the remainder is joined", () => {
	assert.deepEqual(deleteRangeFromLines(["hello", "world"], { start: pos(0, 1), end: pos(1, 2) }), {
		lines: ["hrld"],
		cursor: pos(0, 1),
	});
	assert.deepEqual(deleteRangeFromLines(["aa", "", "cc"], { start: pos(0, 1), end: pos(2, 1) }), {
		lines: ["ac"],
		cursor: pos(0, 1),
	});
	assert.deepEqual(deleteRangeFromLines(["aa", "bb", "cc"], { start: pos(0, 0), end: pos(1, 2) }), {
		lines: ["", "cc"],
		cursor: pos(0, 0),
	});
});

test("deleteRangeFromLines: an empty range leaves the text alone", () => {
	assert.deepEqual(deleteRangeFromLines(["abc"], { start: pos(0, 1), end: pos(0, 1) }), {
		lines: ["abc"],
		cursor: pos(0, 1),
	});
});

test("lineRangeForDeletion: no selection uses the caret line", () => {
	assert.deepEqual(lineRangeForDeletion(["a", "b", "c"], null, pos(1, 2)), { firstLine: 1, lastLine: 1 });
	assert.deepEqual(lineRangeForDeletion(["a", "b", "c"], null, pos(0, 0)), { firstLine: 0, lastLine: 0 });
	assert.deepEqual(lineRangeForDeletion(["a", "b", "c"], null, pos(2, 1)), { firstLine: 2, lastLine: 2 });
});

test("lineRangeForDeletion: a selection spans every line it touches", () => {
	assert.deepEqual(lineRangeForDeletion(["a", "b", "c"], { start: pos(1, 1), end: pos(1, 3) }, pos(1, 3)), {
		firstLine: 1,
		lastLine: 1,
	});
	assert.deepEqual(lineRangeForDeletion(["a", "b", "c", "d"], { start: pos(1, 2), end: pos(3, 1) }, pos(3, 1)), {
		firstLine: 1,
		lastLine: 3,
	});
	// Ends at column 0 of a later line: that line was never entered, so it stays.
	assert.deepEqual(lineRangeForDeletion(["a", "b", "c", "d"], { start: pos(1, 2), end: pos(2, 0) }, pos(2, 0)), {
		firstLine: 1,
		lastLine: 1,
	});
});

test("lineRangeForDeletion: an empty range falls back to the caret line", () => {
	assert.deepEqual(lineRangeForDeletion(["a", "b", "c"], { start: pos(2, 1), end: pos(2, 1) }, pos(2, 1)), {
		firstLine: 2,
		lastLine: 2,
	});
});

test("deleteLinesFromLines: removes the block and moves the caret", () => {
	// Middle line: the caret goes to the start of the line that took its place.
	assert.deepEqual(deleteLinesFromLines(["a", "b", "c"], 1, 1), { lines: ["a", "c"], cursor: pos(1, 0) });
	// First line.
	assert.deepEqual(deleteLinesFromLines(["a", "b", "c"], 0, 0), { lines: ["b", "c"], cursor: pos(0, 0) });
	// Last line: the caret goes to the end of the new last line (vim dd).
	assert.deepEqual(deleteLinesFromLines(["a", "b", "c"], 2, 2), { lines: ["a", "b"], cursor: pos(1, 1) });
	// A multi-line block.
	assert.deepEqual(deleteLinesFromLines(["a", "b", "c", "d"], 1, 2), { lines: ["a", "d"], cursor: pos(1, 0) });
});

test("deleteLinesFromLines: always leaves at least one line", () => {
	assert.deepEqual(deleteLinesFromLines(["a"], 0, 0), { lines: [""], cursor: pos(0, 0) });
	assert.deepEqual(deleteLinesFromLines(["a", "b", "c"], 0, 2), { lines: [""], cursor: pos(0, 0) });
});

test("deleteLinesFromLines: does not mutate the input", () => {
	const lines = ["a", "b", "c"];
	deleteLinesFromLines(lines, 1, 1);
	assert.deepEqual(lines, ["a", "b", "c"]);
});

test("highlightSpans: empty selection paints nothing", () => {
	const spans = highlightSpans({
		lines: ["hello"],
		range: { start: pos(0, 2), end: pos(0, 2) },
		visualLines: [{ logicalLine: 0, startCol: 0, length: 5 }],
		scrollOffset: 0,
		visibleCount: 1,
	});
	assert.deepEqual(spans, []);
});
