---
"@moccona/apicodegen": minor
---

Model every declared response status code instead of only the first one.

- Function return values still use the first 2xx response (falling back to
  the first declared code), so existing call sites keep working.
- Operations with more than one status code, or no 2xx at all, also get an
  exported `XxxResponses` type map (`{ "200": Pet; "404": Error }`) for
  callers and for the upcoming v0.3 error contract.

Fourth slice of v0.2.0 (spec fidelity).
