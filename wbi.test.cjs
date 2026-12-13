const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {MIXIN_KEY_ENC_TAB,md5,keyFromUrl,mixinKey,stripForbidden,encodeParams,sign}=require('./wbi.cjs');

// 线上实测过的 key 对（2026-12-13 抓取 nav 接口），签名结果可离线复现。
const IMG='7cd084941338484aae1ad9425b84077c';
const SUB='4932caff0ff746eab6f01bf08b70ac45';
const MIXIN='ea1db124af3c7062474693fa704f4ff8';

test('重排表是 64 位且包含 0-63 的每个下标',()=>{
  assert.equal(MIXIN_KEY_ENC_TAB.length,64);
  assert.deepEqual([...MIXIN_KEY_ENC_TAB].sort((a,b)=>a-b),Array.from({length:64},(_,i)=>i));
});

test('img_key / sub_key 从 nav 图片地址中提取，拼成的 mixinKey 与线上一致',()=>{
  const imgUrl='https://i0.hdslb.com/bfs/wbi/'+IMG+'.png';
  const subUrl='https://i0.hdslb.com/bfs/wbi/'+SUB+'.png';
  assert.equal(keyFromUrl(imgUrl),IMG);
  assert.equal(keyFromUrl(subUrl),SUB);
  assert.equal(keyFromUrl('https://i0.hdslb.com/bfs/wbi/'+IMG+'.png?x=1'),IMG);
  assert.equal(keyFromUrl('https://i0.hdslb.com/bfs/wbi/short.png'),'');
  assert.equal(mixinKey(IMG,SUB),MIXIN);
  assert.equal(mixinKey(IMG,SUB).length,32);
});

test('key 长度不足时拒绝签名，避免悄悄算出错误 w_rid',()=>{
  assert.throws(()=>mixinKey('abc','def'),/不完整/);
  assert.throws(()=>sign({a:1},'not-a-key'),/32 位十六进制/);
});

test('参数按键名排序并剔除 !\'()* —— 与官方实现一致',()=>{
  assert.equal(stripForbidden("a!b'c(d)e*f"),'abcdef');
  const query=encodeParams({ps:30,mid:946974,order:'pubdate',pn:1});
  assert.equal(query,'mid=946974&order=pubdate&pn=1&ps=30');
  // encodeURIComponent 不会转义 !'()*，所以必须先去字符再编码
  assert.equal(encodeParams({keyword:"x!'()*y z"}),'keyword=xy%20z');
  assert.equal(encodeParams({a:undefined,b:null,c:'ok'}),'c=ok');
  // 已存在的 w_rid 不参与重算，否则重复签名会自我污染
  assert.equal(encodeParams({a:1,w_rid:'deadbeef'}),'a=1');
});

test('wts 注入 query，w_rid 是 md5(query + mixinKey)',()=>{
  const params={mid:946974,ps:30,pn:1,order:'pubdate'};
  const signed=sign(params,MIXIN,{wts:1700000000});
  assert.equal(signed.wts,1700000000);
  assert.equal(signed.query,'mid=946974&order=pubdate&pn=1&ps=30&wts=1700000000');
  const expected=crypto.createHash('md5').update(signed.query+MIXIN).digest('hex');
  assert.equal(signed.w_rid,expected);
  assert.equal(signed.w_rid.length,32);
  assert.ok(/^[0-9a-f]{32}$/.test(signed.w_rid));
  // 真正发出去的查询串必须包含 w_rid，否则签名等于没做
  assert.equal(signed.signed,signed.query+'&w_rid='+expected);
});

test('同一参数同一 wts 结果稳定，任一参数变化都会改变签名',()=>{
  const base=sign({mid:1,ps:5,pn:1},MIXIN,{wts:1700000000});
  const again=sign({mid:1,ps:5,pn:1},MIXIN,{wts:1700000000});
  assert.equal(base.w_rid,again.w_rid);
  const differentPage=sign({mid:1,ps:5,pn:2},MIXIN,{wts:1700000000});
  const laterSecond=sign({mid:1,ps:5,pn:1},MIXIN,{wts:1700000001});
  assert.notEqual(base.w_rid,differentPage.w_rid);
  assert.notEqual(base.w_rid,laterSecond.w_rid);
  // 参数顺序不影响结果（对象键顺序不同也应得到同一签名）
  assert.equal(sign({pn:1,mid:1,ps:5},MIXIN,{wts:1700000000}).w_rid,base.w_rid);
});

test('md5 输出标准小写十六进制',()=>{
  assert.equal(md5('abc'),'900150983cd24fb0d6963f7d28e17f72');
});
