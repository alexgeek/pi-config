/** Shared command parsing and the tier decision. No pi imports — pure, unit-testable. */
import path from "node:path";

export type Tier = "deny" | "nudge" | "confirm";
export type Mode = "strict" | "normal" | "off";
export type Verdict = { tier: Tier; reason: string } | null;

const RANK: Record<Tier, number> = { deny: 2, nudge: 1, confirm: 0 };

/**
 * Highest-ranked verdict wins. deny > nudge > confirm: nudge outranks confirm on
 * purpose, so an uninspectable command is rewritten before a human is asked to
 * approve something still containing an unresolved variable.
 */
export function best(verdicts: Verdict[]): Verdict {
	let out: Verdict = null;
	for (const v of verdicts) if (v && (!out || RANK[v.tier] > RANK[out.tier])) out = v;
	return out;
}

export function decide(tier: Tier, mode: Mode, hasUI: boolean): "block" | "ask" {
	if (tier === "confirm" && mode === "normal" && hasUI) return "ask";
	return "block";
}

export function readMode(env: NodeJS.ProcessEnv = process.env): Mode {
	const raw = env.PI_FILE_SAFETY;
	// A typo falls back to normal, never to off.
	return raw === "strict" || raw === "off" ? raw : "normal";
}

// A command word reached through env assignments, wrappers, a path, quotes, or a backslash.
const PREFIX = String.raw`(?:\w+=\S*\s+|(?:sudo|env|nohup|time|command|xargs)\s+(?:-\S+\s+)*)*`;
const NAME = String.raw`\\?["']?(?:[\w./-]*/)?([\w.-]+)["']?`;
const SEGMENT = new RegExp(String.raw`(?:^|[;&|(\n])\s*${PREFIX}${NAME}([^;&|)\n]*)`, "g");
const BARE_HOME = /^~\/?$/;


export type Segment = { name: string; args: string };

export function segments(command: string): Segment[] {
	const joined = command.replace(/\\\n/g, " "); // join line continuations before matching
	return [...joined.matchAll(SEGMENT)].map((m) => ({ name: m[1], args: m[2] }));
}

export const unquote = (t: string) => t.replace(/^["']|["']$/g, "");

/** Operands only — flags dropped, quotes stripped. */
export function tokens(args: string): string[] {
	return (args.match(/(?:"[^"]*"|'[^']*'|\S)+/g) ?? []).filter((t) => !t.startsWith("-")).map(unquote);
}

export const hasExpansion = (args: string) => /[$`]/.test(args);

/** Target lands outside the tree rooted at `root`. */
export function escapesRoot(token: string, root: string): boolean {
	if (token.startsWith("~")) return true;
	const rel = path.relative(root, path.resolve(root, token));
	return rel === ".." || rel.startsWith(`..${path.sep}`);
}

/** Target resolves to the filesystem root. */
export function isFsRoot(token: string, root: string): boolean {
	const resolved = path.resolve(root, token);
	return resolved === path.parse(resolved).root;
}

/** Token resolves to a strict ancestor of the tree root. */
export function isAncestorOfRoot(token: string, root: string): boolean {
	const rel = path.relative(path.resolve(root, token), root);
	return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** Target is the whole tree: the root itself, the filesystem root, bare home, or `*` directly in either. */
export function isWholesale(token: string, root: string): boolean {
	if (BARE_HOME.test(token)) return true;
	const resolved = path.resolve(root, token);
	// An unfiltered `*` whose parent is the tree root or the filesystem root: `*`, `./*`, `/*`.
	// `*.log` and `src/*` are filtered or nested, and stay allowed.
	if (path.basename(resolved) === "*") {
		const parent = path.dirname(resolved);
		if (parent === root || parent === path.parse(parent).root) return true;
	}
	// ponytail: if root is "/" nothing escapes, but this still catches the root itself.
	return resolved === root || isFsRoot(token, root);
}
