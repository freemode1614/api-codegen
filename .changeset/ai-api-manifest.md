---
'@moccona/apicodegen': minor
---

Add `--manifest <file>` to write stable operation metadata (`operationId`,
method, path, tags, parameters, request/response types, security, baseURL) for
agents and tooling. The manifest also includes named schemas as JSON Schema
fragments and named enums. `--check` compares the manifest without writing it.
