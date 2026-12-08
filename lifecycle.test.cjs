const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const C=require('./core.cjs');const {createWindowManager}=require('./window.cjs');
function fixture(){const dir=path.join(C.DATA,crypto.randomUUID());fs.mkdirSync(dir);return dir;}
function clear(dir){assert.equal(path.dirname(path.resolve(dir)),path.resolve(C.DATA));for(const n of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,n));fs.rmdirSync(dir);}
function committed(dir){fs.writeFileSync(path.join(dir,'note.json'),JSON.stringify({title:'测试',sections:[]}));fs.writeFileSync(path.join(dir,'transcript.txt'),'转录原文');}
test('成功后默认只留下完整笔记和转录',()=>{const dir=fixture();try{committed(dir);for(const n of ['video.mp4','frame-0.jpg','segment-000.wav','local-0.txt','response.json','schema.json','metadata.json','note.json.tmp'])fs.writeFileSync(path.join(dir,n),'cache');C.cleanupTask(dir);assert.deepEqual(fs.readdirSync(dir).sort(),['note.json','transcript.txt']);assert.equal(fs.readFileSync(path.join(dir,'transcript.txt'),'utf8'),'转录原文');}finally{clear(dir);}});
test('保留开关只留一份视频，也迁移旧的重复缓存',()=>{const dir=fixture();try{committed(dir);for(const n of ['audio.mp4','visual.mp4','frame-0.jpg','response.json'])fs.writeFileSync(path.join(dir,n),'cache');const result=C.cleanupTask(dir,true);assert.equal(result.retainedVideo,'video.mp4');assert.deepEqual(fs.readdirSync(dir).sort(),['note.json','transcript.txt','video.mp4']);C.cleanupTask(dir,true);assert.equal(fs.readFileSync(path.join(dir,'video.mp4'),'utf8'),'cache');}finally{clear(dir);}});
test('没有完整成功笔记时保留视频，不允许清理 DATA 根目录',()=>{const dir=fixture();try{fs.writeFileSync(path.join(dir,'video.mp4'),'original');assert.throws(()=>C.cleanupTask(dir));assert.equal(fs.readFileSync(path.join(dir,'video.mp4'),'utf8'),'original');assert.throws(()=>C.cleanupTask(C.DATA));}finally{clear(dir);}});
test('转录与抽帧获取相同文件，并发请求也只下载一次',async()=>{const dir=fixture(),previous=global.fetch;let downloads=0;try{global.fetch=async url=>{const s=String(url);if(s.includes('/view?'))return Response.json({code:0,data:{pages:[{cid:1}]}});if(s.includes('/playurl?'))return Response.json({code:0,data:{durl:[{url:'https://media.example/video.mp4'}]}});downloads++;return new Response('video bytes');};const v={target:{url:'https://www.bilibili.com/video/BV17x411w7KC',page:1}};const [a,b]=await Promise.all([C.ensureVideo(v,dir,()=>{}),C.ensureVideo(v,dir,()=>{})]);assert.equal(a,b);assert.equal(await C.ensureVideo(v,dir,()=>{}),a);assert.equal(downloads,1);assert.deepEqual(fs.readdirSync(dir),['video.mp4']);}finally{global.fetch=previous;clear(dir);}});
test('已有窗口时多次手动和自动启动均不打开新窗口',async()=>{let launches=0;const flags=[];const open=createWindowManager({probe:async focus=>{flags.push(focus);return true;},launch:()=>{launches++;}});assert.equal(await open(),'existing');assert.equal(await open({focus:true}),'existing');assert.equal(await open(),'existing');assert.equal(launches,0);assert.deepEqual(flags,[false,true,false]);});
test('启动并发和窗口创建延迟不会产生重复窗口，关闭后可重开',async()=>{let launches=0,now=0;const open=createWindowManager({probe:async()=>false,launch:()=>{launches++;},clock:()=>now,wait:async()=>{}});await Promise.all([open(),open(),open()]);assert.equal(launches,1);now=500;assert.equal(await open(),'opening');assert.equal(launches,1);now=11000;assert.equal(await open({focus:true}),'opened');assert.equal(launches,2);});
test('已经出现过的窗口关闭后立即重开不受十秒等待限制',async()=>{let exists=false,launches=0;const open=createWindowManager({probe:async()=>exists,launch:()=>{launches++;exists=true;},clock:()=>0,wait:async()=>{}});assert.equal(await open(),'opened');exists=false;assert.equal(await open({focus:true}),'opened');assert.equal(launches,2);assert.equal(await open(),'existing');});
test('任务流程仅在笔记成功落盘后清理，保留开关和失败分支均生效',async()=>{
 const {processJob}=require('./server.cjs');const original={inspectVideo:C.inspectVideo,obtainTranscript:C.obtainTranscript,generate:C.generate,ensureVideo:C.ensureVideo};
 try{
  C.inspectVideo=async()=>({info:{title:'测试'},target:{url:'https://www.bilibili.com/video/BV17x411w7KC'}});
  C.obtainTranscript=async(v,dir)=>{fs.writeFileSync(path.join(dir,'video.mp4'),'video');fs.writeFileSync(path.join(dir,'frame-0.jpg'),'frame');return {text:'转录原文',source:'测试'};};
  C.ensureVideo=async(v,dir)=>path.join(dir,'video.mp4');
  for(const mode of ['delete','keep','failure']){
   const dir=fixture();try{
    C.generate=async(meta,transcript,frames,settings)=>{fs.writeFileSync(path.join(dir,'response.json'),'temporary');if(mode==='failure')throw Error('测试生成失败');return {title:'测试笔记',sections:[],settings};};
    const job={id:path.basename(dir),input:'BV17x411w7KC',step:1,logs:[]};await processJob(job,{frames:false,keepVideo:mode==='keep'},'');
    assert.equal(job.status,mode==='failure'?'error':'done');
    if(mode==='failure'){assert.ok(fs.existsSync(path.join(dir,'video.mp4')));assert.ok(!fs.existsSync(path.join(dir,'note.json')));}
    else assert.deepEqual(fs.readdirSync(dir).sort(),mode==='keep'?['note.json','transcript.txt','video.mp4']:['note.json','transcript.txt']);
   }finally{clear(dir);}
  }
 }finally{Object.assign(C,original);}
});
