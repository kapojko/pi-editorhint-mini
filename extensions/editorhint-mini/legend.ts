/**
 * nano-style hint rows: key/label pairs laid out greedily to fit a width.
 *
 * Widths are measured in terminal columns, never in string length, so wide
 * characters and emoji in a key label cannot push a row past the editor.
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

/** Space between two hints. */
const GAP = "   ";

/** Configured keys of one action show as `ctrl+left/ctrl+right`, like pi's own key hints. */
export function formatKeys(keys: readonly string[]): string {
	return keys.filter((key) => key.trim().length > 0).join("/");
}

/**
 * Lays out every row greedily: hints are appended in order and the rest of the
 * row is dropped once the next hint would not fit. A single hint wider than the
 * whole row is truncated instead of overflowing it. Rows are never wrapped, so
 * the legend always occupies exactly `rows.length` lines.
 */
export function renderLegendRows(rows: readonly (readonly Hint[])[], width: number, style: LegendStyle): string[] {
	const lines: string[] = [];
	if (width <= 0) return lines;
	const gapWidth = visibleWidth(GAP);
	for (const row of rows) {
		let line = "";
		let used = 0;
		for (const hint of row) {
			const keys = formatKeys(hint.keys);
			const plain = keys ? `${keys} ${hint.label}` : hint.label;
			const plainWidth = visibleWidth(plain);
			if (plainWidth === 0) continue;
			const styled = keys ? `${style.key(keys)} ${style.label(hint.label)}` : style.label(hint.label);
			if (used === 0) {
				if (plainWidth > width) {
					line = truncateToWidth(styled, width, "");
					break;
				}
				line = styled;
				used = plainWidth;
				continue;
			}
			if (used + gapWidth + plainWidth > width) break;
			line += GAP + styled;
			used += gapWidth + plainWidth;
		}
		lines.push(line);
	}
	return lines;
}
