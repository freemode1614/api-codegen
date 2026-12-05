---
"@moccona/apicodegen": minor
---

Add tag and path filters: `--include-tags`, `--exclude-tags`,
`--include-paths`, and `--exclude-paths` (comma-separated on the CLI, string
arrays in config). Paths match by prefix; include runs before exclude. The Vite
plugin accepts the same fields.
