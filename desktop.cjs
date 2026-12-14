const {app,BrowserWindow,Menu,Tray,nativeImage,shell,dialog}=require('electron');
const {spawn}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
app.setName('NoteScribe');
app.setPath('userData',path.join(app.getPath('appData'),'NoteScribe'));
const PORT=49654,BASE=`http://127.0.0.1:${PORT}`;
let win,server,tray,ready=false,quitting=false,watch=false;
const testMode=process.argv.includes('--smoke-test');
if(testMode&&process.env.BILINOTES_TEST_DATA)app.setPath('userData',path.resolve(process.env.BILINOTES_TEST_DATA));
const locked=app.requestSingleInstanceLock();
if(!locked)app.quit();
else{
 app.on('second-instance',()=>{if(ready)openWindow();else app.once('bilinotes-ready',openWindow);});
 app.on('window-all-closed',()=>{});
 app.on('activate',()=>{if(ready)openWindow();});
 app.on('before-quit',()=>{quitting=true;if(server?.pid){spawn('taskkill.exe',['/PID',String(server.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});server.disconnect?.();}});
 app.whenReady().then(start).catch(fail);
}
function fail(e){dialog.showErrorBox('NoteScribe 启动失败',String(e.message||e));app.quit();}
function openWindow(){
 if(quitting)return;
 if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.show();win.focus();return;}
 win=new BrowserWindow({width:1380,height:940,minWidth:1050,minHeight:700,title:'NoteScribe · 视频学习笔记',backgroundColor:'#f4f7fb',autoHideMenuBar:true,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true}});
 win.webContents.setWindowOpenHandler(({url})=>{if(/^https?:\/\//.test(url))shell.openExternal(url);return {action:'deny'};});
 win.webContents.on('will-navigate',(event,url)=>{if(new URL(url).origin!==BASE){event.preventDefault();if(/^https?:\/\//.test(url))shell.openExternal(url);}});
 win.webContents.session.on('will-download',(_event,item)=>item.setSaveDialogOptions({title:'保存学习笔记'}));
 win.on('close',event=>{if(!quitting){event.preventDefault();win.hide();}});
 win.on('closed',()=>{win=null;});
 win.loadURL(BASE);
}
async function start(){
 Menu.setApplicationMenu(null);
 const tools=path.join(process.resourcesPath,'tools');
 const chromium=path.join(tools,'chromium','chrome-headless-shell.exe');
 const node=path.join(tools,'node.exe');
 const data=path.join(app.getPath('userData'),'data');fs.mkdirSync(data,{recursive:true});
 const env={...process.env,BILINOTES_PORT:String(PORT),BILINOTES_DATA:data,BILINOTES_TOOLS:tools,BILINOTES_CODEX:path.join(tools,'codex','bin','codex.exe'),BILINOTES_CHROMIUM:chromium,FFMPEG_PATH:path.join(tools,'ffmpeg.exe')};
 // A release never inherits a developer's API key. Keys are entered by the user in the UI.
 delete env.DEEPSEEK_API_KEY;delete env.BILI_REPLY_API_KEY;
 const pixels=Buffer.alloc(32*32*4);for(let y=0;y<32;y++)for(let x=0;x<32;x++){const white=x>=8&&x<24&&y>=6&&y<27;const line=x>=11&&x<21&&[11,12,16,17,21,22].includes(y);const i=(y*32+x)*4;pixels[i]=white&&!line?255:148;pixels[i+1]=white&&!line?255:91;pixels[i+2]=white&&!line?255:40;pixels[i+3]=255;}
 tray=new Tray(nativeImage.createFromBitmap(pixels,{width:32,height:32}));tray.setToolTip('NoteScribe · 视频学习笔记');
 tray.setContextMenu(Menu.buildFromTemplate([{label:'打开 NoteScribe',click:()=>ready&&openWindow()},{label:'退出 NoteScribe',click:()=>app.quit()}]));tray.on('double-click',()=>ready&&openWindow());
 server=spawn(node,[path.join(__dirname,'server.cjs')],{cwd:data,windowsHide:true,env,stdio:['ignore','ignore','pipe','ipc']});
 let errorText='';server.stderr.on('data',b=>{errorText=(errorText+b.toString()).slice(-1000);});
 const timeout=setTimeout(()=>fail(Error('启动超时，请重新打开。')),45000);
 server.on('error',fail);
 server.on('exit',code=>{if(!quitting)fail(Error('本地服务已停止：'+code+' '+errorText));});
 server.on('message',async message=>{
  if(message.type==='open'&&ready)openWindow();
  if(message.type==='watch'){
   watch=!!message.enabled;
   if(!testMode){const launchPath=process.env.PORTABLE_EXECUTABLE_FILE||process.execPath;app.setLoginItemSettings({openAtLogin:watch,path:launchPath,args:['--watch']});}
  }
  if(message.type==='ready'){
   clearTimeout(timeout);ready=true;app.emit('bilinotes-ready');
   if(!process.argv.includes('--watch')||!message.watch)openWindow();
   if(testMode){fs.writeFileSync(path.join(app.getPath('userData'),'ready.json'),JSON.stringify({ready:true,version:app.getVersion(),port:PORT,tools}));}
  }
 });
}
