/**
 * Selection geometry and change detection — pure functions, no editor state.
 *
 * Coordinates: a Pos is { line, col } in UTF-16 units of the editor's own lines
 * (the units pi's Editor keeps in `state`). A Range is always normalized:
 * start inclusive, end exclusive, in document order. Highlight spans are in
 * terminal columns because that is what slicing rendered rows works in, and
 * wide characters, emoji and combining marks do not map 1:1 to code units.
 */
import { visibleWidth } from "@earendil-works/pi-tui";

export interface Pos {
	line: number;
	col: number;
}

export interface Range {
	start: Pos;
	end: Pos;
}

/** One wrapped row as returned by pi-tui's Editor.buildVisualLineMap(). */
export interface VisualLine {
	logicalLine: number;
	startCol: number;
	length: number;
}

/** The cell the editor draws the caret in, in absolute visual-line coordinates. */
export interface Cell {
	visualRow: number;
	col: number;
	length: number;
}

/** A span to paint inside one visible content row, 0 = first visible row of the editor. */
export interface Highlight {
	row: number;
	col: number;
	length: number;
}

/** What a selection was made against; any difference means it is stale. */
export interface Snapshot {
	text: string;
	cursor: Pos;
}

export function comparePos(a: Pos, b: Pos): number {
	return a.line === b.line ? a.col - b.col : a.line - b.line;
}

export function normalizeRange(anchor: Pos, head: Pos): Range {
	return comparePos(anchor, head) <= 0 ? { start: anchor, end: head } : { start: head, end: anchor };
}

export function rangeIsEmpty(range: Range): boolean {
	return comparePos(range.start, range.end) >= 0;
}

export function sameSnapshot(a: Snapshot, b: Snapshot): boolean {
	return a.text === b.text && a.cursor.line === b.cursor.line && a.cursor.col === b.cursor.col;
}

/** The text the range covers, lines joined with a newline. */
export function rangeText(lines: readonly string[], range: Range): string {
	if (rangeIsEmpty(range)) return "";
	const startLine = lines[range.start.line] ?? "";
	if (range.start.line === range.end.line) return startLine.slice(range.start.col, range.end.col);
	const parts: string[] = [startLine.slice(range.start.col)];
	for (let line = range.start.line + 1; line < range.end.line; line++) parts.push(lines[line] ?? "");
	parts.push((lines[range.end.line] ?? "").slice(0, range.end.col));
	return parts.join("\n");
}

export interface Deletion {
	lines: string[];
	/** Where the caret belongs after the range is gone: the start of the range. */
	cursor: Pos;
}

/** Removes the range from a copy of the lines; the input array is never mutated. */
export function deleteRangeFromLines(lines: readonly string[], range: Range): Deletion {
	const cursor: Pos = { line: range.start.line, col: range.start.col };
	if (rangeIsEmpty(range)) return { lines: [...lines], cursor };
	if (range.start.line === range.end.line) {
		const line = lines[range.start.line] ?? "";
		const next = [...lines];
		next[range.start.line] = line.slice(0, range.start.col) + line.slice(range.end.col);
		return { lines: next, cursor };
	}
	const head = (lines[range.start.line] ?? "").slice(0, range.start.col);
	const tail = (lines[range.end.line] ?? "").slice(range.end.col);
	const next = [...lines.slice(0, range.start.line), head + tail, ...lines.slice(range.end.line + 1)];
	return { lines: next, cursor };
}

/**
 * The whole lines a delete-line action removes.
 *
 * With a selection: every line the range touches. A range that ends at column 0
 * of a later line never entered that line, so it is left out. Without one: the
 * line the caret is on. Both ends are clamped to real lines.
 */
export function lineRangeForDeletion(
	lines: readonly string[],
	range: Range | null,
	cursor: Pos,
): { firstLine: number; lastLine: number } {
	const count = lines.length;
	const clamp = (line: number) => Math.max(0, Math.min(line, count - 1));
	if (range && !rangeIsEmpty(range)) {
		const firstLine = clamp(range.start.line);
		let lastLine = clamp(range.end.line);
		if (range.end.col === 0 && lastLine > firstLine) lastLine -= 1;
		return { firstLine, lastLine: Math.max(firstLine, lastLine) };
	}
	const line = clamp(cursor.line);
	return { firstLine: line, lastLine: line };
}

/**
 * Removes the inclusive line block [firstLine, lastLine] from a copy of the
 * lines; the input array is never mutated. Always leaves at least one line.
 * The caret goes to the start of the line that took the block's place, or to
 * the end of the final line when the block included it (vim `dd` behaviour).
 */
export function deleteLinesFromLines(
	lines: readonly string[],
	firstLine: number,
	lastLine: number,
): Deletion {
	const next = [...lines.slice(0, firstLine), ...lines.slice(lastLine + 1)];
	if (next.length === 0) next.push("");
	const cursor: Pos =
		firstLine < next.length
			? { line: firstLine, col: 0 }
			: { line: next.length - 1, col: (next[next.length - 1] ?? "").length };
	return { lines: next, cursor };
}

/** Code points the range covers; every line break counts as one. */
export function rangeCharCount(lines: readonly string[], range: Range): number {
	if (rangeIsEmpty(range)) return 0;
	let count = 0;
	for (let line = range.start.line; line <= range.end.line; line++) {
		const text = lines[line] ?? "";
		const from = line === range.start.line ? range.start.col : 0;
		const to = line === range.end.line ? range.end.col : text.length;
		count += [...text.slice(from, to)].length;
		if (line < range.end.line) count += 1;
	}
	return count;
}

/**
 * The cell the caret occupies. Mirrors pi-tui's own lookup: a column at the end
 * of a wrapped segment belongs to the last segment of its logical line.
 */
export function cursorCell(
	lines: readonly string[],
	visualLines: readonly VisualLine[],
	cursor: Pos,
): Cell | undefined {
	for (let index = 0; index < visualLines.length; index++) {
		const visual = visualLines[index];
		if (!visual || visual.logicalLine !== cursor.line) continue;
		const offset = cursor.col - visual.startCol;
		const lastOfLine =
			index === visualLines.length - 1 || visualLines[index + 1]?.logicalLine !== visual.logicalLine;
		if (offset < 0 || offset > visual.length) continue;
		if (offset === visual.length && !lastOfLine) continue;
		const text = (lines[visual.logicalLine] ?? "").slice(visual.startCol, visual.startCol + visual.length);
		const col = visibleWidth(text.slice(0, offset));
		const cell = offset >= text.length ? "" : ([...text.slice(offset)][0] ?? "");
		return { visualRow: index, col, length: cell ? Math.max(1, visibleWidth(cell)) : 1 };
	}
	return undefined;
}

/**
 * Spans to paint for a selection, in visible-row coordinates.
 *
 * The caret cell is left out on purpose: pi renders the caret as a
 * zero-width marker wrapped around the glyph, and keeping that glyph out of
 * the painted slice means the markers are never cut in half.
 */
export function highlightSpans(input: {
	lines: readonly string[];
	range: Range;
	visualLines: readonly VisualLine[];
	scrollOffset: number;
	visibleCount: number;
	cursor?: Cell;
}): Highlight[] {
	const { lines, range, visualLines, scrollOffset, visibleCount, cursor } = input;
	const spans: Highlight[] = [];
	if (rangeIsEmpty(range)) return spans;
	const first = Math.max(0, scrollOffset);
	const last = Math.min(visualLines.length, scrollOffset + visibleCount);
	for (let index = first; index < last; index++) {
		const visual = visualLines[index];
		if (!visual) continue;
		if (visual.logicalLine < range.start.line || visual.logicalLine > range.end.line) continue;
		const text = lines[visual.logicalLine] ?? "";
		const selectedFrom = visual.logicalLine === range.start.line ? range.start.col : 0;
		const selectedTo = visual.logicalLine === range.end.line ? range.end.col : text.length;
		const from = Math.max(selectedFrom, visual.startCol);
		const to = Math.min(selectedTo, visual.startCol + visual.length);
		if (to <= from) continue;
		const chunk = text.slice(visual.startCol, visual.startCol + visual.length);
		const col = visibleWidth(chunk.slice(0, from - visual.startCol));
		const end = visibleWidth(chunk.slice(0, to - visual.startCol));
		if (end <= col) continue;
		const pieces: Array<{ col: number; length: number }> = [];
		if (cursor === undefined || cursor.visualRow !== index) {
			pieces.push({ col, length: end - col });
		} else {
			const cursorEnd = cursor.col + cursor.length;
			if (cursor.col > col) pieces.push({ col, length: Math.min(end, cursor.col) - col });
			if (cursorEnd < end) pieces.push({ col: cursorEnd, length: end - cursorEnd });
		}
		for (const piece of pieces) {
			if (piece.length > 0) spans.push({ row: index - scrollOffset, col: piece.col, length: piece.length });
		}
	}
	return spans;
}
