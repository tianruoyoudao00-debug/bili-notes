// 网页正文抽取：HTML → 可读 Markdown。零依赖、纯函数，便于单测。
// 目标：去掉导航/侧栏/脚本，保留标题层级、段落、列表、代码块、引用与表格。

const ENTITIES={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',hellip:'…',mdash:'—',ndash:'–',rsquo:'’',lsquo:'‘',ldquo:'“',rdquo:'”',copy:'©',reg:'®',trade:'™',times:'×',divide:'÷',middot:'·'};

function decodeEntities(text){
  return String(text??'')
    .replace(/&#x([0-9a-f]+);/gi,(_,hex)=>String.fromCodePoint(Math.min(0x10ffff,parseInt(hex,16))))
    .replace(/&#(\d+);/g,(_,dec)=>String.fromCodePoint(Math.min(0x10ffff,Number(dec))))
    .replace(/&([a-z]+);/gi,(whole,name)=>Object.prototype.hasOwnProperty.call(ENTITIES,name.toLowerCase())?ENTITIES[name.toLowerCase()]:whole);
}

// 去掉标签但保留文字（用于标题、单元格、代码等）
function textOf(html){
  return decodeEntities(String(html??'').replace(/<[^>]+>/g,' ')).replace(/[ \t\u00a0]+/g,' ').trim();
}

function pickCharset(buffer,contentType){
  const fromHeader=/charset=([\w-]+)/i.exec(String(contentType||''))?.[1];
  if(fromHeader)return fromHeader.toLowerCase();
  const head=buffer.subarray(0,4096).toString('latin1');
  const fromMeta=/<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1]
    ||/<meta[^>]+content=["'][^"']*charset=([\w-]+)/i.exec(head)?.[1];
  return (fromMeta||'utf-8').toLowerCase();
}

function decodeBody(buffer,contentType){
  const charset=pickCharset(buffer,contentType);
  try{return new TextDecoder(charset).decode(buffer);}
  catch{return new TextDecoder('utf-8').decode(buffer);}
}

function extractTitle(html){
  const og=/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1];
  const h1=/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  const raw=og||(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1])||h1||'';
  return textOf(raw).replace(/\s*[|｜-]\s*[^|｜-]{1,30}$/,'').trim()||textOf(h1)||'未命名页面';
}

function extractMeta(html){
  const meta=name=>{
    const pattern=new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]+content=["']([^"']*)["']`,'i');
    return textOf(pattern.exec(html)?.[1]||'');
  };
  let publishedAt=meta('article:published_time')||meta('date')||meta('pubdate');
  let author=meta('author')||meta('article:author');
  let siteName=meta('og:site_name');
  // JSON-LD 兜底
  const ld=/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/i.exec(html)?.[1];
  if(ld){
    try{
      const data=JSON.parse(ld);
      const node=Array.isArray(data)?data[0]:data;
      publishedAt=publishedAt||node?.datePublished||'';
      author=author||(typeof node?.author==='object'?node.author?.name:node?.author)||'';
      siteName=siteName||node?.publisher?.name||'';
    }catch{}
  }
  const description=meta('description')||meta('og:description');
  return {description,publishedAt,author,siteName};
}

// 找出正文容器：<article> > <main> > 含正文关键词的 div > <body>
function extractMain(html){
  const clean=html
    .replace(/<!--[\s\S]*?-->/g,'')
    .replace(/<(script|style|noscript|svg|iframe|form|button|template)\b[\s\S]*?<\/\1>/gi,'')
    // 结构性外壳：导航、侧栏、页脚（<header> 保留，避免误删文章标题块）
    .replace(/<(nav|aside|footer)\b[\s\S]*?<\/\1>/gi,'')
    // 页面装饰块：作者/字数/面包屑/目录/侧栏/评论，避免混进正文
    // 注意别用宽泛的 header/nav 词，否则会误伤 class="header-anchor" 这类正文锚点
    .replace(/<(div|span|section|aside|nav|p|ul|ol|a)[^>]+(?:class|id)=["'][^"']*(?:page-info|page-author|breadcrumb|toc|sidebar|comment|site-footer|site-header|author-info|post-meta)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,'');
  const pick=regex=>regex.exec(clean)?.[1]||'';
  const article=pick(/<article[^>]*>([\s\S]*?)<\/article>/i);
  if(article.length>800)return article;
  const main=pick(/<main[^>]*>([\s\S]*?)<\/main>/i);
  if(main.length>800)return main;
  const rich=pick(/<div[^>]+(?:class|id)=["'][^"']*(?:article|post|content|markdown|entry|doc)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  if(rich.length>800)return rich;
  const body=pick(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return body||clean;
}

function tableToMarkdown(tableHtml){
  const rows=[...tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(match=>{
    const cells=[...match[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(cell=>textOf(cell[1]).replace(/\|/g,'\\|'));
    return cells;
  }).filter(cells=>cells.length);
  if(!rows.length)return '';
  const width=Math.max(...rows.map(row=>row.length));
  const pad=row=>[...row,...Array(width-row.length).fill('')];
  const lines=[`| ${pad(rows[0]).join(' | ')} |`,`| ${Array(width).fill('---').join(' | ')} |`];
  for(const row of rows.slice(1))lines.push(`| ${pad(row).join(' | ')} |`);
  return lines.join('\n');
}

function htmlToMarkdown(fragment){
  const codes=[];
  let html=String(fragment||'')
    .replace(/<!--[\s\S]*?-->/g,'')
    .replace(/<(nav|aside|footer|header|script|style|noscript|svg|iframe|form|button)\b[\s\S]*?<\/\1>/gi,'')
    // 标题锚点：只去掉 <a> 开标签，保留其中包裹的标题文字
    .replace(/<a[^>]+class=["'][^"']*header-anchor[^"']*["'][^>]*>/gi,'');

  // 代码块先抽出来，避免内部标签被后续规则破坏
  html=html.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi,(whole,inner)=>{
    const language=(/language-([\w+#-]+)/i.exec(whole)?.[1]||'text').toLowerCase();
    const code=decodeEntities(inner.replace(/<[^>]+>/g,'')).replace(/^\n+|\n+$/g,'');
    codes.push({language,code});
    return `\n\n@@CODE${codes.length-1}@@\n\n`;
  });

  html=html
    .replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi,(whole,inner)=>`\n\n${tableToMarkdown(inner)}\n\n`)
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi,(whole,level,inner)=>`\n\n${'#'.repeat(Number(level))} ${textOf(inner)}\n\n`)
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi,(whole,inner)=>{
      const body=textOf(inner);
      return body?`\n\n${body.split('\n').map(line=>'> '+line).join('\n')}\n\n`:'\n\n';
    })
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi,(whole,inner)=>`\n- ${textOf(inner)}`)
    .replace(/<(ul|ol)\b[^>]*>/gi,'\n')
    .replace(/<\/(ul|ol)>/gi,'\n')
    .replace(/<br\s*\/?>/gi,'\n')
    .replace(/<hr\s*\/?>/gi,'\n\n---\n\n')
    .replace(/<img\b[^>]*alt=["']([^"']*)["'][^>]*>/gi,(whole,alt)=>alt?`（图：${alt}）`:'')
    .replace(/<img\b[^>]*>/gi,'')
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi,(whole,tag,inner)=>`**${textOf(inner)}**`)
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi,(whole,tag,inner)=>`*${textOf(inner)}*`)
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi,(whole,inner)=>`\`${textOf(inner)}\``)
    .replace(/<\/(p|div|section|td|th|h[1-6]|li|tr)>/gi,'\n\n')
    .replace(/<[^>]+>/g,'');

  html=decodeEntities(html);
  html=html
    .split('\n')
    .map(line=>line.replace(/[ \t\u00a0]+/g,' ').replace(/^\s+|\s+$/g,''))
    .join('\n')
    .replace(/\n{3,}/g,'\n\n')
    .trim();

  // 还原代码块
  html=html.replace(/@@CODE(\d+)@@/g,(whole,index)=>{
    const block=codes[Number(index)];
    if(!block)return '';
    return '```'+block.language+'\n'+block.code+'\n```';
  });
  return html;
}

function extractReadable(html,{url=''}={}){
  const main=extractMain(html);
  const text=htmlToMarkdown(main);
  const meta=extractMeta(html);
  const title=extractTitle(html);
  const headings=(text.match(/^#{1,6} .+$/gm)||[]).map(line=>line.replace(/^#+\s*/,''));
  const codeBlocks=(text.match(/^```/gm)||[]).length/2;
  return {
    url,
    title,
    ...meta,
    text,
    chars:text.length,
    headings,
    codeBlocks:Math.floor(codeBlocks),
    stats:{paragraphs:(text.match(/\n\n/g)||[]).length+1}
  };
}

module.exports={decodeEntities,textOf,pickCharset,decodeBody,extractTitle,extractMeta,extractMain,htmlToMarkdown,tableToMarkdown,extractReadable};
