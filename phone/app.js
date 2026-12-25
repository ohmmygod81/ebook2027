/* 2027 전기기사 필기 치트키 · 아이폰(393×852) 강의 + 회독 기출
   - 홈: 과목별 유튜브 강의 · 과목별 치트키 기출(743) · 과년도 기출(2,200) · 오답노트
   - 기출: PART마다 ▶ 강의(그 PART 시점부터) · 📖 이론 보기(모르는 부분만 연다)
   - 이론: 27년 개정판 PDF를 기기(IndexedDB)에 이미지로 캐싱 — 필요할 때만 연다
   - 기록: Firebase를 쓰지 않는다. 이 기기의 localStorage · IndexedDB에만 저장한다 */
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

/* 이 기기 안에만 저장한다 (서버로 올리지 않는다) */
const LSKEY = 'ebook2027.iphone.v1';
/* 보던 화면·위치만 담는 작은 칸 — 회독 기록 전체를 다시 쓰지 않으려고 따로 둔다 */
const LSPOS = LSKEY + '.pos';
const TARGET_W = 1400;         /* 페이지 이미지 가로 픽셀 */
const JPEG_Q = 0.84;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad2 = n => String(n).padStart(2, '0');
const pad3 = n => String(n).padStart(3, '0');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const escapeHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ───────────────────────── 데이터 먼저 읽기 ───────────────────────── */
const DATA = window.EBOOK;
const BOOK_PAGES = (DATA && DATA.stats && DATA.stats.pages) || 360;
const STORE_Q = (DATA && DATA.stats && DATA.stats.questions) || 743;

const SUBJ_NAME = {};
const SUBJ_RANGE = {};
const PART_OF_PAGE = {};
const PAGE_OF_PART = {};
const PART = {};
const QALL = [];
const STAT = { keys: 0 };
const SUBJ_KEYS = {};

DATA.subjects.forEach(s => {
  SUBJ_NAME[s.key] = s.name;
  SUBJ_KEYS[s.key] = s.chapters.reduce((a, c) => a + c.keys.length, 0);
  STAT.keys += SUBJ_KEYS[s.key];
  const ps = s.parts.map(p => p.start), pe = s.parts.map(p => p.end);
  SUBJ_RANGE[s.key] = { start: Math.min.apply(null, ps), end: Math.max.apply(null, pe) };
  s.parts.forEach(p => {
    PART[`${s.key}#${p.no}`] = p;
    PAGE_OF_PART[`${s.key}#${p.no}`] = p.start;
    p.questions.forEach(q => { q._subj = s.key; q._partNo = p.no; q._ch = p.ch; QALL.push(q); });
    for (let pg = p.start; pg <= p.end; pg++) PART_OF_PAGE[pg] = { subj: s.key, part: p.no, ch: p.ch, chTitle: p.chTitle, partTitle: p.title };
  });
});

/* ──────────────── 유튜브 강의 지도 (6과목) ────────────────
   work/ebook2027-pc-home/yt-map.js와 같은 파일(yt-map.js)을 그대로 쓴다.
   과목별 영상 하나에 PART·CheatKey·장이 시작하는 초가 들어 있다. */
const YT = window.YTMAP || {};
const ytVid = sk => (YT[sk] && YT[sk].vid) || '';
const ytSubjectHref = sk => { const v = ytVid(sk); return v ? `https://www.youtube.com/watch?v=${v}` : ''; };
function ytPartSec(sk, pn) {
  const t = YT[sk];
  if (!t) return 0;
  if (t.parts && t.parts[pn] != null) return Number(t.parts[pn]) || 0;
  if (t.keys && t.keys[pn] != null) return Number(t.keys[pn]) || 0;
  return 0;
}
/* 그 PART가 시작하는 시점부터 연다 — 없으면 영상 처음부터 */
function ytPartHref(sk, pn) {
  const v = ytVid(sk);
  if (!v) return '';
  const sec = ytPartSec(sk, pn);
  return `https://www.youtube.com/watch?v=${v}${sec ? `&t=${sec}s` : ''}`;
}

/* ───────────────────────── 상태 ───────────────────────── */
const S = {
  view: 'lib',
  unit: 0,
  q: {},            // id -> {c:[5], sel, seen, ts}
  stars: {},
  theme: 'paper',
  fontScale: 1,
  pzoom: 1,         // 폭 맞춤 기준 배율 (1 = 화면 폭 꽉)
  pfit: 'width',    // 'width' 폭맞춤 | 'screen' 화면맞춤
  pfitUser: false,  // 사용자가 맞춤 방식을 직접 골랐는지
  cycle: 1,
  filters: {},
  lastPage: 1,
  lastQid: null,    // 마지막으로 보던·누른 문제 (이어보기)
  posAt: 0,         // 이 기기 기록을 마지막으로 움직인 시각 (다른 기기 기록과 비교용)
  scrollY: 0,       // 그 화면에서 보던 스크롤 위치
  returnTo: null,
  setBack: null
};
let spined = [];
const syncLabel = '이 기기에 저장됨';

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
    S.pzoom = clamp(Number(S.pzoom) || 1, PZ_MIN, PZ_MAX);
    if (S.pfit !== 'screen') S.pfit = 'width';
    setupSkipped = !!S.skipSetup;
    migrateState();
  } catch (e) { console.warn('state load', e); }
}
function saveState(sync = true, keepPos = false) {
  try {
    localStorage.setItem(LSKEY, JSON.stringify({
      state: { q: S.q, stars: S.stars, theme: S.theme, fontScale: S.fontScale,
        pzoom: S.pzoom, pfit: S.pfit, pfitUser: S.pfitUser, cycle: S.cycle, filters: S.filters, unit: S.unit, lastPage: S.lastPage,
        skipSetup: setupSkipped,
        /* 이어보기: 보던 화면과 위치. 설정 화면은 저장하지 않고 그 전 화면을 남긴다 */
        view: S.view === 'set' ? ((S.setBack && S.setBack.view) || 'lib') : S.view,
        lastQid: S.lastQid || '', scrollY: Math.round(Number(S.scrollY) || 0) }
    }));
  } catch (e) { console.warn('save', e); }
  if (!keepPos) savePos();
}
/* 기록은 이 기기 안에만 둔다 — 올리거나 받아 오는 곳이 없다 */
function paintSync() {
  const a = $('#syncState'); if (a) a.textContent = syncLabel;
  const b = $('#setSync'); if (b) b.textContent = syncLabel;
}

/* ─────────────────────── IndexedDB ─────────────────────── */
const DB = (() => {
  let dbp = null;
  const open = () => {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const rq = indexedDB.open('ebook2027iphone', 1);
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
    del: async (s, k) => wrap((await store(s, 'readwrite')).delete(k)),
    keys: async s => wrap((await store(s, 'readonly')).getAllKeys()),
    clear: async s => wrap((await store(s, 'readwrite')).clear())
  };
})();

/* ─────────────────────── PDF 원본(과목별 분할 등록) ─────────────────────── */
const SRC = {
  list: [],              // [{id, name, pageCount, bookStart, ts}]
  map: new Map(),        // 책 페이지 -> {id, pg}
  docs: new Map(),       // id -> pdfDoc (게으르게 연다)
  opening: new Map()
};

function rebuildMap() {
  SRC.map.clear();
  const ordered = SRC.list.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0)); // 나중 것이 덮는다
  for (const s of ordered) {
    const n = Math.max(0, Number(s.pageCount) || 0);
    for (let i = 0; i < n; i++) {
      const bp = s.bookStart + i;
      if (bp >= 1 && bp <= BOOK_PAGES) SRC.map.set(bp, { id: s.id, pg: i + 1 });
    }
  }
  PDFX.total = SRC.map.size;
}
function hasSource() { return SRC.list.length > 0; }
function coverOf(a, b) {
  let have = 0;
  for (let p = a; p <= b; p++) if (SRC.map.has(p)) have++;
  return { have, total: Math.max(0, b - a + 1) };
}

async function openDocFromBuffer(buf) {
  return await pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise;
}
async function getDoc(id) {
  if (SRC.docs.has(id)) return SRC.docs.get(id);
  if (SRC.opening.has(id)) return SRC.opening.get(id);
  const p = (async () => {
    try {
      const rec = await DB.get('files', 'src:' + id);
      if (!rec) return null;
      /* Blob으로 저장했으면 ArrayBuffer로 바꿔 읽는다 (pdf.js가 버퍼를 가져가므로 원본은 Blob으로 둔다) */
      const buf = (typeof Blob !== 'undefined' && rec instanceof Blob) ? await rec.arrayBuffer() : rec;
      const doc = await openDocFromBuffer(buf);
      SRC.docs.set(id, doc);
      return doc;
    } catch (e) { console.warn('open doc', id, e); return null; }
    finally { SRC.opening.delete(id); }
  })();
  SRC.opening.set(id, p);
  return p;
}

/* ─────────────────────── 페이지 이미지 파이프라인 ─────────────────────── */
const PDFX = { mem: new Map(), urls: new Map(), done: new Set(), total: 0 };

let renderCanvas = null;
let renderChain = Promise.resolve();
function renderPageBlob(n) {
  const run = renderChain.then(() => doRenderPage(n));
  renderChain = run.then(() => {}, () => {});
  return run;
}
async function doRenderPage(n) {
  const e = SRC.map.get(n);
  if (!e) { const err = new Error('no source'); err.code = 'nosrc'; throw err; }
  const doc = await getDoc(e.id);
  if (!doc) { const err = new Error('no doc'); err.code = 'nosrc'; throw err; }
  const page = await doc.getPage(e.pg);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(3.0, TARGET_W / base.width);
  const vp = page.getViewport({ scale });
  if (!renderCanvas) renderCanvas = document.createElement('canvas');
  const c = renderCanvas;
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext('2d', { alpha: false, willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp, intent: 'display' }).promise;
  let blob = await new Promise(res => c.toBlob(res, 'image/webp', 0.88));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise(res => c.toBlob(res, 'image/jpeg', JPEG_Q));
  page.cleanup();
  try { await DB.put('pages', { page: n, blob, w: c.width, h: c.height, ts: Date.now() }); }
  catch (err) { console.warn('idb quota', err); }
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
let mpageCache = null;
function mappedPages() {
  if (!mpageCache) mpageCache = Array.from(SRC.map.keys()).sort((a, b) => a - b);
  return mpageCache;
}
function pickNext() {
  const pages = mappedPages();
  if (!pages.length) return null;
  const n = Q.cur || 1;
  let i = pages.findIndex(p => p >= n);
  if (i < 0) i = 0;
  for (let k = 0; k < pages.length; k++) {
    const p = pages[(i + k) % pages.length];
    if (!PDFX.done.has(p)) return p;
  }
  return null;
}
async function startLoop() {
  if (Q.running || !SRC.map.size) return;
  Q.running = true; updateCacheBar();
  try {
    let guard = 0;
    while (guard++ < 5000) {
      const next = pickNext();
      if (!next) break;
      try {
        const blob = await renderPageBlob(next);
        PDFX.mem.set(next, blob);
        const it = spined[S.unit];
        if (S.view === 'read' && it && it.t === 'page' && it.p === next) showPageImage(next, blob);
        updateCacheBar(); paintRegProgress();
      } catch (e) {
        console.warn('render fail', next, e);
        if (e && e.code === 'nosrc') { SRC.map.delete(next); rebuildMap(); break; }
        await sleep(160);
      }
      await sleep(4);
      if (document.visibilityState === 'hidden') await sleep(900);
    }
  } finally { Q.running = false; updateCacheBar(); paintRegProgress(); }
}
function updateCacheBar() {
  const bar = $('#cacheBar'), fill = $('#cacheFill');
  if (!bar) return;
  const total = SRC.map.size, done = PDFX.done.size;
  if (!total) {
    bar.hidden = true;
    const d0 = $('#pcDone'); if (d0) d0.textContent = '0/0 이미지';
    return;
  }
  bar.hidden = (done >= total) && !Q.running;
  if (fill) fill.style.width = (Math.min(done, total) / total * 100).toFixed(1) + '%';
  const pc = $('#pcDone');
  if (pc) pc.textContent = `${Math.min(done, total)}/${total} 이미지`;
}

/* ─────────────────────── 페이지 ↔ 단위 ─────────────────────── */
function buildSpine() {
  spined = [];
  for (let p = 1; p <= BOOK_PAGES; p++) {
    spined.push({ t: 'page', p });
    const info = PART_OF_PAGE[p];
    if (info) {
      const pt = PART[`${info.subj}#${info.part}`];
      if (pt && pt.end === p && pt.questions.length) spined.push({ t: 'quiz', subj: info.subj, part: info.part });
    }
  }
  /* 뒤에 남은 쪽(부록 등)도 책장에 포함 */
  const lastOfPage = Math.max.apply(null, Object.keys(PART_OF_PAGE).map(Number));
  for (let p = lastOfPage + 1; p <= BOOK_PAGES; p++) spined.push({ t: 'page', p });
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
  if (v === 'read' && it.t === 'page' && !hasSource()) return 'lib';
  return v;
}

let posKey = '';               /* 지금 적어 둔 위치의 서명(같은 자리면 다시 쓰지 않는다) */

/* ─────────────────────── 렌더 ─────────────────────── */
function notifyShellTheme() {
  try { if (window.parent && window.parent !== window) window.parent.postMessage({ source: 'ebook2027', type: 'theme', dark: S.theme === 'dark' }, location.origin); } catch (e) { /* */ }
}
function render() {
  document.documentElement.className = S.theme === 'dark' ? 'dark' : '';
  notifyShellTheme();
  document.documentElement.style.setProperty('--qfs', S.fontScale);
  $('#foot').hidden = S.view !== 'lib';
  const stage = $('#stage');
  const cur = spined[clamp(S.unit, 0, spined.length - 1)];
  const paged = S.view === 'read' && !!cur && cur.t === 'page';
  $('#pager').hidden = !(S.view === 'read' && !!cur && cur.t === 'quiz');
  document.body.classList.toggle('paged', paged);
  stage.className = 'view-' + S.view;
  const hb = $('#homeBtn'); if (hb) hb.classList.toggle('on', S.view === 'lib');
  const sb = $('#setBtnTop'); if (sb) sb.classList.toggle('on', S.view === 'set');
  if (S.view === 'lib') stage.innerHTML = viewLib();
  else if (S.view === 'read') stage.innerHTML = viewRead();
  else if (S.view === 'wrong') stage.innerHTML = viewWrong();
  else if (S.view === 'cbt') stage.innerHTML = CBT.viewRounds();
  else if (S.view === 'ex') stage.innerHTML = CBT.viewExam();
  else if (S.view === 'set') stage.innerHTML = viewSet();
  /* 같은 자리를 다시 그릴 때(동기화 반영 등)는 읽던 위치를 지킨다 */
  const same = lastViewName === S.view && lastViewUnit === S.unit;
  /* 화면·단위가 바뀌는 이동(홈·목차·다른 PART)에서는 위치를 새로 잡는다 */
  if (!same && !resumePending) { S.scrollY = 0; S.lastQid = null; }
  if (!same) window.scrollTo(0, 0);
  lastViewName = S.view; lastViewUnit = S.unit;
  afterRender();
  if (resumePending) {
    resumePending = false;
    restorePos();
    /* 그림·글꼴이 늦게 자리 잡는 경우를 한 번 더 — 사용자가 손대기 전에만 */
    setTimeout(() => { if (!posTouched) restorePos(); }, 300);
    /* 그림·이미지 준비로 글이 늦게 자리 잡는 경우를 한 번 더 */
    setTimeout(() => { if (!posTouched) restorePos(); }, 900);
  }
}
let lastViewName = null, lastViewUnit = null;

let setupSkipped = false;
/* ── 홈(서재) — 아이폰은 강의 · 기출 중심 ──
   이론서는 화면이 작아 기본으로 숨기고, 과목별 강의와 기출 · 과년도를 먼저 보여 준다.
   모르는 부분은 기출 화면의 [📖 이론 보기]로 그 때만 연다. */
function firstQuizUnit(sk) {
  const s = DATA.subjects.find(x => x.key === sk) || DATA.subjects[0];
  const p = s.parts.find(x => x.count) || s.parts[0];
  const u = unitOfQuiz(s.key, p.no);
  return u >= 0 ? u : 0;
}
function viewLib() {
  const o = overall();
  const it = spined[clamp(S.unit, 0, spined.length - 1)];
  let where = '기출을 골라 시작하세요';
  if (!S.posAt) where = '기출을 골라 시작하세요';
  else if (it && it.t === 'page') {
    const m = PART_OF_PAGE[it.p];
    where = m ? `보던 곳 · ${SUBJ_NAME[m.subj]} 이론 ${it.p}쪽` : `보던 곳 · ${it.p}쪽`;
  } else if (it && it.t === 'quiz') {
    const p = PART[`${it.subj}#${it.part}`];
    where = `보던 곳 · ${SUBJ_NAME[it.subj]} PART ${pad2(p.no)} 기출`;
  }
  const subs = DATA.subjects.map((s, si) => {
    const st = subjStat(s.key);
    const lec = ytSubjectHref(s.key);
    return `<div class="subrow">
      <button class="subrow-main" data-subj="${s.key}" aria-label="${escapeHtml(s.name)} 기출 ${st.total}문제 열기">
        <span class="subj-no">0${si + 1}</span>
        <span class="sr-mid">
          <span class="sr-line">
            <span class="sr-name">${escapeHtml(s.name)}</span>
            <span class="sr-pct">${st.seen ? `푼 ${st.seen}<em>/${st.total}</em>` : `기출 ${st.total}`}</span>
          </span>
          <span class="mini-bar"><i style="width:${st.pct}%"></i></span>
        </span>
      </button>
      ${lec ? `<a class="lecbtn" href="${lec}" target="_blank" rel="noopener" aria-label="${escapeHtml(s.name)} 유튜브 강의 열기">▶ 강의</a>` : ''}
    </div>`;
  }).join('');
  const covAll = coverOf(1, BOOK_PAGES);
  const chips = DATA.subjects.map(s => {
    const rg = SUBJ_RANGE[s.key], c = coverOf(rg.start, rg.end);
    const full = c.have >= c.total, some = c.have > 0;
    return `<span class="chip${full ? ' on' : (some ? ' part' : '')}">${escapeHtml(s.name)}${full ? ' ✓' : (some ? ` ${Math.round(c.have / c.total * 100)}%` : '')}</span>`;
  }).join('');
  return `<div class="lib">
    <div class="lib-hero slim">
      <div class="lib-kick">2027 개정판 · 전기기사 필기</div>
      <h2 class="lib-title">강의 보고, 기출 풀기</h2>
      <p class="lib-sub">치트키 기출 ${o.total} · 푼 ${o.seen} · 다시 볼 ${o.no + o.maybe}</p>
      <div class="btnrow">
        <button class="btn primary" id="resumeBtn">이어서 풀기</button>
        <button class="btn" id="tocBtn2">목차</button>
      </div>
      <p class="lib-sub where">${escapeHtml(where)}</p>
    </div>

    <div class="sec-h"><b>과목별 강의 · 기출</b><span class="rule"></span></div>
    ${subs}

    ${window.CBT ? CBT.libSection() : ''}

    <div class="sec-h"><b>오답노트</b><span class="rule"></span></div>
    <div class="quickrow">
      <button class="qbtn" id="wrongCk">✕·△ 치트키 오답 <b>${o.no + o.maybe}</b></button>
      <button class="qbtn" data-cx-open="1" data-cx-quick="wrong">📝 과년도 오답</button>
    </div>

    <details class="pdffold">
      <summary>
        <span class="pf-t">📖 이론서 · PDF</span>
        <span class="pf-s">${hasSource() ? `${covAll.have}/${BOOK_PAGES}쪽 준비` : '등록하면 열림'}</span>
      </summary>
      <div class="pf-body">
        <div class="mini-bar"><i style="width:${(covAll.have / BOOK_PAGES * 100).toFixed(1)}%"></i></div>
        <div class="chips">${chips}</div>
        <p class="lib-sub">아이폰에선 이론서 대신 강의로 보고, 모르는 부분만 기출 화면의 <b>📖 이론 보기</b>로 엽니다. PDF는 이 기기에만 저장됩니다.</p>
        <div class="btnrow">
          <button class="btn sm" id="regBtn">PDF 등록 · 과목별</button>
          <button class="btn sm ghost" id="setBtn">설정</button>
        </div>
      </div>
    </details>
  </div>`;
}

/* ── 읽기 ── */
function viewRead() {
  const it = spined[clamp(S.unit, 0, spined.length - 1)];
  if (!it) return `<div class="lib"><p class="lib-sub">책을 준비하고 있어요.</p></div>`;
  return it.t === 'page' ? viewPage(it) : viewQuiz(it);
}

let tbOpen = false;   /* 배율 조절 줄 열림 여부 (기본: 접힘) */
function viewPage(it) {
  const m = PART_OF_PAGE[it.p];
  const part = m ? PART[`${m.subj}#${m.part}`] : null;
  const gq = (part && part.questions.length)
    ? `<button class="gchip" data-quiz="${m.subj}#${m.part}" aria-label="이 PART 기출 ${part.questions.length}문제로 이동">기출 <b>${part.questions.length}</b> →</button>` : '';
  const backChip = S.returnTo != null ? '<button class="gchip back" id="backChip">← 기출로</button>' : '';
  const title = m ? escapeHtml(m.partTitle) : `${it.p}쪽`;
  const head = `<div class="pghead">
      <div class="hrow1">
        ${m ? `<span class="tag">${escapeHtml(SUBJ_NAME[m.subj])}</span>` : ''}
        <span class="t">${title}</span>
        <button class="tbtn${tbOpen ? ' on' : ''}" id="tbToggle" aria-label="배율 조절" aria-expanded="${tbOpen}">배율 <span id="tbVal"></span></button>
        ${backChip || gq}
      </div>
      <div class="hrow2${tbOpen ? '' : ' hide'}" id="hrow2">
        <div class="pzgrp" role="group" aria-label="페이지 크기 조절">
          <button id="pzOut" aria-label="축소">−</button>
          <span class="pzval" id="pzVal" aria-live="polite">100%</span>
          <button id="pzIn" aria-label="확대">+</button>
        </div>
        <div class="fitseg" id="fitSeg" role="group" aria-label="맞춤 방식">
          <button data-fit="width" class="${fitMode() === 'width' ? 'on' : ''}">폭</button>
          <button data-fit="screen" class="${fitMode() === 'screen' ? 'on' : ''}">화면</button>
        </div>
      </div>
    </div>`;
  return `<div class="reader">
    ${head}
    <div class="sheet">
      <div class="pagewrap" id="pw">
        <div class="loading" id="pgLoading"><div><div class="spin"></div></div><span>${it.p}쪽 불러오는 중…</span></div>
        <img id="pgImg" alt="${it.p}쪽" hidden>
      </div>
    </div>
  </div>`;
}

function viewQuiz(it) {
  const sp = DATA.subjects.find(x => x.key === it.subj);
  const p = PART[`${it.subj}#${it.part}`];
  const f = S.filters[`${it.subj}#${it.part}`] || 'all';
  const counts = filterCounts(p);
  const chips = [
    ['all', '전체', counts.all],
    ['wrong', '✕·△ 다시 볼 문제', counts.wrong],
    ['todo', '이번 싸이클 미풀이', counts.todo]
  ].concat([0, 1, 2, 3, 4].map(i => ['c' + (i + 1), `${i + 1}싸이클 ✕·△`, counts.cyc[i]]))
    .map(([id, label, n]) => `<button class="fchip${f === id ? ' on' : ''}" data-f="${id}">${label}<span class="badge">${n}</span></button>`).join('');
  const cycSeg = [1, 2, 3, 4, 5].map(i => `<button data-cy="${i}" class="${S.cycle === i ? 'on' : ''}">${i}싸이클</button>`).join('');
  return `<div class="quiz-sec">
    <div class="quiz-hd">
      <span class="kh">기출</span>
      <h2>PART ${pad2(p.no)} · ${escapeHtml(p.title)}</h2>
      <span class="cnt">${p.questions.length}문제</span>
    </div>
    <div class="quiz-sub">
      <span>${escapeHtml(sp.name)} · ${escapeHtml(p.chTitle)}</span>
    </div>
    <div class="qa-row">
      <button class="qa-btn theory" data-theory="${p.start}" aria-label="이 PART 이론 ${p.start}쪽 보기">📖 이론 보기</button>
      ${ytVid(it.subj) ? `<a class="qa-btn lec" href="${ytPartHref(it.subj, p.no)}" target="_blank" rel="noopener" aria-label="이 PART 유튜브 강의 열기">▶ 강의</a>` : ''}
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
function matchFilter(q, f) {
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
  const dv = opts && opts.derived ? `<div class="qtagline">${escapeHtml(SUBJ_NAME[q._subj])} · PART ${pad2(q._partNo)}</div>` : '';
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
        ${steps}${point}
        ${vid ? `<a class="vlink" href="${vid}" target="_blank" rel="noopener">▶ 영상 해설 바로가기</a>` : ''}
      </div>
    </div>
    <div class="qfoot">
      <button class="hbtn" data-theory="${PAGE_OF_PART[`${q._subj}#${q._partNo}`]}">이론 ${PAGE_OF_PART[`${q._subj}#${q._partNo}`]}쪽</button>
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
    <div class="quiz-sub"><span>틀린 문제(✕)와 애매한 문제(△)를 함께 모아 이어서 풀 수 있어요.</span></div>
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
  const backLabel = !bk ? '← 돌아가기'
    : bk.view === 'lib' ? '← 서재로 돌아가기'
    : bk.view === 'wrong' ? '← 오답노트로 돌아가기'
    : bk.view === 'read' ? (spined[bk.unit] && spined[bk.unit].t === 'quiz' ? '← 기출로 돌아가기'
      : `← ${spined[bk.unit] && spined[bk.unit].t === 'page' ? spined[bk.unit].p + '쪽' : '이론'}으로 돌아가기`)
    : '← 돌아가기';
  const cov = coverOf(1, BOOK_PAGES);
  const srcRows = SRC.list.length
    ? SRC.list.map(s => `<div class="set-row"><b style="font-weight:600;font-size:13px">${escapeHtml(s.name || s.id)}</b>
        <span class="subj-pct">${s.bookStart}–${Math.min(BOOK_PAGES, s.bookStart + s.pageCount - 1)}쪽 · ${s.pageCount}p</span></div>`).join('')
    : '<div class="set-row"><b style="font-weight:600;font-size:13px">등록된 PDF 없음</b></div>';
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
    <div class="set-row"><b>이론 페이지 이미지</b><span class="subj-pct">${PDFX.done.size}/${SRC.map.size}쪽</span></div>
    <div class="set-row"><b>PDF 등록 범위</b><span class="subj-pct">${cov.have}/${BOOK_PAGES}쪽</span></div>
    ${srcRows}
    <div class="set-row"><b>저장</b><span class="subj-pct" id="setSync">${escapeHtml(syncLabel)}</span></div>
    <div class="btnrow">
      <button class="btn" id="regBtn2">PDF 등록</button>
      <button class="btn ghost" id="clearPages">이미지 캐시 비우기</button>
    </div>
    <p class="lib-sub" style="font-size:11.5px;margin-top:14px">
      회독 기록과 PDF는 이 기기 안에만 저장됩니다. 서버로 올리지 않아요.<br>
      브라우저 데이터를 지우면 회독 기록과 PDF 캐시가 함께 사라집니다.</p>
    <div class="btnrow"><button class="btn ghost sm" id="backBtn">${backLabel}</button></div>
  </div>`;
}

/* ─────────────────────── 후처리 ─────────────────────── */
function afterRender() {
  const bar = $('#barTitle'), bp = $('#barPg');
  if (S.view === 'read') {
    const it = spined[S.unit];
    if (it && it.t === 'page') {
      const m = PART_OF_PAGE[it.p];
      bar.textContent = m ? SUBJ_NAME[m.subj] : '치트키 27';
      if (bp) { bp.hidden = false; bp.textContent = `${it.p}/${BOOK_PAGES}`; }
      const sp = $('#sidePrev'), sn = $('#sideNext');
      if (sp) sp.disabled = S.unit <= 0;
      if (sn) sn.disabled = S.unit >= spined.length - 1;
    } else if (it && it.t === 'quiz') {
      bar.textContent = `${SUBJ_NAME[it.subj]} 기출`;
      if (bp) bp.hidden = true;
    }
    renderPager();
    if (it && it.t === 'page') { schedulePageZoom(); loadPageInto(it.p); }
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

async function loadPageInto(n) {
  const img = $('#pgImg'), ld = $('#pgLoading');
  if (!img) return;
  if (!SRC.map.has(n)) { showNoSource(n); return; }
  const blob = await getBlobCached(n);
  if (blob) { showPageImage(n, blob); return; }
  queueCurrent(n);
  try {
    const b = await renderPageBlob(n);
    PDFX.mem.set(n, b);
    const it = spined[S.unit];
    if (it && it.p === n) showPageImage(n, b);
    updateCacheBar();
  } catch (e) {
    if (e && e.code === 'nosrc') { showNoSource(n); return; }
    const l = $('#pgLoading');
    if (l) l.innerHTML = '<span>이 쪽을 열지 못했어요. 설정에서 PDF를 다시 연결해 주세요.</span>';
  }
}
function showNoSource(n) {
  const m = PART_OF_PAGE[n];
  const sk = m ? m.subj : null;
  const pw = $('#pw');
  if (!pw) return;
  pw.innerHTML = `<div class="pgmsg">
    <b>${n}쪽</b>의 PDF가 이 기기에 없어요.<br>
    ${sk ? `${escapeHtml(SUBJ_NAME[sk])} PDF만 따로 등록하면 이 쪽부터 바로 볼 수 있습니다.` : '이 쪽이 들어 있는 PDF를 등록해 주세요.'}
    <div class="btnrow"><button class="btn primary sm" id="regHere">${sk ? escapeHtml(SUBJ_NAME[sk]) + ' PDF 등록' : 'PDF 등록'}</button></div>
  </div>`;
  const b = $('#regHere');
  if (b) b.onclick = () => openReg({ id: sk || 'all', range: sk ? SUBJ_RANGE[sk] : { start: n, end: n } });
  updatePz();
}
function showPageImage(n, blob) {
  const img = $('#pgImg'), ld = $('#pgLoading');
  if (!img) return;
  img.onload = () => {
    img.hidden = false;
    if (ld) ld.style.display = 'none';
    schedulePageZoom();
  };
  img.src = memUrl(n, blob);
}

/* ─────────────────────── 페이지 배율 · 맞춤 ─────────────────────── */
const PZ_STEPS = [0.6, 0.7, 0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.4, 3];
const PZ_MIN = PZ_STEPS[0], PZ_MAX = PZ_STEPS[PZ_STEPS.length - 1];

function pageBox() {
  const pw = $('#pw');
  if (!pw) return null;
  const bar = $('.bar'), head = $('.pghead'), pager = $('#pager');
  const barB = bar ? bar.getBoundingClientRect().bottom : 0;
  const headH = head ? head.offsetHeight : 0;
  const cs = getComputedStyle(document.body);
  const sa = parseFloat(cs.paddingBottom) || 0;
  const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight || document.documentElement.clientHeight;
  const pagerSpace = (pager && !pager.hidden) ? 62 : 8;
  return {
    availW: Math.max(120, Math.floor(pw.clientWidth)),
    availH: Math.max(160, Math.floor(vh - barB - headH - pagerSpace - sa))
  };
}

function updatePz() {
  const val = $('#pzVal');
  const mode = fitMode();
  if (val) val.textContent = mode === 'screen' ? '화면' : Math.round(S.pzoom * 100) + '%';
  const tv = $('#tbVal'); if (tv) tv.textContent = mode === 'screen' ? '화면' : Math.round(S.pzoom * 100) + '%';
  const outBtn = $('#pzOut'); if (outBtn) outBtn.disabled = mode === 'width' && S.pzoom <= PZ_MIN + 0.001;
  const inBtn = $('#pzIn'); if (inBtn) inBtn.disabled = mode === 'width' && S.pzoom >= PZ_MAX - 0.001;
  $$('#fitSeg button').forEach(b => b.classList.toggle('on', b.dataset.fit === mode));
}

/* 화면이 가로로 눕혀져 있으면(높이가 짧으면) 사용자가 고르기 전까지는 화면맞춤이 낫다 */
function fitMode() {
  if (S.pfitUser) return S.pfit;
  return (window.innerWidth > window.innerHeight * 1.1) ? 'screen' : 'width';
}

function applyPageZoom() {
  const pw = $('#pw'), img = $('#pgImg');
  if (!pw) return;
  const box = pageBox();
  if (!box) return;
  const mode = fitMode();
  pw.classList.toggle('hpan', mode === 'width');
  pw.classList.toggle('vbox', mode === 'screen');
  pw.style.minHeight = mode === 'screen' ? '0' : '';

  if (mode === 'width') {
    pw.style.height = 'auto';
    if (img && img.naturalWidth) {
      const w = Math.max(60, Math.round(box.availW * S.pzoom));
      img.style.maxWidth = 'none';
      img.style.width = w + 'px';
      img.style.height = 'auto';   /* 원본 비율 그대로 */
    }
  } else {
    /* 화면맞춤: 한 장이 화면에 다 들어오게 (가로·세로 중 작은 쪽 기준). 남는 빈 상자를 만들지 않는다 */
    pw.style.height = 'auto';
    if (img && img.naturalWidth) {
      const fit = Math.min(box.availW / img.naturalWidth, box.availH / img.naturalHeight);
      const w = Math.max(60, Math.round(img.naturalWidth * fit));
      img.style.maxWidth = 'none';
      img.style.width = w + 'px';
      img.style.height = 'auto';
    }
  }
  updatePz();
}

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

function setPageZoom(z) {
  S.pfit = 'width';
  S.pfitUser = true;
  S.pzoom = clamp(Math.round(z * 1000) / 1000, PZ_MIN, PZ_MAX);
  saveState(false);
  applyPageZoom();
}
function pzStep(dir) {
  if (fitMode() !== 'width') {
    /* 화면맞춤에서 − / + 를 누르면 폭맞춤 기준 배율로 넘어온다 */
    const box = pageBox(), img = $('#pgImg');
    if (box && img && img.naturalWidth) {
      const fit = Math.min(box.availW / img.naturalWidth, box.availH / img.naturalHeight);
      S.pzoom = clamp(fit * img.naturalWidth / box.availW, PZ_MIN, PZ_MAX);
    }
    S.pfit = 'width';
    S.pfitUser = true;
  }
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
function setFit(mode) {
  S.pfit = mode === 'screen' ? 'screen' : 'width';
  S.pfitUser = true;
  saveState(false);
  applyPageZoom();
  window.scrollTo(0, 0);
}

let pzResizeTimer = null;
function onViewportResize() {
  clearTimeout(pzResizeTimer);
  pzResizeTimer = setTimeout(() => {
    const it = spined[S.unit];
    if (S.view === 'read' && it && it.t === 'page') schedulePageZoom();
  }, 120);
}

/* ─────────────────────── 이벤트 ─────────────────────── */
function renderQuizList() {
  const list = $('#qlist');
  if (!list) return;
  const it = spined[S.unit];
  if (!it || it.t !== 'quiz') return;
  const p = PART[`${it.subj}#${it.part}`];
  const f = S.filters[`${it.subj}#${it.part}`] || 'all';
  const qs = p.questions.filter(q => matchFilter(q, f));
  if (!qs.length) { list.innerHTML = `<div class="quiz-empty">${f === 'all' ? '이 PART에는 기출이 없어요.' : '이 필터에 해당하는 문제가 없어요.'}</div>`; return; }
  list.innerHTML = qs.map(q => qCard(q, p.questions.indexOf(q))).join('');
  bindCards();
}

function bindCommon() {
  const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
  on('#resumeBtn', () => {
    const cur = spined[clamp(S.unit, 0, spined.length - 1)];
    if (!cur) S.unit = firstQuizUnit(DATA.subjects[0].key);
    else if (cur.t === 'page' && !SRC.map.has(cur.p)) {
      const m = PART_OF_PAGE[cur.p];
      S.unit = firstQuizUnit(m ? m.subj : DATA.subjects[0].key);
    }
    S.view = 'read'; saveState(); render();
  });
  on('#wrongCk', () => { S.view = 'wrong'; saveState(); render(); });
  on('#tocBtn2', openDrawer);
  on('#setBtn', () => openSettings());
  on('#setBtnTop', () => openSettings());
  on('#homeBtn', () => goHome());
  on('#backBtn', () => {
    const bk = S.setBack; S.setBack = null;
    if (bk && bk.view && bk.view !== 'set') { S.view = bk.view; if (bk.unit != null) S.unit = bk.unit; render(); }
    else { S.view = 'lib'; render(); }
  });
  on('#regBtn', () => openReg());
  on('#regBtn2', () => { openReg(); });
  on('#sidePrev', () => go(-1));
  on('#sideNext', () => go(1));
  on('#tbToggle', () => {
    tbOpen = !tbOpen;
    const r = $('#hrow2'), b = $('#tbToggle');
    if (r) r.classList.toggle('hide', !tbOpen);
    if (b) { b.classList.toggle('on', tbOpen); b.setAttribute('aria-expanded', String(tbOpen)); }
    schedulePageZoom();   /* 헤더 높이가 바뀌므로 화면맞춤 크기 다시 계산 */
  });
  on('#pzOut', () => pzStep(-1));
  on('#pzIn', () => pzStep(1));
  on('#backChip', () => { const u = S.returnTo; S.returnTo = null; if (u != null) { S.unit = u; render(); } });
  $$('#fitSeg button').forEach(b => b.onclick = () => setFit(b.dataset.fit));
  on('#clearPages', async () => {
    if (!confirm('기기에 저장한 이론 페이지 이미지를 모두 지울까요? (회독 기록과 등록한 PDF는 남습니다)')) return;
    await DB.clear('pages');
    PDFX.done.clear(); PDFX.mem.clear();
    for (const u of PDFX.urls.values()) URL.revokeObjectURL(u);
    PDFX.urls.clear();
    toast('이미지 캐시를 비웠어요'); render();
  });
  $$('#themeSeg button').forEach(b => b.onclick = () => { S.theme = b.dataset.t; saveState(false); render(); });
  $$('#fsSeg button').forEach(b => b.onclick = () => { S.fontScale = parseFloat(b.dataset.f); saveState(false); render(); });
  $$('[data-subj]').forEach(b => b.onclick = () => {
    S.unit = firstQuizUnit(b.dataset.subj);
    S.view = 'read'; S.scrollY = 0; S.lastQid = null;
    saveState(); render();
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
  if (S.view === 'read' || S.view === 'wrong') bindCards();
}

function bindCards() {
  $$('[data-theory]').forEach(b => b.onclick = () => {
    const pg = parseInt(b.dataset.theory, 10);
    if (!pg) return;
    S.returnTo = S.unit;
    S.unit = unitOfPage(pg);
    S.view = 'read'; S.scrollY = 0; S.lastQid = null;
    saveState(); render();
    const m = PART_OF_PAGE[pg];
    if (m && !SRC.map.has(pg)) {
      /* 이 기기에 그 과목 PDF가 아직 없다 — 등록 시트를 바로 열어 준다 */
      toast(`${SUBJ_NAME[m.subj]} 이론은 그 과목 PDF를 등록하면 열립니다`);
      openReg({ id: m.subj, range: SUBJ_RANGE[m.subj] }, false);
    }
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
        ${p.questions.length ? `<button class="q" data-go-quiz="${s.key}#${p.no}">기출</button>` : ''}
      </div>`;
    }).join('');
    return `<div class="dr-subj"><button data-go-page="${s.parts[0].start}">
      ${escapeHtml(s.name)}<span class="pct">${st.seen}/${st.total}</span></button>
      <div class="dr-ch">${rows}</div></div>`;
  }).join('') + `<div class="dr-foot">
      <button class="btn sm" data-dr="reg">📖 이론서 PDF ${hasSource() ? '관리' : '등록'}</button>
      <button class="btn sm ghost" data-dr="set">설정</button>
    </div>`;
  $$('#drBody [data-go-page]').forEach(b => b.onclick = () => {
    S.unit = unitOfPage(parseInt(b.dataset.goPage, 10)); S.view = 'read'; saveState(); closeDrawer(); render();
  });
  $$('#drBody [data-go-quiz]').forEach(b => b.onclick = () => {
    const [sk, pn] = b.dataset.goQuiz.split('#');
    S.unit = unitOfQuiz(sk, parseInt(pn, 10)); S.view = 'read'; saveState(); closeDrawer(); render();
  });
  $$('#drBody [data-dr]').forEach(b => b.onclick = () => {
    if (b.dataset.dr === 'reg') { closeDrawer(); openReg(); }
    else openSettings();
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
function goPage(delta) {
  const it = spined[S.unit];
  if (it && it.t === 'page') {
    const u = unitOfPage(it.p + delta);
    if (u >= 0) { S.lastPage = it.p + delta; S.unit = u; queueCurrent(it.p + delta); saveState(); render(); }
    return;
  }
  go(delta);
}

function openSettings() {
  if (S.view !== 'set') S.setBack = { view: S.view, unit: S.unit };
  closeDrawer(); closeReg();
  S.view = 'set';
  render();
}
function goHome() {
  closeDrawer(); closeZoom(); closeReg();
  S.setBack = null; S.returnTo = null;
  S.view = 'lib';
  saveState();
  render();
}

function openZoom(html) {
  closeZoom();
  const d = document.createElement('div');
  d.className = 'zoom'; d.id = 'zoom';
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
  toastTimer = setTimeout(() => t.remove(), 2200);
}

/* ─────────────────── PDF 등록 시트 (전체 / 과목별) ─────────────────── */
const REG = { open: false, tab: 'each', pick: null, target: null, busy: false, loading: false, viaTheory: false };

function openReg(target, autoPick) {
  REG.open = true;
  REG.pick = null;
  REG.loading = false;
  REG.target = target || null;
  REG.viaTheory = autoPick === false;   /* 이론 보기에서 열린 시트 — 등록이 끝나면 바로 이론으로 */
  if (target && target.id && target.id !== 'all') REG.tab = 'each';
  $('#reg').hidden = false;
  document.body.classList.add('regopen');
  renderReg();
  /* 파일 고르기는 손가락 제스처 안에서 바로 열어야 iOS가 막지 않는다.
     autoPick === false면 시트만 열고, 사용자가 그 과목 [등록]을 눌렀을 때 연다. */
  if (target && autoPick !== false) askFile(target);
}
function closeReg() {
  REG.open = false; REG.pick = null; REG.target = null; REG.loading = false; REG.viaTheory = false;
  $('#reg').hidden = true;
  document.body.classList.remove('regopen');
  render();
}
function paintRegProgress() {
  const el = $('#regProg'); if (!el || !REG.pick) return;
  const t = REG.pick;
  const to = Math.min(BOOK_PAGES, t.bookStart + t.pages - 1);
  let have = 0;
  for (let p = t.bookStart; p <= to; p++) if (PDFX.done.has(p)) have++;
  const tot = Math.max(1, to - t.bookStart + 1);
  el.innerHTML = `<div class="pl"><span>이미지 준비</span><span>${have}/${tot}쪽</span></div>
    <div class="pb"><i style="width:${(have / tot * 100).toFixed(1)}%"></i></div>`;
}

function renderReg() {
  $$('#regTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === REG.tab));
  const body = $('#regBody');
  if (!body) return;
  if (REG.pick) { body.innerHTML = regPickHtml(); bindRegPick(); return; }
  if (REG.loading) {
    body.innerHTML = `<div class="regload"><div class="spin"></div>
      <span>PDF를 읽는 중…<br><span style="font-size:11.5px;color:var(--mut)">큰 파일은 10초쯤 걸릴 수 있어요</span></span></div>`;
    return;
  }
  if (REG.tab === 'all') {
    const cov = coverOf(1, BOOK_PAGES);
    body.innerHTML = `
      <p class="lead">27년 개정판 PDF <b>한 파일</b>을 그대로 넣습니다. 360쪽을 차례로 이미지로 바꿔 두고,
        변환이 끝난 쪽부터 바로 읽을 수 있어요.</p>
      <div class="regrow" style="cursor:default;margin-bottom:10px">
        <div class="rn"><b>${cov.have}/${BOOK_PAGES}쪽 준비됨</b>
          <span>${PDFX.done.size}쪽 이미지 저장 · 첫 변환 3~6분</span></div>
      </div>
      <button class="bigpick" id="pickAll">PDF 파일 고르기</button>
      <button class="bigpick ghost" id="goEach">과목별로 나눠서 넣기</button>`;
    const pa = $('#pickAll'); if (pa) pa.onclick = () => askFile({ id: 'all' });
    const ge = $('#goEach'); if (ge) ge.onclick = () => { REG.tab = 'each'; renderReg(); };
    return;
  }
  const rows = DATA.subjects.map(s => {
    const rg = SUBJ_RANGE[s.key], c = coverOf(rg.start, rg.end);
    const full = c.have >= c.total;
    const st = full ? `준비 완료<br>${c.total}쪽` : (c.have ? `${c.have}/${c.total}쪽` : `${rg.start}–${rg.end}쪽`);
    return `<div class="regrow${c.have ? ' reg' : ''}" data-reg="${s.key}">
      <div class="rn"><b>${escapeHtml(s.name)}</b><span>p.${rg.start}–${rg.end} · ${c.total}쪽</span></div>
      <div class="st${full ? ' full' : (c.have ? ' ok' : '')}">${st}</div>
      <span class="go">${c.have ? '다시' : '등록'}</span>
    </div>`;
  }).join('');
  body.innerHTML = `
    <p class="lead">과목 PDF만 골라서 넣을 수 있어요. <b>필요한 과목부터</b> 등록하면 그 과목 이론이 바로 열립니다.
      (한 파일이 360쪽이면 자동으로 전체 등록으로 바뀝니다)</p>
    ${rows}
    <button class="bigpick ghost" id="goAll">전체 PDF 한 번에 넣기</button>`;
  $$('#regBody [data-reg]').forEach(r => r.onclick = () => {
    const sk = r.dataset.reg;
    askFile({ id: sk, range: SUBJ_RANGE[sk] });
  });
  const ga = $('#goAll'); if (ga) ga.onclick = () => { REG.tab = 'all'; renderReg(); };
  paintRegProgress();
}

async function askFile(target) {
  if (target) REG.target = target;
  const inp = $('#regFile');
  inp.value = '';
  inp.click();
}

async function onRegFile(file) {
  const t = REG.target;
  if (!file) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { toast('PDF 파일이 아니에요'); return; }
  REG.loading = true; renderReg();
  let buf, doc;
  try {
    buf = await file.arrayBuffer();
    doc = await openDocFromBuffer(buf);
  } catch (e) { console.error(e); REG.loading = false; renderReg(); toast('PDF를 열지 못했어요'); return; }
  REG.loading = false;
  const n = doc.numPages;
  if (!t || t.id === 'all' || n >= BOOK_PAGES) {
    REG.pick = { id: 'all', name: file.name, file, doc, pages: n, bookStart: 1, range: null };
  } else {
    const rg = (t && t.range) || SUBJ_RANGE[t.id] || { start: 1, end: n };
    REG.pick = { id: t.id, name: file.name, file, doc, pages: n, bookStart: rg.start, range: rg, subj: t.id };
  }
  if (REG.pick.id !== 'all' && n === (REG.pick.range.end - REG.pick.range.start + 1)) REG.pick.exact = true;
  renderReg();
}

function regPickHtml() {
  const p = REG.pick;
  const to = Math.min(BOOK_PAGES, p.bookStart + p.pages - 1);
  const over = p.bookStart + p.pages - 1 > BOOK_PAGES;
  const subjName = p.subj ? SUBJ_NAME[p.subj] : '전체';
  const note = p.id === 'all'
    ? `책 1쪽부터 ${Math.min(p.pages, BOOK_PAGES)}쪽까지 이 PDF로 채웁니다.`
    : `${subjName} 구간에 넣습니다. 이 PDF의 첫 쪽이 책의 <b>${p.bookStart}쪽</b>이 됩니다.`;
  return `<p class="lead">파일을 읽었어요. 시작 쪽을 확인해 주세요.</p>
    <div class="regpick">
      <div class="fn">${escapeHtml(p.name)}</div>
      <div class="fd">${p.pages}쪽 · ${subjName}${p.exact ? ' · 구간과 쪽수가 맞습니다' : ''}</div>
      <div class="rowin">
        <label for="bpIn">책의 시작 쪽</label>
        <input type="number" id="bpIn" min="1" max="${BOOK_PAGES}" value="${p.bookStart}" inputmode="numeric">
        <span style="font-size:12px;color:var(--mut)">→ ${p.bookStart}–${to}쪽</span>
      </div>
      <div class="warn ${over ? '' : 'ok'}">${over
        ? `책은 ${BOOK_PAGES}쪽까지예요. ${p.bookStart + p.pages - 1 - BOOK_PAGES}쪽은 버려집니다.`
        : note}</div>
      <div class="btnrow">
        <button class="btn primary" id="doReg">등록하고 이미지 준비</button>
        <button class="btn ghost" id="cancelReg">취소</button>
      </div>
      <div class="progline" id="regProg"></div>
    </div>`;
}
function bindRegPick() {
  const inp = $('#bpIn');
  if (inp) inp.oninput = () => {
    const v = clamp(parseInt(inp.value || '1', 10) || 1, 1, BOOK_PAGES);
    REG.pick.bookStart = v;
    renderReg();
  };
  const ok = $('#doReg'); if (ok) ok.onclick = doRegister;
  const cc = $('#cancelReg'); if (cc) cc.onclick = () => { REG.pick = null; renderReg(); };
}

async function doRegister() {
  const p = REG.pick;
  if (!p || REG.busy) return;
  REG.busy = true;
  const okBtn = $('#doReg'); if (okBtn) { okBtn.disabled = true; okBtn.textContent = '저장 중…'; }
  try {
    await DB.put('files', p.file, 'src:' + p.id);
    const entry = { id: p.id, name: p.name, pageCount: p.pages, bookStart: p.bookStart, ts: Date.now() };
    SRC.list = SRC.list.filter(x => x.id !== p.id).concat([entry]);
    await DB.put('meta', SRC.list, 'sources');
    SRC.docs.set(p.id, p.doc);
    /* 이 구간의 예전 이미지는 새 PDF로 다시 만든다 */
    const from = p.bookStart, to = Math.min(BOOK_PAGES, p.bookStart + p.pages - 1);
    for (let pg = from; pg <= to; pg++) {
      await DB.del('pages', pg).catch(() => {});
      PDFX.done.delete(pg);
      if (PDFX.mem.has(pg)) PDFX.mem.delete(pg);
      if (PDFX.urls.has(pg)) { URL.revokeObjectURL(PDFX.urls.get(pg)); PDFX.urls.delete(pg); }
    }
    mpageCache = null;
    rebuildMap();
    toast(`${p.subj ? SUBJ_NAME[p.subj] : '전체 PDF'} 등록 완료 · 이미지를 차례로 준비합니다`);
    Q.cur = p.bookStart;
    startLoop();
    updateCacheBar();
    REG.pick = null;
    renderReg();
    render();
    /* 이론 보기로 들어와 등록했다면 시트를 닫고 그 이론 쪽을 보여 준다 */
    if (REG.viaTheory) { REG.viaTheory = false; closeReg(); }
  } catch (e) {
    console.error('register', e);
    toast('등록하지 못했어요 · 저장 공간을 확인해 주세요');
    if (okBtn) { okBtn.disabled = false; okBtn.textContent = '등록하고 이미지 준비'; }
  } finally { REG.busy = false; }
}

/* ─────────────────────── 시작 ─────────────────────── */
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
  buildSpine();
  pdfjsLib.GlobalWorkerOptions.workerSrc = '../pdfjs.worker.min.js';   /* 통합판: phone/ 하위 폴더 */
  try {
    const list = await DB.get('meta', 'sources');
    if (Array.isArray(list)) SRC.list = list.filter(x => x && x.id && x.pageCount);
    const keys = await DB.keys('pages');
    PDFX.done = new Set(keys.map(Number));
  } catch (e) { console.warn('boot db', e); }
  mpageCache = null;
  rebuildMap();
  S.view = resumeView();        /* 껐다 켜도 보던 화면으로 */
  resumePending = (S.view === 'read' || S.view === 'wrong');
  render();
  if (hasSource()) startLoop();
}

/* 통합 셸이 모드 전환 직전에 부른다 — 보던 자리를 지금 저장 */
window.ebookUnifiedFlush = () => { try { trackPos(); } catch (e) { /* */ } };

document.addEventListener('DOMContentLoaded', () => {
  boot();
  $('#prevBtn').onclick = () => go(-1);
  $('#nextBtn').onclick = () => go(1);
  $('#tocBtn').onclick = openDrawer;
  $('#wrongBtn').onclick = () => { S.view = 'wrong'; saveState(); render(); };
  $('#drClose').onclick = closeDrawer;
  $$('#drawer [data-close]').forEach(el => el.onclick = closeDrawer);
  $('#regClose').onclick = () => { REG.pick = null; closeReg(); };
  $$('#reg [data-regclose]').forEach(el => el.onclick = () => { REG.pick = null; closeReg(); });
  $$('#regTabs button').forEach(b => b.onclick = () => { REG.tab = b.dataset.tab; REG.pick = null; renderReg(); });
  const rf = $('#regFile');
  if (rf) rf.addEventListener('change', e => { onRegFile(e.target.files[0]); e.target.value = ''; });

  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (S.view !== 'read') return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') go(1);
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1);
    if (e.key === 'Escape') closeDrawer();
  });

  /* 스와이프: 확대하지 않은 이론 화면에서는 쪽 넘김, 확대 상태에서는 가로 이동에 맡긴다 */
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
    if (inPage && (S.pfit === 'screen' || S.pzoom > 1.01)) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dy) < 80) go(dx < 0 ? 1 : -1);
  }, { passive: true });

  window.addEventListener('resize', onViewportResize);
  window.addEventListener('orientationchange', onViewportResize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onViewportResize);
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
});
