---
"@moccona/apicodegen": minor
---

Add `--check`: generate to memory, compare with the output on disk, and exit
non-zero when it is missing or out of date. Nothing is written, so CI can fail
on drift. Also available as `check: true` in config and `APICODEGEN_CHECK=1`.
