#!/usr/bin/env node
// Tải docs từ link về thư mục local dưới dạng markdown để skill đọc bằng Read/Grep
// thay vì để nguyên HTML (đỡ token, chép được nguyên văn, diff được giữa hai lần tải).
//
//   node fetch-docs.cjs <url> --out <dir> [--section "<tiêu đề>"]... [--depth 0] [--max-pages 30] [--prefix <đường dẫn>]
//
// - Ưu tiên bản markdown gốc: gửi Accept text/markdown, theo <link rel="alternate" type="text/markdown">,
//   đổi link GitHub blob sang raw, link Google Doc sang bản xuất markdown (bỏ ảnh nhúng base64).
//   Không có thì tự chuyển HTML → markdown (chỉ lấy main/article).
// - --section: chỉ giữ mục có heading chứa tiêu đề này (không phân biệt hoa/thường, dấu), gồm cả mục con.
//   Lặp lại để lấy nhiều mục. Không thấy → không ghi file, in danh sách heading của trang.
// - --depth N: đi theo link cùng origin, nằm dưới --prefix (mặc định: thư mục của URL đầu), tối đa --max-pages.
// - Mỗi trang một file .md, đầu file ghi URL nguồn; index.md liệt kê trang, sha256, cảnh báo.
// Exit: 0 ok · 1 sai tham số / thư mục out không an toàn · 2 không tải được trang đầu ·
//       3 trang đầu gần như rỗng (render bằng JS) hoặc không phải text · 4 trang đầu không có mục --section.
'use strict';

const crypto = require('node:crypto');
const dnsCb = require('node:dns');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const path = require('node:path');
const zlib = require('node:zlib');

const INDEX_MARK = '<!-- dev-kit:fetch-docs -->';
// Giới hạn lúc tải. Bản xuất Google Docs có ảnh base64 dễ vượt vài MB; ảnh bị bỏ trước khi lưu.
const MAX_BYTES = 50 * 1024 * 1024;
const MAX_PAGES_LIMIT = 200;
const TIMEOUT_MS = Number(process.env.FETCH_DOCS_TIMEOUT_MS) || 20000; // biến môi trường chỉ để test
const MAX_REDIRECTS = 5;
const FILE_NAME = /^[a-z0-9-]+\.md$/;
const THIN_CHARS = 200;
const ACCEPT = 'text/markdown, text/x-markdown;q=0.95, text/plain;q=0.9, text/html;q=0.8, */*;q=0.1';
const SKIP_EXT = /\.(png|jpe?g|gif|svg|webp|ico|css|js|mjs|map|json|xml|zip|gz|tgz|pdf|mp4|webm|woff2?|ttf)$/i;
const DROP_TAGS = ['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'nav', 'aside', 'footer', 'form', 'button'];
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', rarr: '→', larr: '←' };

// ---------- HTML → markdown ----------

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? all;
    const num = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return Number.isFinite(num) && num > 0 && num < 0x110000 ? String.fromCodePoint(num) : all;
  });
}

function removeTags(html) {
  return html.replace(/<[^>]*>/g, '');
}

// Decode entity sau cùng: decode sớm thì `&lt;div&gt;` thành `<div>` rồi bị xoá như tag.
function stripTags(html) {
  return decodeEntities(removeTags(html));
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4]) : null;
}

function absUrl(href, base) {
  try {
    return new URL(href, base).href;
  } catch {
    return null;
  }
}

function pageTitle(html) {
  const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  return t ? stripTags(t[1]).replace(/\s+/g, ' ').trim() : '';
}

// Phần nội dung chính: <main>, rồi <article>, rồi role="main", cuối cùng là <body>.
function contentRoot(html) {
  for (const tag of ['main', 'article']) {
    const start = html.search(new RegExp(`<${tag}[\\s>]`, 'i'));
    const end = html.toLowerCase().lastIndexOf(`</${tag}>`);
    if (start !== -1 && end > start) return { html: html.slice(start, end), isBody: false };
  }
  const role = html.match(/<(\w+)[^>]*\brole=["']main["'][^>]*>/i);
  if (role) {
    const end = html.toLowerCase().lastIndexOf(`</${role[1].toLowerCase()}>`);
    if (end > role.index) return { html: html.slice(role.index, end), isBody: false };
  }
  const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  return { html: body ? body[1] : html, isBody: true };
}

function dropNoise(html, isBody) {
  const tags = isBody ? [...DROP_TAGS, 'header'] : DROP_TAGS;
  let out = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const tag of tags) out = out.replace(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}>`, 'gi'), '');
  return out;
}

function codeBlock(pre) {
  const inner = pre.replace(/^<pre\b[^>]*>|<\/pre>$/gi, '');
  const lang = (pre.match(/class=["'][^"']*?(?:language|lang)-([\w+-]+)/i) || [])[1] || '';
  const code = stripTags(inner.replace(/<br\s*\/?>/gi, '\n')).replace(/\n+$/, '');
  return `\n\n\`\`\`${lang}\n${code}\n\`\`\`\n\n`;
}

function tableBlock(inner, base) {
  const rows = [...inner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) =>
    [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) =>
      inlineText(c[1], base).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim()));
  if (rows.length === 0) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const line = (r) => `| ${[...r, ...Array(width - r.length).fill('')].join(' | ')} |`;
  const sep = `|${' --- |'.repeat(width)}`;
  return `\n\n${[line(rows[0]), sep, ...rows.slice(1).map(line)].join('\n')}\n\n`;
}

function inlineText(html, base) {
  return stripTags(html
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (all, attrs, text) => {
      const href = absUrl(attr(`<a ${attrs}>`, 'href') || '', base);
      const label = removeTags(text).trim();
      return href && label && !href.startsWith('javascript:') ? `[${label}](${href})` : text;
    })
    .replace(/<img\b[^>]*>/gi, (tag) => (attr(tag, 'alt') ? `[ảnh: ${removeTags(attr(tag, 'alt'))}]` : ''))
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (all, c) => `\`${removeTags(c)}\``)
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**')
    .replace(/<br\s*\/?>/gi, '\n'));
}

function blocksToMarkdown(html, base) {
  const held = [];
  const hold = (text) => `\u0000${held.push(text) - 1}\u0000`;
  let out = html
    .replace(/<pre\b[\s\S]*?<\/pre>/gi, (pre) => hold(codeBlock(pre)))
    .replace(/<table\b[\s\S]*?<\/table>/gi, (t) => hold(tableBlock(t, base)))
    .replace(/\s+/g, ' ')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (all, n, t) => `\n\n${'#'.repeat(Number(n))} ${removeTags(t).trim()}\n\n`)
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<blockquote[^>]*>/gi, '\n\n> ')
    .replace(/<\/?(p|div|section|ul|ol|dl|dt|dd|header|details|summary|figure|hr)\b[^>]*>/gi, '\n\n');
  // Dọn khoảng trắng trước khi trả code block về chỗ cũ để giữ thụt lề của code.
  out = inlineText(out, base).split('\n').map((l) => l.trim()).join('\n');
  out = out.replace(/\u0000(\d+)\u0000/g, (all, i) => held[Number(i)]);
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

// Không có main/article: sidebar, menu, mục lục lọt vào dạng chuỗi dài các dòng "- [text](url)".
function dropLinkLists(markdown) {
  const isLinkItem = (l) => /^-\s*(\[.*\]\(\S*\)\s*)*$/.test(l);
  const lines = markdown.split('\n');
  const keep = [];
  for (let i = 0; i < lines.length;) {
    let j = i;
    let items = 0;
    while (j < lines.length && (isLinkItem(lines[j]) || (items > 0 && lines[j] === ''))) {
      if (lines[j] !== '') items++;
      j++;
    }
    if (items < 5) keep.push(...lines.slice(i, Math.max(j, i + 1)));
    i = Math.max(j, i + 1);
  }
  return keep.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function htmlToMarkdown(html, base) {
  const root = contentRoot(html);
  const markdown = blocksToMarkdown(dropNoise(root.html, root.isBody), base);
  return root.isBody ? dropLinkLists(markdown) : markdown;
}

// ---------- link, tên file ----------

function normalizeUrl(href) {
  const u = new URL(href);
  u.hash = '';
  const blob = u.hostname === 'github.com' && u.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
  if (blob) return `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}`;
  // Link /edit của Google Doc là cả ứng dụng web (JS rất nặng); bản xuất markdown chỉ có nội dung.
  const gdoc = u.hostname === 'docs.google.com' && u.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([\w-]+)/);
  if (gdoc) return `https://docs.google.com/document/d/${gdoc[1]}/export?format=md`;
  return u.href;
}

function isGoogleDocExport(url) {
  const u = new URL(url);
  return u.hostname === 'docs.google.com' && /\/export$/.test(u.pathname) && u.searchParams.get('format') === 'md';
}

// ---------- ảnh nhúng, chọn mục ----------

// Bản xuất (vd Google Docs) nhúng ảnh base64 ngay trong markdown: mỗi ảnh vài trăm KB, vô dụng khi đọc spec.
function stripEmbeddedImages(md) {
  const refs = new Set();
  return md
    .replace(/^[ \t]*\[([^\]\n]+)\]:[ \t]*<?data:[^\n]*\n?/gm, (all, id) => {
      refs.add(id.toLowerCase());
      return '';
    })
    .replace(/!\[([^\]\n]*)\]\[([^\]\n]+)\]/g, (all, alt, id) => (refs.has(id.toLowerCase()) ? (alt ? `[ảnh: ${alt}]` : '[ảnh]') : all))
    .replace(/!\[([^\]\n]*)\]\(\s*<?data:[^)]*\)/g, (all, alt) => (alt ? `[ảnh: ${alt}]` : '[ảnh]'))
    .replace(/\n{3,}/g, '\n\n');
}

// So tiêu đề không phân biệt hoa/thường, dấu tiếng Việt, ký tự định dạng markdown.
function normHeading(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd')
    .replace(/[*_`#\\[\]]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function listHeadings(lines) {
  const heads = [];
  let fence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = !fence && line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (m) heads.push({ line: i, level: m[1].length, text: m[2] });
  });
  return heads;
}

// Giữ các mục có heading chứa một trong các tiêu đề cần tìm, mỗi mục kéo tới heading kế tiếp cùng cấp hoặc cao hơn.
function extractSections(md, queries) {
  const lines = md.split('\n');
  const heads = listHeadings(lines);
  const wanted = queries.map(normHeading);
  const hit = new Set();
  const parts = [];
  let until = -1;
  heads.forEach((h, k) => {
    const idx = wanted.findIndex((q) => normHeading(h.text).includes(q));
    if (idx === -1) return;
    hit.add(idx);
    if (h.line < until) return;
    const next = heads.slice(k + 1).find((n) => n.level <= h.level);
    until = next ? next.line : lines.length;
    parts.push(lines.slice(h.line, until).join('\n').trim());
  });
  return { markdown: parts.join('\n\n'), missing: queries.filter((q, i) => !hit.has(i)), headings: heads };
}

function defaultPrefix(startUrl) {
  const p = new URL(startUrl).pathname;
  return p.endsWith('/') ? p : p.slice(0, p.lastIndexOf('/') + 1);
}

function extractLinks(html, base, origin, prefix) {
  const found = new Set();
  for (const m of html.matchAll(/<a\b[^>]*>/gi)) {
    const href = absUrl(attr(m[0], 'href') || '', base);
    if (!href || !/^https?:/.test(href)) continue;
    const u = new URL(href);
    u.hash = '';
    if (u.origin !== origin || !u.pathname.startsWith(prefix) || SKIP_EXT.test(u.pathname)) continue;
    found.add(u.href);
  }
  return [...found];
}

function slugForUrl(url) {
  const u = new URL(url);
  const raw = `${u.pathname}${u.search}`.replace(/\.(html?|md|mdx|txt)$/i, '');
  const slug = raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return slug || u.hostname.replace(/[^a-z0-9]+/gi, '-');
}

function fileNameFor(url, used) {
  let name = `${slugForUrl(url)}.md`;
  if (name === 'index.md' || used.has(name)) {
    name = `${slugForUrl(url)}-${crypto.createHash('sha1').update(url).digest('hex').slice(0, 6)}.md`;
  }
  used.add(name);
  return name;
}

// ---------- tải trang ----------

// Địa chỉ không được tới khi đích do trang web/redirect quyết: loopback, mạng riêng, link-local
// (metadata cloud 169.254.169.254), CGNAT, multicast, dành riêng, NAT64, site-local.
// BlockList tự áp luật IPv4 cho địa chỉ IPv4-mapped IPv6 ở mọi dạng viết (vd ::ffff:7f00:1).
const BLOCKED = new net.BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) {
  BLOCKED.addSubnet(ip, bits, 'ipv4');
}
for (const [ip, bits] of [['::', 128], ['::1', 128], ['::', 96], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]]) {
  BLOCKED.addSubnet(ip, bits, 'ipv6');
}

function isPrivateAddress(ip) {
  const family = net.isIP(ip);
  if (family === 0) return true;
  return BLOCKED.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

// URL user đưa vào được tin (kể cả docs chạy ở localhost). Đích khác origin đó — do trang/redirect quyết —
// chỉ được là http(s) tới host công khai. IP được kiểm tra ngay lúc kết nối (lookup bên dưới),
// nên DNS đổi IP giữa lúc kiểm tra và lúc kết nối (rebinding) cũng không lọt.
function connectPolicy(url, scope) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error(`chặn giao thức ${u.protocol}`);
  if (u.origin === scope.origin) return { trusted: true };
  if (scope.sameOriginOnly) throw new Error(`redirect ra ngoài ${scope.origin}: ${u.origin}`);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  // Host là IP thì Node không gọi lookup: kiểm tra luôn ở đây.
  if (net.isIP(host) && isPrivateAddress(host)) throw new Error(`chặn địa chỉ nội bộ: ${u.host}`);
  return { trusted: false };
}

function guardedLookup(hostname, options, callback) {
  dnsCb.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return callback(err);
    if (addrs.length === 0 || addrs.some((a) => isPrivateAddress(a.address))) {
      return callback(new Error(`chặn địa chỉ nội bộ: ${hostname}`));
    }
    return options.all ? callback(null, addrs) : callback(null, addrs[0].address, addrs[0].family);
  });
}

function decodeBody(buf, encoding) {
  const opts = { maxOutputLength: MAX_BYTES + 1 };
  if (encoding === 'gzip' || encoding === 'x-gzip') return zlib.gunzipSync(buf, opts);
  if (encoding === 'br') return zlib.brotliDecompressSync(buf, opts);
  if (encoding === 'deflate') return zlib.inflateSync(buf, opts);
  return buf;
}

// Body đã nhận đủ ('end'), hoặc bị cắt vì vượt MAX_BYTES (chỉ chấp nhận khi không nén:
// body nén bị cắt thì không giải nén được). Kết nối đứt giữa chừng → lỗi, không coi là trang đầy đủ.
function finishBody(res, chunks, state) {
  const encoding = res.headers['content-encoding'];
  if (state.overflow && encoding && encoding !== 'identity') throw new Error(`trang nén lớn hơn ${MAX_BYTES} byte`);
  if (!state.ended && !state.overflow) throw new Error('kết nối bị ngắt giữa chừng');
  return { status: res.statusCode, headers: res.headers, body: decodeBody(Buffer.concat(chunks), encoding) };
}

function readBody(res, resolve, reject) {
  const chunks = [];
  const state = { size: 0, ended: false, overflow: false };
  res.on('data', (chunk) => {
    const room = MAX_BYTES + 1 - state.size;
    chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
    state.size += Math.min(chunk.length, room);
    if (state.size > MAX_BYTES) {
      state.overflow = true;
      res.destroy();
    }
  });
  res.on('end', () => { state.ended = true; });
  res.on('error', () => { /* bị huỷ / đứt: 'close' báo lỗi qua finishBody */ });
  res.on('close', () => {
    try {
      resolve(finishBody(res, chunks, state));
    } catch (err) {
      reject(err);
    }
  });
}

function request(url, policy) {
  const mod = url.startsWith('https:') ? https : http;
  const headers = { accept: ACCEPT, 'accept-encoding': 'gzip, deflate, br', 'user-agent': 'dev-kit-fetch-docs/1.0' };
  // Hạn tổng cho cả request (timeout của http chỉ tính lúc kết nối im lặng: server nhỏ giọt từng byte vẫn lọt).
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  return new Promise((resolve, reject) => {
    const req = mod.get(url, { headers, signal, ...(policy.trusted ? {} : { lookup: guardedLookup }) }, (res) => readBody(res, resolve, reject));
    req.on('error', (err) => reject(signal.aborted ? new Error(`quá ${TIMEOUT_MS / 1000}s`) : err));
  });
}

async function fetchText(url, scope) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await request(current, connectPolicy(current, scope));
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      current = new URL(res.headers.location, current).href;
      continue;
    }
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
    const type = String(res.headers['content-type'] || '').toLowerCase();
    const buf = res.body;
    return { finalUrl: current, type, text: buf.subarray(0, MAX_BYTES).toString('utf8'), truncated: buf.length > MAX_BYTES };
  }
  throw new Error(`quá ${MAX_REDIRECTS} lần redirect`);
}

function isMarkdownLike(type, url) {
  if (/text\/(markdown|x-markdown|plain)/.test(type)) return true;
  return !/html/.test(type) && /\.(md|mdx|txt)$/i.test(new URL(url).pathname);
}

// SPA: HTML chỉ có thẻ mount rỗng + script. Trang ngắn nhưng có main/article vẫn là trang thật.
function looksJsRendered(html, markdown) {
  if (!/<script/i.test(html)) return false;
  const text = markdown.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  return text.length < 20 || (text.length < THIN_CHARS && contentRoot(html).isBody);
}

async function loadPage(url, scope) {
  const page = await fetchText(url, scope);
  if (new URL(page.finalUrl).hostname === 'accounts.google.com') {
    throw new Error('Google Doc chưa chia sẻ "Bất kỳ ai có đường liên kết": dùng MCP Google Docs hoặc đổi quyền chia sẻ');
  }
  const warnings = page.truncated ? [`cắt còn ${MAX_BYTES} byte`] : [];
  if (isMarkdownLike(page.type, page.finalUrl) || (isGoogleDocExport(url) && !/html/.test(page.type))) {
    return { ...page, markdown: stripEmbeddedImages(page.text).trim(), html: null, title: '', source: 'markdown', warnings };
  }
  if (!/html/.test(page.type)) return { ...page, markdown: '', html: null, title: '', source: 'skip', warnings: [...warnings, `không phải text (${page.type || 'không rõ'})`] };
  const alt = page.text.match(/<link\b[^>]*rel=["']alternate["'][^>]*type=["']text\/(?:x-)?markdown["'][^>]*>/i);
  const altUrl = alt && absUrl(attr(alt[0], 'href') || '', page.finalUrl);
  if (altUrl && new URL(altUrl).origin === new URL(page.finalUrl).origin) {
    try {
      const md = await fetchText(altUrl, scope);
      return { ...page, markdown: stripEmbeddedImages(md.text).trim(), html: page.text, title: pageTitle(page.text), source: 'markdown (alternate)', warnings };
    } catch { /* không lấy được bản markdown → chuyển từ HTML */ }
  }
  const markdown = htmlToMarkdown(page.text, page.finalUrl);
  if (looksJsRendered(page.text, markdown)) warnings.push('gần như rỗng, có vẻ trang render bằng JS');
  return { ...page, markdown, html: page.text, title: pageTitle(page.text), source: 'html', warnings };
}

// ---------- thư mục out ----------

function prepareOutDir(dir) {
  if (!fs.existsSync(dir)) return fs.mkdirSync(dir, { recursive: true });
  const entries = fs.readdirSync(dir);
  if (entries.length === 0) return undefined;
  const indexFile = path.join(dir, 'index.md');
  const index = fs.existsSync(indexFile) ? fs.readFileSync(indexFile, 'utf8') : '';
  if (!index.startsWith(INDEX_MARK)) {
    throw new Error(`thư mục ${dir} đã có file và không phải do fetch-docs tạo — chọn thư mục khác`);
  }
  // Chỉ tin danh sách file do script ghi ở dòng 2, không tin phần bảng (có tiêu đề/URL do trang web quyết).
  const list = (index.split('\n')[1] || '').match(/^<!-- files: (\[.*\]) -->$/);
  let files = [];
  try {
    files = list ? JSON.parse(list[1]) : [];
  } catch { /* danh sách hỏng → không xoá gì */ }
  for (const name of files) {
    if (typeof name === 'string' && FILE_NAME.test(name) && name !== 'index.md') fs.rmSync(path.join(dir, name), { force: true });
  }
  return fs.rmSync(indexFile);
}

// Text từ trang web đưa vào bảng markdown: bỏ xuống dòng, escape ký tự tạo bảng/link/comment.
function cell(text) {
  return String(text || '').replace(/[\r\n]+/g, ' ').replace(/([|[\]()<>\\`])/g, '\\$1');
}

// Tham số tải, để lần tải lại (recheck) dùng đúng phạm vi cũ.
function fetchArgs(opts) {
  const args = [`--depth ${opts.depth}`];
  if (opts.depth > 0) args.push(`--prefix ${opts.prefix}`, `--max-pages ${opts.maxPages}`);
  for (const s of opts.sections) args.push(`--section ${JSON.stringify(s)}`);
  return args.join(' ');
}

function writeIndex(dir, opts, pages) {
  const files = pages.map((p) => p.file).filter(Boolean);
  const rows = pages.map((p) => `| ${p.file ? `[${p.file}](./${p.file})` : '—'} | ${cell(p.url)} | ${cell(p.title)} | ${p.chars} | ${p.sha} | ${cell(p.warnings.join('; '))} |`);
  const text = [
    INDEX_MARK,
    `<!-- files: ${JSON.stringify(files)} -->`,
    `# Docs tải từ ${opts.url}`,
    '',
    `- Tải lúc: ${new Date().toISOString()} · Số trang: ${pages.filter((p) => p.file).length}`,
    `- Tham số: \`${fetchArgs(opts).replace(/`/g, "'")}\``,
    '',
    '| File | URL | Tiêu đề | Ký tự | sha256 | Cảnh báo |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'index.md'), text);
}

// ---------- crawl ----------

async function crawl(opts, log) {
  const start = normalizeUrl(opts.url);
  const origin = new URL(start).origin;
  const queue = [{ url: start, depth: 0 }];
  const seen = new Set([start]);
  const used = new Set();
  const pages = [];
  while (queue.length > 0 && pages.length < opts.maxPages) {
    const { url, depth } = queue.shift();
    // Trang con chỉ được nằm trong origin ban đầu, kể cả sau redirect.
    const scope = { origin, sameOriginOnly: depth > 0 };
    const page = await savePage(url, { out: opts.out, used, sections: opts.sections }, scope).catch((err) => ({ url, file: null, chars: 0, sha: '', warnings: [`lỗi: ${err.message}`] }));
    pages.push(page);
    log(page);
    if (depth >= opts.depth || !page.html) continue;
    for (const link of extractLinks(page.html, page.finalUrl, origin, opts.prefix)) {
      if (seen.has(link)) continue;
      seen.add(link);
      queue.push({ url: link, depth: depth + 1 });
    }
  }
  if (queue.length > 0) pages.push({ url: `(còn ${queue.length} link chưa tải — tăng --max-pages)`, file: null, chars: 0, sha: '', warnings: [] });
  return pages;
}

async function savePage(url, ctx, scope) {
  const page = await loadPage(url, scope);
  if (page.source === 'skip') return { ...page, url, file: null, chars: 0, sha: '' };
  let note = '';
  if (ctx.sections.length > 0) {
    const picked = extractSections(page.markdown, ctx.sections);
    if (picked.missing.length > 0) page.warnings.push(`không thấy mục: ${picked.missing.join(', ')}`);
    if (!picked.markdown) return { ...page, url, file: null, chars: 0, sha: '', headings: picked.headings };
    page.markdown = picked.markdown;
    note = ` · chỉ lấy mục: ${ctx.sections.join(', ')}`;
  }
  // Đặt tên và ghi nguồn theo URL đã yêu cầu, không theo URL sau redirect: Google Docs redirect sang link
  // tạm đổi mỗi lần tải, tên file đổi theo thì recheck không diff được với bản chụp.
  const file = fileNameFor(url, ctx.used);
  const body = `<!-- nguồn: ${url} · dạng: ${page.source}${note.replace(/--/g, '- -')} -->\n\n${page.markdown}\n`;
  fs.writeFileSync(path.join(ctx.out, file), body);
  const sha = crypto.createHash('sha256').update(page.markdown).digest('hex').slice(0, 12);
  return { ...page, url, file, chars: page.markdown.length, sha };
}

// ---------- CLI ----------

function parseArgs(argv) {
  const opts = { url: null, out: null, depth: 0, maxPages: 30, prefix: null, sections: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') opts.out = argv[++i];
    else if (a === '--section') opts.sections.push(argv[++i]);
    else if (a === '--depth') opts.depth = Number(argv[++i]);
    else if (a === '--max-pages') opts.maxPages = Number(argv[++i]);
    else if (a === '--prefix') opts.prefix = argv[++i];
    else if (!a.startsWith('--') && !opts.url) opts.url = a;
    else throw new Error(`tham số không hợp lệ: ${a}`);
  }
  if (!opts.url || !/^https?:\/\//i.test(opts.url)) throw new Error('cần URL http(s)');
  if (!opts.out) throw new Error('cần --out <thư mục>');
  if (opts.sections.some((s) => !s || !normHeading(s))) throw new Error('--section cần tiêu đề mục');
  if (!Number.isInteger(opts.depth) || opts.depth < 0) throw new Error('--depth phải là số nguyên ≥ 0');
  if (!Number.isInteger(opts.maxPages) || opts.maxPages < 1 || opts.maxPages > MAX_PAGES_LIMIT) {
    throw new Error(`--max-pages phải trong khoảng 1–${MAX_PAGES_LIMIT}`);
  }
  opts.prefix = opts.prefix ?? defaultPrefix(opts.url);
  return opts;
}

function logPage(p) {
  const size = p.file ? `${p.chars} ký tự (~${Math.ceil(p.chars / 4)} token)` : 'bỏ qua';
  const warn = p.warnings.length ? ` ⚠ ${p.warnings.join('; ')}` : '';
  process.stdout.write(`${p.file || '-'}\t${size}\t${p.url}${warn}\n`);
  if (!p.headings) return;
  // Không thấy mục cần lấy: in mục lục để chọn lại tiêu đề, không phải đọc cả trang.
  process.stdout.write(p.headings.length ? 'Các heading trong trang:\n' : 'Trang không có heading markdown nào.\n');
  for (const h of p.headings.slice(0, 150)) {
    process.stdout.write(`${'  '.repeat(h.level - 1)}- ${h.text.replace(/^[*_]+|[*_]+$/g, '')}\n`);
  }
  if (p.headings.length > 150) process.stdout.write(`… còn ${p.headings.length - 150} heading\n`);
}

async function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
    prepareOutDir(opts.out);
  } catch (err) {
    process.stderr.write(`fetch-docs: ${err.message}\nDùng: node fetch-docs.cjs <url> --out <dir> [--section "<tiêu đề>"]... [--depth N] [--max-pages N] [--prefix /docs/]\n`);
    return 1;
  }
  const pages = await crawl(opts, logPage);
  writeIndex(opts.out, opts, pages);
  process.stdout.write(`index: ${path.join(opts.out, 'index.md')}\n`);
  const first = pages[0];
  if (!first.file && first.headings) return 4;
  if (!first.file) return first.warnings.some((w) => w.startsWith('lỗi')) ? 2 : 3;
  return first.warnings.some((w) => w.includes('render bằng JS')) ? 3 : 0;
}

if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });

module.exports = { isPrivateAddress, stripEmbeddedImages, extractSections, htmlToMarkdown, extractLinks, slugForUrl, normalizeUrl, defaultPrefix, parseArgs, main };
