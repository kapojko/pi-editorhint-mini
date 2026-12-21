/**
 * Tests for selection key recognition (extensions/editorhint-mini/keys.ts).
 * Run: npm test
 */
import test from "node:test";
import assert from "node:assert/strict";
import { plainArrow, shiftArrowDirection } from "../extensions/editorhint-mini/keys.ts";

test("shiftArrowDirection: xterm shift+arrows as Windows Terminal sends them", () => {
	assert.equal(shiftArrowDirection("\x1b[1;2A"), "up");
	assert.equal(shiftArrowDirection("\x1b[1;2B"), "down");
	assert.equal(shiftArrowDirection("\x1b[1;2C"), "right");
	assert.equal(shiftArrowDirection("\x1b[1;2D"), "left");
});

test("shiftArrowDirection: Kitty keeps the same form and may add an event type", () => {
	assert.equal(shiftArrowDirection("\x1b[1;2:1D"), "left");
	assert.equal(shiftArrowDirection("\x1b[1;2:2C"), "right");
	assert.equal(shiftArrowDirection("\x1b[1;2:3A"), "up");
});

test("shiftArrowDirection: rxvt forms", () => {
	assert.equal(shiftArrowDirection("\x1b[a"), "up");
	assert.equal(shiftArrowDirection("\x1b[b"), "down");
	assert.equal(shiftArrowDirection("\x1b[c"), "right");
	assert.equal(shiftArrowDirection("\x1b[d"), "left");
});

test("shiftArrowDirection: plain, ctrl, alt arrows and ordinary keys are not shift+arrows", () => {
	for (const data of ["\x1b[A", "\x1b[B", "\x1b[C", "\x1b[D", "\x1b[1;5D", "\x1b[1;3D", "\x1b", "a", "", "constructor"]) {
		assert.equal(shiftArrowDirection(data), undefined, JSON.stringify(data));
	}
});

test("plainArrow: replays the plain arrows pi itself understands", () => {
	assert.equal(plainArrow("up"), "\x1b[A");
	assert.equal(plainArrow("down"), "\x1b[B");
	assert.equal(plainArrow("right"), "\x1b[C");
	assert.equal(plainArrow("left"), "\x1b[D");
});
