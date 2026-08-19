import { expect, test } from "bun:test";
import { escapesRoot, isAncestorOfRoot, isWholesale, segments, tokens } from "../agent/extensions/file-safety/shell.ts";
import { ROOT } from "./fixtures.ts";

test("segments finds command words through prefixes and pipes", () => {
	expect(segments("sudo rm -rf /usr").map((s) => s.name)).toEqual(["rm"]);
	expect(segments("FOO=1 /bin/rm -rf /").map((s) => s.name)).toEqual(["rm"]);
	expect(segments("find . -name x | xargs rm -rf /").map((s) => s.name)).toEqual(["find", "rm"]);
	expect(segments("(cd /tmp && rm -rf x)").map((s) => s.name)).toEqual(["cd", "rm"]);
	expect(segments("grep -r 'rm -rf /' docs/").map((s) => s.name)).toEqual(["grep"]);
	expect(segments("npm run rm-stale").map((s) => s.name)).toEqual(["npm"]);
	expect(segments("bash -c 'rm -rf /'").map((s) => s.name)).toEqual(["bash"]);
});

test("tokens drops flags and quotes", () => {
	expect(tokens(" -rf './*' x")).toEqual(["./*", "x"]);
});

test("escapesRoot", () => {
	for (const t of ["/", "/etc", "..", "../sibling", "./..", "x/../..", "~", "~/p"]) {
		expect([t, escapesRoot(t, ROOT)]).toEqual([t, true]);
	}
	for (const t of ["node_modules", "./dist", "build/cache", "*", "*.log", ".", "/workspace", "/workspace/x"]) {
		expect([t, escapesRoot(t, ROOT)]).toEqual([t, false]);
	}
});

test("isWholesale", () => {
	for (const t of ["/", ".", "./", "*", "./*", "/*", "~", "~/", "/workspace", "/workspace/*", ".."]) {
		expect([t, isWholesale(t, ROOT)]).toEqual([t, true]);
	}
	for (const t of ["*.log", "./dist", "src/*", "~/p"]) expect([t, isWholesale(t, ROOT)]).toEqual([t, false]);
	// `..` is wholesale only because /workspace is directly under /.
	expect(isWholesale("..", "/Users/perry/proj")).toBe(false);
});

test("isAncestorOfRoot excludes unrelated out-of-tree paths", () => {
	expect(isAncestorOfRoot("..", ROOT)).toBe(true);
	expect(isAncestorOfRoot("/", ROOT)).toBe(true);
	expect(isAncestorOfRoot("/tmp/downloaded.zip", ROOT)).toBe(false);
	expect(isAncestorOfRoot("build.tar.gz", ROOT)).toBe(false);
});
