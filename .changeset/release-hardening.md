---
"@moccona/apicodegen": patch
---

Fix optional multipart and urlencoded body fields being treated as required. They are now omitted when absent instead of sending `undefined`, and generated multipart code type-checks under `strict`. Also reject `--header` values with an empty key.
