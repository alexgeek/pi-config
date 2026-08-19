import { expect, test } from "bun:test";
import { inlineInterpreter } from "../agent/extensions/file-safety/interpreter.ts";
import { ALLOWED } from "./fixtures.ts";

const inline: [string, string][] = [
	["eval 'rm -rf /'", "eval"],
	["bash -c 'rm -rf /'", "bash"],
	["sh -c \"x\"", "sh"],
	["python3 -c 'import os'", "python3"],
	["node -e 'process.exit()'", "node"],
	["perl -e 'print 1'", "perl"],
];
for (const [cmd, name] of inline) test(`detects ${cmd}`, () => expect(inlineInterpreter(cmd)).toBe(name));

test("script files are not inline", () => {
	for (const c of [...ALLOWED, "bash build.sh", "python3 -m pytest"]) expect([c, inlineInterpreter(c)]).toEqual([c, null]);
});
