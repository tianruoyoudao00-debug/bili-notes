const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const C=require('./core.cjs');
const P=require('./note-pipeline.cjs');
const biliConfig=require('./bili-config.cjs');
const {createBatchService}=require('./batch.cjs');
const {createRepoService}=require('./repo-pipeline.cjs');
const {createWebService,normalizeUrl}=require('./web-pipeline.cjs');
const {parseRepoInput}=require('./github.cjs');
const {redactSecrets}=require('./security.cjs');
const {createWindowManager}=require('./window.cjs');
const {chromium}=require('playwright-core');
// 批量版与旧版并存：源码版用 49655，安装版由 desktop.cjs 指定 49654，都不与旧版的 49653 冲突。
const PORT=Number(process.env.BILINOTES_PORT)||49655,HOST='127.0.0.1',BASE=`http://${HOST}:${PORT}`;
const jobs=new Map(); let apiKey=process.env.DEEPSEEK_API_KEY||'';let watchTimer,wasBili=false;
let sessionCookie='';
let repoSessionToken='';
const batch=createBatchService({dataDir:C.DATA,outputRoot:process.env.BILINOTES_OUTPUT,log:()=>{}});
const repo=createRepoService({dataDir:C.DATA,outputRoot:process.env.BILINOTES_OUTPUT,log:()=>{}});
const web=createWebService({dataDir:C.DATA,outputRoot:process.env.BILINOTES_OUTPUT,log:()=>{}});
function githubToken(){
  if(repoSessionToken)return {token:repoSessionToken,source:'session'};
  if(process.env.GITHUB_TOKEN)return {token:process.env.GITHUB_TOKEN,source:'env:GITHUB_TOKEN'};
  if(process.env.GH_TOKEN)return {token:process.env.GH_TOKEN,source:'env:GH_TOKEN'};
  try{
    const saved=JSON.parse(fs.readFileSync(path.join(C.DATA,'github-config.json'),'utf8'));
    if(saved.token)return {token:saved.token,source:'file'};
  }catch{}
  return {token:'',source:'none'};
}
function biliSettings(){
  const loaded=biliConfig.loadConfig({dataDir:C.DATA});
  // 界面里临时填写的 Cookie 优先于配置文件，且默认不落盘。
  return sessionCookie?{...loaded,cookie:sessionCookie,cookieSource:'session',hasCookie:true}:loaded;
}
const configPath=path.join(C.DATA,'settings.json');
let config={provider:'codex',language:'zh',depth:'standard',frames:true,timestamps:true,font:'serif',fontSize:10.5,spacing:'compact',accent:'#285b94',transcriber:'auto',keepVideo:false,diagrams:true,watch:false};
try{const saved=JSON.parse(fs.readFileSync(configPath,'utf8'));for(const key of Object.keys(config))if(Object.hasOwn(saved,key))config[key]=saved[key];}catch{}
function save(){fs.writeFileSync(configPath,JSON.stringify(config,null,2));}
const openApp=process.send?async()=>{process.send({type:'open'});return 'opened';}:createWindowManager();
async function watchBili(){
  try{const text=await C.run('powershell.exe',['-NoProfile','-NonInteractive','-Command',"[bool](Get-Process -Name '哔哩哔哩','bilibili' -ErrorAction SilentlyContinue)"],{timeout:5000});const on=/True/i.test(text);if(on&&!wasBili)await openApp();wasBili=on;}catch{}
}
function setWatch(enabled){
  if(process.send){process.send({type:'watch',enabled});if(enabled&&!watchTimer){watchBili();watchTimer=setInterval(watchBili,5000);}else if(!enabled){clearInterval(watchTimer);watchTimer=null;wasBili=false;}return;}
  const startup=path.join(process.env.APPDATA,'Microsoft/Windows/Start Menu/Programs/Startup/NoteScribe.vbs');
  if(enabled){
    const script='Set s=CreateObject("WScript.Shell")\r\ns.Run """'+process.execPath.replace(/"/g,'""')+'"" ""'+path.join(C.ROOT,'server.cjs')+'"" --watch", 0, False\r\n';
    fs.writeFileSync(startup,script);if(!watchTimer){watchBili();watchTimer=setInterval(watchBili,5000);}
  }else{if(fs.existsSync(startup))fs.unlinkSync(startup);if(watchTimer)clearInterval(watchTimer);watchTimer=null;wasBili=false;}
}
function jobState(j,step,message){message=redactSecrets(message,[apiKey]);j.step=step;j.message=message;j.updated=Date.now();j.logs.push({time:new Date().toISOString(),message});}
async function processJob(j,settings,key,reuse=null){
  try{
    const dir=path.join(C.DATA,j.id);fs.mkdirSync(dir,{recursive:true});
    const log=message=>jobState(j,j.step,message);
    const step=(number,message)=>jobState(j,number,message);
    // 单条生成的四个步骤都在 note-pipeline 里，批量队列复用同一份实现。
    const prepared=await P.prepareVideo({input:j.input,dir,settings,key,reuse,log,step});
    const note=await P.composeNote({
      ...prepared,settings,key,dir,log,step,
      decorate:value=>{if(reuse||j.regeneratedFrom)value.regeneratedFrom=reuse?.id||j.regeneratedFrom;}
    });
    let message='笔记已完成，视频和临时缓存已清理';
    try{
      const cleaned=P.finishTask(dir,!!settings.keepVideo);
      if(cleaned.retainedVideo)message='笔记已完成，已保留一份视频，其余缓存已清理';
      if(cleaned.skipped.length)message='笔记已完成；有未知目录未自动清理';
    }catch(e){message='笔记已完成，但缓存清理未完成：'+e.message;}
    jobState(j,5,message);j.status='done';j.title=note.title;
  }catch(e){j.status='error';jobState(j,j.step,redactSecrets(e.message,[key,apiKey]));}
  finally{delete j.input;}
}
function json(res,data,status=200){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function body(req){let text='';for await(const b of req){text+=b.toString('utf8');if(text.length>2000000)throw Error('输入内容过长');}return text?JSON.parse(text):{};}
function noteFor(id){if(!/^[a-f0-9-]{36}$/.test(id))throw Error('笔记编号无效');return JSON.parse(fs.readFileSync(path.join(C.DATA,id,'note.json'),'utf8'));}
function regenerationSource(id){
  const note=noteFor(id),dir=path.join(C.DATA,id);
  const input=note.meta?.url||note.meta?.id;
  if(!input)throw Error('这份历史笔记缺少原视频地址，请重新输入链接。');
  const target=C.normalize(input);
  const transcriptFile=path.join(dir,'transcript.txt');
  const transcript=fs.existsSync(transcriptFile)?fs.readFileSync(transcriptFile,'utf8').trim():'';
  const manual=String(note.source||'').startsWith('手动')||!!note.settings?.transcript;
  if(manual&&!transcript)throw Error('手动字幕已丢失，请重新粘贴转录文本。');
  const media=fs.readdirSync(dir,{withFileTypes:true}).find(e=>e.isFile()&&/^video\.(mp4|mkv|webm|flv|mov)$/i.test(e.name));
  return {id,note,input:target.url,transcript,manual,videoFile:media?path.join(dir,media.name):''};
}
async function pdfBuffer(note){
  const browser=await chromium.launch(require('./environment.cjs').browserOptions());
  try{const page=await browser.newPage();await page.goto(BASE+'/blank');await page.setContent(C.noteHTML(note),{waitUntil:'networkidle'});await page.evaluate(()=>document.fonts.ready);return await page.pdf({format:'A4',printBackground:true,displayHeaderFooter:true,headerTemplate:'<span></span>',footerTemplate:'<div style="width:100%;text-align:center;font-size:9px"><span class="pageNumber"></span></div>',preferCSSPageSize:true});}finally{await browser.close();}
}
// 仓库笔记 / 网页笔记共用：从 note.json 渲染 PDF 或 Word
async function sendNoteExport(res,noteJsonPath,title,format){
  const note=JSON.parse(fs.readFileSync(noteJsonPath,'utf8'));
  const data=format==='pdf'?await pdfBuffer(note):await C.wordBuffer(note);
  const name=`${String(title||'note').replace(/[\\/:*?"<>|]/g,' ').slice(0,60)}.${format}`;
  res.writeHead(200,{
    'Content-Type':format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(name)}`
  });
  res.end(data);
}
async function handler(req,res){
 try{
  if(![`${HOST}:${PORT}`,`localhost:${PORT}`].includes(req.headers.host)){res.writeHead(403);return res.end();}
  const url=new URL(req.url,BASE);const route=url.pathname;
  if(req.method==='POST'&&(req.headers['x-bilinotes']!=='1'||(req.headers.origin&&![BASE,`http://localhost:${PORT}`].includes(req.headers.origin))))return json(res,{error:'请求来源无效'},403);
  if(route==='/api/health')return json(res,{app:'BiliNotes',ready:true});
  if(route==='/api/activate'&&req.method==='POST'){
    const b=await body(req);
    if(b.watch&&!config.watch){config.watch=true;save();setWatch(true);}
    const result=b.open?await openApp({focus:true}):'background';
    return json(res,{ok:true,result});
  }
  if(route==='/api/settings'&&req.method==='GET')return json(res,{...config,keyReady:!!apiKey,codexFound:!!C.findCodex()});
  if(route==='/api/settings'&&req.method==='POST'){
    const b=await body(req);if(typeof b.apiKey==='string')apiKey=b.apiKey.trim();
    for(const k of Object.keys(config))if(k in b)config[k]=b[k];
    if(!['codex','deepseek','soclaas'].includes(config.provider))throw Error('模型入口无效');
    if(!['zh','en','bilingual'].includes(config.language))throw Error('笔记语言无效');
    save();setWatch(!!config.watch);return json(res,{ok:true,keyReady:!!apiKey});
  }
  if(route==='/api/model-check'&&req.method==='POST'){
    if(config.provider==='codex'){
      const entry=C.findCodex();if(!entry)throw Error('未找到 Codex CLI');
      const cmd=require('./environment.cjs').codexCommand(['login','status']);
      const output=await C.run(cmd.exe,cmd.args,{timeout:10000});
      return json(res,{message:output.trim()||'Codex 已登录'});
    }
    if(config.provider==='soclaas'){
      const base=String(process.env.SOCLAAS_BASE_URL||'https://soclaas-api.comp.nus.edu.sg/v1').replace(/\/+$/,'');
      const soclaasKey=apiKey||process.env.SOCLAAS_API_KEY;
      if(!soclaasKey)throw Error('缺少 SOCLAAS_API_KEY 环境变量');
      const models=await C.getJSON(base+'/models',{headers:{Authorization:`Bearer ${soclaasKey}`}});
      const chat=(models.data||[]).filter(m=>(m.soclaas?.capabilities||[]).includes('chat'));
      return json(res,{message:`SoCLaaS 可用，${chat.length} 个 chat 模型（当前 ${config.soclaasModel||'deepseek-v4.1-flash'}）`});
    }
    if(!apiKey)throw Error('尚未输入 API Key');
    await C.getJSON('https://api.deepseek.com/models',{headers:{Authorization:`Bearer ${apiKey}`}});return json(res,{message:'DeepSeek Key 已通过连接检查'});
  }
  if(route==='/api/codex-login'&&req.method==='POST'){
    const cmd=require('./environment.cjs').codexCommand(['login']);
    await C.run(cmd.exe,cmd.args,{timeout:300000});return json(res,{message:'Codex 登录成功，可以开始生成笔记。'});
  }
  if(route==='/api/bili/config'&&req.method==='GET')return json(res,biliConfig.publicConfig(biliSettings()));
  if(route==='/api/bili/cookie'&&req.method==='POST'){
    const b=await body(req);
    const cookie=biliConfig.parseCookie(b.cookie);
    if(!/SESSDATA=/i.test(cookie))throw Error('Cookie 至少需要包含 SESSDATA=...');
    sessionCookie=cookie;
    if(b.persist)biliConfig.writeFileConfig(C.DATA,{cookie});
    return json(res,{ok:true,persisted:!!b.persist,cookieMask:biliConfig.maskCookie(cookie)});
  }
  if(route==='/api/bili/resolve'&&req.method==='POST'){
    const b=await body(req);
    return json(res,await batch.resolveUp(String(b.query||'').trim(),biliSettings()));
  }
  if(route==='/api/bili/user'&&req.method==='POST'){
    const b=await body(req);
    return json(res,await batch.userCard(b.mid,biliSettings()));
  }
  if(route==='/api/bili/videos'&&req.method==='POST'){
    const b=await body(req);
    return json(res,batch.startListing({mid:b.mid,order:b.order==='click'?'click':'pubdate',resume:!!b.resume,config:biliSettings()}));
  }
  if(route==='/api/bili/videos'&&req.method==='GET')return json(res,batch.getListing(url.searchParams.get('mid')));
  if(route==='/api/batch'&&req.method==='GET')return json(res,batch.list());
  if(route==='/api/batch'&&req.method==='POST'){
    const b=await body(req);
    if(config.provider==='deepseek'&&!apiKey)throw Error('请先在模型设置填写 API Key');
    return json(res,batch.start({
      up:b.up||{mid:b.mid,name:b.name,face:b.face},
      videos:Array.isArray(b.videos)?b.videos:[],
      order:b.order==='click'?'click':'pubdate',
      retryFailed:!!b.retryFailed,
      settings:{...config},key:apiKey,config:biliSettings()
    }),202);
  }
  const batchRoute=route.match(/^\/api\/batch\/(\d+)(?:\/(retry|cancel))?$/);
  if(batchRoute){
    const mid=batchRoute[1],action=batchRoute[2];
    if(!action&&req.method==='GET')return json(res,batch.getState(mid,biliSettings()));
    if(action==='retry'&&req.method==='POST'){
      await body(req);
      if(config.provider==='deepseek'&&!apiKey)throw Error('请先在模型设置填写 API Key');
      return json(res,batch.retry(mid,{settings:{...config},key:apiKey,config:biliSettings()}),202);
    }
    if(action==='cancel'&&req.method==='POST'){await body(req);return json(res,batch.cancel(mid));}
  }
  if(route==='/api/repo/config'&&req.method==='GET'){
    const {token,source}=githubToken();
    return json(res,{hasToken:!!token,tokenSource:source,provider:config.provider,language:config.language});
  }
  if(route==='/api/repo/token'&&req.method==='POST'){
    const b=await body(req);
    const value=String(b.token||'').trim();
    if(!value)throw Error('Token 不能为空。');
    repoSessionToken=value;
    if(b.persist){
      fs.mkdirSync(C.DATA,{recursive:true});
      fs.writeFileSync(path.join(C.DATA,'github-config.json'),JSON.stringify({token:value},null,2),{encoding:'utf8',mode:0o600});
    }
    return json(res,{ok:true,persisted:!!b.persist});
  }
  if(route==='/api/repo/jobs'&&req.method==='POST'){
    const b=await body(req);
    parseRepoInput(b.input);
    if(config.provider==='deepseek'&&!apiKey)throw Error('请先在模型设置填写 API Key');
    const {token}=githubToken();
    return json(res,repo.start({input:b.input,ref:b.ref||'',subPath:b.subPath||'',settings:{...config},key:apiKey,token}),202);
  }
  if(route==='/api/repo/jobs'&&req.method==='GET')return json(res,{running:repo.running()});
  const repoJob=route.match(/^\/api\/repo\/jobs\/([a-f0-9-]{36})$/);
  if(repoJob&&req.method==='GET'){
    const state=repo.get(repoJob[1]);
    return state?json(res,state):json(res,{error:'任务不存在'},404);
  }
  if(route==='/api/repo/notes'&&req.method==='GET')return json(res,repo.list());
  // 仓库笔记导出：与视频笔记共用同一套渲染（noteHTML / PDF / Word）
  const repoExport=route.match(/^\/api\/repo\/notes\/([a-f0-9-]{36})\/export\.(pdf|docx)$/);
  if(repoExport&&req.method==='GET'){
    const [,id,format]=repoExport;
    const record=repo.noteFor(id);
    return sendNoteExport(res,record.noteJsonPath,record.title,format);
  }
  const repoNote=route.match(/^\/api\/repo\/notes\/([a-f0-9-]{36})(?:\/(preview|markdown))?$/);
  if(repoNote&&req.method==='GET'){
    const [,id,kind]=repoNote;
    const record=repo.noteFor(id);
    if(kind==='preview'){
      const note=JSON.parse(fs.readFileSync(record.noteJsonPath,'utf8'));
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
      return res.end(C.noteHTML(note));
    }
    if(kind==='markdown'){
      res.writeHead(200,{'Content-Type':'text/markdown; charset=utf-8','Content-Disposition':`attachment; filename="${encodeURIComponent(path.basename(record.notePath))}"`});
      return res.end(fs.readFileSync(record.notePath));
    }
    return json(res,{...record,exists:fs.existsSync(record.notePath)});
  }
  if(route==='/api/web/jobs'&&req.method==='POST'){
    const b=await body(req);
    normalizeUrl(b.url);
    if(config.provider==='deepseek'&&!apiKey)throw Error('请先在模型设置填写 API Key');
    return json(res,web.start({url:b.url,settings:{...config},key:apiKey}),202);
  }
  if(route==='/api/web/jobs'&&req.method==='GET')return json(res,{running:web.running()});
  const webJob=route.match(/^\/api\/web\/jobs\/([a-f0-9-]{36})$/);
  if(webJob&&req.method==='GET'){
    const state=web.get(webJob[1]);
    return state?json(res,state):json(res,{error:'任务不存在'},404);
  }
  if(route==='/api/web/notes'&&req.method==='GET')return json(res,web.list());
  const webExport=route.match(/^\/api\/web\/notes\/([a-f0-9-]{36})\/export\.(pdf|docx)$/);
  if(webExport&&req.method==='GET'){
    const [,id,format]=webExport;
    const record=web.noteFor(id);
    return sendNoteExport(res,record.noteJsonPath,record.title,format);
  }
  const webNote=route.match(/^\/api\/web\/notes\/([a-f0-9-]{36})(?:\/(preview|markdown))?$/);
  if(webNote&&req.method==='GET'){
    const [,id,kind]=webNote;
    const record=web.noteFor(id);
    if(kind==='preview'){
      const note=JSON.parse(fs.readFileSync(record.noteJsonPath,'utf8'));
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
      return res.end(C.noteHTML(note));
    }
    if(kind==='markdown'){
      res.writeHead(200,{'Content-Type':'text/markdown; charset=utf-8','Content-Disposition':`attachment; filename="${encodeURIComponent(path.basename(record.notePath))}"`});
      return res.end(fs.readFileSync(record.notePath));
    }
    return json(res,{...record,exists:fs.existsSync(record.notePath)});
  }
  if(route==='/api/jobs'&&req.method==='POST'){
    if([...jobs.values()].some(j=>j.status==='running'))throw Error('已有任务在处理，请等待当前任务完成。');
    const b=await body(req);C.normalize(b.input);
    if(config.provider==='deepseek'&&!apiKey)throw Error('请先在模型设置填写 API Key');
    const j={id:require('node:crypto').randomUUID(),input:b.input,title:b.input,status:'running',step:1,message:'正在开始',logs:[],created:Date.now()};jobs.set(j.id,j);
    json(res,j,202);processJob(j,{...config,transcript:b.transcript||'',customTitle:b.customTitle||''},apiKey);return;
  }
  const regenerate=route.match(/^\/api\/jobs\/([a-f0-9-]{36})\/regenerate$/);
  if(regenerate&&req.method==='POST'){
    await body(req);
    if([...jobs.values()].some(j=>j.status==='running'))throw Error('已有任务在处理，请等待当前任务完成。');
    if(config.provider==='deepseek'&&!apiKey)throw Error('请先在模型设置填写 API Key');
    const reuse=regenerationSource(regenerate[1]);
    const j={id:require('node:crypto').randomUUID(),input:reuse.input,title:reuse.note.title,regeneratedFrom:reuse.id,status:'running',step:1,message:'使用当前设置重新生成',logs:[],created:Date.now()};
    jobs.set(j.id,j);json(res,j,202);processJob(j,{...config},apiKey,reuse.transcript?reuse:null);return;
  }
  if(route==='/api/jobs')return json(res,[...jobs.values()].sort((a,b)=>b.created-a.created));
  const match=route.match(/^\/(preview|export|note)\/([a-f0-9-]{36})(?:\.(pdf|docx))?$/);
  if(match){const [,kind,id,format]=match;const note=noteFor(id);
    if(kind==='note')return json(res,note);
    if(kind==='preview'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(C.noteHTML(note));}
    if(!['pdf','docx'].includes(format))throw Error('导出格式无效');
    const data=format==='pdf'?await pdfBuffer(note):await C.wordBuffer(note);
    res.writeHead(200,{'Content-Type':format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','Content-Disposition':`attachment; filename="BiliNotes-${id}.${format}"`});return res.end(data);
  }
  let file;
  if(route==='/')file=path.join(C.ROOT,'ui.html');
  else if(route==='/batch')file=path.join(C.ROOT,'batch.html');
  else if(route==='/repo')file=path.join(C.ROOT,'repo.html');
  else if(route==='/web')file=path.join(C.ROOT,'web.html');
  else if(route==='/input.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});return fs.createReadStream(path.join(C.ROOT,'input.cjs')).pipe(res);}
  else if(route==='/blank'){res.writeHead(200,{'Content-Type':'text/html'});return res.end('<html></html>');}
  else if(route.startsWith('/katex/fonts/')&&/^\/katex\/fonts\/[\w.-]+$/.test(route))file=path.join(C.ROOT,'node_modules/katex/dist/fonts',path.basename(route));
  if(!file||!fs.existsSync(file)){res.writeHead(404);return res.end('Not found');}
  res.writeHead(200,{'Content-Type':file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.woff2')?'font/woff2':'application/octet-stream'});fs.createReadStream(file).pipe(res);
 }catch(e){json(res,{error:redactSecrets(e.message,[apiKey])},400);}
}
// Restore completed notes; secrets and clipboard data are never part of saved settings.
for(const id of fs.readdirSync(C.DATA)){try{
  const n=noteFor(id);let message='已保存的笔记';
  jobs.set(id,{id,title:n.title,regeneratedFrom:n.regeneratedFrom,status:'done',step:5,message,logs:[],created:Date.parse(n.created)||0});
}catch{}}
if(require.main===module){
 const server=http.createServer(handler);
 server.on('error',async e=>{if(e.code==='EADDRINUSE'){try{const h=await C.getJSON(BASE+'/api/health');if(h.app==='BiliNotes'){
   await C.getJSON(BASE+'/api/activate',{method:'POST',headers:{'Content-Type':'application/json','X-BiliNotes':'1'},body:JSON.stringify({open:process.argv.includes('--open'),watch:process.argv.includes('--watch')})});return process.exit(0);
 } }catch{}}console.error(e.message);process.exit(1);});
 server.listen(PORT,HOST,()=>{
   // Only the instance owning the port migrates old caches; duplicate launchers only activate it.
   for(const job of jobs.values()){try{const n=noteFor(job.id);C.cleanupTask(path.join(C.DATA,job.id),!!n.settings?.keepVideo);}catch(e){job.message+='；缓存清理未完成：'+e.message;}}
   try{batch.init();}catch(e){console.error('批量任务状态恢复失败：'+e.message);}
   console.log(`NoteScribe ready: ${BASE}`);
   if(process.send){process.send({type:'ready',watch:!!config.watch});setWatch(!!config.watch);}
   if(process.argv.includes('--open'))openApp({focus:true}).catch(e=>console.error(e.message));
   if(config.watch||process.argv.includes('--watch'))setWatch(true);
 });
}
if(process.send)process.on('disconnect',()=>process.exit(0));
module.exports={handler,pdfBuffer,processJob,regenerationSource};
