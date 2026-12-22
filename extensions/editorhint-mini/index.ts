/**
 * pi-editorhint-mini — two editor affordances for the pi coding agent:
 *
 *   legend     one or two grey rows under the prompt editor listing the keys
 *              that are actually configured, read from the live
 *              KeybindingsManager (so keybindings.json shows through) and
 *              spread over equal-width slots of the render width: a single
 *              line when every cell fits, two rows otherwise. Row 2 swaps for
 *              the selection and autocomplete keys while either is active.
 *              Placement is recomputed from the render width on every frame,
 *              so resizing or splitting the terminal re-lays it out; nothing
 *              wraps, and cells that cannot show whole fall back to the
 *              column-dropping table.
 *   selection  shift+arrows (and shift+ctrl+arrows for whole words) select text
 *              and behave like a real editor selection: typing replaces it,
 *              backspace/delete removes it, ctrl+c copies, ctrl+x cuts, ctrl+v
 *              pastes over it and ctrl+y yanks it. Escape clears it, any other
 *              key collapses it and runs as usual. Extensions that change the
 *              document behind the editor's back (undo, history, setEditorText,
 *              autocomplete) cancel it through a document snapshot.
 *
 * No configuration, no commands, no dependencies beyond pi's own packages.
 *
 * Loading: pi -e D:/Source/pi-editorhint-mini
 */
import {
	CustomEditor,
	copyToClipboard,
	type ExtensionAPI,
	type ExtensionContext,
	getMarkdownTheme,
	type KeybindingsManager,
} from "@earendil-works/pi-coding-agent";
import { decodePrintableKey, Markdown, matchesKey, sliceByColumn, visibleWidth, type EditorTheme, type TUI } from "@earendil-works/pi-tui";
import { ctrlArrow, plainArrow, preferredKey, selectionKey, type SelectionKey } from "./keys.ts";
import { renderLegendResponsive, type Hint, type LegendRow, type LegendStyle } from "./legend.ts";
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
	type Highlight,
	type Pos,
	type Range,
	type Snapshot,
	type VisualLine,
} from "./selection.ts";

type HueTheme = ExtensionContext["ui"]["theme"];
type KeybindingId = Parameters<KeybindingsManager["getKeys"]>[0];
type NotifyType = "info" | "warning" | "error";

interface DocumentState {
	lines: string[];
	cursor: Pos;
}

/**
 * pi-tui's Editor keeps these on the instance, but its type declarations mark
 * them `private` (verified against @earendil-works/pi-tui 1.10.0 as shipped in
 * pi and pi-bolt). They are read through this narrow view and feature-checked at
 * use; when a member is gone the legend still renders and the feature that needs
 * it degrades instead of crashing the editor.
 */
interface EditorInternals {
	state: { lines: string[]; cursorLine: number; cursorCol: number };
	lastWidth: number;
	scrollOffset: number;
	renderedVisibleLineCount: number;
	lastAction?: string | null;
	killRing?: { push(text: string, opts?: { prepend?: boolean; accumulate?: boolean }): void };
	onChange?: (text: string) => void;
	buildVisualLineMap(width: number): VisualLine[];
	pushUndoSnapshot?(): void;
	insertTextAtCursorInternal?(text: string): void;
	setCursorCol?(col: number): void;
	exitHistoryBrowsing?(): void;
	cancelAutocomplete?(): void;
	expandPasteMarkers?(text: string): string;
	moveWordBackwards?(): void;
	moveWordForwards?(): void;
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
	/** Keybinding ids resolved through the live KeybindingsManager, one shown key each. */
	ids?: readonly KeybindingId[];
	/** Literal keys for things that have no keybinding id. */
	keys?: readonly string[];
	label: string;
}

/** One grid cell before keybinding resolution. */
type CellSpec = readonly HintSpec[];

/** Row 1: keys that edit the prompt text. */
const ROW_EDITING: readonly CellSpec[] = [
	[{ ids: ["tui.editor.cursorWordLeft", "tui.editor.cursorWordRight"], label: "word" }],
	[{ ids: ["tui.editor.deleteWordBackward", "tui.editor.deleteWordForward"], label: "del word" }],
	[{ ids: ["tui.editor.deleteToLineStart", "tui.editor.deleteToLineEnd"], label: "del line" }],
];

/** Row 2, idle: the app actions. model and thinking share the last cell. */
const ROW_ACTIONS: readonly CellSpec[] = [
	[{ ids: ["tui.input.newLine"], label: "newline" }],
	[{ ids: ["app.editor.external"], label: "editor" }],
	[
		{ ids: ["app.model.select"], label: "model" },
		{ ids: ["app.thinking.cycle"], label: "thinking" },
	],
];

const ROW_AUTOCOMPLETE: readonly CellSpec[] = [
	[{ keys: ["\u2191/\u2193"], label: "pick" }],
	[{ ids: ["tui.input.tab"], label: "accept" }],
	[{ ids: ["tui.select.cancel"], label: "cancel" }],
];

const ROW_SELECTION: readonly CellSpec[] = [
	[{ ids: ["tui.input.copy"], label: "copy" }],
	[{ ids: ["app.message.copy"], label: "cut" }],
	[{ ids: ["app.clipboard.pasteImage"], label: "paste" }],
];

function resolveHints(specs: readonly HintSpec[], keybindings: KeybindingsManager): Hint[] {
	return specs.map((spec) => {
		const keys: string[] = [];
		for (const id of spec.ids ?? []) {
			const key = preferredKey(keybindings.getKeys(id));
			if (key !== undefined) keys.push(key);
		}
		keys.push(...(spec.keys ?? []));
		return { keys, label: spec.label };
	});
}

function resolveRow(cells: readonly CellSpec[], keybindings: KeybindingsManager): LegendRow {
	return cells.map((specs) => resolveHints(specs, keybindings));
}

/**
 * The markdown card /editorhint renders. Keys that belong to pi are resolved
 * through the live keybindings (the same preferred key the legend shows); the
 * extension's own selection and delete-line keys are literals.
 */
function buildEditorHintMarkdown(keybindings: KeybindingsManager | null): string {
	const key = (id: KeybindingId): string =>
		keybindings ? (preferredKey(keybindings.getKeys(id)) ?? "—") : "—";
	const keyCells = (...ids: KeybindingId[]): string => ids.map((id) => `\`${key(id)}\``).join(" ");
	const section = (title: string, rows: readonly (readonly [string, string])[]): string =>
		[
			`### ${title}`,
			"",
			"| Keys | Action |",
			"| --- | --- |",
			...rows.map(([cell, action]) => `| ${cell} | ${action} |`),
		].join("\n");

	return [
		section("Editor keys", [
			[keyCells("tui.editor.cursorWordLeft", "tui.editor.cursorWordRight"), "move by word"],
			[keyCells("tui.editor.deleteWordBackward", "tui.editor.deleteWordForward"), "delete word"],
			[keyCells("tui.editor.deleteToLineStart", "tui.editor.deleteToLineEnd"), "delete to line start / end"],
			[keyCells("tui.input.newLine"), "newline"],
			[keyCells("app.editor.external"), "external editor"],
			[keyCells("app.model.select"), "model"],
			[keyCells("app.thinking.cycle"), "thinking"],
		]),
		section("Selection", [
			["`shift+arrows`", "select"],
			["`shift+ctrl+arrows`", "select word"],
			[keyCells("tui.input.copy"), "copy"],
			[keyCells("app.message.copy"), "cut"],
			[keyCells("app.clipboard.pasteImage"), "paste"],
			[keyCells("tui.editor.yank"), "yank"],
			["`esc`", "clear selection"],
		]),
		section("This extension", [["`alt+k`", "delete line"]]),
	].join("\n\n");
}

// ── Editor ──────────────────────────────────────────────────────────────

export interface EditorHooks {
	theme(): HueTheme;
	notify(message: string, type?: NotifyType): void;
	copy(text: string): Promise<unknown>;
}

export class HintEditor extends CustomEditor {
	/** The base class also has a private `keybindings`; this is the same manager under another name. */
	private readonly keys: KeybindingsManager;
	private readonly hooks: EditorHooks;
	private anchor: Pos | null = null;
	private selected: Snapshot | null = null;
	private selectedWidth: number | null = null;
	private legendCache: { key: string; lines: string[] } | null = null;

	constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager, hooks: EditorHooks) {
		// pi's default editor embeds the working/compaction indicator in the top
		// border. A custom editor only gets it when it opts in; otherwise pi puts
		// the Loader in a status container above the editor, adding a blank row.
		super(tui, theme, keybindings, { embedWorkingStatus: true });
		this.keys = keybindings;
		this.hooks = hooks;
	}

	handleInput(data: string): void {
		// The autocomplete popup owns its keys; a selection cannot survive it.
		if (this.isShowingAutocomplete()) {
			if (this.anchor !== null) this.clearSelection();
			super.handleInput(data);
			return;
		}

		const select = selectionKey(data);
		if (select) {
			this.extendSelection(select);
			return;
		}

		// Delete the current line, or the whole lines a selection spans.
		if (matchesKey(data, "alt+k")) {
			this.deleteLine();
			return;
		}

		if (this.anchor === null) {
			super.handleInput(data);
			return;
		}

		// A selection is active: keys that act on it are handled here, anything
		// else collapses the selection and then runs as usual.
		if (matchesKey(data, "escape")) {
			this.clearSelection();
			return;
		}
		if (this.keys.matches(data, "tui.input.copy")) {
			this.copySelection(false);
			return;
		}
		if (this.keys.matches(data, "app.message.copy")) {
			this.copySelection(true);
			return;
		}
		if (this.keys.matches(data, "tui.editor.deleteCharBackward") || this.keys.matches(data, "tui.editor.deleteCharForward")) {
			this.replaceSelection("");
			return;
		}
		if (this.keys.matches(data, "app.clipboard.pasteImage")) {
			// pi reads the clipboard and calls insertTextAtCursor(), which replaces the selection.
			super.handleInput(data);
			return;
		}
		if (data.includes("\x1b[200~")) {
			// Bracketed paste inserts at the caret, so drop the selection first.
			this.replaceSelection("");
			super.handleInput(data);
			return;
		}
		if (this.isNewLineInput(data)) {
			this.replaceSelection("\n");
			return;
		}
		const typed = this.printableInput(data);
		if (typed !== undefined) {
			this.replaceSelection(typed);
			return;
		}
		this.clearSelection();
		super.handleInput(data);
	}

	/** Clipboard paste from pi arrives here (ctrl+v, paste of file paths, images as markers). */
	override insertTextAtCursor(text: string): void {
		const document = this.documentState();
		if (this.anchor !== null && document) {
			this.replaceSelection(text);
			return;
		}
		super.insertTextAtCursor(text);
	}

	render(width: number): string[] {
		const lines = [...super.render(width)];
		const internals = internalsOf(this);
		const document = internals ? documentStateOf(internals) : undefined;
		if (this.anchor !== null) {
			if (!document || !this.focused) this.clearSelection(false);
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

		const theme = this.hooks.theme();
		if (this.anchor !== null && document && internals) {
			this.paint(lines, this.highlightsFor(document, internals), width, theme);
		}

		const style: LegendStyle = {
			key: (text) => theme.fg("dim", text),
			label: (text) => theme.fg("muted", text),
		};
		lines.push(...this.legendRows(width, style));
		return lines;
	}

	// ── Selection ─────────────────────────────────────────────────────────

	private documentState(): DocumentState | undefined {
		const internals = internalsOf(this);
		return internals ? documentStateOf(internals) : undefined;
	}

	private currentRange(): Range | null {
		const document = this.documentState();
		if (!document || this.anchor === null) return null;
		const range = normalizeRange(this.anchor, document.cursor);
		return rangeIsEmpty(range) ? null : range;
	}

	private extendSelection(key: SelectionKey): void {
		if (this.anchor === null) this.anchor = this.getCursor();
		if (key.word) {
			const internals = internalsOf(this);
			const sideways = key.direction === "left" ? "left" : "right";
			const move = sideways === "left" ? internals?.moveWordBackwards : internals?.moveWordForwards;
			if (internals && typeof move === "function") move.call(this);
			else super.handleInput(ctrlArrow(sideways));
		} else {
			super.handleInput(plainArrow(key.direction));
		}
		const cursor = this.getCursor();
		if (this.anchor !== null && cursor.line === this.anchor.line && cursor.col === this.anchor.col) {
			this.clearSelection();
			return;
		}
		this.selected = { text: this.getText(), cursor };
		this.selectedWidth = null;
		this.legendCache = null;
		this.tui.requestRender();
	}

	private copySelection(cut: boolean): void {
		const range = this.currentRange();
		const document = this.documentState();
		if (!range || !document) return;
		const internals = internalsOf(this);
		const raw = rangeText(document.lines, range);
		const text = internals?.expandPasteMarkers ? internals.expandPasteMarkers(raw) : raw;
		const chars = rangeCharCount(document.lines, range);
		const noun = chars === 1 ? "char" : "chars";
		this.hooks.copy(text).then(
			() => this.hooks.notify(`${cut ? "Cut" : "Copied"} ${chars} ${noun}`, "info"),
			(error: unknown) => this.hooks.notify(error instanceof Error ? error.message : String(error), "error"),
		);
		if (cut) this.replaceSelection("");
	}

	/** Removes the selected range and inserts `text` in its place as a single undo step. */
	private replaceSelection(text: string): void {
		const range = this.currentRange();
		if (!range) {
			this.clearSelection();
			return;
		}
		const internals = internalsOf(this);
		if (!internals) {
			this.clearSelection();
			return;
		}
		internals.cancelAutocomplete?.();
		internals.exitHistoryBrowsing?.();
		internals.pushUndoSnapshot?.();
		const removed = rangeText(internals.state.lines, range);
		const deletion = deleteRangeFromLines(internals.state.lines, range);
		internals.state.lines = deletion.lines;
		internals.state.cursorLine = deletion.cursor.line;
		if (internals.setCursorCol) internals.setCursorCol(deletion.cursor.col);
		else internals.state.cursorCol = deletion.cursor.col;
		if (removed && internals.killRing) internals.killRing.push(removed, { prepend: false, accumulate: false });
		internals.lastAction = null;
		this.clearSelection(false);
		if (!text) {
			internals.onChange?.(this.getText());
		} else if (typeof internals.insertTextAtCursorInternal === "function") {
			// Handles normalisation, multi-line text and the onChange notification itself.
			internals.insertTextAtCursorInternal(text);
		} else {
			internals.onChange?.(this.getText());
			super.insertTextAtCursor(text);
		}
		this.invalidate();
		this.tui.requestRender();
	}

	/**
	 * Deletes the current line, or every line a selection spans, as a single undo
	 * step. The removed text lands on the kill ring so ctrl+y can restore it.
	 */
	private deleteLine(): void {
		const internals = internalsOf(this);
		const document = this.documentState();
		if (!internals || !document) {
			this.clearSelection();
			return;
		}
		const { firstLine, lastLine } = lineRangeForDeletion(internals.state.lines, this.currentRange(), document.cursor);
		internals.cancelAutocomplete?.();
		internals.exitHistoryBrowsing?.();
		internals.pushUndoSnapshot?.();
		const removed = internals.state.lines.slice(firstLine, lastLine + 1).join("\n");
		const deletion = deleteLinesFromLines(internals.state.lines, firstLine, lastLine);
		internals.state.lines = deletion.lines;
		internals.state.cursorLine = deletion.cursor.line;
		if (internals.setCursorCol) internals.setCursorCol(deletion.cursor.col);
		else internals.state.cursorCol = deletion.cursor.col;
		if (removed && internals.killRing) internals.killRing.push(removed, { prepend: false, accumulate: false });
		internals.lastAction = null;
		this.clearSelection(false);
		internals.onChange?.(this.getText());
		this.invalidate();
		this.tui.requestRender();
	}

	private isNewLineInput(data: string): boolean {
		if (this.keys.matches(data, "tui.input.newLine")) return true;
		if (data === "\n" || data === "\x1b\r" || data === "\x1b[13;2~") return true;
		if (data.length > 1 && data.charCodeAt(0) === 10) return true;
		return data.length > 1 && data.includes("\x1b") && data.includes("\r");
	}

	/** The text pi's editor would type for this chunk, mirroring Editor.handleInput(). */
	private printableInput(data: string): string | undefined {
		if (matchesKey(data, "shift+space")) return " ";
		const decoded = decodePrintableKey(data);
		if (decoded !== undefined) return decoded;
		if (data.length > 0 && data.charCodeAt(0) >= 32) return data;
		return undefined;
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

	// ── Legend ────────────────────────────────────────────────────────────

	private legendRows(width: number, style: LegendStyle): string[] {
		// At least one column so the legend never touches the border, and as much as
		// the editor's own padding when that is set (editorPaddingX in settings).
		const paddingX = Math.min(this.getPaddingX(), Math.max(0, Math.floor((width - 1) / 2)));
		const indentWidth = width > 1 ? Math.max(1, paddingX) : 0;
		const mode = this.anchor !== null ? "sel" : this.isShowingAutocomplete() ? "auto" : "idle";
		const key = `${width}|${indentWidth}|${mode}`;
		if (this.legendCache?.key === key) return this.legendCache.lines;
		const second = mode === "sel" ? ROW_SELECTION : mode === "auto" ? ROW_AUTOCOMPLETE : ROW_ACTIONS;
		const layout = renderLegendResponsive(
			[ROW_EDITING, second].map((cells) => resolveRow(cells, this.keys)),
			Math.max(0, width - indentWidth * 2),
			style,
		);
		const indent = " ".repeat(indentWidth);
		const lines = layout.map((line) => (line ? `${indent}${line}` : ""));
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

interface EditorHintEntry {
	markdown: string;
}

export default function editorhintMini(pi: ExtensionAPI) {
	/** The live keybindings the editor was created with, so /editorhint shows the same keys as the legend. */
	let liveKeybindings: KeybindingsManager | null = null;

	pi.on("session_start", (_event, ctx) => {
		const ui = ctx.ui;
		ui.setEditorComponent(
			(tui, theme, keybindings) => {
				liveKeybindings = keybindings;
				return new HintEditor(tui, theme, keybindings, {
					theme: () => ui.theme,
					notify: (message, type) => ui.notify(message, type),
					copy: (text) => copyToClipboard(text),
				});
			},
		);
	});

	pi.registerEntryRenderer<EditorHintEntry>("editorhint", (entry) => {
		const data = entry.data;
		if (!data || typeof data.markdown !== "string") return undefined;
		return new Markdown(data.markdown, 1, 1, getMarkdownTheme());
	});

	pi.registerCommand("editorhint", {
		description: "Show the editor, selection and delete-line keybindings",
		handler: async () => {
			pi.appendEntry<EditorHintEntry>("editorhint", { markdown: buildEditorHintMarkdown(liveKeybindings) });
		},
	});

	pi.on("session_shutdown", (_event, ctx) => {
		ctx.ui.setEditorComponent(undefined);
	});
}
