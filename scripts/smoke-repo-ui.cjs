// /repo 页面冒烟：加载页面、检查关键控件与配置渲染、收集控制台报错并截图。
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright-core');
const {browserOptions}=require('../environment.cjs');

const ROOT=path.join(__dirname,'..');
const PORT=Number(process.env.SMOKE_PORT)||49704;
const BASE=`http://127.0.0.1:${PORT}`;
const workRoot=path.join(os.tmpdir(),`bili-repo-smoke-${Date.now()}`);
const dataDir=path.join(workRoot,'data');
const outRoot=path.join(workRoot,'output');
const shotDir=path.join(ROOT,'docs','screenshots');
fs.mkdirSync(dataDir,{recursive:true});
fs.mkdirSync(shotDir,{recursive:true});
fs.writeFileSync(path.join(dataDir,'settings.json'),JSON.stringify({provider:'codex',language:'zh',depth:'brief',frames:false,diagrams:false},null,2));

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
  page.on('console',message=>{
    if(message.type()!=='error')return;
    // 故意提交非法地址时，浏览器会把 400 记成 console error，这是预期内的
    if(message.text().includes('400 (Bad Request)'))return;
    errors.push('console: '+message.text());
  });
  await page.goto(BASE+'/repo',{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#repoInput');
  console.log('页面已加载：'+await page.title());

  const startDisabled=await page.$eval('#startRepo',element=>element.disabled);
  if(startDisabled)throw new Error('「生成项目笔记」按钮不应默认禁用');
  console.log('✔ 输入框与生成按钮就绪');

  await page.waitForFunction(()=>{
    const text=document.querySelector('#tokenState')?.textContent||'';
    return text&&text!=='读取中';
  },{timeout:15000});
  console.log('✔ Token 状态已渲染：'+await page.$eval('#tokenState',element=>element.textContent.trim()));

  const steps=await page.$$eval('#steps .step',nodes=>nodes.length);
  console.log('✔ 进度步骤渲染 '+steps+' 个');
  const emptyList=await page.$eval('#noteList',element=>element.textContent.trim());
  console.log('✔ 备注列表初始态：'+emptyList.slice(0,20));

  // 用无效地址提交一次，确认错误提示链路（不会真正调用模型）
  await page.fill('#repoInput','not-a-repo-url');
  await page.click('#startRepo');
  await page.waitForFunction(()=>{
    const toast=document.querySelector('#toast');
    return toast&&toast.style.display==='block'&&toast.textContent.trim();
  },{timeout:15000});
  console.log('✔ 非法地址被拒绝：'+await page.$eval('#toast',element=>element.textContent.trim()));

  const shotPath=path.join(shotDir,'repo-ui.png');
  await page.screenshot({path:shotPath,fullPage:true});
  console.log('截图：'+shotPath);

  if(errors.length){
    console.error('✖ 控制台/页面报错：');
    for(const error of errors)console.error('  '+error);
    shutdown(1);return;
  }
  console.log('\n/repo 冒烟测试通过。');
  shutdown(0);
})().catch(error=>{
  console.error('\n/repo 冒烟测试失败：'+error.message);
  shutdown(1);
});
