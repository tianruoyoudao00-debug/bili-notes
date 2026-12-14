// 端到端验证：起临时服务，「抓取网页 → 抽正文 → 生成笔记 → 写 md/INDEX」全链路。
// 用法：node scripts/e2e-web.cjs [url]
// E2E_PROVIDER=soclaas 可走学校网关（需 SOCLAAS_API_KEY），默认走本机 Codex。
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');

const ROOT=path.join(__dirname,'..');
const PORT=Number(process.env.E2E_WEB_PORT)||49706;
const BASE=`http://127.0.0.1:${PORT}`;
const TARGET=process.argv[2]||'https://javaguide.cn/database/mysql/innodb-implementation-of-mvcc.html';
const PROVIDER=process.env.E2E_PROVIDER||'codex';
const BUDGET_MS=Number(process.env.E2E_BUDGET_MS)||15*60*1000;
const workRoot=path.join(os.tmpdir(),`notescribe-web-e2e-${Date.now()}`);
const dataDir=path.join(workRoot,'data');
const outRoot=path.join(workRoot,'output');
fs.mkdirSync(dataDir,{recursive:true});
fs.writeFileSync(path.join(dataDir,'settings.json'),JSON.stringify({
  provider:PROVIDER,language:'zh',depth:'standard',frames:false,diagrams:false,timestamps:true,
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
  windowsHide:true,stdio:['ignore','inherit','inherit']
});
let finished=false;
function shutdown(code){
  if(finished)return;
  finished=true;
  try{process.kill(server.pid);}catch{}
  setTimeout(()=>{try{process.kill(server.pid,'SIGKILL');}catch{}process.exit(code);},800);
}

(async()=>{
  console.log('临时工作目录：'+workRoot);
  for(let i=0;i<60;i++){
    try{const health=await api('/api/health');if(health.app==='BiliNotes')break;}catch{}
    if(i===59)throw new Error('服务启动超时');
    await sleep(500);
  }
  console.log('服务已就绪：'+BASE);

  const started=await api('/api/web/jobs',{url:TARGET});
  console.log('任务已创建：'+started.id+' | 目标：'+TARGET);

  const deadline=Date.now()+BUDGET_MS;
  let job=null,lastLine='';
  while(Date.now()<deadline){
    job=await api('/api/web/jobs/'+started.id);
    const line=`[${job.status}] ${job.step}/4 ${job.message}`;
    if(line!==lastLine){console.log('  '+line);lastLine=line;}
    if(job.status!=='running')break;
    await sleep(1200);
  }
  if(!job)throw new Error('没有拿到任务状态');
  if(job.status==='running')throw new Error('超时：任务仍在运行');
  if(job.status==='error')throw new Error('任务失败：'+job.error);

  const result=job.result||{};
  console.log('\n=== 结果 ===');
  console.log('笔记文件：'+result.notePath);
  const markdown=fs.readFileSync(result.notePath,'utf8');
  console.log(`Markdown ${markdown.length} 字符，${markdown.split('\n').length} 行`);
  const indexPath=path.join(path.dirname(result.notePath),'INDEX.md');
  const index=fs.existsSync(indexPath)?fs.readFileSync(indexPath,'utf8'):'';
  console.log('INDEX.md：'+index.split('\n').slice(0,4).join(' | '));
  const preview=await (await fetch(BASE+`/api/web/notes/${result.id}/preview`)).text();
  const pdf=await fetch(BASE+`/api/web/notes/${result.id}/export.pdf`);
  const pdfBuf=Buffer.from(await pdf.arrayBuffer());
  const checks={
    '生成了 md':fs.existsSync(result.notePath)&&markdown.length>800,
    '标题非空':/^# /.test(markdown),
    '含来源元数据':/\| 来源 \|/.test(markdown),
    '含章节':/^## /m.test(markdown),
    '有依据标注':/依据：/.test(markdown),
    'INDEX 已更新':index.includes(path.basename(result.notePath)),
    '预览页可渲染':/<html/i.test(preview)&&preview.length>5000,
    'PDF 可导出':pdf.status===200&&pdfBuf.subarray(0,4).toString('latin1')==='%PDF'
  };
  let allOk=true;
  for(const [name,ok] of Object.entries(checks)){console.log(`  ${ok?'✔':'✖'} ${name}`);allOk=allOk&&ok;}
  console.log('\n'+(allOk?'端到端验证通过。':'\n端到端验证未全部通过。'));
  shutdown(allOk?0:1);
})().catch(error=>{
  console.error('\n端到端验证失败：'+error.message);
  shutdown(1);
});
