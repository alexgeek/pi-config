# pi container — design constraints

Repo holds a containerised `pi` plus the guard-rail extensions in `agent/extensions/`.
These constraints are decisions already made. Do not relitigate them; build to them.

## Guard rails must not assume the container

The container is a *deployment* of pi, not the safety mechanism. The same extensions
must be loadable on the host, or in any other sandbox, and still do their job.

- Never hardcode `/workspace` or any other mount path. Derive the tree root from
  `ctx.cwd` at call time.
- Never rely on "it's only a container, the blast radius is small". Assume the
  process can reach the user's real home directory.

## Safe as possible, without getting in the way

False positives are a real cost — a guard rail that blocks routine work gets disabled,
and then protects nothing. Ordinary in-tree operations (`rm -rf ./build`,
`rm -rf node_modules`, `cd sub && rm -rf ./dist`) must pass untouched. When a rule
cannot distinguish safe from unsafe, prefer narrowing the rule over broadening the block.

## Shell-agnostic

pi resolves `/bin/bash`, then `bash` on PATH, then **falls back to `sh`**
(`dist/utils/shell.js`, `getShellConfig`). The container image has bash 5.2.15 and a
dash `/bin/sh`. Rules must hold for both — no assuming bash-only syntax is present or
absent. Commands always run non-interactively (`bash -c`), so history expansion (`!!`)
is off; do not depend on that for safety, only for triage.

## Cover the whole destructive surface, one concern per file

`rm` is not the only way to destroy a tree. `find -delete`, `shred`, `truncate`, `dd`,
`mv`, and shell redirection all qualify. Split these into separate files under
`agent/extensions/` rather than growing one predicate, and keep each file's rules
independently testable.

## Parse, do not pattern-match

Commands are parsed with `unbash`, never matched with regexes over shell text. A regex
cannot see quoting, control flow, or the boundary between an operand and a redirect
target — that is what made `if true; then rm -rf /; fi` and `rm -rf ''/` slip through
while `rm -f a.txt > /dev/null` was wrongly blocked.

Consequences that are now load-bearing:

- **Walk generically, never by field name.** `scan()` descends into every child of every
  node, including prototype getters (`parts`, `expression`, `initialize`/`test`/`update`),
  rather than naming the fields it expects. An earlier version enumerated fields and missed
  assignments, `[[ ]]`, `(( ))`, `${x:-...}` and redirects on compound commands — the same
  allowlist mistake as the regex it replaced, one level up. Anything upstream adds is walked
  by default rather than skipped by default.
- **No wrapper allowlist.** Every word of a command is also a candidate command name, so
  `sudo -u root rm`, `timeout 5 rm` and any future wrapper are reached without a list to
  fall behind.
- **Shell interpreters are recursed into, not nudged.** `scan()` parses the script inside
  `bash -c '...'`, so the normal rules judge it and `bash -c 'rm -rf /'` denies. Recursion
  lives in `scan`, not in one rule, so every rule inherits the reach.
- **Heredoc bodies are text.** Walk `Redirect.body` (populated only for unquoted heredocs);
  never parse `Redirect.content`. That is what stops a commit message containing
  `rm -rf /` from being read as a command.

Escalation still handles what parsing genuinely cannot reach: non-shell interpreters
(`python -c`), shell scripts assembled at runtime (`bash -c "$SCRIPT"`), and any operand
containing an expansion. All of those surface as `operand()` returning null, which is the
single place the nudge tier is decided.

## Testing

Every rule file has a matching test in `test/`. Tests must live outside
`agent/extensions/` — pi auto-discovers and executes every `.ts` in that directory,
so a test file there crashes startup.

## Tiers and the PI_FILE_SAFETY setting

Rules return `{tier, reason}`. `index.ts` takes the highest-ranked verdict across all rules
(`deny` > `nudge` > `confirm`) and applies the mode.

- `deny` — never confirmable. Resolves to the tree root, the filesystem root, bare `~`, or
  an unfiltered `*` directly in either.
- `nudge` — the command can't be inspected as written (shell expansion, inline interpreter).
  Blocked with a hint asking the model to re-express it; the rewritten form is then judged
  normally. Capped per session, after which it falls through to `confirm`.
- `confirm` — literal, specific, outside the tree. The user may approve it.

`PI_FILE_SAFETY` = `strict` (confirm becomes deny) | `normal` (default) | `off` (all rules
skipped, including deny). An invalid value falls back to `normal`, never `off`. Headless
always blocks the confirm tier — there is no UI to ask with.

Precedence note: `nudge` outranks `confirm` deliberately. Asking a human to approve a command
still containing an unresolved variable is a weak confirmation; re-express first, then judge.

## The parser dependency

`agent/extensions/file-safety/` is its own package. `unbash` installs into
`agent/extensions/file-safety/node_modules/`, which is the first resolution hop both for
`bun test` on the host and for pi's jiti loader in the container (`./agent` is mounted at
`/config`, so one host-side install serves both). It is deliberately not hoisted to the
repo root — the root `node_modules` is not mounted into the container.

`bun install` at the repo root runs `postinstall`, which installs it. The image also carries
a fallback copy at `/node_modules` — the last resolution hop — so a fresh clone that never
ran an install still gets a pi with working guard rails rather than one silently running
without them. A missing parser means the extension does not load **at all**, which is why
the fallback exists and why `test/deps.test.ts` fails loudly on the host.
