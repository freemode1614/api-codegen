# Performance baseline

Run `pnpm build && pnpm bench [operations]` (default 1000). The script generates
a synthetic spec with one GET per operation and one shared response schema, then
reports generation time, heap growth, and generated code size. It is a
reference number, not a timing gate — CI machines vary too much for that.

Reference run (Node 24, Linux x64):

| Spec | Operations | Time | Heap growth | Code size |
| --- | --- | --- | --- | --- |
| Synthetic | 1000 | ~1.6 s | ~168 MB | ~700 KB |
| GitHub REST (14.5 MB JSON) | 1000+ | ~5–6 s | — | ~4.2 MB |

Use the numbers as a regression signal: a large jump means the parser or
printer started doing extra work per operation (for example repeated schema
scans or prettier on already-formatted strings).
