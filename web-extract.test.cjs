const {test}=require('node:test');
const assert=require('node:assert/strict');
const X=require('./web-extract.cjs');

const PAGE=`<!doctype html><html><head>
<meta charset="utf-8"><title>演示文章 - 某站</title>
<meta property="og:title" content="演示文章"><meta name="description" content="描述文字">
<meta name="author" content="作者甲"><meta property="article:published_time" content="2026-01-02T03:04:05Z">
</head><body>
<nav class="site-nav"><a href="/">首页</a></nav>
<main id="main-content">
<div class="page-info"><span>作者</span>约 1200 字</div>
<h1>演示文章</h1>
<h2 id="x"><a class="header-anchor" href="#x"><span>第一节 要点</span></a></h2>
<p>正文含 &amp; 符号与实体 &#x4e2d; 文。</p>
<ul><li>条目一</li><li>条目二</li></ul>
<pre class="shiki"><code class="language-js">const a = 1 &lt; 2;
console.log(a);</code></pre>
<blockquote>引用内容</blockquote>
<table><tr><th>列A</th><th>列B</th></tr><tr><td>1</td><td>2</td></tr></table>
<p>行内 <code>npm i</code> 与 <strong>重点</strong> 和 <em>强调</em>。</p>
<img src="/a.png" alt="示意图">
</main>
<footer>版权</footer>
</body></html>`;

test('实体解码与字符集嗅探',()=>{
  assert.equal(X.decodeEntities('a &amp; b &lt;c&gt; &#x4e2d; &#20013; &nbsp;'),'a & b <c> 中 中  ');
  assert.equal(X.pickCharset(Buffer.from('<meta charset="gbk">'),'text/html'),'gbk');
  assert.equal(X.pickCharset(Buffer.from('<html>'),'text/html; charset=UTF-8'),'utf-8');
  assert.equal(X.pickCharset(Buffer.from('<html>'),'text/html'),'utf-8');
});

test('标题与元数据：优先 og:title，去掉站点后缀',()=>{
  assert.equal(X.extractTitle(PAGE),'演示文章');
  assert.equal(X.extractTitle('<title>只有标题 - 站点名</title>'),'只有标题');
  const meta=X.extractMeta(PAGE);
  assert.equal(meta.description,'描述文字');
  assert.equal(meta.author,'作者甲');
  assert.equal(meta.publishedAt,'2026-01-02T03:04:05Z');
});

test('JSON-LD 兜底作者与发布时间',()=>{
  const html=`<html><head><script type="application/ld+json">{"datePublished":"2025-05-06","author":{"name":"张三"},"publisher":{"name":"某博客"}}</script></head><body><main>${'正文'.repeat(400)}</main></body></html>`;
  const meta=X.extractMeta(html);
  assert.equal(meta.author,'张三');
  assert.equal(meta.publishedAt,'2025-05-06');
  assert.equal(meta.siteName,'某博客');
});

test('正文容器优先 main，并去掉导航与装饰块',()=>{
  const main=X.extractMain(PAGE);
  assert.ok(!main.includes('首页'),'导航应被移除');
  assert.ok(!main.includes('约 1200 字'),'作者/字数条应被移除');
  assert.ok(main.includes('正文含'));
});

test('HTML → Markdown：标题锚点保留文字、列表、代码、引用、表格、行内样式',()=>{
  const text=X.htmlToMarkdown(X.extractMain(PAGE));
  assert.match(text,/^# 演示文章$/m);
  assert.match(text,/^## 第一节 要点$/m);
  assert.ok(!text.includes('##\n'),'标题不应变成空标题');
  assert.match(text,/- 条目一/);
  assert.match(text,/```js\nconst a = 1 < 2;\nconsole\.log\(a\);\n```/);
  assert.match(text,/> 引用内容/);
  assert.match(text,/\| 列A \| 列B \|/);
  assert.match(text,/\| --- \| --- \|/);
  assert.match(text,/`npm i`/);
  assert.match(text,/\*\*重点\*\*/);
  assert.match(text,/\*强调\*/);
  assert.match(text,/（图：示意图）/);
  assert.match(text,/正文含 & 符号与实体 中 文。/);
});

test('extractReadable 汇总标题、小节数、代码块数与字符数',()=>{
  const page=X.extractReadable(PAGE,{url:'https://example.com/a'});
  assert.equal(page.title,'演示文章');
  assert.equal(page.url,'https://example.com/a');
  assert.ok(page.headings.includes('第一节 要点'));
  assert.equal(page.codeBlocks,1);
  assert.ok(page.chars>50);
});
