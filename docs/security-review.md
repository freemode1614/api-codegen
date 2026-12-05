# Security review (v1.0)

Scope: fetching specs and external `$ref`s, filesystem reads/writes, and
generated output. Reviewed 2026-12.

## TLS

- Remote specs and remote `$ref`s use undici with certificate verification on
  by default. `requestOptions.insecure: true` is an explicit opt-out and is
  documented as such.
- Remote refs reuse the root spec's `requestOptions`, so the insecure choice
  cannot be widened silently per ref.

## Local files and SSRF

- Local root specs may reference other local files and remote URLs, which is
  required for real-world split specs.
- A *remote* root spec may only reference `http(s)` URLs. A `$ref` such as
  `file:///etc/passwd` is rejected before any file is read
  (`Base.bundleExternalRefs`; covered by `__tests__/external-refs.test.ts`).
- External documents are kept in a URL-keyed map, and targets are registered
  before their children are walked, so cycles terminate.

## Output paths

- The output path is supplied by the user (CLI/config) and written as given;
  the generator does not derive write paths from spec content.
- `splitBy: 'tag'` file stems are sanitized to `[a-z0-9-]` and reserved names
  (`index`, `types`) are deduplicated, so a tag cannot escape the output
  directory or overwrite the entry point.
- Write failures are surfaced as `ApicodegenError`; the generator does not
  swallow them.

## Generated code

- Inputs are treated as untrusted text: identifiers pass through
  `Base.normalize`/`toIdentifier`, JSDoc terminators are escaped, and enum keys
  are quoted and deduplicated.
- Generated clients declare no runtime dependency on this package; `fetch` and
  `AbortSignal` come from the user's runtime.

## Accepted limits

- A remote document can still cause many unique fetches (large fan-out). There
  is no per-run URL or byte budget; callers fetching untrusted specs should set
  a request timeout via `requestOptions`.
