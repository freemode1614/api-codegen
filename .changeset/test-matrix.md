---
"@moccona/apicodegen": patch
---

Trim parameter/request-body descriptions before writing JSDoc, so YAML block
scalars no longer leak trailing blank lines. Adds coverage that every
`api-docs` YAML fixture generates and that parameter-heavy generated code
passes `tsc --noEmit`.
