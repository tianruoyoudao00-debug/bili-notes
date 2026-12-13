const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const store=require('./batch-store.cjs');

function tempDir(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bili-store-'));
  return {dir,cleanup:()=>fs.rmSync(dir,{recursive:true,force:true})};
}

const video=(bvid,extra={})=>({bvid,title:`标题 ${bvid}`,duration:600,pubdate:1700000000,play:1000,...extra});

test('状态文件原子落盘并可重新读回',()=>{
  const {dir,cleanup}=tempDir();
  try{
    const state=store.emptyState({mid:946974,name:'影视飓风'});
    store.mergeVideos(state,[video('BV1xx411c7mD')]);
    store.saveState(dir,state);
    const loaded=store.loadState(dir,946974);
    assert.equal(loaded.name,'影视飓风');
    assert.equal(loaded.items.length,1);
    assert.equal(loaded.items[0].bvid,'BV1xx411c7mD');
    assert.equal(loaded.items[0].status,'pending');
    // 目录里不应残留临时文件
    assert.deepEqual(fs.readdirSync(dir),['946974.json']);
    assert.equal(store.loadState(dir,1),null);
  }finally{cleanup();}
});

test('运行中的状态读取时降级为可重试的失败项',()=>{
  const {dir,cleanup}=tempDir();
  try{
    const raw={version:1,mid:1,name:'UP',items:[
      {bvid:'A',status:'fetching'},
      {bvid:'B',status:'generating'},
      {bvid:'C',status:'done',notePath:'x.md'}
    ]};
    fs.writeFileSync(path.join(dir,'1.json'),JSON.stringify(raw));
    const state=store.loadState(dir,1);
    const [a,b,c]=state.items;
    assert.equal(a.status,'failed');
    assert.equal(a.failedPhase,'fetch');
    assert.match(a.error,/中断/);
    assert.equal(b.status,'failed');
    assert.equal(b.failedPhase,'generate');
    assert.equal(c.status,'done','已完成的不能被改写');
    // 任务正在本进程运行时，fetching/generating 是真实进度，不能误判为中断
    const live=store.loadState(dir,1,{normalizeRunning:false});
    assert.equal(live.items[0].status,'fetching');
    assert.equal(live.items[1].status,'generating');
  }finally{cleanup();}
});

test('合并新选择：已完成的跳过、元数据刷新、失败项按需重置',()=>{
  const state=store.emptyState({mid:1,name:'UP'});
  state.items.push({...store.normalizeItem(video('A')),status:'done',notePath:'a.md'});
  state.items.push({...store.normalizeItem(video('B')),status:'failed',error:'旧的失败'});

  store.mergeVideos(state,[
    video('A',{title:'新标题 A',play:9999}),
    video('B',{play:8888}),
    video('C')
  ]);

  const byId=new Map(state.items.map(item=>[item.bvid,item]));
  assert.equal(byId.get('A').status,'done','已完成的不应被重新排队');
  assert.equal(byId.get('A').title,'新标题 A');
  assert.equal(byId.get('A').play,9999);
  assert.equal(byId.get('B').status,'failed','未开启重试时失败项保持原状');
  assert.equal(byId.get('B').play,8888);
  assert.equal(byId.get('C').status,'pending');
  assert.equal(state.items.length,3,'重复 BV 不应产生新条目');

  store.mergeVideos(state,[video('B')],{retryFailed:true});
  const retried=state.items.find(item=>item.bvid==='B');
  assert.equal(retried.status,'pending');
  assert.equal(retried.error,'');
  assert.deepEqual(retried.attempts,{});
});

test('重试只重置 failed，返回数量；counts/hasWork 统计正确',()=>{
  const state=store.emptyState({mid:1});
  state.items=[
    {...store.normalizeItem(video('A')),status:'done'},
    {...store.normalizeItem(video('B')),status:'failed'},
    {...store.normalizeItem(video('C')),status:'failed'},
    {...store.normalizeItem(video('D')),status:'pending'}
  ];
  assert.equal(store.resetFailed(state),2);
  assert.deepEqual(store.counts(state.items),{pending:3,fetching:0,generating:0,done:1,failed:0});
  assert.equal(store.hasWork(state),true);
  for(const item of state.items)if(item.bvid!=='A')item.status='done';
  assert.equal(store.hasWork(state),false);
});

test('listStates 只读取数字命名的状态文件并汇总',()=>{
  const {dir,cleanup}=tempDir();
  try{
    const state=store.emptyState({mid:42,name:'UP 42'});
    store.mergeVideos(state,[video('A')]);
    store.saveState(dir,state);
    fs.writeFileSync(path.join(dir,'notes.txt'),'ignore me');
    const list=store.listStates(dir);
    assert.equal(list.length,1);
    assert.equal(list[0].mid,42);
    assert.equal(list[0].counts.pending,1);
    assert.equal(list[0].total,1);
  }finally{cleanup();}
});
