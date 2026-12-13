// 把 core.cjs 生成的结构化笔记（note.json）渲染成 Markdown，并负责输出目录/文件名与 INDEX.md。
const path=require('node:path');

const BLOCK_LABELS={
  definition:'定义',
  example:'示例',
  algorithm:'步骤',
  warning:'注意',
  intuition:'直觉'
};

function pad2(value){return String(value).padStart(2,'0');}

// 本地时间格式化，避免时区把发布日期挪一天。
function formatDate(unixSeconds,{withTime=false}={}){
  const ms=Number(unixSeconds)*1000;
  if(!Number.isFinite(ms)||ms<=0)return '';
  const date=new Date(ms);
  const day=`${date.getFullYear()}-${pad2(date.getMonth()+1)}-${pad2(date.getDate())}`;
  return withTime?`${day} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`:day;
}

function formatDuration(seconds){
  const total=Math.max(0,Math.round(Number(seconds)||0));
  const hours=Math.floor(total/3600),minutes=Math.floor((total%3600)/60),rest=total%60;
  return hours?`${hours}:${pad2(minutes)}:${pad2(rest)}`:`${minutes}:${pad2(rest)}`;
}

function formatCount(value){
  const number=Number(value)||0;
  if(number>=100000000)return `${(number/100000000).toFixed(1)}亿`;
  if(number>=10000)return `${(number/10000).toFixed(1)}万`;
  return String(number);
}

// Windows 文件名：去掉非法字符、控制字符和结尾的点/空格，过长的标题截断。
function cleanName(value,{max=60,fallback='未命名'}={}){
  const text=String(value??'')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g,' ')
    .replace(/\s+/g,' ')
    .trim()
    .replace(/[. ]+$/,'');
  if(!text)return fallback;
  const characters=Array.from(text);
  return characters.length>max?characters.slice(0,max).join('').trim():text;
}

function upDirName({name,mid}){
  return `${cleanName(name,{max:40,fallback:'UP'})}_${Number(mid)||0}`;
}

function noteFileName({pubdate,title,bvid}){
  const date=formatDate(pubdate)||'0000-00-00';
  return `${date}_${cleanName(title)}_${cleanName(bvid,{max:24,fallback:'video'})}.md`;
}

// Markdown 链接目标里带空格时用尖括号包起来。
function linkTarget(fileName){
  return `<${String(fileName).replace(/[<>]/g,'')}>`;
}

function cell(value){
  return String(value??'').replace(/\|/g,'\\|').replace(/\r?\n/g,' ').trim();
}

function paragraph(value){
  return String(value??'')
    .replace(/\r\n/g,'\n')
    .split(/\n{2,}/)
    .map(block=>block.replace(/\n/g,'  \n').trim())
    .filter(Boolean)
    .join('\n\n');
}

function mermaidBlock(diagram){
  const kind=diagram?.kind==='architecture'?'flowchart LR':'flowchart TD';
  const nodes=Array.isArray(diagram?.nodes)?diagram.nodes:[];
  const edges=Array.isArray(diagram?.edges)?diagram.edges:[];
  const idOf=node=>String(node.id||'').replace(/[^A-Za-z0-9_]/g,'_')||'n';
  const labelOf=node=>String(node.label||node.id||'').replace(/"/g,'\'').replace(/\r?\n/g,' / ');
  const lines=[kind];
  for(const node of nodes)lines.push(`  ${idOf(node)}["${labelOf(node)}"]`);
  for(const edge of edges){
    const label=String(edge.label||'').replace(/"/g,'\'').replace(/\r?\n/g,' ');
    lines.push(`  ${idOf({id:edge.from})} ${label?`-->|"${label}"|`:'-->'} ${idOf({id:edge.to})}`);
  }
  return ['```mermaid',...lines,'```'].join('\n');
}

function blockMarkdown(block){
  const type=String(block?.type||'paragraph');
  const title=String(block?.title||'').trim();
  const text=paragraph(block?.text);
  if(!text&&!title)return '';
  if(type==='equation'){
    const formula=String(block?.text||'').trim().replace(/^\$\$?|\$\$?$/g,'').trim();
    return formula?`$$\n${formula}\n$$`:'';
  }
  if(type==='example')return [`> **${title||BLOCK_LABELS.example}**`].concat(text.split('\n').map(line=>`> ${line}`)).join('\n');
  if(type==='warning')return [`> ⚠️ **${title||BLOCK_LABELS.warning}**`].concat(text.split('\n').map(line=>`> ${line}`)).join('\n');
  if(type==='definition'||type==='algorithm'||type==='intuition'){
    const label=title||BLOCK_LABELS[type]||'';
    return `**${label}**\n\n${text}`;
  }
  return [title?`**${title}**`:'' ,text].filter(Boolean).join('\n\n');
}

function metaTable(note,extra){
  const meta=note?.meta||{};
  // 仓库笔记传入 metaRows 覆盖默认的视频字段表
  const rows=Array.isArray(extra.metaRows)
    ? extra.metaRows.filter(row=>row&&row[1]!==undefined&&row[1]!==null&&String(row[1]).trim())
    : [
      ['UP 主',extra.upName||meta.uploader],
      ['BV 号',extra.bvid||meta.id],
      ['发布日期',formatDate(extra.pubdate)||''],
      ['时长',formatDuration(extra.duration??meta.duration)],
      ['播放量',extra.play?formatCount(extra.play):''],
      ['原视频',meta.url?`[B站视频](${meta.url})`:''],
      ['转录来源',note?.source],
      ['生成时间',formatDate(Date.parse(note?.created||'')/1000,{withTime:true})]
    ].filter(([,value])=>value!==undefined&&value!==null&&String(value).trim());
  if(!rows.length)return '';
  return ['| 项目 | 内容 |','| --- | --- |',...rows.map(([key,value])=>`| ${cell(key)} | ${cell(value)} |`)].join('\n');
}

function noteMarkdown(note,extra={}){
  const lines=[];
  const title=String(note?.title||extra.title||'视频笔记').trim();
  lines.push(`# ${title}`,'');
  if(note?.subtitle)lines.push(`> ${String(note.subtitle).replace(/\r?\n/g,' ')}`,'');
  const table=metaTable(note,extra);
  if(table)lines.push(table,'');
  if(note?.overview)lines.push('## 概述','',paragraph(note.overview),'');
  const outcomes=Array.isArray(note?.outcomes)?note.outcomes.filter(Boolean):[];
  if(outcomes.length)lines.push('## 学习目标','',...outcomes.map(item=>`- ${paragraph(item)}`),'');
  const diagrams=Array.isArray(note?.diagrams)?note.diagrams:[];
  const sections=Array.isArray(note?.sections)?note.sections:[];
  sections.forEach((section,index)=>{
    const heading=String(section?.heading||`第 ${index+1} 节`).replace(/\r?\n/g,' / ').trim();
    lines.push(`## ${index+1}. ${heading}`,'');
    const timestamp=String(section?.timestamp||'').trim();
    if(timestamp)lines.push(`*⏱ ${timestamp}*`,'');
    for(const block of Array.isArray(section?.blocks)?section.blocks:[]){
      const rendered=blockMarkdown(block);
      if(rendered)lines.push(rendered,'');
    }
    for(const diagram of diagrams.filter(item=>Number(item?.section_index)===index)){
      const caption=String(diagram?.caption||'').trim();
      const evidence=String(diagram?.evidence||'').trim();
      lines.push(`### ${String(diagram?.title||'图示').replace(/\r?\n/g,' / ')}`,'');
      lines.push(mermaidBlock(diagram),'');
      if(caption)lines.push(caption,'');
      if(evidence)lines.push(`*依据：${evidence}*`,'');
    }
  });
  const summary=Array.isArray(note?.summary)?note.summary.filter(Boolean):[];
  if(summary.length)lines.push('## 总结','',...summary.map(item=>`- ${paragraph(item)}`),'');
  const takeaways=Array.isArray(note?.takeaways)?note.takeaways.filter(Boolean):[];
  if(takeaways.length)lines.push('## Key Takeaways','',...takeaways.map(item=>`- ${paragraph(item)}`),'');
  lines.push('---','',`*由 BiliNotes 批量生成 · ${formatDate(Date.now()/1000,{withTime:true})}*`,'');
  return lines.join('\n').replace(/\n{3,}/g,'\n\n');
}

// INDEX.md：汇总该 UP 目录下所有已生成笔记的链接与元数据。
function indexMarkdown({name,mid,items=[],updatedAt=Date.now()}){
  const done=items.filter(item=>item.status==='done'&&item.notePath).sort((a,b)=>(b.pubdate||0)-(a.pubdate||0));
  const failed=items.filter(item=>item.status==='failed').sort((a,b)=>(b.pubdate||0)-(a.pubdate||0));
  const lines=[
    `# ${name||'UP'} · 视频笔记索引`,
    '',
    `> UID ${mid} · 已生成 ${done.length} / 共 ${items.length} 个任务 · 更新于 ${formatDate(updatedAt/1000,{withTime:true})}`,
    ''
  ];
  if(done.length){
    lines.push('| # | 发布日期 | 标题 | 时长 | 播放 | BV | 笔记 |','| --- | --- | --- | --- | --- | --- | --- |');
    done.forEach((item,index)=>{
      const file=path.basename(item.notePath);
      const title=cell(item.noteTitle||item.title||item.bvid);
      const bvid=cell(item.bvid);
      const videoLink=item.bvid?`[${bvid}](https://www.bilibili.com/video/${bvid})`:bvid;
      lines.push(`| ${index+1} | ${formatDate(item.pubdate)} | [${title}](${linkTarget(file)}) | ${formatDuration(item.duration)} | ${formatCount(item.play)} | ${videoLink} | ✅ |`);
    });
    lines.push('');
  }else{
    lines.push('还没有生成任何笔记。','');
  }
  if(failed.length){
    lines.push('## 未完成的视频','','| 日期 | 标题 | BV | 失败原因 |','| --- | --- | --- | --- |');
    for(const item of failed)lines.push(`| ${formatDate(item.pubdate)} | ${cell(item.title||item.bvid)} | ${cell(item.bvid)} | ${cell(item.error||'未知错误')} |`);
    lines.push('');
  }
  return lines.join('\n');
}

module.exports={
  BLOCK_LABELS,formatDate,formatDuration,formatCount,cleanName,upDirName,noteFileName,
  linkTarget,paragraph,mermaidBlock,blockMarkdown,metaTable,noteMarkdown,indexMarkdown
};
