/** The script must be sourceable from both bash and zsh — the repo-resolution branch differs. */
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";

const REPO = `${import.meta.dir}/..`;
const SCRIPT = `${REPO}/shell/pi.sh`;

const source = (sh: string, probe: string) =>
	spawnSync(sh, ["-c", `. "${SCRIPT}" && ${probe}`], { encoding: "utf-8", cwd: "/tmp" });

for (const sh of ["bash", "zsh"]) {
	test(`${sh}: sources cleanly and resolves the repo`, () => {
		const r = source(sh, 'echo "$_PI_REPO"');
		expect(r.stderr.trim()).toBe("");
		expect(r.status).toBe(0);
		// realpath both sides: import.meta.dir may differ from $PWD by symlinks (/tmp -> /private/tmp).
		expect(spawnSync("realpath", [r.stdout.trim()], { encoding: "utf-8" }).stdout.trim()).toBe(
			spawnSync("realpath", [REPO], { encoding: "utf-8" }).stdout.trim(),
		);
	});

	test(`${sh}: spi is a function, so it forwards arguments`, () => {
		expect(source(sh, "type spi").stdout).toMatch(/function/);
	});
}
