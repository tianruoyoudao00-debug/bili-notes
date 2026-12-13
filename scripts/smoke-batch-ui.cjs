// UI 冒烟测试：用本机 Edge 打开批量页，真实执行「输入 UID → 搜索 → 拉取投稿列表」，检查控制台报错并截图。
// 用法：node scripts/smoke-batch-ui.cjs [UID]
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright-core');
const {browserOptions}=require('../environment.cjs');

const ROOT=path.join(__dirname,'..');
const PORT=Number(process.env.SMOKE_PORT)||49702;
const BASE=`http://127.0.0.1:${PORT}`;
const UP=process.argv[2]||'946974';
const workRoot=path.join(os.tmpdir(),`bili-batch-smoke-${Date.now()}`);
const dataDir=path.join(workRoot,'data');
const outRoot=path.join(workRoot,'output');
const shotDir=path.join(ROOT,'docs','screenshots');
fs.mkdirSync(dataDir,{recursive:true});
fs.mkdirSync(shotDir,{recursive:true});
fs.writeFileSync(path.join(dataDir,'settings.json'),JSON.stringify({provider:'codex',language:'zh',depth:'brief',frames:false,diagrams:false,transcriber:'local'},null,2));

const server=spawn(process.execPath,[path.join(ROOT,'server.cjs')],{
  cwd:ROOT,
  env:{...process.env,BILINOTES_PORT:String(PORT),BILINOTES_DATA:dataDir,BILINOTES_TOOLS:path.join(ROOT,'tools'),BILINOTES_OUTPUT:outRoot},
  windowsHide:true,stdio:['ignore','ignore','pipe']
});
let browser;
function shutdown(code){
  try{browser?.close();}catch{}
  try{process.kill(server.pid);}catch{}
  setTimeout(()=>process.exit(code),500);
}

(async()=>{
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  for(let i=0;i<60;i++){
    try{const health=await (await fetch(BASE+'/api/health')).json();if(health.app==='BiliNotes')break;}catch{}
    if(i===59)throw new Error('服务启动超时');
    await sleep(500);
  }
  browser=await chromium.launch(browserOptions());
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];
  page.on('pageerror',error=>errors.push('pageerror: '+error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push('console: '+message.text());});
  await page.goto(BASE+'/batch',{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#upQuery');
  console.log('页面已加载：'+await page.title());

  const disabled=await page.$eval('#startBatch',element=>element.disabled);
  if(!disabled)throw new Error('初始状态下「开始批量生成」应为禁用');
  console.log('✔ 初始按钮状态正确（禁用）');

  await page.fill('#upQuery',UP);
  await page.click('#searchUp');
  await page.waitForSelector('#upCard .up-card',{timeout:45000});
  const upName=await page.$eval('#upCard .name',element=>element.textContent.trim());
  console.log('✔ 已确认 UP：'+upName);

  // 等投稿列表出现（最多 90 秒，深翻页被风控时也会先出前几页）
  await page.waitForFunction(()=>{
    const box=document.querySelector('#videoScroll');
    return box&&box.querySelectorAll('table tbody tr').length>0;
  },{timeout:90000});
  const rows=await page.$$eval('#videoScroll table tbody tr',nodes=>nodes.length);
  const listState=await page.$eval('#listState',element=>element.textContent.trim());
  console.log(`✔ 视频列表已渲染 ${rows} 行（${listState}）`);

  // 投稿列表拉完（或被风控提前结束）之后才允许开始批量生成
  await page.waitForFunction(()=>{
    const text=document.querySelector('#listState')?.textContent||'';
    return text.includes('已获取');
  },{timeout:120000});
  console.log('✔ 列表拉取结束：'+await page.$eval('#listState',element=>element.textContent.trim()));

  // 全选后再看按钮是否可用
  await page.click('#selectAll');
  const selected=await page.$eval('#selInfo',element=>element.textContent.trim());
  const enabled=await page.$eval('#startBatch',element=>!element.disabled);
  if(!enabled)throw new Error('全选之后「开始批量生成」应当可用');
  console.log('✔ 全选生效：'+selected);

  // 关键词过滤
  await page.fill('#filter','的');
  const filtered=await page.$$eval('#videoScroll table tbody tr',nodes=>nodes.length);
  console.log('✔ 关键词过滤后剩 '+filtered+' 行');
  await page.fill('#filter','');

  const shotPath=path.join(shotDir,'batch-ui.png');
  await page.screenshot({path:shotPath,fullPage:true});
  console.log('截图：'+shotPath);

  if(errors.length){
    console.error('✖ 控制台/页面报错：');
    for(const error of errors)console.error('  '+error);
    shutdown(1);
    return;
  }
  console.log('\nUI 冒烟测试通过。');
  shutdown(0);
})().catch(error=>{
  console.error('\nUI 冒烟测试失败：'+error.message);
  shutdown(1);
});
