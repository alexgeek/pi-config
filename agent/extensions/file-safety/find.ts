import path from "node:path";
import { type Verdict, commands, escapesRoot, isFsRoot, operand } from "./shell.ts";

const DESTRUCTIVE = /^(rm|shred|truncate|unlink|mv|dd|sh|bash|zsh|dash)$/;
const EXEC_FLAG = /^-(exec|execdir|ok|okdir)$/;

/** Does the expression actually delete or overwrite anything? */
function isDestructive(vals: (string | null)[]): boolean {
	for (let i = 0; i < vals.length; i++) {
		const v = vals[i];
		if (v === "-delete") return true;
		if (v === null || !EXEC_FLAG.test(v)) continue;
		for (let j = i + 1; j < vals.length; j++) {
			const w = vals[j];
			if (w === ";" || w === "+") break;
			// basename, so `-exec /bin/rm` and `-exec sudo rm` are both caught
			if (w !== null && DESTRUCTIVE.test(path.basename(w))) return true;
		}
	}
	return false;
}

/** Leading path operands: everything before the first real flag, with `--` honoured. */
function paths(vals: (string | null)[]): (string | null)[] {
	const out: (string | null)[] = [];
	let endOfFlags = false;
	for (const v of vals) {
		if (!endOfFlags && v === "--") {
			endOfFlags = true;
			continue;
		}
		if (!endOfFlags && v !== null && /^-[HLP]$/.test(v)) continue;
		if (!endOfFlags && v !== null && v.startsWith("-")) break;
		out.push(v);
		if (endOfFlags) endOfFlags = true;
	}
	return out;
}

export function unsafeFind(command: string, root: string): Verdict {
	for (const c of commands(command)) {
		if (c.name !== "find") continue;
		const vals = c.words.map(operand);
		if (!isDestructive(vals)) continue;

		const ops = paths(vals);
		for (const p of ops) if (p !== null && isFsRoot(p, root)) return { tier: "deny", reason: `find deletes from ${p}` };
		if (ops.some((p) => p === null)) {
			return { tier: "nudge", reason: "destructive find whose path cannot be resolved without running it" };
		}
		for (const p of ops) {
			if (p !== null && escapesRoot(p, root)) return { tier: "confirm", reason: `find deletes outside the working tree: ${p}` };
		}
		// ponytail: bare `find . -delete` is deliberately allowed — blocking it would break
		// `find . -name '*.pyc' -delete`, which is routine. Asymmetric with `rm -rf .`.
	}
	return null;
}
