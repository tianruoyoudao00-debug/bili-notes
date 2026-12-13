// 批量任务服务：UP 解析/投稿列举/任务编排。所有笔记都由 note-pipeline.cjs（即 core.cjs 单视频链路）产出。
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

const C=require('./core.cjs');
const P=require('./note-pipeline.cjs');
const store=require('./batch-store.cjs');
const md=require('./markdown.cjs');
const {createBatchQueue}=require('./batch-queue.cjs');
const {createBiliClient}=require('./bili-api.cjs');

const KEEP_IN_WORK_DIR=new Set(['note.json','transcript.txt','video-meta.json','frames.json']);

function writeAtomic(file,text){
  const temporary=`${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary,text,'utf8');
  fs.renameSync(temporary,file);
}

// 成功后只留笔记与转录，删掉视频、抽帧和模型中间文件（批量目录不在 core.cleanupTask 的白名单里）。
function cleanupWorkDir(dir){
  let removed=0;
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    if(!entry.isFile()||KEEP_IN_WORK_DIR.has(entry.name))continue;
    try{fs.unlinkSync(path.join(dir,entry.name));removed++;}catch{}
  }
  return removed;
}

// 断点续传的关键：上次已经提取成功（转录 + 元数据还在）时，重试只重新生成，不再打扰 B站。
function recoverWork(dir){
  try{
    const transcriptFile=path.join(dir,'transcript.txt');
    const metaFile=path.join(dir,'video-meta.json');
    if(!fs.existsSync(transcriptFile)||!fs.existsSync(metaFile))return null;
    const meta=JSON.parse(fs.readFileSync(metaFile,'utf8'));
    const frames=fs.existsSync(path.join(dir,'frames.json'))?JSON.parse(fs.readFileSync(path.join(dir,'frames.json'),'utf8')):[];
    return {
      meta,
      transcript:{text:fs.readFileSync(transcriptFile,'utf8'),source:meta.source||'缓存转录',timed:true},
      frames:Array.isArray(frames)?frames.filter(frame=>frame&&fs.existsSync(frame.path)):[]
    };
  }catch{return null;}
}

function batchSettings(settings={}){
  return {...settings,transcript:'',customTitle:'',keepVideo:false};
}

function stamp(){return new Date().toISOString();}

function createBatchService({dataDir=C.DATA,outputRoot,log=()=>{}}={}){
  const stateDir=path.join(dataDir,'batch');
  const workRoot=path.join(dataDir,'batch-work');
  const listings=new Map();
  const defaultOutput=outputRoot||path.resolve(dataDir,'..','output');
  let active=null;
  let saveTimer=null;

  function pushLog(state,message){
    const text=String(message||'').trim();
    if(!text)return;
    state.logs=Array.isArray(state.logs)?state.logs:[];
    state.logs.push({time:stamp(),message:text.length>300?text.slice(0,300):text});
    if(state.logs.length>120)state.logs=state.logs.slice(-120);
    try{log(text);}catch{}
  }

  function saveNow(state){
    try{store.saveState(stateDir,state);}catch(error){pushLog(state,'保存任务状态失败：'+error.message);}
  }

  // 队列每次状态变化都会回调，这里做 250ms 合并写，避免几百个视频时频繁落盘。
  function scheduleSave(state){
    if(saveTimer)return;
    saveTimer=setTimeout(()=>{saveTimer=null;saveNow(state);},250);
    if(saveTimer.unref)saveTimer.unref();
  }

  function outputDirFor(state,config){
    return path.join(config?.outputRoot||defaultOutput,md.upDirName({name:state.name,mid:state.mid}));
  }

  function rebuildIndex(state,outDir){
    try{
      fs.mkdirSync(outDir,{recursive:true});
      writeAtomic(path.join(outDir,'INDEX.md'),md.indexMarkdown({name:state.name,mid:state.mid,items:state.items}));
    }catch(error){pushLog(state,'更新 INDEX.md 失败：'+error.message);}
  }

  function clientFor(config){
    return createBiliClient({
      cookie:config?.cookie||'',
      requestGapMs:config?.requestGapMs??200,
      log:message=>log(message)
    });
  }

  async function resolveUp(query,config){
    const client=clientFor(config);
    return client.resolveUser(query);
  }

  async function userCard(mid,config){
    return clientFor(config).userCard(mid);
  }

  // 投稿列举放在后台任务里跑，界面通过轮询拿到「已获取 N / 共 M」的进度。
  // resume=true 时从上次中断的下一页继续，已取到的视频作为种子去重。
  function startListing({mid,order='pubdate',resume=false,config}){
    const id=Number(mid);
    if(!Number.isInteger(id)||id<=0)throw new Error('UID 无效。');
    const previous=listings.get(id);
    if(previous?.running)return {mid:id,...publicListing(previous)};
    const seeded=resume&&previous&&previous.total>0?previous:{videos:[],total:0,pages:0,source:''};
    const startPage=resume&&previous?Math.max(1,(previous.pages||0)+1):1;
    const task={
      mid:id,running:true,videos:seeded.videos||[],total:seeded.total||0,pages:seeded.pages||0,
      fetched:(seeded.videos||[]).length,warning:'',error:'',source:seeded.source||'',
      startedAt:Date.now(),order
    };
    listings.set(id,task);
    const client=clientFor(config);
    client.listAllVideos(id,{
      order,maxPages:config?.maxPages||60,startPage,seed:task.videos,
      gapMin:config?.pageGapMinMs??500,gapMax:config?.pageGapMaxMs??1000,
      onPage:page=>{
        task.pages=page.pn;task.total=page.total;task.fetched=page.fetched;
        task.source=page.source;task.videos=page.videos||[];
      }
    }).then(result=>{
      Object.assign(task,{videos:result.videos,total:result.total,pages:result.pages,warning:result.warning,source:result.source});
    }).catch(error=>{
      task.error=error.message;
    }).finally(()=>{
      task.running=false;task.elapsedMs=Date.now()-task.startedAt;
    });
    return {mid:id,...publicListing(task)};
  }

  function publicListing(task){
    return {
      running:!!task.running,
      total:task.total||0,
      pages:task.pages||0,
      fetched:task.fetched||0,
      warning:task.warning||'',
      error:task.error||'',
      source:task.source||'',
      order:task.order,
      elapsedMs:task.elapsedMs||0,
      videos:task.videos||[]
    };
  }

  function getListing(mid){
    const task=listings.get(Number(mid));
    return task?{mid:Number(mid),...publicListing(task)}:{mid:Number(mid),running:false,videos:[],total:0,fetched:0,warning:'',error:''};
  }

  function start({up,videos=[],order='pubdate',retryFailed=false,settings={},key='',config={}}){
    if(active)throw new Error(`已有批量任务在运行（${active.name||active.mid}），请等待完成或先停止。`);
    const mid=Number(up?.mid);
    if(!Number.isInteger(mid)||mid<=0)throw new Error('UID 无效。');
    let state=store.loadState(stateDir,mid)||store.emptyState({mid,name:up.name||'',face:up.face||''});
    if(up.name)state.name=up.name;
    if(up.face)state.face=up.face;
    store.mergeVideos(state,videos,{retryFailed,order});
    if(retryFailed&&!videos.length)store.resetFailed(state);
    const pending=state.items.filter(item=>item.status==='pending');
    if(!pending.length)throw new Error('没有需要生成的视频：已完成的会自动跳过，可先点「重试失败任务」。');

    const settingsUsed=batchSettings(settings);
    state.settings={
      provider:settingsUsed.provider,
      language:settingsUsed.language,
      depth:settingsUsed.depth,
      frames:!!settingsUsed.frames,
      diagrams:settingsUsed.diagrams!==false,
      transcriber:settingsUsed.transcriber
    };
    state.options={
      fetchConcurrency:config.fetchConcurrency,
      generateConcurrency:config.generateConcurrency,
      retries:config.retries
    };
    const outDir=outputDirFor(state,config);
    fs.mkdirSync(outDir,{recursive:true});
    pushLog(state,`开始批量生成：${pending.length} 个视频；提取并发 ${config.fetchConcurrency}、生成并发 ${config.generateConcurrency}、重试 ${config.retries} 次`);
    saveNow(state);

    async function fetchOne(item){
      const workDir=item.workDir||path.join(workRoot,crypto.randomUUID());
      item.workDir=workDir;
      fs.mkdirSync(workDir,{recursive:true});
      const recovered=recoverWork(workDir);
      if(recovered){
        pushLog(state,`${item.bvid} 复用上次已提取的字幕与画面`);
        return {prepared:recovered,workDir};
      }
      const prepared=await P.prepareVideo({
        input:`https://www.bilibili.com/video/${item.bvid}`,
        dir:workDir,
        settings:settingsUsed,
        key,
        log:message=>pushLog(state,`${item.bvid} ${message}`),
        step:(number,message)=>pushLog(state,`${item.bvid} ${message}`)
      });
      writeAtomic(path.join(workDir,'video-meta.json'),JSON.stringify({
        ...prepared.meta,
        bvid:item.bvid,
        pubdate:item.pubdate,
        play:item.play,
        listTitle:item.title,
        source:prepared.transcript.source
      },null,2));
      writeAtomic(path.join(workDir,'frames.json'),JSON.stringify(prepared.frames,null,2));
      return {prepared,workDir};
    }

    async function generateOne(item,payload){
      const {prepared,workDir}=payload;
      const note=await P.composeNote({
        meta:prepared.meta,
        transcript:prepared.transcript,
        frames:prepared.frames,
        settings:settingsUsed,
        key,
        dir:workDir,
        log:message=>pushLog(state,`${item.bvid} ${message}`),
        step:(number,message)=>pushLog(state,`${item.bvid} ${message}`)
      });
      const fileName=md.noteFileName({
        pubdate:item.pubdate||Number(prepared.meta.pubdate)||0,
        title:note.title||item.title,
        bvid:item.bvid
      });
      const target=path.join(outDir,fileName);
      writeAtomic(target,md.noteMarkdown(note,{
        bvid:item.bvid,
        upName:state.name,
        mid:state.mid,
        pubdate:item.pubdate,
        play:item.play,
        duration:item.duration,
        title:item.title
      }));
      item.notePath=target;
      item.noteTitle=note.title||item.title;
      cleanupWorkDir(workDir);
      rebuildIndex(state,outDir);
      pushLog(state,`${item.bvid} 笔记已保存：${fileName}`);
      return {notePath:target,noteTitle:item.noteTitle,fileName};
    }

    // 两个阶段的实现就绪后再建队列：提取阶段受随机间隔限流，生成阶段受信号量限流。
    const queue=createBatchQueue({
      items:state.items,
      fetchItem:fetchOne,
      generateItem:generateOne,
      fetchConcurrency:config.fetchConcurrency,
      generateConcurrency:config.generateConcurrency,
      retries:config.retries,
      retryBaseMs:2000,
      retryFactor:2,
      maxRetryMs:30000,
      rateLimit:{minGapMs:config.fetchGapMinMs,maxGapMs:config.fetchGapMaxMs},
      onUpdate:(item,event)=>{
        if(event?.type==='done')saveNow(state);
        else if(event?.type==='failed'){pushLog(state,`${item.bvid} 失败：${item.error}`);saveNow(state);}
        else scheduleSave(state);
      }
    });

    active={mid,name:state.name,queue,since:Date.now()};
    active.promise=(async()=>{
      let summary;
      try{
        summary=await queue.run();
      }catch(error){
        pushLog(state,'批量任务异常终止：'+error.message);
      }finally{
        rebuildIndex(state,outDir);
        const counts=store.counts(state.items);
        pushLog(state,`批量任务结束：完成 ${counts.done}、失败 ${counts.failed}、待处理 ${counts.pending}`);
        clearTimeout(saveTimer);saveTimer=null;
        saveNow(state);
        active=null;
      }
      return summary;
    })();

    return {mid,count:pending.length,summary:store.summary(state)};
  }

  function retry(mid,{settings={},key='',config={}}={}){
    const id=Number(mid);
    if(!Number.isInteger(id)||id<=0)throw new Error('UID 无效。');
    const state=store.loadState(stateDir,id);
    if(!state)throw new Error('还没有这个 UP 主的任务记录。');
    const count=store.resetFailed(state);
    if(!count)throw new Error('没有失败的视频需要重试。');
    saveNow(state);
    return {...start({up:{mid:id,name:state.name,face:state.face},videos:[],order:state.order,settings,key,config}),retried:count};
  }

  function cancel(mid){
    const id=Number(mid);
    if(!active||active.mid!==id)return {stopped:false,message:'没有正在运行的批量任务。'};
    active.queue.cancel();
    return {stopped:true,message:'已请求停止：进行中的视频会结束当前步骤，未开始的保持待处理。'};
  }

  function getState(mid,config){
    const id=Number(mid);
    const running=!!active&&active.mid===id;
    // 任务在本进程里跑时，fetching/generating 是真实进度，不能当成「中断」
    const state=store.loadState(stateDir,id,{normalizeRunning:!running});
    if(!state){
      // 没有记录时返回空状态而不是 404：界面可以直接渲染「还没有任务」
      return {mid:id,exists:false,running:false,items:[],counts:store.counts([]),logs:[],outputDir:'',indexPath:'',outputRelative:''};
    }
    const outDir=outputDirFor(state,config);
    return {
      ...state,
      exists:true,
      running,
      counts:store.counts(state.items),
      outputDir:outDir,
      indexPath:path.join(outDir,'INDEX.md'),
      outputRelative:path.relative(__dirname,outDir),
      items:state.items.map(item=>({
        ...item,
        noteFile:item.notePath?path.basename(item.notePath):'',
        noteExists:!!item.notePath&&fs.existsSync(item.notePath)
      }))
    };
  }

  function list(){
    return store.listStates(stateDir,{normalizeRunning:false}).map(entry=>({...entry,running:!!active&&active.mid===entry.mid}));
  }

  // 启动时把「运行中」的残留状态标记为可重试，并清理已不存在的笔记路径。
  function init(){
    let repaired=0;
    for(const entry of store.listStates(stateDir)){
      const state=store.loadState(stateDir,entry.mid);
      if(!state)continue;
      for(const item of state.items){
        if(item.status==='failed'&&item.error==='上次运行在该步骤被中断（可重试）')repaired++;
      }
      saveNow(state);
    }
    return {repaired};
  }

  return {
    startListing,getListing,resolveUp,userCard,start,retry,cancel,getState,list,init,
    get running(){return active?{mid:active.mid,name:active.name,since:active.since}:null;},
    cleanupWorkDir,recoverWork,stateDir,workRoot
  };
}

module.exports={createBatchService,cleanupWorkDir,recoverWork,batchSettings,writeAtomic};
