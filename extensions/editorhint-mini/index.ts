/**
 * pi-editorhint-mini — editor affordances for the pi coding agent, with a
 * config file behind three feature switches:
 *
 *   hints  (config-hints, default on)  the key legend: one or two grey rows
 *          under the prompt editor listing the keys that are actually
 *          configured, read from the live KeybindingsManager (so
 *          keybindings.json shows through). Row 2 swaps for the selection and
 *          autocomplete keys while either is active.
 *   copy   (config-copy, default on)   shift+arrows (and shift+ctrl+arrows for
 *          whole words) select text and behave like a real editor selection:
 *          typing replaces it, backspace/delete removes it, ctrl+c copies,
 *          ctrl+x cuts, ctrl+v pastes over it and ctrl+y yanks it.
 *   keys   (config-keys, default on)   the custom keybindings: alt+k delete
 *          line (the current line, or the whole lines a selection spans)
 *          and alt+u unfold all `[paste #N …]` paste markers.
 *
 * Commands:
 *
 *   /editorhint                    — the key card (markdown entry).
 *   /editorhint config-hints       — legend on/off (selection menu).
 *   /editorhint config-copy        — selection + copy actions on/off (menu).
 *   /editorhint config-keys        — custom keybindings on/off (menu).
 *
 * Config lives in ~/.pi/agent/editorhint-mini.json; the file is never
 * scaffolded, only keys changed via the config-* commands are written, and
 * changes apply to the running session immediately (the editor reads the
 * config live). Defaults live in config.ts and are resolved at use time.
 *
 * Loading: pi -e D:/Source/pi-editorhint-mini
 */
import { copyToClipboard, getMarkdownTheme, type ExtensionAPI, type KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { Markdown, type AutocompleteItem } from "@earendil-works/pi-tui";
import { buildEditorHintMarkdown } from "./card.ts";
import { copyEnabled, hintsEnabled, keysEnabled, readConfig, writeConfig, type EditorHintConfig } from "./config.ts";
import { HintEditor } from "./editor.ts";

interface EditorHintEntry {
	markdown: string;
}

/** The config switches, in menu order, with the file key each writes. */
const CONFIG_SWITCHES = [
	{ sub: "config-hints", key: "hints", describe: "key legend under the editor", enabled: hintsEnabled },
	{ sub: "config-copy", key: "copy", describe: "selection and copy/cut/paste actions", enabled: copyEnabled },
	{ sub: "config-keys", key: "keys", describe: "custom keybindings (alt+k delete line)", enabled: keysEnabled },
] as const;

const CONFIG_COMPLETIONS: AutocompleteItem[] = CONFIG_SWITCHES.map((sw) => ({
	value: sw.sub,
	label: sw.sub,
	description: `${sw.describe} (on | off)`,
}));

export default function editorhintMini(pi: ExtensionAPI) {
	/** The live keybindings the editor was created with, so /editorhint shows the same keys as the legend. */
	let liveKeybindings: KeybindingsManager | null = null;
	/** The config, reloaded after every change; the editor reads it live through hooks.config. */
	let config: EditorHintConfig = {};

	pi.on("session_start", async (_event, ctx) => {
		config = await readConfig();
		const ui = ctx.ui;
		ui.setEditorComponent(
			(tui, theme, keybindings) => {
				liveKeybindings = keybindings;
				return new HintEditor(tui, theme, keybindings, {
					theme: () => ui.theme,
					notify: (message, type) => ui.notify(message, type),
					copy: (text) => copyToClipboard(text),
					config: () => config,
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
		description:
			"editorhint-mini: /editorhint shows the key card; /editorhint config-hints|config-copy|config-keys toggles a feature (selection menu, stored in ~/.pi/agent/editorhint-mini.json)",
		getArgumentCompletions: (argumentText) => {
			const text = argumentText.trimStart().toLowerCase();
			// No sub-subcommands: values are picked from selection menus,
			// so only the first token is completed.
			if (text.includes(" ")) return null;
			const matches = CONFIG_COMPLETIONS.filter((s) => s.value.startsWith(text));
			return matches.length ? matches : CONFIG_COMPLETIONS;
		},
		handler: async (args: string, ctx) => {
			const argv = args.trim().split(/\s+/).filter(Boolean);
			const sub = argv[0];

			if (sub === undefined) {
				pi.appendEntry<EditorHintEntry>("editorhint", { markdown: buildEditorHintMarkdown(liveKeybindings) });
				return;
			}

			const sw = CONFIG_SWITCHES.find((s) => s.sub === sub);
			if (sw === undefined) {
				ctx.ui.notify(
					"editorhint-mini: usage: /editorhint | /editorhint config-hints|config-copy|config-keys (values are picked from menus)",
					"error",
				);
				return;
			}
			if (argv[1] !== undefined) {
				ctx.ui.notify(`editorhint-mini: /editorhint ${sub} takes no argument — pick on or off from the menu`, "error");
				return;
			}

			const current = sw.enabled(config);
			const choice = (await ctx.ui.select(`${sw.sub} (currently ${current ? "on" : "off"}):`, ["on", "off"])) as
				| "on"
				| "off"
				| undefined;
			if (choice === undefined) return;
			const value = choice === "on";
			await writeConfig({ [sw.key]: value } as Partial<EditorHintConfig>);
			config = await readConfig();
			ctx.ui.notify(`editorhint-mini: ${sw.sub} = ${choice} (applies now)`, "info");
		},
	});

	pi.on("session_shutdown", (_event, ctx) => {
		ctx.ui.setEditorComponent(undefined);
	});
}