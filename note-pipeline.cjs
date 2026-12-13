// 单视频生成链路（从 server.cjs 的 processJob 抽出）：解析 → 字幕/转录 → 抽帧 → 模型生成。
// 单条生成与批量生成都走这里，保证两条入口共用同一套 core.cjs 逻辑。
const fs=require('node:fs');
const path=require('node:path');
const C=require('./core.cjs');

function noop(){}

function toolsDir(){return process.env.BILINOTES_TOOLS||path.join(C.ROOT,'tools');}

// 第一阶段：视频信息 + 字幕/转录 + 抽样画面（批量队列的 Fetch Worker 调用的就是它）。
async function prepareVideo({input,dir,settings={},key='',log=noop,step=noop,reuse=null}){
  fs.mkdirSync(dir,{recursive:true});
  let video;
  if(reuse?.transcript){
    const target=C.normalize(input),meta=reuse.note?.meta||{};
    video={target,info:{...meta,title:meta.title||reuse.note?.title,webpage_url:target.url},ytdlp:path.join(toolsDir(),'yt-dlp.exe')};
    if(reuse.videoFile)video.file=reuse.videoFile;
    step(1,'已读取历史任务，使用当前设置创建新版本');
  }else if(settings.transcript?.trim()){
    const target=C.normalize(input);
    // 手动字幕是站点拦截匿名读取时的兜底路径。
    video={target,info:{title:settings.customTitle||target.id||'视频笔记',id:target.id,url:target.url,webpage_url:target.url,uploader:'用户提供字幕'},ytdlp:path.join(toolsDir(),'yt-dlp.exe')};
  }else{
    step(1,'解析视频');
    video=await C.inspectVideo(input,dir,log);
  }

  step(2,'读取字幕或转录音频');
  const transcript=reuse?.transcript?{text:reuse.transcript,source:reuse.note?.source||'历史任务转录',timed:true}:await C.obtainTranscript(video,dir,settings,key,log);
  if(reuse?.transcript)log('复用已保存的转录文本，无需重新转录音频');
  fs.writeFileSync(path.join(dir,'transcript.txt'),transcript.text);

  step(3,'准备视频画面');
  let frames=[];
  const manual=!!settings.transcript?.trim()||!!reuse?.manual;
  if(settings.frames&&!manual){
    if(reuse&&!reuse.videoFile)log('当前设置需要画面，已清理的视频将重新获取');
    frames=await C.obtainFrames(video,dir,settings,log);
  }else if(settings.frames)log('手动字幕来源不下载视频画面。');

  if(settings.keepVideo&&!manual){
    const media=await C.ensureVideo(video,dir,log);
    if(path.dirname(path.resolve(media))!==path.resolve(dir)){
      const saved=path.join(dir,'video'+path.extname(media));
      try{fs.linkSync(media,saved);}catch{fs.copyFileSync(media,saved);}
    }
  }

  const meta={
    title:video.info.title,
    id:video.info.id,
    url:video.info.webpage_url||video.target.url,
    platform:video.target.platform||'bilibili',
    uploader:video.info.uploader,
    duration:video.info.duration,
    description:String(video.info.description||'').slice(0,10000)
  };
  return {video,transcript,frames,meta,manual};
}

// 第二阶段：调用模型生成结构化笔记并原子落盘（批量队列的 LLM Worker 调用的就是它）。
// prompt 可选：仓库笔记等别的题材传入自己的提示词，仍复用同一套模型调用与 schema 校验。
async function composeNote({meta,transcript,frames=[],settings={},key='',dir,log=noop,step=noop,decorate=noop,prompt}){
  step(4,'整理学术笔记');
  const note=await C.generate(meta,transcript,frames,{...settings,frames:frames.length>0},key,dir,log,{prompt});
  decorate(note);
  const target=path.join(dir,'note.json');
  fs.writeFileSync(`${target}.tmp`,JSON.stringify(note,null,2));
  fs.renameSync(`${target}.tmp`,target);
  return note;
}

// 第三步：成功后才清理缓存；返回结果由调用方决定提示文案。
function finishTask(dir,keepVideo=false){
  return C.cleanupTask(dir,!!keepVideo);
}

// 便捷组合：一次跑完整链路（单条生成之外的脚本、测试使用）。
async function runNotePipeline(options={}){
  const prepared=await prepareVideo(options);
  const note=await composeNote({...options,...prepared});
  let cleaned=null;
  try{cleaned=finishTask(options.dir,!!options.settings?.keepVideo);}catch(error){cleaned={error:error.message};}
  return {note,prepared,cleaned};
}

module.exports={prepareVideo,composeNote,finishTask,runNotePipeline,toolsDir};
