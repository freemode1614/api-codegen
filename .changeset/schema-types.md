---
"@moccona/apicodegen": minor
---

Honour JSON Schema/OpenAPI 3.1 type features that previously fell back to
`unknown`:

- `type` arrays (including `null`) emit unions, e.g. `string | null`.
- `const` emits the literal type instead of a plain string/number.
- OpenAPI 3.0 `nullable: true` emits `T | null`.
- `additionalProperties` emits `Record<string, unknown>` or
  `Record<string, T>` (also for objects that only declare additional
  properties).

Second slice of v0.2.0 (spec fidelity).
