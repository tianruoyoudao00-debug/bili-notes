const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createBiliClient,parseLength,appSign,normalizeArchiveRow,BiliError}=require('./bili-api.cjs');
const {md5}=require('./wbi.cjs');

const IMG='7cd084941338484aae1ad9425b84077c';
const SUB='4932caff0ff746eab6f01bf08b70ac45';

function response(body,status=200){
  return {ok:status<400,status,text:async()=>typeof body==='string'?body:JSON.stringify(body)};
}
function navBody(){
  return {code:0,data:{isLogin:false,uname:'',wbi_img:{
    img_url:`https://i0.hdslb.com/bfs/wbi/${IMG}.png`,
    sub_url:`https://i0.hdslb.com/bfs/wbi/${SUB}.png`
  }}};
}
// 按 URL 片段路由的假 fetch，记录所有请求。
function fakeFetch(routes){
  const calls=[];
  const impl=async(url,options={})=>{
    calls.push({url:String(url),headers:options.headers||{}});
    for(const [fragment,handler] of routes){
      if(String(url).includes(fragment))return handler(String(url),options);
    }
    throw new Error('测试未覆盖的请求：'+url);
  };
  impl.calls=calls;
  impl.count=fragment=>calls.filter(call=>call.url.includes(fragment)).length;
  return impl;
}
const instant={sleep:async()=>{},random:()=>0.5};

test('时长解析与 App 网关签名',()=>{
  assert.equal(parseLength('12:34'),754);
  assert.equal(parseLength('1:02:03'),3723);
  assert.equal(parseLength('45'),45);
  assert.equal(parseLength(''),0);
  const {query,sign}=appSign({b:2,a:1},'secret');
  assert.equal(query,'a=1&b=2');
  assert.equal(sign,md5('a=1&b=2secret'));
});

test('网页接口与 App 接口的视频字段归一化',()=>{
  const web=normalizeArchiveRow({bvid:'BV1',title:' 标题 ',length:'03:20',pubdate:1700000000,play:88,comment:3,pic:'//i0.hdslb.com/a.jpg'});
  assert.deepEqual(web,{bvid:'BV1',title:'标题',duration:200,pubdate:1700000000,play:88,comment:3,pic:'https://i0.hdslb.com/a.jpg',description:''});
  const app=normalizeArchiveRow({bvid:'BV2',title:'标题2',duration:1333,ctime:1700000100,play:6742845,cover:'http://i0.hdslb.com/b.jpg'});
  assert.equal(app.duration,1333);
  assert.equal(app.pubdate,1700000100);
  assert.equal(app.play,6742845);
  assert.equal(app.pic,'https://i0.hdslb.com/b.jpg');
});

test('纯数字输入直接查 UID 详情，昵称输入返回候选列表',async()=>{
  const fetchImpl=fakeFetch([
    ['/x/web-interface/nav',()=>response(navBody())],
    ['/x/web-interface/card',()=>response({code:0,data:{card:{mid:946974,name:'影视飓风',face:'//i0.hdslb.com/f.jpg',sign:'签名'},follower:19308241,archive_count:960}})],
    ['/x/web-interface/wbi/search/type',()=>response({code:0,data:{result:[
      {mid:946974,uname:'影视飓风',upic:'//i0.hdslb.com/f.jpg',fans:19308241,videos:960,usign:'签名',official_verify:{desc:'百大UP主'}},
      {mid:2,uname:'影视飓风粉丝',upic:'',fans:10,videos:1}
    ]}})]
  ]);
  const client=createBiliClient({fetchImpl,...instant});

  const byUid=await client.resolveUser('946974');
  assert.equal(byUid.kind,'uid');
  assert.equal(byUid.user.mid,946974);
  assert.equal(byUid.user.face,'https://i0.hdslb.com/f.jpg');
  assert.equal(byUid.user.videos,960);

  const byName=await client.resolveUser('影视飓风');
  assert.equal(byName.kind,'search');
  assert.equal(byName.candidates.length,2);
  assert.equal(byName.candidates[0].name,'影视飓风');
  assert.equal(byName.candidates[0].fans,19308241);
  // 搜索接口必须带 Wbi 签名
  const search=client?fetchImpl.calls.find(call=>call.url.includes('wbi/search/type')):null;
  assert.match(search.url,/wts=\d+/);
  assert.match(search.url,/w_rid=[0-9a-f]{32}/);
});

test('风控码 -412 会退避重试，并在重试前刷新 Wbi key',async()=>{
  let attempt=0;
  const fetchImpl=fakeFetch([
    ['/x/web-interface/nav',()=>response(navBody())],
    ['/x/web-interface/wbi/search/type',()=>{
      attempt++;
      return attempt===1?response({code:-412,message:'request was banned'}):response({code:0,data:{result:[{mid:1,uname:'UP',upic:'',fans:1,videos:1}]}});
    }]
  ]);
  const client=createBiliClient({fetchImpl,...instant,baseDelayMs:1});
  const candidates=await client.searchUsers('UP');
  assert.equal(attempt,2);
  assert.equal(candidates.length,1);
  assert.equal(fetchImpl.count('/x/web-interface/nav'),2,'重试前应重新取 key');
});

test('网络错误按可重试处理，不可重试的 -404 立即失败',async()=>{
  let calls=0;
  const flaky=fakeFetch([
    ['/x/web-interface/nav',()=>response(navBody())],
    ['/x/web-interface/card',()=>{
      calls++;
      if(calls===1)throw new Error('socket hang up');
      return response({code:0,data:{card:{mid:1,name:'UP'},follower:1,archive_count:1}});
    }]
  ]);
  const client=createBiliClient({fetchImpl:flaky,...instant,baseDelayMs:1});
  assert.equal((await client.resolveUser('1')).user.mid,1);
  assert.equal(calls,2);

  const missing=fakeFetch([['/x/web-interface/card',()=>response({code:-404,message:'啥都木有'})]]);
  const strict=createBiliClient({fetchImpl:missing,...instant,baseDelayMs:1});
  await assert.rejects(()=>strict.resolveUser('9'),/code -404/);
  assert.equal(missing.count('/x/web-interface/card'),1,'不可重试的错误不应反复请求');
});

test('网页投稿接口被风控时切换到 App 接口，并在本会话保持',async()=>{
  const fetchImpl=fakeFetch([
    ['/x/web-interface/nav',()=>response(navBody())],
    ['/x/space/wbi/arc/search',()=>response({code:-412,message:'request was banned'},412)],
    ['app.bilibili.com/x/v2/space/archive',()=>response({code:0,data:{count:948,item:[
      {bvid:'BV1BUCiztE9z',title:'最新视频',duration:1333,ctime:1796806800,play:4528452},
      {bvid:'BV1bLkWzBEx3',title:'第二个',duration:60,ctime:1796374827,play:4390184}
    ]}})]
  ]);
  const client=createBiliClient({fetchImpl,...instant,baseDelayMs:1});
  const first=await client.userVideos(946974,{pn:1});
  assert.equal(first.source,'app');
  assert.equal(first.list.length,2);
  assert.equal(first.page.count,948);
  assert.equal(client.listStrategy,'app');

  const second=await client.userVideos(946974,{pn:2});
  assert.equal(second.source,'app');
  // HTTP 412 是硬拦截，立即切换通道而不是原地重试烧掉封禁窗口
  assert.equal(fetchImpl.count('/x/space/wbi/arc/search'),1,'网页接口 412 后不再重复请求');
  assert.equal(fetchImpl.count('app.bilibili.com'),2,'后续页面直接走 App 接口');
  const appCall=fetchImpl.calls.find(call=>call.url.includes('app.bilibili.com'));
  assert.match(appCall.url,/vmid=946974/);
  assert.match(appCall.url,/sign=[0-9a-f]{32}/);
});

test('分页中途被拦截时保留已取到的视频并给出警告',async()=>{
  let page=0;
  const fetchImpl=fakeFetch([
    ['/x/web-interface/nav',()=>response(navBody())],
    ['/x/space/wbi/arc/search',()=>{
      page++;
      if(page===1)return response({code:0,data:{page:{pn:1,ps:20,count:3},list:{vlist:[
        {bvid:'BV1',title:'一',length:'01:00',pubdate:1,play:1},
        {bvid:'BV2',title:'二',length:'02:00',pubdate:2,play:2}
      ]}}});
      return response({code:-412,message:'request was banned'},412);
    }]
  ]);
  const appBlocked=fakeFetch([
    ['/x/web-interface/nav',()=>response(navBody())],
    ['/x/space/wbi/arc/search',()=>response({code:-412,message:'ban'},412)],
    ['app.bilibili.com/x/v2/space/archive',()=>response({code:-412,message:'ban'},412)]
  ]);
  const client=createBiliClient({fetchImpl,...instant,baseDelayMs:1});
  // 第 1 页成功、第 2 页风控 → 部分结果 + warning，而不是整体失败
  const result=await client.listAllVideos(1,{maxPages:5,gapMin:0,gapMax:0});
  assert.equal(result.videos.length,2);
  assert.equal(result.truncated,true);
  assert.match(result.warning,/第 2 页拉取失败/);

  // 首页就失败且没有备用通道时，错误要抛出来
  const blocked=createBiliClient({fetchImpl:appBlocked,...instant,baseDelayMs:1});
  await assert.rejects(()=>blocked.listAllVideos(1,{maxPages:5,gapMin:0,gapMax:0}),/412|ban/i);
});
