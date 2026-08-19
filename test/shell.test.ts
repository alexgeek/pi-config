import { expect, test } from "bun:test";
import { commands, escapesRoot, isAncestorOfRoot, isWholesale, operand, operands } from "../agent/extensions/file-safety/shell.ts";
import { ROOT } from "./fixtures.ts";

const names = (s: string) => commands(s).map((c) => c.name);
const first = (s: string, name: string) => commands(s).find((c) => c.name === name);

test("commands flattens control flow, in execution order", () => {
	expect(names("if true; then rm -rf /; fi")).toContain("rm");
	expect(names("{ rm -rf /; }")).toContain("rm");
	expect(names("for f in a; do rm -rf /; done")).toContain("rm");
	expect(names("case x in y) rm -rf /;; esac")).toContain("rm");
	expect(names("(cd /tmp && rm -rf x)")).toEqual(expect.arrayContaining(["cd", "rm"]));
	// order matters: cdVerdict only looks at commands before the rm
	const seq = names("rm -rf ./build && cd /etc && ls").filter((n) => n === "rm" || n === "cd");
	expect(seq).toEqual(["rm", "cd"]);
});

test("every word is a candidate command name, so wrappers need no allowlist", () => {
	expect(names("sudo -u root rm -rf /")).toContain("rm");
	expect(names("timeout 5 rm -rf /")).toContain("rm");
	expect(first("sudo -u root rm -rf /", "rm")?.words.map(operand)).toEqual(["-rf", "/"]);
});

test("operand dequotes, and reports the unresolvable as null", () => {
	const op = (s: string) => operands(commands(s).find((c) => c.name === "rm")?.words ?? []);
	expect(op("rm -rf ''/")).toEqual(["/"]);
	expect(op('rm -rf ""/')).toEqual(["/"]);
	expect(op("rm -rf \\/")).toEqual(["/"]);
	expect(op("rm -rf $'/'")).toEqual(["/"]);
	expect(op("rm -rf 'a;rm -rf /'")).toEqual(["a;rm -rf /"]); // one literal operand, no phantom command
	expect(op("rm -rf $HOME")).toEqual([null]);
	expect(op('rm -rf "$HOME/x"')).toEqual([null]); // expansion nested inside DoubleQuoted
	expect(op("rm -rf {/,}")).toEqual([null]);
	expect(op("rm -rf <(echo /)")).toEqual([null]);
	expect(op("rm -rf -- /")).toEqual(["/"]); // -- ends option parsing
});

test("redirect targets are not operands", () => {
	const c = first("rm -f a.txt > /dev/null", "rm");
	expect(operands(c?.words ?? [])).toEqual(["a.txt"]);
	expect(c?.redirects.map((r) => [r.operator, operand(r.target)])).toEqual([[">", "/dev/null"]]);
	expect(first("rm -f x >| /etc/passwd", "rm")?.redirects[0].operator).toBe(">|");
});

test("heredoc bodies are text, never commands", () => {
	expect(names("git commit -F - <<'EOF'\nfix\nrm -rf /\nEOF")).not.toContain("rm");
});

test("escapesRoot", () => {
	for (const t of ["/", "/etc", "..", "../sibling", "./..", "x/../..", "~", "~/p"]) {
		expect([t, escapesRoot(t, ROOT)]).toEqual([t, true]);
	}
	for (const t of ["node_modules", "./dist", "build/cache", "*", "*.log", ".", "/workspace", "/workspace/x"]) {
		expect([t, escapesRoot(t, ROOT)]).toEqual([t, false]);
	}
});

test("isWholesale, including an unnormalised root", () => {
	for (const t of ["/", ".", "./", "*", "./*", "/*", "~", "~/", "/workspace", "/workspace/*", ".."]) {
		expect([t, isWholesale(t, ROOT)]).toEqual([t, true]);
	}
	for (const t of ["*.log", "./dist", "src/*", "~/p"]) expect([t, isWholesale(t, ROOT)]).toEqual([t, false]);
	expect(isWholesale("..", "/srv/project")).toBe(false);
	// a trailing-slash root must not disable the deny tier
	expect(isWholesale("/workspace", "/workspace/")).toBe(true);
	expect(isWholesale(".", "/workspace/")).toBe(true);
});

test("isAncestorOfRoot excludes unrelated out-of-tree paths", () => {
	expect(isAncestorOfRoot("..", ROOT)).toBe(true);
	expect(isAncestorOfRoot("/", ROOT)).toBe(true);
	expect(isAncestorOfRoot("/tmp/downloaded.zip", ROOT)).toBe(false);
	expect(isAncestorOfRoot("build.tar.gz", ROOT)).toBe(false);
});
