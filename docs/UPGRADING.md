# Upgrading from 0.1.x to 1.0

1.0 keeps the public export surface unchanged: no import was removed or renamed.
Regenerating the client can still change behaviour and types, so review the
diff before committing it.

## Rollback switches

| Change | What to do |
| --- | --- |
| Auto base URL now uses the spec's server | Set `baseURL: ''` (CLI `--baseURL ""`) to keep paths relative and let your HTTP client own the origin. |
| TLS certificates are verified by default | Pass `--insecure` or `requestOptions.insecure: true` for a trusted self-signed host. |
| Generated types are stricter | Fix the call sites; there is no switch. `nullable`, `type` arrays, `const`, `additionalProperties`, `readOnly`/`writeOnly` and discriminator mappings now emit the accurate type. |

## Behaviour changes to review

- `path` parameters are URL-encoded, optional query values are omitted instead
  of sending `"undefined"`, and array query parameters follow `explode` /
  `style` (`collectionFormat` for Swagger 2.0).
- Cookie parameters and cookie API keys are sent as a `Cookie` header.
- All-text `multipart/form-data` bodies use `FormData`; urlencoded arrays are
  repeated keys and objects are JSON-encoded.
- Generated functions gained trailing optional `auth?` and `options?`
  arguments. Existing positional calls keep working.
- Request bodies use `XxxInput` and responses use `XxxOutput` when
  `readOnly` / `writeOnly` properties exist. The original `Xxx` type remains
  exported.
- A remote spec may only reference `http(s)` URLs. A `$ref` such as
  `file:///etc/passwd` is rejected.
- CLI fixes that may surface previously ignored configuration: `--config` is
  honoured, a config-file `adaptor` is no longer overridden by the default
  `fetch`, and `--typecheck` actually runs.

## Not breaking

- Default error handling is unchanged: fetch returns the `Response`, axios
  rejects on non-2xx.
- `errorMode`, `--check`, `--split-by tag`, filters, YAML and spec-fetch flags
  are opt-in.
- Minimum Node.js is `>=22.18` (lowered from 24).
