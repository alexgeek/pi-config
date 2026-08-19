/**
 * Guard rails against commands that destroy the working tree or escape it.
 *
 * Three tiers. `deny` is never confirmable; `nudge` asks the model to re-express an
 * uninspectable command so the normal rules can judge it; `confirm` asks the user.
 * PI_FILE_SAFETY = strict | normal (default) | off.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isToolCallEventType } from "@earendil-works/pi-coding-agent";
import { unsafeFind } from "./find.ts";
import { inlineInterpreter } from "./interpreter.ts";
import { unsafeMv } from "./mv.ts";
import { unsafeOverwrite } from "./overwrite.ts";
import { unsafeRm } from "./rm.ts";
import { type Verdict, best, decide, readMode, unparseable } from "./shell.ts";

const RULES = [unsafeRm, unsafeFind, unsafeOverwrite, unsafeMv];

const REWRITE_HINT =
	"This command can't be inspected by the safety rules as written. Re-run it using literal " +
	"paths instead of variables or command substitution, or move an inline script into a file. " +
	"If it genuinely needs this form, run it again unchanged and you will be asked to confirm. Reason: ";

// Dedupe only, no cap: a cap could be exhausted by routine `python -c` one-liners, after
// which every later nudge degraded straight to confirm — the agent could weaken the control
// by using it. Re-submitting the same command still falls through to confirm.
const nudged = new Set<string>();
const shouldNudge = (cmd: string) => !nudged.has(cmd) && (nudged.add(cmd), true);

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", async (event, ctx) => {
		if (!isToolCallEventType("bash", event)) return;
		const mode = readMode();
		if (mode === "off") return;

		const cmd = event.input.command;
		const interp = inlineInterpreter(cmd);
		const verdict: Verdict = best([
			...RULES.map((rule) => rule(cmd, ctx.cwd)),
			interp ? { tier: "nudge", reason: `inline ${interp} script cannot be inspected` } : null,
			unparseable(cmd) ? { tier: "nudge", reason: "command could not be parsed" } : null,
		]);
		if (!verdict) return;

		// An exhausted nudge falls through to confirm rather than silently passing.
		const tier = verdict.tier === "nudge" && !shouldNudge(cmd) ? "confirm" : verdict.tier;
		if (tier === "nudge") return { block: true, reason: REWRITE_HINT + verdict.reason };
		if (decide(tier, mode, ctx.hasUI) === "block") {
			return { block: true, reason: `Blocked by file-safety: ${verdict.reason}` };
		}
		return (await ctx.ui.confirm("Allow this command?", cmd))
			? undefined
			: { block: true, reason: "Declined by user." };
	});
}
