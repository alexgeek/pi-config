import { type Segment, type Verdict, escapesRoot, hasExpansion, isWholesale, segments, tokens } from "./shell.ts";

/** A cd earlier in the command moves the tree a later relative rm resolves against. */
function cdVerdict(segs: Segment[], root: string): Verdict {
	for (const seg of segs) {
		if (seg.name !== "cd") continue;
		const raw = seg.args.trim();
		if (!raw) return { tier: "confirm", reason: "rm in a command that cd's home" };
		if (hasExpansion(raw)) return { tier: "nudge", reason: `rm after a cd with shell expansion: ${raw}` };
		const tok = tokens(seg.args)[0];
		if (tok && escapesRoot(tok, root)) {
			return { tier: "confirm", reason: `rm in a command that cd's outside the working tree: ${tok}` };
		}
	}
	return null;
}

export function unsafeRm(command: string, root: string): Verdict {
	const segs = segments(command);
	for (const seg of segs) {
		if (seg.name !== "rm") continue;
		if (/--no-preserve-root/.test(seg.args)) return { tier: "deny", reason: "rm --no-preserve-root" };
		// Expansion first: a command containing $(...) cannot be meaningfully tokenised, so
		// re-express it before judging. The rewritten form gets the full scan, deny included.
		if (hasExpansion(seg.args)) {
			return { tier: "nudge", reason: `rm with shell expansion: ${seg.args.trim()}` };
		}
		const toks = tokens(seg.args);
		for (const tok of toks) {
			if (isWholesale(tok, root)) return { tier: "deny", reason: `rm targets an entire tree: ${tok}` };
		}
		for (const tok of toks) {
			if (escapesRoot(tok, root)) return { tier: "confirm", reason: `rm targets outside the working tree: ${tok}` };
		}
		const cd = cdVerdict(segs, root);
		if (cd) return cd;
	}
	return null;
}
