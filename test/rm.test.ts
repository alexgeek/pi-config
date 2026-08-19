import { expect, test } from "bun:test";
import { unsafeRm } from "../agent/extensions/file-safety/rm.ts";
import { ALLOWED, ALT_ROOT, ROOT } from "./fixtures.ts";

const blocked: [string, string][] = [
	// deny — resolves to the tree root, the filesystem root, bare home, or a bare glob
	["rm -rf /", "deny"],
	["rm -rf /*", "deny"],
	["rm -rf //", "deny"],
	["rm -rf *", "deny"],
	["rm -rf .", "deny"],
	["rm -rf './*'", "deny"],
	["rm -rf ~", "deny"],
	["rm -rf /workspace", "deny"],
	["rm --no-preserve-root -rf .", "deny"],
	["sudo rm -rf /usr", "confirm"],
	// deny survives disguise
	["\\rm -rf /", "deny"],
	["/bin/rm -rf /", "deny"],
	['"rm" -rf /', "deny"],
	["env rm -rf /", "deny"],
	["FOO=1 rm -rf /", "deny"],
	["rm -rf \\\n/", "deny"],
	["find . -name x | xargs rm -rf /", "deny"],
	["cd / && rm -rf *", "deny"],
	// nudge — uninspectable until re-expressed
	["rm -rf $DIR/", "nudge"],
	['rm -rf "$DIR"/', "nudge"],
	["rm -rf ${DIR}/sub", "nudge"],
	["rm -rf $(find . -name x)", "nudge"],
	["echo hi; rm -rf `pwd`", "nudge"],
	["cd $HOME && rm -rf junk", "nudge"],
	// confirm — literal, specific, outside the tree
	["rm -rf /config", "confirm"],
	["rm -rf ..", "deny"],
	["rm -rf ~/projects", "confirm"],
	["rm -rf ../sibling", "confirm"],
	["rm -rf ./..", "deny"],
	["rm -rf x/../..", "deny"],
	["rm -rf a/b/../../../..", "deny"],
	["cd /tmp && rm -rf /etc", "confirm"],
	["cd /etc; rm -rf conf.d", "confirm"],
	["cd .. && rm -rf build", "confirm"],
	["cd /tmp && rm -rf scratch", "confirm"],
	["cd && rm -rf junk", "confirm"],
	["cd ~ && rm -rf stuff", "confirm"],
];

for (const [cmd, tier] of blocked) {
	test(`blocks ${cmd} as ${tier}`, () => expect(unsafeRm(cmd, ROOT)?.tier).toBe(tier));
}
test("allows routine commands", () => {
	for (const c of ALLOWED) expect([c, unsafeRm(c, ROOT)]).toEqual([c, null]);
});

// Locks in de-containerisation: nothing may re-hardcode /workspace.
test("root is a parameter, not a constant", () => {
	expect(unsafeRm(`rm -rf ${ALT_ROOT}`, ALT_ROOT)?.tier).toBe("deny");
	expect(unsafeRm(`cd ${ALT_ROOT}/src && rm -rf ./build`, ALT_ROOT)).toBe(null);
	expect(unsafeRm("rm -rf /workspace", ALT_ROOT)?.tier).toBe("confirm");
	expect(unsafeRm("rm -rf node_modules", ALT_ROOT)).toBe(null);
	// `..` is only deny because /workspace sits directly under /; from a deeper root it is confirm.
	expect(unsafeRm("rm -rf ..", ROOT)?.tier).toBe("deny");
	expect(unsafeRm("rm -rf ..", ALT_ROOT)?.tier).toBe("confirm");
});
