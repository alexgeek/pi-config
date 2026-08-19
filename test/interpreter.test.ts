import { expect, test } from "bun:test";
import { inlineInterpreter } from "../agent/extensions/file-safety/interpreter.ts";
import { ALLOWED } from "./fixtures.ts";

// Only genuinely opaque scripts. Shell interpreters with a literal script are parsed by
// scan() and judged by the normal rules — see bypass.test.ts.
const inline: [string, string][] = [
	["python3 -c 'import os'", "python3"],
	["node -e 'process.exit()'", "node"],
	["perl -e 'print 1'", "perl"],
	["php -r 'x'", "php"],
	['bash -c "$SCRIPT"', "bash"],
	['eval "$X"', "eval"],
];
for (const [cmd, name] of inline) test(`opaque: ${cmd}`, () => expect(inlineInterpreter(cmd)).toBe(name));

test("literal shell scripts are parsed, not nudged", () => {
	for (const c of ["bash -c 'rm -rf /'", "eval 'rm -rf /'", 'sh -c "ls"']) {
		expect([c, inlineInterpreter(c)]).toEqual([c, null]);
	}
});

test("script files are not inline", () => {
	for (const c of [...ALLOWED, "bash build.sh", "python3 -m pytest"]) expect([c, inlineInterpreter(c)]).toEqual([c, null]);
});
