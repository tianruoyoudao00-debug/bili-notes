# BiliNotes

面向 Windows 的本地视频学习笔记助手。输入 B站 BV 号、B站链接或 YouTube 链接，将字幕、转录和抽样画面整理为可预览、可打印的学习笔记。

## 功能

- 自动识别 B站、b23.tv、YouTube、youtu.be 和 Shorts 单个视频链接。
- 读取字幕；无字幕时可使用本地 Whisper 或 DeepSeek 语音转录。
- 使用本机已登录的 Codex CLI，或独立配置自己的 DeepSeek API Key。
- 支持中文、英文、中英双语，以及详略、字号、字体和排版设置。
- 英文关键词加粗；按内容需要生成架构图、流程图。
- 导出 PDF 和 Word；Word 正文与图注可编辑，公式和图示以图像嵌入。
- 历史笔记按当前配置重新生成，保留原版本。
- 每个任务共用一份视频；成功后默认只留下笔记和转录，可选择保留视频。
- 可选随 B站客户端启动，并复用已有窗口。

## 首次使用

### Windows 安装包（推荐）

1. 在 [GitHub Releases](https://github.com/tianruoyoudao00-debug/bili-notes/releases/latest) 下载 `BiliNotes-Setup-版本号-Windows-x64.exe`，按提示安装。
2. 选择 **Codex → 登录 Codex**，在浏览器登录自己的 Codex / ChatGPT 账号；或选择 **DeepSeek** 并填写自己的 API Key。
3. 输入 BV 号或视频链接，点击生成。

安装包包含界面、Node.js、Chromium、Codex、yt-dlp、FFmpeg、本地 Whisper 和多语言模型。无需另外安装 Python、Node.js、浏览器或命令行工具，也无需安装 Microsoft Word 即可导出 Word 文档。需要 Windows 10/11 64 位、能访问视频及所选模型服务的网络，以及可用的模型账号或 Key；本应用不提供模型额度。

关闭窗口后保留在系统托盘，再次双击快捷方式会恢复同一个窗口。右键托盘图标选择“退出 BiliNotes”可完全退出。“随 B站启动”会在登录 Windows 后后台等待 B站客户端。

笔记与转录保存在 `%APPDATA%/BiliNotes/data/`，更新应用不会覆盖它们。API Key 只在本次运行内存中保留，Codex 使用自己的标准认证目录。安装包不携带维护者的登录信息、Key 或笔记。

当前安装包未作商业代码签名，Windows 首次运行可能显示发布者验证提示。

### 从源码运行（开发者）

1. 安装 **Node.js 22 或更高版本**（推荐当前 LTS）和 **Microsoft Edge**。YouTube 需要本机网络能够访问。
2. 下载仓库源码并解压，双击 `安装或更新工具.cmd`。脚本安装 JavaScript 依赖，并下载 yt-dlp、FFmpeg、Whisper 和多语言 base 模型；首次下载需等待。
3. 双击 `启动笔记助手.vbs`。界面通过本机服务以 Edge 独立窗口打开。
4. 选择模型入口：
   - **Codex**：自行安装 `npm install -g @openai/codex`，运行 `codex login`，使用自己的账号登录。程序调用 CLI，不控制 Codex 桌面聊天窗口。
   - **DeepSeek**：在界面输入自己的 API Key，然后检查连接。Key 仅保留在后台进程内存中。

只使用云端转录时，可在终端运行 `powershell -NoProfile -ExecutionPolicy Bypass -File setup.ps1 -SkipLocalTranscription`，省去本地 Whisper 下载。

## 使用

输入视频链接或 BV 号，按需调整高级选项，再点击生成。支持单个视频或单个分 P，当前每个任务最多两小时，同时处理一个任务。抽样画面为六处代表画面，并非逐帧分析。

历史列表和预览工具栏有“重新生成”按钮。它采用当前配置并复用历史转录；若需要画面且原视频已清理，会重新获取视频。

源码版关闭窗口不会结束后台；完全退出可双击 `停止笔记助手.cmd`。排查源码版启动问题可双击 `启动并显示错误.cmd`。

本版默认监听 **49655**（安装版为 49654，旧版 BiliNotes 为 49653），窗口标题以 `BiliNotes Batch` 开头。因此它可以和之前那份 BiliNotes 同时打开，两个应用不会把对方的窗口当成自己的；端口可用 `BILINOTES_PORT` 覆盖，窗口标题前缀可用 `BILINOTES_WINDOW_TITLE` 覆盖。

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
- 目录位置：源码版为项目 `output/`；安装版为 `%APPDATA%/BiliNotes/output/`（与 `data/` 同级，因为安装目录只读）。可用 `BILINOTES_OUTPUT` 覆盖。
- `INDEX.md` 每完成一条就刷新，汇总日期、标题（链接到对应 md）、时长、播放、状态；末尾列出未完成项及原因。
- 任务记录：`data/batch/{UID}.json`；提取缓存：`data/batch-work/{uuid}/`（成功后只保留 `note.json` 与 `transcript.txt`）。
- 已 `done` 的 BV 号默认跳过，再点「开始批量生成」只补未完成的。
- 重试失败项时，若上次的字幕/画面缓存还在，会直接复用，不再重复请求 B站。
- 关闭程序后重开，中断中的条目显示为失败并注明「运行被中断（可重试）」，点「重试失败任务」即可续跑。

匿名访问时深翻页容易在几十页后被风控；此时列表会保留已取到的部分并给出警告，配置 SESSDATA 或稍后点「重新拉取」可以继续。

## 隐私与数据流

源码仓库仅包含程序源码、测试、说明和构建脚本。Release 安装包另含公开运行组件，不包含账号登录状态、API Key、历史笔记、转录、视频或个人截图。

- 本机服务绑定 `127.0.0.1`，不监听局域网地址。
- API Key 不写入设置文件，也不放进模型提示词；常见密钥格式及已知密钥会从错误信息中遮挡。
- 生成笔记会将选定来源的转录文本、视频信息和抽帧发送给所选模型服务。
- 选择 DeepSeek 云端转录时，会把分段音频发送给 DeepSeek；本地 Whisper 转录不上传音频。
- Codex CLI 自行管理其标准登录状态；本项目不复制该登录文件到仓库。
- 安装版笔记和转录保存在本机 `%APPDATA%/BiliNotes/data/`，源码版保存在项目 `data/`。成功后默认清理临时视频和图像；失败任务保留缓存供排查。
- 批量生成的 Cookie 只在勾选「保存到本机」时写入 `data/bili-config.json`，否则只留在内存；Cookie 不写进笔记、不进提示词、不回传前端。
- 批量笔记写在项目 `output/` 目录（可用 `BILINOTES_OUTPUT` 改路径），不属于 `data/` 缓存。
- 没有遥测或分析上报端点。下载工具、模型及依赖时，会连接对应供应方。

详细说明见 [SECURITY.md](SECURITY.md)。请勿把自己的 `data/`、`.env`、Cookie、登录文件或 API Key 提交到任何仓库。

## 开发与检查

```powershell
npm ci
npm test                                   # 全部测试（含批量功能的 34 个新测试）
npm run test:batch                         # 只跑 Wbi / 队列 / 存储 / Markdown
npm run check:privacy
node scripts/check-bili.cjs 946974         # 线上自检：Wbi 签名、Cookie、投稿分页
npm run test:e2e                           # 端到端：临时服务 + 真实 Codex 生成 2 条笔记（会调用你的模型账号）
npm start
```

`test:e2e` 在临时目录里跑，不会污染项目的 `data/` 与 `output/`；可用 `node scripts/e2e-batch.cjs <UID 或昵称> <视频数>` 指定目标，或用 `E2E_BUDGET_MS` 调整超时。

工具默认从项目 `tools/` 和系统 PATH 查找。可用 `FFMPEG_PATH` 指定 FFmpeg 文件或目录，用 `CODEX_CLI_ENTRY` 指定 Codex CLI 的 JavaScript 入口。

### 批量功能的架构复用

批量生成没有另写一套生成逻辑，仍然只有一条单视频链路：

- `core.cjs` 未改动，仍是 `inspectVideo → obtainTranscript → obtainFrames → generate`。
- 本次把 `server.cjs` 里 `processJob` 的四个步骤抽到 `note-pipeline.cjs`（`prepareVideo` / `composeNote` / `finishTask`），单条生成与批量生成都调用它；`processJob` 现在只是把步骤号与文案接到这个管线上。
- 批量功能只负责排队与产出：`wbi.cjs`（Wbi 签名）、`bili-api.cjs`（UP 搜索/详情/投稿分页，含 App 网关兜底）、`batch-queue.cjs`（两阶段队列、信号量、退避重试）、`batch-store.cjs`（状态持久化）、`batch.cjs`（编排、输出、INDEX）、`markdown.cjs`（note.json → Markdown）。
- 技术栈不变：Electron 外壳 + `127.0.0.1` 本地 HTTP 服务 + 同风格的静态页面；新页面 `batch.html` 由同一个 `server.cjs` 提供 `/batch`，`ui.html` 侧栏只加了一个入口。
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
