# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `./run setup` — `npm install` and link `hammerspoon.d.ts` from the installed Hammerspoon 2 app (needed by `./run check`).
- `./run test` — `node --test` over `test/`. `node --test test/geometry.test.js` runs one file.
- `./run check` — `tsc` type check of the Spoon and the tests against `hammerspoon.d.ts`.

There is no CI; correctness rests on the tests and the type check.

## Architecture

A Hammerspoon 2 Spoon in plain JavaScript (`// @ts-check`, no build step). Modules under `Grid.spoon2/lib/` that have no `hs.*` calls are unit-tested with `node --test`; `init.js` and the hs.* glue are tested under a stub `hs`.

## Conventions

- Tests live in `test/`, named `<module>.test.js`, and `require` the modules from `Grid.spoon2/`. `tsconfig.test.json` includes `hammerspoon.d.ts` with `skipLibCheck`, because it and `@types/node` both declare `console`.
- Check every `hs.*` API against `hammerspoon.d.ts`; Hammerspoon 2's API is not Hammerspoon 1's.
- The `./run` script is the convention used across hatlabs/mairas repos: bash dispatcher, `#@ Description` / `#@ Category:` docstrings, awk-based help auto-generation. Match this style when adding commands.
