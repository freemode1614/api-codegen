# @moccona/apicodegen

## 1.1.0

### Minor Changes

- 45557a6: Add `--agent-docs <file>` to write a Markdown reference for agents: base URL,
  adaptor, auth schemes, error mode, function naming and the operation table.
  `--check` compares the file without writing it.
- 41a15e6: Add `--manifest <file>` to write stable operation metadata (`operationId`,
  method, path, tags, parameters, request/response types, security, baseURL) for
  agents and tooling. The manifest also includes named schemas as JSON Schema
  fragments and named enums. `--check` compares the manifest without writing it.
- 87e5d75: Add `--json` for a stable, machine-readable report of generation, drift checks
  and errors, with no banner or ANSI output on stdout.
- 605efbc: Add `--tools <file>` to write one JSON Schema tool per operation for agents,
  OpenAI/Anthropic adapters or MCP. Tool inputs include parameters and an optional
  request `body`; named schemas are inlined and `--check` compares without writing.

## 1.0.0

### Major Changes

The runtime export surface is unchanged, but regenerated clients can differ and
a few CLI defaults now behave differently. Read
[Upgrading from 0.1.x](./docs/UPGRADING.md) before regenerating.

- 2ec227b: Prepare the 1.0 contract: document the public API and semver policy, freeze the
  runtime export surface with a snapshot test, add 2.0/3.0/3.1 real-spec
  contracts to CI, verify generated code on TypeScript 5.5, publish a performance
  baseline, and complete the security review. Remote documents can no longer
  reference local files via `$ref`.

### Minor Changes

- e01ee28: Infer `baseURL` from the spec when it is not configured: OpenAPI 3.x uses the
  first `servers` entry (variables filled from their defaults), and Swagger 2.0
  uses `schemes[0]://host + basePath`. An explicit `baseURL` still wins.
- 9a1acff: Add `--check`: generate to memory, compare with the output on disk, and exit
  non-zero when it is missing or out of date. Nothing is written, so CI can fail
  on drift. Also available as `check: true` in config and `APICODEGEN_CHECK=1`.
- 32946e7: Support `deepObject` query parameters: nested objects are serialized to
  `filter[a]=1&filter[b][c]=2` at any depth.
- 4df74e4: Generate real discriminated unions from `discriminator.mapping`.
  - When a schema has `oneOf` and a discriminator with `mapping`, each mapped
    member is emitted as an intersection with the discriminator literal, e.g.
    `Pet = (Cat & { petType: 'cat' }) | (Dog & { petType: 'dog' })`.
  - Members absent from the mapping keep their original type, and a missing
    `mapping` leaves the union unchanged.
  - Discriminator objects are parsed for OpenAPI 3.0 and 3.1; Swagger 2.0's
    string discriminator is read as the property name.

- ae97512: Add an opt-in error contract for generated clients.
  - `errorMode: 'throw'` rejects with an `Error` carrying `status` and the raw
    response `body` (fetch). Axios already rejects on non-2xx by default.
  - `errorMode: 'result'` resolves a discriminated union:
    `{ ok: true, status, data } | { ok: false, status, error }`.
  - Configure with `--error-mode`, `errorMode` in the config file, the Vite
    plugin option, or `APICODEGEN_ERROR_MODE`.
  - The default is unchanged: fetch returns the response as-is and axios
    rejects on non-2xx, so existing callers are unaffected.

- 980055f: Resolve external `$ref`s across files and remote URLs.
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

- b9ce312: Fix form bodies: a `multipart/form-data` request whose parts are all text now
  builds and sends `FormData`, and `application/x-www-form-urlencoded` arrays are
  expanded into repeated keys (form style) while objects stay JSON-encoded.
- 5aec26d: Add tag-based multi-file output.
  - `splitBy: 'tag'` (CLI `--split-by tag`, env `APICODEGEN_SPLIT_BY`) writes
    `index.ts`, `types.ts`, one file per first operation tag, and `default.ts`
    for untagged operations. `output` is treated as a directory.
  - Shared enums, schema aliases, `RequestOptions` and `AuthOptions` live in
    `types.ts`; tag files import them and export only their functions.
  - `index.ts` re-exports the shared types and every tag file, so existing
    `import { ... } from './api'` call sites keep working.
  - The Vite plugin writes the same files next to its `output` path and skips
    the single-file cache in split mode.

- 5b3411a: Model every declared response status code instead of only the first one.
  - Function return values still use the first 2xx response (falling back to
    the first declared code), so existing call sites keep working.
  - Operations with more than one status code, or no 2xx at all, also get an
    exported `XxxResponses` type map (`{ "200": Pet; "404": Error }`) for callers.

- 3945f54: Lower the minimum supported Node.js version to 22.18. Both `AbortSignal.any`
  and native TypeScript type stripping are available there, so generated clients
  and `apicodegen.config.ts` keep working. CI now runs lint, typecheck, tests and
  build on Node 22.18 as well as Node 24.
- 5b3411a: Parameter serialization fixes:
  - Path parameters are URL-encoded instead of interpolated raw.
  - Optional query parameters are omitted when `undefined`/`null`; they no
    longer leak the string `"undefined"` into the URL.
  - Array query parameters honour `explode` (repeated keys vs. joined) and
    the `form` / `spaceDelimited` / `pipeDelimited` styles. Swagger 2.0
    `collectionFormat` maps onto the same behaviour.
  - Cookie parameters are emitted as a single `Cookie` header for both the
    `fetch` and `axios` adaptors instead of being dropped.

  `deepObject` query serialization is still unsupported.

- 4d30c05: Generate request/response schema variants from `readOnly` / `writeOnly`.
  `XxxInput` omits read-only properties and is used for request bodies;
  `XxxOutput` omits write-only properties and is used for response types. Nested
  `$ref`s follow the variants. The original `Xxx` type is unchanged and remains
  the fallback when a variant name is taken.
- 5aec26d: Add per-request control to generated functions.
  - Every generated function accepts an optional trailing `options` argument,
    typed as `RequestOptions = { signal?, headers?, timeout? }`.
  - `headers` are merged over generated headers, so callers can override or add
    request headers without changing the generated code.
  - `fetch` combines `signal` and `timeout` with `AbortSignal.any`;
    `axios` maps them to its native `signal` and `timeout` config. No runtime
    dependency is added.
  - Existing positional arguments are unchanged; the new argument is optional and
    trailing.

- 1c741d1: Honour JSON Schema/OpenAPI 3.1 type features that previously fell back to
  `unknown`:
  - `type` arrays (including `null`) emit unions, e.g. `string | null`.
  - `const` emits the literal type instead of a plain string/number.
  - OpenAPI 3.0 `nullable: true` emits `T | null`.
  - `additionalProperties` emits `Record<string, unknown>` or
    `Record<string, T>` (also for objects that only declare additional
    properties).

- ca68cc4: Generate authentication from `securitySchemes` (OpenAPI 3.x) and
  `securityDefinitions` (Swagger 2.0).
  - Operations covered by document- or operation-level `security` gain an
    optional trailing `auth?: AuthOptions` argument.
  - `apiKey` credentials are injected into the configured header, query
    parameter or cookie.
  - `http` bearer, `oauth2` and `openIdConnect` become
    `Authorization: Bearer <token>`; `http` basic accepts
    `{ username, password }`.
  - Requirements are permissive: whichever credentials the caller provides are
    injected, and omitting `auth` sends the request unauthenticated.
  - Operations with `security: []` get no `auth` argument, so existing code
    keeps working.

- 3019851: Add spec-fetch CLI options: `--header "Key: Value"` (repeatable), `--timeout`
  milliseconds (headers and body), and `--insecure` for self-signed endpoints.
  They merge over `requestOptions` from config, with CLI values winning and
  headers merged per key.
- 74d5391: Add tag and path filters: `--include-tags`, `--exclude-tags`,
  `--include-paths`, and `--exclude-paths` (comma-separated on the CLI, string
  arrays in config). Paths match by prefix; include runs before exclude. The Vite
  plugin accepts the same fields.
- 835ef0a: Add v0.4 integration and DX improvements: Vite generation runs in
  `buildStart`, watches local specs in dev and triggers a full reload; the
  cache key includes the generator version. Config files can now be
  `apicodegen.config.ts`, define a multi-spec `specs` array, and are
  type-validated. The CLI gains `--typecheck`, and watch mode now produces an
  initial build before waiting.
- e184891: Support YAML OpenAPI specs (local files and remote URLs) next to JSON.
  Parsing goes through one shared JSON-first/YAML-fallback path, so
  `E_SPEC_PARSE_FAILED` keeps its location and suggestions.

The `yaml` package is
only used by the generator; generated clients stay dependency-free.

### Patch Changes

- d285ecd: Fix two CLI flags. `--typecheck` now actually runs the type check (commander exposed it as `typecheck`, so the option was silently ignored). An explicit empty `--baseURL ""` now disables server-URL inference, leaving generated paths relative for a caller-owned HTTP client.
- 9db55e5: Fix generation failures exposed by real-world specs: null enum members, empty
  enum names, enum key collisions (`+1` / `-1`), `*/` inside JSDoc, keyword and
  shadowed parameter names, enums declared only in response bodies, and schema
  types named `Blob`. Adds a gated `pnpm verify:specs` matrix that generates and
  type-checks Petstore 3.1, GitHub REST, and a FastAPI export.
- 92c1527: Fix optional multipart and urlencoded body fields being treated as required. They are now omitted when absent instead of sending `undefined`, and generated multipart code type-checks under `strict`. Also reject `--header` values with an empty key.
- 591407d: Trim parameter/request-body descriptions before writing JSDoc, so YAML block
  scalars no longer leak trailing blank lines. Adds coverage that every
  `api-docs` YAML fixture generates and that parameter-heavy generated code
  passes `tsc --noEmit`.
- 8be8018: Trust patch:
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

## 0.1.2

### Patch Changes

- 1f52f98: Align the public types with what the generator actually supports:
  - `MediaTypeObject.type` now accepts real media types
    (`multipart/form-data`, `application/x-www-form-urlencoded`, `application/xml`,
    ...) instead of only the five `MediaTypes` values. Known types keep their
    autocomplete.
  - `ParameterObject.in` is optional — a parameter without `in` has always been
    treated as a body parameter by the generator and the adapters.

- 1f52f98: Fix generated object types ignoring the schema `required` array. A property is
  now emitted as optional (`?`) unless it is listed in the parent schema's
  `required` array; previously every property of an object schema was emitted as
  required, so request bodies of specs that mark optional fields (e.g.
  FastAPI/Pydantic models, where `Optional[...] = None` fields are simply absent
  from `required`) failed to type-check at the call site. (#44)
- 4b1cc7a: Fix 10 known issues in v0.1.1:
  - **Local spec paths**: CLI and Vite plugin no longer wrap local paths in
    `file://`. Generated `Base.resolveSpecURL()` classifier routes local
    files through `readFile` and remote URLs through undici. (#1)
  - **Petstore 3.1 generation**: `application/x-www-form-urlencoded` and other
    media types now map to UpperCamelCase function-name suffixes
    (`FormUrlencoded`, `FormData`, `Json`, `Xml`, ...) instead of the
    previous illegal `X-www-form-urlencoded`. (#2)
  - **Content-Type headers**: `application/json`, `application/x-www-form-urlencoded`
    and other media types now emit an explicit `Content-Type` header. Fixes
    415 errors on real APIs. (#3)
  - **multipart/form-data bodies**: 3.x multipart bodies with file fields
    now correctly emit `FormData` instead of `JSON.stringify`. (#4)
  - **x-www-form-urlencoded bodies**: now built via `URLSearchParams`
    (with `if (req[k] != null)` guards) instead of `JSON.stringify`. (#5, #8)
  - **operationId**: function names use `operationId` when present (verified
    via end-to-end test). (#6)
  - **Response type**: untyped responses now emit `as unknown` (fetch) /
    `<unknown>` generic (axios) instead of implicit any. (#7)
  - **Vite plugin caching**: new `cache` option (default `true`) caches
    generated code at `node_modules/.cache/apicodegen/<hash>.json`; cache
    invalidates on spec mtime/content change. Remote specs are not cached.
    (#9)
  - **Vite peer dependency**: bumped from `^7` to `^7 || ^8` to silence
    install warnings on vite 8 projects. (#10)

## 0.1.1

### Patch Changes

- Fix axios SSE support to actually stream the response. Previously the generated `axios(url, init)` for `text/event-stream` endpoints relied on axios's default adapter, which would still try to parse the response body. The generated call now sets `adapter: 'fetch'` and `responseType: 'stream'` so `response.data` is a `ReadableStream` the caller can iterate directly.

## 0.1.0

### Minor Changes

- Add support for SSE (`text/event-stream`) responses. When an OpenAPI endpoint declares a `text/event-stream` response, the generated function now returns the raw HTTP response (`Promise<Response>` for fetch, `Promise<AxiosResponse>` for axios) without parsing the body, allowing the application layer to consume the event stream directly. Non-SSE responses are unaffected.

  Also fixes a path-alias resolution issue in the Vite plugin's typecheck step by writing a temporary tsconfig that extends the nearest project config.

## 0.0.11

### Patch Changes

- fix: stop camelCasing parameter names in generated code

  Parameter names like `user_id` were being converted to `userId` in function signatures, but referenced as `user_id` elsewhere, causing undefined variable errors. Remove camelCase from parameter name transformation, keeping only normalize.

## 0.0.10

### Patch Changes

- 21e7771: Refactor: extract `VersionedProvider` base class shared by V2/V3/V3.1 OpenAPI providers, eliminating ~430 lines of duplicated code. V3 and V3.1 now each contain only their version-specific container accessors; V2 keeps its own `getParameterByRef` / `getResponseByRef` / `init` overrides because V2's data shapes differ structurally.

  Fix: `Generator.write` now creates the output's parent directory before writing (previously failed with `ENOENT` on nested output paths) and propagates write errors as `ApicodegenError` instead of swallowing them. `VersionedProvider.init` no longer mutates the input OpenAPI spec when injecting a default 200 response.

  Chore: replace magic string `'E_GENERATION_FAILED'` in `cli.ts` and `vite-plugin/index.ts` with the `ErrorCodes.GENERATION_FAILED` constant. Move `src/cli/logger.ts` to `src/core/logger.ts` and split the CLI-specific ASCII banner into `src/cli/banner.ts`; `vite-plugin` now reuses the shared logger. Delete unused `configToCLIOptions` dead code. Add 50 unit tests covering `Base` static methods and `Generator.toUrlTemplate`.

  All 199 tests pass (was 83/149 before, +50 new unit tests, all 66 previously failing integration tests now pass).

## 0.0.9

### Patch Changes

- Update release workflow and CLI, clean up changesets

## 0.0.8

### Patch Changes

- f210c6a: Fix shebang for cross-platform compatibility (#/bin/env -> /usr/bin/env)
- d081335: Update release workflow and CLI

## 0.0.7

### Patch Changes

- 202d67d: - Add `typecheck` script and CI job
  - Add release workflow with GitHub Actions
  - Improve README with troubleshooting, peer dependencies, custom axios
  - Fix vite-plugin import path (use /vite instead of /vite-plugin)
  - Add concurrency control to release workflow
  - Remove obsolete oxlint config

## 0.0.3

### Patch Changes

- ## Bug Fixes
  - 修复生成代码的类型错误
  - 修复 V2 生成代码的错误
  - 修复两个测试用例的错误
  - 修复变量相关问题

  ## Improvements
  - 优化测试用例
  - 切换 TS 语法错误的检查方式
  - 移除针对 response 的不必要 as 类型断言（当 response 没有指定 schema 时）

  ## Dependencies
  - 升级 pkg-manager
  - 升级项目依赖

  ## Documentation
  - 添加 README 文件
  - 添加文档注释

## 0.0.2

### Patch Changes

- Fix intersection type error

## 0.0.1

### Patch Changes

- First release including a vite-plugin
