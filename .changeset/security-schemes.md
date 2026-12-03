---
"@moccona/apicodegen": minor
---

Generate authentication from `securitySchemes` (OpenAPI 3.x) and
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

Second slice of v0.3.0 (client quality).
