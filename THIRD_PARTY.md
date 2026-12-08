# Third-party components

The source repository does not commit third-party executables, model weights or personal documents. The Windows Release installer bundles the public components below, including their applicable license notices under `resources/tools/licenses/` and the Electron distribution notices. User authentication and documents are never build inputs.

| Component | Purpose | Upstream |
| --- | --- | --- |
| docx | Word document creation | https://github.com/dolanmiu/docx |
| KaTeX | Equation rendering | https://github.com/KaTeX/KaTeX |
| Playwright Core / Chromium | Offline PDF and image export | https://github.com/microsoft/playwright |
| Electron | Desktop window and application runtime | https://github.com/electron/electron |
| Node.js | Bundled server and video JavaScript runtime | https://nodejs.org/ |
| OpenAI Codex CLI | Sign in with the user's own account and generate notes | https://github.com/openai/codex |
| Dagre | Diagram layout | https://github.com/dagrejs/dagre |
| yt-dlp | Public video metadata and media retrieval | https://github.com/yt-dlp/yt-dlp |
| FFmpeg | Audio conversion and frame extraction | https://ffmpeg.org/ |
| whisper.cpp | Local transcription | https://github.com/ggml-org/whisper.cpp |
| Whisper weights | Multilingual base model | https://huggingface.co/ggerganov/whisper.cpp |
| Microsoft Visual C++ runtime libraries | App-local dependencies of whisper.cpp | https://learn.microsoft.com/cpp/windows/redistributing-visual-cpp-files |

Consult each upstream project and downloaded distribution for its license and notices. FFmpeg license obligations depend on the selected build and enabled components.

The desktop build uses the **LGPL shared** FFmpeg 8.1 distribution from [FFmpeg-Builds](https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases), separately executed and with replaceable DLLs. Build scripts, patches and dependency source locations are in that upstream repository; FFmpeg source is at [FFmpeg/FFmpeg](https://github.com/FFmpeg/FFmpeg). Its copyright and LGPL text are included in the distribution. The CLI is an independent program; this app does not link to its libraries.

Codex is bundled unmodified from `@openai/codex` 0.149.1 under Apache-2.0. This application is independent of OpenAI, Bilibili and YouTube. Account access, API billing and service terms are provided by their respective services.
