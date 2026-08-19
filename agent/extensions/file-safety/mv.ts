/** Moving the tree itself out from under the session. Sources only — destinations are routine. */
import { type Verdict, hasExpansion, isAncestorOfRoot, isWholesale, segments, tokens } from "./shell.ts";

export function unsafeMv(command: string, root: string): Verdict {
	for (const seg of segments(command)) {
		if (seg.name !== "mv") continue;
		const toks = tokens(seg.args);
		if (hasExpansion(seg.args)) return { tier: "nudge", reason: `mv with shell expansion: ${seg.args.trim()}` };
		const sources = toks.slice(0, -1); // last operand is the destination
		for (const src of sources) {
			if (isWholesale(src, root)) return { tier: "deny", reason: `mv moves the working tree itself: ${src}` };
		}
		// Only ancestors of the tree, not any out-of-tree source: `mv /tmp/x .` is routine inbound.
		for (const src of sources) {
			if (isAncestorOfRoot(src, root)) return { tier: "confirm", reason: `mv source contains the working tree: ${src}` };
		}
	}
	return null;
}
