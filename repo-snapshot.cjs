// 把仓库文件树挑成一份可喂给模型的"仓库快照"：选哪些文件、截断到多少、怎么排版。
// 纯函数，方便单测；不碰网络、不碰磁盘。
const EXCLUDED_DIRS=new Set(['node_modules','dist','build','out','target','vendor','third_party','.git','.venv','venv','__pycache__','.pytest_cache','coverage','.nyc_output','.next','.nuxt','.svelte-kit','Pods','.idea','.vscode','.gradle','bin','obj','.terraform','.cache']);

const LOCKFILES=new Set(['package-lock.json','yarn.lock','pnpm-lock.yaml','npm-shrinkwrap.json','Cargo.lock','poetry.lock','Pipfile.lock','go.sum','Gemfile.lock','composer.lock','bun.lockb','uv.lock']);

const BINARY_EXT=new Set(['png','jpg','jpeg','gif','webp','ico','bmp','psd','woff','woff2','ttf','otf','eot','mp3','mp4','avi','mov','mkv','wav','flac','ogg','pdf','zip','gz','tgz','tar','rar','7z','exe','dll','so','dylib','bin','jar','class','o','a','lib','pyc','pyo','pdb','wasm','map','min.js','min.css','lock','snap','svg','parquet','sqlite','db']);

const MANIFESTS=new Set(['package.json','pyproject.toml','requirements.txt','setup.py','setup.cfg','Pipfile','Cargo.toml','go.mod','pom.xml','build.gradle','build.gradle.kts','settings.gradle','Gemfile','composer.json','mix.exs','pubspec.yaml','CMakeLists.txt','Makefile','Dockerfile','docker-compose.yml','docker-compose.yaml','compose.yml','tsconfig.json','jsconfig.json','vite.config.js','vite.config.ts','webpack.config.js','next.config.js','next.config.mjs','nuxt.config.ts','rollup.config.js','eslint.config.js','.eslintrc','.eslintrc.json','biome.json','ruff.toml','.pre-commit-config.yaml','environment.yml','deno.json','tauri.conf.json','electron-builder.yml']);

const DOC_HINTS=/^(contributing|architecture|design|changelog|install|usage|roadmap|security|code_of_conduct)(\.|$)/i;
const ENTRY_HINTS=/^(index|main|app|server|cli|__main__|program|bootstrap|mod|lib)\.(js|cjs|mjs|ts|tsx|jsx|py|go|rs|java|kt|rb|php|cs|swift|c|cc|cpp|h|hpp)$/i;

function isExcludedPath(path){
  const parts=String(path).split('/');
  if(parts.some(part=>EXCLUDED_DIRS.has(part)))return true;
  const base=parts[parts.length-1]||'';
  if(LOCKFILES.has(base))return true;
  const lower=base.toLowerCase();
  if(BINARY_EXT.has(lower))return true;
  if(/\.(min\.js|min\.css)$/i.test(base))return true;
  if(/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|mp4|zip|pdf)$/i.test(base))return true;
  return false;
}

function languageFor(path){
  const ext=(String(path).split('.').pop()||'').toLowerCase();
  const map={js:'javascript',cjs:'javascript',mjs:'javascript',ts:'typescript',tsx:'tsx',jsx:'jsx',py:'python',go:'go',rs:'rust',java:'java',kt:'kotlin',rb:'ruby',php:'php',cs:'csharp',swift:'swift',c:'c',cc:'cpp',cpp:'cpp',h:'c',hpp:'cpp',sh:'bash',ps1:'powershell',yml:'yaml',yaml:'yaml',json:'json',toml:'toml',md:'markdown',html:'html',css:'css',scss:'scss',vue:'vue',svelte:'svelte',sql:'sql',proto:'protobuf',lua:'lua',dart:'dart',r:'r',jl:'julia'};
  return map[ext]||'text';
}

function scoreFile(path){
  const parts=path.split('/');
  const base=parts[parts.length-1];
  const lower=base.toLowerCase();
  const depth=parts.length;
  let score=0;
  if(/^readme(\.[a-z]+)?$/i.test(base))score+=1000;
  if(MANIFESTS.has(base))score+=900;
  if(/^\.github\/workflows\/.+\.ya?ml$/i.test(path))score+=700;
  if(/^docs?\//i.test(path)&&/\.md$/i.test(base))score+=650;
  if(DOC_HINTS.test(lower)&&/\.md$/i.test(base))score+=600;
  // 入口文件的权重低于"清单/README"，但高于普通源码（避免 index.js 抢在 package.json 前面）
  if(ENTRY_HINTS.test(base))score+=420;
  if(/^(src|lib|app|core|pkg|internal|cmd|server|client)\//i.test(path))score+=120;
  if(/\.(md|rst|txt)$/i.test(base))score+=180;
  if(/\.(test|spec)\.[a-z]+$/i.test(lower)||/(^|\/)(tests?|__tests__|spec)\//i.test(path))score+=90;
  else if(/\.(js|cjs|mjs|ts|tsx|jsx|py|go|rs|java|kt|rb|php|cs|swift|c|cc|cpp|h|hpp|vue|svelte|sql|proto)$/i.test(base))score+=300;
  return score-Math.min(depth,10)*8;
}

// 选出值得喂给模型的文件（按分数排序，受数量/大小/总量预算限制）
function selectFiles(entries,{maxFiles=60,maxFileBytes=60000,subPath=''}={}){
  const prefix=subPath?subPath.replace(/^\/+/,'').replace(/\/+$/,'')+'/':'';
  const candidates=(entries||[])
    .filter(entry=>entry&&entry.type==='blob')
    .filter(entry=>!prefix||entry.path.startsWith(prefix))
    .filter(entry=>!isExcludedPath(entry.path))
    .filter(entry=>Number(entry.size||0)<=maxFileBytes)
    .map(entry=>({...entry,score:scoreFile(entry.path),language:languageFor(entry.path)}))
    .sort((a,b)=>b.score-a.score||a.path.localeCompare(b.path));
  const selected=[];
  let totalBytes=0;
  for(const entry of candidates){
    if(selected.length>=maxFiles)break;
    const size=Number(entry.size||0);
    if(totalBytes+size>maxFileBytes*6)break;
    selected.push(entry);totalBytes+=size;
  }
  return selected;
}

// 目录树文本：优先显示浅层，太多时折叠中间项
function treeText(entries,{maxLines=220,subPath=''}={}){
  const prefix=subPath?subPath.replace(/^\/+/,'').replace(/\/+$/,'')+'/':'';
  const paths=(entries||[])
    .filter(entry=>!prefix||entry.path.startsWith(prefix))
    .filter(entry=>!isExcludedPath(entry.path))
    .map(entry=>entry.path)
    .sort();
  const shown=paths.slice(0,maxLines);
  const lines=shown.map(path=>path.startsWith(prefix)&&prefix?path.slice(prefix.length).replace(/^\/+/,'')||path:path);
  if(paths.length>shown.length)lines.push(`… 其余 ${paths.length-shown.length} 项已省略`);
  return lines.join('\n');
}

function clipText(text,{maxLines=500,maxChars=24000}={}){
  const raw=String(text||'').replace(/\r\n/g,'\n');
  if(raw.includes('\u0000'))return {text:'',binary:true};
  const lines=raw.split('\n');
  let clipped=lines.slice(0,maxLines).join('\n');
  let note='';
  if(lines.length>maxLines)note=`（已截断：原文件 ${lines.length} 行）`;
  if(clipped.length>maxChars){clipped=clipped.slice(0,maxChars);note=`（已截断：原文件 ${raw.length} 字符）`;}
  return {text:clipped,binary:false,note};
}

// 组装成最终喂给模型的快照文本
function buildSnapshot({repo,commit,files,entries,stats={},budgetChars=180000,subPath=''}){
  const head=[
    `# 仓库快照：${repo.fullName||`${repo.owner}/${repo.name}`}`,
    '',
    '## 元数据',
    `- 全名：${repo.fullName||''}`,
    `- 描述：${repo.description||'（仓库没有填写描述）'}`,
    `- 主语言：${repo.language||'未知'} ｜ Stars：${repo.stars??0} ｜ Fork：${repo.forks??0} ｜ 未关闭 Issue：${repo.openIssues??0}`,
    `- 许可证：${repo.license||'未标注'} ｜ 默认分支：${repo.defaultBranch||''} ｜ 最近推送：${repo.pushedAt||''}`,
    repo.topics?.length?`- 主题：${repo.topics.join(', ')}`:'',
    repo.homepage?`- 主页：${repo.homepage}`:'',
    repo.archived?'- 状态：仓库已归档（archived）':'',
    commit?`- 最近提交：${commit.sha} ${commit.message}（${commit.date}）`:'',
    subPath?`- 分析范围：子目录 ${subPath}`:'',
    `- 文件总数：${stats.totalEntries??(entries||[]).length} ｜ 选中文件：${files.length} 个 ｜ 快照字符数：${stats.chars??0}`,
    ''
  ].filter(Boolean).join('\n');

  const parts=[head];
  if(entries?.length){
    parts.push('## 目录结构（已排除依赖、构建产物与二进制）','','```',treeText(entries,{subPath}),'```','');
  }
  parts.push('## 关键文件内容','');
  let used=head.length;
  for(const file of files){
    const clipped=clipText(file.text);
    if(clipped.binary)continue;
    const block=[`### ${file.path}${clipped.note?' '+clipped.note:''}`,`\`\`\`${file.language||languageFor(file.path)}`,clipped.text,'```',''].join('\n');
    if(used+block.length>budgetChars){
      parts.push(`> 快照达到 ${budgetChars} 字符预算，其余文件未包含。`,'');
      break;
    }
    parts.push(block);used+=block.length;
  }
  return {text:parts.join('\n'),chars:used};
}

module.exports={EXCLUDED_DIRS,LOCKFILES,BINARY_EXT,isExcludedPath,languageFor,scoreFile,selectFiles,treeText,clipText,buildSnapshot};
