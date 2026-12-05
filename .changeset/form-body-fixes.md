---
"@moccona/apicodegen": minor
---

Fix form bodies: a `multipart/form-data` request whose parts are all text now
builds and sends `FormData`, and `application/x-www-form-urlencoded` arrays are
expanded into repeated keys (form style) while objects stay JSON-encoded.
