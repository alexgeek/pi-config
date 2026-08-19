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

## Interpreters (eval, bash -c, python -c) are handled by escalation, not pattern matching

No regex over command text can inspect what an interpreter will do with an inline
script. Do not try. Instead:

1. Ask the model to re-express the command without the interpreter, then check the
   rewritten form against the normal rules.
2. If it genuinely needs the interpreter, warn the user and ask them to confirm
   before running.

## Testing

Every rule file has a matching test in `test/`. Tests must live outside
`agent/extensions/` — pi auto-discovers and executes every `.ts` in that directory,
so a test file there crashes startup.
