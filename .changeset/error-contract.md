---
"@moccona/apicodegen": minor
---

Add an opt-in error contract for generated clients.

- `errorMode: 'throw'` rejects with an `Error` carrying `status` and the raw
  response `body` (fetch). Axios already rejects on non-2xx by default.
- `errorMode: 'result'` resolves a discriminated union:
  `{ ok: true, status, data } | { ok: false, status, error }`.
- Configure with `--error-mode`, `errorMode` in the config file, the Vite
  plugin option, or `APICODEGEN_ERROR_MODE`.
- The default is unchanged: fetch returns the response as-is and axios
  rejects on non-2xx, so existing callers are unaffected.

First slice of v0.3.0 (client quality).
