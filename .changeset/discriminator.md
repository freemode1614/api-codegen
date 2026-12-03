---
"@moccona/apicodegen": minor
---

Generate real discriminated unions from `discriminator.mapping`.

- When a schema has `oneOf` and a discriminator with `mapping`, each mapped
  member is emitted as an intersection with the discriminator literal, e.g.
  `Pet = (Cat & { petType: 'cat' }) | (Dog & { petType: 'dog' })`.
- Members absent from the mapping keep their original type, and a missing
  `mapping` leaves the union unchanged.
- Discriminator objects are parsed for OpenAPI 3.0 and 3.1; Swagger 2.0's
  string discriminator is read as the property name.
