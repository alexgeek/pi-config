/** Destruction by overwriting in place: shred, truncate, dd, and truncating redirection. */
import path from "node:path";
import { type Verdict, TRUNCATING, commands, escapesRoot, isFsRoot, operand, operands } from "./shell.ts";

const RAW_DEVICE = /^\/dev\/(sd|nvme|disk|hd|vd)/;
// /proc is NOT exempt: writing there is never routine and `> /proc/sysrq-trigger` panics a host.
const EXEMPT = /^\/dev\/(null|stdout|stderr|tty|urandom|random|zero)$|^\/(dev|tmp|var\/tmp)\//;
const APPEND = /^(-a|--append)$/;

/** One predicate for everything that writes a file in place, whatever the mechanism. */
const verdictFor = (raw: string, root: string, what: string): Verdict => {
	// Resolve first: /tmp/../etc/passwd is not in /tmp, and /dev/./sda is a raw device.
	const target = raw.startsWith("~") ? raw : path.resolve(root, raw);
	// Raw devices are checked before the exemption: /dev/ is otherwise blanket-exempt.
	if (RAW_DEVICE.test(target)) return { tier: "deny", reason: `${what} a raw device: ${target}` };
	if (EXEMPT.test(target)) return null;
	if (isFsRoot(target, root)) return { tier: "deny", reason: `${what} ${target}` };
	if (escapesRoot(target, root)) return { tier: "confirm", reason: `${what} outside the working tree: ${target}` };
	return null;
};

export function unsafeOverwrite(command: string, root: string): Verdict {
	for (const c of commands(command)) {
		if (c.name === "shred" || c.name === "truncate") {
			const ops = operands(c.words);
			for (const t of ops) {
				const v = t === null ? null : verdictFor(t, root, c.name);
				if (v) return v;
			}
			if (ops.some((t) => t === null)) {
				return { tier: "nudge", reason: `${c.name} with a target that cannot be resolved without running it` };
			}
		}
		if (c.name === "dd") {
			for (const w of c.words) {
				const raw = operand(w);
				if (raw === null) {
					if (/^of=/.test(w.text)) return { tier: "nudge", reason: "dd of= cannot be resolved without running it" };
					continue;
				}
				const m = raw.match(/^of=(.*)$/);
				if (!m) continue;
				const v = verdictFor(m[1], root, "dd writes to");
				if (v) return v;
			}
		}
		// `tee` and `cp` write files just as a redirect does; same predicate, different mechanism.
		if (c.name === "tee" && !c.words.some((w) => APPEND.test(operand(w) ?? ""))) {
			for (const t of operands(c.words)) {
				const v = t === null ? { tier: "nudge" as const, reason: "tee target cannot be resolved without running it" } : verdictFor(t, root, "tee writes");
				if (v) return v;
			}
		}
		if (c.name === "cp") {
			// Destination only. mv is deliberately source-only — see mv.ts.
			const flagged = c.words.findIndex((w) => (operand(w) ?? "").startsWith("-t"));
			const dest = flagged >= 0 ? (operands(c.words.slice(flagged))[0] ?? null) : operands(c.words).at(-1);
			if (dest === null) return { tier: "nudge", reason: "cp destination cannot be resolved without running it" };
			if (dest !== undefined) {
				const v = verdictFor(dest, root, "cp overwrites");
				if (v) return v;
			}
		}

		// Redirect targets come from the AST, so they are never mistaken for operands.
		for (const r of c.redirects) {
			if (!TRUNCATING.has(r.operator) || !r.target) continue;
			const t = operand(r.target);
			if (t === null) return { tier: "nudge", reason: "redirect target cannot be resolved without running it" };
			const v = verdictFor(t, root, "redirect truncates");
			if (v) return v;
		}
	}
	// ponytail: `>>` append is not checked — appending is not truncation, and covering it
	// would catch routine logging.
	return null;
}
