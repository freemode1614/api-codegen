---
"@moccona/apicodegen": minor
---

Add spec-fetch CLI options: `--header "Key: Value"` (repeatable), `--timeout`
milliseconds (headers and body), and `--insecure` for self-signed endpoints.
They merge over `requestOptions` from config, with CLI values winning and
headers merged per key.
