/** Inline scripts an interpreter will execute — uninspectable by any rule over command text. */
import { segments } from "./shell.ts";

const SHELLS = /^(bash|sh|zsh|dash|ksh)$/;
const LANGS = /^(python|python3|node|perl|ruby|php)$/;

/** Interpreter name if the command runs an inline script, else null. Script files are not escalated. */
export function inlineInterpreter(command: string): string | null {
	for (const seg of segments(command)) {
		if (seg.name === "eval") return "eval";
		if (SHELLS.test(seg.name) && /(^|\s)-[a-zA-Z]*c(\s|$)/.test(seg.args)) return seg.name;
		if (LANGS.test(seg.name) && /(^|\s)(-[a-zA-Z]*[ce]|--eval)(\s|$)/.test(seg.args)) return seg.name;
	}
	return null;
}
