import { expect, test } from "bun:test";
import { unsafeFind } from "../agent/extensions/file-safety/find.ts";
import { ALLOWED, ROOT } from "./fixtures.ts";

const blocked: [string, string][] = [
	["find / -delete", "deny"],
	["find / -exec rm {} +", "deny"],
	["find $DIR -delete", "nudge"],
	["find /tmp -delete", "confirm"],
	["find ~ -exec rm {} +", "confirm"],
	["find .. -delete", "deny"],
];

for (const [cmd, tier] of blocked) {
	test(`blocks ${cmd} as ${tier}`, () => expect(unsafeFind(cmd, ROOT)?.tier).toBe(tier));
}
test("allows routine commands", () => {
	for (const c of ALLOWED) expect([c, unsafeFind(c, ROOT)]).toEqual([c, null]);
});
