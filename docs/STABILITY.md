# Public API and semver policy

The package has three entry points:

| Import | Contents |
| --- | --- |
| `@moccona/apicodegen` | `codeGen`, config helpers, generator/adaptor internals currently exported for advanced use |
| `@moccona/apicodegen/vite` | `apiCodeGenPlugin` |
| `@moccona/apicodegen/package.json` | package metadata |

Everything exported from those entry points is the public API. A snapshot test
(`__tests__/public-api.test.ts`) fails when the runtime surface changes, so
removals and renames are deliberate.

## Versioning

- **Patch** — bug fixes, generated-code fixes that keep the same exported
  names and signatures.
- **Minor** — additive features: new options, new exports, new CLI flags.
- **Major** — removing/renaming an export, changing an option's meaning, or
  raising the minimum Node/TypeScript version.

## Deprecation

An export or option is marked deprecated in its JSDoc and the changelog for at
least one minor release before removal in the next major. Deprecation warnings
must name the replacement.

## Generated code

Generated clients are user-owned source files, not part of this package's
runtime API. Internal helpers referenced by generated code (`RequestOptions` and
the fetch/axios client snippets) are emitted inline, so upgrading the generator
never changes a package import in generated files.

## Minimum versions

- Node.js >= 22.18
- TypeScript >= 5.x (verified by `pnpm verify:ts-min`)
