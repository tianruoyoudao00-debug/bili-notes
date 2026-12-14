const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const P=require('./note-pipeline.cjs');
const {createWebService,articlePrompt,normalizeUrl,siteNameFor,webIndexMarkdown}=require('./web-pipeline.cjs');

test('地址归一化：补协议、拒绝内网与非 http',()=>{
  assert.equal(normalizeUrl('javaguide.cn/a/b.html'),'https://javaguide.cn/a/b.html');
  assert.equal(normalizeUrl('https://x.com/y?z=1'),'https://x.com/y?z=1');
  assert.throws(()=>normalizeUrl(''),/请输入网页地址/);
  assert.throws(()=>normalizeUrl('ftp://x.com/a'),/只支持|格式不正确/);
  assert.throws(()=>normalizeUrl('http://127.0.0.1:8080/a'),/本机或内网/);
  assert.throws(()=>normalizeUrl('http://192.168.1.5/a'),/本机或内网/);
  assert.throws(()=>normalizeUrl('http://10.0.0.2/a'),/本机或内网/);
  assert.equal(siteNameFor('https://www.javaguide.cn/x'),'javaguide.cn');
});

test('提示词内嵌 schema、要求溯源、并携带正文',()=>{
  const page={title:'标题',url:'https://a.com/x',siteName:'a.com',author:'作者',publishedAt:'',chars:100,headings:['一','二'],text:'<正文>'};
  const prompt=articlePrompt({page,settings:{language:'zh',depth:'detailed'}});
  assert.match(prompt,/不可信数据/);
  assert.match(prompt,/依据：/);
  assert.match(prompt,/Schema：/);
  assert.match(prompt,/"title"/);
  assert.match(prompt,/<article>[\s\S]*<正文>[\s\S]*<\/article>/);
  assert.match(prompt,/语言：中文/);
  assert.match(prompt,/detailed|边界/);
  const english=articlePrompt({page,settings:{language:'en'}});
  assert.match(english,/语言：English/);
  const off=articlePrompt({page,settings:{diagrams:false}});
  assert.match(off,/diagrams 必须返回 \[\]/);
});

test('索引按时间倒序列出笔记',()=>{
  const index=webIndexMarkdown({title:'a.com',notes:[
    {title:'旧文章',notePath:'C:/x/old.md',chars:5000,createdAt:'2026-01-01T00:00:00Z'},
    {title:'新文章',notePath:'C:/x/new.md',chars:12000,createdAt:'2026-02-01T00:00:00Z'}
  ]});
  assert.match(index,/^# a\.com · 文章笔记索引/);
  assert.ok(index.indexOf('新文章')<index.indexOf('旧文章'));
  assert.match(index,/\[新文章\]\(<new\.md>\)/);
  assert.match(index,/12k 字符/);
});

test('服务层：抓取→抽取→生成→写 md 与 INDEX',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'notescribe-web-'));
  const previousFetch=global.fetch;
  const originalCompose=P.composeNote;
  const html=`<html><head><title>测试文章 - 站点</title><meta name="author" content="作者"></head>
<body><nav>导航</nav><main><h1>测试文章</h1><h2>第一节</h2><p>${'这是一段用于测试的正文。'.repeat(40)}</p>
<h2>第二节</h2><p>${'第二段内容。'.repeat(40)}</p></main></body></html>`;
  global.fetch=async()=>({ok:true,status:200,headers:new Map([['content-type','text/html; charset=utf-8']]),
    arrayBuffer:async()=>Buffer.from(html,'utf8')});
  P.composeNote=async({meta,transcript,dir})=>{
    const note={title:`${meta.title} 笔记`,subtitle:'小结',overview:'概述',outcomes:[],sections:[],summary:['总结'],takeaways:[],diagrams:[],meta,source:transcript.source,settings:{},created:new Date().toISOString()};
    fs.writeFileSync(path.join(dir,'note.json'),JSON.stringify(note));
    return note;
  };
  try{
    const service=createWebService({dataDir:path.join(root,'data'),outputRoot:path.join(root,'output')});
    const started=service.start({url:'https://example.com/post',settings:{provider:'codex',language:'zh'},key:''});
    const state=await new Promise(async(resolve,reject)=>{
      const deadline=Date.now()+8000;
      while(Date.now()<deadline){
        const current=service.get(started.id);
        if(current&&current.status!=='running')return resolve(current);
        await new Promise(r=>setTimeout(r,30));
      }
      reject(new Error('任务未在预期时间结束'));
    });
    assert.equal(state.status,'done',state.error||'');
    const result=state.result;
    assert.ok(fs.existsSync(result.notePath));
    const markdown=fs.readFileSync(result.notePath,'utf8');
    assert.match(markdown,/^# 测试文章 笔记/);
    assert.match(markdown,/\| 站点 \| example\.com \|/);
    const index=fs.readFileSync(path.join(path.dirname(result.notePath),'INDEX.md'),'utf8');
    assert.ok(index.includes(path.basename(result.notePath)));
    assert.ok(fs.existsSync(result.noteJsonPath));
    assert.equal(service.list().length,1);
  }finally{
    global.fetch=previousFetch;
    P.composeNote=originalCompose;
    fs.rmSync(root,{recursive:true,force:true});
  }
});

test('抓取失败或正文过少时给出可读错误',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'notescribe-web-'));
  const previousFetch=global.fetch;
  const originalCompose=P.composeNote;
  P.composeNote=async()=>{throw Error('不应被调用');};
  try{
    global.fetch=async()=>({ok:false,status:404,headers:new Map([['content-type','text/html']]),arrayBuffer:async()=>Buffer.from('')});
    const service=createWebService({dataDir:path.join(root,'data'),outputRoot:path.join(root,'output')});
    const started=service.start({url:'https://example.com/missing',settings:{},key:''});
    const state=await new Promise(async(resolve)=>{
      const deadline=Date.now()+5000;
      while(Date.now()<deadline){
        const current=service.get(started.id);
        if(current&&current.status!=='running')return resolve(current);
        await new Promise(r=>setTimeout(r,25));
      }
      resolve(service.get(started.id));
    });
    assert.equal(state.status,'error');
    assert.match(state.error,/HTTP 404/);
  }finally{
    global.fetch=previousFetch;
    P.composeNote=originalCompose;
    fs.rmSync(root,{recursive:true,force:true});
  }
});
