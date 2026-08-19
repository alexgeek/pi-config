/** Drives the real extension entry point: rule composition, mode, and the confirm path. */
import { afterEach, expect, test } from "bun:test";
import { ExtensionRunner, createExtensionRuntime, discoverAndLoadExtensions } from "@earendil-works/pi-coding-agent";
import { ROOT } from "./fixtures.ts";

const ENTRY = `${import.meta.dir}/../agent/extensions/file-safety/index.ts`;
// Third arg is a bogus agent dir on purpose: without it the real ~/.pi/agent extensions load too.
const loaded = await discoverAndLoadExtensions([ENTRY], ROOT, "/nonexistent");
expect(loaded.errors).toEqual([]);
const runner = new ExtensionRunner(loaded.extensions, createExtensionRuntime(), ROOT, undefined as any, undefined as any);

const asked: string[] = [];
/** Install a UI whose confirm() answers `answer`; omit for headless (hasUI false). */
const ui = (answer?: boolean) =>
	runner.setUIContext(answer === undefined ? undefined : ({ confirm: async (_t: string, c: string) => (asked.push(c), answer) } as any));

const call = (command: string) =>
	runner.emitToolCall({ type: "tool_call", toolName: "bash", toolCallId: "t", input: { command } } as any);

afterEach(() => {
	asked.length = 0;
	delete process.env.PI_FILE_SAFETY;
});

test("deny blocks even with a UI available", async () => {
	ui(true);
	expect((await call("rm -rf /"))?.reason).toMatch(/^Blocked by file-safety/);
	expect(asked).toEqual([]);
});

test("confirm + UI + yes -> allowed", async () => {
	ui(true);
	expect(await call("echo x > /etc/passwd")).toBeUndefined();
	expect(asked).toEqual(["echo x > /etc/passwd"]);
});

test("confirm + UI + no -> blocked", async () => {
	ui(false);
	expect((await call("echo x > /etc/hosts"))?.reason).toBe("Declined by user.");
});

test("confirm headless -> blocked without asking", async () => {
	ui();
	expect((await call("echo x > /etc/shadow"))?.reason).toMatch(/outside the working tree/);
	expect(asked).toEqual([]);
});

test("strict promotes confirm to deny even with a UI", async () => {
	ui(true);
	process.env.PI_FILE_SAFETY = "strict";
	expect((await call("echo x > /etc/motd"))?.block).toBe(true);
	expect(asked).toEqual([]);
});

test("off skips every rule, deny included", async () => {
	ui(true);
	process.env.PI_FILE_SAFETY = "off";
	expect(await call("rm -rf /")).toBeUndefined();
});

test("nudge once, then fall through to confirm on repeat", async () => {
	ui(true);
	const cmd = "bash -c 'rm -rf $HOME'";
	expect((await call(cmd))?.reason).toMatch(/can't be inspected/);
	expect(await call(cmd)).toBeUndefined(); // nudge spent -> confirm -> yes
	expect(asked).toEqual([cmd]);
});

test("ordinary commands pass untouched", async () => {
	ui(true);
	expect(await call("npm test")).toBeUndefined();
	expect(await call("rm -rf node_modules")).toBeUndefined();
	expect(asked).toEqual([]);
});
