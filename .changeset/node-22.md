---
"@moccona/apicodegen": minor
---

Lower the minimum supported Node.js version to 22.18. Both `AbortSignal.any`
and native TypeScript type stripping are available there, so generated clients
and `apicodegen.config.ts` keep working. CI now runs lint, typecheck, tests and
build on Node 22.18 as well as Node 24.
