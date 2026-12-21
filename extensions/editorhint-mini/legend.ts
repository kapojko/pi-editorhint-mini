/**
 * The key legend grid: rows of cells, each cell one or more `keys label` hints,
 * laid out as a table whose column widths come from the widest cell in that
 * column across all rows. Columns that do not fit the terminal width are
 * dropped from the right, so the legend never wraps and never overflows.
 *
 * Widths are measured in terminal columns, never in string length, so wide
 * characters and emoji cannot push a row past the editor.
 */
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

export interface Hint {
	keys: readonly string[];
	label: string;
}

export interface LegendStyle {
	key(text: string): string;
	label(text: string): string;
}

/** One grid cell; a cell holds one hint, or several side by side (model + thinking). */
export type LegendCell = readonly Hint[];
/** One grid row, left to right. */
export type LegendRow = readonly LegendCell[];

/** Space between two columns. */
const GAP = "   ";
/** Space between two hints that share one cell. */
const INNER_GAP = "  ";

/** Configured keys of one action show as `ctrl+left/ctrl+right`, like pi's own key hints. */
export function formatKeys(keys: readonly string[]): string {
	return keys
		.map((key) => key.trim())
		.filter((key) => key.length > 0)
		.join("/");
}

interface CellLine {
	styled: string;
	width: number;
}

function measureCell(cell: LegendCell, style: LegendStyle): CellLine {
	const parts: CellLine[] = [];
	for (const hint of cell) {
		const keys = formatKeys(hint.keys);
		const plain = keys ? `${keys} ${hint.label}` : hint.label;
		const width = visibleWidth(plain);
		if (width === 0) continue;
		const styled = keys ? `${style.key(keys)} ${style.label(hint.label)}` : style.label(hint.label);
		parts.push({ styled, width });
	}
	if (parts.length === 0) return { styled: "", width: 0 };
	const inner = visibleWidth(INNER_GAP);
	return {
		styled: parts.map((part) => part.styled).join(INNER_GAP),
		width: parts.reduce((sum, part) => sum + part.width, 0) + inner * (parts.length - 1),
	};
}

/**
 * Lays the grid out for a given width. Exactly one line per input row is
 * returned, always `rows.length` lines, even when nothing fits.
 */
export function renderLegendGrid(rows: readonly LegendRow[], width: number, style: LegendStyle): string[] {
	if (rows.length === 0) return [];
	if (width <= 0) return rows.map(() => "");

	const measured = rows.map((row) => row.map((cell) => measureCell(cell, style)));
	const columns = measured.reduce((max, row) => Math.max(max, row.length), 0);
	const columnWidth: number[] = [];
	for (let column = 0; column < columns; column++) {
		let widest = 0;
		for (const row of measured) widest = Math.max(widest, row[column]?.width ?? 0);
		columnWidth.push(widest);
	}

	const gapWidth = visibleWidth(GAP);
	const totalWidth = (count: number): number => {
		let sum = 0;
		for (let column = 0; column < count; column++) sum += (columnWidth[column] ?? 0) + (column > 0 ? gapWidth : 0);
		return sum;
	};

	let keep = columns;
	while (keep > 0 && totalWidth(keep) > width) keep--;
	// Even a single cell that is too wide is shown, truncated: a legend that
	// vanishes on a narrow terminal is worse than a clipped one.
	if (keep === 0 && columns > 0) keep = 1;

	return measured.map((row) => {
		let line = "";
		for (let column = 0; column < keep; column++) {
			const cell = row[column];
			if (!cell) break;
			if (column > 0) line += GAP;
			const remaining = width - visibleWidth(line);
			if (column === keep - 1) {
				// Last kept column: pad nothing, and truncate a cell wider than the row.
				line += remaining >= cell.width ? cell.styled : truncateToWidth(cell.styled, Math.max(0, remaining), "");
				break;
			}
			line += cell.styled + " ".repeat(Math.max(0, (columnWidth[column] ?? cell.width) - cell.width));
		}
		return line.replace(/ +$/, "");
	});
}
