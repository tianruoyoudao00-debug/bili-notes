const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const C=require('./core.cjs');const {processJob,regenerationSource}=require('./server.cjs');
function fixture(){const id=crypto.randomUUID(),dir=path.join(C.DATA,id);fs.mkdirSync(dir);return {id,dir};}
function clear(f){assert.equal(path.dirname(f.dir),C.DATA);for(const file of fs.readdirSync(f.dir))fs.unlinkSync(path.join(f.dir,file));fs.rmdirSync(f.dir);}
function source({media=false,manual=false}={}){const f=fixture();const note={title:'原始笔记',source:manual?'手动提供的字幕/转录':'YouTube字幕 en',meta:{url:'https://www.youtube.com/watch?v=jNQXAC9IVRw',title:'原视频标题',platform:'youtube',uploader:'原作者',duration:19},settings:{language:'zh'},sections:[]};fs.writeFileSync(path.join(f.dir,'note.json'),JSON.stringify(note));fs.writeFileSync(path.join(f.dir,'transcript.txt'),'[0s] Original transcript text.');if(media)fs.writeFileSync(path.join(f.dir,'video.mp4'),'original-video');return f;}
test('重新生成复用原转录与视频，采用新配置且不覆盖原笔记',async()=>{
 const old=source({media:true}),fresh=fixture(),originalNote=fs.readFileSync(path.join(old.dir,'note.json'));const saved={generate:C.generate,obtainTranscript:C.obtainTranscript,inspectVideo:C.inspectVideo,obtainFrames:C.obtainFrames};
 try{
  C.obtainTranscript=async()=>{throw Error('不应重新转录');};C.inspectVideo=async()=>{throw Error('不应重新解析');};
  C.obtainFrames=async(video,dir)=>{assert.equal(video.file,path.join(old.dir,'video.mp4'));fs.writeFileSync(path.join(dir,'frame-0.jpg'),'frame');return [{path:path.join(dir,'frame-0.jpg'),second:1}];};
  C.generate=async(meta,transcript,frames,settings)=>{assert.equal(meta.uploader,'原作者');assert.equal(transcript.text,'[0s] Original transcript text.');assert.equal(settings.language,'bilingual');assert.equal(settings.depth,'detailed');assert.equal(settings.provider,'deepseek');assert.equal(frames.length,1);return {title:'新双语笔记',sections:[],settings};};
  const reuse=regenerationSource(old.id),j={id:fresh.id,input:reuse.input,step:1,logs:[],regeneratedFrom:old.id};
  await processJob(j,{provider:'deepseek',language:'bilingual',depth:'detailed',frames:true,keepVideo:false},'',reuse);
  assert.equal(j.status,'done');assert.equal(JSON.parse(fs.readFileSync(path.join(fresh.dir,'note.json'))).regeneratedFrom,old.id);
  assert.deepEqual(fs.readdirSync(fresh.dir).sort(),['note.json','transcript.txt']);assert.deepEqual(fs.readFileSync(path.join(old.dir,'note.json')),originalNote);assert.equal(fs.readFileSync(path.join(old.dir,'video.mp4'),'utf8'),'original-video');
 }finally{Object.assign(C,saved);clear(fresh);clear(old);}
});
test('重新生成保留视频时新旧版本均可独立保留有效视频',async()=>{
 const old=source({media:true}),fresh=fixture(),original=C.generate;
 try{C.generate=async(m,t,f,settings)=>({title:'新版本',sections:[],settings});const reuse=regenerationSource(old.id),j={id:fresh.id,input:reuse.input,step:1,logs:[]};await processJob(j,{frames:false,keepVideo:true},'',reuse);assert.equal(j.status,'done');assert.deepEqual(fs.readdirSync(fresh.dir).sort(),['note.json','transcript.txt','video.mp4']);assert.equal(fs.readFileSync(path.join(fresh.dir,'video.mp4'),'utf8'),'original-video');assert.equal(fs.readFileSync(path.join(old.dir,'video.mp4'),'utf8'),'original-video');}finally{C.generate=original;clear(fresh);clear(old);}
});
test('已清理的视频按新配置重新获取画面，仍复用已有转录',async()=>{
 const old=source(),fresh=fixture(),saved={generate:C.generate,obtainFrames:C.obtainFrames};let frameCalls=0;
 try{C.obtainFrames=async v=>{assert.equal(v.file,undefined);assert.equal(v.target.platform,'youtube');frameCalls++;return [{second:1}];};C.generate=async(m,t,f,settings)=>({title:'新版本',sections:[],settings});const reuse=regenerationSource(old.id),j={id:fresh.id,input:reuse.input,step:1,logs:[]};await processJob(j,{frames:true},'',reuse);assert.equal(j.status,'done');assert.equal(frameCalls,1);assert.ok(j.logs.some(l=>l.message.includes('重新获取')));}finally{Object.assign(C,saved);clear(fresh);clear(old);}
});
test('手动字幕历史任务重新生成时仍不下载视频',async()=>{
 const old=source({manual:true}),fresh=fixture(),saved={generate:C.generate,obtainFrames:C.obtainFrames,ensureVideo:C.ensureVideo};
 try{C.obtainFrames=C.ensureVideo=async()=>{throw Error('手动字幕不应下载视频');};C.generate=async(m,t,f,settings)=>{assert.equal(f.length,0);assert.equal(settings.frames,false);return {title:'新版本',sections:[],settings};};const reuse=regenerationSource(old.id),j={id:fresh.id,input:reuse.input,step:1,logs:[]};await processJob(j,{frames:true,keepVideo:true},'',reuse);assert.equal(j.status,'done');}finally{Object.assign(C,saved);clear(fresh);clear(old);}
});
