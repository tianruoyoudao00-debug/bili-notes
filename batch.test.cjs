const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const P=require('./note-pipeline.cjs');
const {createBatchService}=require('./batch.cjs');

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function config(outputRoot){
  return {
    fetchConcurrency:1,generateConcurrency:1,retries:0,
    fetchGapMinMs:0,fetchGapMaxMs:0,pageGapMinMs:0,pageGapMaxMs:0,maxPages:5,
    requestGapMs:0,outputRoot
  };
}

async function waitIdle(service,mid,cfg,budgetMs=8000){
  const deadline=Date.now()+budgetMs;
  while(Date.now()<deadline){
    const state=service.getState(mid,cfg);
    if(state&&!state.running)return state;
    await sleep(25);
  }
  throw new Error('批量任务没有在预期时间内结束');
}

test('服务层：单条失败不影响其它视频，续跑跳过已完成并只重试失败项',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bili-batch-service-'));
  const original={prepareVideo:P.prepareVideo,composeNote:P.composeNote};
  const calls=new Map();
  const workDirs=new Map();
  let failBV2=true;
  try{
    // 用桩替换真实链路：只验证编排、持久化与重试策略
    P.prepareVideo=async({input,dir,step})=>{
      const bvid=String(input).match(/BV[0-9A-Za-z]+/)?.[0]||'BV?';
      workDirs.set(dir,bvid);
      fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(path.join(dir,'transcript.txt'),`${bvid} 的转录`);
      step(1,'解析视频');step(2,'读取字幕');step(3,'准备画面');
      return {meta:{title:`视频 ${bvid}`,id:bvid,url:`https://www.bilibili.com/video/${bvid}`,uploader:'测试UP',duration:600},transcript:{text:`${bvid} 的转录`,source:'测试字幕',timed:true},frames:[],manual:false};
    };
    P.composeNote=async({meta,dir})=>{
      const bvid=workDirs.get(dir);
      calls.set(bvid,(calls.get(bvid)||0)+1);
      if(bvid==='BV2'&&failBV2)throw Error('模型暂时不可用');
      return {
        title:`笔记 ${bvid}`,subtitle:'副标题',overview:'概述',outcomes:[],sections:[],
        summary:['总结'],takeaways:['要点'],diagrams:[],meta,source:'测试字幕',created:new Date().toISOString(),settings:{}
      };
    };

    const service=createBatchService({dataDir:path.join(root,'data'),outputRoot:path.join(root,'output')});
    const cfg=config(path.join(root,'output'));
    const videos=[
      {bvid:'BV1',title:'第一个',duration:600,pubdate:new Date(2024,0,2,12).getTime()/1000,play:100},
      {bvid:'BV2',title:'第二个',duration:300,pubdate:new Date(2024,0,3,12).getTime()/1000,play:200}
    ];
    service.start({up:{mid:42,name:'测试UP'},videos,settings:{provider:'codex',language:'zh'},key:'',config:cfg});
    const afterFirst=await waitIdle(service,42,cfg);
    assert.equal(afterFirst.counts.done,1);
    assert.equal(afterFirst.counts.failed,1);
    const failed=afterFirst.items.find(item=>item.bvid==='BV2');
    assert.equal(failed.status,'failed');
    assert.match(failed.error,/模型暂时不可用/);

    const outDir=afterFirst.outputDir;
    const notes=fs.readdirSync(outDir).filter(name=>name.endsWith('.md')&&name!=='INDEX.md');
    assert.equal(notes.length,1,'只有成功的视频产出笔记');
    assert.match(notes[0],/^2024-01-02_.*_BV1\.md$/);
    const index=fs.readFileSync(path.join(outDir,'INDEX.md'),'utf8');
    assert.ok(index.includes(notes[0]),'INDEX 应链接已生成的笔记');
    assert.match(index,/## 未完成的视频/,'INDEX 应列出失败项');

    // 断点续传：BV1 已经 done，不应再次调用提取或生成
    failBV2=false;
    service.retry(42,{settings:{provider:'codex',language:'zh'},key:'',config:cfg});
    const afterRetry=await waitIdle(service,42,cfg);
    assert.equal(afterRetry.counts.done,2);
    assert.equal(afterRetry.counts.failed,0);
    assert.equal(calls.get('BV1'),1,'已完成视频不应重复生成');
    assert.equal(calls.get('BV2'),2,'失败项重试一次即成功');
    const all=fs.readdirSync(outDir).filter(name=>name.endsWith('.md')&&name!=='INDEX.md');
    assert.equal(all.length,2);
    const finalIndex=fs.readFileSync(path.join(outDir,'INDEX.md'),'utf8');
    assert.match(finalIndex,/已生成 2 \/ 共 2 个任务/);
  }finally{
    P.prepareVideo=original.prepareVideo;
    P.composeNote=original.composeNote;
    fs.rmSync(root,{recursive:true,force:true});
  }
});
