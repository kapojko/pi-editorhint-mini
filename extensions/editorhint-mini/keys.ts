/**
 * Key-name preference for the legend and raw-input recognition for the
 * selection keys.
 *
 * pi's own matcher (matchesKey) decodes xterm-style modified arrows only for
 * alt (ESC [ 1 ; 3 X) and ctrl (ESC [ 1 ; 5 X); nothing in pi binds
 * shift+arrows or shift+ctrl+arrows, so both have to be recognized from the
 * raw bytes here. xterm, Windows Terminal and Kitty all send ESC [ 1 ; mod X,
 * with an optional `:event` suffix under the Kitty keyboard protocol.
 */

export type ArrowDirection = "up" | "down" | "left" | "right";

export interface SelectionKey {
	direction: ArrowDirection;
	/** shift+ctrl+arrow: extend the selection by a word instead of a character. */
	word: boolean;
}

const DIRECTIONS: Record<string, ArrowDirection | undefined> = {
	A: "up",
	B: "down",
	C: "right",
	D: "left",
};

/** Modifier bits of the CSI parameter, zero-based (the wire value is bits + 1). */
const SHIFT = 1;
const ALT = 2;
const CTRL = 4;

/** CSI 1 ; mod [:event] A|B|C|D */
const MODIFIED_ARROW = /^\x1b\[1;(\d+)(?::(\d+))?([ABCD])$/;

/** rxvt encodes shift+arrows as ESC [ a|b|c|d. */
const RXVT_SHIFT_ARROWS: Record<string, ArrowDirection | undefined> = {
	a: "up",
	b: "down",
	c: "right",
	d: "left",
};

/**
 * The selection key a raw input chunk names, or undefined for anything the
 * selection does not own. Key releases (Kitty event type 3) are ignored so a
 * release cannot extend a selection. alt+shift+arrows stay with pi.
 */
export function selectionKey(data: string): SelectionKey | undefined {
	const modified = MODIFIED_ARROW.exec(data);
	if (modified) {
		const bits = Number(modified[1]) - 1;
		const event = modified[2] === undefined ? 1 : Number(modified[2]);
		if (event === 3) return undefined;
		if ((bits & SHIFT) === 0 || (bits & ALT) !== 0) return undefined;
		const direction = DIRECTIONS[modified[3] ?? ""];
		if (!direction) return undefined;
		const word = (bits & CTRL) !== 0 && (direction === "left" || direction === "right");
		return { direction, word };
	}
	if (data.length === 3 && data.startsWith("\x1b[")) {
		const direction = RXVT_SHIFT_ARROWS[data[2] ?? ""];
		if (direction) return { direction, word: false };
	}
	return undefined;
}

/** Plain arrows: replaying these keeps pi's own movement rules (wrap, sticky column, history). */
const PLAIN_ARROWS: Record<ArrowDirection, string> = {
	up: "\x1b[A",
	down: "\x1b[B",
	right: "\x1b[C",
	left: "\x1b[D",
};

export function plainArrow(direction: ArrowDirection): string {
	return PLAIN_ARROWS[direction];
}

/** ctrl+arrows, used as the fallback way to ask pi for a word-wise move. */
const CTRL_ARROWS: Record<"left" | "right", string> = {
	left: "\x1b[1;5D",
	right: "\x1b[1;5C",
};

export function ctrlArrow(direction: "left" | "right"): string {
	return CTRL_ARROWS[direction];
}

/**
 * Keys a laptop keyboard or a readline-style terminal may not have, or that
 * terminals report differently: bare home/end/pageUp/pageDown/insert/delete,
 * anything on super, alt+arrows, and shift+enter (terminals without the Kitty
 * keyboard protocol or modifyOtherKeys send a plain CR for it).
 */
const TERMINAL_SPECIFIC: readonly RegExp[] = [
	/^(home|end|pageup|pagedown|insert|delete|clear)$/,
	/^super\+/,
	/^alt\+(left|right|up|down|home|end|pageup|pagedown|insert|delete)$/,
	/^shift\+(enter|return)$/,
];

export function isTerminalSpecificKey(key: string): boolean {
	const normalized = key.trim().toLowerCase();
	return TERMINAL_SPECIFIC.some((pattern) => pattern.test(normalized));
}

/**
 * How portable a binding is when an action offers several. ctrl+<key> is the
 * readline and Windows Terminal denominator, a plain key works everywhere,
 * alt+<key> needs a terminal that sends the ESC prefix for Alt.
 */
function portability(key: string): number {
	if (isTerminalSpecificKey(key)) return 0;
	const normalized = key.trim().toLowerCase();
	if (normalized.startsWith("ctrl+") || normalized.startsWith("shift+ctrl+") || normalized.startsWith("ctrl+shift+")) return 3;
	if (normalized.startsWith("alt+")) return 1;
	return 2;
}

/**
 * The key the legend should show for one action: the most portable configured
 * key (ctrl first, alt last), terminal-specific bindings only as a last resort
 * so a user who bound nothing else still sees a hint.
 */
export function preferredKey(keys: readonly string[]): string | undefined {
	const configured = keys.map((key) => key.trim()).filter((key) => key.length > 0);
	let best: string | undefined;
	let bestScore = 0;
	for (const key of configured) {
		const score = portability(key);
		if (score > bestScore) {
			best = key;
			bestScore = score;
		}
	}
	return best ?? configured[0];
}
