'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { execFile } = require('node:child_process');
const zlib = require('node:zlib');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '..', 'skills', 'check-spec', 'scripts', 'fetch-docs.cjs');
const { isPrivateAddress, stripEmbeddedImages, extractSections, htmlToMarkdown, extractLinks, slugForUrl, normalizeUrl, parseArgs } = require(SCRIPT);

const page = (body, head = '') => `<!doctype html><html><head><title>T</title>${head}</head><body>
<nav><a href="/docs/a">A</a><a href="/docs/b">B</a><a href="/blog/x">Blog</a></nav>${body}
<footer>© footer</footer><script>window.x=1</script></body></html>`;

const ROUTES = {
  '/docs/a': ['text/html', page('<main><h1>Trang A</h1><p>Lỗi: <code>&lt;E001&gt;</code> Email không hợp lệ</p></main>')],
  '/docs/b': ['text/html', page('<main><h2>Trang B</h2><p>Nội dung B đủ dài.</p></main>')],
  '/docs/md': ['text/markdown; charset=utf-8', '# Gốc markdown\n\nGiữ nguyên **văn bản**.\n'],
  '/docs/spec': ['text/markdown; charset=utf-8', [
    '# Tài liệu', 'Mở đầu', '## 1. Đăng nhập', 'Nhập email.', '### 1.1 Lỗi', 'Sai mật khẩu', '',
    '![][image1]', '## 2. Thanh toán', 'Trả tiền.', '[image1]: <data:image/png;base64,AAAA>', ''].join('\n')],
  '/docs/alt': ['text/html', page('<main><p>bản html</p></main>', '<link rel="alternate" type="text/markdown" href="/docs/md">')],
  '/docs/spa': ['text/html', '<html><body><div id="root"></div><script src="/app.js"></script></body></html>'],
  '/blog/x': ['text/html', page('<main><p>blog</p></main>')],
  '/docs/evil': ['text/html', '<html><head><title>[x](./keep.md) <!-- files: ["keep.md"] --></title></head><body><main><p>Trang có tiêu đề độc hại.</p></main></body></html>'],
};
// Redirect và link alternate trỏ sang origin khác: `localhost` khác origin với 127.0.0.1 nhưng là địa chỉ nội bộ.
const DYNAMIC = {
  '/docs/to-a': () => [302, { location: '/docs/a' }, ''],
  '/docs/to-mapped': () => [302, { location: `http://[::ffff:7f00:1]:${server.address().port}/docs/a` }, ''],
  '/docs/gzip': () => [200, { 'content-type': 'text/markdown', 'content-encoding': 'gzip' }, zlib.gzipSync('# Nén gzip\n')],
  '/docs/to-internal': () => [302, { location: `http://localhost:${server.address().port}/docs/a` }, ''],
  '/docs/alt-internal': () => [200, { 'content-type': 'text/html' },
    page('<main><p>bản html của trang alternate</p></main>', `<link rel="alternate" type="text/markdown" href="http://localhost:${server.address().port}/docs/md">`)],
};

let server;
let base;

before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/docs/drip') {
      // Nhỏ giọt từng byte: kết nối không bao giờ im lặng đủ lâu để dính timeout kiểu idle.
      res.writeHead(200, { 'content-type': 'text/markdown' });
      const timer = setInterval(() => res.write('a'), 50);
      return res.on('close', () => clearInterval(timer));
    }
    if (req.url === '/docs/cut') {
      res.writeHead(200, { 'content-type': 'text/markdown', 'content-length': '1000' });
      res.write('# Mới được một nửa');
      return setTimeout(() => res.socket.destroy(), 50);
    }
    if (DYNAMIC[req.url]) {
      const [status, headers, body] = DYNAMIC[req.url]();
      return res.writeHead(status, headers).end(body);
    }
    const route = ROUTES[req.url];
    if (!route) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': route[0] }).end(route[1]);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

function tmpOut() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fd-')), 'out');
}

function run(args, env = {}) {
  return new Promise((resolve) => {
    execFile('node', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, ...env } }, (err, stdout, stderr) => {
      resolve({ code: err ? err.code : 0, stdout, stderr });
    });
  });
}

test('htmlToMarkdown: lấy main, bỏ nav/footer/script, giữ heading, code, link, bảng', () => {
  const html = page(`<main><h1>Tiêu  đề</h1><p>Đoạn <strong>đậm</strong> và
    <a href="/x">link</a> &amp; <code>&lt;div&gt;</code></p>
    <pre><code class="language-js">if (a) {
  b();
}</code></pre>
    <ul><li>một</li><li>hai</li></ul>
    <table><tr><th>Mã</th><th>Text</th></tr><tr><td>E1</td><td>Sai | mật khẩu</td></tr></table></main>`);
  const md = htmlToMarkdown(html, 'https://d.io/docs/');
  assert.match(md, /^# Tiêu đề/);
  assert.match(md, /Đoạn \*\*đậm\*\* và \[link\]\(https:\/\/d\.io\/x\) & `<div>`/);
  assert.match(md, /```js\nif \(a\) \{\n  b\(\);\n\}\n```/);
  assert.match(md, /- một\n- hai/);
  assert.match(md, /\| Mã \| Text \|\n\| --- \| --- \|\n\| E1 \| Sai \\\| mật khẩu \|/);
  assert.doesNotMatch(md, /footer|window\.x|Blog/);
});

test('htmlToMarkdown: không có main thì lấy body, bỏ header', () => {
  const md = htmlToMarkdown('<body><header>logo</header><p>nội dung</p></body>', 'https://d.io/');
  assert.strictEqual(md, 'nội dung');
});

test('htmlToMarkdown: lấy body thì bỏ sidebar toàn link, giữ list ngắn trong nội dung', () => {
  const side = Array.from({ length: 6 }, (_, i) => `<li><a href="/m${i}">Mục [${i}]</a></li>`).join('');
  const md = htmlToMarkdown(`<body><div><ul>${side}</ul></div><p>Nội dung</p><ul><li><a href="/x">x</a></li></ul></body>`, 'https://d.io/');
  assert.strictEqual(md, 'Nội dung\n\n- [x](https://d.io/x)');
});

test('extractLinks: chỉ cùng origin, dưới prefix, bỏ hash và file tĩnh', () => {
  const html = '<a href="/docs/a#x">1</a><a href="/docs/a">2</a><a href="/docs/i.png">3</a><a href="/blog">4</a><a href="https://o.io/docs/z">5</a>';
  assert.deepStrictEqual(extractLinks(html, 'https://d.io/docs/', 'https://d.io', '/docs/'), ['https://d.io/docs/a']);
});

test('normalizeUrl đổi GitHub blob sang raw; slugForUrl an toàn cho tên file', () => {
  assert.strictEqual(normalizeUrl('https://github.com/o/r/blob/main/docs/spec.md#L3'), 'https://raw.githubusercontent.com/o/r/main/docs/spec.md');
  assert.strictEqual(slugForUrl('https://d.io/docs/API/Auth.html'), 'docs-api-auth');
  assert.strictEqual(slugForUrl('https://d.io/../../etc/passwd'), 'etc-passwd');
  assert.strictEqual(slugForUrl('https://d.io/'), 'd-io');
});

test('parseArgs: bắt buộc URL http(s) và --out, giới hạn --max-pages', () => {
  assert.throws(() => parseArgs(['file:///etc/passwd', '--out', 'x']), /URL/);
  assert.throws(() => parseArgs(['https://d.io']), /--out/);
  assert.throws(() => parseArgs(['https://d.io', '--out', 'x', '--max-pages', '999']), /max-pages/);
  assert.strictEqual(parseArgs(['https://d.io/docs/api/auth', '--out', 'x']).prefix, '/docs/api/');
});

test('tải 1 trang HTML: ghi file .md có nguồn và index', async () => {
  const out = tmpOut();
  const r = await run([`${base}/docs/a`, '--out', out]);
  assert.strictEqual(r.code, 0);
  const md = fs.readFileSync(path.join(out, 'docs-a.md'), 'utf8');
  assert.match(md, new RegExp(`nguồn: ${base}/docs/a`));
  assert.match(md, /Lỗi: `<E001>` Email không hợp lệ/);
  assert.match(fs.readFileSync(path.join(out, 'index.md'), 'utf8'), /\[docs-a\.md\]/);
});

test('--depth 1: đi theo link trong prefix, không ra ngoài', async () => {
  const out = tmpOut();
  const r = await run([`${base}/docs/a`, '--out', out, '--depth', '1']);
  assert.strictEqual(r.code, 0);
  assert.deepStrictEqual(fs.readdirSync(out).sort(), ['docs-a.md', 'docs-b.md', 'index.md']);
});

test('ưu tiên markdown gốc: content-type markdown và link alternate', async () => {
  const out = tmpOut();
  await run([`${base}/docs/alt`, '--out', out]);
  assert.match(fs.readFileSync(path.join(out, 'docs-alt.md'), 'utf8'), /# Gốc markdown\n\nGiữ nguyên \*\*văn bản\*\*\./);
});

test('trang render bằng JS → exit 3 kèm cảnh báo', async () => {
  const r = await run([`${base}/docs/spa`, '--out', tmpOut()]);
  assert.strictEqual(r.code, 3);
  assert.match(r.stdout, /render bằng JS/);
});

test('trang lỗi → exit 2; thư mục out lạ có file → exit 1', async () => {
  assert.strictEqual((await run([`${base}/docs/404`, '--out', tmpOut()])).code, 2);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-'));
  fs.writeFileSync(path.join(dir, 'code.ts'), '');
  assert.strictEqual((await run([`${base}/docs/a`, '--out', dir])).code, 1);
  assert.ok(fs.existsSync(path.join(dir, 'code.ts')));
});

test('tải lại vào cùng thư mục: xoá trang cũ không còn, giữ diff sạch', async () => {
  const out = tmpOut();
  await run([`${base}/docs/a`, '--out', out, '--depth', '1']);
  await run([`${base}/docs/b`, '--out', out]);
  assert.deepStrictEqual(fs.readdirSync(out).sort(), ['docs-b.md', 'index.md']);
});

test('isPrivateAddress: loopback, mạng riêng, link-local, IPv6 nội bộ', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '64:ff9b::7f00:1', '224.0.0.1', 'không-phải-ip']) {
    assert.ok(isPrivateAddress(ip), ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.ok(!isPrivateAddress(ip), ip);
});

test('redirect cùng origin: đi theo; tên file và nguồn theo URL đã yêu cầu (ổn định giữa các lần tải)', async () => {
  const out = tmpOut();
  const r = await run([`${base}/docs/to-a`, '--out', out]);
  assert.strictEqual(r.code, 0);
  const md = fs.readFileSync(path.join(out, 'docs-to-a.md'), 'utf8');
  assert.match(md, /Email không hợp lệ/);
  assert.match(md, new RegExp(`nguồn: ${base}/docs/to-a `));
});

test('redirect sang địa chỉ nội bộ khác origin: chặn, exit 2', async () => {
  const r = await run([`${base}/docs/to-internal`, '--out', tmpOut()]);
  assert.strictEqual(r.code, 2);
  assert.match(r.stdout, /chặn địa chỉ nội bộ/);
});

test('link alternate khác origin: bỏ qua, dùng bản HTML', async () => {
  const out = tmpOut();
  await run([`${base}/docs/alt-internal`, '--out', out]);
  const md = fs.readFileSync(path.join(out, 'docs-alt-internal.md'), 'utf8');
  assert.match(md, /dạng: html/);
  assert.doesNotMatch(md, /Gốc markdown/);
});

test('tiêu đề trang chứa link/danh sách giả: tải lại không xoá file khác trong thư mục', async () => {
  const out = tmpOut();
  await run([`${base}/docs/evil`, '--out', out]);
  fs.writeFileSync(path.join(out, 'keep.md'), 'của user');
  await run([`${base}/docs/evil`, '--out', out]);
  assert.ok(fs.existsSync(path.join(out, 'keep.md')));
  assert.ok(fs.readFileSync(path.join(out, 'index.md'), 'utf8').includes('\\[x\\]\\(./keep.md\\)'));
});

test('redirect tới loopback viết dạng IPv6-mapped hex: chặn', async () => {
  const r = await run([`${base}/docs/to-mapped`, '--out', tmpOut()]);
  assert.strictEqual(r.code, 2);
  assert.match(r.stdout, /chặn địa chỉ nội bộ/);
});

test('response nén gzip: giải nén', async () => {
  const out = tmpOut();
  assert.strictEqual((await run([`${base}/docs/gzip`, '--out', out])).code, 0);
  assert.match(fs.readFileSync(path.join(out, 'docs-gzip.md'), 'utf8'), /# Nén gzip/);
});

test('server nhỏ giọt từng byte: dừng theo hạn tổng, exit 2', async () => {
  const started = Date.now();
  const r = await run([`${base}/docs/drip`, '--out', tmpOut()], { FETCH_DOCS_TIMEOUT_MS: '500' });
  assert.strictEqual(r.code, 2);
  assert.match(r.stdout, /quá 0\.5s/);
  assert.ok(Date.now() - started < 5000);
});

test('kết nối đứt giữa chừng: báo lỗi, không lưu trang thiếu', async () => {
  const out = tmpOut();
  const r = await run([`${base}/docs/cut`, '--out', out]);
  assert.strictEqual(r.code, 2);
  assert.match(r.stdout, /ngắt giữa chừng/);
  assert.ok(!fs.existsSync(path.join(out, 'docs-cut.md')));
});

test('normalizeUrl: link Google Doc (/edit, /u/0/) → bản xuất markdown', () => {
  const want = 'https://docs.google.com/document/d/AbC-1_x/export?format=md';
  assert.strictEqual(normalizeUrl('https://docs.google.com/document/d/AbC-1_x/edit?tab=t.0#heading=h.1'), want);
  assert.strictEqual(normalizeUrl('https://docs.google.com/document/u/0/d/AbC-1_x/view'), want);
});

test('stripEmbeddedImages: bỏ ảnh base64 dạng tham chiếu và inline, giữ ảnh link thường', () => {
  const md = 'A ![][image1] B ![logo](data:image/png;base64,QQ==) C ![x](https://i.io/x.png)\n\n[image1]: <data:image/png;base64,AAAA>\n';
  assert.strictEqual(stripEmbeddedImages(md), 'A [ảnh] B [ảnh: logo] C ![x](https://i.io/x.png)\n\n');
});

test('extractSections: khớp không dấu, lấy cả mục con, dừng ở mục cùng cấp, bỏ qua # trong code', () => {
  const md = ['# Tài liệu', '## 1. Đăng nhập', 'a', '```sh', '# không phải heading', '```', '### 1.1 Lỗi', 'b', '## 2. Thanh toán', 'c'].join('\n');
  const r = extractSections(md, ['dang nhap', 'Không có']);
  assert.strictEqual(r.markdown, ['## 1. Đăng nhập', 'a', '```sh', '# không phải heading', '```', '### 1.1 Lỗi', 'b'].join('\n'));
  assert.deepStrictEqual(r.missing, ['Không có']);
  assert.strictEqual(r.headings.length, 4);
});

test('--section: chỉ ghi mục cần, bỏ ảnh nhúng', async () => {
  const out = tmpOut();
  const r = await run([`${base}/docs/spec`, '--out', out, '--section', 'ĐĂNG NHẬP']);
  assert.strictEqual(r.code, 0);
  const md = fs.readFileSync(path.join(out, 'docs-spec.md'), 'utf8');
  assert.match(md, /chỉ lấy mục: ĐĂNG NHẬP/);
  assert.match(md, /## 1\. Đăng nhập\nNhập email\.\n### 1\.1 Lỗi\nSai mật khẩu\n\n\[ảnh\]\n$/);
  assert.doesNotMatch(md, /Thanh toán|Mở đầu|base64/);
});

test('--section không có trong trang: exit 4, in danh sách heading, không ghi file', async () => {
  const out = tmpOut();
  const r = await run([`${base}/docs/spec`, '--out', out, '--section', 'Hoàn tiền']);
  assert.strictEqual(r.code, 4);
  assert.match(r.stdout, /không thấy mục: Hoàn tiền/);
  assert.match(r.stdout, /- Tài liệu\n {2}- 1\. Đăng nhập\n {4}- 1\.1 Lỗi\n {2}- 2\. Thanh toán/);
  assert.ok(!fs.existsSync(path.join(out, 'docs-spec.md')));
});

test('index.md ghi tham số tải để recheck tải lại đúng phạm vi', async () => {
  const out = tmpOut();
  await run([`${base}/docs/spec`, '--out', out, '--section', 'Đăng nhập', '--section', 'Thanh toán']);
  assert.match(fs.readFileSync(path.join(out, 'index.md'), 'utf8'), /- Tham số: `--depth 0 --section "Đăng nhập" --section "Thanh toán"`/);
});
