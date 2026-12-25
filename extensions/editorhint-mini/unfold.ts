/**
 * Unfolding pi-tui's paste markers (`[paste #1 +12 lines]`, `[paste #1 1234 chars]`).
 *
 * A bracketed paste over 10 lines or 1000 chars is stored in the editor's
 * private `pastes` map and only the marker is shown. This replaces every
 * marker with its stored content, mapping the cursor through each
 * replacement so it stays on the same text. Markers whose id is not in the
 * map (hand-typed, or already orphaned) are left untouched.
 */

/** The same marker shape pi-tui recognises (`editor.js`: PASTE_MARKER_REGEX). */
const PASTE_MARKER_REGEX = /\[paste #(\d+)( (\+\d+ lines|\d+ chars))?\]/g;

export interface UnfoldResult {
	lines: string[];
	cursor: { line: number; col: number };
	/** How many markers were replaced. */
	unfolded: number;
	/** Paste ids whose content was actually used, so the caller can drop them. */
	usedIds: ReadonlySet<number>;
}

/**
 * Expand one line, returning the expanded line and, when `cursorCol` is the
 * caret column in the original line, the caret's column in the expanded line
 * (counting `\n` as a single character, so it can be split afterwards).
 * A caret inside a marker lands at the end of its expansion; a caret at a
 * marker boundary lands on the corresponding boundary of the expansion.
 */
function expandLine(
	line: string,
	pastes: ReadonlyMap<number, string>,
	cursorCol: number | undefined,
	usedIds: Set<number>,
): { expanded: string; cursorOffset?: number } {
	const regex = new RegExp(PASTE_MARKER_REGEX.source, "g");
	let expanded = "";
	let prevEnd = 0;
	let cursorOffset: number | undefined;
	let match: RegExpExecArray | null;
	while ((match = regex.exec(line)) !== null) {
		const marker = match[0];
		const content = pastes.get(Number(match[1]));
		if (content === undefined) continue; // unknown id: leave the marker as-is
		usedIds.add(Number(match[1]));
		const gap = match.index - prevEnd;
		if (cursorOffset === undefined && cursorCol !== undefined) {
			if (cursorCol <= match.index) {
				cursorOffset = expanded.length + gap;
			} else if (cursorCol <= match.index + marker.length) {
				cursorOffset = expanded.length + gap + content.length;
			}
		}
		expanded += line.slice(prevEnd, match.index) + content;
		prevEnd = match.index + marker.length;
	}
	expanded += line.slice(prevEnd);
	if (cursorOffset === undefined && cursorCol !== undefined) {
		cursorOffset = expanded.length - (line.length - cursorCol);
	}
	return { expanded, cursorOffset };
}

export function unfoldPasteMarkers(
	lines: readonly string[],
	pastes: ReadonlyMap<number, string>,
	cursor: { line: number; col: number },
): UnfoldResult {
	let cursorLine = cursor.line;
	let cursorCol = cursor.col;
	let unfolded = 0;
	const usedIds = new Set<number>();
	const out: string[] = [];
	for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
		const line = lines[lineIndex]!;
		if (pastes.size === 0) {
			out.push(line);
			continue;
		}
		const before = usedIds.size;
		const { expanded, cursorOffset } = expandLine(line, pastes, lineIndex === cursorLine ? cursorCol : undefined, usedIds);
		unfolded += usedIds.size - before;
		if (cursorOffset !== undefined) {
			const segments = expanded.split("\n");
			// Split the expanded line at the caret offset.
			let remaining = cursorOffset;
			let segmentIndex = 0;
			while (segmentIndex < segments.length - 1 && remaining > segments[segmentIndex]!.length) {
				remaining -= segments[segmentIndex]!.length + 1; // +1 for the newline
				segmentIndex++;
			}
			cursorLine = lineIndex + segmentIndex;
			cursorCol = remaining;
		} else if (lineIndex < cursorLine) {
			// Expansions above the cursor push its line down by their extra lines.
			cursorLine += expanded.split("\n").length - 1;
		}
		out.push(...expanded.split("\n"));
	}
	return { lines: out, cursor: { line: cursorLine, col: cursorCol }, unfolded, usedIds };
}
