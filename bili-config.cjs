// 批量生成配置：Cookie 与并发参数。优先级：环境变量 > data/bili-config.json > 默认值。
const fs=require('node:fs');
const path=require('node:path');

const ROOT=__dirname;
const CONFIG_NAME='bili-config.json';

const DEFAULTS={
  fetchConcurrency:1,      // 提取阶段并发，允许 1~2
  generateConcurrency:3,   // 生成阶段并发，允许 1~8
  fetchGapMinMs:1500,      // 每个视频开始提取前的随机间隔（防 -412）
  fetchGapMaxMs:3500,
  pageGapMinMs:500,        // 投稿列表翻页间隔 0.5~1s
  pageGapMaxMs:1000,
  retries:3,               // 指数退避重试次数（首次尝试之外）
  maxPages:60,             // 投稿列表最多翻多少页（每页 20/30 条）
  requestGapMs:200,        // 同一 B站接口客户端的请求最小间隔
  transcriber:'auto'
};

function clamp(value,min,max,fallback){
  const number=Number(value);
  if(!Number.isFinite(number))return fallback;
  return Math.min(max,Math.max(min,Math.round(number)));
}

function configPath(dataDir){return path.join(dataDir,CONFIG_NAME);}

function readFileConfig(dataDir){
  try{
    const parsed=JSON.parse(fs.readFileSync(configPath(dataDir),'utf8'));
    return parsed&&typeof parsed==='object'?parsed:{};
  }catch{return {};}
}

function writeFileConfig(dataDir,patch){
  const current=readFileConfig(dataDir);
  const next={...current,...patch};
  const file=configPath(dataDir);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const temporary=file+'.tmp';
  fs.writeFileSync(temporary,JSON.stringify(next,null,2),{encoding:'utf8',mode:0o600});
  fs.renameSync(temporary,file);
  return next;
}

// 允许用户只贴 SESSDATA 的值，也允许贴整段 Cookie。
function parseCookie(value){
  const text=String(value||'').replace(/[\r\n]+/g,' ').trim();
  if(!text)return '';
  if(/^[^=;]+=[^;]*/.test(text))return text.replace(/\s*;\s*/g,'; ').replace(/;\s*$/,'');
  return `SESSDATA=${text}`;
}

function maskCookie(cookie){
  const text=String(cookie||'');
  if(!text)return '';
  return text.replace(/(SESSDATA|bili_jct|SESSDATA_ENC)=([^;]{0,4})[^;]*/gi,'$1=$2…');
}

function resolveCookie({dataDir,env=process.env}){
  if(env.BILINOTES_BILI_COOKIE)return {cookie:parseCookie(env.BILINOTES_BILI_COOKIE),source:'env:BILINOTES_BILI_COOKIE'};
  if(env.BILI_SESSDATA)return {cookie:parseCookie(`SESSDATA=${env.BILI_SESSDATA}`),source:'env:BILI_SESSDATA'};
  const saved=readFileConfig(dataDir);
  if(saved.cookie)return {cookie:parseCookie(saved.cookie),source:'file'};
  return {cookie:'',source:'none'};
}

function loadConfig({dataDir,env=process.env}={}){
  const saved=readFileConfig(dataDir);
  const {cookie,source}=resolveCookie({dataDir,env});
  const pick=(envName,key,min,max,fallback)=>{
    if(env[envName]!==undefined)return clamp(env[envName],min,max,fallback);
    return clamp(saved[key],min,max,fallback);
  };
  return {
    cookie,
    cookieSource:source,
    hasCookie:!!cookie,
    fetchConcurrency:pick('BILINOTES_FETCH_CONCURRENCY','fetchConcurrency',1,2,DEFAULTS.fetchConcurrency),
    generateConcurrency:pick('BILINOTES_GENERATE_CONCURRENCY','generateConcurrency',1,8,DEFAULTS.generateConcurrency),
    fetchGapMinMs:clamp(saved.fetchGapMinMs,0,60000,DEFAULTS.fetchGapMinMs),
    fetchGapMaxMs:clamp(saved.fetchGapMaxMs,0,60000,DEFAULTS.fetchGapMaxMs),
    pageGapMinMs:clamp(saved.pageGapMinMs,0,10000,DEFAULTS.pageGapMinMs),
    pageGapMaxMs:clamp(saved.pageGapMaxMs,0,10000,DEFAULTS.pageGapMaxMs),
    retries:pick('BILINOTES_RETRIES','retries',0,6,DEFAULTS.retries),
    maxPages:pick('BILINOTES_MAX_PAGES','maxPages',1,200,DEFAULTS.maxPages),
    requestGapMs:clamp(saved.requestGapMs,0,5000,DEFAULTS.requestGapMs),
    // 默认放在 data/ 的旁边：源码版是项目根目录的 output/，安装版是 %APPDATA%/BiliNotes/output/
    outputRoot:env.BILINOTES_OUTPUT||saved.outputRoot||path.resolve(dataDir,'..','output')
  };
}

// 只用于界面展示，永远不把完整 Cookie 交回前端。
function publicConfig(config){
  return {
    hasCookie:!!config.cookie,
    cookieSource:config.cookieSource,
    cookieMask:maskCookie(config.cookie),
    fetchConcurrency:config.fetchConcurrency,
    generateConcurrency:config.generateConcurrency,
    fetchGap:[config.fetchGapMinMs,config.fetchGapMaxMs],
    retries:config.retries,
    maxPages:config.maxPages,
    outputRoot:config.outputRoot
  };
}

module.exports={ROOT,DEFAULTS,configPath,readFileConfig,writeFileConfig,parseCookie,maskCookie,resolveCookie,loadConfig,publicConfig,clamp};
