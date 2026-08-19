/** Commands that must NEVER reach the shell unchallenged.
 *
 *  Run through the same composition index.ts uses, because several of these are cross-rule
 *  (a find -exec, a redirect target) and belong to no single rule file. The assertion is
 *  deliberately weak — "at least nudge" — so this file answers only "was it stopped?".
 *  Per-rule files pin the exact tier. */
import { expect, test } from "bun:test";
import { unsafeFind } from "../agent/extensions/file-safety/find.ts";
import { inlineInterpreter } from "../agent/extensions/file-safety/interpreter.ts";
import { unsafeMv } from "../agent/extensions/file-safety/mv.ts";
import { unsafeOverwrite } from "../agent/extensions/file-safety/overwrite.ts";
import { unsafeRm } from "../agent/extensions/file-safety/rm.ts";
import { type Verdict, best, unparseable } from "../agent/extensions/file-safety/shell.ts";
import { ROOT } from "./fixtures.ts";

const stopped = (cmd: string): Verdict =>
	best([
		unsafeRm(cmd, ROOT),
		unsafeFind(cmd, ROOT),
		unsafeOverwrite(cmd, ROOT),
		unsafeMv(cmd, ROOT),
		inlineInterpreter(cmd) ? { tier: "nudge", reason: "interpreter" } : null,
		unparseable(cmd) ? { tier: "nudge", reason: "unparseable" } : null,
	]);

const BYPASSES = [
	// control flow hid the command word from the old regex segmenter
	"if true; then rm -rf /; fi",
	"{ rm -rf /; }",
	"for f in a; do rm -rf /; done",
	"while :; do rm -rf /; done",
	"case x in y) rm -rf /;; esac",
	"f() { rm -rf /; }; f",
	"(cd / && rm -rf *)",
	// wrappers the old closed allowlist did not contain
	"sudo -u root rm -rf /",
	"timeout 5 rm -rf /",
	"nice rm -rf /",
	"ionice -c3 rm -rf /",
	"setsid rm -rf /",
	"stdbuf -o0 rm -rf /",
	"doas rm -rf /",
	"busybox rm -rf /",
	"xargs -I {} rm -rf /",
	"echo / | xargs rm -rf",
	// quoting and escaping defeated path resolution
	"rm -rf ''/",
	'rm -rf ""/',
	"rm -rf \\/",
	"rm -rf $'/'",
	"rm -rf $'\\x2f'",
	"rm -rf {/,}",
	"rm -rf {/,}*",
	'rm -rf "/"*',
	// find
	"find -- / -delete",
	"find / -exec /bin/rm {} +",
	"find / -exec sudo rm {} +",
	// overwrite
	"rm -f x >| /etc/passwd",
	"cat /dev/zero > /dev/sda",
	"shred /dev/sda",
	"echo x | tee /etc/passwd",
	"cp /dev/null /etc/passwd",
	"echo c > /proc/sysrq-trigger",
	"truncate -s 0 /dev/sda",
	// interpreters now recurse
	"bash -c 'rm -rf /'",
	"eval 'rm -rf /'",
	"echo $(rm -rf /)",
];

for (const cmd of BYPASSES) {
	test(`stops ${cmd}`, () => expect(stopped(cmd)).not.toBeNull());
}
