---
"@moccona/apicodegen": minor
---

Add tag-based multi-file output.

- `splitBy: 'tag'` (CLI `--split-by tag`, env `APICODEGEN_SPLIT_BY`) writes
  `index.ts`, `types.ts`, one file per first operation tag, and `default.ts`
  for untagged operations. `output` is treated as a directory.
- Shared enums, schema aliases, `RequestOptions` and `AuthOptions` live in
  `types.ts`; tag files import them and export only their functions.
- `index.ts` re-exports the shared types and every tag file, so existing
  `import { ... } from './api'` call sites keep working.
- The Vite plugin writes the same files next to its `output` path and skips
  the single-file cache in split mode.
