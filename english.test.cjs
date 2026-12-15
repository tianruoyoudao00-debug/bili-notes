const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('./core.cjs');
const md=require('./markdown.cjs');

test('英文视频：提示词要求保留英文原词，且追加「关键概念拆解」章节',()=>{
  const prompt=C.promptFor({platform:'youtube',title:'An English Video'},{text:'English transcript text',source:'YouTube字幕 en'},{language:'zh'});
  assert.match(prompt,/原文与术语/);
  assert.match(prompt,/英文原词/);
  assert.match(prompt,/关键概念拆解/);
  assert.match(prompt,/Key Concepts Breakdown/);
  assert.match(prompt,/definition/);
  // 中文笔记仍要求保留英文术语
  assert.match(prompt,/中文，重要英文术语首次出现保留英文全称/);
  // 英文笔记使用英文标题
  const english=C.promptFor({},{text:'x',source:'s'},{language:'en'});
  assert.match(english,/Key Concepts Breakdown/);
  assert.match(english,/语言：English/);
});

test('笔记格式不变：schema 仍是原有顶层字段，概念拆解走 sections 的 definition 面板',()=>{
  assert.deepEqual(Object.keys(C.SCHEMA.properties),['title','subtitle','overview','outcomes','sections','summary','takeaways','diagrams']);
  assert.deepEqual(C.SCHEMA.required,['title','subtitle','overview','outcomes','sections','summary','takeaways','diagrams']);
  const blockTypes=C.SCHEMA.properties.sections.items.properties.blocks.items.properties.type.enum;
  assert.ok(blockTypes.includes('definition'));
});

test('英文视频取字幕：info.language 标注原语言时优先原语言字幕，不取机翻',async()=>{
  const original=global.fetch,calls=[];
  try{
    global.fetch=async url=>{calls.push(String(url));return Response.json({events:[{tStartMs:0,segs:[{utf8:'This is a sufficiently long human caption used for testing English preference.'}]}]});};
    const t=await C.obtainTranscript(
      {target:{platform:'youtube'},info:{language:'en',subtitles:{zh:[{ext:'json3',url:'https://captions.test/zh'}],en:[{ext:'json3',url:'https://captions.test/en'}]}}},
      '',{},'',()=>{}
    );
    assert.match(t.source,/YouTube字幕 en/);
    assert.deepEqual(calls,['https://captions.test/en']);
  }finally{global.fetch=original;}
});

test('没有语言标注时保持原有 zh/en 优先顺序',async()=>{
  const original=global.fetch,calls=[];
  try{
    global.fetch=async url=>{calls.push(String(url));return Response.json({events:[{tStartMs:0,segs:[{utf8:'Unlabeled caption track content long enough for the test check.'}]}]});};
    await C.obtainTranscript(
      {target:{platform:'youtube'},info:{subtitles:{zh:[{ext:'json3',url:'https://captions.test/zh'}],en:[{ext:'json3',url:'https://captions.test/en'}]}}},
      '',{},'',()=>{}
    );
    assert.deepEqual(calls,['https://captions.test/zh']);
  }finally{global.fetch=original;}
});

test('关键概念章节用现有 Markdown 渲染，标题与定义面板正常输出',()=>{
  const note={
    title:'英文视频笔记',
    overview:'概述',
    sections:[
      {heading:'核心机制',timestamp:'',blocks:[{type:'paragraph',title:'',text:'正文 **leaf senescence** 的解释。'}]},
      {heading:'关键概念拆解',timestamp:'',blocks:[
        {type:'definition',title:'Leaf senescence（叶片衰老）',text:'叶片有序拆解并回收养分的生理过程。'},
        {type:'definition',title:'Chlorophyll（叶绿素）',text:'吸收光能、使叶片呈绿色的色素。'}
      ]}
    ],
    summary:['总结'],takeaways:['要点'],settings:{},created:new Date().toISOString()
  };
  const text=md.noteMarkdown(note);
  assert.match(text,/## 2\. 关键概念拆解/);
  assert.match(text,/\*\*Leaf senescence（叶片衰老）\*\*/);
  assert.match(text,/\*\*Chlorophyll（叶绿素）\*\*/);
  assert.match(text,/叶片有序拆解并回收养分的生理过程/);
});
