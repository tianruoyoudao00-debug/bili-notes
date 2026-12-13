// 两阶段受控并行队列：提取阶段（Fetch Worker，默认 1）→ 生成阶段（LLM Worker，默认 3）。
// 目标：不是纯串行，也不是无上限并行；单个视频失败只影响它自己，指数退避后仍失败则记录并继续。
const defaultSleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function createSemaphore(limit){
  const size=Math.max(1,Math.floor(limit));
  let active=0;
  const waiting=[];
  return {
    get active(){return active;},
    get limit(){return size;},
    get pending(){return waiting.length;},
    async acquire(){
      if(active<size){active++;return;}
      await new Promise(resolve=>waiting.push(resolve));
    },
    release(){
      const next=waiting.shift();
      if(next)next();          // 名额直接转交给下一个等待者，active 不变
      else if(active>0)active--;
    }
  };
}

// 串行化的最小间隔限流器：并发 worker 也不会在同一毫秒连发请求。
function createRateLimiter({minGapMs=0,maxGapMs=0,random=Math.random,sleep=defaultSleep,now=Date.now}={}){
  let lastAt=-Infinity;
  let chain=Promise.resolve();
  const low=Math.max(0,Number(minGapMs)||0);
  const high=Math.max(low,Number(maxGapMs)||0);
  return {
    acquire(){
      const run=chain.then(async()=>{
        const gap=low===high?low:low+random()*(high-low);
        const wait=lastAt+gap-now();
        if(wait>0)await sleep(wait);
        lastAt=now();
        return gap;
      });
      chain=run.then(()=>{},()=>{});
      return run;
    }
  };
}

function errorMessage(error){
  if(!error)return '未知错误';
  const text=String(error.message||error);
  return text.length>500?text.slice(0,500):text;
}

function stamp(){return new Date().toISOString();}

function createBatchQueue(options={}){
  const {
    items=[],
    fetchItem,
    generateItem,
    fetchConcurrency=1,
    generateConcurrency=3,
    retries=3,
    retryBaseMs=1500,
    retryFactor=2,
    maxRetryMs=30000,
    rateLimit={},
    sleep=defaultSleep,
    random=Math.random,
    now=Date.now,
    onUpdate=()=>{},
    isCancelled=()=>false
  }=options;
  if(typeof fetchItem!=='function')throw new Error('createBatchQueue 需要 fetchItem。');
  if(typeof generateItem!=='function')throw new Error('createBatchQueue 需要 generateItem。');

  const queue=items.filter(item=>!item.status||item.status==='pending');
  const bufferLimit=Math.max(2,Math.floor(options.bufferLimit||Math.max(4,generateConcurrency*2)));
  const buffer=createSemaphore(bufferLimit);
  const limiter=createRateLimiter({...rateLimit,sleep,random,now});
  const maxAttempts=Math.max(1,Math.floor(retries)+1);
  const ready=[];
  const readyWaiters=[];
  let cursor=0;
  let fetchingDone=false;
  let cancelled=false;
  let started=false;
  let startedAt=0;
  let peakFetch=0;
  let peakGenerate=0;
  let fetchActive=0;
  let generateActive=0;
  let completed=0;

  const delay=(attempt)=>Math.min(maxRetryMs,Math.round(retryBaseMs*retryFactor**(attempt-1)*(0.8+random()*0.4)));

  function stopRequested(){return cancelled||isCancelled();}

  function emit(item,event){
    try{onUpdate(item,event);}catch{/* 持久化失败不应中断队列 */}
  }

  function setStatus(item,status,message){
    item.status=status;
    item.updatedAt=stamp();
    if(message!==undefined)item.message=message;
    emit(item,{type:'status',status});
  }

  function resetPending(item,message){
    item.status='pending';
    item.updatedAt=stamp();
    if(message)item.message=message;
    emit(item,{type:'status',status:'pending'});
  }

  function markFailed(item,error,phase){
    item.status='failed';
    item.error=errorMessage(error);
    item.failedPhase=phase;
    item.updatedAt=stamp();
    emit(item,{type:'failed',phase,error:item.error});
  }

  async function withRetry(item,phase,task){
    for(let attempt=1;attempt<=maxAttempts;attempt++){
      item.attempts={...(item.attempts||{}),[phase]:(item.attempts?.[phase]||0)+1};
      try{
        return await task(attempt);
      }catch(error){
        item.error=errorMessage(error);
        item.updatedAt=stamp();
        if(attempt>=maxAttempts||stopRequested())throw error;
        const wait=delay(attempt);
        item.message=`${phase==='fetch'?'提取':'生成'}失败，${wait}ms 后重试（${attempt}/${maxAttempts-1}）`;
        emit(item,{type:'retry',phase,attempt,delay:wait,error:item.error});
        await sleep(wait);
      }
    }
    throw new Error('重试次数用尽');
  }

  function notifyReady(){
    const waiter=readyWaiters.shift();
    if(waiter)waiter();
  }

  async function takeReady(){
    while(!ready.length){
      if(fetchingDone||cancelled)return null;
      await new Promise(resolve=>readyWaiters.push(resolve));
    }
    return ready.shift();
  }

  async function fetchWorker(){
    while(!stopRequested()){
      if(cursor>=queue.length)break;
      const item=queue[cursor++];
      await buffer.acquire();
      if(stopRequested()){buffer.release();break;}
      let payload;
      try{
        payload=await withRetry(item,'fetch',async()=>{
          await limiter.acquire();
          setStatus(item,'fetching','正在提取视频信息与字幕');
          fetchActive++;peakFetch=Math.max(peakFetch,fetchActive);
          try{return await fetchItem(item);}
          finally{fetchActive--;}
        });
      }catch(error){
        buffer.release();
        if(stopRequested())resetPending(item,'已取消');
        else markFailed(item,error,'fetch');
        continue;
      }
      item.fetched=true;
      ready.push({item,payload});
      notifyReady();
    }
    fetchingDone=true;
    readyWaiters.splice(0).forEach(resolve=>resolve());
  }

  async function generateWorker(){
    while(!cancelled){
      const entry=await takeReady();
      if(!entry)break;
      buffer.release();
      if(cancelled){
        if(entry.payload?.cleanup)entry.payload.cleanup();
        resetPending(entry.item,'已取消');
        continue;
      }
      const {item,payload}=entry;
      try{
        const result=await withRetry(item,'generate',async()=>{
          setStatus(item,'generating',item.message||'正在生成笔记');
          generateActive++;peakGenerate=Math.max(peakGenerate,generateActive);
          try{return await generateItem(item,payload);}
          finally{generateActive--;}
        });
        item.status='done';
        item.error='';
        item.failedPhase='';
        item.message='已完成';
        item.updatedAt=stamp();
        if(result&&typeof result==='object')item.result=result;
        completed++;
        emit(item,{type:'done',result});
      }catch(error){
        if(stopRequested())resetPending(item,'已取消');
        else markFailed(item,error,'generate');
      }
    }
  }

  function stats(){
    const count=status=>items.filter(item=>item.status===status).length;
    return {
      total:items.length,
      pending:count('pending')+count(undefined),
      fetching:count('fetching'),
      generating:count('generating'),
      done:count('done'),
      failed:count('failed'),
      queued:queue.length,
      buffer:ready.length,
      peakFetch,
      peakGenerate
    };
  }

  async function run(){
    if(started)throw new Error('这个队列已经运行过，请重新创建。');
    started=true;
    startedAt=now();
    const workers=[
      ...Array.from({length:Math.max(1,Math.floor(fetchConcurrency))},()=>fetchWorker()),
      ...Array.from({length:Math.max(1,Math.floor(generateConcurrency))},()=>generateWorker())
    ];
    await Promise.allSettled(workers);
    const summary=stats();
    return {...summary,elapsedMs:now()-startedAt,cancelled:stopRequested(),planned:queue.length,completed};
  }

  function cancel(){
    cancelled=true;
    for(const entry of ready.splice(0)){
      if(entry.payload?.cleanup)entry.payload.cleanup();
      resetPending(entry.item,'已取消');
      buffer.release();       // 交还缓冲区名额，否则等待中的 fetch worker 会一直挂住
    }
    for(const item of queue){
      if(item.status==='fetching'||item.status==='generating')item.message='正在停止…';
    }
    readyWaiters.splice(0).forEach(resolve=>resolve());
  }

  return {
    run,
    cancel,
    stats,
    get cancelled(){return stopRequested();},
    get limits(){return {fetchConcurrency,generateConcurrency,bufferLimit,maxAttempts};}
  };
}

module.exports={createBatchQueue,createSemaphore,createRateLimiter,errorMessage};
