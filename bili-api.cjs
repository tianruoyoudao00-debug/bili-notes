// B站只读接口客户端：UP 主搜索 / 详情 / 投稿分页，全部走 Wbi 签名。
// 设计要点：每个请求默认 2 次指数退避重试；-412/-352/-799 视为可重试并在重试前刷新 Wbi key；Cookie 可选但强烈建议。
const {UA,sign,fetchWbiKeys}=require('./wbi.cjs');

const crypto=require('node:crypto');

// 网页 space 接口被风控时，改用 App 网关（appkey 签名），它对匿名请求更宽松。
const APP_KEY='1d8b6e7d45233436';
const APP_SECRET='560c52ccd288fed045859ed18bffd973';
const APP_SPACE_URL='https://app.bilibili.com/x/v2/space/archive';
const APP_PAGE_SIZE=20;
const BANNED_CODES=new Set([-412,-352]);

const RETRYABLE_CODES=new Set([-412,-352,-799,-509,-500,-503]);
const CODE_HINTS={
  '-101':'未登录：请在设置中填写 SESSDATA，或检查 Cookie 是否过期。',
  '-352':'风控校验失败：请配置 SESSDATA，并降低并发/频率。',
  '-412':'请求被拦截（风控）：请配置 SESSDATA 或稍后重试。',
  '-799':'请求过于频繁：请降低并发或增大请求间隔。',
  '-509':'超出限制：请降低请求频率。',
  '-404':'目标不存在或已删除。',
  '-400':'请求参数错误。',
  '-403':'访问权限不足。'
};

class BiliError extends Error{
  constructor(message,{code=0,status=0,retryable=false,url=''}={}){
    super(message);
    this.name='BiliError';
    this.code=code;
    this.status=status;
    this.retryable=retryable;
    this.url=url;
  }
}

function codeMessage(code,message,label){
  const hint=CODE_HINTS[String(code)];
  const head=`${label||'B站接口'}返回 code ${code}${message?`（${message}）`:''}`;
  return hint?`${head}；${hint}`:head;
}

function parseLength(value){
  const text=String(value??'').trim();
  if(!text)return 0;
  if(/^\d+$/.test(text))return Number(text);
  const parts=text.split(':').map(Number);
  if(parts.some(n=>!Number.isFinite(n)))return 0;
  return parts.reduce((total,n)=>total*60+n,0);
}

function httpUrl(value){
  const text=String(value||'');
  if(!text)return '';
  if(text.startsWith('//'))return 'https:'+text;
  if(text.startsWith('http://'))return 'https://'+text.slice(7);
  return text;
}

// App 网关签名：参数按键名排序拼接后，md5(query + app_secret)。
function appSign(params,secret=APP_SECRET){
  const query=Object.keys(params||{}).filter(key=>params[key]!==undefined&&params[key]!==null).sort()
    .map(key=>`${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`).join('&');
  return {query,sign:crypto.createHash('md5').update(query+secret).digest('hex')};
}

// 网页接口与 App 接口的字段名不同，统一成同一结构。
function normalizeArchiveRow(row={}){
  return {
    bvid:String(row.bvid||''),
    title:String(row.title||'').trim(),
    duration:Number(row.duration)||parseLength(row.length),
    pubdate:Number(row.pubdate??row.ctime)||0,
    play:Number(row.play??row.stat?.view)||0,
    comment:Number(row.comment??row.stat?.reply)||0,
    pic:httpUrl(row.pic||row.cover),
    description:String(row.description??row.desc??'').trim()
  };
}

function isBanned(error){return BANNED_CODES.has(error?.code)||error?.status===412;}

function createBiliClient(options={}){
  const {
    cookie='',
    fetchImpl=fetch,
    log=()=>{},
    now=Date.now,
    random=Math.random,
    keysTtlMs=30*60*1000,
    retries=2,
    baseDelayMs=900,
    userAgent=UA,
    requestGapMs=250
  }=options;
  const sleep=options.sleep||(ms=>new Promise(resolve=>setTimeout(resolve,ms)));
  let cachedKeys=null;
  let lastRequestAt=0;

  function headers(extra={}){
    const base={
      'User-Agent':userAgent,
      Referer:'https://www.bilibili.com/',
      Accept:'application/json, text/plain, */*',
      'Accept-Language':'zh-CN,zh;q=0.9',
      ...extra
    };
    if(cookie)base.Cookie=cookie;
    return base;
  }

  async function wbiKeys({force=false}={}){
    if(!force&&cachedKeys&&now()-cachedKeys.at<keysTtlMs)return cachedKeys;
    const found=await fetchWbiKeys(fetchImpl,{cookie,ua:userAgent});
    cachedKeys={...found,at:now()};
    return cachedKeys;
  }

  // 同一个客户端内保持最小请求间隔，配合外层批量并发度一起防 -412。
  async function pace(){
    if(!requestGapMs)return;
    const wait=lastRequestAt+requestGapMs-now();
    if(wait>0)await sleep(wait);
    lastRequestAt=now();
  }

  async function buildQuery(params,signed,refreshKeys){
    if(!signed)return new URLSearchParams(params).toString();
    const key=await wbiKeys({force:refreshKeys});
    return sign(params,key.mixin).signed;   // 必须带上 w_rid，只发 wts 不算签名
  }

  async function request(url,params={},opts={}){
    const {signed=true,label='',retries:attempts=retries}=opts;
    let lastError;
    for(let attempt=0;attempt<=attempts;attempt++){
      try{
        await pace();
        const query=await buildQuery(params,signed,attempt>0);
        const target=`${url}${url.includes('?')?'&':'?'}${query}`;
        const res=await fetchImpl(target,{headers:headers(),signal:AbortSignal.timeout(20000)});
        const text=await res.text();
        if(!res.ok){
          throw new BiliError(`${label||'B站接口'}返回 HTTP ${res.status}`,{
            status:res.status,
            retryable:res.status===429||res.status>=500,
            url
          });
        }
        let json;
        try{json=JSON.parse(text);}catch{
          throw new BiliError(`${label||'B站接口'}返回非 JSON 数据，可能被风控拦截`,{retryable:true,url});
        }
        if(json.code!==0)throw new BiliError(codeMessage(json.code,json.message,label),{code:json.code,retryable:RETRYABLE_CODES.has(json.code),url});
        return json;
      }catch(error){
        lastError=error;
        const retryable=error?.retryable??true;
        if(!retryable||attempt===attempts)break;
        const delay=Math.round(baseDelayMs*2**attempt*(0.8+random()*0.4));
        log(`${label||'B站接口'}请求失败：${error.message}；${delay}ms 后重试（${attempt+1}/${attempts}）`);
        await sleep(delay);
      }
    }
    throw lastError;
  }

  async function searchUsers(keyword,{page=1,pageSize=20}={}){
    const json=await request('https://api.bilibili.com/x/web-interface/wbi/search/type',{
      search_type:'bili_user',keyword:String(keyword).trim(),page,page_size:pageSize
    },{label:'搜索 UP 主'});
    const rows=Array.isArray(json?.data?.result)?json.data.result:[];
    return rows.filter(row=>row&&row.mid).map(row=>({
      mid:Number(row.mid),
      name:String(row.uname||'').trim(),
      face:httpUrl(row.upic),
      fans:Number(row.fans)||0,
      videos:Number(row.videos)||0,
      sign:String(row.usign||'').trim(),
      official:row.official_verify?.desc||''
    }));
  }

  async function userCard(mid){
    const id=Number(mid);
    if(!Number.isInteger(id)||id<=0)throw new BiliError('UID 必须是正整数。');
    const json=await request('https://api.bilibili.com/x/web-interface/card',{mid:id},{signed:false,label:'UP 主详情',retries:1});
    const card=json?.data?.card;
    if(!card?.mid)throw new BiliError(`没有找到 UID ${id} 对应的 UP 主。`,{code:json?.code,retryable:false});
    return {
      mid:Number(card.mid),
      name:String(card.name||'').trim(),
      face:httpUrl(card.face),
      fans:Number(json?.data?.follower)||0,
      videos:Number(json?.data?.archive_count)||0,
      sign:String(card.sign||'').trim(),
      official:card.Official?.title||card.official_verify?.desc||''
    };
  }

  async function resolveUser(query){
    const text=String(query||'').trim();
    if(!text)throw new BiliError('请输入 UP 主昵称或 UID。');
    if(/^\d+$/.test(text))return {kind:'uid',user:await userCard(text)};
    const candidates=await searchUsers(text);
    if(!candidates.length)throw new BiliError(`没有找到昵称包含「${text}」的 UP 主。`);
    return {kind:'search',candidates};
  }

  let listStrategy='web';

  async function webVideoPage(id,pn,order,ps){
    const json=await request('https://api.bilibili.com/x/space/wbi/arc/search',{
      mid:id,pn,ps,order:order==='click'?'click':'pubdate',tid:0,keyword:'',platform:'web',web_location:1550101
    },{label:'投稿列表'});
    const list=Array.isArray(json?.data?.list?.vlist)?json.data.list.vlist:[];
    const page=json?.data?.page||{};
    return {
      list:list.map(normalizeArchiveRow).filter(row=>row.bvid),
      page:{pn:Number(page.pn)||pn,ps:Number(page.ps)||ps,count:Number(page.count)||0},
      source:'web'
    };
  }

  async function appVideoPage(id,pn,order){
    await pace();
    const params={
      appkey:APP_KEY,ts:String(Math.floor(now()/1000)),mobi_app:'android',platform:'android',build:'7910200',
      vmid:id,ps:APP_PAGE_SIZE,pn,order:order==='click'?'click':'pubdate'
    };
    const {query,sign:w_sign}=appSign(params);
    const target=`${APP_SPACE_URL}?${query}&sign=${w_sign}`;
    const res=await fetchImpl(target,{headers:{'User-Agent':'Mozilla/5.0 BiliDroid/7.91.0','Accept':'application/json'},signal:AbortSignal.timeout(20000)});
    const text=await res.text();
    if(!res.ok)throw new BiliError(`App 投稿列表返回 HTTP ${res.status}`,{status:res.status,retryable:true,url:APP_SPACE_URL});
    let json;
    try{json=JSON.parse(text);}catch{throw new BiliError('App 投稿列表返回非 JSON 数据',{retryable:true,url:APP_SPACE_URL});}
    if(json.code!==0)throw new BiliError(codeMessage(json.code,json.message,'App 投稿列表'),{code:json.code,retryable:RETRYABLE_CODES.has(json.code),url:APP_SPACE_URL});
    const rows=Array.isArray(json?.data?.item)?json.data.item:[];
    return {
      list:rows.map(normalizeArchiveRow).filter(row=>row.bvid),
      page:{pn,ps:APP_PAGE_SIZE,count:Number(json?.data?.count)||0},
      source:'app'
    };
  }

  // 网页接口被风控时本会话固定改用 App 接口，避免每页都先吃一次 -412。
  async function userVideos(mid,{pn=1,ps=30,order='pubdate'}={}){
    const id=Number(mid);
    if(!Number.isInteger(id)||id<=0)throw new BiliError('UID 必须是正整数。');
    if(listStrategy==='app')return appVideoPage(id,pn,order);
    try{
      return await webVideoPage(id,pn,order,ps);
    }catch(error){
      if(!isBanned(error))throw error;
      log(`网页投稿接口被风控（${error.code||error.status}），本会话改用 App 接口继续。`);
      listStrategy='app';
      return appVideoPage(id,pn,order);
    }
  }

  // 顺序拉取全部投稿；默认页间 0.5~1s 随机延迟，避免触发 -412。
  // 单页被拦时先冷却重试，仍失败则保留已取到的部分，返回 warning 而不是整体失败。
  // startPage/seed 供「被风控后从断点继续拉取」使用。
  async function listAllVideos(mid,{order='pubdate',maxPages=50,gapMin=500,gapMax=1000,pageRetries=2,startPage=1,seed=[],onPage=()=>{}}={}){
    const seen=new Set((seed||[]).map(video=>video.bvid));
    const videos=[...(seed||[])];
    let total=0,pages=startPage-1,source='',warning='';
    for(let pn=startPage;pn<=maxPages;pn++){
      if(pn>startPage)await sleep(gapMin+random()*(gapMax-gapMin));
      let result=null;
      for(let attempt=1;attempt<=pageRetries+1;attempt++){
        try{
          result=await userVideos(mid,{pn,order,ps:30});
          break;
        }catch(error){
          if(attempt>pageRetries){
            if(!videos.length)throw error;
            warning=`第 ${pn} 页拉取失败：${error.message}`;
            break;
          }
          const wait=Math.round(4000*3**(attempt-1)*(0.8+random()*0.4));
          log(`第 ${pn} 页被拦截：${error.message}；冷却 ${wait}ms 后重试（${attempt}/${pageRetries}）`);
          await sleep(wait);
        }
      }
      if(!result)break;
      pages=pn;source=result.source;
      total=result.page.count||total;
      let added=0;
      for(const row of result.list){
        if(seen.has(row.bvid))continue;
        seen.add(row.bvid);videos.push(row);added++;
      }
      // 把已取到的累积结果一并传出，界面可以逐页渲染而不是等全部翻完
      onPage({pn,total,added,fetched:videos.length,source,videos});
      if(!result.list.length||!added)break;
      if(total&&videos.length>=total)break;
    }
    return {videos,total,pages,source,truncated:!!(total&&total>videos.length),warning};
  }

  return {
    searchUsers,userCard,resolveUser,userVideos,listAllVideos,wbiKeys,request,headers,
    get cookie(){return cookie;},
    get listStrategy(){return listStrategy;}
  };
}

module.exports={BiliError,createBiliClient,parseLength,httpUrl,appSign,normalizeArchiveRow,RETRYABLE_CODES,APP_KEY};
