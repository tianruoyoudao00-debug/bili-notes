const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const E=require('./environment.cjs');
test('打包模式优先调用内置原生 Codex，不依赖全局 Node 或 CLI',()=>{
 const before=process.env.BILINOTES_CODEX;
 try{process.env.BILINOTES_CODEX=process.execPath;const cmd=E.codexCommand(['login','status']);assert.equal(cmd.exe,process.execPath);assert.deepEqual(cmd.args,['login','status']);}
 finally{if(before===undefined)delete process.env.BILINOTES_CODEX;else process.env.BILINOTES_CODEX=before;}
});
test('导出使用包内 Chromium，无需预装 Edge',()=>{
 const before=process.env.BILINOTES_CHROMIUM;
 try{process.env.BILINOTES_CHROMIUM='bundled-browser.exe';assert.deepEqual(E.browserOptions(),{executablePath:'bundled-browser.exe',headless:true});}
 finally{if(before===undefined)delete process.env.BILINOTES_CHROMIUM;else process.env.BILINOTES_CHROMIUM=before;}
});
test('只读安装目录之外的数据位置生效，下载器使用包内 Node',()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'bilinotes-isolation-'));
 try{
  const r=spawnSync(process.execPath,['-e',"const C=require('./core.cjs');console.log(JSON.stringify({data:C.DATA,args:C.downloaderArgs()}))"],{cwd:__dirname,env:{...process.env,BILINOTES_DATA:temp},encoding:'utf8',windowsHide:true});
  assert.equal(r.status,0,r.stderr);const got=JSON.parse(r.stdout);assert.equal(got.data,temp);assert.ok(got.args.includes('node:'+process.execPath));assert.deepEqual(fs.readdirSync(temp),[]);
 }finally{fs.rmdirSync(temp);}
});
