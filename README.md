# @moccona/apicodegen

The minimal, zero-config OpenAPI → TypeScript client generator. One output
file, no runtime dependencies, native Vite plugin, and a `--check` mode built
for CI. Generated code is predictable and JSDoc-rich, so it works well for
humans and AI assistants alike.

New here? See [How apicodegen compares](docs/comparison.md) and
[Upgrading from 0.1.x](docs/UPGRADING.md).

[![npm version](https://badge.fury.io/js/@moccona%2Fapicodegen.svg)](https://www.npmjs.com/package/@moccona/apicodegen)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.18-blue.svg)](https://nodejs.org)
[![Test](https://img.shields.io/badge/tests-passing-brightgreen)](https://github.com/freemode1614/api-codegen)
[![Build](https://img.shields.io/badge/build-tsdown-blue)](https://github.com/freemode1614/api-codegen)

---

## Table of Contents

- [Features](#-features)
- [Quick Start](#-quick-start)
- [Installation](#-installation)
- [CLI Usage](#-cli-usage)
- [Vite Plugin](#-vite-plugin)
- [Bring Your Own HTTP Client](#bring-your-own-http-client)
- [Generated Code](#-generated-code)
- [Supported Features](#-supported-features)
- [Examples](#-examples)
- [Troubleshooting](#-troubleshooting)
- [Development](#-development)
- [Roadmap](#-roadmap)

---

## ✨ Features

| Feature | Description |
|---------|-------------|
| **Multi-version Support** | Core support for OpenAPI 2.0, 3.0, and 3.1 (see [Roadmap](ROADMAP.md) for gaps) |
| **JSON and YAML Specs** | Local files and remote URLs, with structured parse errors |
| **TypeScript First** | Generates complete type definitions and type-safe API functions |
| **Multiple Adaptors** | Built-in `fetch` and `axios` HTTP client support |
| **Auto Base URL** | Uses the spec's first `servers` entry (or V2 `host`) when `baseURL` is omitted |
| **Typed Response Maps** | 2xx return type plus an exported map of every declared status code |
| **CLI Tool** | Simple command-line interface with retro ASCII banner |
| **Vite Plugin** | Seamless integration into Vite build workflow |
| **File Upload** | Native support for multipart/form-data file uploads |
| **Complete Types** | Enums, union types, intersection types, complex nested objects |

### Key Highlights

- **Zero Runtime Dependencies** - Lightweight generated code with no external runtime
- **Zero Config** - A spec path and an output path are enough; the server URL comes from the spec
- **AI Friendly** - Predictable names, JSDoc from the spec, and one file that is easy to read or patch
- **CI Friendly** - `--check` fails the build when the committed client drifts, without writing files
- **Type-safe** - Full TypeScript support with strict type inference
- **Circular Reference Handling** - Properly handles `$ref` loops in OpenAPI schemas
- **JSDoc Generation** - Automatic documentation from OpenAPI descriptions
- **Watch Mode** - Auto-regenerate when OpenAPI spec changes

---

## 🚀 Quick Start

```bash
# Install globally
npm install -g @moccona/apicodegen

# Generate from URL
apicodegen https://petstore3.swagger.io/api/v3/openapi.json -o ./src/api/petstore.ts

# Or use npx (no installation)
npx @moccona/apicodegen ./openapi.json -o ./src/api.ts
```

---

## 📦 Installation

```bash
# Global installation (recommended for CLI)
npm install -g @moccona/apicodegen

# Local installation for project use
npm install -D @moccona/apicodegen

# Using pnpm
pnpm add -D @moccona/apicodegen
```

### Peer Dependencies

| Package | Version | Required For |
|---------|---------|--------------|
| `typescript` | v5 | Type checking generated code |
| `prettier` | v3 | Formatting output |
| `vite` | v7 / v8 | Vite plugin only (optional) |

---

## 📋 CLI Usage

### Basic Options

| Option | Short | Description | Default |
|--------|-------|-------------|---------|
| `--output` | `-o` | Output file path | `./output.ts` |
| `--spec` | `-s` | OpenAPI spec file path or URL | Required |
| `--adaptor` | `-a` | HTTP client (`fetch` or `axios`) | `fetch` |
| `--importClientSource` | | Import line prepended to the output; required when `--adaptor axios` | none |
| `--baseURL` | `-b` | API base URL; `""` disables server-URL inference (default: the spec's first server) | - |
| `--error-mode` | | Non-2xx handling (`throw` or `result`) | as-is |
| `--split-by` | | Split output (`tag`); `--output` becomes a directory | single file |
| `--include-tags` | | Only generate operations with these comma-separated tags | all |
| `--exclude-tags` | | Skip operations with these comma-separated tags | none |
| `--include-paths` | | Only generate paths with these comma-separated prefixes | all |
| `--exclude-paths` | | Skip paths with these comma-separated prefixes | none |
| `--header` | | Extra header for spec fetch, `"Key: Value"` (repeatable) | none |
| `--timeout` | | Spec fetch timeout in milliseconds | - |
| `--insecure` | | Skip TLS verification when fetching the spec | `false` |
| `--config` | `-c` | Path to config file | - |
| `--watch` | `-w` | Watch for file changes | `false` |
| `--check` | | Exit non-zero if output is out of date; never writes | `false` |
| `--typecheck` | | Type-check the generated output | `false` |
| `--json` | | Emit a stable JSON report instead of human logs | `false` |
| `--manifest` | | Write an `api-manifest.json` with operation metadata | - |
| `--agent-docs` | | Write a Markdown reference for agents using the client | - |
| `--tools` | | Write JSON Schema tool definitions for the API operations | - |
| `--verbose` | `-v` | Enable verbose logging | `false` |

### Examples

```bash
# From remote URL
apicodegen https://api.example.com/openapi.json -o ./src/api.ts

# From local file
apicodegen ./docs/openapi.json -o ./src/generated/api.ts

# With axios and custom baseURL (provide the client import, see "Bring Your Own HTTP Client")
apicodegen ./openapi.json -a axios \
  --importClientSource "import axios from 'axios'" \
  -b https://api.example.com -o ./src/api.ts

# Watch mode for development
apicodegen ./openapi.json -w -o ./src/api.ts -v

# One file per tag: types.ts, pets.ts, store.ts, index.ts
apicodegen ./openapi.json --split-by tag -o ./src/api

# Type-check the generated client
apicodegen ./openapi.json -o ./src/api.ts --typecheck

# CI: fail when the committed client is out of date
apicodegen ./openapi.json -o ./src/api.ts --check

# Machine-readable report for scripts and agents
apicodegen ./openapi.json -o ./src/api.ts --json

# Operation metadata for agents and tooling
apicodegen ./openapi.json -o ./src/api.ts --manifest ./api-manifest.json

# Markdown reference for agents
apicodegen ./openapi.json -o ./src/api.ts --agent-docs ./AGENTS.md

# JSON Schema tool definitions
apicodegen ./openapi.json -o ./src/api.ts --tools ./tools.json

# Authenticated, slow, or self-signed spec URL
apicodegen https://internal.example.com/openapi.json \
  --header "Authorization: Bearer $TOKEN" \
  --timeout 30000 --insecure \
  -o ./src/api.ts
```

### CI drift check

Run generation with `--check` instead of writing. It compares the committed
client with a fresh generation and exits non-zero when it is missing or stale:

```yaml
# .github/workflows/api.yml
- uses: actions/checkout@v6
- uses: actions/setup-node@v6
  with:
    node-version: 22.18
- run: npx @moccona/apicodegen ./openapi.json -o ./src/api.ts --check
```

With `--split-by tag`, point `--output` at the directory; every generated file
is compared.

### JSON output

`--json` prints one report to stdout, suppresses the banner and ANSI output, and
keeps the same exit codes. Use it from scripts, CI annotations or agents:

```json
{
  "schemaVersion": 1,
  "command": "check",
  "status": "drift",
  "results": [
    { "name": "api", "output": "./src/api.ts", "status": "drift", "issues": [{ "file": "./src/api.ts", "reason": "differs" }] }
  ]
}
```

`status` is `ok`, `drift` or `error`. Generation results also include
`endpoints`, `schemas` and `duration`; failures include an `error` object with a
stable `code`.

### API manifest

`--manifest <file>` writes compact operation metadata next to the generated
client. It is derived from the same parsed spec, so filtering, split modes and
`readOnly` / `writeOnly` variants are reflected:

```json
{
  "manifestVersion": 1,
  "generatorVersion": "1.x.y",
  "baseURL": "https://api.example.com",
  "operations": [
    {
      "operationId": "getPetById",
      "method": "get",
      "path": "/pet/{petId}",
      "tags": ["pet"],
      "parameters": [
        { "name": "petId", "in": "path", "required": true, "type": "integer" }
      ],
      "requestBody": [],
      "responses": [
        { "status": "200", "mediaType": "application/json", "type": "Pet" }
      ],
      "security": [{ "api_key": [] }]
    }
  ]
}
```

The same spec produces byte-identical manifests. Security entries contain scheme
names and scopes only, never credentials. With `--check`, the manifest is
compared and never written. `--manifest` requires a single API config; run it
once per spec for multi-spec configs.

The manifest also includes named `schemas` as JSON Schema fragments (with
`$ref` pointers such as `#/schemas/Pet`) and named `enums`, so tooling can
validate request and response bodies without re-reading the spec.

### Agent docs

`--agent-docs <file>` writes a Markdown reference for agents that will call the
generated client. It documents the base URL, adaptor, declared auth schemes,
error mode, output path and every operation:

```markdown
| Operation | Method | Path | Auth |
| --- | --- | --- | --- |
| `getPetById` | GET | `/pet/{petId}` | api_key |
```

It also explains generated function naming, passing `auth` and `options`, and
using `baseURL: ''` for a caller-owned HTTP client. The file contains no
credentials. With `--check`, it is compared and never written; like
`--manifest`, it requires a single API config.

### Tool definitions

`--tools <file>` writes one JSON Schema tool per operation. The file is a
provider-neutral envelope; adapt it to OpenAI, Anthropic or MCP if needed:

```json
{
  "toolVersion": 1,
  "generatorVersion": "1.x.y",
  "tools": [
    {
      "name": "getPetById",
      "description": "Find pet by ID — GET /pet/{petId}",
      "inputSchema": {
        "type": "object",
        "properties": { "petId": { "type": "integer", "format": "int64" } },
        "required": ["petId"],
        "additionalProperties": false
      }
    }
  ]
}
```

Input schemas include path, query and header parameters plus an optional
`body` property for JSON request bodies. Named schemas are inlined, so the file
does not depend on external `$ref`s. With `--check`, it is compared and never
written.

### Config file

`apicodegen.config.{json,js,mjs,ts}` (or `package.json` → `apicodegen`) is
loaded automatically; precedence is defaults < env < config file < CLI.
TypeScript configs use Node 22.18+'s native type stripping, so keep them to
erasable syntax (no enums/namespaces).

```ts
// apicodegen.config.ts — one API
export default { spec: './openapi.json', output: './src/api.ts' };
```

```ts
// apicodegen.config.ts — multiple APIs
export default {
  output: './src/api', // shared default
  specs: [
    { name: 'pets', spec: './pets.json', output: './src/pets.ts' },
    { name: 'store', spec: './store.json', splitBy: 'tag' },
  ],
};
```

`--spec` / `--output` are ignored when more than one entry is defined.

### Error handling

By default `fetch` clients return the response as-is and `axios` keeps its
default reject-on-non-2xx behaviour. Set `--error-mode` (or `errorMode` in
config) for an explicit contract:

- `throw` — rejects with an `Error` carrying `status` and the raw `body` text.
- `result` — resolves `{ ok: true, status, data }` or `{ ok: false, status, error }`.

```bash
apicodegen ./openapi.json --error-mode result -o ./src/api.ts
```

### Authentication

When the spec declares `securitySchemes` (or Swagger 2.0
`securityDefinitions`), secured operations get an extra optional `auth`
argument:

```ts
export type AuthOptions = {
  [scheme: string]: string | { username: string; password: string };
};
```

- `apiKey` → sent as a header, query parameter or cookie using the scheme's `name`.
- `http` bearer / `oauth2` / `openIdConnect` → `Authorization: Bearer <token>`.
- `http` basic → `Authorization: Basic <base64>` from `{ username, password }`.

The same call shape works for both adaptors:

```ts
await getPet({ petId: '1' }, { BearerAuth: 'token' });
await getPet({ petId: '1' }, { BasicAuth: { username: 'u', password: 'p' } });
```

Only credentials you pass are injected; omitting `auth` sends the request
unauthenticated. Operations that opt out with `security: []` get no `auth`
argument.

### Request control

Every generated function takes an optional trailing `options` argument:

```ts
export type RequestOptions = {
  signal?: AbortSignal;
  headers?: Record<string, string>;
  timeout?: number;
};

await getPet({ petId: '1' }, { signal: controller.signal, timeout: 5_000 });
await getPet({ petId: '1' }, { headers: { 'X-Request-Id': requestId } });
await getPet({ petId: '1' }, { BearerAuth: 'token' }, { timeout: 5_000 });
```

- `headers` are merged over generated ones, so callers can override or add.
- For `fetch`, `timeout` and `signal` are combined with `AbortSignal.any`;
  either one alone works.
- For `axios`, `signal` and `timeout` map to the native axios config.

### Request and response types

Schemas that use `readOnly` / `writeOnly` get two extra exported aliases:

```ts
export type Pet = { id: number; name: string; secret?: string };
export type PetInput = { name: string; secret?: string }; // no readOnly id
export type PetOutput = { id: number; name: string };     // no writeOnly secret
```

Generated request bodies use the input shape (and the response cast uses the
output shape), following nested `$ref`s. The original `Pet` type is unchanged.
Variants are only created when the name is free; otherwise the original schema
is used.

### Filtering operations

Generate only part of a large spec with tag and path filters:

```bash
# Only the pets tag, and only /v1 paths
apicodegen ./openapi.json --include-tags pets --include-paths /v1 -o ./src/api.ts

# Everything except admin endpoints
apicodegen ./openapi.json --exclude-tags admin --exclude-paths /admin -o ./src/api.ts
```

Config equivalents are `includeTags`, `excludeTags`, `includePaths`, and
`excludePaths` (string arrays). Paths match by prefix. With `includeTags`,
operations that have no tags are skipped; filters combine (include first, then
exclude).

### Multi-file output

`--split-by tag` (config `splitBy: 'tag'`, env `APICODEGEN_SPLIT_BY=tag`)
treats `--output` as a directory and writes:

```
src/api/
  index.ts     # re-exports types and every tag file
  types.ts     # enums and schema type aliases
  pets.ts      # functions tagged "pets"
  store.ts     # functions tagged "store"
  default.ts   # operations without tags
```

Each tag file imports shared types from `./types.js`; operations keep their
first tag as the file name. The Vite plugin writes the same files next to its
`output` path.

---

## 🔌 Vite Plugin

Generation runs in `buildStart`. In dev, the plugin watches each local spec
and triggers a full reload after regenerating.

```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import { apiCodeGenPlugin } from '@moccona/apicodegen/vite';

export default defineConfig({
  plugins: [
    apiCodeGenPlugin([
      {
        name: 'petstore-api',
        spec: 'https://petstore3.swagger.io/api/v3/openapi.json',
        output: './src/api/petstore.ts',
        adaptor: 'fetch',
        baseURL: 'https://petstore3.swagger.io/api/v3',
      },
    ]),
  ],
});
```

### Plugin Options

| Option | Type | Required | Description |
|--------|------|----------|-------------|
| `name` | `string` | Yes | Human-readable API name |
| `spec` | `string` | Yes* | OpenAPI spec file path or URL |
| `docURL` | `string` | Yes* | OpenAPI document URL (alias for `spec`) |
| `output` | `string` | Yes | Output file path |
| `adaptor` | `'fetch' \| 'axios'` | No | HTTP client (default: `fetch`) |
| `errorMode` | `'throw' \| 'result'` | No | Non-2xx handling (default: leave response as-is) |
| `splitBy` | `'tag'` | No | Write `types.ts` + one file per tag next to `output` |
| `includeTags` | `string[]` | No | Only generate operations carrying one of these tags |
| `excludeTags` | `string[]` | No | Skip operations carrying one of these tags |
| `includePaths` | `string[]` | No | Only generate paths starting with one of these prefixes |
| `excludePaths` | `string[]` | No | Skip paths starting with one of these prefixes |
| `baseURL` | `string` | No | API base URL |
| `importClientSource` | `string` | No | Import line prepended to the output; required for the `axios` adaptor (see below) |
| `verbose` | `boolean` | No | Enable verbose logging |
| `typeCheck` | `boolean` | No | Run type check after generation |

*\*Either `spec` or `docURL` is required

### Custom Axios Instance

```typescript
// src/lib/api-client.ts
import axios from 'axios';

export const apiClient = axios.create({
  baseURL: 'https://api.example.com',
  timeout: 10000,
});

apiClient.interceptors.request.use((config) => {
  config.headers.Authorization = `Bearer ${getToken()}`;
  return config;
});
```

```typescript
// vite.config.ts
import { apiCodeGenPlugin } from '@moccona/apicodegen/vite';

export default defineConfig({
  plugins: [
    apiCodeGenPlugin([
      {
        name: 'my-api',
        spec: './openapi.json',
        output: './src/api/generated.ts',
        adaptor: 'axios',
        // Keep generated paths relative so the instance baseURL applies.
        baseURL: '',
        importClientSource: `import { apiClient as axios } from '@/lib/api-client';`,
      },
    ]),
  ],
});
```

Generated code will use your custom instance (aliased to `axios`, the identifier
the `axios` adaptor emits):

```typescript
import { apiClient as axios } from '@/lib/api-client';

export async function getPetById({ petId }: { petId: number }) {
  return axios(`/pets/${petId}`, { method: 'GET' });
}
```

## Bring Your Own HTTP Client

The generator does not import an HTTP client for you. `adaptor` selects the call
shape, and the generated code calls a fixed identifier:

| Adaptor | Generated call | Identifier the output expects |
|---------|----------------|-------------------------------|
| `fetch` | `fetch(url, init)` | `fetch` (global by default) |
| `axios` | `axios<T>(url, config)` | `axios` |

**Recommended: a configured axios instance.** Put `baseURL`, timeout,
interceptors and auth on the instance, then import it under the `axios` name:

```typescript
// src/lib/api-client.ts
import axios from 'axios';

export const apiClient = axios.create({
  baseURL: 'https://api.example.com',
  timeout: 10_000,
});
```

```typescript
// apicodegen.config.ts
export default {
  spec: './openapi.json',
  output: './src/api.ts',
  adaptor: 'axios',
  // Keep generated paths relative so the instance owns the origin.
  baseURL: '',
  importClientSource: "import { apiClient as axios } from './lib/api-client'",
};
```

If you just want the axios package default, a bare import works too:

```bash
apicodegen ./openapi.json -a axios \
  --importClientSource "import axios from 'axios'" \
  -o ./src/api.ts
```

The CLI otherwise uses the spec's `servers[0].url` as the base. Pass
`--baseURL ""` (or `baseURL: ''` in a config file) to keep paths relative and
let the instance own the origin; an absolute server URL or explicit base
overrides the instance `baseURL`.

The imported value must satisfy the adaptor's contract:

- **axios**: generic and callable as
  `<T>(url, config) => Promise<{ data: T; status: number }>`. The generated
  `config` contains `method`, `headers`, `data` (request body), `signal` and
  `timeout`; query parameters are already encoded into the URL. With
  `errorMode: 'result'`, rejected errors must carry
  `response: { status: number; data: unknown }`.
- **fetch**: a `fetch`-compatible function (`(input, init) => Promise<Response>`).
  To inject a wrapper, alias it to `fetch` (for example
  `import { myFetch as fetch } from './fetch'`).

Limitations:

- **The identifier is fixed.** Your import has to use `as axios` or `as fetch`;
  the generated call site cannot be renamed.
- **Only the axios and fetch shapes are supported.** Clients such as `ky` or
  `ofetch` need a thin wrapper matching one of the contracts above.
- **`--adaptor axios` without `importClientSource` produces code that references
  an undefined `axios`** and will not compile. This is not caught at generation
  time, so check the output or run your own `tsc --noEmit`.

---

## 📝 Generated Code

Given this OpenAPI spec:

```yaml
paths:
  /pets/{petId}:
    get:
      operationId: getPetById
      summary: Get a pet by ID
      parameters:
        - name: petId
          in: path
          required: true
          schema:
            type: integer
      responses:
        '200':
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pet'

components:
  schemas:
    Pet:
      type: object
      properties:
        id:
          type: integer
        name:
          type: string
        status:
          type: string
          enum: [available, pending, sold]
```

The generated TypeScript code:

```typescript
/**
 * Get a pet by ID
 */
export async function getPetById({ petId }: { petId: number }) {
  return fetch(`/pets/${petId}`, {
    method: 'GET',
  }).then(async (response) => (await response.json()) as Pet);
}

/**
 * Pet object
 */
export type Pet = {
  id?: number;
  name?: string;
  status?: 'available' | 'pending' | 'sold';
};
```

---

## 🎯 Supported Features

### Schema Types

| Type | Status | Notes |
|------|--------|-------|
| `string` | ✅ | Full support with formats |
| `number` / `integer` | ✅ | int8, uint8, int16, etc. |
| `boolean` | ✅ | Full support |
| `object` | ✅ | Complex nested objects |
| `array` | ✅ | Nested and multi-dimensional |
| `enum` | ✅ | Auto-generated TypeScript enums |
| `oneOf` / `anyOf` | ✅ | Union types with deduplication; `discriminator.mapping` narrows `oneOf` members |
| `allOf` | ✅ | Intersection types |
| `$ref` | ✅ | Local, cross-file and remote URL references; circular refs supported |
| `binary` / `blob` / `file` | ✅ | File upload types |

### Parameter Locations

| Location | Status | Example |
|----------|--------|---------|
| `path` | ✅ | `/users/{id}` |
| `query` | ✅ | `?page=1&limit=10` |
| `header` | ✅ | `X-API-Key: xxx` |
| `cookie` | ✅ | Sent as a `Cookie` header |
| `body` | ✅ | JSON and FormData |

Query arrays support `form`, `spaceDelimited`, and `pipeDelimited` with
`explode`. `deepObject` parameters serialize nested objects to
`filter[a]=1&filter[b][c]=2` at any depth.

### Request Body Formats

| Content-Type | Status |
|--------------|--------|
| `application/json` | ✅ |
| `multipart/form-data` | ✅ |
| `application/x-www-form-urlencoded` | ✅ |
| `text/plain` | ✅ |
| `image/*` | ✅ |

Multipart bodies always use `FormData` when the schema has only text parts
(string, number, boolean, arrays of those), not just for file uploads.
URL-encoded object bodies use `URLSearchParams`; arrays are sent as repeated
keys and nested objects/arrays are JSON-stringified.

### OpenAPI Versions

| Version | Status | Notes |
|---------|--------|-------|
| OpenAPI 2.0 (Swagger) | ✅ | |
| OpenAPI 3.0 | ✅ | |
| OpenAPI 3.1 | ⚠️ | `type` arrays, `const`, and `additionalProperties` supported; webhooks are not modelled |

---

## 📖 Examples

### Complete API with Authentication

```bash
apicodegen https://api.example.com/openapi.json \
  -o ./src/api.ts \
  -a fetch \
  -b https://api.example.com \
  -v
```

### Using Custom Axios with Interceptors

See [Custom Axios Instance](#custom-axios-instance) section above.

### Watch Mode for Development

```bash
apicodegen ./openapi.json \
  --watch \
  --output ./src/generated/api.ts \
  --verbose
```

---

## 🔧 Troubleshooting

### Common Issues

**"Command not found" after installation**
```bash
# Reinstall globally
npm install -g @moccona/apicodegen

# Or use npx
npx @moccona/apicodegen <url> -o ./src/api.ts
```

**Network errors when fetching OpenAPI documents**
- Verify the URL is publicly accessible
- Try downloading the document locally first
- Check firewall/proxy settings
- Use `-v` flag for verbose logging

**TypeScript errors in generated code**
- Ensure `typescript` is installed: `npm install -D typescript`
- Run `tsc --noEmit` to see specific errors
- Verify your `tsconfig.json` is properly configured
- `Cannot find name 'axios'` means you used `--adaptor axios` without
  `importClientSource`; see [Bring Your Own HTTP Client](#bring-your-own-http-client)

**Vite plugin not generating files**
- Ensure Node.js 22.18+ is installed
- Check that all required options (`name`, `output`) are provided
- Set `verbose: true` in plugin options

**Watch mode not triggering regeneration**
- Watch mode monitors the spec file, not your output file
- Ensure the spec file path is correct
- Try restarting the watch process

### Getting Help

- 📄 [CHANGELOG](CHANGELOG.md) - Recent updates
- 🐛 [GitHub Issues](https://github.com/freemode1614/api-codegen/issues) - Report bugs
- 📖 [ROADMAP.md](ROADMAP.md) - Future plans

---

## 🔧 Development

```bash
# Install dependencies
pnpm install

# Development mode (watch)
pnpm dev

# Build for production
pnpm build

# Run all tests
pnpm test

# Type check
pnpm typecheck

# Lint
pnpm lint

# Format code
pnpm format
```

### Project Structure

```
src/
├── cli.ts              # CLI entry point
├── cli/                # CLI modules
├── core/               # Core code generation
│   ├── generator/      # TypeScript AST generation
│   ├── client/         # fetch/axios adaptors
│   ├── base/           # Base utilities
│   └── constants/      # Constants
├── openapi/            # OpenAPI spec parsing
│   ├── V2.ts           # OpenAPI 2.0
│   ├── V3.ts           # OpenAPI 3.0
│   └── V3_1.ts         # OpenAPI 3.1
├── vite-plugin/        # Vite plugin
└── types/              # TypeScript types
```

---

## 🗺️ Roadmap

See [ROADMAP.md](ROADMAP.md) for the detailed, versioned plan:

- **v1.0.0** - Stable contract, auto baseURL, YAML, OpenAPI 3.1 types, auth, error modes, `--check`, multi-file output, request/response type split, Node 22.18
- **v1.1.0** - AI-native outputs: `--json`, API manifest, agent docs, tool/function schemas (current, feature-frozen; bugfixes only)
- **v1.2.0** - Deferred until real-world feedback: Zod, MSW, framework hooks, plugin API, path-prefix splitting, manifest Markdown
- **v1.3.0** - Deferred: MCP server and AI workflows

---

## 📄 License

[MIT](LICENSE) © freemode

## 🤝 Contributing

Issues and Pull Requests are welcome!

- 📘 [Contributing Guide](./CONTRIBUTING.md) — dev setup, code style, PR process
- 📜 [Code of Conduct](./CODE_OF_CONDUCT.md) — community norms & engineering standards
- 🔒 [Security Policy](./SECURITY.md) — how to report vulnerabilities privately
- 💬 [GitHub Discussions](https://github.com/freemode1614/api-codegen/discussions) — questions & ideas

When opening an issue, you'll be guided through **Bug Report**, **Feature Request**,
**Documentation**, or **Question** templates so we can help you faster.

By participating in this project you agree to abide by the [Code of Conduct](./CODE_OF_CONDUCT.md).

---

*Questions or suggestions? [Start a discussion](https://github.com/freemode1614/api-codegen/discussions)
or [open an issue](https://github.com/freemode1614/api-codegen/issues).*