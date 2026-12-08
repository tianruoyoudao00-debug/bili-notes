const {test}=require('node:test');const assert=require('node:assert/strict');const C=require('./core.cjs');
test('YouTube 常见链接自动识别且只选一个视频',()=>{
 for(const input of ['https://www.youtube.com/watch?v=jNQXAC9IVRw&list=PLdemo','https://youtu.be/jNQXAC9IVRw?si=abc','https://m.youtube.com/watch?v=jNQXAC9IVRw','https://www.youtube.com/shorts/jNQXAC9IVRw','https://www.youtube.com/embed/jNQXAC9IVRw','分享 https://www.youtube.com/live/jNQXAC9IVRw 看这里','youtube.com/watch?v=jNQXAC9IVRw']){
  const t=C.normalize(input);assert.equal(t.platform,'youtube');assert.equal(t.id,'jNQXAC9IVRw');assert.equal(t.url,'https://www.youtube.com/watch?v=jNQXAC9IVRw');
 }
 assert.throws(()=>C.normalize('https://www.youtube.com/playlist?list=PLdemo'));
 assert.throws(()=>C.normalize('https://www.youtube.com/watch?v=invalid'));
 assert.throws(()=>C.normalize('https://www.youtube.com.evil.test/watch?v=jNQXAC9IVRw'));
});
test('解析 YouTube JSON3、人类字幕 VTT 和 B站字幕',()=>{
 const yt=C.parseSubtitles(JSON.stringify({events:[{tStartMs:1500,segs:[{utf8:'Hello '},{utf8:'world'}]},{tStartMs:5000,segs:[{utf8:'Second sentence'}]}]}));assert.match(yt,/\[2s\] Hello world/);assert.match(yt,/\[5s\] Second sentence/);
 const vtt=C.parseSubtitles('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<b>Hello</b> &amp; world\n\n');assert.equal(vtt,'[1s] Hello & world');
 assert.equal(C.parseSubtitles(JSON.stringify({body:[{from:2,content:'中文内容'}]})),'[2s] 中文内容');
});
test('YouTube 优先使用人工字幕，正确注明字幕来源',async()=>{const original=global.fetch,calls=[];try{
 global.fetch=async url=>{calls.push(String(url));return Response.json({events:[{tStartMs:0,segs:[{utf8:'This is a sufficiently long human-created caption used for testing.'}]}]});};
 const t=await C.obtainTranscript({target:{platform:'youtube'},info:{subtitles:{en:[{ext:'json3',url:'https://captions.test/human'}]},automatic_captions:{zh:[{ext:'json3',url:'https://captions.test/auto'}]}}},'',{},'',()=>{});
 assert.match(t.source,/YouTube字幕 en/);assert.deepEqual(calls,['https://captions.test/human']);
}finally{global.fetch=original;}});
test('双语要求覆盖标题、正文、总结；YouTube 提供 Node 运行时且禁止播放列表',()=>{
 const prompt=C.promptFor({platform:'youtube'},{text:'source',source:'字幕'},{language:'bilingual'});for(const text of ['中英双语','每个中文段落','章节标题','总结','要点'])assert.ok(prompt.includes(text));
 const args=C.downloaderArgs();assert.ok(args.includes('--no-playlist'));assert.ok(args.includes('node:'+process.execPath));
});
