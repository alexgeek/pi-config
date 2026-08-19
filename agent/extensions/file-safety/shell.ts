/** Shared parsing and the tier decision. Parsing is delegated to unbash — a regex over
 *  shell text cannot see quoting, control flow, or the operand/redirect boundary. */
import path from "node:path";
import { type Node, type ParsedScript, type Redirect, type RedirectOperator, type Statement, type Word, type WordPart, parse } from "unbash";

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

/** One executable command, control flow flattened, in execution order. */
export type Cmd = {
	/** Basename, dequoted. null when the name word is unresolvable (`$C -rf /`). */
	name: string | null;
	/** Everything after the name. Redirect targets are NOT here. */
	words: Word[];
	/** The command's own redirects plus those of its enclosing statement. */
	redirects: Redirect[];
};

export const SHELL_NAMES: ReadonlySet<string> = new Set(["bash", "sh", "zsh", "dash", "ksh", "eval"]);
export const TRUNCATING: ReadonlySet<RedirectOperator> = new Set([">", ">|", "&>", ">&"]);

// Parts whose value cannot be known without running something.
const OPAQUE = new Set([
	"SimpleExpansion", "ParameterExpansion", "CommandExpansion",
	"ArithmeticExpansion", "ProcessSubstitution", "ExtendedGlob", "BraceExpansion",
]);

// Expansions nest inside quotes: "$HOME/x" is [DoubleQuoted[SimpleExpansion, Literal]],
// so a shallow scan of parts[].type misses them.
const resolvable = (parts?: WordPart[]): boolean =>
	!parts ||
	parts.every((p) =>
		p.type === "DoubleQuoted" || p.type === "LocaleString"
			? resolvable((p as { parts?: WordPart[] }).parts)
			: !OPAQUE.has(p.type),
	);

/** Dequoted text, or null when the word contains something no static check can resolve. */
export const operand = (w: Word): string | null => (resolvable(w.parts) ? w.value : null);

/** Non-flag operands in order. `--` ends option parsing; nulls are kept, they mean "unknowable". */
export function operands(words: Word[]): (string | null)[] {
	const out: (string | null)[] = [];
	let endOfFlags = false;
	for (const w of words) {
		const v = operand(w);
		if (!endOfFlags && v === "--") {
			endOfFlags = true;
			continue;
		}
		if (!endOfFlags && v !== null && v.startsWith("-") && v !== "-") continue;
		out.push(v);
	}
	return out;
}

const MAX_DEPTH = 5;

/** Commands whose argument is itself a script. Not a wrapper list — wrappers are handled by
 *  candidacy below; these are commands that *interpret* a string, which is a finite set. */
const SCRIPT_ARG: ReadonlySet<string> = new Set([...SHELL_NAMES, "su", "script", "watch", "trap"]);

/** Every command in the script, flattened and ordered, plus whether anything was unreadable.
 *
 *  This is a generic descent, deliberately: it walks every child of every node rather than
 *  naming the fields it expects. An earlier version enumerated fields and silently missed
 *  assignments, [[ ]], (( )), ${x:-...} and redirects on compound commands. Anything unbash
 *  adds is walked by default rather than skipped by default. */
function protoGetters(o: object): string[] {
	const out: string[] = [];
	for (let p = Object.getPrototypeOf(o); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
		for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(p))) {
			if (typeof d.get === "function" && key !== "constructor") out.push(key);
		}
	}
	return out;
}

export function scan(source: string): { cmds: Cmd[]; errors: boolean } {
	const cmds: Cmd[] = [];
	const seen = new WeakSet<object>();
	let errors = false;

	const walkScript = (script: ParsedScript | undefined, depth: number) => {
		if (!script || seen.has(script)) return;
		seen.add(script);
		// Truncating must fail closed: an uninspected subtree is an uninspectable command.
		if (depth > MAX_DEPTH) {
			errors = true;
			return;
		}
		if (script.errors?.length) errors = true;
		walk(script.commands, [], depth);
	};

	const emit = (n: Record<string, unknown>, redirects: Redirect[], depth: number) => {
		const suffix = (n.suffix ?? []) as Word[];
		cmds.push({ name: n.name ? base(operand(n.name as Word)) : null, words: suffix, redirects });
		// No wrapper allowlist: every word is also a candidate command name, so
		// `sudo -u root rm -rf /` and `timeout 5 rm -rf /` are both reached.
		for (let i = 0; i < suffix.length; i++) {
			const name = base(operand(suffix[i]));
			cmds.push({ name, words: suffix.slice(i + 1), redirects: [] });
			if (name && SCRIPT_ARG.has(name)) {
				for (const arg of operands(suffix.slice(i + 1))) if (arg) walkScript(parse(arg) as ParsedScript, depth + 1);
			}
		}
		const self = n.name ? base(operand(n.name as Word)) : null;
		if (self && SCRIPT_ARG.has(self)) {
			for (const arg of operands(suffix)) if (arg) walkScript(parse(arg) as ParsedScript, depth + 1);
		}
	};

	const walk = (node: unknown, inherited: Redirect[], depth: number) => {
		if (Array.isArray(node)) {
			for (const child of node) walk(child, inherited, depth);
			return;
		}
		if (!node || typeof node !== "object" || seen.has(node)) return;
		seen.add(node);
		const n = node as Record<string, unknown>;

		if (n.script) walkScript(n.script as ParsedScript, depth + 1);

		const own = (Array.isArray(n.redirects) ? n.redirects : []) as Redirect[];
		if (n.type === "Command") emit(n, [...own, ...inherited], depth);
		// A compound command's redirect applies to every command inside it:
		// `{ echo x; } > /dev/sda` writes to the device.
		const pass = n.type === "Command" ? inherited : [...own, ...inherited];

		for (const key of Object.keys(n)) if (key !== "script") walk(n[key], pass, depth);
		// unbash exposes several children as lazy prototype getters — `parts` on Word,
		// `expression` on arithmetic, `initialize`/`test`/`update` on ArithmeticFor.
		// Object.keys sees none of them, and they are where substitutions hide. Enumerate
		// getters rather than naming them, so a node type added upstream is still walked.
		for (const key of protoGetters(node)) if (key !== "script") walk(n[key], pass, depth);
	};

	try {
		walkScript(parse(source) as ParsedScript, 0);
	} catch {
		errors = true; // malformed beyond recovery — treat as uninspectable
	}
	return { cmds, errors };
}

const base = (v: string | null) => (v === null || /\s/.test(v) ? null : path.basename(v));

export const commands = (source: string) => scan(source).cmds;
export const unparseable = (source: string) => scan(source).errors;

const BARE_HOME = /^~\/?$/;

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
	const rel = path.relative(path.resolve(root, token), path.resolve(root));
	return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** Target is the whole tree: the root itself, the filesystem root, bare home, or `*` directly in either. */
export function isWholesale(token: string, root: string): boolean {
	if (BARE_HOME.test(token)) return true;
	const r = path.resolve(root); // a caller-supplied root may be unnormalised
	const resolved = path.resolve(r, token);
	// An unfiltered `*` whose parent is the tree root or the filesystem root: `*`, `./*`, `/*`.
	// `*.log` and `src/*` are filtered or nested, and stay allowed.
	if (path.basename(resolved) === "*") {
		const parent = path.dirname(resolved);
		if (parent === r || parent === path.parse(parent).root) return true;
	}
	// ponytail: if root is "/" nothing escapes, but this still catches the root itself.
	return resolved === r || isFsRoot(token, r);
}
