import { expect, test } from "bun:test";
import { unsafeOverwrite } from "../agent/extensions/file-safety/overwrite.ts";
import { ALLOWED, ROOT } from "./fixtures.ts";

const blocked: [string, string][] = [
	["dd if=/dev/zero of=/dev/sda", "deny"],
	["dd if=/dev/zero of=/dev/nvme0n1", "deny"],
	["echo x > /", "deny"],
	["dd if=x of=$DEV", "nudge"],
	["echo x > $OUT", "nudge"],
	["shred -u $F", "nudge"],
	["echo x > ~/.zshrc", "confirm"],
	["cat x > /etc/passwd", "confirm"],
	["tar cf - . > /Users/perry/backup.tar", "confirm"],
	["shred -u /etc/x", "confirm"],
	["truncate -s 0 ../x", "confirm"],
	["dd if=/dev/zero of=/Users/perry/f", "confirm"],
];

for (const [cmd, tier] of blocked) {
	test(`blocks ${cmd} as ${tier}`, () => expect(unsafeOverwrite(cmd, ROOT)?.tier).toBe(tier));
}
test("allows routine commands", () => {
	for (const c of ALLOWED) expect([c, unsafeOverwrite(c, ROOT)]).toEqual([c, null]);
});
