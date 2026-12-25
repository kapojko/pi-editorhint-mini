/**
 * The markdown card /editorhint appends to the transcript: the editor,
 * selection and delete-line keybindings as tables. Keys that belong to pi are
 * resolved through the live keybindings (the same preferred key the legend
 * shows); the extension's own selection and delete-line keys are literals.
 */
import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { preferredKey } from "./keys.ts";

type KeybindingId = Parameters<KeybindingsManager["getKeys"]>[0];

export function buildEditorHintMarkdown(keybindings: KeybindingsManager | null): string {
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
		section("This extension", [
			["`alt+k`", "delete line"],
			["`alt+u`", "unfold paste markers"],
		]),
	].join("\n\n");
}