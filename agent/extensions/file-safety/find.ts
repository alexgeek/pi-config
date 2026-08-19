import { type Verdict, escapesRoot, hasExpansion, isFsRoot, segments, unquote } from "./shell.ts";

const DESTRUCTIVE = /^(rm|shred|truncate|unlink|mv|dd|sh|bash)$/;
const EXEC_FLAG = /^-(exec|execdir|ok|okdir)$/;

const words = (args: string) => args.match(/(?:"[^"]*"|'[^']*'|\S)+/g) ?? [];

export function unsafeFind(command: string, root: string): Verdict {
	for (const seg of segments(command)) {
		if (seg.name !== "find") continue;
		const w = words(seg.args);
		const destructive = w.some(
			(x, i) => x === "-delete" || (EXEC_FLAG.test(x) && DESTRUCTIVE.test(unquote(w[i + 1] ?? ""))),
		);
		if (!destructive) continue;

		// Path operands are the leading words before the first real flag (-H/-L/-P excepted).
		const operands: string[] = [];
		for (const x of w) {
			if (/^-[HLP]$/.test(x)) continue;
			if (x.startsWith("-")) break;
			operands.push(unquote(x));
		}
		if (hasExpansion(seg.args)) return { tier: "nudge", reason: `find with a destructive action and shell expansion: ${seg.args.trim()}` };
		for (const op of operands) if (isFsRoot(op, root)) return { tier: "deny", reason: `find deletes from ${op}` };
		for (const op of operands) {
			if (escapesRoot(op, root)) return { tier: "confirm", reason: `find deletes outside the working tree: ${op}` };
		}
		// ponytail: bare `find . -delete` is deliberately allowed — blocking it would break
		// `find . -name '*.pyc' -delete`, which is routine. Asymmetric with `rm -rf .`.
	}
	return null;
}
