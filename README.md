# pi-editorhint-mini

Three editor affordances for the [pi coding agent](https://pi.dev): a key legend under the
prompt editor, a real shift+arrow text selection, and `alt+k` delete-line / `alt+u` unfold-paste keybindings —
each behind a config switch, toggled with `/editorhint config-hints|config-copy|config-keys`.

```
session_start   replace the prompt editor (CustomEditor) with a wrapper that adds:
                  legend     one or two grey rows under the editor, key/label cells read
                             from the live KeybindingsManager, spread over equal-width
                             slots of the render width and re-laid out when it changes
                  selection  shift+arrows (shift+ctrl+arrows for words) select text; typing
                             replaces it, backspace/delete removes it, ctrl+c copies,
                             ctrl+x cuts, ctrl+v pastes over it, ctrl+y yanks it
                  keys       alt+k deletes the current line, or the whole lines a
                             selection spans (one undo step, kill-ring aware);
                             alt+u unfolds every `[paste #N …]` marker pi-tui
                             collapsed for a large bracketed paste (one undo step)
```

## Config

| switch | command | default | what it controls |
|---|---|---|---|
| hints | `/editorhint config-hints` | on | the key legend under the editor (all rows, including the selection/autocomplete row swaps) |
| copy | `/editorhint config-copy` | on | shift+arrow selection and the copy/cut/paste-over actions on it |
| keys | `/editorhint config-keys` | on | the custom keybindings: `alt+k` delete line, `alt+u` unfold paste markers |

- `/editorhint` (no argument) appends the key card; `/editorhint config-*` autocompletes
  and then opens an **on/off selection menu** — values are never typed by hand.
- The config lives in `~/.pi/agent/editorhint-mini.json`. The file is **never scaffolded**:
  only keys you change are written, so an unset key always follows the default and a future
  default change applies to every install without pinning.
- Changes apply to the **running session immediately** — the editor reads the config live on
  every keypress and frame, so turning a feature off drops what it owns (an active selection
  clears, the legend disappears) without a restart.

## Legend

```
──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 hello world
──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 ctrl+left/ctrl+right word                         ctrl+w/alt+d del word                             ctrl+u/ctrl+k del line
 ctrl+j newline                                    ctrl+g editor                                     ctrl+l model  shift+tab thinking
```

Row 1 holds the editing keys (word, del word, del line); row 2 holds the app actions
(newline, editor, and model + thinking together in the last cell). The cells are spread
over **equal-width slots** across the render width, content left-aligned in each slot and
at least three columns apart: when all six cells fit a single line of slots the legend is
one line, otherwise two (3×2), and rows with the same cell count share slot widths so
their columns line up. With the default bindings above, a single line needs a terminal of
about 209 columns; the example above is a 150-column terminal. At 209 columns and wider,
the same six cells as one line:

```
 ctrl+left/ctrl+right word          ctrl+w/alt+d del word              ctrl+u/ctrl+k del line             ctrl+j newline                     ctrl+g editor                      ctrl+l model  shift+tab thinking
```

Keys are painted with `dim` and labels with `muted`, the same pair pi's own `keyHint()`
uses.

The legend is indented by **one column at least**, and by the editor's `paddingX` (pi's
`editorPaddingX` setting, 0 by default) when that is larger, so it never touches the
`────` border and still follows the prompt text when that setting is raised. The layout is
a pure function of the render width, recomputed on every frame: splitting or resizing the
terminal re-lays the legend out instead of keeping the placement from startup.

Keys come from your own `keybindings.json` through the editor's `KeybindingsManager`, so a
remapped action shows its new key. For actions with several configured keys the legend
shows **the most portable binding**, because the first configured one is often
terminal specific:

- skipped unless nothing else is bound: bare `home`/`end`/`pageUp`/`pageDown`/`insert`/
  `delete`, anything on `super`, `alt+arrows` (laptops may not have them, readline-style
  terminals do not send them) and `shift+enter`/`shift+return` (terminals without the Kitty
  keyboard protocol or modifyOtherKeys send a plain CR for it, indistinguishable from
  `enter` — the reason pi has the `\`+`enter` workaround);
- then `ctrl+…` beats a plain key, which beats `alt+…` (Alt only works where the terminal
  sends an ESC prefix).

That is why `word` shows `ctrl+left/ctrl+right` (defaults also bind `alt+left`/`alt+b`),
`newline` shows `ctrl+j` (not `shift+enter`), Windows' `["alt+v", "ctrl+v"]` paste binding
shows `ctrl+v`, and line start/end would show `ctrl+a`/`ctrl+e` instead of `home`/`end`.
`alt+d` for `del word` forward stays: it is the only binding pi ships for that action. If an
action has nothing but terminal-specific bindings, its first key is shown anyway rather than
hiding the hint.

| context | row 1 | row 2 |
|---|---|---|
| idle | word, del word, del line | newline, editor, model + thinking |
| selection active | same | copy, cut, paste |
| autocomplete open | same | pick, accept, cancel |

The autocomplete popup owns its keys, so an open popup clears a selection and shows its own
row 2.

Rows never wrap. When the terminal is too narrow for the cells to show whole in their
slots, the legend falls back to a column table sized to the widest cell, dropping columns
that do not fit from the right and truncating an oversized cell instead of overflowing.

## Selection

- `shift+arrows` select by character, `shift+ctrl+left/right` extend by word. The anchor is
  set where the selection starts and stays put while the caret moves; moving back to the
  anchor cancels the selection.
- Selection keys are recognized from the raw terminal bytes (`ESC [ 1 ; mod X` as xterm,
  Windows Terminal and Kitty send it, plus the rxvt `ESC [ a..d` forms): no pi action is
  bound to shift+arrows, and the modifier bits are what tell `shift+left` from
  `shift+ctrl+left`. Character moves replay the plain arrow to pi so wrapping, sticky column
  and history keep pi's behaviour; word moves call pi's own word navigation.
- The selection is painted with `theme.bg("selectedBg")` on the rows pi already rendered.
  The caret cell is left unpainted so pi's zero-width caret markers stay intact.
- It behaves like a selection in any editor:
  - **typing** (including `shift+space` and newline keys, `ctrl+j` works everywhere)
    replaces the selection in one undoable step;
  - **backspace** / **delete** remove it as one undoable step;
  - **ctrl+c** copies it and keeps it, **ctrl+x** copies and removes it (both as one step
    and with a "Copied N chars" / "Cut N chars" status line), **ctrl+v** pastes over it;
  - removed text goes into pi's kill ring, so `ctrl+y` yanks it back;
  - **escape** clears it and is swallowed (the next escape aborts the run);
  - any other key (navigation, history, word delete, submit, app actions) collapses the
    selection and then runs normally.
- Paste markers (`[paste #1 42 chars]`) are copied expanded to their real content, the same
  way pi expands them for the external editor.
- Cleared from outside by losing focus, a resize, or any change the editor did not see as
  input — undo, history navigation, autocomplete insertion, `setEditorText`, paste from an
  extension. That group is caught by comparing `(text, caret)` against the snapshot taken
  when the selection was made; in `render()` too, so a stale highlight cannot be drawn.

## Notes

- The legend uses pi's own theme tokens (`dim`, `muted`, `selectedBg`), read through
  `ctx.ui.theme` so a theme switch shows up immediately.
- Geometry and internals: the extension reads `state`, `lastWidth`, `scrollOffset`,
  `renderedVisibleLineCount`, `buildVisualLineMap()`, `pushUndoSnapshot()`,
  `insertTextAtCursorInternal()`, `setCursorCol()`, `exitHistoryBrowsing()`,
  `cancelAutocomplete()`, `expandPasteMarkers()`, `moveWordBackwards/Forwards()` and
  `killRing` from the editor. Those exist on the instance but are marked `private` in
  pi-tui's type declarations (verified against `@earendil-works/pi-tui` 1.10.0 as shipped in
  pi and pi-bolt). All access goes through `internalsOf()` with feature checks; if a pi
  update renames a member the legend keeps working and the affected step degrades instead of
  crashing.
- Works in regular and fullscreen TUI modes (no mouse handling; pi's own mouse-drag
  selection in the transcript is untouched).

## Load

```
pi -e D:/Source/pi-editorhint-mini
```

Or install it as a package: `pi-bolt install git:github.com/kapojko/pi-editorhint-mini`.

## Develop

```
npm install
npm run check     # tsc --noEmit (extension + tests)
npm test          # node --test tests/*.test.ts
```

Source layout: `config.ts` (config resolution and the no-scaffold file policy),
`editor.ts` (the `HintEditor` class: selection, delete line, legend rendering),
`card.ts` (the `/editorhint` markdown card), `index.ts` (wiring: session hook, command,
autocomplete, menus), plus `keys.ts` (key-name preference and shift+arrow recognition),
`legend.ts` (the responsive legend layout) and `selection.ts` (pure range math).
