# Roadmap

> 状态快照：`v1.1.0`（2026-12）已发布 · 全部测试通过 · Node ≥ 22.18
>
> **版本冻结**：`1.1.x` 是当前维护线。功能已够用，暂停新增 feature，只接受实战反馈驱动的 bugfix 和 patch 发布。`v1.2.0` 及以后的内容保留为候选方向，等真实使用反馈再决定是否启动。
>
> 目标：把「常见 OpenAPI 能稳定生成可编译、可调用的 TypeScript 客户端」做扎实，再扩展插件生态。

## 定位与原则

`@moccona/apicodegen` 是一个 **spec → TypeScript 客户端** 的生成器，不是运行时 SDK，也不是完整的 OpenAPI 校验器。

优先级固定为：

1. **正确性**：生成的代码必须能编译、能发对请求、类型与 spec 一致。
2. **兼容性**：OpenAPI 2.0 / 3.0 / 3.1 的常用子集行为一致。
3. **可诊断**：失败时有明确错误码、位置和修复建议。
4. **扩展性**：最后才做插件/生态。

**AI 友好**是定位的一部分，不是独立功能：全程非交互、输出确定可 diff（`--check` 依赖这一点）、错误带稳定 `code` 与位置、仓库在 `AGENTS.md` 里写清怎么运行和验证。目标是编码代理能安全地调用它、审查 diff 并重复生成，而不是让人先读一遍源码。

非目标（至少 1.0 前不做）：运行时请求库、mock server、GUI、完整 spec 校验器、GraphQL/AsyncAPI 核心支持。README 旧版本里提到的 VSCode LSP、GitHub Action、Web UI 也暂缓，避免摊薄正确性投入。

---

## 现状判断

已经可靠的部分：

- OpenAPI 2.0 / 3.0 / 3.1 的基本 schema、`$ref`、`allOf` / `oneOf` / `anyOf`、枚举。
- `fetch` / `axios` 两套 adaptor，JSON、multipart、urlencoded、SSE。
- 本地文件与远程 JSON spec、Vite 插件缓存、统一错误模型。
- 全部测试通过 + CI 的 lint / typecheck / test / build 四道门。

但 README 的能力声明领先于实现，且有几处会静默出错（下表为 v0.1.2 时快照；v0.1.3 / v0.2.0 已修复写文件、TLS、YAML、3.1 类型、多响应和参数序列化，剩余缺口见后续版本）：

| 领域 | 现状 | 影响 |
| --- | --- | --- |
| YAML | README 宣传支持，代码只做 `JSON.parse`（`Base.ts` / `openapi/index.ts`）；`api-docs/` 里有 56 个 YAML fixture 目前未纳入测试矩阵 | 用户按 README 用 `.yaml` 会直接失败 |
| OpenAPI 3.1 | `type: ['string', 'null']`、`const`、webhooks 未建模；`toTypeNode` 对数组型 `type` 落到 `unknown` | “3.1 已支持”名不副实 |
| 多状态码 | 每个 operation 只取第一个 response code（V2/V3/V3_1 都有 `break`） | 错误响应、204/201 类型丢失，无法生成状态码联合类型 |
| 参数 | cookie 参数在生成前被过滤；可选 query 会拼出 `undefined`；`style` / `explode` 未实现 | 生成的请求与 spec 不一致 |
| 写文件 | `Generator.write` 不创建父目录，且 catch 后只 `console.error` | 嵌套输出路径静默失败，CI 可能误绿 |
| 网络 | 拉取 spec 时硬编码 `rejectUnauthorized: false` | 默认关闭 TLS 校验，存在中间人风险 |
| 鉴权 | 不读取 `securitySchemes`；只支持自定义 axios 实例 | 用户需要自己接线，且没有文档化的生成方案 |
| Vite | 只在 `config` hook 里生成一次，没有 dev watch / HMR | 改 spec 后需要重启 dev server |
| 插件 | PR #41（4.8k 行、6 个能力）已因范围过大关闭，分支已删除 | 扩展性暂缓；重启时需要拆成小 PR |

---

## 版本路线

### v0.1.3 — 信任补丁（已完成）

目标：先消除「静默失败」和「默认不安全」，不引入新功能。

- 拉取 spec 默认校验证书；新增显式 `insecure` / `requestOptions` 开关。
- `Generator.write` 创建父目录，失败时抛 `ApicodegenError`，不再吞错。
- 修正 README 中不成立的声明：YAML、cookie、3.1 完整度、测试徽章；修正失效的 roadmap 链接。
- 为嵌套输出路径和写入失败补回归测试。
- 修正 CLI `--adaptor` 默认值覆盖配置文件的问题（`--adaptor` 未显式传入时不应写进 CLI overrides）。

**完成标准**：`pnpm lint && pnpm typecheck && pnpm test && pnpm build` 全绿，且生成文件在临时目录不存在时能正确报错。

### v0.2.0 — Spec 保真（已完成）

**状态：已完成（2026-12）**

- YAML：本地与远程均支持，共用 JSON-first/YAML-fallback 解析。
- 3.1 / JSON Schema：`type` 数组、`const`、3.0 `nullable`、`additionalProperties`。
- 多响应：保留所有状态码并生成 `XxxResponses` 类型映射；返回值仍取 2xx（附加式，未破坏调用方）。
- 参数：path 编码、可选 query 省略、cookie header、数组 `explode` / `spaceDelimited` / `pipeDelimited`；`deepObject` 仍延后。
- 测试：全部 YAML fixture 参与生成，参数生成结果跑 `tsc --noEmit`。

目标：让 README 声称支持的 spec 子集真正成立。

- **YAML**：本地与远程都支持。引入维护中的 `yaml` 解析器（生成代码仍是零运行时依赖）；保留 `E_SPEC_PARSE_FAILED` 的定位信息。
- **OpenAPI 3.1 / JSON Schema**：支持 `type` 数组与 `null`、`const`、3.0 的 `nullable`、`additionalProperties`（至少 `Record<string, unknown>`）。
- **多响应**：建模所有状态码；返回类型取 2xx（无 2xx 时取第一个），错误响应进入类型模型，为 0.3 的错误处理铺路。
- **参数序列化**：cookie 参数、可选 query 的省略、path 参数编码，以及 `form` / `spaceDelimited` / `pipeDelimited` 的 `explode` 组合；`deepObject` 可延后。
- **测试矩阵**：把 `api-docs/` 的 YAML 纳入现有 2.0/3.0/3.1 生成 + `tsc --noEmit` 矩阵；为上述行为加最小 fixture。

**完成标准**：同一份 spec 的 JSON 与 YAML 生成结果一致；新增 fixture 全部通过生成后类型检查。

### v0.3.0 — 客户端质量（约 4–6 周）

**状态：已完成（2026-12）。**

目标：从「能生成」到「生成出来敢在生产用」。

- **错误契约**（已完成 2026-12）：`errorMode` 可选 `throw`（抛带 status/body 的错误）或 `result`（返回判别联合）；默认保持现状，`fetch` 原样返回、`axios` 默认拒绝非 2xx。
- **鉴权**（已完成 2026-12）：读取 `securitySchemes` / 2.0 `securityDefinitions`，按 operation 生效的 security 生成可选 `auth` 参数；支持 apiKey（header/query/cookie）、http bearer/basic、oauth2/openIdConnect。OR 需求下传哪个就注入哪个。
- **外部 `$ref`**（已完成 2026-12）：跨文件与远程 URL 的引用在解析前被收进根文档并改写为本地 `$ref`；循环引用、相对路径、组件各分区（schemas/parameters/responses/requestBodies）都支持。远程引用复用主文档的请求选项。
- **判别联合**（已完成 2026-12）：`oneOf` + `discriminator.mapping` 时，成员类型与判别属性的字面量取交集（`Cat & { petType: 'cat' }`），生成可收窄的联合；无 mapping 时保持普通 union。3.0 / 3.1 均支持，2.0 的字符串 `discriminator` 也能读取。
- **多文件输出**（已完成 2026-12）：`splitBy: 'tag'`（CLI `--split-by tag`、env `APICODEGEN_SPLIT_BY`）把输出目录拆成 `index.ts`、`types.ts`、每个 tag 一个文件；共享类型统一在 `types.ts`，Vite 插件也写同样的文件。
- **请求控制**（已完成 2026-12）：每个生成函数追加可选 `options?: RequestOptions`（`signal` / `headers` / `timeout`）。headers 覆盖生成的同名头；fetch 用 `AbortSignal.any` 合并 signal 与超时，axios 映射到原生 config，仍保持零运行时依赖。

**完成标准**：至少 3 个真实 spec（Petstore 3.1、GitHub、一个 FastAPI 导出）生成后类型检查通过，且错误分支有测试。

### v0.4.0 — 集成与 DX（已完成 2026-12）

**状态：已完成（2026-12）；插件 API 仍按决策暂缓。**

目标：降低接入成本，并清理遗留的扩展性决策。

- **插件 API**：暂缓（未做，等待单独决策）。PR #41 已关闭；若重启，只做最小切片（`fetchSpec` + `writeFile`），每个能力单独 PR，不整包引入 registry。
- **Vite**（已完成 2026-12）：生成移到 `buildStart`，开发期监听 spec 并触发 full reload；`addWatchFile` 纳入依赖图；缓存键纳入生成器版本，升级后不再命中旧产物。
- **配置 / CLI**（已完成 2026-12）：支持 `apicodegen.config.ts`（Node 24 原生类型剥离）、多 spec 配置、`--typecheck`、配置字段校验。
- **文档**（已完成 2026-12）：把本地 `docs/plans/` 里的 config / error 设计文档状态标成已完成或已废弃，避免和实现漂移。

**完成标准**：Vite dev 下修改 spec 无需重启；若落地插件能力，需要文档、示例和至少一个第三方 adaptor 的端到端测试。

### v1.0.0 — 稳定契约与生产化能力（收尾中 2026-12）

**状态：收尾中（2026-12）。** 稳定契约与下方七项新增能力均已实现，各有测试、文档和 changeset；剩余发布前补充项见本节末尾。

**契约基础（已完成）**

- **公开 API**（已完成）：`docs/STABILITY.md` 定义入口、semver 与弃用策略；`__tests__/public-api.test.ts` 快照冻结运行时导出面。
- **真实 spec 合约测试**（已完成）：2.0 / 3.0 / 3.1 Petstore、GitHub、FastAPI 纳入 `.github/workflows/specs.yml`（每日 + 手动）。
- **TypeScript 最低版本**（已完成）：验证生成代码在 TypeScript 5.5.4 下通过（`pnpm verify:ts-min`，CI 同 workflow）。
- **性能预算**（已完成）：`pnpm bench` + `docs/perf.md` 记录 1000 operations 与 14 MB GitHub spec 的基线。
- **安全复查**（已完成）：`docs/security-review.md`；远程文档禁止 `file:` `$ref`，有回归测试。

**新增能力（按实现顺序）**

1. **自动 baseURL**（已完成 2026-12）：未显式配置 `baseURL` 时，3.x 取 `servers[0].url`（变量用 default 填充），2.0 取 `schemes[0]://host + basePath`。显式配置始终优先；相对 URL（`/api`）保持相对。完成标准：2.0 / 3.0 / 3.1、显式覆盖、无 servers、相对 URL 均有测试。

2. **表单体正确性**（已完成 2026-12）：修复「只有文本字段的 `multipart/form-data` 不发送 body」；`application/x-www-form-urlencoded` 的数组按 `form` 风格展开为重复键，对象按 JSON 序列化，布尔值输出 `true` / `false`。完成标准：生成代码包含 `FormData` / `URLSearchParams` 构造，fixture 通过 `tsc --noEmit`。

3. **`deepObject` 查询参数**（已完成 2026-12）：支持 `style: deepObject` 的嵌套对象（任意深度），输出 `?filter[a]=1&filter[b][c]=2`。完成标准：数组/对象嵌套组合有 fixture，生成结果类型检查通过。

4. **`--check` 漂移检查**（已完成 2026-12）：生成到内存并与磁盘现有输出比较；缺失或内容不一致时打印差异摘要并非零退出，且不写文件。`splitBy: tag` 时比较目录内所有生成文件。完成标准：同步、过期、缺失三种情况有测试，可用于 CI。

5. **拉取 spec 的 CLI 选项**（已完成 2026-12）：新增 `--header "Key: Value"`（可重复）、`--timeout <ms>`、`--insecure`，任务映射到 `requestOptions`，与配置文件中的 `requestOptions` 合并（CLI 优先，header 逐项覆盖）。完成标准：参数解析、合并优先级、远程拉取 mock 测试。

6. **按 tag / path 过滤**（已完成 2026-12）：新增 `--include-tags` / `--exclude-tags` 与 `--include-paths` / `--exclude-paths`（逗号分隔，路径按前缀匹配）。同时支持配置文件字段 `includeTags` 等。完成标准：嵌套 tag、无 tag 操作、前缀重叠有测试；未配置时行为不变。

7. **请求 / 响应类型分离**（已完成 2026-12）：按 `readOnly` / `writeOnly` 生成 `XxxInput` / `XxxOutput` 类型：请求类型去掉 `readOnly` 属性，响应类型去掉 `writeOnly` 属性，并沿嵌套 `$ref` 传播；原始导出名保留，名称冲突时不生成变体。完成标准：含读写属性的 fixture 生成可编译且类型正确，现有公开面快照仅在预期处更新。

**竞品差距与发布前补充（2026-12 对比 hey-api / orval / swagger-typescript-api / kubb）**

同类工具的差距集中在生态宽度，而非单文件客户端的正确性：框架 hooks（TanStack / SWR / Vue Query）、schema 校验（Zod / Valibot）、MSW mock、插件系统。这些进入 v1.1，不阻塞 1.0。1.0 只补两项直接影响采用与发布的缺口：

8. **Node 版本门槛降到 ≥ 22.18**（已完成 2026-12）：`AbortSignal.any` 与原生类型剥离在 22.18 均可用；`engines` 已下调，CI 新增 Node 22.18 兼容 job，原有四项必需检查保留在 Node 24。Node 22.18 与 24 上 `lint / typecheck / test / build` 全绿，README、`CONTRIBUTING.md` 与 `docs/STABILITY.md` 已同步。

9. **正式发布 1.0.0**（已完成 2026-12）：changeset 已消费，`package.json` / `bin/cli.cjs` / `CHANGELOG.md` 均为 1.0.0；README 首页改为「最小、零配置、AI 友好 + 原生 Vite 插件 + CI 友好」，新增 `docs/comparison.md`，并补了 `--check` 的 GitHub Actions 片段。npm 上 `@moccona/apicodegen@1.0.0` 已是 `latest`，GitHub Release `v1.0.0` 已创建；从 registry 安装后 `npx apicodegen` 与 `tsc --strict` 已跑通。npm 的 staged publishing 需要维护者 2FA 批准，流程已写入 `.agents/skills/releasing/SKILL.md`。

**完成标准**：上述能力全部有测试与文档；`pnpm lint && pnpm typecheck && pnpm test && pnpm build`、`pnpm verify:ts-min` 和真实 spec 矩阵不回归。

### v1.1.0 — AI 原生输出（已完成并冻结 2026-12）

目标：让生成器直接产出「人可读、agent 可直接消费」的工件。所有能力 opt-in，默认输出不变；不引入 LLM 调用、遥测或运行时依赖。AI 输出先于生态对齐落地，因此下一次发布为 1.1.0。

1. **CLI `--json`**（已完成 2026-12）：`generate` / `--check` / 错误输出统一为稳定 JSON；JSON 模式关闭 ANSI 和 ASCII banner，退出码保持不变。成功、漂移、spec 解析失败三种场景有 CLI e2e 覆盖；人类输出不变。
2. **API manifest**（JSON 已完成 2026-12；Markdown 未开始）：`--manifest <file>` 输出紧凑的 `api-manifest.json`，包含 operationId、method、path、tags、参数、请求/响应类型、security、baseURL 和生成器版本，并带命名 schema（JSON Schema 片段）与 enum。`--check` 会比较 manifest 且不写入。完成标准：同一 spec 多次生成逐字节一致；manifest 可独立于客户端使用，不包含密钥。可选 `--manifest-format md` 顺延到 v1.2。
3. **Agent 文档**（已完成 2026-12）：`--agent-docs <file>` 生成 Markdown 参考（`AGENTS.md` / `llms.txt` 可直接使用），说明如何导入客户端、选择 adaptor、传 auth、处理错误和 `baseURL: ''`，并列出 operation 表。内容只来自 spec、manifest 和生成配置；`--check` 会比较且不写入；不包含凭据。
4. **Tool / function 定义**（已完成 2026-12）：`--tools <file>` 从 manifest 生成通用 JSON Schema 工具定义，包含参数和可选 `body`，命名 schema 会内联展开，可直接适配 OpenAI / Anthropic / MCP。Petstore 每个 operation 生成一个工具；`--check` 会比较且不写入；生成物零运行时依赖。
5. **`--check --json`**（已完成 2026-12）：漂移文件列表、原因（missing / differs）和退出码都通过 JSON 报告输出，与人类可读输出共用同一份 drift 结果。

**完成标准**：默认输出逐字节不变；每项有 changeset、文档和测试；manifest / tools / agent docs 都有版本字段，便于后续演进。

### v1.2.0 — 生态对齐与工具链（暂停，等实战反馈）

目标：补齐采用缺口；Zod 同时作为 AI 工具参数校验的基础。每项独立 PR，默认关闭，生成代码保持零运行时依赖（schema / mock 仅在显式开启时输出）。

- **Zod / Valibot schema 输出**（未开始）：显式开关（`--schemas zod`）为请求体、响应和工具参数生成校验器，复用现有类型命名。AI 相关性：工具调用参数可以直接用生成的 schema 校验。完成标准：默认关闭，开启后 Petstore 3.1 fixture 通过运行时校验，关闭时输出逐字节不变。
- **MSW mock**（未开始）：按 operation 生成 handler（`--mock msw`）。完成标准：生成 mock 能被 MSW 启动，未匹配请求走 passthrough。
- **查询框架集成**（未开始）：先做 TanStack Query，`--client react-query` 生成 hook，底层复用现有 fetch / axios 客户端与 `errorMode` 错误契约。完成标准：hook 类型检查通过，错误分支有测试。
- **插件 API 最小切片**（未开始）：只开放 `fetchSpec` + `writeFile` 两个钩子，替代 PR #41 的整体方案。完成标准：一个第三方示例 adaptor 接入，公开面快照更新。
- **输出拆分增强**（未开始）：在 `splitBy: tag` 之外支持按 path 前缀拆分，复用 `filterApis` 的前缀匹配。完成标准：两种拆分生成的文件可互相 import 且通过 `tsc --noEmit`。
- **Manifest Markdown**（未开始）：`--manifest-format md` 复用 JSON manifest 生成人类可读版本。完成标准：与 JSON manifest 同一数据源，默认 JSON 输出不变。

**完成标准**：各能力有独立 changeset、文档与测试；不改变默认输出。

### v1.3.0 — MCP 与 AI 工作流（暂停，等实战反馈）

目标：让 agent 不止能读客户端，还能安全地调用 API。默认仍是零运行时；MCP 作为独立 opt-in 包或显式输出模式。

1. **MCP server**（未开始）：新增独立的 `@moccona/apicodegen-mcp`（或 `--mcp` 生成模式），把选定 operation 暴露为 MCP tools；auth 从环境变量读取，支持 `--include-tags` / `--exclude-paths` 做 allowlist。完成标准：MCP Inspector 能列出工具；Petstore 只读调用成功；生成物不包含密钥；未授权 operation 默认不暴露。
2. **MCP 安全边界**（未开始）：只读 operation 默认优先；写操作必须显式开启；超时、baseURL 和 header 覆盖有明确配置；错误返回结构化结果而不是抛裸异常。完成标准：allowlist、写操作开关、超时和错误路径有测试。
3. **Operation inspect**（未开始）：`apicodegen inspect <operationId>` 输出该 operation 的参数、请求体、响应、auth 和示例调用，供人和 agent 快速定位。完成标准：支持 JSON 和 Markdown，缺失 operation 时有可用建议。
4. **插件化 emitter**（未开始）：在 v1.2 最小插件 API 上开放 manifest / tools / MCP 的 emitter 钩子，避免每加一种 AI 工件都改核心。完成标准：至少一个内置 emitter 走插件路径，公开 API 有快照。

**完成标准**：MCP 包不进入主包依赖；核心生成器仍可零依赖使用；所有 AI 工件可重复生成、可 diff。

### v2.0.0 — 候选方向（不承诺）

- 插件生态：社区 emitter / adaptor、框架 hooks 统一接口。
- 多 spec / workspace 输出，按服务拆分客户端和 manifest。
- 更完整的 OpenAPI 3.1（webhooks、callbacks）与 AsyncAPI 试验。
- 可选 schema-first 校验层（Zod / Valibot）与生成客户端的深度集成。

## AI 优先原则

这些原则用于判断一个新功能该不该进 roadmap，优先级高于「竞品有所以我们也要有」。

1. **确定性优先**：生成结果稳定、可 diff、无时间戳；`--check` 是 AI 修改代码后的安全网。AI 可以提议改动，CI 负责验证。
2. **机器可读是一等公民**：CLI 的统计、错误、漂移都应有稳定 JSON；非 TTY 下不输出 ANSI / banner；退出码可依赖。
3. **上下文也是产物**：manifest、agent docs、tool schema 和客户端一起版本化生成，而不是让 agent 每次重新读完整 OpenAPI。
4. **默认零依赖，AI 能力 opt-in**：主包继续保持无运行时依赖；Zod、MCP SDK 等只在显式开启或独立包中出现。
5. **不在生成器里调用 LLM**：生成器只做确定性的解析和代码生成；不做 prompt 执行、不联网补全、不收集遥测。AI 负责使用产物，不负责生成产物。
6. **安全边界显式**：凭据来自环境变量，不写进 manifest / docs / 代码；MCP 默认只暴露只读 operation；远程 `$ref` 与本地文件的边界保持 1.0 的收紧策略。

### 非目标（至少 v1.x 不做）

- 内置聊天机器人、prompt 管理或 LLM API 调用。
- 生成客户端默认依赖 AI SDK、MCP SDK 或任何运行时校验库。
- 托管服务、API 代理、自动改写的「AI 修 spec」。
- 用 AI 直接 patch 生成文件而不经过类型检查和 `--check`。

## 需要拍板的问题

1. **MCP 放独立包还是生成模式？** 建议独立包 `@moccona/apicodegen-mcp`：主包保持零运行时，MCP SDK 的依赖和版本节奏不拖累生成器。
2. **Tool schema 先支持哪种格式？** 建议只做通用 JSON Schema，OpenAI / Anthropic / MCP 都能消费；各家私有格式等真实需求出现再加。
3. **manifest 要不要稳定版本号？** 建议加 `manifestVersion` 和 `generatorVersion`；破坏性字段变更跟 semver 走 major。
4. **AI 功能先做哪个？** 建议顺序：`--json` → manifest → agent docs → tool definitions → MCP。前三个成本低、能立即改善 agent 使用体验。

## 跟踪方式

- 每个版本一个 GitHub milestone；issue 标签建议 `area:spec`、`area:client`、`area:cli`、`area:vite`、`area:ai`、`area:plugins`、`good first issue`。
- 用户可见变更必须带 changeset；发布流程见 [`.agents/skills/releasing/SKILL.md`](./.agents/skills/releasing/SKILL.md)。
- 每个条目的 Definition of Done：测试 + 文档 + changeset + `pnpm build` 后生成物可用。
