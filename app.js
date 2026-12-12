/* 2027 전기기사 필기 치트키 · 전자책 + 회독 기출
   - 이론: 사용자가 고른 27년 개정판 PDF를 기기(IndexedDB)에 이미지로 캐싱해 표시
   - 기출: CheatKey(이론) 끝 → 바로 그 기출 (743문제)
   - 회독: 5싸이클 O/△/✕, 싸이클 선택, 오답 필터 */
'use strict';

/* 회독 칸 값: 0 = 미체크 · 1 = O(맞춤) · 3 = △(애매) · 2 = ✕(틀림)
   누를 때마다 0 → O → △ → ✕ → 0 순서로 바뀐다(맞춘 문제가 헷갈리면 한 번만 눌러 △).
   예전 기록의 1·2는 그대로 쓰이고 3만 새로 늘었다. */
const CYC_NEXT = { 0: 1, 1: 3, 3: 2, 2: 0 };
const cycNext = v => (CYC_NEXT[v] != null ? CYC_NEXT[v] : 1);
const cycMark = v => (v === 1 ? 'O' : v === 3 ? '△' : v === 2 ? '✕' : '');
const cycWord = v => (v === 1 ? '맞춤' : v === 3 ? '애매' : v === 2 ? '틀림' : '미체크');
const cycCls = v => (v === 3 ? 'maybe on' : v === 2 ? 'no on' : v ? 'on' : '');
const needReview = v => v === 2 || v === 3;   /* 다시 볼 문제 = 틀림(✕) + 애매(△) */
const CYC_LEGEND = '<div class="cyc-legend"><span class="lg">회독</span> <b class="m-ok">O</b> 맞춤 · <b class="m-mb">△</b> 애매 · <b class="m-no">✕</b> 틀림</div>';

const SYURL = 'https://hoho-a270e-default-rtdb.firebaseio.com/ebook2027_sync_v1/choi_ebook.json';
/* 마지막 학습 위치(이론 쪽 / 기출 PART / 오답노트) 전용 칸 — 아이폰·아이패드·PC가 같은 칸을 함께 쓴다.
   위치와 싸이클만 담고, 책 내용·회독 기록·비밀번호는 담지 않는다. */
const POSURL = 'https://hoho-a270e-default-rtdb.firebaseio.com/ebook2027_sync_v1/choi_ebook_pos.json';
const LSKEY = 'ebook2027.v3';
/* 보던 화면·위치만 담는 작은 칸 — 스크롤할 때마다 회독 기록 전체를 다시 쓰지 않으려고 따로 둔다 */
const LSPOS = LSKEY + '.pos';
const TARGET_W = 1400;
const JPEG_Q = 0.82;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad2 = n => String(n).padStart(2, '0');
const pad3 = n => String(n).padStart(3, '0');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const escapeHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ── 화면 가득 E-BOOK (2026-12-13) ──
   가로(태블릿·PC)는 진짜 책처럼 2쪽 펼침, 세로는 1쪽 보기.
   표지(1쪽)는 혼자, 그 뒤로는 (2,3)(4,5)… 처럼 짝으로 펼친다.
   책 가운데를 탭하면 위 메뉴가 나왔다 사라진다(chromeHidden). */
let chromeHidden = false;
let spreadMode = null;          /* 지금 그려 놓은 것이 2쪽 펼침인지 1쪽인지 — 회전하면 다시 그린다 */
const isLandscapeWide = () => window.matchMedia('(orientation: landscape)').matches && window.innerWidth >= 760 && window.innerHeight >= 560;
const bookTotal = () => PDFX.total || 360;
function spreadPages(p) {
  const total = bookTotal();
  if (!isLandscapeWide()) return [p];
  if (p <= 1) return [1];
  const s = p % 2 === 0 ? p : p - 1;
  return s + 1 <= total ? [s, s + 1] : [s];
}
/* 지금 펼침에서 한 장 넘겼을 때의 쪽 (없으면 null) */
function pageTarget(delta) {
  const it = spined[S.unit];
  if (!it || it.t !== 'page') return null;
  const total = bookTotal();
  let t;
  if (isLandscapeWide()) {
    const s = spreadPages(it.p)[0];
    t = delta > 0 ? (s === 1 ? 2 : s + 2) : (s <= 2 ? 1 : s - 2);
  } else {
    t = it.p + delta;
  }
  if (t < 1 || t > total || t === it.p) return null;
  return t;
}
function applyChrome() {
  const it = spined[S.unit];
  const pageView = S.view === 'read' && !!it && it.t === 'page';
  const on = chromeHidden && pageView;
  document.body.classList.toggle('chrome-hidden', on);
  const fb = $('#pgFloat');
  if (fb) fb.hidden = !on;
  const cb = $('#chromeBtn');
  if (cb) cb.hidden = !pageView;
}
function toggleChrome() {
  const it = spined[S.unit];
  if (!(S.view === 'read' && it && it.t === 'page')) return;
  chromeHidden = !chromeHidden;
  applyChrome();
  schedulePageZoom();
}

/* ───────────────────────── 상태 ───────────────────────── */
const S = {
  view: 'lib',
  unit: 0,
  q: {},            // id -> {c:[5], sel, seen, ts}
  stars: {},
  theme: 'paper',
  fontScale: 1,
  pzoom: 1,         // 이론 페이지 배율 (1 = 화면맞춤, 비율 고정 확대·축소)
  pzTs: 0,          // 배율을 마지막으로 바꾼 시각 (기기 간 병합용)
  cycle: 1,         // 현재 학습 싸이클 1..5
  filters: {},
  lastPage: 1,
  lastQid: null,    // 마지막으로 보던·누른 문제 (이어보기)
  posAt: 0,         // 이 기기 기록을 마지막으로 움직인 시각 (다른 기기 기록과 비교용)
  scrollY: 0,       // 그 화면에서 보던 스크롤 위치
  returnTo: null,
  setBack: null
};
let spined = [];
let syncTimer = null;
let syncLabel = '기기에 저장됨';

function loadState() {
  try {
    const raw = localStorage.getItem(LSKEY);
    if (!raw) return;
    const o = JSON.parse(raw);
    Object.assign(S, o.state || {});
    /* 이어보기 위치는 따로 담긴 작은 칸이 더 최신이다 */
    try {
      const p = JSON.parse(localStorage.getItem(LSPOS) || 'null');
      if (p) {
        if (p.view) S.view = p.view;
        if (p.unit != null) S.unit = Number(p.unit) || 0;
        S.lastQid = p.lastQid || null;
        S.scrollY = Math.round(Number(p.scrollY) || 0);
        S.posAt = Math.max(0, Number(p.updatedAt) || 0);
      }
    } catch (e) { /* 무시하고 저장된 화면 값으로 */ }
    /* 저장값이 깨져 있어도 배율은 늘 쓸 수 있는 범위로 */
    S.pzoom = clamp(Number(S.pzoom) || 1, PZ_MIN, PZ_MAX);
    S.pzTs = Number(S.pzTs) || 0;
    migrateState();
  } catch (e) { console.warn('state load', e); }
}
function saveState(sync = true, keepPos = false) {
  try {
    localStorage.setItem(LSKEY, JSON.stringify({
      state: { q: S.q, stars: S.stars, theme: S.theme, fontScale: S.fontScale,
        pzoom: S.pzoom, pzTs: S.pzTs, cycle: S.cycle, filters: S.filters, unit: S.unit, lastPage: S.lastPage,
        /* 이어보기: 보던 화면과 위치. 설정 화면은 저장하지 않고 그 전 화면을 남긴다 */
        view: S.view === 'set' ? ((S.setBack && S.setBack.view) || 'lib') : S.view,
        lastQid: S.lastQid || '', scrollY: Math.round(Number(S.scrollY) || 0) }
    }));
  } catch (e) { console.warn('save', e); }
  if (!keepPos) savePos();      /* 동기화로 회독 기록만 저장할 때는 위치 시각을 건드리지 않는다 */
  if (sync) scheduleSync();
}
function scheduleSync() { if (syncTimer) clearTimeout(syncTimer); syncTimer = setTimeout(syncPut, 1200); }
async function syncPut() {
  try {
    /* 올리기 전에 서버 기록을 먼저 합친다 — 다른 기기에서 방금 푼 문제를 덮어쓰지 않도록 */
    await mergeFromServer();
    const r = await fetch(SYURL, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: S.q, stars: S.stars, unit: S.unit, lastPage: S.lastPage, cycle: S.cycle, at: Date.now() }) });
    const el = $('#syncState');
    syncLabel = r.ok ? '아이폰·아이패드 동기화됨' : '기기에만 저장됨';
    if (el) el.textContent = syncLabel;
    const sv = $('#setSync'); if (sv) sv.textContent = syncLabel;
  } catch (e) { /* offline */ }
  syncPutZoom();
}
/* 페이지 배율은 회독 기록과 다른 칸에 따로 적는다.
   (혹시 이 칸의 규칙이 막혀도 회독 동기화에는 영향이 없게) */
const PZURL = SYURL.replace('choi_ebook.json', 'choi_ebook_pz.json');
async function syncPutZoom() {
  try {
    await fetch(PZURL, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pzoom: S.pzoom, pzTs: S.pzTs }) });
  } catch (e) { /* offline */ }
}
async function syncPullZoom() {
  try {
    const r = await fetch(PZURL, { cache: 'no-store' });
    if (!r.ok) return;
    const o = await r.json();
    /* 이 기기에 배율 기록이 아직 없을 때(저장이 날아갔거나 새 기기)만 따른다 */
    if (!o || !o.pzoom || S.pzTs || !(o.pzTs > 0)) return;
    S.pzoom = clamp(o.pzoom, PZ_MIN, PZ_MAX);
    S.pzTs = o.pzTs;
    saveState(false, true);      /* 배율만 받았을 때는 위치 시각을 건드리지 않는다 */
    const it = spined[S.unit];
    if (S.view === 'read' && it && it.t === 'page') render();
  } catch (e) { /* offline */ }
}

/* 서버의 더 새로운 회독 기록만 이 기기로 합친다 (문제별 ts 비교) */
async function mergeFromServer() {
  const r = await fetch(SYURL, { cache: 'no-store' });
  if (!r.ok) return 0;
  const o = await r.json(); if (!o) return 0;
  let merged = 0;
  for (const id in (o.q || {})) {
    const a = S.q[id], b = o.q[id];
    if (!b) continue;
    if (!a || (b.ts || 0) > (a.ts || 0)) { S.q[id] = normRec(b); merged++; }
  }
  if (o.stars) for (const k in o.stars) if (o.stars[k]) S.stars[k] = 1;
  return merged;
}
async function syncPull() {
  try {
    const merged = await mergeFromServer();
    if (merged) { saveState(false, true); if (S.view === 'read' || S.view === 'wrong') render(); }
    syncLabel = '아이폰·아이패드 동기화됨';
    const el = $('#syncState'); if (el) el.textContent = syncLabel;
    const sv = $('#setSync'); if (sv) sv.textContent = syncLabel;
  } catch (e) { /* offline */ }
}

/* ─────────────────────── IndexedDB ─────────────────────── */
const DB = (() => {
  let dbp = null;
  const open = () => {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const rq = indexedDB.open('ebook2027', 1);
      rq.onupgradeneeded = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('pages')) db.createObjectStore('pages', { keyPath: 'page' });
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
    return dbp;
  };
  const store = async (s, m) => (await open()).transaction(s, m).objectStore(s);
  const wrap = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  return {
    get: async (s, k) => wrap((await store(s, 'readonly')).get(k)),
    put: async (s, v, k) => wrap((await store(s, 'readwrite')).put(v, k)),
    keys: async s => wrap((await store(s, 'readonly')).getAllKeys()),
    clear: async s => wrap((await store(s, 'readwrite')).clear()),
    count: async s => wrap((await store(s, 'readonly')).count())
  };
})();

/* ─────────────────────── PDF 캐시 파이프라인 ─────────────────────── */
const PDFX = {
  mem: new Map(), urls: new Map(), done: new Set(), total: 360
};
let pdfDoc = null, pdfLoading = false;

async function openPdfFromBuffer(buf) {
  pdfDoc = await pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise;
  return pdfDoc;
}
async function ensurePdfDoc() {
  if (pdfDoc) return pdfDoc;
  if (pdfLoading) { while (pdfLoading) await sleep(120); return pdfDoc; }
  pdfLoading = true;
  try {
    const buf = await DB.get('files', 'pdf');
    if (!buf) return null;
    return await openPdfFromBuffer(buf);
  } catch (e) { console.warn('open pdf', e); return null; }
  finally { pdfLoading = false; }
}

let renderCanvas = null;
let renderChain = Promise.resolve();
/* PDF.js는 한 canvas에 동시 render()를 허용하지 않으므로 직렬화한다 */
function renderPageBlob(n) {
  const run = renderChain.then(() => doRenderPage(n));
  renderChain = run.then(() => {}, () => {});
  return run;
}
async function doRenderPage(n) {
  const doc = await ensurePdfDoc();
  if (!doc) throw new Error('no pdf');
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(2.8, TARGET_W / base.width);
  const vp = page.getViewport({ scale });
  if (!renderCanvas) renderCanvas = document.createElement('canvas');
  const c = renderCanvas;
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext('2d', { alpha: false, willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp, intent: 'display' }).promise;
  let blob = await new Promise(res => c.toBlob(res, 'image/webp', 0.86));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise(res => c.toBlob(res, 'image/jpeg', JPEG_Q));
  page.cleanup();
  try { await DB.put('pages', { page: n, blob, w: c.width, h: c.height, ts: Date.now() }); }
  catch (e) { console.warn('idb quota', e); }
  PDFX.done.add(n);
  return blob;
}
function memUrl(n, blob) {
  if (PDFX.urls.has(n)) return PDFX.urls.get(n);
  const u = URL.createObjectURL(blob);
  PDFX.urls.set(n, u);
  if (PDFX.urls.size > 24) {
    const k = PDFX.urls.keys().next().value;
    URL.revokeObjectURL(PDFX.urls.get(k)); PDFX.urls.delete(k);
  }
  return u;
}
async function getBlobCached(n) {
  if (PDFX.mem.has(n)) return PDFX.mem.get(n);
  const rec = await DB.get('pages', n);
  if (rec && rec.blob) { PDFX.mem.set(n, rec.blob); return rec.blob; }
  return null;
}

const Q = { running: false, cur: 1 };
function queueCurrent(n) { Q.cur = n; startLoop(); }
function pickNext() {
  if (!pdfDoc) return null;
  const n = Q.cur || 1;
  if (!PDFX.done.has(n)) return n;
  for (let i = 1; i <= 12; i++) { const k = n + i; if (k <= pdfDoc.numPages && !PDFX.done.has(k)) return k; }
  for (let i = 1; i <= pdfDoc.numPages; i++) if (!PDFX.done.has(i)) return i;
  return null;
}
async function startLoop() {
  if (Q.running || !pdfDoc) return;
  Q.running = true; updateCacheBar();
  try {
    let guard = 0;
    while (guard++ < 3000) {
      const next = pickNext();
      if (!next) break;
      try {
        const blob = await renderPageBlob(next);
        PDFX.mem.set(next, blob);
        const it = spined[S.unit];
        if (S.view === 'read' && it && it.t === 'page') showPageImage(next, blob);
        updateCacheBar();
      } catch (e) { console.warn('render fail', next, e); await sleep(150); }
      await sleep(4);
      if (document.visibilityState === 'hidden') await sleep(800);
    }
  } finally { Q.running = false; updateCacheBar(); }
}
function updateCacheBar() {
  const bar = $('#cacheBar'), fill = $('#cacheFill');
  if (!bar) return;
  if (!pdfDoc) { bar.hidden = true; return; }
  const total = pdfDoc.numPages, done = PDFX.done.size;
  bar.hidden = (done >= total) && !Q.running;
  fill.style.width = (done / total * 100).toFixed(1) + '%';
  const meta = $('#pgMeta');
  if (meta && S.view === 'read' && spined[S.unit] && spined[S.unit].t === 'page') {
    meta.textContent = `책 ${spined[S.unit].p}쪽 · 준비 ${done}/${total}`;
  }
}

/* ─────────────────────── 데이터 인덱스 ─────────────────────── */
const DATA = window.EBOOK;
const SUBJ_NAME = {};
const PART_OF_PAGE = {};   // page -> {subj, part, ch, chTitle, partTitle}
const PART = {};           // "subj#no" -> part object (with questions)
const QALL = [];
const STAT = { questions: 0, keys: 0 };
const SUBJ_KEYS = {};

DATA.subjects.forEach(s => {
  SUBJ_NAME[s.key] = s.name;
  SUBJ_KEYS[s.key] = s.chapters.reduce((a, c) => a + c.keys.length, 0);
  STAT.keys += SUBJ_KEYS[s.key];
  s.parts.forEach(p => {
    PART[`${s.key}#${p.no}`] = p;
    STAT.questions += p.count;
    p.questions.forEach(q => { q._subj = s.key; q._partNo = p.no; q._ch = p.ch; QALL.push(q); });
    for (let pg = p.start; pg <= p.end; pg++) PART_OF_PAGE[pg] = { subj: s.key, part: p.no, ch: p.ch, chTitle: p.chTitle, partTitle: p.title };
  });
});
/* 책 전체 쪽수 (데이터의 마지막 PART 끝과 360쪽 중 큰 쪽) — 이어보기 위치 범위에 쓴다 */
const BOOK_PAGES = Math.max(...Object.keys(PART_OF_PAGE).map(Number), 360);

function buildSpine() {
  spined = [];
  const last = Math.max(...Object.keys(PART_OF_PAGE).map(Number), 360);
  for (let p = 1; p <= last; p++) {
    spined.push({ t: 'page', p });
    const info = PART_OF_PAGE[p];
    if (info) {
      const pt = PART[`${info.subj}#${info.part}`];
      if (pt && pt.end === p && pt.questions.length) spined.push({ t: 'quiz', subj: info.subj, part: info.part });
    }
  }
}
const unitOfPage = p => spined.findIndex(u => u.t === 'page' && u.p === p);
const unitOfQuiz = (sk, pn) => spined.findIndex(u => u.t === 'quiz' && u.subj === sk && u.part === pn);

/* 회독(싸이클)별로 고른 보기 — sels[0..4] = 1~5싸이클에서 고른 보기(0 = 아직 안 고름).
   예전 기록은 고른 보기를 하나(r.sel)만 들고 있었으므로, 그 값을 마지막으로 체크한
   싸이클에 넣어 그때 고른 답이 그 회독에 그대로 남게 한다. */
function blankRec() { return { c: [0, 0, 0, 0, 0], sels: [0, 0, 0, 0, 0], sel: 0, seen: 0 }; }
function normRec(r) {
  if (!r) return null;
  if (!Array.isArray(r.c) || r.c.length !== 5) {
    const c = [0, 0, 0, 0, 0];
    if (Array.isArray(r.c)) r.c.forEach((v, i) => { if (i < 5) c[i] = v; });
    r.c = c;
  }
  if (!Array.isArray(r.sels) || r.sels.length !== 5) {
    const sels = [0, 0, 0, 0, 0];
    const old = parseInt(r.sel, 10) || 0;
    if (old > 0) {
      let idx = 0;                       /* 체크한 싸이클이 없으면 1싸이클 */
      for (let i = 0; i < 5; i++) if (r.c[i]) idx = i;
      sels[idx] = old;
    }
    r.sels = sels;
  }
  return r;
}
function migrateState() { for (const id in S.q) normRec(S.q[id]); }

function qStat(q) {
  const r = normRec(S.q[q.id]);
  if (!r) return { seen: 0, ok: 0, no: 0, maybe: 0, c: [0, 0, 0, 0, 0] };
  const cl = S.cycle - 1;
  /* 진행률(기출 X/Y)도 지금 회독 기준으로 센다 */
  const seen = (r.c[cl] > 0 || (r.sels && r.sels[cl] > 0)) ? 1 : 0;
  return { seen, ok: r.c.filter(v => v === 1).length, no: r.c.filter(v => v === 2).length,
    maybe: r.c.filter(v => v === 3).length, c: r.c };
}
function partStat(sk, pn) {
  const p = PART[`${sk}#${pn}`];
  let seen = 0, no = 0, maybe = 0;
  p.questions.forEach(q => { const s = qStat(q); if (s.seen) seen++; if (s.no) no++; if (s.maybe) maybe++; });
  return { total: p.questions.length, seen, no, maybe };
}
function subjStat(sk) {
  const s = DATA.subjects.find(x => x.key === sk);
  let t = 0, seen = 0, no = 0, maybe = 0;
  s.parts.forEach(p => { const st = partStat(sk, p.no); t += st.total; seen += st.seen; no += st.no; maybe += st.maybe; });
  return { total: t, seen, no, maybe, pct: t ? Math.round(seen / t * 100) : 0 };
}
function overall() {
  let t = 0, seen = 0, no = 0, maybe = 0;
  DATA.subjects.forEach(s => { const st = subjStat(s.key); t += st.total; seen += st.seen; no += st.no; maybe += st.maybe; });
  return { total: t, seen, no, maybe };
}

/* ─────────────────────── 이어보기 ───────────────────────
   앱을 껐다 켜도 보던 화면으로 열고, 기출·오답노트는 누르던 그 문제부터 보여 준다.
   위치는 그 기기의 화면 크기에 달렸으므로 localStorage에만 저장한다(동기화 제외). */
let resumePending = false, posTouched = false, scrollTimer = null;
function headerOff() {
  const bar = $('.bar');
  return Math.round((bar ? bar.getBoundingClientRect().height : 0) + 6);
}
/* 지금 보고 있는 문제 카드(위쪽으로 지나간 마지막 카드)와 스크롤 위치를 기록 */
function trackPos() {
  if (S.view !== 'read' && S.view !== 'wrong' && S.view !== 'ex') return;
  const it = spined[S.unit];
  if (S.view === 'read' && (!it || it.t !== 'quiz')) return;
  S.scrollY = Math.round(window.scrollY || 0);
  const cards = $$('.qcard');
  if (cards.length) {
    const off = headerOff();
    let pick = cards[0];
    for (const c of cards) { if (c.getBoundingClientRect().top - off <= 2) pick = c; else break; }
    if (pick.dataset.qid) S.lastQid = pick.dataset.qid;
  } else S.lastQid = null;
  savePos();
}
/* 문제를 누르거나 풀이·회독·별표를 다룰 때 그 문제를 위치로 */
function markPos(qid) {
  if (qid) S.lastQid = qid;
  S.scrollY = Math.round(window.scrollY || 0);
  savePos();
}
/* 보던 화면·위치만 저장(작은 JSON) */
function savePos() {
  const view = S.view === 'set' ? ((S.setBack && S.setBack.view) || 'lib') : S.view;
  const key = [view, S.unit, S.lastQid || ''].join('|');
  if (key !== posKey) { posKey = key; S.posAt = Date.now(); }   /* 화면이 실제로 바뀐 때만 시각을 새로 찍는다 */
  try {
    localStorage.setItem(LSPOS, JSON.stringify({
      view, unit: S.unit, lastQid: S.lastQid || '', scrollY: Math.round(Number(S.scrollY) || 0),
      updatedAt: S.posAt || Date.now()
    }));
  } catch (e) { /* 저장 공간 부족 등 — 이어보기만 포기하고 계속 */ }
  schedulePosPush();
}
function restorePos() {
  const qid = S.lastQid, y = Math.round(Number(S.scrollY) || 0);
  const isQuiz = S.view === 'wrong' || (S.view === 'read' && spined[S.unit] && spined[S.unit].t === 'quiz');
  if (isQuiz && qid) {
    const card = document.getElementById('q-' + qid);
    if (card) {
      const top = card.getBoundingClientRect().top + (window.scrollY || 0) - headerOff();
      window.scrollTo(0, Math.max(0, Math.round(top)));
      return;
    }
  }
  if (y > 0) window.scrollTo(0, y);
}
/* 저장된 화면으로 열어도 되는지 — 이론 페이지는 PDF가 연결돼 있을 때만 */
function resumeView() {
  const v = S.view;
  if (v === 'cbt' || v === 'ex') return (window.CBT && CBT.canResume(v)) ? v : 'lib';
  if (v !== 'read' && v !== 'wrong') return 'lib';
  const it = spined[clamp(S.unit, 0, spined.length - 1)];
  if (!it) return 'lib';
  if (v === 'read' && it.t === 'page' && !hasPdfCache) return 'lib';
  return v;
}

/* ───────────── 다른 기기와 마지막 학습 위치 이어보기 (공용 POSURL) ─────────────
   이론 쪽 / 기출 PART / 오답노트 중 어디를 보던 중이었는지를 아이폰·아이패드·PC가 같은 칸에 적어 두고,
   앱을 열 때 서버 기록이 이 기기 기록보다 최신이면 그 자리로 이어서 연다.
   저장 값은 { view, page, unitId, qid, cyc, updatedAt } 뿐이고 화면 설정(배율·테마)은 이 기기에만 둔다. */
let posPushTimer = null;
let posKey = '';               /* 지금 적어 둔 위치의 서명(같은 자리면 다시 쓰지 않는다) */
let posSig = '';               /* 서버에 마지막으로 올린 위치 서명 */
let posMuteUntil = 0;          /* 서버 위치를 받아 연 직후에는 되쓰지 않는다 */
let posHoldUntil = 0;          /* 복원 직후 잠깐은 다시 그려도 그 자리를 지킨다 */

function posSnapshot() {
  if (S.view === 'set') return null;
  const o = { view: 'lib', page: clamp(Number(S.lastPage) || 1, 1, BOOK_PAGES), unitId: '', qid: '', cyc: S.cycle, updatedAt: Date.now() };
  if (S.view === 'cbt' || S.view === 'ex') {
    const x = window.CBT ? CBT.snapshot() : null;
    if (!x) return null;
    o.view = S.view; o.ex = x.ex; o.qid = S.lastQid || '';
  }
  else if (S.view === 'wrong') { o.view = 'wrong'; o.qid = S.lastQid || ''; }
  else if (S.view === 'read') {
    const it = spined[clamp(S.unit, 0, spined.length - 1)];
    if (!it) return o;
    if (it.t === 'page') { o.view = 'read'; o.page = it.p; }
    else { o.view = 'quiz'; o.page = it.p; o.unitId = `${it.subj}#${it.part}`; o.qid = S.lastQid || ''; }
  }
  return o;
}
const posSignature = o => [o.view, o.page, o.unitId, o.qid, o.cyc, o.ex || ''].join('|');

function schedulePosPush() {
  if (posPushTimer) clearTimeout(posPushTimer);
  posPushTimer = setTimeout(pushPos, 800);      /* 0.8초 디바운스 */
}
async function pushPos() {
  posPushTimer = null;
  const o = posSnapshot();
  if (!o) return;
  const sig = posSignature(o);
  if (sig === posSig) return;                                  /* 서버와 같은 자리면 쓰지 않는다 */
  if (Date.now() < posMuteUntil) {                             /* 방금 받은 위치를 되쓰던 중이면 조금 뒤에 */
    posPushTimer = setTimeout(pushPos, posMuteUntil - Date.now() + 60);
    return;
  }
  posSig = sig;
  try {
    await fetch(POSURL, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
  } catch (e) { posSig = ''; /* 다음 위치 저장 때 다시 시도 */ }
}

/* 서버에 있는 마지막 위치 — 이 기기 기록보다 최신일 때만 가져온다 */
async function pullRemotePos() {
  try {
    const r = await fetch(POSURL, { cache: 'no-store' });
    if (!r.ok) return null;
    const o = await r.json();
    if (!o || !o.view || !(Number(o.updatedAt) > 0)) return null;
    if (Number(o.updatedAt) <= Number(S.posAt || 0)) return null;   /* 이 기기 기록이 더 최신 */
    return o;
  } catch (e) { return null; }
}

/* 서버 위치를 이 화면으로 열어 준다. 열 수 없는 자리(PDF 없음 등)면 null */
function applyRemotePos(o) {
  posMuteUntil = Date.now() + 2000;
  const cyc = parseInt(o.cyc, 10);
  if (cyc >= 1 && cyc <= 5) S.cycle = cyc;
  if (o.view === 'read') {
    const p = clamp(parseInt(o.page, 10) || 1, 1, BOOK_PAGES);
    const u = unitOfPage(p);
    if (u < 0) return null;
    if (!hasPdfCache) { S.view = 'lib'; return { msg: `${p}쪽 PDF가 이 기기에 없어 서재로 열었어요` }; }
    S.unit = u; S.lastPage = p; S.view = 'read'; S.lastQid = null; S.scrollY = 0;
    return { msg: `${p}쪽부터 이어서 봅니다`, scroll: false };
  }
  if (o.view === 'quiz') {
    const unitId = String(o.unitId || '');
    const [sk, pn] = unitId.split('#');
    const u = unitOfQuiz(sk, parseInt(pn, 10));
    const part = PART[unitId];
    if (u < 0 || !part) return null;
    S.unit = u; S.view = 'read'; S.scrollY = 0; S.lastQid = o.qid || null;
    return { msg: `${SUBJ_NAME[sk]} PART ${pad2(part.no)} 기출부터 이어서 봅니다`, scroll: !!o.qid };
  }
  if (o.view === 'wrong') {
    S.view = 'wrong'; S.scrollY = 0; S.lastQid = o.qid || null;
    return { msg: '오답노트부터 이어서 봅니다', scroll: !!o.qid };
  }
  if (o.view === 'cbt' || o.view === 'ex') {
    const r = window.CBT ? CBT.applyPos(o) : null;
    if (!r) return null;
    S.view = o.view; S.scrollY = 0; S.lastQid = o.qid || null;
    return { msg: r.msg, scroll: !!o.qid };
  }
  if (o.view === 'lib') { S.view = 'lib'; return null; }
  return null;
}

async function resumeFromServer() {
  const o = await pullRemotePos();
  if (!o || posTouched) return;           /* 이미 사용자가 손댔다면 덮어쓰지 않는다 */
  const res = applyRemotePos(o);
  if (!res) return;
  S.posAt = Number(o.updatedAt) || Date.now();
  posHoldUntil = Date.now() + 4000;
  savePos();
  posSig = posSignature(posSnapshot() || { view: '', page: 0, unitId: '', qid: '', cyc: 0 });
  resumePending = !!res.scroll;
  render();
  if (res.msg) toast(res.msg);
}

/* ─────────────────────── 렌더 ─────────────────────── */
function render() {
  document.documentElement.className = S.theme === 'dark' ? 'dark' : '';
  document.documentElement.style.setProperty('--qfs', S.fontScale);
  $('#setup').hidden = !(!hasPdfCache || setupRequested);
  const sc = $('#setupClose'); if (sc) sc.hidden = !hasPdfCache;
  $('#foot').hidden = S.view !== 'lib';
  const stage = $('#stage');
  const curUnit = spined[clamp(S.unit, 0, spined.length - 1)];
  const paged = S.view === 'read' && !!curUnit && curUnit.t === 'page';
  /* 하단 페이저는 이론 보기에서는 쓰지 않는다(좌우 버튼은 페이지 양옆으로, 쪽수는 상단으로 이동).
     기출 보기에서만 이전/다음 · 기출 정보를 보여 준다. */
  $('#pager').hidden = !(S.view === 'read' && !!curUnit && curUnit.t === 'quiz');
  stage.className = 'view-' + S.view + (paged ? ' paged' : '');
  const hb = $('#homeBtn'); if (hb) hb.classList.toggle('on', S.view === 'lib');
  const sb = $('#setBtnTop'); if (sb) sb.classList.toggle('on', S.view === 'set');
  if (S.view === 'lib') stage.innerHTML = viewLib();
  else if (S.view === 'read') stage.innerHTML = viewRead();
  else if (S.view === 'wrong') stage.innerHTML = viewWrong();
  else if (S.view === 'cbt') stage.innerHTML = CBT.viewRounds();
  else if (S.view === 'ex') stage.innerHTML = CBT.viewExam();
  else if (S.view === 'set') stage.innerHTML = viewSet();
  /* 스크롤을 먼저 0으로 돌린 뒤에 잰다 — 스크롤 위치가 남아 있으면 페이지 상자의 가용 높이를 잘못 재게 된다 */
  /* 화면·단위가 바뀌는 이동(홈·목차·다른 PART)에서는 위치를 새로 잡는다 */
  if (!resumePending && (lastViewName !== S.view || lastViewUnit !== S.unit)) { S.scrollY = 0; S.lastQid = null; }
  window.scrollTo(0, 0);
  afterRender();
  if (S.view === 'read' && curUnit && curUnit.t === 'page') spreadMode = isLandscapeWide();
  /* 메뉴 숨김은 이론 페이지에서만 — 다른 화면으로 나오면 늘 다시 보이게 */
  if (!(S.view === 'read' && !!curUnit && curUnit.t === 'page')) chromeHidden = false;
  applyChrome();
  lastViewName = S.view; lastViewUnit = S.unit;
  if (resumePending) {
    resumePending = false;
    restorePos();
    /* 그림·글꼴이 늦게 자리 잡는 경우를 한 번 더 — 사용자가 손대기 전에만 */
    setTimeout(() => { if (!posTouched) restorePos(); }, 300);
    /* 그림·이미지 준비로 글이 늦게 자리 잡는 경우를 한 번 더 */
    setTimeout(() => { if (!posTouched) restorePos(); }, 900);
  } else if (posHoldUntil > Date.now() && !posTouched && (S.view === 'read' || S.view === 'wrong')) {
    /* 다른 기기 위치로 연 직후 동기화 등으로 한 번 더 그려질 때 스크롤이 풀리지 않게 */
    restorePos();
  }
}
let lastViewName = null, lastViewUnit = null;

let hasPdfCache = false, setupRequested = false;

/* ── 서재 ── */
function viewLib() {
  const o = overall();
  const it = spined[clamp(S.unit, 0, spined.length - 1)];
  let where = '1쪽부터';
  if (it && it.t === 'page') {
    const m = PART_OF_PAGE[it.p];
    where = m ? `${SUBJ_NAME[m.subj]} · ${m.partTitle} · ${it.p}쪽` : `${it.p}쪽`;
  } else if (it && it.t === 'quiz') {
    const p = PART[`${it.subj}#${it.part}`];
    where = `${SUBJ_NAME[it.subj]} · PART ${pad2(p.no)} ${p.title} · 기출`;
  }
  const subs = DATA.subjects.map((s, si) => {
    const st = subjStat(s.key);
    const keys = SUBJ_KEYS[s.key] || 0;
    return `<button class="subj-card" data-subj="${s.key}">
      <div class="subj-top">
        <span class="subj-no">0${si + 1}</span>
        <span class="subj-name">${s.name}</span>
        <span class="subj-pct">${st.seen}/${st.total}${st.no ? ` · ✕${st.no}` : ''}${st.maybe ? ` · △${st.maybe}` : ''}</span>
      </div>
      <div class="mini-bar"><i style="width:${st.pct}%"></i></div>
      <div class="subj-meta">CheatKey ${keys} · 기출 ${st.total}문제</div>
    </button>`;
  }).join('');
  return `<div class="lib">
    <div class="lib-hero">
      <div class="lib-kick">2027 개정판 · 전기기사 필기</div>
      <h2 class="lib-title">치트키<br>전자책 + 회독 기출</h2>
      <p class="lib-sub">이론 360쪽 · CheatKey ${STAT.keys}개 · 기출 ${o.total}문제</p>
      <div class="lib-stats">
        <div><b>${o.total}</b><span>기출 문제</span></div>
        <div><b>${o.seen}</b><span>${S.cycle}싸이클 푼 문제</span></div>
        <div><b>${o.no + o.maybe}</b><span>다시 볼 문제</span></div>
      </div>
      <div class="btnrow">
        <button class="btn primary" id="resumeBtn">이어서 읽기</button>
        <button class="btn" id="tocBtn2">목차</button>
      </div>
      <p class="lib-sub" style="margin-top:10px;font-size:12px">${escapeHtml(where)}</p>
    </div>

    ${window.CBT ? CBT.libSection() : ''}

    <div class="sec-h"><b>과목</b><span class="rule"></span></div>
    ${subs}

    <div class="sec-h"><b>저장 상태</b><span class="rule"></span></div>
    <div class="subj-card" style="cursor:default">
      <div class="subj-top"><span class="subj-name" style="font-size:15px">PDF 페이지 이미지</span>
        <span class="subj-pct">${PDFX.done.size}/${PDFX.total}</span></div>
      <div class="mini-bar"><i style="width:${(PDFX.done.size / PDFX.total * 100).toFixed(1)}%"></i></div>
      <p class="lib-sub" style="margin:8px 0 0;font-size:12px">${hasPdfCache ? '이 기기에 저장됨 · 인터넷 없이 열립니다' : 'PDF를 연결하면 이론이 열립니다'}</p>
      <div class="btnrow">
        <button class="btn sm" id="reconnectBtn">PDF 다시 연결</button>
        <button class="btn sm" id="setBtn">설정</button>
      </div>
    </div>
  </div>`;
}

/* ── 읽기 ── */
function viewRead() {
  const it = spined[clamp(S.unit, 0, spined.length - 1)];
  if (!it) return `<div class="lib"><p class="lib-sub">책을 준비하고 있어요.</p></div>`;
  return it.t === 'page' ? viewPage(it) : viewQuiz(it);
}

function viewPage(it) {
  const pages = spreadPages(it.p);
  const lead = pages[0], last = pages[pages.length - 1];
  /* 이 페이지에 해당하는 PART — 두 쪽이 걸치면 왼쪽(보고 있는 쪽) 기준 */
  const m = PART_OF_PAGE[it.p] || PART_OF_PAGE[lead];
  const part = m ? PART[`${m.subj}#${m.part}`] : null;
  /* 페이지 위 머리줄: 과목 · PART 이름 + 그 PART 기출 바로가기 + 페이지 크기 조절.
     우측 고정 레일을 없앴으므로 PART 기출 이동은 이 한 줄에서 바로 누를 수 있게 한다. */
  const pz = `<div class="pzgrp" id="pzGrp" role="group" aria-label="페이지 크기 조절">
        <button id="pzOut" aria-label="페이지 축소" title="축소">−</button>
        <span class="pzval" id="pzVal" aria-live="polite">맞춤</span>
        <button id="pzIn" aria-label="페이지 확대" title="확대">+</button>
        <button class="pzfit" id="pzFit" aria-label="화면에 맞추기" title="화면맞춤으로 되돌리기">화면맞춤</button>
      </div>`;
  const gq = (part && part.questions.length)
    ? `<button class="gchip" data-quiz="${m.subj}#${m.part}" aria-label="이 PART 기출 ${part.questions.length}문제로 이동">기출 <b>${part.questions.length}</b> →</button>` : '';
  /* 기출에서 '이론 보기'로 들어온 경우에는 같은 자리에 돌아가기 칩을 둔다 */
  const backChip = S.returnTo != null ? '<button class="gchip back" id="backChip">← 기출로</button>' : '';
  const head = `<div class="pghead">
      ${m ? `<span class="tag">${escapeHtml(SUBJ_NAME[m.subj])}</span>
      <span class="t">${escapeHtml(m.partTitle)}</span>` : '<span class="t"></span>'}
      ${backChip || gq}
      ${pz}
    </div>`;
  const leaves = pages.map(n => `<div class="leaf" data-page="${n}">
            <img id="pgImg-${n}" alt="${n}쪽" hidden>
          </div>`).join('');
  const lbl = lead === last ? `${lead}쪽` : `${lead}–${last}쪽`;
  return `<div class="reader">
    <div class="pagecol">
      ${head}
      <div class="sheet">
        <div class="pagewrap" id="pw">
          <div class="loading" id="pgLoading"><div class="spin"></div><span>${lbl} 불러오는 중…</span></div>
          <div class="bookrow${pages.length > 1 ? ' two' : ''}">${leaves}</div>
        </div>
      </div>
    </div>
  </div>
  <button class="sidenav prev" id="sidePrev" aria-label="이전 쪽">‹</button>
  <button class="sidenav next" id="sideNext" aria-label="다음 쪽">›</button>`;
}

function viewQuiz(it) {
  const sp = DATA.subjects.find(x => x.key === it.subj);
  const p = PART[`${it.subj}#${it.part}`];
  const keyLabel = pLabel(p);
  const f = S.filters[`${it.subj}#${it.part}`] || 'all';
  const counts = filterCounts(p);
  const chips = [
    ['all', '전체', counts.all],
    ['wrong', '✕·△ 다시 볼 문제', counts.wrong],
    ['todo', `이번 싸이클 미풀이`, counts.todo]
  ].concat([0, 1, 2, 3, 4].map(i => ['c' + (i + 1), `${i + 1}싸이클 ✕·△`, counts.cyc[i]]))
    .map(([id, label, n]) => `<button class="fchip${f === id ? ' on' : ''}" data-f="${id}">${label}<span class="badge">${n}</span></button>`).join('');
  const cycSeg = [1, 2, 3, 4, 5].map(i => `<button data-cy="${i}" class="${S.cycle === i ? 'on' : ''}">${i}싸이클</button>`).join('');
  return `<div class="quiz-sec">
    <div class="qtop">
      <div class="quiz-hd">
        <span class="kh">기출</span>
        <h2>PART ${pad2(p.no)} · ${escapeHtml(p.title)}</h2>
        <span class="cnt">${p.questions.length}문제</span>
      </div>
      <div class="quiz-sub">
        ${escapeHtml(sp.name)} · ${escapeHtml(p.chTitle)} · ${escapeHtml(keyLabel)}
        <button class="hbtn" data-theory="${p.start}">이론 보기 p.${p.start}</button>
      </div>
    </div>
    <div class="qbar">
      <div class="cyclebar">
        <span class="cbl">학습 싸이클</span>
        <div class="seg cycseg">${cycSeg}</div>
      </div>
      <div class="filters" id="qFilters">${chips}</div>
    </div>
    ${CYC_LEGEND}
    <div id="qlist"></div>
  </div>`;
}

function pLabel(p) {
  if (!p.keys.length) return '이론';
  if (p.keys.length === 1) return `CheatKey ${p.keys[0].no} ${p.keys[0].title}`;
  const a = p.keys[0].no, b = p.keys[p.keys.length - 1].no;
  return `CheatKey ${a}–${b}`;
}

function filterCounts(p) {
  const cl = S.cycle - 1;
  const c = { all: p.questions.length, wrong: 0, todo: 0, cyc: [0, 0, 0, 0, 0] };
  p.questions.forEach(q => {
    const r = normRec(S.q[q.id]);
    if (!r) { c.todo++; return; }
    if (r.c.some(needReview)) c.wrong++;   /* 틀림(✕)과 애매(△)를 함께 센다 */
    if (!r.c[cl]) c.todo++;            /* 지금 싸이클에서 아직 안 푼 문제 */
    r.c.forEach((v, i) => { if (needReview(v)) c.cyc[i]++; });
  });
  return c;
}
function matchFilter(q, f, p) {
  const r = S.q[q.id];
  const cl = S.cycle - 1;
  if (f === 'all') return true;
  if (f === 'todo') return !r || !r.c[cl];
  if (f === 'wrong') return !!r && r.c.some(needReview);
  if (f.startsWith('c')) return !!r && needReview(r.c[parseInt(f.slice(1), 10) - 1]);
  return true;
}

function qCard(q, idx, opts) {
  const cl = S.cycle - 1;
  const r = normRec(S.q[q.id]) || blankRec();
  /* 지금 싸이클에서 고른 보기만 정답/오답으로 보여 준다 (다른 회독의 답은 숨김) */
  const curSel = r.sels[cl] || 0;
  const curSolved = curSel > 0;
  const num = pad3(idx + 1);
  const cyc = r.c.map((v, i) =>
    `<button data-cyc="${i + 1}" class="${cycCls(v)}" aria-label="${i + 1}싸이클 ${cycWord(v)}">${cycMark(v)}</button>`).join('');
  const cycLabels = r.c.map((_, i) => `<span>${i + 1}싸이클</span>`).join('');
  const choices = q.choices.map((c, i) => {
    const isSel = curSel === i + 1, isAns = q.ans === i + 1;
    let cls = '';
    if (curSolved && isAns) cls = 'correct';
    else if (curSolved && isSel) cls = 'wrong';
    return `<li data-ch="${i + 1}" class="${cls}"><span class="no">${'①②③④'[i]}</span><span class="tx">${c}</span></li>`;
  }).join('');
  const sol = q.sol || {};
  const steps = (sol.steps || []).map(st => `<div class="step">${st}</div>`).join('');
  const point = (sol.point || []).map(x => `<div class="point">${x}</div>`).join('');
  const vid = q.video || sol.video;
  const verdict = !curSolved ? '' : `<span class="verdict ${curSel === q.ans ? 'ok' : 'no'}">${curSel === q.ans ? '정답' : '오답'}</span>`;
  const dv = opts && opts.derived ? `<div class="qtagline">${escapeHtml(SUBJ_NAME[q._subj])} · PART ${pad2(q._partNo)} · ${escapeHtml(q.partTitle)}</div>` : '';
  return `<article class="qcard${curSolved ? ' answered' : ''}" id="q-${q.id}" data-qid="${q.id}" data-part="${q._subj}#${q._partNo}">
    <div class="qhead">
      <div class="qno">${num.slice(0, -1)}<em>${num.slice(-1)}</em></div>
      <div class="mid">
        <div class="src">${escapeHtml(q.tag || '')}</div>
        ${dv}
      </div>
      <div class="hd-check">
        <div class="lab">회독</div>
        <div class="cyc">${cyc}</div>
        <div class="cyc-labels">${cycLabels}</div>
      </div>
    </div>
    <div class="qtext">${q.q}</div>
    ${q.fig ? '<figure class="figwrap">' + q.fig + '</figure>' : ''}
    <ul class="chs">${choices}</ul>
    <div class="actrow">
      <button class="hintbtn" data-hint="1" aria-expanded="false">접근법</button>
      <button class="solbtn" data-sol="1" aria-expanded="false"><span>풀이</span><span>▾</span></button>
      ${vid ? `<a class="vbtn" href="${vid}" target="_blank" rel="noopener">▶ 영상</a>` : ''}
      <button class="star${S.stars[q.id] ? ' on' : ''}" data-star="1" aria-label="별표">${S.stars[q.id] ? '★' : '☆'}</button>
      ${verdict}
    </div>
    <div class="qbody">
      <div class="approach" hidden>
        <span class="lb">접근법</span>
        <span><b>${escapeHtml(q.tag || '')}</b> — ${q.approach || '관련 공식을 떠올린 뒤 보기를 비교해 보세요.'}</span>
      </div>
      <div class="sol" hidden>
        <div class="ansbar"><span class="al">정답</span><span class="an">${'①②③④'[q.ans - 1] || ''}</span><span class="av">${sol.ans || ''}</span></div>
        ${steps}
        ${point}
        ${vid ? `<a class="vlink" href="${vid}" target="_blank" rel="noopener">▶ 영상 해설 바로가기</a>` : ''}
      </div>
    </div>
    <div class="qfoot">
      <button class="hbtn" data-theory="${PART[`${q._subj}#${q._partNo}`].start}">이론 ${PART[`${q._subj}#${q._partNo}`].start}쪽</button>
      <button class="hbtn" data-quiz="${q._subj}#${q._partNo}">이 PART 기출 전체</button>
    </div>
  </article>`;
}

/* ── 오답노트 ── */
function viewWrong() {
  if (window.CBT && CBT.wrongScope() === 'cbt') return CBT.wrongView();
  const f = S.filters['__wrong'] || 'wrong';
  const cyc = f.startsWith('c') ? parseInt(f.slice(1), 10) : 0;
  const picked = QALL.filter(q => {
    const r = S.q[q.id];
    if (f === 'todo') return !r || !r.c[S.cycle - 1];
    if (f === 'all') return true;
    if (cyc) return r && needReview(r.c[cyc - 1]);
    return r && r.c.some(needReview);
  });
  const chips = [['wrong', '✕·△ 모두'], ['todo', '이번 싸이클 미풀이']]
    .concat([0, 1, 2, 3, 4].map(i => ['c' + (i + 1), `${i + 1}싸이클 ✕·△`]))
    .map(([id, label]) => `<button class="fchip${f === id ? ' on' : ''}" data-wf="${id}">${label}</button>`).join('');
  let body = '';
  if (!picked.length) {
    body = `<div class="quiz-empty">${f === 'wrong' ? '아직 틀린·애매한 문제가 없어요.' : '모두 풀었어요.'}</div>`;
  } else {
    DATA.subjects.forEach(s => {
      const rows = picked.filter(q => q._subj === s.key);
      if (!rows.length) return;
      body += `<div class="sec-h"><b>${escapeHtml(s.name)}</b><span class="rule"></span><span class="subj-pct">${rows.length}</span></div>`;
      s.parts.forEach(p => {
        const qs = rows.filter(q => q._partNo === p.no);
        if (!qs.length) return;
        body += `<div class="pbar"><span>PART ${pad2(p.no)}</span> ${escapeHtml(p.title)}<em>${qs.length}</em></div>`;
        qs.forEach(q => { body += qCard(q, p.questions.indexOf(q), { derived: true }); });
      });
    });
  }
  return `<div class="quiz-sec">
    <div class="quiz-hd"><span class="kh">오답</span><h2>오답노트</h2><span class="cnt">${picked.length + (window.CBT && CBT.wrongScope() === 'both' ? CBT.wrongTotal() : 0)}문제</span></div>
    <div class="quiz-sub">틀린 문제(✕)와 애매한 문제(△)를 함께 모아 이어서 풀 수 있어요.</div>
    ${window.CBT ? CBT.wrongTabs() : ''}
    <div class="filters">${chips}</div>
    ${CYC_LEGEND}
    ${body}
    ${window.CBT && CBT.wrongScope() === 'both' ? CBT.wrongBody() : ''}
  </div>`;
}

/* ── 설정 ── */
function viewSet() {
  const t = S.theme === 'dark' ? 'dark' : 'paper';
  const bk = S.setBack && S.setBack.view !== 'set' ? S.setBack : null;
  const backLabel = bk ? (bk.view === 'lib' ? '← 서재로 돌아가기'
    : bk.view === 'wrong' ? '← 오답노트로 돌아가기'
    : bk.view === 'read' ? (spined[bk.unit] && spined[bk.unit].t === 'quiz' ? '← 기출로 돌아가기' : `← ${bk.unit && spined[bk.unit] && spined[bk.unit].t === 'page' ? spined[bk.unit].p + '쪽' : '이론'}으로 돌아가기`)
    : '← 돌아가기') : '← 돌아가기';
  return `<div class="sheet-card">
    <div class="quiz-hd"><span class="kh">설정</span><h2>읽기 설정</h2></div>
    <div class="set-row"><b>화면</b>
      <span class="seg" id="themeSeg">
        <button data-t="paper" class="${t === 'paper' ? 'on' : ''}">종이</button>
        <button data-t="dark" class="${t === 'dark' ? 'on' : ''}">다크</button>
      </span></div>
    <div class="set-row"><b>기출 글씨</b>
      <span class="seg" id="fsSeg">
        <button data-f="1" class="${S.fontScale == 1 ? 'on' : ''}">보통</button>
        <button data-f="1.08" class="${S.fontScale == 1.08 ? 'on' : ''}">크게</button>
        <button data-f="1.16" class="${S.fontScale == 1.16 ? 'on' : ''}">아주 크게</button>
      </span></div>
    <div class="set-row"><b>PDF 페이지 이미지</b><span class="subj-pct">${PDFX.done.size}/${PDFX.total}</span></div>
    <div class="set-row"><b>동기화</b><span class="subj-pct" id="setSync">${escapeHtml(syncLabel)}</span></div>
    <div class="btnrow">
      <button class="btn" id="reconnectBtn2">PDF 다시 연결</button>
      <button class="btn ghost" id="clearPages">이미지 캐시 비우기</button>
    </div>
    <p class="lib-sub" style="font-size:12px;margin-top:14px">
      회독 기록은 이 기기에 저장되고, 아이폰·아이패드가 같은 경로로 맞춰집니다.<br>
      브라우저 데이터를 지우면 회독 기록과 PDF 캐시가 함께 사라집니다.</p>
    <div class="btnrow"><button class="btn ghost sm" id="backBtn">${backLabel}</button></div>
  </div>`;
}

/* ─────────────────────── 후처리 ─────────────────────── */
function afterRender() {
  const bar = $('#barTitle');
  const bp = $('#barPg');
  if (S.view === 'read') {
    const it = spined[S.unit];
    if (it && it.t === 'page') {
      const pages = spreadPages(it.p);
      const lead = pages[0], last = pages[pages.length - 1];
      const m = PART_OF_PAGE[it.p] || PART_OF_PAGE[lead];
      bar.textContent = m ? SUBJ_NAME[m.subj] : '치트키 27';
      /* 쪽수는 상단 과목 제목 바로 옆에 — 2쪽이면 32–33 처럼 */
      const lbl = lead === last ? `${lead}` : `${lead}–${last}`;
      if (bp) { bp.hidden = false; bp.textContent = `${lbl}/${bookTotal()}`; }
      const fb = $('#pgFloat'); if (fb) fb.textContent = `${lbl} / ${bookTotal()}`;
      const sp = $('#sidePrev'), sn = $('#sideNext');
      if (sp) sp.disabled = (pageTarget(-1) == null && S.unit <= 0);
      if (sn) sn.disabled = (pageTarget(1) == null && S.unit >= spined.length - 1);
      if (!localStorage.getItem('ebook2027.chromeHint')) {
        localStorage.setItem('ebook2027.chromeHint', '1');
        setTimeout(() => toast('책 가운데를 한 번 탭하면 위 메뉴가 숨어요'), 700);
      }
    } else if (it && it.t === 'quiz') {
      bar.textContent = `${SUBJ_NAME[it.subj]} 기출`;
      if (bp) bp.hidden = true;
    }
    renderPager();
    if (it && it.t === 'page') {
      const pages = spreadPages(it.p);
      schedulePageZoom();
      pages.forEach(n => loadLeafInto(n));
    }
    if (it && it.t === 'quiz') renderQuizList();
  } else if (S.view === 'wrong') { bar.textContent = '오답노트'; if (bp) bp.hidden = true; }
  else if (S.view === 'cbt') { bar.textContent = '과년도 기출'; if (bp) bp.hidden = true; }
  else if (S.view === 'ex') { bar.textContent = CBT.examTitle(); if (bp) bp.hidden = true; }
  else if (S.view === 'set') { bar.textContent = '설정'; if (bp) bp.hidden = true; }
  else { bar.textContent = '전기기사 필기 치트키'; if (bp) bp.hidden = true; }
  bindCommon();
  if (window.CBT) CBT.after();
}

function renderPager() {
  const it = spined[S.unit];
  if (!it || it.t !== 'quiz') return;
  const lab = $('#pgLabel'), meta = $('#pgMeta');
  const p = PART[`${it.subj}#${it.part}`];
  if (lab) lab.textContent = '기출';
  if (meta) meta.textContent = `${SUBJ_NAME[it.subj]} · PART ${pad2(p.no)} · ${p.count}문제`;
  const pb = $('#prevBtn'), nb = $('#nextBtn');
  if (pb) pb.disabled = S.unit <= 0;
  if (nb) nb.disabled = S.unit >= spined.length - 1;
}

async function loadLeafInto(n) {
  let img = document.getElementById('pgImg-' + n);
  if (!img) return;
  const cached = await getBlobCached(n);
  img = document.getElementById('pgImg-' + n);        /* 그 사이 다시 그려졌을 수 있다 */
  if (!img) return;
  if (cached) { paintLeaf(img, n, cached); return; }
  queueCurrent(n);
  const doc = await ensurePdfDoc();
  if (!doc) { const ld = $('#pgLoading'); if (ld) ld.innerHTML = '<span>PDF를 먼저 연결해 주세요.</span>'; return; }
  try {
    const b = await renderPageBlob(n);
    PDFX.mem.set(n, b);
    img = document.getElementById('pgImg-' + n);
    if (img) paintLeaf(img, n, b);
    updateCacheBar();
  } catch (e) {
    const ld = $('#pgLoading');
    if (ld) ld.innerHTML = '<span>이 쪽을 열지 못했어요. 설정에서 PDF를 다시 연결해 주세요.</span>';
  }
}
/* 화면에 놓아 둔 한 장을 그리고, 이 펼침의 모든 장이 끝나면 로딩 표시를 치운다 */
function paintLeaf(img, n, blob) {
  if (!img || img.dataset.painted === '1') return;
  img.dataset.painted = '1';
  img.onload = () => {
    img.hidden = false;
    img.dataset.done = '1';
    leafDone(); schedulePageZoom();
  };
  img.onerror = () => { img.dataset.done = '1'; leafDone(); };
  img.src = memUrl(n, blob);
}
function leafDone() {
  const ld = $('#pgLoading');
  if (!ld) return;
  const imgs = $$('#pw img');
  if (imgs.length && imgs.every(i => i.dataset.done === '1')) ld.style.display = 'none';
}
function showPageImage(n, blob) {
  const img = document.getElementById('pgImg-' + n);
  if (img) paintLeaf(img, n, blob);
}

/* ─────── 이론 페이지 크기 조절 ───────
   기본은 '화면맞춤'(스크롤 없이 한 장이 전부 보임). − / + 는 맞춤 크기 기준 배율,
   가로:세로 비율은 원본 그대로 유지하며, 배율은 localStorage(S)에 저장된다. */
const PZ_STEPS = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5, 3];
const PZ_MIN = PZ_STEPS[0], PZ_MAX = PZ_STEPS[PZ_STEPS.length - 1];

/* 지금 페이지 상자가 쓸 수 있는 폭·높이 (상단 바 아래 ~ 화면 바닥의 safe-area 위)
   두 값을 모두 '뷰포트 기준'getBoundingClientRect로 재서 차이를 낸다.
   (예전에는 페이지 상자만 문서 좌표(top+scrollY)로 바꾸고 페이저는 뷰포트 좌표로 둬서,
    스크롤이 조금이라도 남아 있으면 가용 높이가 줄어 배율이 달라 보였다.)
   하단 페이저가 없어진 이론 보기에서는 화면 바닥까지를 그대로 쓴다. */
function pageBox() {
  const pw = $('#pw');
  if (!pw) return null;
  const wr = pw.getBoundingClientRect();
  const top = Math.max(0, Math.floor(wr.top));
  /* body의 padding-bottom이 곧 env(safe-area-inset-bottom) — 홈 인식줄 아래로는 그리지 않는다 */
  const cs = getComputedStyle(document.body);
  const sa = parseFloat(cs.paddingBottom) || 0;
  const sheet = pw.closest('.sheet');
  const padB = sheet ? (parseFloat(getComputedStyle(sheet).paddingBottom) || 0) : 0;
  const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight || document.documentElement.clientHeight;
  return {
    availW: Math.max(80, Math.floor(pw.clientWidth)),
    availH: Math.max(120, Math.floor(Math.min(vh, window.innerHeight || vh) - sa - top - padB - 2))
  };
}
const PAGE_GAP = 6;

/* 좌우 넘김 버튼을 책 페이지의 왼쪽·오른쪽 옆(세로 가운데)에 둔다.
   페이지 옆에 빈 자리가 있으면 바깥에 나란히, 좁은 화면(아이폰 세로)에서는
   페이지 가장자리 안쪽에 얇고 반투명하게 붙인다. */
function placeSidenav() {
  const prev = $('#sidePrev'), next = $('#sideNext'), pw = $('#pw');
  if (!prev || !next || !pw) return;
  const row = $('#pw .bookrow');
  const img = $('#pw img:not([hidden])');
  const box = (row && row.getBoundingClientRect().width > 40) ? row : (img || pw);
  if (!box) return;
  const r = box.getBoundingClientRect();
  const W = window.innerWidth || document.documentElement.clientWidth;
  const bw = prev.offsetWidth || 34, gap = 6;
  let L = Math.round(r.left - bw - gap);
  const tight = L < 2;
  if (tight) L = Math.max(2, Math.round(r.left) + 1);
  let R = Math.round(r.right + gap);
  if (R + bw > W - 2) R = Math.min(W - 2 - bw, Math.round(r.right) - 1 - bw);
  prev.classList.toggle('tight', tight);
  next.classList.toggle('tight', tight);
  prev.style.left = Math.max(2, L) + 'px';
  next.style.left = Math.max(2, R) + 'px';
}

function updatePzControls(atFit) {
  const val = $('#pzVal'); if (val) val.textContent = atFit ? '맞춤' : Math.round(S.pzoom * 100) + '%';
  const fitBtn = $('#pzFit'); if (fitBtn) fitBtn.disabled = atFit;
  const outBtn = $('#pzOut'); if (outBtn) outBtn.disabled = S.pzoom <= PZ_MIN + 0.001;
  const inBtn = $('#pzIn'); if (inBtn) inBtn.disabled = S.pzoom >= PZ_MAX - 0.001;
}

function applyPageZoom() {
  const pw = $('#pw');
  if (!pw) return;
  const box = pageBox();
  if (!box) return;

  /* 확대 상태에서 다시 재는 경우(회전·리사이즈·재시작) 보던 지점을 유지 */
  let cx = null, cy = null;
  if (pw.scrollWidth > pw.clientWidth + 1) cx = (pw.scrollLeft + pw.clientWidth / 2) / pw.scrollWidth;
  if (pw.scrollHeight > pw.clientHeight + 1) cy = (pw.scrollTop + pw.clientHeight / 2) / pw.scrollHeight;

  pw.style.height = box.availH + 'px';
  updatePzControls(Math.abs(S.pzoom - 1) < 0.001);

  /* 놓여 있는 장(1장 또는 2장)을 한 판으로 보고 함께 맞춘다 — 높이는 같은 높이, 폭은 비율대로 */
  const imgs = $$('#pw img').filter(i => i.naturalWidth);
  if (imgs.length) {
    const row = $('#pw .bookrow');
    const gap = row ? (parseFloat(getComputedStyle(row).columnGap) || 0) : 0;
    const gaps = gap * (imgs.length - 1);
    const sumW = imgs.reduce((a, i) => a + i.naturalWidth, 0);
    const maxH = Math.max.apply(null, imgs.map(i => i.naturalHeight));
    /* 가로 폭에서도, 세로 높이에서도 넘치지 않는 배율 — 두 장이 함께 들어간다 */
    const fit = Math.min((box.availW - gaps) / sumW, box.availH / maxH);
    imgs.forEach(i => {
      const w = Math.max(40, Math.floor(i.naturalWidth * fit * S.pzoom));
      i.style.maxWidth = 'none';
      i.style.width = w + 'px';
      i.style.height = 'auto';          // 원본 비율 그대로 (찌그러짐 없음)
    });
  }

  if (cx != null && pw.scrollWidth > pw.clientWidth + 1) pw.scrollLeft = cx * pw.scrollWidth - pw.clientWidth / 2;
  if (cy != null && pw.scrollHeight > pw.clientHeight + 1) pw.scrollTop = cy * pw.scrollHeight - pw.clientHeight / 2;
  placeSidenav();
}

/* 레이아웃이 늦게 확정되는 곳(iOS 사파리의 상태바·툴바, 글꼴, 이미지 디코딩)에서도
   같은 배율로 수렴하도록 여러 번 다시 잰다. 마지막 회차 값이 남는다. */
let pzTimers = [];
function schedulePageZoom() {
  pzTimers.forEach(clearTimeout);
  pzTimers = [];
  const run = () => {
    if (document.visibilityState === 'hidden') return;
    const it = spined[S.unit];
    if (S.view === 'read' && it && it.t === 'page') applyPageZoom();
  };
  run();
  [60, 220, 700].forEach(ms => pzTimers.push(setTimeout(run, ms)));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(run).catch(() => {});
}

/* 배율 변경: 확대 상태에서는 보던 지점(가운데)을 유지한다 */
function setPageZoom(z) {
  S.pzoom = clamp(Math.round(z * 1000) / 1000, PZ_MIN, PZ_MAX);
  S.pzTs = Date.now();          // 기기끼리 마지막에 맞춘 배율을 이긴 것으로 본다
  saveState();
  applyPageZoom();
}

function pzStep(dir) {
  let i = PZ_STEPS.findIndex(v => Math.abs(v - S.pzoom) < 0.001);
  if (i < 0) {
    i = PZ_STEPS.findIndex(v => v > S.pzoom);
    if (i < 0) i = PZ_STEPS.length - 1;
    else if (dir < 0) i = Math.max(0, i - 1);
  } else {
    i = clamp(i + dir, 0, PZ_STEPS.length - 1);
  }
  setPageZoom(PZ_STEPS[i]);
}

let pzResizeTimer = null;
function onViewportResize() {
  clearTimeout(pzResizeTimer);
  pzResizeTimer = setTimeout(() => {
    const it = spined[S.unit];
    if (!(S.view === 'read' && it && it.t === 'page')) return;
    /* 가로↔세로로 돌리면 1쪽↔2쪽 펼침이 바뀌므로 그릴 것도 바꾼다 */
    if (spreadMode !== null && spreadMode !== isLandscapeWide()) { render(); return; }
    schedulePageZoom();
  }, 120);
}

function renderQuizList() {
  const list = $('#qlist');
  if (!list) return;
  const it = spined[S.unit];
  if (!it || it.t !== 'quiz') return;
  const p = PART[`${it.subj}#${it.part}`];
  const f = S.filters[`${it.subj}#${it.part}`] || 'all';
  const qs = p.questions.filter(q => matchFilter(q, f, p));
  if (!qs.length) { list.innerHTML = `<div class="quiz-empty">${f === 'all' ? '이 PART에는 기출이 없어요.' : '이 필터에 해당하는 문제가 없어요.'}</div>`; return; }
  list.innerHTML = qs.map(q => qCard(q, p.questions.indexOf(q))).join('');
  bindCards();
}

/* ─────────────────────── 이벤트 ─────────────────────── */
function bindCommon() {
  const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
  on('#resumeBtn', () => { S.view = 'read'; render(); });
  on('#tocBtn2', openDrawer);
  on('#reconnectBtn', () => { setupRequested = true; render(); });
  on('#setBtn', () => openSettings());
  on('#setBtnTop', () => openSettings());
  on('#homeBtn', () => goHome());
  on('#backBtn', () => {
    const bk = S.setBack;
    S.setBack = null;
    if (bk && bk.view && bk.view !== 'set') { S.view = bk.view; if (bk.unit != null) S.unit = bk.unit; render(); }
    else { S.view = 'lib'; render(); }
  });
  on('#reconnectBtn2', () => { setupRequested = true; S.view = 'lib'; render(); });
  on('#sidePrev', () => turn(-1));
  on('#sideNext', () => turn(1));
  on('#chromeBtn', toggleChrome);
  on('#pzOut', () => pzStep(-1));
  on('#pzIn', () => pzStep(1));
  on('#pzFit', () => setPageZoom(1));
  on('#backChip', () => { const u = S.returnTo; S.returnTo = null; if (u != null) { S.unit = u; render(); } });
  on('#clearPages', async () => {
    if (!confirm('기기에 저장한 이론 페이지 이미지를 모두 지울까요? (회독 기록은 남습니다)')) return;
    await DB.clear('pages'); PDFX.done.clear(); PDFX.mem.clear();
    for (const u of PDFX.urls.values()) URL.revokeObjectURL(u);
    PDFX.urls.clear();
    toast('이미지 캐시를 비웠어요'); render();
  });
  $$('#themeSeg button').forEach(b => b.onclick = () => { S.theme = b.dataset.t; saveState(false); render(); });
  $$('#fsSeg button').forEach(b => b.onclick = () => { S.fontScale = parseFloat(b.dataset.f); saveState(false); render(); });
  $$('[data-subj]').forEach(b => b.onclick = () => {
    const s = DATA.subjects.find(x => x.key === b.dataset.subj);
    const p = s.parts.find(x => x.count) || s.parts[0];
    S.unit = unitOfPage(p.start); S.view = 'read'; saveState(); render(); openDrawer();
  });
  $$('.cyclebar .seg button').forEach(b => b.onclick = () => {
    S.cycle = parseInt(b.dataset.cy, 10);
    saveState(false);
    $$('.cyclebar .seg button').forEach(x => x.classList.toggle('on', x === b));
    refreshFilterCounts();
    /* 문제 카드도 그 싸이클 기준으로 다시 그린다 — 새 싸이클에서는 고른 보기·정답 표시가
       없던 문제로 보이고, 되돌아가면 그 회독에서 고른 답이 그대로 보인다 */
    const it = spined[S.unit];
    if (S.view === 'wrong') render();
    else if (S.view === 'read' && it && it.t === 'quiz') renderQuizList();
    toast(`${S.cycle}싸이클로 기록합니다`);
  });
  $$('#qFilters .fchip').forEach(b => b.onclick = () => {
    const it = spined[S.unit];
    if (!it || it.t !== 'quiz') return;
    S.filters[`${it.subj}#${it.part}`] = b.dataset.f;
    saveState(false);
    $$('#qFilters .fchip').forEach(x => x.classList.toggle('on', x === b));
    renderQuizList();
  });
  $$('[data-wf]').forEach(b => b.onclick = () => { S.filters['__wrong'] = b.dataset.wf; saveState(false); render(); });
  $$('[data-theory]').forEach(b => b.onclick = () => {
    S.returnTo = S.unit;
    S.unit = unitOfPage(parseInt(b.dataset.theory, 10));
    S.view = 'read'; saveState(); render();
  });
  $$('[data-quiz]').forEach(b => b.onclick = () => {
    const [sk, pn] = b.dataset.quiz.split('#');
    S.unit = unitOfQuiz(sk, parseInt(pn, 10)); S.view = 'read'; saveState(); render();
  });
  if (S.view === 'read' || S.view === 'wrong') bindCards();
}

function bindCards() {
  $$('[data-theory]').forEach(b => b.onclick = () => {
    S.returnTo = S.unit;
    S.unit = unitOfPage(parseInt(b.dataset.theory, 10));
    S.view = 'read'; saveState(); render();
  });
  $$('[data-quiz]').forEach(b => b.onclick = () => {
    const [sk, pn] = b.dataset.quiz.split('#');
    S.unit = unitOfQuiz(sk, parseInt(pn, 10)); S.view = 'read'; saveState(); render();
  });
  $$('.qcard').forEach(card => {
    if (card.closest && card.closest('.cxsec')) return;   /* 과년도 기출 카드는 cbt.js가 맡는다 */
    const id = card.dataset.qid;
    const q = QALL.find(x => x.id === id);
    if (!q) return;
    $$('.chs li', card).forEach(li => li.onclick = () => {
      const pick = parseInt(li.dataset.ch, 10);
      const r = S.q[id] || (S.q[id] = blankRec());
      normRec(r);
      const cl = S.cycle - 1;
      const ok = pick === q.ans;
      r.sels[cl] = pick;
      r.c[cl] = ok ? 1 : 2;
      r.sel = pick; r.seen = 1; r.ts = Date.now();   /* 예전 기록 형식과도 맞춰 둔다 */
      markPos(id);
      saveState();
      refreshCard(card, q);
    });
    $$('.cyc button', card).forEach(b => b.onclick = ev => {
      ev.stopPropagation();
      const i = parseInt(b.dataset.cyc, 10) - 1;
      const r = S.q[id] || (S.q[id] = blankRec());
      normRec(r);
      r.c[i] = cycNext(r.c[i]);          /* 0 → O → △ → ✕ → 0 */
      r.ts = Date.now();
      markPos(id);
      saveState(); refreshCyc(card, r, i); refreshFilterCounts();
    });
    const hb = $('.hintbtn', card);
    if (hb) hb.onclick = () => {
      markPos(id);
      const box = $('.approach', card);
      const open = box.hidden;
      box.hidden = !open;
      hb.classList.toggle('on', open);
      hb.setAttribute('aria-expanded', String(open));
    };
    const sb = $('.solbtn', card);
    if (sb) sb.onclick = () => {
      markPos(id);
      const box = $('.sol', card);
      const open = box.hidden;
      box.hidden = !open;
      sb.setAttribute('aria-expanded', String(open));
      sb.classList.toggle('on', open);
      $('span', sb).textContent = open ? '풀이 접기' : '풀이';
    };
    const fw = $('.figwrap', card);
    if (fw) fw.onclick = () => openZoom(fw.innerHTML);
    const st = $('.star', card);
    if (st) st.onclick = () => {
      markPos(id);
      S.stars[id] = S.stars[id] ? 0 : 1;
      st.classList.toggle('on', !!S.stars[id]);
      st.textContent = S.stars[id] ? '★' : '☆';
      saveState();
    };
  });
}
function refreshCyc(card, r, i) {
  const b = $$('.cyc button', card)[i];
  const v = r.c[i];
  b.className = cycCls(v);
  b.textContent = cycMark(v);
  b.setAttribute('aria-label', `${i + 1}싸이클 ${cycWord(v)}`);
}
function refreshCard(card, q) {
  const cl = S.cycle - 1;
  const r = normRec(S.q[q.id]);
  const curSel = (r.sels && r.sels[cl]) || 0;
  $$('.chs li', card).forEach(li => {
    const n = parseInt(li.dataset.ch, 10);
    li.classList.toggle('correct', curSel > 0 && n === q.ans);
    li.classList.toggle('wrong', curSel > 0 && n === curSel && n !== q.ans);
  });
  const box = $('.sol', card); box.hidden = false;
  const sb = $('.solbtn', card); sb.setAttribute('aria-expanded', 'true'); sb.classList.add('on');
  $('span', sb).textContent = '풀이 접기';
  card.classList.toggle('answered', curSel > 0);
  const act = $('.actrow', card);
  let v = $('.verdict', card);
  if (!v) { v = document.createElement('span'); v.className = 'verdict'; act.appendChild(v); }
  v.className = 'verdict ' + (curSel === q.ans ? 'ok' : 'no');
  v.textContent = curSel === q.ans ? '정답' : '오답';
  r.c.forEach((_, i) => refreshCyc(card, r, i));
  refreshFilterCounts();
}
function refreshFilterCounts() {
  const it = spined[S.unit];
  if (!it || it.t !== 'quiz') return;
  const p = PART[`${it.subj}#${it.part}`];
  const c = filterCounts(p);
  const nums = { all: c.all, wrong: c.wrong, todo: c.todo, c1: c.cyc[0], c2: c.cyc[1], c3: c.cyc[2], c4: c.cyc[3], c5: c.cyc[4] };
  $$('#qFilters .fchip').forEach(b => { const bd = $('.badge', b); if (bd) bd.textContent = nums[b.dataset.f] ?? 0; });
}

/* ── 목차 서랍 ── */
function openDrawer() {
  $('#drawer').hidden = false;
  const cur = spined[S.unit];
  const herePage = cur && cur.t === 'page' ? cur.p : null;
  const hereQuiz = cur && cur.t === 'quiz' ? `${cur.subj}#${cur.part}` : null;
  $('#drBody').innerHTML = DATA.subjects.map(s => {
    const st = subjStat(s.key);
    let lastCh = null;
    const rows = s.parts.map(p => {
      let h = '';
      if (p.ch !== lastCh) { h = `<div class="dr-chap">Ch ${pad2(p.ch)} ${escapeHtml(p.chTitle)}</div>`; lastCh = p.ch; }
      const ps = partStat(s.key, p.no);
      const here = (herePage && herePage >= p.start && herePage <= p.end) || hereQuiz === `${s.key}#${p.no}`;
      return `${h}<div class="row${here ? ' here' : ''}">
        <span class="cno">${pad2(p.no)}</span>
        <span class="ct">${escapeHtml(p.title)}</span>
        <span class="cp">p.${p.start}</span>
        <button data-go-page="${p.start}">이론</button>
        ${p.questions.length ? `<button class="q" data-go-quiz="${s.key}#${p.no}">기출 ${ps.seen}/${ps.total}</button>` : ''}
      </div>`;
    }).join('');
    return `<div class="dr-subj"><button data-go-page="${s.parts[0].start}">
      ${escapeHtml(s.name)}<span class="pct">${st.seen}/${st.total}</span></button>
      <div class="dr-ch">${rows}</div></div>`;
  }).join('');
  $$('#drBody [data-go-page]').forEach(b => b.onclick = () => {
    S.unit = unitOfPage(parseInt(b.dataset.goPage, 10)); S.view = 'read'; saveState(); closeDrawer(); render();
  });
  $$('#drBody [data-go-quiz]').forEach(b => b.onclick = () => {
    const [sk, pn] = b.dataset.goQuiz.split('#');
    S.unit = unitOfQuiz(sk, parseInt(pn, 10)); S.view = 'read'; saveState(); closeDrawer(); render();
  });
}
function closeDrawer() { $('#drawer').hidden = true; }

function go(delta) {
  const n = clamp(S.unit + delta, 0, spined.length - 1);
  if (n === S.unit) return;
  S.unit = n;
  const it = spined[n];
  if (it.t === 'page') { S.lastPage = it.p; queueCurrent(it.p); }
  saveState();
  render();
}

/* 책장 넘김: 2쪽 펼침에서는 두 쪽씩, 1쪽 보기에서는 한 쪽씩 넘긴다 */
function goPage(delta) {
  const it = spined[S.unit];
  if (!it || it.t !== 'page') { go(delta); return; }
  const t = pageTarget(delta);
  const u = t == null ? -1 : unitOfPage(t);
  if (u < 0) {
    /* 책 첫 장·끝 장 — 그다음 단위(기출·오답)로 */
    go(delta);
    return;
  }
  S.lastPage = t;
  S.unit = u;
  queueCurrent(t);
  saveState();
  render();
}
/* 키보드・스와이프・양옆 탭이 모두 이 함수를 지나간다 */
function turn(delta) {
  const it = spined[S.unit];
  if (it && it.t === 'page') goPage(delta);
  else go(delta);
}

/* 설정: 어느 화면에서든 열고, 원래 화면으로 돌아온다 */
function openSettings() {
  if (S.view !== 'set') S.setBack = { view: S.view, unit: S.unit };
  closeDrawer();
  S.view = 'set';
  render();
}

/* 항상 첫 화면(서재)으로 */
function goHome() {
  closeDrawer(); closeZoom();
  S.setBack = null; S.returnTo = null;
  S.view = 'lib';
  saveState();
  render();
}

function openZoom(html) {
  closeZoom();
  const d = document.createElement('div');
  d.className = 'zoom';
  d.id = 'zoom';
  d.innerHTML = `<div class="zoom-in"><div class="zoom-body">${html}</div>
    <button class="zoom-x" aria-label="닫기">✕</button></div>`;
  document.body.appendChild(d);
  d.onclick = e => { if (e.target === d || e.target.classList.contains('zoom-x')) closeZoom(); };
}
function closeZoom() { const z = $('#zoom'); if (z) z.remove(); }

let toastTimer = null;
function toast(msg) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 2000);
}

/* ─────────────────────── 시작 / PDF 선택 ─────────────────────── */
async function boot() {
  if (window.CBT) CBT.init({
    getCycle: () => S.cycle,
    setCycle: n => { S.cycle = n; saveState(false); },
    view: () => S.view,
    setView: v => { S.view = v; saveState(); render(); },
    render: () => render(),
    saveState: () => saveState(false),
    toast: m => toast(m)
  });
  loadState();
  /* 새 배치(v5: 2쪽 펼침)로 오면 맞춤 배율은 다른 기준이라 한 번만 '맞춤'으로 되돌린다 */
  try {
    if (localStorage.getItem('ebook2027.layout') !== 'v5') {
      localStorage.setItem('ebook2027.layout', 'v5');
      S.pzoom = 1; S.pzTs = Date.now();
    }
  } catch (e) { /* 무시 */ }
  buildSpine();
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdfjs.worker.min.js';
  const meta = await DB.get('meta', 'pdfmeta').catch(() => null);
  hasPdfCache = !!(meta && meta.pageCount);
  PDFX.done = new Set((await DB.keys('pages').catch(() => [])).map(Number));
  if (meta && meta.pageCount) PDFX.total = meta.pageCount;
  S.view = resumeView();        /* 껐다 켜도 보던 화면으로 */
  resumePending = (S.view === 'read' || S.view === 'wrong');
  render();
  if (hasPdfCache) {
    try {
      const doc = await ensurePdfDoc();
      if (doc) { Q.cur = S.lastPage || 1; startLoop(); }
    } catch (e) { console.warn('auto open', e); }
  }
  syncPull();
  resumeFromServer();          /* 다른 기기에서 보던 자리가 더 최신이면 그곳으로 */
  if (!S.pzTs) syncPullZoom();
  setInterval(() => { if (document.visibilityState === 'visible') syncPull(); }, 60000);
}

async function handleFile(file) {
  if (!file) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { toast('PDF 파일이 아니에요'); return; }
  setupRequested = false;
  const note = $('#setupNote');
  if (note) note.textContent = 'PDF를 읽는 중…';
  try {
    const buf = await file.arrayBuffer();
    await DB.put('files', buf, 'pdf');
    const doc = await openPdfFromBuffer(buf);
    PDFX.total = doc.numPages;
    await DB.put('meta', { name: file.name, pageCount: doc.numPages, width: TARGET_W, ts: Date.now() }, 'pdfmeta');
    hasPdfCache = true;
    PDFX.done = new Set((await DB.keys('pages')).map(Number));
    Q.cur = (spined[S.unit] && spined[S.unit].p) || 1;
    render();
    startLoop();
    toast(`PDF 연결 완료 · ${doc.numPages}쪽을 차례로 준비합니다`);
  } catch (e) {
    console.error(e);
    if (note) note.textContent = 'PDF를 열지 못했어요. 다른 파일로 다시 시도해 주세요.';
    toast('PDF를 열지 못했어요');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  boot();
  $('#pdfInput').addEventListener('change', e => handleFile(e.target.files[0]));
  $('#prevBtn').onclick = () => go(-1);
  $('#nextBtn').onclick = () => go(1);
  $('#tocBtn').onclick = openDrawer;
  $('#wrongBtn').onclick = () => { S.view = 'wrong'; saveState(); render(); };
  $('#drClose').onclick = closeDrawer;
  const scl = $('#setupClose'); if (scl) scl.onclick = () => { setupRequested = false; render(); };
  $$('#drawer [data-close]').forEach(el => el.onclick = closeDrawer);
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (S.view !== 'read') return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1);
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1);
    if (e.key === 'Escape') { closeDrawer(); if (chromeHidden) toggleChrome(); }
  });

  /* ── 책 가운데를 탭하면 위 메뉴가 나왔다 사라진다 / 양옆 가장자리 탭은 쪽 넘김 ── */
  let tapGuard = 0, downPt = null;
  document.addEventListener('pointerdown', e => { downPt = { x: e.clientX, y: e.clientY }; }, { passive: true });
  document.addEventListener('click', e => {
    if (S.view !== 'read') return;
    const it = spined[S.unit];
    if (!it || it.t !== 'page') return;
    if (Date.now() < tapGuard) return;                       /* 스와이프 뒤 따라오는 클릭은 무시 */
    if (downPt && (Math.abs(e.clientX - downPt.x) > 9 || Math.abs(e.clientY - downPt.y) > 9)) return;
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('button, a, input, select, textarea, label, .drawer, .zoom, .setup, .toast, .pzgrp, .pghead')) return;
    const pw = $('#pw');
    if (!pw) return;
    const r = pw.getBoundingClientRect();
    if (e.clientY < r.top - 24 || e.clientY > r.bottom + 12) return;
    const edge = Math.min(240, Math.max(56, r.width * 0.16));
    if (e.clientX <= r.left + edge) { turn(-1); return; }
    if (e.clientX >= r.right - edge) { turn(1); return; }
    toggleChrome();
  });

  let sx = 0, sy = 0, moved = false, inPage = false;
  document.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; moved = false;
    inPage = !!(e.target && e.target.closest && e.target.closest('#pw'));
  }, { passive: true });
  document.addEventListener('touchmove', e => { if (Math.abs(e.touches[0].clientX - sx) > 12) moved = true; }, { passive: true });
  document.addEventListener('touchend', e => {
    if (S.view !== 'read' || !moved) return;
    const it = spined[S.unit];
    if (!it || it.t !== 'page') return;
    /* 확대해서 페이지 안을 드래그하는 중이면 쪽 넘김 대신 스크롤에 맡긴다 */
    if (inPage && S.pzoom > 1.001) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dy) < 80) { tapGuard = Date.now() + 450; turn(dx < 0 ? 1 : -1); }
  }, { passive: true });

  window.addEventListener('resize', onViewportResize);
  window.addEventListener('orientationchange', onViewportResize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onViewportResize);
  /* 앱을 다시 켜거나 다른 앱에 다녀온 뒤에도 배율·크기를 다시 맞춘다 */
  window.addEventListener('pageshow', onViewportResize);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') onViewportResize(); });
  /* 이어보기: 스크롤만 내렸다 꺼도 그 자리를 기억한다 */
  window.addEventListener('scroll', () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(trackPos, 220);
  }, { passive: true });
  window.addEventListener('pagehide', trackPos);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') trackPos(); });
  ['pointerdown', 'wheel'].forEach(ev => window.addEventListener(ev, () => { posTouched = true; }, { passive: true }));
  window.addEventListener('scroll', () => {
    const st = $('#stage');
    if (S.view === 'read' && st && st.classList.contains('paged') && window.scrollY) window.scrollTo(0, 0);
  }, { passive: true });
});
