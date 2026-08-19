/** Moving the tree itself out from under the session. Sources only — destinations are routine. */
import { type Verdict, commands, isAncestorOfRoot, isWholesale, operands } from "./shell.ts";

export function unsafeMv(command: string, root: string): Verdict {
	for (const c of commands(command)) {
		if (c.name !== "mv") continue;
		const ops = operands(c.words);
		const sources = ops.slice(0, -1); // last operand is the destination

		for (const s of sources) if (s !== null && isWholesale(s, root)) return { tier: "deny", reason: `mv moves the working tree itself: ${s}` };
		if (sources.some((s) => s === null)) {
			return { tier: "nudge", reason: "mv with a source that cannot be resolved without running it" };
		}
		// Only ancestors of the tree, not any out-of-tree source: `mv /tmp/x .` is routine inbound.
		for (const s of sources) {
			if (s !== null && isAncestorOfRoot(s, root)) return { tier: "confirm", reason: `mv source contains the working tree: ${s}` };
		}
	}
	return null;
}
