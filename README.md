# NoteScribe

面向 Windows 的本地「内容 → 学习笔记」工作台：一段视频、一个 UP 主的整批投稿、一个 GitHub 仓库、一篇网页长文，都能整理成可预览、可打印、可导出的结构化笔记。

> 前身是只做 B站的 BiliNotes；加入 UP 主批量、GitHub 仓库、网页文章后改名为 NoteScribe。环境变量前缀仍沿用 `BILINOTES_*`，旧配置和启动脚本无需改动。

## 功能

- 自动识别 B站、b23.tv、YouTube、youtu.be 和 Shorts 单个视频链接。
- 支持英文视频：优先取视频原语言字幕（yt-dlp `info.language`），没有时 Whisper 按原语言识别；笔记按所选语言书写并保留英文术语原词。
- 每篇笔记最后自动追加「关键概念拆解」章节（3–6 个 definition 面板：术语 + 含义 + 在视频里的作用），仍走原有 schema 与 Markdown/PDF 渲染，格式不变。
- 读取字幕；无字幕时可使用本地 Whisper 或 DeepSeek 语音转录。
- 使用本机已登录的 Codex CLI、DeepSeek API，或学校 SoCLaaS 网关。
- 支持中文、英文、中英双语，以及详略、字号、字体和排版设置。
- 英文关键词加粗；按内容需要生成架构图、流程图。
- 导出 PDF 和 Word；Word 正文与图注可编辑，公式和图示以图像嵌入。
- 历史笔记按当前配置重新生成，保留原版本。
- 每个任务共用一份视频；成功后默认只留下笔记和转录，可选择保留视频。
- 可选随 B站客户端启动，并复用已有窗口。
- **UP 主批量**：输入昵称或 UID，勾选多条投稿，两阶段受控并行批量生成，支持断点续传与重试失败项。
- **GitHub 项目笔记**：输入仓库地址，抓取目录结构与关键文件，生成项目定位、架构、运行方式与阅读顺序。
- **网页文章笔记**：输入文章链接，抽取正文/标题层级/代码块，生成带「依据：小节」溯源的学习笔记。

## 首次使用

### Windows 安装包（推荐）

1. 在 [GitHub Releases](https://github.com/tianruoyoudao00-debug/note-scribe/releases/latest) 下载 `NoteScribe-Setup-版本号-Windows-x64.exe`，按提示安装。
2. 选择 **Codex → 登录 Codex**，在浏览器登录自己的 Codex / ChatGPT 账号；或选择 **DeepSeek** 并填写自己的 API Key。
3. 输入 BV 号或视频链接，点击生成。

安装包包含界面、Node.js、Chromium、Codex、yt-dlp、FFmpeg、本地 Whisper 和多语言模型。无需另外安装 Python、Node.js、浏览器或命令行工具，也无需安装 Microsoft Word 即可导出 Word 文档。需要 Windows 10/11 64 位、能访问视频及所选模型服务的网络，以及可用的模型账号或 Key；本应用不提供模型额度。

关闭窗口后保留在系统托盘，再次双击快捷方式会恢复同一个窗口。右键托盘图标选择“退出 NoteScribe”可完全退出。“随 B站启动”会在登录 Windows 后后台等待 B站客户端。

笔记与转录保存在 `%APPDATA%/NoteScribe/data/`，更新应用不会覆盖它们。API Key 只在本次运行内存中保留，Codex 使用自己的标准认证目录。安装包不携带维护者的登录信息、Key 或笔记。

当前安装包未作商业代码签名，Windows 首次运行可能显示发布者验证提示。

### 从源码运行（开发者）

1. 安装 **Node.js 22 或更高版本**（推荐当前 LTS）和 **Microsoft Edge**。YouTube 需要本机网络能够访问。
2. 下载仓库源码并解压，双击 `安装或更新工具.cmd`。脚本安装 JavaScript 依赖，并下载 yt-dlp、FFmpeg、Whisper 和多语言 base 模型；首次下载需等待。
3. 双击 `启动笔记助手.vbs`。界面通过本机服务以 Edge 独立窗口打开。
4. 选择模型入口：
   - **Codex**：自行安装 `npm install -g @openai/codex`，运行 `codex login`，使用自己的账号登录。程序调用 CLI，不控制 Codex 桌面聊天窗口。
   - **DeepSeek**：在界面输入自己的 API Key，然后检查连接。Key 仅保留在后台进程内存中。
   - **SoCLaaS**：学校（NUS SoC）的免费 OpenAI 兼容网关。设置环境变量 `SOCLAAS_API_KEY` 即可；默认模型 `deepseek-v4.1-flash`（1M 上下文），可用 `SOCLAAS_BASE_URL` 覆盖网关地址。Codex 额度用尽时的备选。

只使用云端转录时，可在终端运行 `powershell -NoProfile -ExecutionPolicy Bypass -File setup.ps1 -SkipLocalTranscription`，省去本地 Whisper 下载。

## 使用

输入视频链接或 BV 号，按需调整高级选项，再点击生成。支持单个视频或单个分 P，当前每个任务最多两小时，同时处理一个任务。抽样画面为六处代表画面，并非逐帧分析。

历史列表和预览工具栏有“重新生成”按钮。它采用当前配置并复用历史转录；若需要画面且原视频已清理，会重新获取视频。

源码版关闭窗口不会结束后台；完全退出可双击 `停止笔记助手.cmd`。排查源码版启动问题可双击 `启动并显示错误.cmd`。

本版默认监听 **49655**（安装版为 49654，旧版 BiliNotes 为 49653），窗口标题以 `NoteScribe` 开头。因此它可以和旧版 BiliNotes 同时打开，两个应用不会把对方的窗口当成自己的；端口可用 `BILINOTES_PORT` 覆盖，窗口标题前缀可用 `BILINOTES_WINDOW_TITLE` 覆盖。

匿名下载受平台权限、地区、网络和平台接口变化影响。无法取得内容时，可在高级选项提供自己的字幕文本。程序不绕过付费、私密内容或其他访问权限。

## UP 主批量生成

除了单个视频，还可以把一个 UP 主的多条投稿一次性排队生成笔记。界面左侧「UP 主批量」进入 `/batch` 页面，单条生成页面不受影响。

1. 输入 **UP 主昵称** 或 **纯数字 UID**：纯数字直接查该 UID 的详情；昵称调用 B站用户搜索接口，返回候选列表（昵称、UID、头像、粉丝数），点选确认。
2. 确认后自动分页拉取该 UP 主的全部投稿（翻页间 0.5~1s 随机延迟），列表显示标题、BV 号、时长、发布时间、播放量。
3. 支持勾选框多选、全选 / 反选 / 清空、标题关键词过滤、按「最新发布」或「最多播放」排序。
4. 点「开始批量生成」后，每个视频的状态实时变化：`pending → fetching → generating → done / failed`。
5. 失败项可点「重试失败任务」，运行中可点「停止」（进行中的视频结束当前步骤，未开始的保持待处理）。

### Cookie 配置（强烈建议）

匿名也能工作，但 B站 对投稿列表接口有风控（`-352 风控校验失败` / `-412 request was banned`）。配置 `SESSDATA` 后成功率明显提高。三种方式任选一种，优先级从高到低：

| 方式 | 写法 | 生效范围 |
|---|---|---|
| 环境变量 | `BILI_SESSDATA=<SESSDATA 的值>`，或 `BILINOTES_BILI_COOKIE="SESSDATA=...; bili_jct=..."` | 启动即生效 |
| 配置文件 | `data/bili-config.json` 里的 `"cookie"` 字段 | 持久保存 |
| 界面填写 | 批量页「接口与并发设置」，可勾选「保存到本机」 | 默认只在内存，重启失效 |

只填 SESSDATA 的值也可以，程序会自动补成 `SESSDATA=...`。Cookie 只发往 `api.bilibili.com` / `app.bilibili.com`，不写进笔记、不进模型提示词、不会回传到前端（界面只显示掩码）。自检命令：

```powershell
node scripts/check-bili.cjs 946974          # 签名 + Cookie 状态 + 投稿第一页
node scripts/check-bili.cjs "影视飓风" --pages 3
```

### 并发参数

| 参数 | 环境变量 / 配置键 | 默认 | 允许范围 | 作用 |
|---|---|---|---|---|
| 提取并发 | `BILINOTES_FETCH_CONCURRENCY` / `fetchConcurrency` | 1 | 1~2 | 获取视频信息、字幕、音频（Fetch Worker） |
| 生成并发 | `BILINOTES_GENERATE_CONCURRENCY` / `generateConcurrency` | 3 | 1~8 | 调用模型生成笔记（LLM Worker，信号量控制） |
| 重试次数 | `BILINOTES_RETRIES` / `retries` | 3 | 0~6 | 失败后指数退避重试（2s → 4s → 8s） |
| 提取间隔 | `fetchGapMinMs` / `fetchGapMaxMs` | 1500~3500ms | — | 每个视频开始提取前的随机间隔 |
| 翻页间隔 | `pageGapMinMs` / `pageGapMaxMs` | 500~1000ms | — | 投稿列表分页之间的随机间隔 |
| 最多翻页 | `BILINOTES_MAX_PAGES` / `maxPages` | 60 | 1~200 | 每页 20（App 接口）/ 30（网页接口）条 |

配置读取顺序：环境变量 > `data/bili-config.json` > 默认值。改完重启生效。

### 输出与断点续传

```
output/{UP昵称}_{UID}/{发布日期}_{清洗后的标题}_{BV号}.md
output/{UP昵称}_{UID}/INDEX.md
```

- 标题清洗：去掉 Windows 非法字符 `\ / : * ? " < > |`，压缩空白，最长 60 字；日期取 B站 发布时间（本地时区）。
- 目录位置：源码版为项目 `output/`；安装版为 `%APPDATA%/NoteScribe/output/`（与 `data/` 同级，因为安装目录只读）。可用 `BILINOTES_OUTPUT` 覆盖。
- `INDEX.md` 每完成一条就刷新，汇总日期、标题（链接到对应 md）、时长、播放、状态；末尾列出未完成项及原因。
- 任务记录：`data/batch/{UID}.json`；提取缓存：`data/batch-work/{uuid}/`（成功后只保留 `note.json` 与 `transcript.txt`）。
- 已 `done` 的 BV 号默认跳过，再点「开始批量生成」只补未完成的。
- 重试失败项时，若上次的字幕/画面缓存还在，会直接复用，不再重复请求 B站。
- 关闭程序后重开，中断中的条目显示为失败并注明「运行被中断（可重试）」，点「重试失败任务」即可续跑。

匿名访问时深翻页容易在几十页后被风控；此时列表会保留已取到的部分并给出警告，配置 SESSDATA 或稍后点「重新拉取」可以继续。

## GitHub 项目笔记

界面左侧「GitHub 项目」（`/repo`）：输入仓库地址，生成一份给"要跑起来并继续改代码"的人看的项目笔记。

1. 输入 `https://github.com/owner/repo`、`github.com/owner/repo` 或直接 `owner/repo`；也支持带分支/子目录的链接（`/tree/dev/packages/web`）。
2. 可选填分支/Tag、只看某个子目录（适合 monorepo）。
3. 点「生成项目笔记」，进度按 5 步显示：读取仓库信息 → 读取文件树 → 拉取关键文件 → 生成笔记 → 保存。
4. 生成后可在页面里预览（与视频笔记同一套排版）、导出 **Markdown / PDF / Word**，或在历史列表里回看。

### 快照是怎么挑文件的

- 先排除依赖与产物目录（`node_modules`、`dist`、`build`、`vendor`、`target`…）、锁文件、二进制与超大文件（>60KB）。
- 再按权重排序：README > 清单文件（`package.json` / `pyproject.toml` / `Cargo.toml` / `Dockerfile`…）> CI 工作流 > docs > 入口文件 > 普通源码 > 测试。
- 最多 60 个文件、快照上限 18 万字符；单文件超过 500 行会被截断并标注"原文件 N 行"。
- 大仓库的文件树被 GitHub 截断时会明确提示，快照只覆盖前一部分。

### GitHub Token（可选）

公开仓库不需要 Token；私有仓库或想提高 API 配额时再填。

| 方式 | 写法 | 说明 |
|---|---|---|
| 环境变量 | `GITHUB_TOKEN` / `GH_TOKEN` | 启动即生效 |
| 配置文件 | `data/github-config.json` 的 `token` 字段 | 界面勾选「保存到本机」时写入 |
| 界面填写 | GitHub 项目页下方 | 默认只在内存 |

只读权限（`public_repo` 或 `repo:read`）就够。公开仓库的文件内容走 `raw.githubusercontent.com`（不占 API 配额），私有仓库走 contents API。

### 输出

```
output/github/{owner}_{repo}/{日期}_{笔记标题}.md
output/github/{owner}_{repo}/INDEX.md
```

- `data/repo-notes.json` 记录历史（标题、路径、快照规模、提交号）；`data/repo-work/{uuid}/` 保留 `snapshot.md` 与 `note.json`，便于回看与排查。
- 笔记里的关键结论都要求标注来源文件（`（依据：src/server.cjs）`），没有依据的内容会写"快照未包含"，避免模型编造。

## 网页文章笔记

界面左侧「网页文章」（`/web`）：输入技术博客或文档链接，生成带溯源的学习笔记（例如 JavaGuide 这类长文）。

1. 粘贴 URL（`https://` 可省略），点「生成文章笔记」。
2. 进度 4 步：抓取网页 → 抽取正文 → 生成笔记 → 保存。
3. 生成后可预览、导出 Markdown / PDF / Word；同一站点累积成 `INDEX.md`。

### 抽取规则

- 正文容器优先 `<article>` → `<main>` → 含 `article/post/content/markdown` 的容器 → `<body>`。
- 去掉导航、侧栏、页脚、评论、作者/字数条、目录、面包屑；保留标题层级、段落、列表、引用、表格、代码块（带语言标记）与行内样式。
- 按 `Content-Type` 或 `<meta charset>` 解码（GBK 等也能读）；HTML 实体统一解码。
- 正文上限 16 万字符；不足 400 字符判定为登录墙 / 纯前端渲染并直接报错，不生成空笔记。

### 安全与边界

- 只抓 `http(s)`；拒绝本机与内网地址（`localhost`、`127.`、`10.`、`192.168.`、`172.16-31`、`169.254`）。
- 单次只取一个页面，不爬站内链接、不执行页面脚本。
- 需要登录、验证码或纯 JS 渲染的页面抓不到正文（会明确报错）。

### 输出

```
output/web/{域名}/{日期}_{标题}.md
output/web/{域名}/INDEX.md
```

`data/web-notes.json` 记历史；`data/web-work/{uuid}/` 留 `article.md`（抽取后的正文）、`page.json`（元数据）与 `note.json`，方便排查"这篇为什么没抽全"。

## 隐私与数据流

源码仓库仅包含程序源码、测试、说明和构建脚本。Release 安装包另含公开运行组件，不包含账号登录状态、API Key、历史笔记、转录、视频或个人截图。

- 本机服务绑定 `127.0.0.1`，不监听局域网地址。
- API Key 不写入设置文件，也不放进模型提示词；常见密钥格式及已知密钥会从错误信息中遮挡。
- 生成笔记会将选定来源的转录文本、视频信息和抽帧发送给所选模型服务。
- 选择 DeepSeek 云端转录时，会把分段音频发送给 DeepSeek；本地 Whisper 转录不上传音频。
- Codex CLI 自行管理其标准登录状态；本项目不复制该登录文件到仓库。
- 安装版笔记和转录保存在本机 `%APPDATA%/NoteScribe/data/`，源码版保存在项目 `data/`。成功后默认清理临时视频和图像；失败任务保留缓存供排查。
- 批量生成的 Cookie 只在勾选「保存到本机」时写入 `data/bili-config.json`，否则只留在内存；Cookie 不写进笔记、不进提示词、不回传前端。
- 批量笔记写在项目 `output/` 目录（可用 `BILINOTES_OUTPUT` 改路径），不属于 `data/` 缓存。
- 没有遥测或分析上报端点。下载工具、模型及依赖时，会连接对应供应方。

详细说明见 [SECURITY.md](SECURITY.md)。请勿把自己的 `data/`、`.env`、Cookie、登录文件或 API Key 提交到任何仓库。

## 开发与检查

```powershell
npm ci
npm test                                   # 全部测试（104 项）
npm run test:batch                         # 只跑 Wbi / 队列 / 存储 / Markdown
npm run test:repo                          # 只跑 GitHub 地址解析 / 快照 / 提示词 / SoCLaaS 入口
npm run test:web                           # 只跑 HTML 抽取 / 网页提示词 / 服务层
npm run check:privacy
node scripts/check-bili.cjs 946974         # 线上自检：Wbi 签名、Cookie、投稿分页
npm run test:e2e                           # 端到端：临时服务 + 真实模型生成 2 条视频笔记
npm run test:repo:e2e                      # 端到端：真实仓库 → 快照 → 项目笔记
npm run test:web:e2e                       # 端到端：真实文章 → 抽取 → 文章笔记
node scripts/smoke-repo-ui.cjs              # /repo 页面冒烟（Playwright + 截图）
node scripts/smoke-web-ui.cjs               # /web 页面冒烟
npm start
```

`test:e2e` / `test:repo:e2e` / `test:web:e2e` 都在临时目录里跑，不会污染项目的 `data/` 与 `output/`。三个端到端都支持 `E2E_PROVIDER=soclaas` 走学校网关（需要 `SOCLAAS_API_KEY`），默认走本机 Codex。

工具默认从项目 `tools/` 和系统 PATH 查找。可用 `FFMPEG_PATH` 指定 FFmpeg 文件或目录，用 `CODEX_CLI_ENTRY` 指定 Codex CLI 的 JavaScript 入口。

### 批量功能的架构复用

批量生成没有另写一套生成逻辑，仍然只有一条单视频链路：

- `core.cjs` 的 `inspectVideo → obtainTranscript → obtainFrames → generate` 是唯一生成链路；本次给 `generate` 加了一个可选的 `options.prompt`，让仓库笔记复用同一套模型调用、JSON schema 与图示校验。
- 本次把 `server.cjs` 里 `processJob` 的四个步骤抽到 `note-pipeline.cjs`（`prepareVideo` / `composeNote` / `finishTask`），单条生成、批量生成、仓库笔记都调用它；`processJob` 现在只是把步骤号与文案接到这个管线上。
- 批量功能只负责排队与产出：`wbi.cjs`（Wbi 签名）、`bili-api.cjs`（UP 搜索/详情/投稿分页，含 App 网关兜底）、`batch-queue.cjs`（两阶段队列、信号量、退避重试）、`batch-store.cjs`（状态持久化）、`batch.cjs`（编排、输出、INDEX）、`markdown.cjs`（note.json → Markdown）。
- 仓库笔记同理：`github.cjs`（地址解析 + 只读 API/raw）、`repo-snapshot.cjs`（选文件、截断、拼快照）、`repo-pipeline.cjs`（编排 + 仓库提示词 + 输出），生成仍走 `composeNote`。
- 模型入口有三个：Codex CLI、DeepSeek 官方 API、SoCLaaS 网关（`SOCLAAS_API_KEY`），都在 `core.cjs` 的 `generate` 里分支。
- 技术栈不变：Electron 外壳 + `127.0.0.1` 本地 HTTP 服务 + 同风格的静态页面；新页面 `batch.html` / `repo.html` 由同一个 `server.cjs` 提供 `/batch`、`/repo`。
- 单元测试沿用 `node --test` 与 `*.test.cjs` 约定，与原有测试一起被 `npm test` 收集。

### 构建 Windows 安装包

在 Windows x64、Node.js 24 LTS 下运行：

```powershell
npm ci
powershell -NoProfile -ExecutionPolicy Bypass -File setup.ps1
npm run desktop:prepare
npm run desktop:build
```

`desktop:prepare` 只从工具白名单、固定版本 npm 依赖和上游下载建立 `work/runtime/tools/`，不会复制 `data/` 或认证目录。输出位于 `dist/`；工具清单附带 SHA-256。离线导出使用独立 Chromium。

验证解包后的程序：`node scripts/smoke-desktop.cjs`。可加 `--live-model` 使用本机已登录 Codex 验证完整生成，该选项会调用自己的模型账号。

仓库不附带依赖二进制、下载的视频、测试生成的文档或任何个人示例。第三方依赖信息见 [THIRD_PARTY.md](THIRD_PARTY.md)。
