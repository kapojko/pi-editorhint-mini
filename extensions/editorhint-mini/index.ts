/**
 * pi-editorhint-mini — two small editor affordances for the pi coding agent:
 *
 *   legend     two grey rows under the prompt editor listing the keys that are
 *              actually configured (read from the live KeybindingsManager, so
 *              keybindings.json shows through). Row 2 swaps for the selection
 *              and autocomplete keys while either is active. Hints are dropped
 *              from the right when the width runs out; nothing wraps.
 *   selection  shift+arrows select text (visible with the theme's selectedBg).
 *              The selection is view-only: it is cleared by any other key,
 *              including Escape (which then only clears, it does not abort the
 *              run), and by anything that changes the document or the caret
 *              behind the editor's back — undo, history, autocomplete,
 *              setEditorText, losing focus, autocomplete opening, a resize.
 *
 * No configuration, no commands, no dependencies beyond pi's own packages.
 *
 * Loading: pi -e D:/Home/pi-editorhint-mini
 */
import {
	CustomEditor,
	type ExtensionAPI,
	type ExtensionContext,
	type KeybindingsManager,
} from "@earendil-works/pi-coding-agent";
import { matchesKey, sliceByColumn, visibleWidth, type EditorTheme, type TUI } from "@earendil-works/pi-tui";
import { plainArrow, shiftArrowDirection } from "./keys.ts";
import { renderLegendRows, type Hint, type LegendStyle } from "./legend.ts";
import {
	cursorCell,
	highlightSpans,
	normalizeRange,
	rangeCharCount,
	rangeIsEmpty,
	sameSnapshot,
	type Highlight,
	type Pos,
	type Snapshot,
	type VisualLine,
} from "./selection.ts";

type HueTheme = ExtensionContext["ui"]["theme"];
type KeybindingId = Parameters<KeybindingsManager["getKeys"]>[0];

interface DocumentState {
	lines: string[];
	cursor: Pos;
}

/**
 * pi-tui's Editor keeps these on the instance, but its type declarations mark
 * them `private` (verified against @earendil-works/pi-tui >= 0.87.1 as shipped
 * in pi-bolt). They are read through this narrow view and feature-checked at
 * use; when a member is gone the legend still renders and the highlight is
 * skipped, so a pi update can cost the feature but cannot crash the editor.
 */
interface EditorInternals {
	state: { lines: string[]; cursorLine: number; cursorCol: number };
	lastWidth: number;
	scrollOffset: number;
	renderedVisibleLineCount: number;
	buildVisualLineMap(width: number): VisualLine[];
}

function internalsOf(editor: CustomEditor): EditorInternals | undefined {
	const candidate = editor as unknown as Partial<EditorInternals>;
	const state = candidate.state;
	if (!state || !Array.isArray(state.lines)) return undefined;
	if (typeof state.cursorLine !== "number" || typeof state.cursorCol !== "number") return undefined;
	if (typeof candidate.buildVisualLineMap !== "function") return undefined;
	if (typeof candidate.lastWidth !== "number") return undefined;
	if (typeof candidate.scrollOffset !== "number") return undefined;
	if (typeof candidate.renderedVisibleLineCount !== "number") return undefined;
	return candidate as EditorInternals;
}

function documentStateOf(internals: EditorInternals): DocumentState {
	return {
		lines: internals.state.lines,
		cursor: { line: internals.state.cursorLine, col: internals.state.cursorCol },
	};
}

function snapshotOf(document: DocumentState): Snapshot {
	return { text: document.lines.join("\n"), cursor: document.cursor };
}

// ── Legend content ──────────────────────────────────────────────────────

interface HintSpec {
	/** Keybinding ids resolved through the live KeybindingsManager. */
	ids?: readonly KeybindingId[];
	/** Literal keys for things that have no keybinding id (shift+arrows). */
	keys?: readonly string[];
	label: string;
}

const ROW_EDITING: readonly HintSpec[] = [
	{ ids: ["tui.editor.cursorWordLeft", "tui.editor.cursorWordRight"], label: "word" },
	{ ids: ["tui.editor.deleteWordBackward"], label: "del word" },
	{ ids: ["tui.editor.deleteToLineEnd"], label: "del to end" },
	{ ids: ["tui.editor.yank"], label: "yank" },
	{ ids: ["tui.editor.cursorLineStart", "tui.editor.cursorLineEnd"], label: "line start/end" },
	{ ids: ["tui.editor.undo"], label: "undo" },
];

const ROW_ACTIONS: readonly HintSpec[] = [
	{ ids: ["tui.input.submit"], label: "send" },
	{ ids: ["tui.input.newLine"], label: "newline" },
	{ ids: ["tui.input.tab"], label: "complete" },
	{ ids: ["app.interrupt"], label: "abort" },
	{ ids: ["app.editor.external"], label: "editor" },
	{ ids: ["app.tools.expand"], label: "tools" },
	{ ids: ["app.model.select"], label: "model" },
	{ ids: ["app.thinking.cycle"], label: "thinking" },
];

const ROW_AUTOCOMPLETE: readonly HintSpec[] = [
	{ keys: ["\u2191/\u2193"], label: "pick" },
	{ ids: ["tui.input.tab"], label: "accept" },
	{ ids: ["tui.select.cancel"], label: "cancel" },
];

function selectionHints(chars: number): HintSpec[] {
	return [
		{ keys: ["shift+\u2190/\u2192/\u2191/\u2193"], label: "select" },
		{ keys: ["esc"], label: "clear" },
		{ keys: [], label: chars === 1 ? "1 char" : `${chars} chars` },
	];
}

function resolveHints(specs: readonly HintSpec[], keybindings: KeybindingsManager): Hint[] {
	return specs.map((spec) => {
		const keys: string[] = [];
		for (const id of spec.ids ?? []) {
			const configured = keybindings.getKeys(id);
			if (configured.length > 0) keys.push(configured[0]!);
		}
		keys.push(...(spec.keys ?? []));
		return { keys, label: spec.label };
	});
}

// ── Editor ──────────────────────────────────────────────────────────────

class HintEditor extends CustomEditor {
	/** The base class already has a private `keybindings`; this is the same manager, kept under another name. */
	private readonly keys: KeybindingsManager;
	private readonly themeOf: () => HueTheme;
	private anchor: Pos | null = null;
	private selected: Snapshot | null = null;
	private selectedWidth: number | null = null;
	private legendCache: { key: string; lines: string[] } | null = null;

	constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager, themeOf: () => HueTheme) {
		super(tui, theme, keybindings);
		this.keys = keybindings;
		this.themeOf = themeOf;
	}

	handleInput(data: string): void {
		const direction = shiftArrowDirection(data);
		if (direction !== undefined && !this.isShowingAutocomplete()) {
			this.anchor ??= this.getCursor();
			super.handleInput(plainArrow(direction));
			const cursor = this.getCursor();
			if (cursor.line === this.anchor.line && cursor.col === this.anchor.col) {
				this.clearSelection();
			} else {
				this.selected = { text: this.getText(), cursor };
				this.selectedWidth = null;
				this.legendCache = null;
				this.tui.requestRender();
			}
			return;
		}
		if (this.anchor !== null) {
			const escape = matchesKey(data, "escape");
			this.clearSelection();
			// Escape clears the selection instead of aborting the run.
			if (escape) return;
		}
		super.handleInput(data);
	}

	render(width: number): string[] {
		const lines = [...super.render(width)];
		const internals = internalsOf(this);
		const document = internals ? documentStateOf(internals) : undefined;
		if (this.anchor !== null) {
			if (!document || !this.focused || this.isShowingAutocomplete()) this.clearSelection(false);
			else if (this.selectedWidth === null) this.selectedWidth = width;
			else if (this.selectedWidth !== width) this.clearSelection(false);
			else if (
				this.selected === null ||
				!sameSnapshot(this.selected, snapshotOf(document)) ||
				rangeIsEmpty(normalizeRange(this.anchor, document.cursor))
			) {
				this.clearSelection(false);
			}
		}

		const theme = this.themeOf();
		if (this.anchor !== null && document && internals) {
			this.paint(lines, this.highlightsFor(document, internals), width, theme);
		}

		const style: LegendStyle = {
			key: (text) => theme.fg("dim", text),
			label: (text) => theme.fg("muted", text),
		};
		const legend = this.legendRows(width, document, style);
		// Last rows of the editor block: below the border and below any autocomplete popup.
		lines.push(...legend);
		return lines;
	}

	private highlightsFor(document: DocumentState, internals: EditorInternals): Highlight[] {
		const visualLines = internals.buildVisualLineMap(internals.lastWidth);
		const cell = cursorCell(document.lines, visualLines, document.cursor);
		return highlightSpans({
			lines: document.lines,
			range: normalizeRange(this.anchor!, document.cursor),
			visualLines,
			scrollOffset: internals.scrollOffset,
			visibleCount: internals.renderedVisibleLineCount,
			cursor: cell,
		});
	}

	/** Paints the spans of each row by slicing the row in terminal columns. */
	private paint(lines: string[], spans: readonly Highlight[], width: number, theme: HueTheme): void {
		if (spans.length === 0) return;
		// Same clamp pi-tui applies to the editor's horizontal padding.
		const paddingX = Math.min(this.getPaddingX(), Math.max(0, Math.floor((width - 1) / 2)));
		const rows = new Map<number, Highlight[]>();
		for (const span of spans) {
			const index = span.row + 1; // row 0 of render() is the top border
			if (index < 1 || index >= lines.length) continue;
			const list = rows.get(index);
			if (list) list.push(span);
			else rows.set(index, [span]);
		}
		for (const [index, list] of rows) {
			const original = lines[index]!;
			const total = visibleWidth(original);
			let painted = "";
			let col = 0;
			for (const span of [...list].sort((a, b) => a.col - b.col)) {
				const from = Math.min(total, paddingX + span.col);
				const to = Math.min(total, from + span.length);
				if (to <= from || from < col) continue;
				if (from > col) painted += sliceByColumn(original, col, from - col);
				painted += theme.bg("selectedBg", sliceByColumn(original, from, to - from));
				col = to;
			}
			if (col < total) painted += sliceByColumn(original, col, total - col);
			lines[index] = painted;
		}
	}

	private legendRows(width: number, document: DocumentState | undefined, style: LegendStyle): string[] {
		const hasSelection = this.anchor !== null && document !== undefined;
		const chars = hasSelection ? rangeCharCount(document.lines, normalizeRange(this.anchor!, document.cursor)) : 0;
		const mode = hasSelection ? `sel:${chars}` : this.isShowingAutocomplete() ? "auto" : "idle";
		const key = `${width}|${mode}`;
		if (this.legendCache?.key === key) return this.legendCache.lines;
		const second = hasSelection ? selectionHints(chars) : this.isShowingAutocomplete() ? ROW_AUTOCOMPLETE : ROW_ACTIONS;
		const lines = renderLegendRows(
			[ROW_EDITING, second].map((specs) => resolveHints(specs, this.keys)),
			width,
			style,
		);
		this.legendCache = { key, lines };
		return lines;
	}

	private clearSelection(requestRender = true): void {
		if (this.anchor === null && this.selected === null) return;
		this.anchor = null;
		this.selected = null;
		this.selectedWidth = null;
		this.legendCache = null;
		if (requestRender) this.tui.requestRender();
	}
}

export default function editorhintMini(pi: ExtensionAPI) {
	pi.on("session_start", (_event, ctx) => {
		const ui = ctx.ui;
		ui.setEditorComponent((tui, theme, keybindings) => new HintEditor(tui, theme, keybindings, () => ui.theme));
	});
	pi.on("session_shutdown", (_event, ctx) => {
		ctx.ui.setEditorComponent(undefined);
	});
}
