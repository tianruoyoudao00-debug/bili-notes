// Exercises the packaged application with no developer tools on PATH.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn,spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),exe=path.resolve(process.argv.slice(2).find(a=>!a.startsWith('--'))||path.join(root,'dist/win-unpacked/BiliNotes.exe'));
const base='http://127.0.0.1:49654',work=path.join(root,'work/release-smoke'),tools=path.join(path.dirname(exe),'resources/tools');
fs.mkdirSync(work,{recursive:true});
const id='11111111-2222-4333-8444-555555555555',dir=path.join(work,'data',id);fs.mkdirSync(dir,{recursive:true});
const note={title:'桌面版导出检查\nDesktop export check',subtitle:'合成测试内容\nSynthetic test content',overview:'本测试验证离线导出。\nThis test verifies **offline export**.',outcomes:['识别输入。\nIdentify the **input**.'],sections:[{heading:'处理流程\nProcessing flow',blocks:[{type:'paragraph',text:'输入经过处理得到输出。\nThe **input** is processed into an **output**.'},{type:'equation',text:'y = 2x + 1'}]}],summary:['导出可用。\nExport is available.'],takeaways:['无需额外运行环境。\nNo additional runtime is required.'],diagrams:[{section_index:0,kind:'flowchart',title:'流程\nFlow',caption:'合成测试流程。\nSynthetic test flow.',evidence:'合成测试来源描述输入、处理和输出。',nodes:[{id:'input',label:'输入\nInput',type:'input'},{id:'process',label:'处理\nProcess',type:'process'},{id:'output',label:'输出\nOutput',type:'output'}],edges:[{from:'input',to:'process',label:''},{from:'process',to:'output',label:''}]}],meta:{id:'BV17x411w7KC',url:'https://www.bilibili.com/video/BV17x411w7KC',uploader:'Synthetic fixture'},source:'合成测试文本',created:new Date().toISOString(),settings:{language:'bilingual',diagrams:true,frames:false,fontSize:10.5}};
fs.writeFileSync(path.join(dir,'note.json'),JSON.stringify(note));fs.writeFileSync(path.join(dir,'transcript.txt'),'Synthetic test transcript.');
const env={...process.env,PATH:[process.env.SystemRoot+'\\System32',process.env.SystemRoot,process.env.SystemRoot+'\\System32\\WindowsPowerShell\\v1.0'].join(';'),BILINOTES_TEST_DATA:work};
delete env.NODE_PATH;delete env.CODEX_CLI_ENTRY;delete env.FFMPEG_PATH;delete env.DEEPSEEK_API_KEY;delete env.BILI_REPLY_API_KEY;
function run(file,args,extra={}){const r=spawnSync(file,args,{env:{...env,...extra},cwd:work,encoding:'utf8',windowsHide:true,timeout:30000});assert.equal(r.status,0,`${path.basename(file)} failed: ${r.error?.message||r.stderr?.slice(-400)}`);return r.stdout;}
const child=spawn(exe,['--smoke-test','--remote-debugging-port=9467'],{env,cwd:work,windowsHide:true,stdio:'ignore'});
child.on('error',e=>{console.error(e.message);process.exitCode=1;});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function request(route,data){const r=await fetch(base+route,data?{method:'POST',headers:{'Content-Type':'application/json','X-BiliNotes':'1'},body:JSON.stringify(data)}:{});if(!r.ok)throw Error('HTTP '+r.status+' '+await r.text());return r;}
(async()=>{
 let ready=false;for(let i=0;i<100;i++){try{if((await (await request('/api/health')).json()).ready){ready=true;break;}}catch{}await sleep(500);}assert.ok(ready,'Packaged server did not start');
 run(path.join(tools,'node.exe'),['--version']);run(path.join(tools,'yt-dlp.exe'),['--version']);run(path.join(tools,'ffmpeg.exe'),['-version']);run(path.join(tools,'whisper/Release/whisper-cli.exe'),['--help']);run(path.join(tools,'codex/bin/codex.exe'),['--version']);
 const pdf=Buffer.from(await (await request('/export/'+id+'.pdf')).arrayBuffer());assert.ok(pdf.subarray(0,5).equals(Buffer.from('%PDF-')));fs.writeFileSync(path.join(work,'export.pdf'),pdf);
 const docx=Buffer.from(await (await request('/export/'+id+'.docx')).arrayBuffer());assert.equal(docx.subarray(0,2).toString(),'PK');fs.writeFileSync(path.join(work,'export.docx'),docx);
 const {chromium}=require('playwright-core'),browser=await chromium.connectOverCDP('http://127.0.0.1:9467');const context=browser.contexts()[0];let page=context.pages().find(p=>p.url()===base+'/');assert.ok(page);await page.waitForSelector('#loginCodex');await page.screenshot({path:path.join(work,'desktop.png')});
 assert.equal(context.pages().filter(p=>p.url()===base+'/').length,1);
 run(exe,['--smoke-test']);await sleep(1500);assert.equal(context.pages().filter(p=>p.url()===base+'/').length,1,'Duplicate window opened');
 // Closing and relaunching must restore the same application and saved notes.
 await page.close();run(exe,['--smoke-test']);await sleep(2000);page=context.pages().find(p=>p.url()===base+'/');assert.ok(page,'Closed window did not reopen');
 assert.ok((await (await request('/api/jobs')).json()).some(j=>j.id===id));
 await request('/api/settings',{provider:'deepseek',apiKey:'synthetic-test-key',watch:false});
 assert.ok(!fs.readFileSync(path.join(work,'data/settings.json'),'utf8').includes('synthetic-test-key'));
 await request('/api/settings',{provider:'codex',apiKey:''});
 if(process.argv.includes('--live-model')){
  await request('/api/model-check',{});
  await request('/api/settings',{provider:'codex',frames:false,diagrams:true,language:'bilingual',transcriber:'local',watch:false});
  const j=await (await request('/api/jobs',{input:'BV17x411w7KC',transcript:'A queue uses first in, first out ordering. Enqueue adds an item to the back. Dequeue removes the item from the front. A simple workflow is receive input, enqueue the item, and process the first available item. Empty queues return no item. This is synthetic educational material for an application test.',customTitle:'Queue fundamentals'})).json();
  let done;for(let i=0;i<300;i++){await sleep(2000);done=(await (await request('/api/jobs')).json()).find(x=>x.id===j.id);if(done.status!=='running')break;}assert.equal(done.status,'done',done.message);
  assert.deepEqual(fs.readdirSync(path.join(work,'data',j.id)).sort(),['note.json','transcript.txt']);
 }
 console.log(JSON.stringify({passed:true,isolatedPath:true,bundledTools:true,pdfBytes:pdf.length,docxBytes:docx.length,singleInstance:true,reopen:true,keyNotSaved:true,liveModel:process.argv.includes('--live-model')}));
 fs.writeFileSync(path.join(work,'result.json'),JSON.stringify({passed:true,pdfBytes:pdf.length,docxBytes:docx.length,singleInstance:true,reopen:true,keyNotSaved:true,liveModel:process.argv.includes('--live-model')},null,2));
 // Close the entire Electron process after the browser session disconnects.
 await browser.close();
})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>{spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});});
