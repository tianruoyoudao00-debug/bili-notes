// /web 页面冒烟：加载、检查控件与改名后的品牌、非法地址报错，收集控制台异常并截图。
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright-core');
const {browserOptions}=require('../environment.cjs');

const ROOT=path.join(__dirname,'..');
const PORT=Number(process.env.SMOKE_PORT)||49707;
const BASE=`http://127.0.0.1:${PORT}`;
const workRoot=path.join(os.tmpdir(),`notescribe-web-smoke-${Date.now()}`);
const dataDir=path.join(workRoot,'data');
const outRoot=path.join(workRoot,'output');
const shotDir=path.join(ROOT,'docs','screenshots');
fs.mkdirSync(dataDir,{recursive:true});
fs.mkdirSync(shotDir,{recursive:true});
fs.writeFileSync(path.join(dataDir,'settings.json'),JSON.stringify({provider:'codex',language:'zh',depth:'standard',frames:false,diagrams:false},null,2));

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
    try{const health=await (await fetch(BASE+'/api/health')).json();if(health.app)break;}catch{}
    if(i===59)throw new Error('服务启动超时');
    await sleep(500);
  }
  browser=await chromium.launch(browserOptions());
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];
  page.on('pageerror',error=>errors.push('pageerror: '+error.message));
  page.on('console',message=>{
    if(message.type()!=='error')return;
    if(message.text().includes('400 (Bad Request)'))return; // 故意提交非法地址
    errors.push('console: '+message.text());
  });
  await page.goto(BASE+'/web',{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#pageUrl');
  console.log('页面已加载：'+await page.title());

  const brand=await page.$eval('.brand',element=>element.textContent.trim());
  if(!/NoteScribe/.test(brand))throw new Error('品牌未改名：'+brand);
  console.log('✔ 品牌：'+brand);

  const navs=await page.$$eval('.nav',nodes=>nodes.map(node=>node.textContent.trim()));
  if(navs.length!==4)throw new Error('导航数量异常：'+navs.join(' / '));
  console.log('✔ 导航：'+navs.join(' / '));

  const steps=await page.$$eval('#steps .step',nodes=>nodes.length);
  console.log('✔ 进度步骤 '+steps+' 个');
  const empty=await page.$eval('#noteList',element=>element.textContent.trim());
  console.log('✔ 列表初始态：'+empty.slice(0,16));

  await page.fill('#pageUrl','ftp://example.com/a');
  await page.click('#startPage');
  await page.waitForFunction(()=>{
    const toast=document.querySelector('#toast');
    return toast&&toast.style.display==='block'&&toast.textContent.trim();
  },{timeout:15000});
  console.log('✔ 非法协议被拒绝：'+await page.$eval('#toast',element=>element.textContent.trim()));

  const shotPath=path.join(shotDir,'web-ui.png');
  await page.screenshot({path:shotPath,fullPage:true});
  console.log('截图：'+shotPath);

  if(errors.length){
    console.error('✖ 控制台/页面报错：');
    for(const error of errors)console.error('  '+error);
    shutdown(1);return;
  }
  console.log('\n/web 冒烟测试通过。');
  shutdown(0);
})().catch(error=>{
  console.error('\n/web 冒烟测试失败：'+error.message);
  shutdown(1);
});
