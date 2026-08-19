import { type Cmd, type Verdict, commands, escapesRoot, isWholesale, operand, operands } from "./shell.ts";

const FORCE_RECURSIVE = /^-{1,2}([rR]|recursive)/;

/** Only a cd BEFORE the rm can move the tree it resolves against. */
function cdVerdict(cmds: Cmd[], upto: number, root: string): Verdict {
	for (let i = 0; i < upto; i++) {
		const c = cmds[i];
		if (c.name !== "cd") continue;
		const ops = operands(c.words);
		if (!ops.length) return { tier: "confirm", reason: "rm in a command that cd's home" };
		const t = ops[0];
		if (t === null) return { tier: "nudge", reason: "rm after a cd whose target cannot be resolved" };
		if (t === "-") return { tier: "confirm", reason: "rm after `cd -`, which returns to an unknown directory" };
		if (escapesRoot(t, root)) {
			return { tier: "confirm", reason: `rm in a command that cd's outside the working tree: ${t}` };
		}
	}
	return null;
}

export function unsafeRm(command: string, root: string): Verdict {
	const cmds = commands(command);
	for (let i = 0; i < cmds.length; i++) {
		const c = cmds[i];
		if (c.name !== "rm") continue;
		const ops = operands(c.words);

		if (c.words.some((w) => operand(w) === "--no-preserve-root")) {
			return { tier: "deny", reason: "rm --no-preserve-root" };
		}
		// deny before nudge: the parser separates operands cleanly, so one unresolvable
		// operand no longer obscures a literal `/` sitting beside it.
		for (const t of ops) if (t !== null && isWholesale(t, root)) return { tier: "deny", reason: `rm targets an entire tree: ${t}` };
		if (ops.some((t) => t === null)) {
			return { tier: "nudge", reason: "rm with an operand that cannot be resolved without running it" };
		}
		for (const t of ops) {
			if (t !== null && escapesRoot(t, root)) return { tier: "confirm", reason: `rm targets outside the working tree: ${t}` };
		}
		// `echo / | xargs rm -rf` — recursive force with no visible target means it comes from stdin.
		if (!ops.length && c.words.some((w) => FORCE_RECURSIVE.test(operand(w) ?? ""))) {
			return { tier: "nudge", reason: "recursive rm with no visible target — targets come from stdin" };
		}
		const cd = cdVerdict(cmds, i, root);
		if (cd) return cd;
	}
	return null;
}
