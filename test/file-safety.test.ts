import assert from "node:assert";
import { unsafeRm } from "../agent/extensions/file-safety.ts";

const blocked = [
	"rm -rf /",
	"rm -rf /*",
	"rm -rf $DIR/",
	'rm -rf "$DIR"/',
	"rm -rf ${DIR}/sub",
	"rm -rf $(find . -name x)",
	"rm -rf /workspace",
	"rm -rf /config",
	"cd /tmp && rm -rf /etc",
	"sudo rm -rf /usr",
	"rm --no-preserve-root -rf .",
	"echo hi; rm -rf `pwd`",
	// tightened: escaping cd, wholesale targets, xargs
	"cd / && rm -rf *",
	"cd /etc; rm -rf conf.d",
	"cd .. && rm -rf build",
	"cd $HOME && rm -rf junk",
	"cd /tmp && rm -rf scratch",
	"cd && rm -rf junk",
	"cd ~ && rm -rf stuff",
	"rm -rf *",
	"rm -rf .",
	"rm -rf ..",
	"rm -rf ~",
	"rm -rf ~/projects",
	"rm -rf ../sibling",
	"rm -rf './*'",
	"find . -name x | xargs rm -rf /",
	// disguised rm
	"\\rm -rf /",
	"/bin/rm -rf /",
	'"rm" -rf /',
	"env rm -rf /",
	"FOO=1 rm -rf /",
	"rm -rf \\\n/",
	// traversal out of the tree
	"rm -rf ./..",
	"rm -rf x/../..",
	"rm -rf a/b/../../../..",
];
const allowed = [
	"rm -rf node_modules",
	"rm -rf ./dist",
	"rm -f package-lock.json",
	"ls -la /",
	"grep -r 'rm -rf /' docs/",   // mentioned, not at command position
	"npm run rm-stale",
	"cd src && rm -rf ./build",
	"cd /workspace/x && rm -rf ./build",
	"cd /workspace && rm -rf ./dist",
	"cd packages/app && rm -rf node_modules",
	"rm -rf *.log",
	"rm -rf ./dist",
	"rm -rf build/cache",
];

for (const c of blocked) assert(unsafeRm(c), `should block: ${c}`);
for (const c of allowed) assert(!unsafeRm(c), `should allow: ${c} (got: ${unsafeRm(c)})`);
console.log(`ok — ${blocked.length} blocked, ${allowed.length} allowed`);
