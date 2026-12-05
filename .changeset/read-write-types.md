---
"@moccona/apicodegen": minor
---

Generate request/response schema variants from `readOnly` / `writeOnly`.
`XxxInput` omits read-only properties and is used for request bodies;
`XxxOutput` omits write-only properties and is used for response types. Nested
`$ref`s follow the variants. The original `Xxx` type is unchanged and remains
the fallback when a variant name is taken.
