/** Inline scripts whose content no static check can reach.
 *
 *  Shell interpreters with a literal script are NOT here — `scan()` parses those and the
 *  normal rules judge them, which is why `bash -c 'rm -rf /'` now denies instead of nudging.
 *  What remains is genuinely opaque: non-shell languages, and shell scripts built at runtime. */
import { SHELL_NAMES, commands, operand, operands } from "./shell.ts";

const LANGS = /^(python|python3|node|bun|deno|perl|ruby|php|awk)$/;
const INLINE_FLAG = /^(-[a-zA-Z]*[cer]|--eval)$/;

/** Interpreter name if the command runs a script we cannot inspect, else null. */
export function inlineInterpreter(command: string): string | null {
	for (const c of commands(command)) {
		if (!c.name) continue;
		const hasInlineFlag = c.words.some((w) => INLINE_FLAG.test(operand(w) ?? ""));
		if (LANGS.test(c.name) && hasInlineFlag) return c.name;
		// `bash -c "$SCRIPT"` / `eval "$X"` — the script itself is unresolvable.
		if (SHELL_NAMES.has(c.name) && operands(c.words).some((o) => o === null)) return c.name;
	}
	return null;
}
