# pi-editorhint-mini

Two small editor affordances for the [pi coding agent](https://pi.dev): a nano-style key legend under the prompt editor, and shift+arrow text selection that clears itself. No configuration, no commands, no dependencies beyond pi's own packages.

```
session_start   replace the prompt editor (CustomEditor) with a wrapper that adds:
                  legend     two grey rows under the editor, key names read from the
                             live KeybindingsManager, hints dropped right-to-left when
                             the width runs out, row 2 swapped for selection/autocomplete
                  selection  shift+arrows select, theme selectedBg paints it, view-only:
                             any other key (or Escape, which then only clears) drops it
```

## Legend

```
────────────────────────────────────────────────────────────────────────────────────
│ <your prompt>                                                                    │
────────────────────────────────────────────────────────────────────────────────────
ctrl+left/ctrl+right word   ctrl+w del word   ctrl+k del to end   ctrl+y yank   ctrl+a/ctrl+e line start/end   ctrl+z undo
enter send   shift+enter newline   tab complete   escape abort   ctrl+g editor   ctrl+o tools   ctrl+l model   shift+tab thinking
```

Keys come from your own `keybindings.json` through the editor's `KeybindingsManager`, so a remapped action shows its new key. First configured key per action; actions without keys vanish from the row.

| context | row 1 | row 2 |
|---|---|---|
| idle | editing keys (word, del word, del to end, yank, line start/end, undo) | pi actions (send, newline, complete, abort, editor, tools, model, thinking) |
| selection active | same | `shift+←/→/↑/↓ select`, `esc clear`, `N chars` |
| autocomplete open | same | `↑/↓ pick`, `tab accept`, `escape cancel` |

Rows never wrap: the legend is always exactly two lines. A hint that does not fit is dropped with everything after it; a single hint wider than the whole row is truncated.

## Selection

- `shift+arrows` select. The anchor is set where the selection starts and stays put while the caret moves; moving back to the anchor cancels the selection.
- Shift+arrows are recognized from the raw terminal bytes (`ESC [ 1 ; 2 X`, the xterm/Windows Terminal form, plus rxvt and Kitty forms) because pi's own matcher does not decode them. The caret is moved by replaying the plain arrow to pi, so wrapping, sticky column and history keep pi's behaviour.
- The selection is painted with `theme.bg("selectedBg")` on the rows pi already rendered. The caret cell is left unpainted so pi's zero-width caret markers stay intact.
- View-only: the selection does not change what Backspace, Delete or typing do.
- Cleared by **anything else**: any non-shift-arrow key, Escape (which only clears and swallows the key instead of aborting the run), losing focus, the autocomplete list opening, a resize, and any change the editor did not see as input — undo, history navigation, autocomplete insertion, `setEditorText`, paste from an extension. The last group is caught by comparing `(text, caret)` against the snapshot taken when the selection was made; in `render()` too, so a stale highlight cannot be drawn.

## Notes

- The legend uses pi's own theme tokens (`dim`, `muted`, `selectedBg`), read through `ctx.ui.theme` so a theme switch shows up immediately.
- Geometry and internals: the extension reads `state`, `lastWidth`, `scrollOffset`, `renderedVisibleLineCount`, `renderedAutocompleteHeight` and `buildVisualLineMap()` from the editor. Those exist on the instance but are marked `private` in pi-tui's type declarations (verified against `@earendil-works/pi-tui >= 0.87.1` as shipped in pi-bolt). All access goes through `internalsOf()` with feature checks; if a pi update removes them the legend keeps working and the highlight is skipped instead of crashing.
- Works in regular and fullscreen TUI modes (no mouse handling, no fullscreen dependency).

## Load

```
pi -e D:/Home/pi-editorhint-mini
```

Or install it as a package: `pi-bolt install git:github.com/kapojko/pi-editorhint-mini`.

## Develop

```
npm install
npm run check     # tsc --noEmit
npm test          # node --test tests/*.test.ts
```
