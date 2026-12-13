// GitHub 只读客户端：解析仓库地址、取元数据/文件树/文件内容。
// 公开仓库用 raw.githubusercontent.com 取文件（不占 API 配额）；私有仓库需 Token，走 contents API。
const UA='BiliNotes';

function parseRepoInput(input){
  const text=String(input||'').trim();
  if(!text)throw Error('请输入 GitHub 仓库地址，例如 https://github.com/owner/repo 或 owner/repo。');
  const name='[A-Za-z0-9_.-]+';
  let match=text.match(new RegExp(`^(?:https?:\\/\\/)?(?:www\\.)?github\\.com\\/(${name})\\/(${name}?)(?:\\.git)?(?:(?:\\/tree|\\/blob)\\/([^/?#]+))?(\\/[^?#]*)?(?:[?#].*)?$`,'i'));
  let owner='',repo='',ref='',subPath='';
  if(match){
    owner=match[1];repo=match[2].replace(/\.git$/i,'');ref=match[3]||'';
    subPath=(match[4]||'').replace(/^\/+/,'').replace(/\/+$/,'');
  }else{
    match=text.match(new RegExp(`^(${name})\\/(${name})$`));
    if(!match)throw Error('无法识别仓库地址；支持 https://github.com/owner/repo、owner/repo，以及带 /tree/分支/子目录 的链接。');
    owner=match[1];repo=match[2].replace(/\.git$/i,'');
  }
  if(!owner||!repo)throw Error('仓库地址缺少 owner 或 repo。');
  return {owner,repo,ref,subPath,slug:`${owner}/${repo}`};
}

function createGitHubClient(options={}){
  const {
    token='',
    fetchImpl=fetch,
    log=()=>{},
    now=Date.now,
    retries=2
  }=options;
  const sleep=options.sleep||(ms=>new Promise(resolve=>setTimeout(resolve,ms)));

  function headers(extra={}){
    const base={'User-Agent':UA,Accept:'application/vnd.github+json',...extra};
    if(token)base.Authorization=`Bearer ${token}`;
    return base;
  }

  function explain(status,body){
    if(status===404)return '仓库或文件不存在（私有仓库需要提供 GitHub Token）。';
    if(status===401)return 'GitHub Token 无效或已过期。';
    if(status===403&&/rate limit/i.test(body))return 'GitHub API 配额已用尽；配置 GITHUB_TOKEN 可提升到每小时 5000 次。';
    if(status===403)return 'GitHub 拒绝访问（可能是私有仓库或触发了限制）。';
    return `GitHub 返回 HTTP ${status}`;
  }

  async function api(pathname,{raw=false}={}){
    let lastError;
    for(let attempt=0;attempt<=retries;attempt++){
      try{
        const res=await fetchImpl('https://api.github.com'+pathname,{headers:headers(raw?{Accept:'application/vnd.github.raw'}:{}),signal:AbortSignal.timeout(25000)});
        const text=await res.text();
        if(!res.ok)throw Object.assign(Error(explain(res.status,text)),{status:res.status,retryable:res.status>=500||res.status===429});
        if(raw)return text;
        try{return JSON.parse(text);}catch{throw Object.assign(Error('GitHub 返回非 JSON 数据'),{retryable:true});}
      }catch(error){
        lastError=error;
        if(!error.retryable||attempt===retries)break;
        const wait=800*2**attempt;
        log(`GitHub 请求失败：${error.message}；${wait}ms 后重试`);
        await sleep(wait);
      }
    }
    throw lastError;
  }

  async function repo(owner,repoName){
    const data=await api(`/repos/${owner}/${repoName}`);
    return {
      owner:data.owner?.login||owner,
      name:data.name||repoName,
      fullName:data.full_name,
      description:data.description||'',
      defaultBranch:data.default_branch||'main',
      language:data.language||'',
      stars:Number(data.stargazers_count)||0,
      forks:Number(data.forks_count)||0,
      openIssues:Number(data.open_issues_count)||0,
      license:data.license?.spdx_id||'',
      topics:Array.isArray(data.topics)?data.topics:[],
      homepage:data.homepage||'',
      archived:!!data.archived,
      sizeKb:Number(data.size)||0,
      pushedAt:data.pushed_at||'',
      createdAt:data.created_at||'',
      htmlUrl:data.html_url||`https://github.com/${owner}/${repoName}`
    };
  }

  async function tree(owner,repoName,ref){
    const data=await api(`/repos/${owner}/${repoName}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
    const entries=(Array.isArray(data.tree)?data.tree:[]).map(item=>({
      path:item.path,
      type:item.type,
      size:Number(item.size)||0,
      sha:item.sha
    }));
    return {entries,truncated:!!data.truncated};
  }

  async function file(owner,repoName,ref,path){
    const clean=String(path).replace(/^\/+/,'');
    if(token){
      const text=await api(`/repos/${owner}/${repoName}/contents/${clean.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`,{raw:true});
      return text;
    }
    const url=`https://raw.githubusercontent.com/${owner}/${repoName}/${encodeURIComponent(ref)}/${clean.split('/').map(encodeURIComponent).join('/')}`;
    const res=await fetchImpl(url,{headers:{'User-Agent':UA},signal:AbortSignal.timeout(25000)});
    if(!res.ok)throw Error(`读取文件失败 ${clean}：HTTP ${res.status}`);
    return res.text();
  }

  async function latestCommit(owner,repoName,ref){
    try{
      const data=await api(`/repos/${owner}/${repoName}/commits?sha=${encodeURIComponent(ref)}&per_page=1`);
      const commit=Array.isArray(data)?data[0]:null;
      return commit?{sha:String(commit.sha||'').slice(0,12),message:String(commit.commit?.message||'').split('\n')[0],date:commit.commit?.author?.date||''}:null;
    }catch{return null;}
  }

  return {repo,tree,file,latestCommit,get hasToken(){return !!token;}};
}

module.exports={parseRepoInput,createGitHubClient,UA};
