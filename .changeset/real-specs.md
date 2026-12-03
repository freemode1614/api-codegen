---
"@moccona/apicodegen": patch
---

Fix generation failures exposed by real-world specs: null enum members, empty
enum names, enum key collisions (`+1` / `-1`), `*/` inside JSDoc, keyword and
shadowed parameter names, enums declared only in response bodies, and schema
types named `Blob`. Adds a gated `pnpm verify:specs` matrix that generates and
type-checks Petstore 3.1, GitHub REST, and a FastAPI export.
