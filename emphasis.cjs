// Conservative term highlighting for saved notes, plus explicit model **emphasis**.
// Formatting only: returned text is always the original text with balanced ** removed.
const han=s=>/[\u3400-\u9fff]/.test(s);
const stop=new Set('a an the this that these those first second third step steps summary definition learning outcomes english source video key takeaways worked example concept problem note conclusion overview'.split(' '));
const canonical=s=>s.toLowerCase().replace(/[‐‑‒–—]/g,'-').replace(/\s+/g,' ').trim();
function collectEnglishTerms(note){
  const found=new Map(),bodies=[];
  function add(raw,weight=1){
    const text=String(raw).replace(/\*\*/g,'').trim().replace(/^[():;,\s]+|[():;,\s]+$/g,'');
    if(text.length<2||text.length>70||han(text)||!/[A-Za-z]/.test(text)||/https?:|www\./i.test(text))return;
    const words=text.match(/[A-Za-z0-9]+/g)||[];
    if(words.length>7||words.every(w=>stop.has(w.toLowerCase())))return;
    const key=canonical(text),old=found.get(key);if(!old||weight>old.weight)found.set(key,{text,weight});
  }
  function visit(value,title=false){
    const text=String(value||'');bodies.push(text);
    for(const m of text.matchAll(/\*\*([^*\n]+)\*\*/g))add(m[1],12);
    if(title){
      for(const line of text.split(/\n|\s+\/\s+/)){
        if(han(line))continue;add(line,7);
        for(const part of line.split(/\s+(?:and|or|of|for|with|versus)\s+/i))if((part.match(/[A-Za-z]+/g)||[]).length>=2)add(part,6);
      }
    }
    // English terms explicitly embedded in Chinese are reliable candidates.
    for(const line of text.split(/\n|\s+\/\s+/)){
      if(!han(line))continue;
      for(const m of line.matchAll(/\b[A-Za-z][A-Za-z0-9]*(?:(?:[-‐‑‒–—][A-Za-z0-9]+)|(?:[ \t]+[A-Za-z][A-Za-z0-9.-]*)){0,5}/g))add(m[0].replace(/[.]+$/,''),4);
    }
  }
  visit(note.title,true);visit(note.subtitle,true);visit(note.overview);
  for(const sec of note.sections||[]){visit(sec.heading,true);for(const block of sec.blocks||[]){if(block.type==='equation')continue;visit(block.title,true);visit(block.text);}}
  for(const x of [...(note.outcomes||[]),...(note.summary||[]),...(note.takeaways||[])])visit(x);
  for(const d of note.diagrams||[]){visit(d.title,true);for(const node of d.nodes||[])visit(node.label,true);}
  for(const m of bodies.join('\n').matchAll(/\b[A-Z][A-Z0-9]{1,7}\b/g))add(m[0],2);
  return [...found.values()].sort((a,b)=>b.weight-a.weight||b.text.length-a.text.length).slice(0,220);
}
function emphasisRuns(value,terms=[],auto=false){
  const text=String(value??''),explicit=[...text.matchAll(/\*\*([^*\n]+)\*\*/g)];
  if(explicit.length){
    const runs=[];let pos=0;
    for(const m of explicit){if(m.index>pos)runs.push({text:text.slice(pos,m.index),bold:false});
      // A whole paragraph in bold defeats scanning. Keep the text without that emphasis.
      const words=m[1].match(/[A-Za-z]+/g)||[];
      const bold=m[1].length<=100&&words.length<=10;
      runs.push({text:m[1],bold});pos=m.index+m[0].length;
    }
    if(pos<text.length)runs.push({text:text.slice(pos),bold:false});return runs;
  }
  if(!auto||!terms.length||!/[A-Za-z]/.test(text))return [{text,bold:false}];
  const candidates=[],seen=new Set();
  for(const term of terms){
    const phrase=term.text||term;
    const escaped=phrase.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+').replace(/[-‐‑‒–—]/g,'[-‐‑‒–—]');
    let re;try{re=new RegExp(escaped,'gi');}catch{continue;}
    for(const m of text.matchAll(re)){
      const before=text[m.index-1]||'',after=text[m.index+m[0].length]||'';
      if(/[A-Za-z0-9_-]/.test(before)||/[A-Za-z0-9_-]/.test(after))continue;
      const key=canonical(phrase);if(seen.has(key))break;seen.add(key);
      candidates.push({start:m.index,end:m.index+m[0].length,key,score:(term.weight||1)*2+Math.min(24,m[0].length)+(m[0].includes(' ')?4:0)});break;
    }
  }
  let enumeration=false;
  const listed=text.match(/:\s*([^.!?\n]+)/);
  if(listed){
    const names=listed[1].split(/[,;]/).map(x=>canonical(x.replace(/^\s*and\s+/i,'').trim()));
    const members=candidates.filter(c=>names.includes(c.key));
    if(members.length>=3){enumeration=true;for(const c of members)c.score+=70;}
  }
  const wordCount=(text.match(/[A-Za-z]+/g)||[]).length,limit=enumeration?Math.min(6,candidates.length):wordCount>110?6:wordCount>45?4:2;
  const budget=Math.max(28,Math.floor(text.length*(enumeration ? 0.6 : 0.3)));let total=0;const chosen=[];
  for(const c of candidates.sort((a,b)=>b.score-a.score||a.start-b.start)){
    if(chosen.length>=limit)break;
    if(total+c.end-c.start>budget||chosen.some(x=>x.start<c.end&&c.start<x.end))continue;
    chosen.push(c);total+=c.end-c.start;
  }
  chosen.sort((a,b)=>a.start-b.start);let cursor=0;const runs=[];
  for(const c of chosen){if(c.start>cursor)runs.push({text:text.slice(cursor,c.start),bold:false});runs.push({text:text.slice(c.start,c.end),bold:true});cursor=c.end;}
  if(cursor<text.length)runs.push({text:text.slice(cursor),bold:false});return runs.length?runs:[{text,bold:false}];
}
module.exports={collectEnglishTerms,emphasisRuns};
