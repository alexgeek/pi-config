/** Inline scripts whose content no static check can reach.
 *
 *  Shell interpreters with a literal script are NOT here — `scan()` parses those and the
 *  normal rules judge them, which is why `bash -c 'rm -rf /'` now denies instead of nudging.
 *  What remains is genuinely opaque: non-shell languages, and shell scripts built at runtime. */
import { SHELL_NAMES, commands, operand, operands } from "./shell.ts";

// Per language: -c means "inline script" for python, but "config file" for deno and php.
const INLINE: Record<string, RegExp> = {
	python: /^(-c|--command)$/, python3: /^(-c|--command)$/,
	node: /^(-e|--eval|-p|--print)$/, bun: /^(-e|--eval|-p|--print)$/,
	perl: /^-e$/, ruby: /^-e$/, php: /^-r$/, awk: /^-/,
};

/** Interpreter name if the command runs a script we cannot inspect, else null. */
export function inlineInterpreter(command: string): string | null {
	for (const c of commands(command)) {
		if (!c.name) continue;
		const flag = INLINE[c.name];
		if (flag && c.words.some((w) => flag.test(operand(w) ?? ""))) return c.name;
		// `bash -c "$SCRIPT"` / `eval "$X"` — the script itself is unresolvable.
		if (SHELL_NAMES.has(c.name) && operands(c.words).some((o) => o === null)) return c.name;
	}
	return null;
}
