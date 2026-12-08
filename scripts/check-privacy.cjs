const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');const findings=[];
const git=args=>spawnSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:4000000});
const tracked=git(['ls-files','--cached','-z']);
function walk(dir,prefix=''){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{const p=prefix+e.name;if(e.isDirectory())return ['.git','node_modules','data','work','tools','outputs','dist'].includes(e.name)?[]:walk(path.join(dir,e.name),p+'/');return [p];});}
const files=tracked.status===0&&tracked.stdout?tracked.stdout.split('\0').filter(Boolean):walk(root);
const forbidden=/(^|\/)(data|work|tools|outputs|dist|node_modules|\.codex)(\/|$)|(^|\/)(?:auth\.json|hosts\.yml|\.env(?:\..*)?)$|\.(?:png|jpe?g|pdf|docx|mp4|wav|zip|exe|dll)$/i;
const rules=[
 ['api-key',/\bsk-[A-Za-z0-9_-]{16,}\b/g],
 ['github-token',/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g],
 ['private-key',/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
 ['cookie-value',/(?:SESSDATA|bili_jct)\s*[=:]\s*["']?[A-Za-z0-9%_-]{20,}/g],
 ['personal-path',/\b[A-Za-z]:[\\/](?:Users|Dev|codex|nus)[\\/]/gi],
 ['email-address',/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g],
 ['hardcoded-secret',/\b(?:api[_-]?key|password|secret|access[_-]?token)\s*[:=]\s*["'][A-Za-z0-9_+/=-]{24,}["']/gi]
];
function scan(file,text,version){for(const [rule,re]of rules){re.lastIndex=0;for(const m of text.matchAll(re)){findings.push({file,version,rule,line:text.slice(0,m.index).split('\n').length});}}}
for(const file of files){
 if(forbidden.test(file)){findings.push({file,rule:'private-file'});continue;}
 const full=path.join(root,file);if(!fs.existsSync(full))continue;
 const stat=fs.lstatSync(full);if(!stat.isFile()||stat.isSymbolicLink()){findings.push({file,rule:'unexpected-file-type'});continue;}
 if(stat.size>500000){findings.push({file,rule:'oversized-source-file'});continue;}
 scan(file,fs.readFileSync(full,'utf8'),'working-tree');
 if(tracked.status===0&&tracked.stdout){const blob=git(['show',':'+file]);if(blob.status===0)scan(file,blob.stdout,'git-index');else findings.push({file,rule:'unreadable-git-index'});}
}
// Do not print matched values: even a failed audit must not expose a credential.
if(findings.length){console.error(JSON.stringify({status:'failed',filesChecked:files.length,findings},null,2));process.exitCode=1;}
else console.log(JSON.stringify({status:'passed',filesChecked:files.length,indexChecked:tracked.status===0&&!!tracked.stdout,findings:0}));
