/**
 * Tests for selection key recognition and the legend's key preference
 * (extensions/editorhint-mini/keys.ts).
 * Run: npm test
 */
import test from "node:test";
import assert from "node:assert/strict";
import { ctrlArrow, isTerminalSpecificKey, plainArrow, preferredKey, selectionKey } from "../extensions/editorhint-mini/keys.ts";

test("selectionKey: xterm shift+arrows as Windows Terminal sends them", () => {
	assert.deepEqual(selectionKey("\x1b[1;2A"), { direction: "up", word: false });
	assert.deepEqual(selectionKey("\x1b[1;2B"), { direction: "down", word: false });
	assert.deepEqual(selectionKey("\x1b[1;2C"), { direction: "right", word: false });
	assert.deepEqual(selectionKey("\x1b[1;2D"), { direction: "left", word: false });
});

test("selectionKey: shift+ctrl+left/right select by word", () => {
	assert.deepEqual(selectionKey("\x1b[1;6D"), { direction: "left", word: true });
	assert.deepEqual(selectionKey("\x1b[1;6C"), { direction: "right", word: true });
	// shift+ctrl+up/down are not a word-wise horizontal selection
	assert.deepEqual(selectionKey("\x1b[1;6A"), { direction: "up", word: false });
});

test("selectionKey: Kitty keeps the same form and may add an event type", () => {
	assert.deepEqual(selectionKey("\x1b[1;2:1D"), { direction: "left", word: false });
	assert.deepEqual(selectionKey("\x1b[1;2:2C"), { direction: "right", word: false });
	// release events must not extend the selection
	assert.equal(selectionKey("\x1b[1;2:3A"), undefined);
});

test("selectionKey: rxvt forms", () => {
	assert.deepEqual(selectionKey("\x1b[a"), { direction: "up", word: false });
	assert.deepEqual(selectionKey("\x1b[b"), { direction: "down", word: false });
	assert.deepEqual(selectionKey("\x1b[c"), { direction: "right", word: false });
	assert.deepEqual(selectionKey("\x1b[d"), { direction: "left", word: false });
});

test("selectionKey: plain, ctrl, alt and alt+shift arrows are not selection keys", () => {
	for (const data of [
		"\x1b[A",
		"\x1b[B",
		"\x1b[C",
		"\x1b[D",
		"\x1b[1;5D",
		"\x1b[1;3D",
		"\x1b[1;4D", // shift+alt
		"\x1b[1;8D", // shift+alt+ctrl
		"\x1b",
		"a",
		"",
		"constructor",
	]) {
		assert.equal(selectionKey(data), undefined, JSON.stringify(data));
	}
});

test("plainArrow / ctrlArrow: replays the arrows pi itself understands", () => {
	assert.equal(plainArrow("up"), "\x1b[A");
	assert.equal(plainArrow("down"), "\x1b[B");
	assert.equal(plainArrow("right"), "\x1b[C");
	assert.equal(plainArrow("left"), "\x1b[D");
	assert.equal(ctrlArrow("left"), "\x1b[1;5D");
	assert.equal(ctrlArrow("right"), "\x1b[1;5C");
});

test("isTerminalSpecificKey: laptop-less and terminal-dependent keys", () => {
	for (const key of [
		"home",
		"end",
		"pageUp",
		"pageDown",
		"insert",
		"delete",
		"clear",
		"super+k",
		"alt+left",
		"alt+right",
		"alt+up",
		"alt+delete",
		"shift+enter",
		"shift+return",
	]) {
		assert.equal(isTerminalSpecificKey(key), true, key);
	}
	for (const key of ["ctrl+a", "ctrl+w", "ctrl+j", "ctrl+left", "alt+b", "alt+d", "escape", "enter", "tab", "shift+tab", "ctrl+g"]) {
		assert.equal(isTerminalSpecificKey(key), false, key);
	}
});

test("preferredKey: skips terminal-specific keys and prefers ctrl over alt", () => {
	// pi's defaults: alt+left is first, ctrl+left is the one that works everywhere
	assert.equal(preferredKey(["alt+left", "ctrl+left", "alt+b"]), "ctrl+left");
	assert.equal(preferredKey(["alt+right", "ctrl+right", "alt+f"]), "ctrl+right");
	// shift+enter only reaches pi in terminals with the Kitty keyboard protocol
	assert.equal(preferredKey(["shift+enter", "ctrl+j"]), "ctrl+j");
	// home/end are never shown when ctrl+a/ctrl+e are configured
	assert.equal(preferredKey(["home", "ctrl+a"]), "ctrl+a");
	assert.equal(preferredKey(["end", "ctrl+e"]), "ctrl+e");
	// alt+letter stays when it is the only binding
	assert.equal(preferredKey(["alt+d", "alt+delete"]), "alt+d");
	// Windows paste binding list
	assert.equal(preferredKey(["alt+v", "ctrl+v"]), "ctrl+v");
	// shift+tab is the only binding for thinking
	assert.equal(preferredKey(["shift+tab"]), "shift+tab");
	// a single terminal-specific binding is still shown rather than hiding the hint
	assert.equal(preferredKey(["home"]), "home");
	assert.equal(preferredKey(["shift+enter"]), "shift+enter");
	assert.equal(preferredKey([]), undefined);
	assert.equal(preferredKey(["  ", ""]), undefined);
});
