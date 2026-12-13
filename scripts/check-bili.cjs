// 线上诊断：验证 Wbi 签名、Cookie 状态、UP 解析与投稿分页。
// 用法：node scripts/check-bili.cjs 946974
//       node scripts/check-bili.cjs "影视飓风" --pages 2
const C=require('../core.cjs');
const biliConfig=require('../bili-config.cjs');
const {createBiliClient}=require('../bili-api.cjs');

function argValue(flag,fallback){
  const index=process.argv.indexOf(flag);
  return index>0&&process.argv[index+1]?process.argv[index+1]:fallback;
}

(async()=>{
  const query=process.argv[2]||'946974';
  const pages=Number(argValue('--pages',1));
  const config=biliConfig.loadConfig({dataDir:C.DATA});
  console.log('Cookie：'+(config.hasCookie?`已配置（${config.cookieSource}）`:'未配置（匿名）'));
  const client=createBiliClient({cookie:config.cookie,log:message=>console.log('  ·',message)});

  const keys=await client.wbiKeys();
  console.log('Wbi key：img='+keys.imgKey+' sub='+keys.subKey+' isLogin='+keys.isLogin+' uname='+(keys.uname||'—'));

  const resolved=await client.resolveUser(query);
  if(resolved.kind==='uid'){
    console.log('UID 详情：'+JSON.stringify(resolved.user));
  }else{
    console.log('搜索到 '+resolved.candidates.length+' 个候选：');
    for(const candidate of resolved.candidates.slice(0,5))console.log(`  ${candidate.mid}  ${candidate.name}  粉丝 ${candidate.fans}  投稿 ${candidate.videos}`);
  }

  const mid=resolved.kind==='uid'?resolved.user.mid:resolved.candidates[0].mid;
  const page=await client.userVideos(mid,{pn:1,ps:20});
  console.log(`投稿第 1 页：共 ${page.page.count} 个，本页 ${page.list.length} 个，通道 ${page.source}`);
  for(const video of page.list.slice(0,3))console.log(`  ${video.bvid}  ${video.title.slice(0,28)}  时长 ${video.duration}s  播放 ${video.play}  发布 ${new Date(video.pubdate*1000).toLocaleDateString('zh-CN')}`);

  if(pages>1){
    const all=await client.listAllVideos(mid,{maxPages:pages,onPage:p=>console.log(`  第 ${p.pn} 页：累计 ${p.fetched} / ${p.total||'?'}`)});
    console.log(`连续拉取 ${pages} 页：共 ${all.videos.length} 个，truncated=${all.truncated}${all.warning?'，警告：'+all.warning:''}`);
  }
  console.log('诊断通过。');
})().catch(error=>{
  console.error('诊断失败：'+(error.code?`code ${error.code} `:'')+error.message);
  if(error.name==='BiliError'&&[412,-412,-352].includes(error.code||error.status))console.error('提示：配置 SESSDATA Cookie 可显著降低风控概率。');
  process.exit(1);
});
