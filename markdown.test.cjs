const {test}=require('node:test');
const assert=require('node:assert/strict');
const md=require('./markdown.cjs');

const note={
  title:'测试笔记',
  subtitle:'副标题',
  overview:'这是概述。',
  outcomes:['目标一'],
  sections:[{
    heading:'第一节',
    timestamp:'01:23',
    blocks:[
      {type:'paragraph',title:'',text:'第一段正文。\n\n第二段正文。'},
      {type:'definition',title:'定义',text:'定义内容。'},
      {type:'example',title:'例子',text:'例子内容。'},
      {type:'warning',title:'注意',text:'注意内容。'},
      {type:'equation',title:'公式',text:'a^2+b^2=c^2'}
    ]
  }],
  summary:['总结一'],
  takeaways:['要点一'],
  diagrams:[{
    section_index:0,kind:'flowchart',title:'流程图',caption:'说明图示',evidence:'01:23',
    nodes:[{id:'a',label:'开始'},{id:'b',label:'结束'}],
    edges:[{from:'a',to:'b',label:'下一步'}]
  }],
  meta:{uploader:'某UP',id:'BV1xx411c7mD',url:'https://www.bilibili.com/video/BV1xx411c7mD',duration:754},
  source:'B站字幕 zh-CN',
  created:'2024-01-03T02:00:00.000Z',
  settings:{}
};
const extra={bvid:'BV1xx411c7mD',upName:'某UP',mid:946974,pubdate:new Date(2024,0,2,12,0,0).getTime()/1000,play:12345,duration:754};

test('文件名清洗：去掉 Windows 非法字符、结尾点空格，并限制长度',()=>{
  assert.equal(md.cleanName('a/b\\c:d*e?f"g<h>i|j'),'a b c d e f g h i j');
  assert.equal(md.cleanName('  标题  带空格  '),'标题 带空格');
  assert.equal(md.cleanName('结尾有句点...  '),'结尾有句点');
  assert.equal(md.cleanName(''),'未命名');
  assert.equal(md.cleanName('', {fallback:'视频'}),'视频');
  const long=md.cleanName('字'.repeat(120));
  assert.equal(Array.from(long).length,60);
});

test('笔记路径遵循 {日期}_{清洗标题}_{BV}.md',()=>{
  const name=md.noteFileName({pubdate:extra.pubdate,title:'标题/带非法:字符?',bvid:'BV1xx411c7mD'});
  assert.equal(name,'2024-01-02_标题 带非法 字符_BV1xx411c7mD.md');
  assert.equal(md.noteFileName({pubdate:0,title:'',bvid:'BV1'}),'0000-00-00_未命名_BV1.md');
  assert.equal(md.upDirName({name:'某UP/名字',mid:946974}),'某UP 名字_946974');
});

test('时长与播放量格式化',()=>{
  assert.equal(md.formatDuration(754),'12:34');
  assert.equal(md.formatDuration(3723),'1:02:03');
  assert.equal(md.formatCount(980),'980');
  assert.equal(md.formatCount(12345),'1.2万');
  assert.equal(md.formatCount(208084956),'2.1亿');
});

test('Markdown 覆盖标题、元数据、编号章节、语义面板、公式与图示',()=>{
  const text=md.noteMarkdown(note,extra);
  assert.match(text,/^# 测试笔记/);
  assert.match(text,/> 副标题/);
  assert.match(text,/\| UP 主 \| 某UP \|/);
  assert.match(text,/\| BV 号 \| BV1xx411c7mD \|/);
  assert.match(text,/\| 发布日期 \| 2024-01-02 \|/);
  assert.match(text,/\| 时长 \| 12:34 \|/);
  assert.match(text,/\| 播放量 \| 1.2万 \|/);
  assert.match(text,/## 概述/);
  assert.match(text,/## 学习目标/);
  assert.match(text,/## 1\. 第一节/);
  assert.match(text,/\*⏱ 01:23\*/);
  assert.match(text,/\*\*定义\*\*/);
  assert.match(text,/> \*\*例子\*\*/);
  assert.match(text,/> ⚠️ \*\*注意\*\*/);
  assert.match(text,/\$\$\na\^2\+b\^2=c\^2\n\$\$/);
  assert.match(text,/```mermaid\nflowchart TD/);
  assert.match(text,/a\["开始"\]/);
  assert.match(text,/a -->\|"下一步"\| b/);
  assert.match(text,/## 总结/);
  assert.match(text,/## Key Takeaways/);
  assert.match(text,/\*由 BiliNotes 批量生成/);
  // 段内单换行保留为可见换行，空行分段
  assert.match(text,/第一段正文。\n\n第二段正文。/);
});

test('INDEX.md 汇总已完成笔记链接、元数据与失败清单',()=>{
  const items=[
    {bvid:'BV1',title:'视频一',noteTitle:'笔记一',pubdate:extra.pubdate,duration:754,play:12345,status:'done',notePath:'F:/out/2024-01-02_笔记一_BV1.md'},
    {bvid:'BV2',title:'视频二',pubdate:extra.pubdate-86400,duration:60,play:1,status:'failed',error:'模型超时'}
  ];
  const text=md.indexMarkdown({name:'某UP',mid:946974,items});
  assert.match(text,/^# 某UP · 视频笔记索引/);
  assert.match(text,/UID 946974 · 已生成 1 \/ 共 2 个任务/);
  assert.match(text,/\| 1 \| 2024-01-02 \| \[笔记一\]\(<2024-01-02_笔记一_BV1\.md>\) \| 12:34 \| 1\.2万 \| \[BV1\]\(https:\/\/www\.bilibili\.com\/video\/BV1\) \| ✅ \|/);
  assert.match(text,/## 未完成的视频/);
  assert.match(text,/BV2 \| 模型超时/);
});

test('没有完成项时 INDEX 给出可读的占位说明',()=>{
  const text=md.indexMarkdown({name:'空UP',mid:1,items:[]});
  assert.match(text,/已生成 0 \/ 共 0 个任务/);
  assert.match(text,/还没有生成任何笔记。/);
});
