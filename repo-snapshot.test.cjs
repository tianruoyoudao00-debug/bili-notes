const {test}=require('node:test');
const assert=require('node:assert/strict');
const snap=require('./repo-snapshot.cjs');

const entries=[
  {path:'README.md',type:'blob',size:900},
  {path:'package.json',type:'blob',size:800},
  {path:'src/index.js',type:'blob',size:1200},
  {path:'src/deep/nested/util.js',type:'blob',size:400},
  {path:'tests/index.test.js',type:'blob',size:600},
  {path:'docs/guide.md',type:'blob',size:700},
  {path:'node_modules/lodash/index.js',type:'blob',size:500},
  {path:'package-lock.json',type:'blob',size:9000},
  {path:'assets/logo.png',type:'blob',size:2000},
  {path:'huge.js',type:'blob',size:900000}
];

test('排除依赖目录、锁文件与二进制',()=>{
  assert.equal(snap.isExcludedPath('node_modules/lodash/index.js'),true);
  assert.equal(snap.isExcludedPath('package-lock.json'),true);
  assert.equal(snap.isExcludedPath('assets/logo.png'),true);
  assert.equal(snap.isExcludedPath('dist/app.min.js'),true);
  assert.equal(snap.isExcludedPath('src/index.js'),false);
  assert.equal(snap.isExcludedPath('docs/guide.md'),false);
});

test('README 与清单文件排在源码前面',()=>{
  assert.ok(snap.scoreFile('README.md')>snap.scoreFile('src/index.js'));
  assert.ok(snap.scoreFile('package.json')>snap.scoreFile('src/index.js'));
  assert.ok(snap.scoreFile('src/index.js')>snap.scoreFile('src/deep/nested/util.js'));
  assert.ok(snap.scoreFile('src/index.js')>snap.scoreFile('tests/index.test.js'));
});

test('选择文件时遵守数量、大小与子目录限制',()=>{
  const picked=snap.selectFiles(entries,{maxFiles:4,maxFileBytes:60000});
  assert.equal(picked.length,4);
  assert.ok(picked.every(entry=>!entry.path.startsWith('node_modules/')));
  assert.ok(!picked.some(entry=>entry.path==='huge.js'),'超大文件应被跳过');
  assert.equal(picked[0].path,'README.md','README 应该排第一');

  const scoped=snap.selectFiles(entries,{subPath:'src'});
  assert.ok(scoped.length>0);
  assert.ok(scoped.every(entry=>entry.path.startsWith('src/')));
});

test('目录树文本按行数和子目录裁剪',()=>{
  const text=snap.treeText(entries,{maxLines:5});
  const lines=text.split('\n');
  assert.equal(lines.length,6,'5 行内容 + 1 行省略提示');
  assert.match(lines.at(-1),/其余 \d+ 项已省略/);
  const scoped=snap.treeText(entries,{subPath:'src'});
  assert.match(scoped,/index\.js/);
  assert.ok(!scoped.includes('src/deep'),'子目录下应显示相对路径');
});

test('文件内容超长会被截断，二进制会被识别',()=>{
  const long=Array.from({length:600},(_,i)=>`line ${i}`).join('\n');
  const clipped=snap.clipText(long,{maxLines:100});
  assert.equal(clipped.binary,false);
  assert.match(clipped.note,/已截断/);
  assert.equal(clipped.text.split('\n').length,100);

  const binary=snap.clipText('abc\u0000def');
  assert.equal(binary.binary,true);
});

test('快照包含元数据、目录与文件内容，并遵守字符预算',()=>{
  const files=[
    {...entries[0],language:'markdown',text:'# Demo\n说明'},
    {...entries[2],language:'javascript',text:'console.log(1)'}
  ];
  const built=snap.buildSnapshot({
    repo:{owner:'o',name:'r',fullName:'o/r',description:'演示仓库',language:'JavaScript',stars:10,forks:2,openIssues:0,license:'MIT',defaultBranch:'main',pushedAt:'2026-12-01',topics:['demo'],archived:false,homepage:''},
    commit:{sha:'abc123',message:'init',date:'2026-12-01'},
    files,entries,
    stats:{files:2,totalEntries:entries.length}
  });
  assert.match(built.text,/^# 仓库快照：o\/r/);
  assert.match(built.text,/## 元数据/);
  assert.match(built.text,/## 目录结构/);
  assert.match(built.text,/## 关键文件内容/);
  assert.match(built.text,/### README\.md/);
  assert.match(built.text,/console\.log\(1\)/);
  assert.match(built.text,/最近提交：abc123 init/);

  const tight=snap.buildSnapshot({
    repo:{owner:'o',name:'r',fullName:'o/r',description:'',language:'',stars:0,forks:0,openIssues:0,license:'',defaultBranch:'main',pushedAt:'',topics:[],archived:false,homepage:''},
    commit:null,files,entries,stats:{files:2,totalEntries:2},budgetChars:120
  });
  assert.match(tight.text,/快照达到 120 字符预算/);
});
