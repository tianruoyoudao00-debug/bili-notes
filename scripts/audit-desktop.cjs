const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),dist=path.resolve(process.argv[2]||path.join(root,'dist/win-unpacked'));
const findings=[];
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{const p=path.join(dir,e.name);if(e.isSymbolicLink()){findings.push({rule:'symlink',file:path.relative(dist,p)});return [];}return e.isDirectory()?walk(p):[p];});}
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const all=walk(dist),app=path.join(dist,'resources/app'),tools=path.join(dist,'resources/tools');
for(const p of all){const rel=path.relative(dist,p).replaceAll('\\','/');if(/^resources\/app\/(?:data|work|outputs|output|tools)\//.test(rel)||/(^|\/)(?:\.codex|\.git|auth\.json|settings\.json|transcript\.txt|note\.json|\.env(?:\..*)?)(\/|$)|\.(?:log|mp4|wav|docx|pdf)$/i.test(rel))findings.push({rule:'private-artifact',file:rel});}
const permitted=new Set(['batch.html','batch-queue.cjs','batch-store.cjs','batch.cjs','bili-api.cjs','bili-config.cjs','core.cjs','desktop.cjs','diagrams.cjs','emphasis.cjs','environment.cjs','github.cjs','input.cjs','markdown.cjs','note-pipeline.cjs','notes-layout.cjs','package.json','README.md','repo-snapshot.cjs','repo.html','repo-pipeline.cjs','security.cjs','server.cjs','THIRD_PARTY.md','ui.html','web-extract.cjs','web-pipeline.cjs','web.html','wbi.cjs','window.cjs']);
for(const entry of fs.readdirSync(app,{withFileTypes:true})){
 if(entry.isDirectory()){if(entry.name!=='node_modules')findings.push({rule:'unexpected-app-directory',file:entry.name});continue;}
 if(!permitted.has(entry.name)){findings.push({rule:'unexpected-app-file',file:entry.name});continue;}
 if(entry.name!=='package.json'&&hash(path.join(root,entry.name))!==hash(path.join(app,entry.name)))findings.push({rule:'source-differs',file:entry.name});
}
const manifest=JSON.parse(fs.readFileSync(path.join(tools,'runtime-manifest.json'),'utf8').replace(/^\uFEFF/,''));
const allowed=new Set(['runtime-manifest.json',...manifest.map(x=>x.file)]);
for(const p of walk(tools)){const rel=path.relative(tools,p).replaceAll('\\','/');if(!allowed.has(rel))findings.push({rule:'unexpected-runtime-file',file:rel});}
for(const row of manifest){const p=path.resolve(tools,row.file);if(!p.startsWith(tools+path.sep)||!fs.existsSync(p)||hash(p)!==row.sha256)findings.push({rule:'runtime-integrity',file:row.file});}
const patterns=[['api-key',/\bsk-[A-Za-z0-9_-]{16,}\b/],['github-token',/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/],['private-key',/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],['personal-path',/\b[A-Za-z]:[\\/](?:Users|Dev|codex|nus)[\\/]/i],['cookie',/(?:SESSDATA|bili_jct)\s*[=:]\s*["']?[A-Za-z0-9%_-]{20,}/]];
let scanned=0;
for(const p of all){if(!/\.(?:json|cjs|js|html|md|txt|yml)$/i.test(p)||fs.statSync(p).size>8000000)continue;scanned++;const text=fs.readFileSync(p,'utf8');for(const [rule,re]of patterns)if(re.test(text))findings.push({rule,file:path.relative(dist,p).replaceAll('\\','/')});}
console.log(JSON.stringify({passed:!findings.length,files:all.length,textFilesScanned:scanned,runtimeFilesVerified:manifest.length,findings},null,2));
if(findings.length)process.exitCode=1;
