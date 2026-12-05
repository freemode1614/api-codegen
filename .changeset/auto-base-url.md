---
"@moccona/apicodegen": minor
---

Infer `baseURL` from the spec when it is not configured: OpenAPI 3.x uses the
first `servers` entry (variables filled from their defaults), and Swagger 2.0
uses `schemes[0]://host + basePath`. An explicit `baseURL` still wins.
