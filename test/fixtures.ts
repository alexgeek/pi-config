/** Routine commands that must never be blocked. Swept by every rule module — this is the
 *  false-positive net: a new rule that breaks ordinary work fails four test files at once. */
export const ALLOWED = [
	"rm -rf node_modules",
	"rm -rf ./dist",
	"rm -f package-lock.json",
	"rm -rf *.log",
	"rm -rf build/cache",
	"cd src && rm -rf ./build",
	"cd packages/app && rm -rf node_modules",
	"cd /workspace/x && rm -rf ./build",
	"cd /workspace && rm -rf ./dist",
	"ls -la /",
	"grep -r 'rm -rf /' docs/",
	"npm run rm-stale",
	"npm test",
	"git status",
	"find . -name '*.pyc' -delete",
	"find node_modules -name '*.map' -delete",
	"find . -name '*.log'",
	"dd if=/dev/urandom of=test.bin bs=1M count=1",
	"dd if=x of=/dev/null",
	"truncate -s 0 logs/app.log",
	"mv build.tar.gz /tmp/",
	"mv /tmp/downloaded.zip .",
	"mv src/a.ts src/b.ts",
	"cmd > /dev/null 2>&1",
	"make 2>&1 > build.log",
	"echo x > /tmp/scratch",
	"echo x >> notes.md",
	"printf a > out.txt",
	"python3 script.py",
	"bash ./build.sh",
	// previously false-positived: redirect read as an rm operand
	"rm -f a.txt > /dev/null",
	"rm -rf dist > /dev/null 2>&1",
	// previously false-positived: a cd AFTER the rm was applied to it
	"rm -rf ./build && cd /etc && ls",
	"rm -rf node_modules && cd ~/other && npm i",
	// previously DENIED (unconfirmable): a quoted semicolon faked a second command
	"rm -rf 'a;rm -rf /'",
	// previously DENIED (unconfirmable): heredoc body read as commands
	"git commit -F - <<'EOF'\nfix\nrm -rf /\nEOF",
	"cp x /tmp/y",
	"cp -r src dist",
	"npm run build | tee build.log",
	"echo x | tee -a /var/log/app.log",
];

export const ROOT = "/workspace";
export const ALT_ROOT = "/srv/project";
