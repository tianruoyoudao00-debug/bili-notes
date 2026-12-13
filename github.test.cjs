const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseRepoInput,createGitHubClient}=require('./github.cjs');

function response(body,status=200){
  return {ok:status<400,status,text:async()=>typeof body==='string'?body:JSON.stringify(body)};
}

test('仓库地址解析：完整链接、owner/repo、带分支与子目录、.git 后缀',()=>{
  assert.deepEqual(parseRepoInput('https://github.com/vercel/next.js'),{owner:'vercel',repo:'next.js',ref:'',subPath:'',slug:'vercel/next.js'});
  assert.deepEqual(parseRepoInput('owner/repo'),{owner:'owner',repo:'repo',ref:'',subPath:'',slug:'owner/repo'});
  const tree=parseRepoInput('https://github.com/a/b/tree/dev/packages/web/');
  assert.equal(tree.owner,'a');
  assert.equal(tree.repo,'b');
  assert.equal(tree.ref,'dev');
  assert.equal(tree.subPath,'packages/web');
  assert.equal(parseRepoInput('https://github.com/a/b.git').repo,'b');
  assert.equal(parseRepoInput('github.com/a/b').owner,'a');
});

test('无法识别的地址给出明确提示',()=>{
  assert.throws(()=>parseRepoInput(''),/请输入 GitHub 仓库地址/);
  assert.throws(()=>parseRepoInput('https://example.com/a/b'),/无法识别仓库地址/);
  assert.throws(()=>parseRepoInput('just-a-name'),/无法识别仓库地址/);
});

test('无 Token 时走 raw 直链，有 Token 时走 contents API',async()=>{
  const calls=[];
  const fetchImpl=async(url)=>{
    calls.push(String(url));
    if(String(url).includes('/repos/o/r/git/trees/'))return response({tree:[{path:'README.md',type:'blob',size:10}],truncated:false});
    if(String(url).includes('/repos/o/r/contents/'))return response('# hello');
    return response('# raw hello');
  };
  const anon=createGitHubClient({fetchImpl,sleep:async()=>{}});
  assert.equal(await anon.file('o','r','main','README.md'),'# raw hello');
  assert.match(calls.at(-1),/raw\.githubusercontent\.com\/o\/r\/main\/README\.md/);

  calls.length=0;
  const authed=createGitHubClient({fetchImpl,token:'ghp_test',sleep:async()=>{}});
  assert.equal(await authed.file('o','r','main','README.md'),'# hello');
  assert.match(calls.at(-1),/api\.github\.com\/repos\/o\/r\/contents\/README\.md\?ref=main/);
  assert.equal(authed.hasToken,true);
});

test('仓库元数据被归一成界面需要的字段',async()=>{
  const fetchImpl=async()=>response({
    full_name:'vercel/next.js',name:'next.js',description:'The React Framework',
    default_branch:'canary',language:'JavaScript',stargazers_count:130000,forks_count:27000,
    open_issues_count:2000,license:{spdx_id:'MIT'},topics:['react','framework'],homepage:'https://nextjs.org',
    archived:false,size:200000,pushed_at:'2026-12-01T00:00:00Z',created_at:'2016-10-01T00:00:00Z',
    html_url:'https://github.com/vercel/next.js',owner:{login:'vercel'}
  });
  const client=createGitHubClient({fetchImpl,sleep:async()=>{}});
  const repo=await client.repo('vercel','next.js');
  assert.equal(repo.fullName,'vercel/next.js');
  assert.equal(repo.defaultBranch,'canary');
  assert.equal(repo.stars,130000);
  assert.equal(repo.license,'MIT');
  assert.deepEqual(repo.topics,['react','framework']);
});

test('404 与限流给出可操作的错误信息，5xx 会重试',async()=>{
  const notFound=createGitHubClient({fetchImpl:async()=>response({message:'Not Found'},404),sleep:async()=>{}});
  await assert.rejects(()=>notFound.repo('a','b'),/私有仓库需要提供 GitHub Token/);

  const limited=createGitHubClient({fetchImpl:async()=>response({message:'API rate limit exceeded'},403),sleep:async()=>{}});
  await assert.rejects(()=>limited.repo('a','b'),/配额已用尽/);

  let attempt=0;
  const flaky=createGitHubClient({
    fetchImpl:async()=>{attempt++;return attempt===1?response({message:'boom'},500):response({full_name:'a/b',name:'b',owner:{login:'a'}})},
    sleep:async()=>{}
  });
  const repo=await flaky.repo('a','b');
  assert.equal(repo.fullName,'a/b');
  assert.equal(attempt,2);
});

test('文件树被截断时如实标记',async()=>{
  const fetchImpl=async()=>response({tree:[{path:'a.js',type:'blob',size:5}],truncated:true});
  const client=createGitHubClient({fetchImpl,sleep:async()=>{}});
  const tree=await client.tree('a','b','main');
  assert.equal(tree.entries.length,1);
  assert.equal(tree.truncated,true);
});
