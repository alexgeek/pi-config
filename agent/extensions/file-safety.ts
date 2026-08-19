/**
 * Blocks rm commands that could escape the working tree.
 *
 * All rules are hard blocks with no confirmation tier — headless mode has no UI
 * to confirm with, and that is the mode most likely to run unattended.
 *
 *   1. absolute-path target        -> /workspace and /config are host mounts
 *   2. $ or backtick in args       -> unresolvable; an empty var is `rm -rf /`
 *   3. wholesale target or .. traversal -> escapes or wipes the tree wholesale
 *   4. rm preceded by an escaping cd (absolute, .., ~, or $) in the same command
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isToolCallEventType } from "@earendil-works/pi-coding-agent";

// rm reached via env assignments, wrappers, a path, quotes, or a leading backslash
const PREFIX = String.raw`(?:\w+=\S*\s+|(?:sudo|env|nohup|time|command|xargs)\s+(?:-\S+\s+)*)*`;
const RM_NAME = String.raw`\\?["']?(?:[\w./-]*/)?rm["']?`;
const RM_CALL = new RegExp(String.raw`(?:^|[;&|(\n])\s*${PREFIX}${RM_NAME}\s+([^;&|)\n]*)`, "g");
const TRAVERSAL = /(^|\/)\.\.(\/|$)/;
const CD_CALL = /(?:^|[;&|(\n])\s*cd\b([^;&|)\n]*)/g;
// The container always mounts the host working dir here (see compose.yaml).
const ROOT = "/workspace";
const WHOLESALE = new Set(["*", ".", "./", "./*", "..", "../", "~", "~/", "/"]);

const unquote = (t: string) => t.replace(/^["']|["']$/g, "");

/** True if any cd in the command leaves the working tree, making a later relative rm unsafe. */
function cdEscapes(command: string): boolean {
	for (const [, raw] of command.matchAll(CD_CALL)) {
		const t = unquote(raw.trim().replace(/^(?:-\S+\s+)*/, ""));
		if (!t) return true; // bare `cd` goes home
		if (/[$`~]/.test(t) || t.includes("..")) return true;
		if (t.startsWith("/") && t !== ROOT && !t.startsWith(`${ROOT}/`)) return true;
	}
	return false;
}

export function unsafeRm(input: string): string | null {
	const command = input.replace(/\\\n/g, " "); // join line continuations before matching
	for (const [, args] of command.matchAll(RM_CALL)) {
		if (/[$`]/.test(args)) return "rm with shell expansion: if it expands to empty this deletes /";
		if (/--no-preserve-root/.test(args)) return "rm --no-preserve-root";
		if (cdEscapes(command)) return "rm in a command that cd's outside the working tree";
		for (const raw of args.match(/(?:"[^"]*"|'[^']*'|\S)+/g) ?? []) {
			if (raw.startsWith("-")) continue;
			const tok = unquote(raw);
			if (tok.startsWith("/")) return `rm targets an absolute path: ${tok}`;
			if (tok.startsWith("~")) return `rm targets outside the tree: ${tok}`;
			if (TRAVERSAL.test(tok)) return `rm target traverses out of the tree: ${tok}`;
			if (WHOLESALE.has(tok)) return `rm targets an entire tree: ${tok}`;
		}
	}
	return null;
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", async (event) => {
		if (!isToolCallEventType("bash", event)) return;
		const reason = unsafeRm(event.input.command);
		if (reason) return { block: true, reason: `Blocked by file-safety: ${reason}`, terminate: true };
	});
}
