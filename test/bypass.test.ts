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

// Round 2: found by adversarial review of the AST walker. The first version enumerated
// AST fields and missed every one of these — assignments, [[ ]], (( )), ${x:-...},
// redirects on compound commands, unresolved paths inside exempt prefixes, the depth cap.
const WALKER_BYPASSES: [string, string][] = [
	["X=$(rm -rf /)", "deny"],
	["FOO=$(rm -rf /) ls", "deny"],
	["X=`rm -rf /`", "deny"],
	["A=( $(rm -rf /) )", "deny"],
	["[[ -n $(rm -rf /) ]]", "deny"],
	["(( $(rm -rf /) ))", "deny"],
	["case x in $(rm -rf /)) :;; esac", "deny"],
	["for ((i=0;i<$(rm -rf /);i++)); do :; done", "deny"],
	["if [[ -n $(rm -rf /) ]]; then :; fi", "deny"],
	["{ echo x; } > /dev/sda", "deny"],
	["for i in 1; do echo x; done > /etc/passwd", "confirm"],
	["if true; then echo x; fi > /etc/passwd", "confirm"],
	["( echo x ) > /etc/passwd", "confirm"],
	["case x in *) echo y;; esac > /etc/passwd", "confirm"],
	["{ :; } < <(rm -rf /)", "deny"],
	["( : ) > \"$(rm -rf /)\"", "deny"],
	["echo ${X:-$(rm -rf /)}", "deny"],
	["echo $(( $(rm -rf /) ))", "deny"],
	["echo x > /tmp/../etc/passwd", "confirm"],
	["echo x >| /tmp/../etc/passwd", "confirm"],
	["echo x | tee /tmp/../etc/passwd", "confirm"],
	["cp evil /tmp/../etc/passwd", "confirm"],
	["shred /tmp/../etc/shadow", "confirm"],
	["truncate -s 0 /dev/../etc/passwd", "confirm"],
	["dd if=/dev/zero of=/tmp/../dev/sda", "deny"],
	["dd if=/dev/zero of=/dev/./sda", "deny"],
	["echo $(echo $(echo $(echo $(echo $(echo $(rm -rf /))))))", "nudge"],
	["su -c 'rm -rf /'", "deny"],
	["su root -c 'rm -rf /'", "deny"],
	["watch -n1 'rm -rf /'", "deny"],
	["script -q -c 'rm -rf /' /dev/null", "deny"],
	["echo x >& /etc/passwd", "confirm"],
	["cp -t /etc a b", "confirm"],
	["trap 'rm -rf /' EXIT", "deny"],
	["find / -exec cp /dev/null {} ;", "deny"],
	["find / -exec tee {} +", "deny"],
];
for (const [cmd, tier] of WALKER_BYPASSES) {
	test(`stops ${cmd} as ${tier}`, () => expect(stopped(cmd)?.tier).toBe(tier));
}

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
