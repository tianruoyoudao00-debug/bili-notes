// Bilibili Wbi 签名：img_key/sub_key -> mixinKey -> w_rid。
// 算法来源：https://github.com/SocialSisterYi/bilibili-API-collect/blob/master/docs/misc/sign/wbi.md
const crypto=require('node:crypto');

// 官方 64 位重排表，mixinKey 取重排后的前 32 位。
const MIXIN_KEY_ENC_TAB=[
  46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,
  27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,
  37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,
  22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52
];

const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const NAV_URL='https://api.bilibili.com/x/web-interface/nav';

function md5(value){return crypto.createHash('md5').update(String(value),'utf8').digest('hex');}

// nav 接口返回的是图片地址，文件名（去掉扩展名）就是 key。
function keyFromUrl(url){
  const file=String(url||'').split(/[?#]/)[0].split('/').pop()||'';
  const key=file.replace(/\.[A-Za-z0-9]+$/,'');
  return /^[0-9a-fA-F]{32}$/.test(key)?key:'';
}

function mixinKey(imgKey,subKey){
  const raw=String(imgKey||'')+String(subKey||'');
  if(raw.length<64)throw new Error('Wbi key 不完整（需要 img_key 与 sub_key 各 32 位）。');
  return MIXIN_KEY_ENC_TAB.map(index=>raw[index]||'').join('').slice(0,32);
}

// 官方实现先剔除 !'()* 再做 encodeURIComponent，否则 encodeURIComponent 不会转义这 5 个字符。
function stripForbidden(value){return String(value??'').replace(/[!'()*]/g,'');}

// 参数按键名排序后拼成 query，wts 由调用方注入。
function encodeParams(params){
  const keys=Object.keys(params||{}).filter(key=>key!=='w_rid'&&params[key]!==undefined&&params[key]!==null).sort();
  return keys.map(key=>`${encodeURIComponent(key)}=${encodeURIComponent(stripForbidden(params[key]))}`).join('&');
}

// 返回：
//   query  —— 参与 md5 的规范查询串（含 wts，不含 w_rid）
//   w_rid  —— md5(query + mixinKey)
//   signed —— 真正可直接拼到请求地址上的查询串（query + w_rid）
function sign(params,mixin,{wts=Math.floor(Date.now()/1000)}={}){
  if(!/^[0-9a-f]{32}$/i.test(String(mixin||'')))throw new Error('mixinKey 必须是 32 位十六进制字符串。');
  const signed={...params,wts};
  const query=encodeParams(signed);
  const w_rid=md5(query+mixin);
  return {params:signed,query,wts,w_rid,signed:query+`&w_rid=${w_rid}`};
}

// 一次取回 img_key / sub_key，并给出签名所需的一切。
async function fetchWbiKeys(fetchImpl=fetch,{cookie='',timeoutMs=15000,ua=UA}={}){
  const headers={'User-Agent':ua,Referer:'https://www.bilibili.com/','Accept':'application/json, text/plain, */*'};
  if(cookie)headers.Cookie=cookie;
  const res=await fetchImpl(NAV_URL+`?t=${Date.now()}`,{headers,signal:AbortSignal.timeout(timeoutMs)});
  if(!res.ok)throw new Error(`获取 Wbi key 失败：HTTP ${res.status}`);
  const text=await res.text();
  let json;
  try{json=JSON.parse(text);}catch{throw new Error('Wbi key 接口返回非 JSON 数据，可能被风控拦截。');}
  const img=keyFromUrl(json?.data?.wbi_img?.img_url);
  const sub=keyFromUrl(json?.data?.wbi_img?.sub_url);
  if(!img||!sub)throw new Error('Wbi key 解析失败，B站可能调整了 nav 接口。');
  return {imgKey:img,subKey:sub,mixin:mixinKey(img,sub),isLogin:!!json?.data?.isLogin,uname:json?.data?.uname||''};
}

module.exports={MIXIN_KEY_ENC_TAB,UA,NAV_URL,md5,keyFromUrl,mixinKey,stripForbidden,encodeParams,sign,fetchWbiKeys};
