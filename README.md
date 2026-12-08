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

匿名下载受平台权限、地区、网络和平台接口变化影响。无法取得内容时，可在高级选项提供自己的字幕文本。程序不绕过付费、私密内容或其他访问权限。

## 隐私与数据流

源码仓库仅包含程序源码、测试、说明和构建脚本。Release 安装包另含公开运行组件，不包含账号登录状态、API Key、历史笔记、转录、视频或个人截图。

- 本机服务绑定 `127.0.0.1`，不监听局域网地址。
- API Key 不写入设置文件，也不放进模型提示词；常见密钥格式及已知密钥会从错误信息中遮挡。
- 生成笔记会将选定来源的转录文本、视频信息和抽帧发送给所选模型服务。
- 选择 DeepSeek 云端转录时，会把分段音频发送给 DeepSeek；本地 Whisper 转录不上传音频。
- Codex CLI 自行管理其标准登录状态；本项目不复制该登录文件到仓库。
- 安装版笔记和转录保存在本机 `%APPDATA%/BiliNotes/data/`，源码版保存在项目 `data/`。成功后默认清理临时视频和图像；失败任务保留缓存供排查。
- 没有遥测或分析上报端点。下载工具、模型及依赖时，会连接对应供应方。

详细说明见 [SECURITY.md](SECURITY.md)。请勿把自己的 `data/`、`.env`、Cookie、登录文件或 API Key 提交到任何仓库。

## 开发与检查

```powershell
npm ci
npm test
npm run check:privacy
npm start
```

工具默认从项目 `tools/` 和系统 PATH 查找。可用 `FFMPEG_PATH` 指定 FFmpeg 文件或目录，用 `CODEX_CLI_ENTRY` 指定 Codex CLI 的 JavaScript 入口。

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
