const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const C=require('./core.cjs');

test('SoCLaaS 模型入口：请求地址/模型/上限正确，并能解析回笔记',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'soclaas-provider-'));
  const previousFetch=global.fetch;
  const previousKey=process.env.SOCLAAS_API_KEY;
  const calls=[];
  process.env.SOCLAAS_API_KEY='test-key';
  global.fetch=async(url,options)=>{
    calls.push({url:String(url),options});
    return {
      ok:true,
      status:200,
      text:async()=>JSON.stringify({choices:[{message:{content:JSON.stringify({
        title:'仓库笔记',subtitle:'',overview:'概述',outcomes:[],sections:[],summary:['总结'],takeaways:[],diagrams:[]
      })}}]})
    };
  };
  try{
    const note=await C.generate(
      {title:'demo',id:'owner/repo'},
      {text:'快照内容'.repeat(50),source:'GitHub 仓库快照',timed:false},
      [],
      {provider:'soclaas',language:'zh',diagrams:false},
      '',
      dir,
      ()=>{},
      {prompt:'自定义提示词'}
    );
    assert.equal(note.title,'仓库笔记');
    assert.equal(calls.length,1);
    const call=calls[0];
    assert.equal(call.url,'https://soclaas-api.comp.nus.edu.sg/v1/chat/completions');
    const body=JSON.parse(call.options.body);
    assert.equal(body.model,'deepseek-v4.1-flash');
    assert.equal(body.max_tokens,24000);
    assert.equal(call.options.headers.Authorization,'Bearer test-key');
    // 自定义 prompt 必须被真正发出去，而不是套用视频提示词（content 是多模态数组）
    const firstMessage=body.messages[0].content;
    const promptText=Array.isArray(firstMessage)?firstMessage.map(part=>part.text||'').join('\n'):String(firstMessage);
    assert.match(promptText,/自定义提示词/);
  }finally{
    global.fetch=previousFetch;
    if(previousKey===undefined)delete process.env.SOCLAAS_API_KEY;else process.env.SOCLAAS_API_KEY=previousKey;
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('缺少 SOCLAAS_API_KEY 时给出明确提示',async()=>{
  const previousKey=process.env.SOCLAAS_API_KEY;
  const previousBase=process.env.SOCLAAS_BASE_URL;
  delete process.env.SOCLAAS_API_KEY;
  delete process.env.SOCLAAS_BASE_URL;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'soclaas-provider-'));
  try{
    await assert.rejects(
      ()=>C.generate({title:'x'},{text:'y',source:'t'},[],{provider:'soclaas'},'','',dir,()=>{},{}),
      /SOCLAAS_API_KEY/
    );
  }finally{
    if(previousKey!==undefined)process.env.SOCLAAS_API_KEY=previousKey;
    if(previousBase!==undefined)process.env.SOCLAAS_BASE_URL=previousBase;
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
