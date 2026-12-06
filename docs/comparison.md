# How apicodegen compares

Snapshot: December 2026. Competitors move fast; treat this as the trade-offs we
chose, not a permanent scoreboard.

| | apicodegen | hey-api | orval | swagger-typescript-api | kubb |
| --- | --- | --- | --- | --- | --- |
| Default output | One `.ts` file (or one file per tag) | Client + optional plugins | Generated client per tag/target | One client file | Plugin pipeline |
| Runtime dependencies | **None** in generated code | Small runtime for some plugins | Depends on client | Depends on client | Depends on plugins |
| Config | Zero config; JSON/TS config for options | Config + plugins | Config file | CLI flags | `kubb.config.ts` |
| Main strength | Small surface, CI drift check, BYO HTTP client | Plugin ecosystem, framework hooks | Mature presets (React Query, Zod, MSW) | Swagger/OpenAPI breadth | Composable plugins |
| Validation / mocks | — | Zod plugin | Zod, MSW | — | Zod, MSW, Faker |
| Framework hooks | — | TanStack, SWR, Vue Query | React Query, SWR, Vue Query | — | Plugin-dependent |
| Vite integration | **Built in** (`@moccona/apicodegen/vite`) | Plugin | Plugin | — | Plugin |
| Multi-file split | By tag | Plugin/target | Yes | Limited | Yes |

## What we optimize for

- **One dependency, one output file.** The generated client uses the platform
  `fetch` (or axios you already have) and adds no runtime package.
- **Zero configuration.** A spec path and an output path are enough; server URL,
  auth and request options come from the document.
- **CI-friendly.** `--check` fails when the committed client drifts, without
  writing files.
- **Bring your own client.** The axios adaptor calls a fixed `axios` identifier,
  so a configured instance keeps `baseURL`, interceptors and auth.
- **AI-friendly output.** Predictable names, JSDoc from the spec, and a single
  file make generated code easy for humans and assistants to read and edit.

## Where competitors are ahead

- Validation schemas (Zod/Valibot), mocks (MSW) and framework hooks.
- A plugin system for custom emitters.
- Splitting by path prefix, per-operation files, and richer output templates.
- Larger ecosystem and more integrations (GraphQL, AsyncAPI, framework-specific
  generators).

Those gaps are tracked in [ROADMAP.md](../ROADMAP.md) under v1.1. If you need
validation and mocks today, a plugin-based generator is the better fit; if you
want a small, dependency-free client with a native Vite plugin, apicodegen is.
