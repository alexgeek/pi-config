import { expect, test } from "bun:test";
import { type Mode, type Tier, best, decide, readMode } from "../agent/extensions/file-safety/shell.ts";

// tier x mode x hasUI -> block | ask. "ask" is reachable only for confirm+normal+UI.
const table: [Tier, Mode, boolean, string][] = [
	["deny", "normal", true, "block"], ["deny", "normal", false, "block"],
	["deny", "strict", true, "block"], ["deny", "strict", false, "block"],
	["deny", "off", true, "block"], ["deny", "off", false, "block"],
	["nudge", "normal", true, "block"], ["nudge", "normal", false, "block"],
	["nudge", "strict", true, "block"], ["nudge", "strict", false, "block"],
	["nudge", "off", true, "block"], ["nudge", "off", false, "block"],
	["confirm", "normal", true, "ask"], ["confirm", "normal", false, "block"],
	["confirm", "strict", true, "block"], ["confirm", "strict", false, "block"],
	["confirm", "off", true, "block"], ["confirm", "off", false, "block"],
];
for (const [tier, mode, hasUI, want] of table) {
	test(`${tier} x ${mode} x ${hasUI ? "ui" : "headless"} -> ${want}`, () => expect(decide(tier, mode, hasUI)).toBe(want));
}

test("deny beats nudge beats confirm", () => {
	const d = { tier: "deny" as Tier, reason: "d" }, n = { tier: "nudge" as Tier, reason: "n" }, c = { tier: "confirm" as Tier, reason: "c" };
	expect(best([c, n, d])?.tier).toBe("deny");
	expect(best([c, n])?.tier).toBe("nudge");
	expect(best([c])?.tier).toBe("confirm");
	expect(best([null, null])).toBe(null);
});

test("mode falls back to normal on typo, never off", () => {
	expect(readMode({ PI_FILE_SAFETY: "norml" })).toBe("normal");
	expect(readMode({})).toBe("normal");
	expect(readMode({ PI_FILE_SAFETY: "strict" })).toBe("strict");
	expect(readMode({ PI_FILE_SAFETY: "off" })).toBe("off");
});
