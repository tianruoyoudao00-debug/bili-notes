const dagre=require('@dagrejs/dagre');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const han=s=>/[\u3400-\u9fff]/.test(s);
function validateDiagram(d,sectionCount){
  if(!d||!['architecture','flowchart'].includes(d.kind))throw Error('图示类型无效');
  if(!Number.isInteger(d.section_index)||d.section_index<0||d.section_index>=sectionCount)throw Error('图示章节无效');
  if(!String(d.evidence||'').trim())throw Error('图示需要资料依据');
  if(!Array.isArray(d.nodes)||d.nodes.length<2||d.nodes.length>6||!Array.isArray(d.edges)||d.edges.length<1||d.edges.length>8)throw Error('图示应包含 2–6 个节点、1–8 条连线');
  const ids=new Set();
  for(const node of d.nodes){
    if(!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(node.id)||ids.has(node.id))throw Error('图示节点编号无效或重复');
    if(!String(node.label||'').trim()||node.label.length>90||!['process','decision','input','output'].includes(node.type))throw Error('图示节点标签或形状无效');
    ids.add(node.id);
  }
  for(const edge of d.edges)if(!ids.has(edge.from)||!ids.has(edge.to)||String(edge.label||'').length>60)throw Error('图示连线指向不存在的节点或标签过长');
  return d;
}
function wrap(text,units=21){
  const out=[];for(const original of String(text).replace(/\*\*/g,'').split(/\r?\n/)){
    let line='',width=0;
    for(const ch of original.trim()){
      const w=han(ch)?1:(/[A-ZMW@]/.test(ch) ? 0.7 : 0.53);
      if(width+w>units&&line){const at=line.lastIndexOf(' ');if(at>line.length*.45){out.push(line.slice(0,at));line=line.slice(at+1);width=[...line].reduce((n,c)=>n+(han(c)?1:.55),0);}else{out.push(line);line='';width=0;}}
      line+=ch;width+=w;
    }
    if(line.trim())out.push(line.trim());
  }return out;
}
function diagramSVG(d,index=0){
  function layout(direction){
    const g=new dagre.graphlib.Graph({multigraph:true});g.setGraph({rankdir:direction,ranksep:44,nodesep:30,edgesep:18,marginx:22,marginy:20});g.setDefaultEdgeLabel(()=>({}));
    for(const n of d.nodes){const lines=wrap(n.label,n.type==='decision'?17:21);g.setNode(n.id,{...n,lines,width:n.type==='decision'?238:208,height:n.type==='decision'?Math.max(108,lines.length*24+34):Math.max(66,lines.length*19+26)});}
    d.edges.forEach((e,i)=>{const lines=wrap(e.label,13);g.setEdge(e.from,e.to,{...e,lines,width:lines.length?Math.max(...lines.map(s=>[...s].reduce((n,c)=>n+(han(c)?11:6),0)))+12:0,height:lines.length?lines.length*15+6:0,labelpos:'c'},String(i));});dagre.layout(g);return g;
  }
  let g=layout(d.kind==='architecture'&&d.nodes.length<=3?'LR':'TB');if(g.graph().width>820)g=layout('TB');
  const width=Math.ceil(g.graph().width),height=Math.ceil(g.graph().height),marker='arrow-'+index;
  function diamondPoint(n,p){const dx=p.x-n.x,dy=p.y-n.y,t=1/(Math.abs(dx)/(n.width/2)+Math.abs(dy)/(n.height/2));return {x:n.x+dx*t,y:n.y+dy*t};}
  const connections=g.edges().map(key=>{
    const edge=g.edge(key),points=edge.points.map(p=>({...p})),a=g.node(key.v),b=g.node(key.w);
    if(a.type==='decision'&&points.length>1)points[0]=diamondPoint(a,points[1]);if(b.type==='decision'&&points.length>1)points[points.length-1]=diamondPoint(b,points[points.length-2]);
    const p=points.map((q,i)=>`${i?'L':'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(' ');
    return `<path d="${p}" fill="none" stroke="#788ba0" stroke-width="1.5" stroke-linejoin="round" marker-end="url(#${marker})"/>${edge.lines.length?`<rect x="${edge.x-edge.width/2}" y="${edge.y-edge.height/2}" width="${edge.width}" height="${edge.height}" rx="3" fill="white"/><text x="${edge.x}" y="${edge.y-(edge.lines.length-1)*7.5+4}" text-anchor="middle" fill="#66788b" font-size="11.5">${edge.lines.map((t,i)=>`<tspan x="${edge.x}" dy="${i?15:0}">${esc(t)}</tspan>`).join('')}</text>`:''}`;
  }).join('');
  const nodes=g.nodes().map(id=>{
    const n=g.node(id),x=n.x-n.width/2,y=n.y-n.height/2,fill=n.type==='decision'?'#fff6e4':['input','output'].includes(n.type)?'#eef7f4':'#eff4fa',stroke=n.type==='decision'?'#c29a50':['input','output'].includes(n.type)?'#78a99b':'#8ba6c2';
    const shape=n.type==='decision'?`<polygon points="${n.x},${y} ${x+n.width},${n.y} ${n.x},${y+n.height} ${x},${n.y}" fill="${fill}" stroke="${stroke}"/>`:`<rect x="${x}" y="${y}" width="${n.width}" height="${n.height}" rx="${['input','output'].includes(n.type)?20:7}" fill="${fill}" stroke="${stroke}"/>`;
    const hasChinese=han(n.label);return `<g>${shape}<text x="${n.x}" y="${n.y-(n.lines.length-1)*9.5+5}" text-anchor="middle">${n.lines.map((t,i)=>`<tspan x="${n.x}" dy="${i?19:0}" font-size="${hasChinese&&!han(t)?12.5:14.5}" font-weight="${hasChinese&&!han(t)?400:500}" fill="${hasChinese&&!han(t)?'#63758a':'#284864'}">${esc(t)}</tspan>`).join('')}</text></g>`;
  }).join('');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(d.title)}"><title>${esc(d.title)}</title><desc>${esc(d.caption)}</desc><defs><marker id="${marker}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10Z" fill="#788ba0"/></marker></defs><g font-family="Segoe UI,Microsoft YaHei,Arial,sans-serif">${connections}${nodes}</g></svg>`;
  return {svg,width,height};
}
function buildDiagrams(note){
  if(note.settings?.diagrams===false)return [];
  const result=[];
  for(const [index,d] of (Array.isArray(note.diagrams)?note.diagrams:[]).slice(0,2).entries()){
    try{validateDiagram(d,(note.sections||[]).length);result.push({...d,index,...diagramSVG(d,index)});}catch{/* Keep valid written notes readable when a saved diagram is malformed. */}
  }return result;
}
module.exports={validateDiagram,diagramSVG,buildDiagrams,wrap};
