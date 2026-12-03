---
"@moccona/apicodegen": minor
---

Add per-request control to generated functions.

- Every generated function accepts an optional trailing `options` argument,
  typed as `RequestOptions = { signal?, headers?, timeout? }`.
- `headers` are merged over generated headers, so callers can override or add
  request headers without changing the generated code.
- `fetch` combines `signal` and `timeout` with `AbortSignal.any`;
  `axios` maps them to its native `signal` and `timeout` config. No runtime
  dependency is added.
- Existing positional arguments are unchanged; the new argument is optional and
  trailing.
