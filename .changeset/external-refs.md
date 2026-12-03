---
"@moccona/apicodegen": minor
---

Resolve external `$ref`s across files and remote URLs.

- External refs are loaded with the same transport and request options as the
  main document (filesystem or HTTP), then copied into the root document and
  rewritten to local `$ref`s.
- Ref fragments targeting `schemas`, `parameters`, `responses` or
  `requestBodies` are placed in the matching component section; anything else
  defaults to `schemas`.
- Cycles keep working because each target is registered before its children
  are walked.
- Names that collide with the root document or another external target get a
  numeric suffix, so existing types are never overwritten.
