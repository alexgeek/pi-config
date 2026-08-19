/** Destruction by overwriting in place: shred, truncate, dd, and truncating redirection. */
import { type Verdict, escapesRoot, hasExpansion, isFsRoot, segments, tokens, unquote } from "./shell.ts";

const RAW_DEVICE = /^\/dev\/(sd|nvme|disk|hd|vd)/;
const EXEMPT = /^\/dev\/(null|stdout|stderr|tty|urandom|random|zero)$|^\/(dev|tmp|var\/tmp|proc)\//;
// A truncating `>`: not `>>`, not `2>&1`, not `&>`.
const REDIRECT = /(?<![>&])>(?!>)\s*(["']?)([^\s;&|)"']+)\1/g;

const verdictFor = (target: string, root: string, what: string): Verdict => {
	if (EXEMPT.test(target)) return null;
	if (isFsRoot(target, root)) return { tier: "deny", reason: `${what} targets ${target}` };
	if (escapesRoot(target, root)) return { tier: "confirm", reason: `${what} outside the working tree: ${target}` };
	return null;
};

export function unsafeOverwrite(command: string, root: string): Verdict {
	for (const seg of segments(command)) {
		if (seg.name === "shred" || seg.name === "truncate") {
			if (hasExpansion(seg.args)) return { tier: "nudge", reason: `${seg.name} with shell expansion: ${seg.args.trim()}` };
			for (const tok of tokens(seg.args)) {
				const v = verdictFor(tok, root, seg.name);
				if (v) return v;
			}
		}
		if (seg.name === "dd") {
			const of = seg.args.match(/\bof=(\S+)/);
			if (of) {
				const target = unquote(of[1]);
				if (RAW_DEVICE.test(target)) return { tier: "deny", reason: `dd writes to raw device ${target}` };
				if (hasExpansion(target)) return { tier: "nudge", reason: `dd of= with shell expansion: ${target}` };
				const v = verdictFor(target, root, "dd writes");
				if (v) return v;
			}
		}
	}
	for (const [, , target] of command.matchAll(REDIRECT)) {
		if (hasExpansion(target)) return { tier: "nudge", reason: `redirect target with shell expansion: ${target}` };
		const v = verdictFor(unquote(target), root, "redirect truncates");
		if (v) return v;
	}
	// ponytail: `>>` append is not checked — appending is not truncation, and covering it
	// would catch routine logging. Highest false-positive rule in the set.
	return null;
}
