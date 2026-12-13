const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const C=require('./core.cjs');
function createWindowManager({probe,launch,clock=Date.now,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  // 端口和窗口标题前缀都与旧版区分，避免两个 BiliNotes 互相当成自己的窗口。
  const base=process.env.BILINOTES_APP_BASE||`http://127.0.0.1:${process.env.BILINOTES_PORT||49655}`;
  const titlePrefix=process.env.BILINOTES_WINDOW_TITLE||'BiliNotes Batch';
  let opening=null,lastLaunch=-Infinity,observed=false;
  probe=probe|| (async focus=>{
    const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'window.ps1'),'-Title',titlePrefix];
    if(focus)args.push('-Focus');
    const result=await C.run('powershell.exe',args,{timeout:10000});
    return result.trim()==='EXISTS';
  });
  launch=launch|| (()=>{
    const edge=['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
    const child=edge?spawn(edge,[`--app=${base}`,'--window-size=1440,970'],{detached:true,stdio:'ignore',windowsHide:true}):spawn('explorer.exe',[base],{detached:true,stdio:'ignore',windowsHide:true});
    child.on('error',e=>console.error('无法打开笔记窗口：'+e.message));child.unref();
  });
  return function openApp({focus=false}={}){
    if(opening)return opening;
    opening=(async()=>{
      // Probe failure must not cause repeated windows during background detection.
      if(await probe(focus)){observed=true;return 'existing';}
      // A window that was seen and is now absent has been closed: reopen immediately.
      if(observed){lastLaunch=-Infinity;observed=false;}
      if(clock()-lastLaunch<10000)return 'opening';
      await launch();lastLaunch=clock();
      for(let i=0;i<6;i++){
        await wait(250);
        if(await probe(false)){observed=true;break;}
      }
      return 'opened';
    })().finally(()=>{opening=null;});
    return opening;
  };
}
module.exports={createWindowManager};
