/**
 * The key legend: rows of cells, each cell one or more `keys label` hints.
 * Two layouts are offered:
 *
 * - `renderLegendResponsive()` spreads the cells over equal-width slots with
 *   left-aligned content — a single line when every cell fits one line of
 *   slots, one line per input row otherwise;
 * - `renderLegendGrid()` keeps a fixed column table whose column widths come
 *   from the widest cell in that column across all rows, dropping columns
 *   that do not fit from the right.
 *
 * Both never wrap and never overflow. Widths are measured in terminal
 * columns, never in string length, so wide characters and emoji cannot push
 * a row past the editor.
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
/** Columns kept free between two adjacent slots of the responsive layout. */
const SLOT_GAP = visibleWidth(GAP);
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

/** Width of one equal slot when `count` slots share `width`, keeping `SLOT_GAP` free between them. */
function slotWidth(width: number, count: number): number {
	if (count <= 0) return 0;
	return Math.floor((width - (count - 1) * SLOT_GAP) / count);
}

/**
 * Renders measured cells left-aligned inside equal-width slots. The caller
 * must only pass cells that fit: `cell.width <= slot` for every cell, which
 * is what the fit checks in `renderLegendResponsive()` guarantee.
 */
function placeCells(cells: readonly CellLine[], slot: number): string {
	let line = "";
	for (const [index, cell] of cells.entries()) {
		if (index > 0) line += " ".repeat(SLOT_GAP);
		line += cell.styled + " ".repeat(slot - cell.width);
	}
	return line.replace(/ +$/, "");
}

/**
 * Lays the rows out for a given width, spreading the cells over equal-width
 * slots with left-aligned content:
 *
 * - when every cell fits a single line of slots — the widest cell fits
 *   `slotWidth(width, count)` columns — the whole legend is one line;
 * - otherwise, when every cell still fits its row's slot, one line per input
 *   row. Rows with the same cell count share slot widths, so their columns
 *   line up.
 *
 * Adjacent slots keep `SLOT_GAP` columns free, so cells are never closer than
 * that and no line exceeds `width`. When even one cell would not fit its slot
 * whole, the column-dropping table of `renderLegendGrid()` takes over instead
 * of truncating.
 *
 * A pure function of (rows, width, style): recompute it on every render and a
 * terminal resize re-lays the legend out instead of keeping a stale one.
 */
export function renderLegendResponsive(rows: readonly LegendRow[], width: number, style: LegendStyle): string[] {
	if (rows.length === 0) return [];
	if (width <= 0) return rows.map(() => "");
	const measured = rows.map((row) => row.map((cell) => measureCell(cell, style)));

	// One line: every cell in reading order, when the widest fits its slot.
	const single = measured.flat();
	const singleSlot = slotWidth(width, single.length);
	if (singleSlot > 0 && single.every((cell) => cell.width <= singleSlot)) {
		return [placeCells(single, singleSlot)];
	}

	// One line per input row, cells in equal slots.
	const rowSlots = measured.map((row) => slotWidth(width, row.length));
	const rowsFit = measured.every((row, index) => {
		const slot = rowSlots[index] ?? 0;
		return row.every((cell) => cell.width <= slot);
	});
	if (rowsFit) {
		return measured.map((row, index) => placeCells(row, rowSlots[index] ?? 0));
	}

	// Too narrow for the cells to show whole: the column-dropping table.
	return renderLegendGrid(rows, width, style);
}
