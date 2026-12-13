// 批量任务状态持久化：每个 UP 主一份 JSON，原子写入，支持断点续传与「重试失败任务」。
const fs=require('node:fs');
const path=require('node:path');

const VERSION=1;

function stateFile(stateDir,mid){
  return path.join(stateDir,`${Number(mid)||0}.json`);
}

function ensureDir(dir){
  fs.mkdirSync(dir,{recursive:true});
  return dir;
}

function emptyState({mid,name='',face=''}={}){
  const nowStamp=new Date().toISOString();
  return {
    version:VERSION,
    mid:Number(mid)||0,
    name:String(name||''),
    face:String(face||''),
    createdAt:nowStamp,
    updatedAt:nowStamp,
    order:'pubdate',
    items:[]
  };
}

function normalizeItem(item={}){
  return {
    bvid:String(item.bvid||''),
    title:String(item.title||''),
    description:String(item.description||'').slice(0,2000),
    cover:String(item.cover||''),
    duration:Number(item.duration)||0,
    pubdate:Number(item.pubdate)||0,
    play:Number(item.play)||0,
    status:item.status||'pending',
    message:String(item.message||''),
    error:String(item.error||''),
    failedPhase:String(item.failedPhase||''),
    attempts:item.attempts&&typeof item.attempts==='object'?{...item.attempts}:{},
    workDir:String(item.workDir||''),
    notePath:String(item.notePath||''),
    noteTitle:String(item.noteTitle||''),
    updatedAt:String(item.updatedAt||'')
  };
}

// 读取时把「运行中」状态视为中断，交给用户决定是继续还是重试。
// normalizeRunning=false 用于任务正在本进程内运行时：那时的 fetching/generating 是真实进度。
function normalizeState(state={},options={}){
  const normalizeRunning=options.normalizeRunning!==false;
  const items=Array.isArray(state.items)?state.items.map(normalizeItem):[];
  for(const item of items){
    if(normalizeRunning&&(item.status==='fetching'||item.status==='generating')){
      const interrupted=item.status;
      item.status='failed';
      item.error=item.error||'上次运行在该步骤被中断（可重试）';
      item.failedPhase=item.failedPhase||(interrupted==='generating'?'generate':'fetch');
      item.message='运行被中断';
    }
    if(!item.status)item.status='pending';
  }
  return {
    ...emptyState({mid:state.mid,name:state.name,face:state.face}),
    ...state,
    version:VERSION,
    mid:Number(state.mid)||0,
    order:state.order==='click'?'click':'pubdate',
    items
  };
}

function loadState(stateDir,mid,options={}){
  const file=stateFile(stateDir,mid);
  try{
    return normalizeState(JSON.parse(fs.readFileSync(file,'utf8')),options);
  }catch{
    return null;
  }
}

function saveState(stateDir,state){
  ensureDir(stateDir);
  state.updatedAt=new Date().toISOString();
  const file=stateFile(stateDir,state.mid);
  const temporary=`${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary,JSON.stringify({...state,version:VERSION},null,2),'utf8');
  fs.renameSync(temporary,file);
  return state;
}

function listStates(stateDir,options={}){
  let names=[];
  try{names=fs.readdirSync(stateDir);}catch{return [];}
  const result=[];
  for(const name of names){
    if(!/^\d+\.json$/.test(name))continue;
    try{
      const state=normalizeState(JSON.parse(fs.readFileSync(path.join(stateDir,name),'utf8')),options);
      result.push(summary(state));
    }catch{}
  }
  return result.sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

function counts(items=[]){
  const tally={pending:0,fetching:0,generating:0,done:0,failed:0};
  for(const item of items)tally[item.status]=(tally[item.status]||0)+1;
  return tally;
}

function summary(state){
  return {
    mid:state.mid,
    name:state.name,
    face:state.face,
    order:state.order,
    createdAt:state.createdAt,
    updatedAt:state.updatedAt,
    counts:counts(state.items),
    total:state.items.length
  };
}

// 把新选择的视频并入状态：已完成的默认跳过，失败的可按需重置，其它字段始终刷新为最新元数据。
function mergeVideos(state,videos=[],{retryFailed=false,order='pubdate'}={}){
  const existing=new Map(state.items.map(item=>[item.bvid,item]));
  for(const video of videos){
    const bvid=String(video?.bvid||'');
    if(!bvid)continue;
    const fresh=normalizeItem({...video,status:'pending'});
    const current=existing.get(bvid);
    if(!current){
      state.items.push(fresh);
      existing.set(bvid,fresh);
      continue;
    }
    Object.assign(current,{
      title:fresh.title||current.title,
      description:fresh.description||current.description,
      cover:fresh.cover||current.cover,
      duration:fresh.duration||current.duration,
      pubdate:fresh.pubdate||current.pubdate,
      play:fresh.play||current.play
    });
    if(current.status==='failed'&&retryFailed){
      Object.assign(current,{status:'pending',error:'',failedPhase:'',message:'等待重试',attempts:{}});
    }
  }
  state.order=order==='click'?'click':'pubdate';
  return state;
}

// 重试失败项：只把 failed 重置为 pending，done 一律保留。
function resetFailed(state){
  let count=0;
  for(const item of state.items){
    if(item.status!=='failed')continue;
    Object.assign(item,{status:'pending',error:'',failedPhase:'',message:'等待重试',attempts:{}});
    count++;
  }
  return count;
}

function hasWork(state){
  return state.items.some(item=>item.status==='pending');
}

module.exports={
  VERSION,stateFile,ensureDir,emptyState,normalizeItem,normalizeState,loadState,saveState,
  listStates,summary,counts,mergeVideos,resetFailed,hasWork
};
