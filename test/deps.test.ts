/** The parser must resolve from inside the extension directory — that path is what both
 *  bun (host) and pi's jiti loader (container, via the ./agent mount) walk. If this fails,
 *  the extension does not load at all and every rule silently stops running. */
import { expect, test } from "bun:test";

const EXT = `${import.meta.dir}/../agent/extensions/file-safety`;

test("unbash resolves from the extension directory", async () => {
	const resolved = Bun.resolveSync("unbash", EXT);
	expect(resolved).toContain("agent/extensions/file-safety/node_modules/unbash");
	expect(typeof (await import(resolved)).parse).toBe("function");
});
