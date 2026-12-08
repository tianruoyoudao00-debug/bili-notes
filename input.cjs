(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.BiliNotesInput=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  function normalize(input){
    const s=String(input||'').trim();
    const youtube=s.match(/(?:^|[^A-Za-z0-9.-])((?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\/[^\s<>"'，。]+)/i);
    if(youtube){
      const value=/^https?:\/\//i.test(youtube[1])?youtube[1]:'https://'+youtube[1];
      const u=new URL(value),host=u.hostname.toLowerCase();let id='';
      if(['youtu.be','www.youtu.be'].includes(host))id=u.pathname.split('/')[1]||'';
      else if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com'].includes(host)){
        if(u.pathname==='/watch')id=u.searchParams.get('v')||'';
        else {const m=u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/);if(m)id=m[1];}
      }
      if(!/^[A-Za-z0-9_-]{11}$/.test(id))throw Error('请输入单个 YouTube 视频链接，暂不处理频道或整个播放列表。');
      return {platform:'youtube',kind:'youtube',id,url:'https://www.youtube.com/watch?v='+id,page:1};
    }
    let m=s.match(/(?:https?:\/\/)?b23\.tv\/[A-Za-z0-9]+/);
    if(m)return {platform:'bilibili',kind:'bili-short',url:'https://'+m[0].replace(/^https?:\/\//,''),page:1};
    m=s.match(/(?:^|[^a-zA-Z0-9])(BV[0-9A-Za-z]{10})(?![0-9A-Za-z])/);
    const av=s.match(/(?:^|\/)av(\d+)(?!\d)/i);
    if(!m&&!av)throw Error('请输入有效的 BV 号、B站或 YouTube 视频链接。');
    const shared=s.match(/https?:\/\/(?:www\.|m\.)?bilibili\.com\/video\/[^\s<>"，。]+/i);let page=1;
    try{page=Math.max(1,Math.min(1000,Math.floor(Number(new URL(shared?shared[0]:s).searchParams.get('p'))||1)));}catch{}
    const id=m?m[1]:'av'+av[1];
    return {platform:'bilibili',kind:shared?'bili-link':m?'bv':'av',id,url:`https://www.bilibili.com/video/${id}?p=${page}`,page};
  }
  return {normalize};
});
