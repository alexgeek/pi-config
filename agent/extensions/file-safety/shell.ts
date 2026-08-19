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
export const TRUNCATING: ReadonlySet<RedirectOperator> = new Set([">", ">|", "&>"]);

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

/** Every command in the script, flattened and ordered, plus whether any parse failed. */
export function scan(source: string): { cmds: Cmd[]; errors: boolean } {
	const cmds: Cmd[] = [];
	let errors = false;

	const walkScript = (script: ParsedScript, depth: number) => {
		if (script.errors?.length) errors = true;
		for (const st of script.commands) walkStatement(st, depth);
	};

	const walkStatement = (st: Statement, depth: number) => walkNode(st.command, st.redirects ?? [], depth);

	// Nested scripts live on word parts ($(...), <(...)) and on unquoted heredoc bodies.
	// Redirect.content is the raw heredoc text and is never parsed — that is what keeps a
	// commit message containing `rm -rf /` from being read as a command.
	const walkWord = (w: Word | undefined, depth: number) => {
		if (!w?.parts || depth >= MAX_DEPTH) return;
		for (const p of w.parts) {
			const nested = (p as { script?: ParsedScript }).script;
			if (nested) walkScript(nested, depth + 1);
			const inner = (p as { parts?: WordPart[] }).parts;
			if (inner) walkWord({ text: "", value: "", pos: 0, end: 0, parts: inner }, depth);
		}
	};

	const emit = (name: string | null, words: Word[], redirects: Redirect[], depth: number) => {
		cmds.push({ name, words, redirects });
		if (name && SHELL_NAMES.has(name) && depth < MAX_DEPTH) {
			// `bash -c '<script>'` and `eval '<script>'` carry a real script we can parse.
			for (const arg of operands(words)) if (arg) walkScript(parse(arg) as ParsedScript, depth + 1);
		}
	};

	const walkNode = (n: Node | undefined, extra: Redirect[], depth: number) => {
		if (!n) return;
		switch (n.type) {
			case "Command": {
				const redirects = [...n.redirects, ...extra];
				emit(n.name ? base(operand(n.name)) : null, n.suffix, redirects, depth);
				// No wrapper allowlist: every word is also a candidate command name, so
				// `sudo -u root rm -rf /` and `timeout 5 rm -rf /` are both reached.
				for (let i = 0; i < n.suffix.length; i++) {
					emit(base(operand(n.suffix[i])), n.suffix.slice(i + 1), [], depth);
				}
				for (const w of [n.name, ...n.suffix]) walkWord(w, depth);
				for (const r of redirects) {
					walkWord(r.target, depth);
					walkWord(r.body, depth);
				}
				break;
			}
			case "Pipeline":
			case "AndOr":
				for (const c of n.commands) walkNode(c, [], depth);
				break;
			case "If":
				walkNode(n.clause, [], depth);
				walkNode(n.then, [], depth);
				walkNode(n.else, [], depth);
				break;
			case "For":
			case "Select":
				for (const w of n.wordlist) walkWord(w, depth);
				walkNode(n.body, [], depth);
				break;
			case "While":
				walkNode(n.clause, [], depth);
				walkNode(n.body, [], depth);
				break;
			case "Function":
			case "Coproc":
				walkNode(n.body, n.redirects ?? [], depth);
				break;
			case "Subshell":
			case "BraceGroup":
				walkNode(n.body, [], depth);
				break;
			case "CompoundList":
				for (const st of n.commands) walkStatement(st, depth);
				break;
			case "Case":
				walkWord(n.word, depth);
				for (const item of n.items) walkNode(item.body, [], depth);
				break;
			case "Statement":
				walkStatement(n, depth);
				break;
			default:
				break; // TestCommand, ArithmeticCommand, ArithmeticFor carry no command words
		}
	};

	try {
		walkScript(parse(source) as ParsedScript, 0);
	} catch {
		errors = true; // malformed beyond recovery — treat as uninspectable
	}
	return { cmds, errors };
}

// A real command name has no whitespace; `bash -c '<script>'` would otherwise yield the script.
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
