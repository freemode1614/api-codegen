---
"@moccona/apicodegen": patch
---

Fix two CLI flags. `--typecheck` now actually runs the type check (commander exposed it as `typecheck`, so the option was silently ignored). An explicit empty `--baseURL ""` now disables server-URL inference, leaving generated paths relative for a caller-owned HTTP client.
