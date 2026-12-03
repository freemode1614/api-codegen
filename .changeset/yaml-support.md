---
"@moccona/apicodegen": minor
---

Support YAML OpenAPI specs (local files and remote URLs) next to JSON.
Parsing goes through one shared JSON-first/YAML-fallback path, so
`E_SPEC_PARSE_FAILED` keeps its location and suggestions.

This is the first slice of v0.2.0 (spec fidelity). The `yaml` package is
only used by the generator; generated clients stay dependency-free.
