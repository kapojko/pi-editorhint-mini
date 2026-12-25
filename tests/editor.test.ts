/**
 * Behaviour tests: selection editing and the legend grid, driven through the
 * real pi-tui Editor with a fake TUI (extensions/editorhint-mini/editor.ts).
 * Run: npm test
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
	KeybindingsManager,
	setKeybindings,
	TUI_KEYBINDINGS,
	visibleWidth,
	type EditorTheme,
	type KeybindingDefinitions,
	type TUI,
} from "@earendil-works/pi-tui";
import { HintEditor } from "../extensions/editorhint-mini/editor.ts";
import type { EditorHintConfig } from "../extensions/editorhint-mini/config.ts";

/** The app-level bindings this extension reads, with pi 1.10.0 default keys. */
const APP_BINDINGS: KeybindingDefinitions = {
	"app.interrupt": { defaultKeys: "escape" },
	"app.clear": { defaultKeys: "ctrl+c" },
	"app.message.copy": { defaultKeys: "ctrl+x" },
	"app.clipboard.pasteImage": { defaultKeys: "ctrl+v" },
	"app.editor.external": { defaultKeys: "ctrl+g" },
	"app.model.select": { defaultKeys: "ctrl+l" },
	"app.thinking.cycle": { defaultKeys: "shift+tab" },
	"app.tools.expand": { defaultKeys: "ctrl+o" },
};

const testKeybindings = new KeybindingsManager({ ...TUI_KEYBINDINGS, ...APP_BINDINGS } as KeybindingDefinitions);

const SHIFT_RIGHT = "\x1b[1;2C";
const SHIFT_LEFT = "\x1b[1;2D";
const SHIFT_CTRL_LEFT = "\x1b[1;6D";
const SHIFT_CTRL_RIGHT = "\x1b[1;6C";
const CTRL_LEFT = "\x1b[1;5D";
const LEFT = "\x1b[D";
const RIGHT = "\x1b[C";
const BACKSPACE = "\x7f";
const DELETE = "\x1b[3~";
const ESCAPE = "\x1b";
const CTRL_C = "\x03";
const CTRL_X = "\x18";
const CTRL_V = "\x16";
const BG = "\x1b[48;5;24m";
const strip = (line: string) => line.replace(/\x1b\[[0-9;]*m/g, "");

interface Fixture {
	editor: HintEditor;
	text(): string;
	cursor(): { line: number; col: number };
	copied: string[];
	notes: string[];
	escapes: number;
	/** The live config the editor reads; mutate it to toggle features mid-session. */
	config: EditorHintConfig;
	render(width?: number): string[];
	press(...chunks: string[]): void;
}

function createEditor(text = "", initialConfig: EditorHintConfig = {}): Fixture {
	setKeybindings(testKeybindings);
	const theme = {
		fg: (_token: string, value: string) => value,
		bg: (_token: string, value: string) => `${BG}${value}\x1b[49m`,
	};
	const tui = {
		requestRender: () => {},
		terminal: { rows: 24, columns: 100 },
	} as unknown as TUI;
	const copied: string[] = [];
	const notes: string[] = [];
	const config: EditorHintConfig = { ...initialConfig };
	const keybindings = testKeybindings as unknown as ConstructorParameters<typeof HintEditor>[2];
	const editor = new HintEditor(tui, { borderColor: (value: string) => value } as unknown as EditorTheme, keybindings, {
		theme: () => theme as never,
		notify: (message) => notes.push(message),
		copy: (value) => {
			copied.push(value);
			return Promise.resolve();
		},
		config: () => config,
	});
	editor.focused = true;
	let escapes = 0;
	editor.onEscape = () => {
		escapes++;
	};
	if (text) editor.setText(text);
	return {
		editor,
		text: () => editor.getText(),
		cursor: () => editor.getCursor(),
		copied,
		notes,
		config,
		get escapes() {
			return escapes;
		},
		render: (width = 100) => editor.render(width),
		press: (...chunks) => {
			for (const chunk of chunks) editor.handleInput(chunk);
		},
	};
}

const highlighted = (lines: readonly string[]) => lines.some((line) => line.includes(BG));

test("typing replaces the selection in one undo step", () => {
	const f = createEditor("hello world");
	f.press(SHIFT_LEFT, SHIFT_LEFT); // select "ld"
	assert.ok(highlighted(f.render()), "selection is painted");
	assert.equal(f.text(), "hello world");

	f.press("X");
	assert.equal(f.text(), "hello worX");
	assert.equal(f.cursor().col, 10);
	assert.equal(highlighted(f.render()), false, "highlight is gone after replacing");

	// one undo restores the original document, selection included
	(f.editor as unknown as { undo(): void }).undo();
	assert.equal(f.text(), "hello world");
});

test("backspace and delete remove the selection, not one more character", () => {
	const backspace = createEditor("hello world");
	backspace.press(SHIFT_LEFT, SHIFT_LEFT, BACKSPACE);
	assert.equal(backspace.text(), "hello wor");
	assert.equal(backspace.cursor().col, 9);

	const forward = createEditor("hello world");
	forward.press(LEFT, LEFT, DELETE, DELETE); // no selection: two plain forward deletes
	assert.equal(forward.text(), "hello wor");
	forward.editor.setText("hello world");
	forward.editor.handleInput(SHIFT_LEFT);
	forward.editor.handleInput(SHIFT_LEFT);
	forward.press(DELETE);
	assert.equal(forward.text(), "hello wor");
	assert.equal(forward.cursor().col, 9);
});

test("ctrl+c copies the selection and keeps it, ctrl+x cuts it", async () => {
	const copy = createEditor("hello world");
	copy.press(SHIFT_LEFT, SHIFT_LEFT, CTRL_C);
	assert.deepEqual(copy.copied, ["ld"]);
	assert.equal(copy.text(), "hello world");
	assert.ok(highlighted(copy.render()), "copy keeps the selection");
	assert.equal(copy.escapes, 0, "ctrl+c never clears the editor");
	await new Promise((resolve) => setImmediate(resolve));
	assert.deepEqual(copy.notes, ["Copied 2 chars"]);

	const cut = createEditor("hello world");
	cut.press(SHIFT_LEFT, SHIFT_LEFT, CTRL_X);
	assert.deepEqual(cut.copied, ["ld"]);
	assert.equal(cut.text(), "hello wor");
	assert.equal(highlighted(cut.render()), false);
});

test("ctrl+v pastes over the selection", () => {
	const f = createEditor("hello world");
	f.editor.onPasteImage = () => f.editor.insertTextAtCursor("THERE");
	f.press(SHIFT_LEFT, SHIFT_LEFT, CTRL_V);
	assert.equal(f.text(), "hello worTHERE");
});

test("an empty selection from ctrl+v inserts at the caret as before", () => {
	const f = createEditor("hello");
	f.editor.onPasteImage = () => f.editor.insertTextAtCursor("!");
	f.press(CTRL_V);
	assert.equal(f.text(), "hello!");
});

test("a newline key replaces the selection", () => {
	const f = createEditor("hello world");
	f.press(SHIFT_LEFT, SHIFT_LEFT, "\n"); // ctrl+j, the portable newline
	assert.equal(f.text(), "hello wor\n");
	assert.deepEqual(f.cursor(), { line: 1, col: 0 });
});

test("selection across lines replaces correctly", () => {
	const f = createEditor("first\nsecond\nthird");
	// caret at end of document: select back to the middle of the second line
	f.press(SHIFT_LEFT, SHIFT_LEFT, SHIFT_LEFT, SHIFT_LEFT, SHIFT_LEFT, SHIFT_LEFT); // "third" is 5 chars + the newline
	assert.equal(f.text(), "first\nsecond\nthird");
	f.press("!");
	const text = f.text();
	assert.ok(!text.includes("third"), text);
	assert.equal(f.cursor().line, 1);
	assert.equal(text, "first\nsecond!");
});

test("shift+ctrl+arrows select by word", () => {
	const f = createEditor("foo bar baz");
	f.press(SHIFT_CTRL_LEFT);
	assert.equal(f.cursor().col, 8);
	f.press("Z"); // replace to inspect the range
	assert.equal(f.text(), "foo bar Z");
});

test("shift+ctrl+right extends forward by a word and ctrl+left moves by word", () => {
	const f = createEditor("");
	f.editor.setText("foo bar");
	f.press(CTRL_LEFT); // from the end of "foo bar" to the start of "bar"
	assert.equal(f.cursor().col, 4);
	f.press(LEFT, LEFT, LEFT, LEFT); // back to 0
	assert.equal(f.cursor().col, 0);
	f.press(SHIFT_CTRL_RIGHT);
	assert.equal(f.cursor().col, 3);
	f.press("_");
	assert.equal(f.text(), "_ bar");
});

test("escape clears the selection instead of aborting", () => {
	const f = createEditor("hello");
	f.press(SHIFT_LEFT, SHIFT_LEFT, ESCAPE);
	assert.equal(f.escapes, 0, "escape was swallowed by the selection");
	assert.equal(f.text(), "hello");
	assert.equal(highlighted(f.render()), false);
});

test("other keys collapse the selection and then run normally", () => {
	const f = createEditor("hello");
	f.press(SHIFT_LEFT, SHIFT_LEFT); // caret at 3, selection 3..5
	f.press(LEFT);
	assert.equal(f.cursor().col, 2);
	assert.equal(f.text(), "hello");
	assert.equal(highlighted(f.render()), false);

	f.press(SHIFT_RIGHT, SHIFT_RIGHT);
	f.press("c");
	assert.equal(f.text(), "heco");
});

test("a selection that returns to its anchor cancels itself", () => {
	const f = createEditor("hello");
	f.press(SHIFT_LEFT, SHIFT_RIGHT);
	assert.equal(highlighted(f.render()), false);
	assert.equal(f.text(), "hello");
});

test("undo and setText from outside cancel the selection", () => {
	const f = createEditor("hello");
	f.press(SHIFT_LEFT, SHIFT_LEFT);
	assert.ok(highlighted(f.render()));
	f.editor.setText("changed");
	f.render();
	assert.equal(highlighted(f.render()), false);
});

test("the legend spreads over equal-width slots, seeded from the live keybindings", () => {
	const f = createEditor("");
	const lines = f.render(120).map(strip);
	const legend = lines.slice(-2);
	// 120 columns, indent 1: slots are floor((118 - 2*3) / 3) = 37 wide, so the
	// padding after a cell is (37 - cell width) + 3 slot gap.
	assert.deepEqual(legend, [
		" ctrl+left/ctrl+right word" + " ".repeat(15) + "ctrl+w/alt+d del word" + " ".repeat(19) + "ctrl+u/ctrl+k del line",
		" ctrl+j newline" + " ".repeat(26) + "ctrl+g editor" + " ".repeat(27) + "ctrl+l model  shift+tab thinking",
	]);
	// the legend never carries the selection background
	for (const line of legend) assert.equal(line.includes("\x1b["), false);
});

test("the legend drops to the column table when narrow and swaps row 2 for the selection", () => {
	const f = createEditor("hello");
	// 44 columns leave a slot of 12, smaller than every cell, so the
	// column-dropping table takes over and keeps what fits.
	const narrow = f.render(44).map(strip).slice(-2);
	assert.deepEqual(narrow, [" ctrl+left/ctrl+right word", " ctrl+j newline"]);

	f.press(SHIFT_LEFT);
	const selecting = f.render(120).map(strip).slice(-2);
	assert.deepEqual(selecting, [
		" ctrl+left/ctrl+right word" + " ".repeat(15) + "ctrl+w/alt+d del word" + " ".repeat(19) + "ctrl+u/ctrl+k del line",
		" ctrl+c copy" + " ".repeat(29) + "ctrl+x cut" + " ".repeat(30) + "ctrl+v paste",
	]);
});

test("the legend is indented by at least one column and follows the editor padding", () => {
	const f = createEditor("");
	assert.ok(f.render(120).map(strip).slice(-2)[0]!.startsWith(" ctrl+left"), "one column by default");
	f.editor.setPaddingX(2);
	const legend = f.render(120).map(strip).slice(-2);
	assert.ok(legend[0]!.startsWith("  ctrl+left/ctrl+right word"), legend[0]!);
	assert.ok(legend[1]!.startsWith("  ctrl+j newline"), legend[1]!);
	// even a one-column terminal stays within its width
	assert.ok(f.render(1).slice(-2).every((line) => visibleWidth(line) <= 1));
});

// ── config gating (config-hints / config-copy / config-keys) ──────────────

test("config-hints off hides the legend entirely", () => {
	const f = createEditor("hello", { hints: false });
	const withHints = createEditor("hello");
	assert.ok(withHints.render(120).map(strip).some((l) => l.includes("ctrl+left/ctrl+right word")));
	// no hints rows at all, even while a selection would swap row 2
	for (const width of [44, 120, 250]) {
		const lines = f.render(width).map(strip);
		assert.equal(lines.some((l) => l.includes("ctrl+left/ctrl+right word")), false, `width ${width}`);
		assert.equal(lines.some((l) => l.includes("ctrl+j newline")), false, `width ${width}`);
	}
	// the editor body still renders
	assert.ok(f.render(120).some((l) => strip(l).includes("hello")));
	f.press(SHIFT_LEFT, SHIFT_LEFT);
	assert.equal(f.render(120).map(strip).some((l) => l.includes("ctrl+c copy")), false);
});

test("config-hints toggles live: the legend returns when turned back on", () => {
	const f = createEditor("hello", { hints: false });
	assert.equal(f.render(120).map(strip).some((l) => l.includes("ctrl+j newline")), false);
	f.config.hints = true;
	assert.ok(f.render(120).map(strip).some((l) => l.includes("ctrl+j newline")));
});

test("config-copy off: shift+arrows neither select nor move", () => {
	const f = createEditor("hello world", { copy: false });
	f.press(SHIFT_LEFT, SHIFT_LEFT);
	assert.equal(highlighted(f.render()), false);
	assert.equal(f.text(), "hello world");
	// the caret stays put: the keys pass through to pi, which ignores them
	assert.deepEqual(f.cursor(), { line: 0, col: 11 });
	f.press("X");
	assert.equal(f.text(), "hello worldX");
});

test("config-copy off mid-session clears an active selection", () => {
	const f = createEditor("hello world");
	f.press(SHIFT_LEFT, SHIFT_LEFT);
	assert.ok(highlighted(f.render()));
	f.config.copy = false;
	f.render();
	assert.equal(highlighted(f.render()), false, "the stale highlight is not drawn");
	assert.equal(f.text(), "hello world");
	// and a later shift+arrow no longer starts one
	f.press(SHIFT_LEFT);
	assert.equal(highlighted(f.render()), false);
});

test("config-keys off: alt+k changes nothing", () => {
	const f = createEditor("one\ntwo\nthree", { keys: false });
	f.press("\x1bk");
	assert.equal(f.text(), "one\ntwo\nthree");
});

// ── alt+u unfold paste markers ──────────────────────────────────────────

const bracketedPaste = (...lines: string[]) => `\x1b[200~${lines.join("\n")}\x1b[201~`;
const elevenLines = Array.from({ length: 11 }, (_, i) => `line ${i + 1}`);

test("alt+u unfolds every paste marker in one undo step", () => {
	const f = createEditor();
	f.press(bracketedPaste(...elevenLines), bracketedPaste(...elevenLines));
	assert.equal(f.text(), "[paste #1 +11 lines][paste #2 +11 lines]");
	f.press("\x1bu");
	assert.equal(f.text(), `${elevenLines.join("\n")}${elevenLines.join("\n")}`);
	// Adjacent markers merge the boundary lines ("line 11" + "line 1"), so
	// 21 lines in total and the caret ends on the last one.
	assert.deepEqual(f.cursor(), { line: 20, col: 7 }, "cursor stays at the end of the last pasted line");
	assert.ok(f.notes.some((n) => n.includes("unfolded 2 paste buffers")), f.notes.join(" | "));
	// one undo restores both markers (and their buffers)
	(f.editor as unknown as { undo(): void }).undo();
	assert.equal(f.text(), "[paste #1 +11 lines][paste #2 +11 lines]");
	assert.equal(f.editor.getExpandedText(), `${elevenLines.join("\n")}${elevenLines.join("\n")}`);
});

test("alt+u with no paste buffers changes nothing", () => {
	const f = createEditor("hello");
	f.press("\x1bu");
	assert.equal(f.text(), "hello");
	assert.deepEqual(f.notes, ["editorhint-mini: no paste buffers to unfold"]);
});

test("config-keys off: alt+u leaves paste markers collapsed", () => {
	const f = createEditor("", { keys: false });
	f.press(bracketedPaste(...elevenLines));
	f.press("\x1bu");
	assert.equal(f.text(), "[paste #1 +11 lines]");
});

test("config-keys on: alt+k deletes the current line, and the whole selection span", () => {
	const single = createEditor("one\ntwo\nthree");
	single.press("\x1bk");
	assert.equal(single.text(), "one\ntwo", "the cursor line goes");

	const span = createEditor("one\ntwo\nthree");
	span.press(SHIFT_LEFT, SHIFT_LEFT, SHIFT_LEFT, SHIFT_LEFT, SHIFT_LEFT); // select "three" on the last line
	span.press("\x1bk");
	assert.equal(span.text(), "one\ntwo", "every line the selection spans goes");
});
