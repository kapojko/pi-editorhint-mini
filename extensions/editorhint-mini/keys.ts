/**
 * Recognition of the selection keys from raw terminal input.
 *
 * pi's own matcher (matchesKey) decodes xterm-style modified arrows only for
 * alt (ESC [ 1 ; 3 X) and ctrl (ESC [ 1 ; 5 X). Windows Terminal sends
 * ESC [ 1 ; 2 X for shift+arrows, and nothing in pi binds shift+arrows, so the
 * pair has to be recognized from the raw bytes here. The rxvt forms and the
 * Kitty event-type suffix are accepted as well, so the same code works in the
 * other terminals pi supports.
 */

export type ArrowDirection = "up" | "down" | "left" | "right";

const SHIFT_ARROWS = new Map<string, ArrowDirection>([
	["\x1b[1;2A", "up"],
	["\x1b[1;2B", "down"],
	["\x1b[1;2C", "right"],
	["\x1b[1;2D", "left"],
	["\x1b[a", "up"], // rxvt
	["\x1b[b", "down"],
	["\x1b[c", "right"],
	["\x1b[d", "left"],
]);

/** Kitty may append an event type: ESC [ 1 ; 2 :1 A (press) / :2 (repeat) / :3 (release). */
const KITTY_SHIFT_ARROW = /^\x1b\[1;2:\d+([ABCD])$/;

const KITTY_FINALS: Record<string, ArrowDirection | undefined> = {
	A: "up",
	B: "down",
	C: "right",
	D: "left",
};

/** Plain arrows: replaying these keeps pi's own movement rules (wrap, sticky column, history). */
const PLAIN_ARROWS: Record<ArrowDirection, string> = {
	up: "\x1b[A",
	down: "\x1b[B",
	right: "\x1b[C",
	left: "\x1b[D",
};

/** The arrow a shift+arrow byte sequence names, or undefined for any other input. */
export function shiftArrowDirection(data: string): ArrowDirection | undefined {
	const plain = SHIFT_ARROWS.get(data);
	if (plain) return plain;
	const kitty = KITTY_SHIFT_ARROW.exec(data);
	return kitty ? KITTY_FINALS[kitty[1] ?? ""] : undefined;
}

/** The plain arrow sequence for a direction, to hand to pi's own editor. */
export function plainArrow(direction: ArrowDirection): string {
	return PLAIN_ARROWS[direction];
}
