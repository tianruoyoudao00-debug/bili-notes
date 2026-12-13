const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createBatchQueue,createSemaphore,createRateLimiter}=require('./batch-queue.cjs');

const tick=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function makeItems(count){
  return Array.from({length:count},(_,index)=>({bvid:`BV${String(index+1).padStart(3,'0')}`,title:`视频 ${index+1}`,status:'pending'}));
}

test('信号量把并发锁在上限之内',async()=>{
  const semaphore=createSemaphore(2);
  let active=0,peak=0;
  await Promise.all(Array.from({length:8},async()=>{
    await semaphore.acquire();
    active++;peak=Math.max(peak,active);
    await tick(3);
    active--;semaphore.release();
  }));
  assert.equal(peak,2);
  assert.equal(semaphore.active,0);
});

test('限流器保证相邻请求起点至少间隔随机区间内的间隔',async()=>{
  let clock=0;
  const waits=[];
  const limiter=createRateLimiter({minGapMs:1500,maxGapMs:3500,random:()=>0.5,now:()=>clock,sleep:async ms=>{waits.push(ms);clock+=ms;}});
  await limiter.acquire();
  await limiter.acquire();
  await limiter.acquire();
  // random 固定 0.5 → 间隔 = 1500 + 0.5*(3500-1500) = 2500ms
  assert.deepEqual(waits,[2500,2500]);
});

test('提取并发 ≤1、生成并发 ≤3，状态按 pending→fetching→generating→done 变化',async()=>{
  const items=makeItems(9);
  const events=new Map();
  let fetchActive=0,generateActive=0,peakFetch=0,peakGenerate=0;
  const queue=createBatchQueue({
    items,
    fetchConcurrency:1,
    generateConcurrency:3,
    retries:0,
    sleep:async()=>{},
    fetchItem:async item=>{
      fetchActive++;peakFetch=Math.max(peakFetch,fetchActive);
      await tick(4);
      fetchActive--;
      return {source:'测试'};
    },
    generateItem:async item=>{
      generateActive++;peakGenerate=Math.max(peakGenerate,generateActive);
      await tick(10);
      generateActive--;
      return {notePath:`${item.bvid}.md`};
    },
    onUpdate:(item,event)=>{
      const list=events.get(item.bvid)||[];
      list.push(event.status||event.type);
      events.set(item.bvid,list);
    }
  });
  const summary=await queue.run();
  assert.equal(peakFetch,1,'提取阶段必须串行');
  assert.ok(peakGenerate<=3,'生成并发不得超过 3，实测 '+peakGenerate);
  assert.ok(peakGenerate>=2,'生成阶段应真正并行，实测 '+peakGenerate);
  assert.equal(summary.done,9);
  assert.equal(summary.failed,0);
  for(const [,list] of events){
    const statuses=list.filter(value=>['fetching','generating','done'].includes(value));
    assert.deepEqual(statuses,['fetching','generating','done']);
  }
});

test('提取阶段失败不影响其它视频，也不进入生成阶段',async()=>{
  const items=makeItems(4);
  const generated=new Set();
  const queue=createBatchQueue({
    items,fetchConcurrency:1,generateConcurrency:2,retries:0,sleep:async()=>{},
    fetchItem:async item=>{if(item.bvid==='BV002')throw Error('提取失败');return {};},
    generateItem:async item=>{generated.add(item.bvid);return {};}
  });
  const summary=await queue.run();
  assert.equal(summary.done,3);
  assert.equal(summary.failed,1);
  assert.equal(items.find(item=>item.bvid==='BV002').status,'failed');
  assert.equal(items.find(item=>item.bvid==='BV002').failedPhase,'fetch');
  assert.ok(!generated.has('BV002'));
});

test('指数退避重试：同一视频两次失败后第三次成功',async()=>{
  const items=makeItems(3);
  const delays=[];
  let attempts=0;
  const queue=createBatchQueue({
    items,fetchConcurrency:1,generateConcurrency:1,retries:2,retryBaseMs:100,retryFactor:2,random:()=>0.5,
    sleep:async ms=>{if(ms>0)delays.push(ms);},
    fetchItem:async()=>({}),
    generateItem:async item=>{
      if(item.bvid==='BV002'){
        attempts++;
        if(attempts<3)throw Error('模型超时');
      }
      return {};
    }
  });
  const summary=await queue.run();
  assert.equal(attempts,3);
  assert.equal(summary.done,3);
  // 第 1、2 次失败后的等待：base*2^0、base*2^1（random=0.5 时抖动系数为 1）
  assert.deepEqual(delays,[100,200]);
  assert.deepEqual(items[1].attempts,{fetch:1,generate:3});
});

test('重试次数用尽后标记 failed 并继续处理其它视频',async()=>{
  const items=makeItems(3);
  let attempts=0;
  const queue=createBatchQueue({
    items,fetchConcurrency:1,generateConcurrency:2,retries:3,retryBaseMs:1,sleep:async()=>{},
    fetchItem:async()=>({}),
    generateItem:async item=>{if(item.bvid==='BV002'){attempts++;throw Error('总是失败');}return {};}
  });
  const summary=await queue.run();
  assert.equal(attempts,4,'初次 1 次 + 3 次重试');
  assert.equal(summary.done,2);
  assert.equal(summary.failed,1);
  const failed=items.find(item=>item.bvid==='BV002');
  assert.equal(failed.status,'failed');
  assert.equal(failed.failedPhase,'generate');
  assert.match(failed.error,/总是失败/);
  assert.equal(failed.attempts.generate,4);
});

test('断点续传：done 跳过、failed 不自动重跑、只处理 pending',async()=>{
  const items=[
    {bvid:'BV001',status:'done'},
    {bvid:'BV002',status:'pending'},
    {bvid:'BV003',status:'failed'}
  ];
  const handled=[];
  const queue=createBatchQueue({
    items,retries:0,sleep:async()=>{},
    fetchItem:async item=>{handled.push(item.bvid);return {};},
    generateItem:async()=>({})
  });
  const summary=await queue.run();
  assert.deepEqual(handled,['BV002']);
  assert.equal(summary.done,2,'原有 done 仍计入总数');
  assert.equal(items[0].status,'done');
  assert.equal(items[2].status,'failed');
});

test('缓冲区限制提取阶段不会无限超前于生成阶段',async()=>{
  const items=makeItems(10);
  let produced=0,generationStarted=0,maxAhead=0;
  const queue=createBatchQueue({
    items,fetchConcurrency:1,generateConcurrency:1,bufferLimit:2,retries:0,sleep:async()=>{},
    fetchItem:async()=>{produced++;maxAhead=Math.max(maxAhead,produced-generationStarted);return {};},
    generateItem:async()=>{generationStarted++;await tick(4);}
  });
  await queue.run();
  assert.ok(maxAhead<=3,'提取最多超前缓冲区 +1 个，实测 '+maxAhead);
});

test('停止后未开始的视频保持 pending，队列正常结束',async()=>{
  const items=makeItems(8);
  let queue;
  queue=createBatchQueue({
    items,fetchConcurrency:1,generateConcurrency:1,retries:0,sleep:async()=>{},
    fetchItem:async()=>({}),
    generateItem:async()=>{await tick(3);queue.cancel();}
  });
  const summary=await queue.run();
  assert.equal(summary.cancelled,true);
  assert.ok(items.some(item=>item.status==='pending'),'应有视频保持待处理');
  assert.equal(summary.done,1);
});
