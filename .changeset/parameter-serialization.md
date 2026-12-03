---
"@moccona/apicodegen": minor
---

Parameter serialization fixes:

- Path parameters are URL-encoded instead of interpolated raw.
- Optional query parameters are omitted when `undefined`/`null`; they no
  longer leak the string `"undefined"` into the URL.
- Array query parameters honour `explode` (repeated keys vs. joined) and
  the `form` / `spaceDelimited` / `pipeDelimited` styles. Swagger 2.0
  `collectionFormat` maps onto the same behaviour.
- Cookie parameters are emitted as a single `Cookie` header for both the
  `fetch` and `axios` adaptors instead of being dropped.

`deepObject` query serialization is still unsupported.

Third slice of v0.2.0 (spec fidelity).
