import { expect, test } from "bun:test";
import { unsafeMv } from "../agent/extensions/file-safety/mv.ts";
import { ALLOWED, ROOT } from "./fixtures.ts";

const blocked: [string, string][] = [
	["mv /workspace /tmp", "deny"],
	["mv . /tmp", "deny"],
	["mv ~ /tmp", "deny"],
	["mv / /tmp", "deny"],
	["mv $SRC /tmp", "nudge"],
	["mv .. /tmp", "deny"],
];

for (const [cmd, tier] of blocked) {
	test(`blocks ${cmd} as ${tier}`, () => expect(unsafeMv(cmd, ROOT)?.tier).toBe(tier));
}
test("ancestor of a deeper root is confirm, not deny", () => {
	expect(unsafeMv("mv .. /tmp", "/Users/perry/proj")?.tier).toBe("confirm");
});
test("allows routine commands", () => {
	for (const c of ALLOWED) expect([c, unsafeMv(c, ROOT)]).toEqual([c, null]);
});
