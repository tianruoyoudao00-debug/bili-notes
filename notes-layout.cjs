const fs=require('node:fs'),path=require('node:path');
const katex=require('katex'),D=require('docx');
const {collectEnglishTerms,emphasisRuns}=require('./emphasis.cjs');
const {buildDiagrams}=require('./diagrams.cjs');
const ROOT=__dirname;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const han=s=>/[\u3400-\u9fff]/.test(s);
// Old notes used "Chinese / English"; new notes use adjacent paragraphs.
// Never split technical slashes such as Fast Path/Slow Path or a URL.
function splitBilingual(value){
  const lines=String(value??'').replace(/\r\n/g,'\n').split(/\n+/).map(s=>s.trim()).filter(Boolean),pairs=[];
  for(const line of lines){
    let split=null;
    for(const m of line.matchAll(/\s+\/\s+/g)){
      const primary=line.slice(0,m.index).trim(),translation=line.slice(m.index+m[0].length).trim();
      const words=translation.match(/[A-Za-z]+/g)||[];
      if(han(primary)&&!han(translation)&&words.length&&(/[\u3400-\u9fff。！？；：）)]$/.test(primary.replace(/\*\*/g,''))||words.length>=5)){
        split={primary,translation};break;
      }
    }
    if(split){pairs.push(split);continue;}
    const previous=pairs[pairs.length-1];
    if(previous&&han(previous.primary)&&!han(line)&&/[A-Za-z]{2}/.test(line)){
      previous.translation+=(previous.translation?'\n':'')+line;
    }else pairs.push({primary:line,translation:''});
  }
  return pairs;
}
function cssFonts(){return fs.readFileSync(path.join(ROOT,'node_modules/katex/dist/katex.min.css'),'utf8').replace(/url\(fonts\//g,'url(/katex/fonts/');}
function diagramTitle(d,language){
  const p=splitBilingual(d.title)[0]||{primary:'',translation:''};
  if(language==='en')return 'Figure '+(d.index+1)+': '+(p.translation||p.primary);
  return '图 '+(d.index+1)+'：'+p.primary+(language==='bilingual'&&p.translation?'\nFigure '+(d.index+1)+': '+p.translation:'');
}
function noteHTML(n){
  const s=n.settings||{},bilingual=s.language==='bilingual';
  const terms=collectEnglishTerms(n),diagrams=buildDiagrams(n);
  const color=/^#[a-f\d]{6}$/i.test(s.accent)?s.accent:'#285b94',size=Math.max(9,Math.min(14,Number(s.fontSize)||10.5));
  const label=(zh,en)=>s.language==='en'?en:bilingual?zh+'\n'+en:zh;
  const inline=(t,auto=false)=>emphasisRuns(t,terms,auto).map(r=>r.bold?`<strong class="key-term">${esc(r.text).replace(/\n/g,'<br>')}</strong>`:esc(r.text).replace(/\n/g,'<br>')).join('');
  const copy=(t,cls='')=>splitBilingual(t).map(p=>`<div class="bi-pair ${cls}"><div class="primary">${inline(p.primary,!cls&&!han(p.primary))}</div>${p.translation?`<div class="translation" lang="en">${inline(p.translation,!cls)}</div>`:''}</div>`).join('');
  const heading=(t,index,stamp='')=>`<h2><span class="section-number">${index}</span><span class="heading-copy">${copy(String(t).replace(/^\s*\d+(?:\.\d+)*[.、\s]+/,''),'heading-pair')}</span>${stamp?`<small>${esc(stamp)}</small>`:''}</h2>`;
  const list=(items,ordered=true)=>`<${ordered?'ol':'ul'} class="bi-list">${(items||[]).map(t=>`<li>${copy(t)}</li>`).join('')}</${ordered?'ol':'ul'}>`;
  const panel=(title,body,type)=>`<div class="panel ${esc(type)}"><div class="panel-title">${copy(title,'label-pair')}</div><div class="panel-body">${body}</div></div>`;
  const diagramFigure=d=>`<figure class="diagram-figure"><div class="diagram-heading">${copy(diagramTitle(d,s.language),'label-pair')}</div><div class="diagram-canvas">${d.svg}</div><figcaption>${copy(d.caption)}<div class="diagram-evidence">${copy(d.evidence)}</div></figcaption></figure>`;
  const sections=(n.sections||[]).map((sec,i)=>`<section>${heading(sec.heading,i+2,s.timestamps?sec.timestamp:'')}${(sec.blocks||[]).map(b=>b.type==='equation'?`<div class="equation">${katex.renderToString(b.text||'',{displayMode:true,throwOnError:false,trust:false,strict:'ignore'})}</div>`:b.type==='paragraph'?copy(b.text):panel(b.title||b.type,copy(b.text),b.type)).join('')}${diagrams.filter(d=>d.section_index===i).map(diagramFigure).join('')}</section>`).join('');
  const sourceLabel=s.language==='en'?'Source':'资料来源 / Source';
  return `<!doctype html><html lang="${s.language==='en'?'en':'zh-CN'}"><head><meta charset="utf-8"><title>${esc(n.title)}</title><style>${cssFonts()}</style><style>
  @page{size:A4;margin:18mm 19mm}*{box-sizing:border-box}body{font-family:${s.font==='sans'?'"Microsoft YaHei",Arial,sans-serif':'Cambria,"SimSun",serif'};font-size:${size}pt;line-height:1.5;color:#223044;margin:0;background:white}header{font-size:8.5pt;color:#6b7785;border-bottom:1px solid #8291a1;padding-bottom:5px;display:flex;justify-content:space-between}h1{font-size:25pt;color:#203f73;font-weight:600;text-align:center;line-height:1.28;margin:24px 0 9px}h1 .bi-pair{margin:0}h1 .translation{font-size:12pt;line-height:1.35;color:#526d8e;margin:8px auto 0;padding:0;border:0;max-width:95%;font-weight:400}.subtitle{text-align:center;color:${color};font-size:13pt;line-height:1.35}.subtitle .bi-pair{margin:0}.subtitle .translation{border:0;padding:0;margin-top:5px;font-size:10pt;color:#74879b}.metadata{text-align:center;font-size:8.5pt;color:#7b8794;margin:10px 0 18px}.source{font-size:8.5pt;color:#6f7c8a;background:#f5f7f9;border:1px solid #dde3e9;border-radius:5px;padding:9px 12px;line-height:1.5;overflow-wrap:anywhere}.source .url{font-size:8pt;color:#8b97a3;margin-top:3px}h2{display:flex;align-items:flex-start;gap:8px;color:${color};border-bottom:1px solid #9bb4cf;padding-bottom:7px;margin:22px 0 11px;font-size:15pt;line-height:1.3;font-weight:600;break-after:avoid}.section-number{flex:none}.heading-copy{flex:1;min-width:0}.heading-pair{margin:0!important}.heading-copy .translation{margin-top:4px;padding:0;border:0;color:#6e829a;font-weight:400;font-size:10.1pt;line-height:1.3}h2 small{flex:none;font-weight:400;font-size:8pt;color:#91a0af;padding-top:5px}.bi-pair{margin:9px 0 13px;orphans:2;widows:2}.primary{line-height:${s.spacing==='relaxed'?1.75:1.55}}.translation{font-family:Cambria,Georgia,"SimSun",serif;font-size:.9em;font-weight:400;line-height:1.43;color:#596a7e;border-left:2px solid #dde5ed;padding-left:10px;margin:5px 0 0 1px}.panel{margin:13px 0 16px;border:1px solid var(--edge,#78a1c5);border-radius:5px;background:var(--pale,#f0f6fb);overflow:hidden;break-inside:auto;--head:#376f9f}.panel-title{padding:7px 12px;background:var(--head);color:white;font-weight:600;break-after:avoid;font-size:10.5pt;line-height:1.3}.panel-title .bi-pair{margin:0}.panel-title .primary{line-height:1.3}.panel-title .translation{color:#f1f5fa;font-size:8.6pt;border:0;padding:0;margin:3px 0 0;line-height:1.3}.panel-body{padding:9px 14px 10px}.panel-body>.bi-pair:first-child{margin-top:1px}.panel-body>.bi-pair:last-child{margin-bottom:1px}.panel-body .translation{border-left-color:#cbd8e4}.warning{--head:#923845;--edge:#c68792;--pale:#fcf1f3}.example{--head:#297e74;--edge:#83b3aa;--pale:#eef8f5}.algorithm{--head:#2c507b;--edge:#92a5bc;--pale:#f2f5f9}.intuition{--head:#a97929;--edge:#d3b77e;--pale:#fff8e9}.bi-list{padding-left:22px;margin:1px 0}.bi-list li{padding-left:3px;margin:9px 0 12px;break-inside:avoid}.bi-list .bi-pair{margin:0}.bi-list li::marker{color:#53687f;font-weight:600}.bi-list .translation{margin-top:4px}.equation{padding:5px 0;overflow-wrap:anywhere;break-inside:avoid}.katex-display{overflow-x:auto;margin:.7em 0}.footer{font-size:8pt;color:#8995a3;border-top:1px solid #dbe2e8;margin-top:24px;padding-top:10px}.footer .translation{font-size:8pt;border:0;padding:0;color:#97a1ad;margin-top:3px}@media screen{body{padding:28px;max-width:794px;margin:auto}}@media print{.bi-list li{break-inside:avoid}.heading-pair{break-inside:avoid}}
  .diagram-figure{margin:20px 0 24px;border:1px solid #dce5ed;border-radius:6px;padding:13px 14px;background:#fff;break-inside:avoid}@media print{.panel{break-inside:avoid}.diagram-figure{margin:12px 0;padding:10px 12px}.diagram-canvas svg{max-height:600px;width:auto}}.diagram-heading{font-size:10.5pt;color:#31577c;font-weight:600;margin-bottom:10px}.diagram-heading .bi-pair{margin:0}.diagram-heading .translation{border:0;padding:0;font-size:9pt;font-weight:400;margin-top:3px}.diagram-canvas svg{max-width:100%;height:auto;display:block;margin:0 auto}.diagram-figure figcaption{font-size:8.5pt;color:#697d91;line-height:1.4;margin-top:9px}.diagram-figure figcaption .bi-pair{margin:4px 0}.diagram-evidence{font-size:8pt;color:#8b98a6}.diagram-figure figcaption .translation{border:0;padding:0;font-size:8.2pt;color:#7b8da0}.closing-takeaways{break-inside:avoid}.key-term{font-weight:700;color:#244a73}.translation .key-term{color:#183d65;font-weight:700}.panel-title .key-term,.panel-title .translation .key-term{color:inherit}.heading-copy .translation{font-weight:500}
  </style></head><body><header><span>VIDEO SCRIBE</span><span>${esc(s.language==='en'?'Video Study Notes':'视频学习笔记')}</span></header><h1>${copy(n.title,'title-pair')}</h1><div class="subtitle">${copy(n.subtitle,'subtitle-pair')}</div><div class="metadata">${esc(n.meta?.uploader||'')}${n.meta?.id?' · '+esc(n.meta.id):''}</div><div class="source">${sourceLabel}：${esc(n.source)}${s.frames?`<br>${esc(label('补充使用六处抽样画面，不代表逐帧观看。','Includes six sampled frames, not a frame-by-frame review.')).replace(/\n/g,'<br>')}`:''}<div class="url">${esc(n.meta?.url||'')}</div></div>${heading(label('内容概览','Overview'),1)}${copy(n.overview)}${panel(label('学习目标','Learning Outcomes'),list(n.outcomes,true,true),'warning')}${sections}${heading(label('内容总结','Summary'),(n.sections||[]).length+2)}${list(n.summary,false)}<div class="closing-takeaways">${panel(label('关键要点','Key Takeaways'),list(n.takeaways,true,true,true),'warning')}</div></body></html>`;
}
async function wordBuffer(n){
  const s=n.settings||{},bilingual=s.language==='bilingual',color=/^#[a-f\d]{6}$/i.test(s.accent)?s.accent.slice(1):'285B94';
  const terms=collectEnglishTerms(n),diagrams=buildDiagrams(n);
  const size=Math.max(9,Math.min(14,Number(s.fontSize)||10.5)),equationImages=new Map(),diagramImages=new Map();
  const equations=(n.sections||[]).flatMap(x=>x.blocks||[]).filter(x=>x.type==='equation');
  if(equations.length||diagrams.length){
    const {chromium}=require('playwright-core'),browser=await chromium.launch(require('./environment.cjs').browserOptions());
    try{const page=await browser.newPage({viewport:{width:1000,height:600},deviceScaleFactor:2});await page.goto('http://127.0.0.1:'+(Number(process.env.BILINOTES_PORT)||49653)+'/blank');
      for(const eq of equations){await page.setContent(`<style>${cssFonts()}</style><div id="formula" style="display:inline-block;padding:6px;background:white;font-size:14px">${katex.renderToString(eq.text,{displayMode:true,throwOnError:false,trust:false})}</div>`);await page.evaluate(()=>document.fonts.ready);const el=page.locator('#formula'),box=await el.boundingBox(),width=Math.min(520,Math.round(box.width));equationImages.set(eq.text,{data:await el.screenshot(),width,height:Math.round(box.height*width/box.width)});}
      for(const d of diagrams){
        await page.setContent('<style>body{margin:0;background:white}#graph{display:inline-block;background:white}</style><div id="graph">'+d.svg+'</div>');
        await page.evaluate(()=>document.fonts.ready);const el=page.locator('#graph');const ratio=Math.min(1,620/d.width,650/d.height);
        diagramImages.set(d.index,{data:await el.screenshot(),width:Math.round(d.width*ratio),height:Math.round(d.height*ratio)});
      }
    }finally{await browser.close();}
  }
  const label=(zh,en)=>s.language==='en'?en:bilingual?zh+'\n'+en:zh;
  const font={ascii:s.font==='sans'?'Arial':'Cambria',eastAsia:s.font==='sans'?'Microsoft YaHei':'SimSun'};
  const textRun=(t,options={})=>new D.TextRun({text:t,font,size:Math.round(size*2),...options});
  const richRuns=(text,options={},auto=false)=>emphasisRuns(text,terms,auto).map(r=>textRun(r.text,{...options,bold:!!options.bold||r.bold,...(r.bold&&!['FFFFFF','E6EDF5'].includes(options.color)?{color:'244A73'}:{})}));
  function paragraphs(text,{prefix='',list=false,header=false,keepNext=false,heading=false,inPanel=false,caption=false}={}){
    return splitBilingual(text).flatMap((pair,i)=>{
      const a=new D.Paragraph({children:richRuns((i===0?prefix:'')+pair.primary,{bold:header||heading,color:header?'FFFFFF':heading?color:'223044',size:heading?30:caption?18:Math.round(size*2)},!header&&!heading&&!han(pair.primary)),keepNext:inPanel&&!header&&!keepNext?false:!!pair.translation||keepNext,indent:list?{left:280,hanging:i===0?280:0,right:30}:{left:header?0:30,right:30},spacing:{before:i?50:0,after:pair.translation?45:caption?70:120,line:heading?300:caption?235:s.spacing==='relaxed'?340:290},...(heading?{heading:D.HeadingLevel.HEADING_1}:{}),...(!pair.translation&&heading?{border:{bottom:{color,style:D.BorderStyle.SINGLE,size:4}}}:{})});
      const out=[a];
      if(pair.translation)out.push(new D.Paragraph({children:richRuns(pair.translation,{size:heading?21:header?18:caption?17:Math.round((size-1)*2),color:header?'E6EDF5':heading?'71849B':'596A7E'},!header&&!heading),keepNext,indent:{left:header?0:list?300:150,right:40},keepLines:caption,spacing:{after:heading?120:caption?90:155,line:caption?235:s.spacing==='relaxed'?310:265},...(heading?{border:{bottom:{color,style:D.BorderStyle.SINGLE,size:4}}}:{})}));
      return out;
    });
  }
  const heading=(text,number)=>paragraphs(String(text).replace(/^\s*\d+(?:\.\d+)*[.、\s]+/,''),{prefix:number+' ',heading:true,keepNext:true});
  const colors={definition:['376F9F','F0F6FB'],example:['297E74','EEF8F5'],warning:['923845','FCF1F3'],intuition:['A97929','FFF8E9'],algorithm:['2C507B','F2F5F9']};
  function list(items,ordered=true,grouped=false,together=false){const groups=(items||[]).map((t,i)=>paragraphs(t,{prefix:ordered?`${i+1}. `:'• ',list:true,inPanel:grouped,keepNext:together&&i<items.length-1}));return grouped?groups:groups.flat();}
  function panel(title,groups,type){
    const [dark,light]=colors[type]||colors.definition;
    return new D.Table({width:{size:100,type:D.WidthType.PERCENTAGE},margins:{top:90,bottom:90,left:180,right:180},borders:{top:{style:D.BorderStyle.SINGLE,color:dark,size:4},bottom:{style:D.BorderStyle.SINGLE,color:dark,size:4},left:{style:D.BorderStyle.SINGLE,color:dark,size:4},right:{style:D.BorderStyle.SINGLE,color:dark,size:4},insideHorizontal:{style:D.BorderStyle.NONE},insideVertical:{style:D.BorderStyle.NONE}},rows:[new D.TableRow({tableHeader:true,cantSplit:true,children:[new D.TableCell({shading:{fill:dark},children:paragraphs(title,{header:true,keepNext:true})})]}),...groups.map(children=>new D.TableRow({cantSplit:true,children:[new D.TableCell({shading:{fill:light},children})]}))]});
  }

  const titleParts=splitBilingual(n.title),children=[];
  for(const part of titleParts){children.push(new D.Paragraph({alignment:D.AlignmentType.CENTER,children:richRuns(part.primary,{size:48,color:'203F73',bold:true}),keepNext:true,spacing:{before:200,after:100,line:340}}));if(part.translation)children.push(new D.Paragraph({alignment:D.AlignmentType.CENTER,children:richRuns(part.translation,{size:25,color:'607A98'}),keepNext:true,spacing:{after:100,line:280}}));}
  for(const p of splitBilingual(n.subtitle)){children.push(new D.Paragraph({alignment:D.AlignmentType.CENTER,children:richRuns(p.primary,{size:25,color}),keepNext:!!p.translation,spacing:{after:70}}));if(p.translation)children.push(new D.Paragraph({alignment:D.AlignmentType.CENTER,children:richRuns(p.translation,{size:20,color:'71849B'}),spacing:{after:100}}));}
  children.push(...paragraphs(`${n.meta?.uploader||''} ${n.meta?.url||''}`),...paragraphs(`${s.language==='en'?'Source':'资料来源 / Source'}：${n.source||''}`),...heading(label('内容概览','Overview'),1),...paragraphs(n.overview),panel(label('学习目标','Learning Outcomes'),list(n.outcomes,true,true),'warning'));
  for(const [i,sec] of (n.sections||[]).entries()){
    children.push(...heading(sec.heading,i+2));if(s.timestamps&&sec.timestamp)children.push(...paragraphs(sec.timestamp));
    for(const b of sec.blocks||[]){
      if(b.type==='paragraph')children.push(...paragraphs(b.text));
      else if(b.type==='equation'){const image=equationImages.get(b.text);children.push(new D.Paragraph({alignment:D.AlignmentType.CENTER,children:[new D.ImageRun({type:'png',data:image.data,transformation:{width:image.width,height:image.height}})],spacing:{before:80,after:100}}));}
      else children.push(panel(b.title||b.type,splitBilingual(b.text).map(pair=>paragraphs(pair.primary+(pair.translation?'\n'+pair.translation:''),{inPanel:true})),b.type));
    }
    for(const d of diagrams.filter(d=>d.section_index===i)){
      const image=diagramImages.get(d.index);
      children.push(...paragraphs(diagramTitle(d,s.language),{header:false,keepNext:true}),new D.Paragraph({alignment:D.AlignmentType.CENTER,keepNext:true,children:[new D.ImageRun({type:'png',data:image.data,transformation:{width:image.width,height:image.height},altText:{title:d.title,description:d.caption,name:'Diagram '+(d.index+1)}})],spacing:{before:80,after:100}}),...paragraphs(d.caption,{caption:true}),...paragraphs(d.evidence,{caption:true}));
    }
  }
  children.push(...heading(label('内容总结','Summary'),(n.sections||[]).length+2),...list(n.summary,false),panel(label('关键要点','Key Takeaways'),list(n.takeaways,true,true,true),'warning'));
  const flow=[];for(const item of children){flow.push(item);if(item instanceof D.Table)flow.push(new D.Paragraph({children:[],keepNext:false,spacing:{before:0,after:60,line:60}}));}
  return D.Packer.toBuffer(new D.Document({styles:{default:{document:{run:{font:'Cambria',size:Math.round(size*2)}}}},sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:1040,bottom:1040,left:1077,right:1077}}},headers:{default:new D.Header({children:[new D.Paragraph({children:[textRun('VIDEO SCRIBE',{size:17,color:'7B8794'})],border:{bottom:{color:'AAB7C4',style:D.BorderStyle.SINGLE,size:3}}})]})},footers:{default:new D.Footer({children:[new D.Paragraph({alignment:D.AlignmentType.CENTER,children:[new D.TextRun({children:[D.PageNumber.CURRENT],size:18,color:'7B8794'})]})]})},children:flow}]}));
}
module.exports={splitBilingual,noteHTML,wordBuffer};
