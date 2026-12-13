// 端到端验证：起一个临时服务，真实走完「解析 UP → 拉投稿 → 批量生成 → 写 md + INDEX」。
// 用法：node scripts/e2e-batch.cjs [UID] [视频数量]
// 会调用本机已登录的 Codex 生成笔记，并把数据写到临时目录，不污染项目 data/ 与 output/。
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');

const ROOT=path.join(__dirname,'..');
const PORT=Number(process.env.E2E_PORT)||49701;
const BASE=`http://127.0.0.1:${PORT}`;
const UP_QUERY=process.argv[2]||'946974';
const PICK=Math.max(1,Number(process.argv[3])||2);
const BUDGET_MS=Number(process.env.E2E_BUDGET_MS)||20*60*1000;
const stamp=Date.now();
const workRoot=path.join(os.tmpdir(),`bili-batch-e2e-${stamp}`);
const dataDir=path.join(workRoot,'data');
const outRoot=path.join(workRoot,'output');
fs.mkdirSync(dataDir,{recursive:true});
fs.writeFileSync(path.join(dataDir,'settings.json'),JSON.stringify({
  provider:'codex',language:'zh',depth:'brief',frames:false,diagrams:false,timestamps:true,
  font:'serif',fontSize:10.5,spacing:'compact',accent:'#285b94',transcriber:'local',keepVideo:false,watch:false
},null,2));

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function api(route,body){
  const response=await fetch(BASE+route,body
    ?{method:'POST',headers:{'Content-Type':'application/json','X-BiliNotes':'1'},body:JSON.stringify(body)}
    :{});
  const payload=await response.json().catch(()=>({error:'非 JSON 响应'}));
  if(!response.ok)throw new Error(payload.error||`HTTP ${response.status}`);
  return payload;
}

const server=spawn(process.execPath,[path.join(ROOT,'server.cjs')],{
  cwd:ROOT,
  env:{...process.env,BILINOTES_PORT:String(PORT),BILINOTES_DATA:dataDir,BILINOTES_TOOLS:path.join(ROOT,'tools'),BILINOTES_OUTPUT:outRoot},
  windowsHide:true,
  stdio:['ignore','inherit','inherit']
});
let finished=false;
function shutdown(code){
  if(finished)return;
  finished=true;
  try{process.kill(server.pid);}catch{}
  setTimeout(()=>{try{process.kill(server.pid,'SIGKILL');}catch{}process.exit(code);},800);
}
process.on('SIGINT',()=>shutdown(130));

(async()=>{
  console.log('临时工作目录：'+workRoot);
  const deadline=Date.now()+BUDGET_MS;
  for(let i=0;i<60;i++){
    try{const health=await api('/api/health');if(health.app==='BiliNotes')break;}catch{}
    if(i===59)throw new Error('服务启动超时');
    await sleep(500);
  }
  console.log('服务已就绪：'+BASE);

  const resolved=await api('/api/bili/resolve',{query:UP_QUERY});
  const up=resolved.kind==='uid'?resolved.user:resolved.candidates[0];
  console.log('UP：'+up.name+'（UID '+up.mid+'，投稿 '+(up.videos||'?')+'）');

  await api('/api/bili/videos',{mid:up.mid,order:'pubdate'});
  let listing;
  for(let i=0;i<180;i++){
    listing=await api('/api/bili/videos?mid='+up.mid);
    if(!listing.running)break;
    if(i%10===0)console.log(`  拉取投稿 ${listing.fetched}/${listing.total||'?'}`);
    await sleep(1000);
  }
  if(listing?.error)throw new Error('投稿拉取失败：'+listing.error);
  console.log(`投稿列表：${listing.videos.length} 个（通道 ${listing.source||'-'}${listing.warning?'，警告：'+listing.warning:''}）`);

  const candidates=listing.videos.filter(video=>video.duration>=180&&video.duration<=900);
  const chosen=(candidates.length?candidates:listing.videos).slice(0,PICK);
  if(!chosen.length)throw new Error('没有可用的视频');
  console.log('选中：'+chosen.map(video=>`${video.bvid}(${video.duration}s)`).join(', '));

  await api('/api/batch',{up,videos:chosen,order:'pubdate'});
  let job=null,signature='';
  const seen=new Set();
  while(Date.now()<deadline){
    job=await api('/api/batch/'+up.mid);
    const counts=job.counts||{};
    const line=`完成 ${counts.done||0} · 失败 ${counts.failed||0} · 提取 ${counts.fetching||0} · 生成 ${counts.generating||0} · 待处理 ${counts.pending||0}`;
    if(line!==signature){console.log('进度：'+line);signature=line;}
    for(const item of job.items){
      const key=`${item.bvid}:${item.status}`;
      if(seen.has(key))continue;
      seen.add(key);
      console.log(`  [${item.status}] ${item.bvid} ${(item.noteTitle||item.title||'').slice(0,26)}${item.error?' — '+item.error:''}`);
    }
    if(!job.running)break;
    await sleep(2500);
  }
  if(!job)throw new Error('没有拿到任务状态');
  if(job.running)throw new Error('超时：任务仍在运行');

  console.log('\n=== 结果 ===');
  console.log('任务计数：'+JSON.stringify(job.counts));
  console.log('输出目录：'+job.outputDir);
  const files=fs.existsSync(job.outputDir)?fs.readdirSync(job.outputDir):[];
  console.log('输出文件：'+files.join(', '));
  const notes=files.filter(name=>name.endsWith('.md')&&name!=='INDEX.md');
  let ok=notes.length===job.items.length;
  for(const name of notes){
    const full=path.join(job.outputDir,name);
    const text=fs.readFileSync(full,'utf8');
    const good=text.startsWith('# ')&&text.length>800;
    console.log(`  ${good?'✔':'✖'} ${name}（${text.length} 字符）`);
    ok=ok&&good;
  }
  const indexPath=path.join(job.outputDir,'INDEX.md');
  if(fs.existsSync(indexPath)){
    const index=fs.readFileSync(indexPath,'utf8');
    console.log('INDEX.md：'+index.split('\n').slice(0,6).join(' | '));
    ok=ok&&notes.every(name=>index.includes(name.replace(/[<>]/g,'')));
  }else{
    console.log('✖ 缺少 INDEX.md');ok=false;
  }
  const failed=job.items.filter(item=>item.status==='failed');
  for(const item of failed)console.log(`✖ ${item.bvid} 失败：${item.error}`);
  console.log(ok&&!failed.length?'\n端到端验证通过。':'\n端到端验证未全部通过。');
  shutdown(ok&&!failed.length?0:1);
})().catch(error=>{
  console.error('\n端到端验证失败：'+error.message);
  shutdown(1);
});
