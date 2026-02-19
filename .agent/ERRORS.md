# Incident Log

## Incident 1: Duplicate Command Registration

**Date:** 2026-02-17
**Symptoms:** `Error: cannot add command 'config' as already have command 'config'` when running the CLI.
**Root Cause:** The `config` command was defined twice using `program.command('config')` in `src/cli.ts` instead of chaining subcommands onto a single
command instance.
**Resolution:** Refactored `src/cli.ts` to define the `config` command once and attach subcommands correctly.

---

## Incident 2: Permission Denied for 'pistachio' command

**Date:** 2026-02-18
**Symptoms:** Running `pistachio` in the shell results in `zsh: permission denied: pistachio`.
**Root Cause:** The build output `dist/cli.js` is not marked as an executable file. `tsc` does not preserve or set the executable bit during
compilation.
**Resolution:** Updated `package.json` build script to include `chmod +x dist/cli.js` and manually updated the file permissions.

---

## Incident 3: Vitest failure picking up 'dist/' files

**Date:** 2026-02-18
**Symptoms:** Running `npm test` fails with `Error: Vitest cannot be imported in a CommonJS module using require()` for files in `dist/`.
**Root Cause:** Vitest defaults to scanning the entire project and finds the compiled `.js` files in `dist/`. These are CommonJS and cause import
mismatches with ESM-oriented Vitest.
**Resolution:** Updated `package.json` test script to explicitly target `src/` (`vitest run src`).

---

## Incident 4: 'renderer o does not exist' error in marked

**Date:** 2026-02-18
**Symptoms:** Running `pistachio` fails with `Error: renderer 'o' does not exist`.
**Root Cause:** `marked` v15 has strict validation for the `renderer` object in `marked.use()`. `TerminalRenderer` (from `marked-terminal`) contains
non-renderer properties like `o` (minified options), which triggers this validation error.
**Resolution:** Replaced `marked.use()` with `marked.setOptions()` for the terminal renderer configuration, as `setOptions` is less strict and
compatible with `marked-terminal` v7.
