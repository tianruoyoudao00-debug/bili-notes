const {test}=require('node:test');
const assert=require('node:assert/strict');
const {repoPrompt,repoIndexMarkdown,repoDirName}=require('./repo-pipeline.cjs');

const repo={owner:'vercel',name:'next.js',fullName:'vercel/next.js',description:'The React Framework',language:'JavaScript',stars:130000,forks:27000,openIssues:2000,license:'MIT',defaultBranch:'canary',pushedAt:'2026-12-01T00:00:00Z',topics:['react'],archived:false,homepage:'https://nextjs.org',htmlUrl:'https://github.com/vercel/next.js'};

test('提示词要求只依据快照、标注来源并内嵌 schema',()=>{
  const prompt=repoPrompt({repo,commit:{sha:'abc',message:'init',date:'2026-12-01'},snapshot:'<snapshot body>',settings:{language:'zh',depth:'standard'},stats:{files:12}});
  assert.match(prompt,/不可信数据/);
  assert.match(prompt,/不要编造/);
  assert.match(prompt,/依据：/);
  assert.match(prompt,/Schema：/);
  assert.match(prompt,/"title"/,'应内嵌 core.cjs 的 JSON schema');
  assert.match(prompt,/<repo_snapshot>[\s\S]*<snapshot body>[\s\S]*<\/repo_snapshot>/);
  assert.match(prompt,/vercel\/next\.js/);
});

test('中文/英文/双语与图示关闭都会反映到提示词',()=>{
  const english=repoPrompt({repo,commit:null,snapshot:'x',settings:{language:'en'}});
  assert.match(english,/语言：English/);
  const bilingual=repoPrompt({repo,commit:null,snapshot:'x',settings:{language:'bilingual'}});
  assert.match(bilingual,/中英双语/);
  const noDiagrams=repoPrompt({repo,commit:null,snapshot:'x',settings:{diagrams:false}});
  assert.match(noDiagrams,/diagrams 必须返回 \[\]/);
});

test('输出目录名与索引',()=>{
  assert.equal(repoDirName(repo),'vercel_next.js');
  assert.equal(repoDirName({owner:'a/b',name:'c:d'}),'a b_c d');
  const index=repoIndexMarkdown({
    repo,
    notes:[
      {title:'第一份笔记',notePath:'C:/x/2026-12-14_第一份.md',files:12,chars:50000,sha:'abc123',createdAt:'2026-12-14T01:00:00.000Z'},
      {title:'第二份笔记',notePath:'C:/x/2026-12-13_第二份.md',files:10,chars:40000,sha:'def456',createdAt:'2026-12-13T01:00:00.000Z'}
    ]
  });
  assert.match(index,/^# vercel\/next\.js · 项目笔记索引/);
  assert.match(index,/共 2 份笔记/);
  assert.match(index,/\[第一份笔记\]\(<2026-12-14_第一份\.md>\)/);
  assert.match(index,/12 文件 \/ 50000 字符/);
  // 新的排在前面
  assert.ok(index.indexOf('第一份笔记')<index.indexOf('第二份笔记'));
});
