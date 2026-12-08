const fs=require('node:fs'),path=require('node:path');
function existingFile(value){try{return !!value&&fs.statSync(value).isFile();}catch{return false;}}
function pathFolders(){return (process.env.PATH||process.env.Path||'').split(path.delimiter).map(p=>p.replace(/^"|"$/g,'')).filter(Boolean);}
function findFFmpeg(root){
  const custom=process.env.FFMPEG_PATH;
  const candidates=[custom,custom&&path.join(custom,'ffmpeg.exe'),path.join(root,'tools','ffmpeg.exe'),...pathFolders().map(p=>path.join(p,'ffmpeg.exe'))];
  return candidates.find(existingFile)||'ffmpeg';
}
function findCodex(){
  if(existingFile(process.env.BILINOTES_CODEX))return process.env.BILINOTES_CODEX;
  if(existingFile(process.env.CODEX_CLI_ENTRY))return process.env.CODEX_CLI_ENTRY;
  const roots=[process.env.npm_config_prefix,path.join(process.env.APPDATA||'','npm'),...pathFolders()].filter(Boolean);
  for(const root of roots){const entry=path.join(root,'node_modules','@openai','codex','bin','codex.js');if(existingFile(entry))return entry;}
  try{return require.resolve('@openai/codex/bin/codex.js');}catch{return '';}
}
function codexCommand(args){const entry=findCodex();if(!entry)throw Error('未找到 Codex，请使用完整安装包或切换 API Key 模式。');return /\.exe$/i.test(entry)?{exe:entry,args}:{exe:process.execPath,args:[entry,...args]};}
function browserOptions(){return process.env.BILINOTES_CHROMIUM?{executablePath:process.env.BILINOTES_CHROMIUM,headless:true}:{channel:'msedge',headless:true};}
module.exports={findFFmpeg,findCodex,codexCommand,browserOptions};
