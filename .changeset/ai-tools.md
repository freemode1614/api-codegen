---
'@moccona/apicodegen': minor
---

Add `--tools <file>` to write one JSON Schema tool per operation for agents,
OpenAI/Anthropic adapters or MCP. Tool inputs include parameters and an optional
request `body`; named schemas are inlined and `--check` compares without writing.
