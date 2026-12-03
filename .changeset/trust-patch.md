---
"@moccona/apicodegen": patch
---

Trust patch:

- TLS certificates are now verified by default when fetching remote specs.
  Set `requestOptions.insecure: true` to opt out for trusted self-signed hosts.
- `Generator.write` creates missing parent directories and throws
  `ApicodegenError` (`E_GENERATION_FAILED`) on write failure instead of
  logging to `console.error` and continuing.
- The CLI no longer overrides a config-file `adaptor` with the default
  `fetch` value when `--adaptor` is omitted.
- `--config <path>` is honoured again; it was previously parsed but never
  passed to the config loader.
- README claims now match the implementation for YAML, cookie parameters,
  OpenAPI 3.1 coverage, and the test badge.
