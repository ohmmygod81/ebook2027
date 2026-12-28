/* 2027 전기기사 필기 치트키 · 아이폰 모드 중요표시(읽기 전용) 오버레이 (2026-12-28)
   PC·아이패드(desk/ink.js)와 공용 PC(404 위장판)에서 그어 둔 형광펜·펜 획을
   아이폰 이론 쪽(#pw > #pgImg) 위에 그대로 그려 보여 준다. **읽기 전용** — 그리기·지우기·도구 바 없음.

   - Firebase RTDB ebook2027_sync_v1/choi_ebook_ink_v1/{쪽}.json 을 **GET만** 한다(쓰기 호출 없음).
     구조 { strokes:[{ id, t:'hl'|'pen', c, w, s:0|1, p:[[x,y],...], u }], del:{ id: 삭제시각 }, updatedAt }
   - 그리기 규칙은 desk/ink.js 와 1:1 동일:
     형광펜(t==='hl') globalAlpha 0.5 · 펜(t==='pen') 1.0 · lineCap/lineJoin 'round' ·
     굵기 max(1, w * 캔버스 가로px) · 좌표 [0~1] 정규화 · 직선(s:1)은 첫점→끝점 · 한 점은 원(arc) 채움 ·
     del[id] 가 그 획의 u 보다 새로우면(>) 표시하지 않음, 아니면(되돌리기로 살아남) 표시.
   - 캔버스는 #pgImg 의 실제 표시 위치·크기와 정확히 겹치게 #pw 안에 두고 pointer-events:none —
     터치·스크롤·핀치줌·배율·쪽 넘김을 전혀 방해하지 않는다.
   - app.js 는 손대지 않는다: #stage 의 DOM 변화(MutationObserver) · #pw/#pgImg 크기 변화(ResizeObserver) ·
     img load/attributes 를 감지해 오버레이를 자동으로 붙이고 다시 그린다.
   - 쪽을 열 때 TTL 15초 메모리 캐시. 화면이 보이는 동안 15초마다 현재 쪽을 가볍게 다시 읽고,
     visibilitychange 로 다시 포그라운드가 되면 즉시 다시 읽는다.
   - 오프라인·오류는 콘솔 출력 없이 조용히 무시한다(화면은 그대로). */
(function () {
  'use strict';

  const BASE = 'https://hoho-a270e-default-rtdb.firebaseio.com/ebook2027_sync_v1/choi_ebook_ink_v1/';
  const HL_ALPHA = 0.5;             /* 형광펜 획만 50% 투명도로 (desk/ink.js 와 같은 값) */
  const HL_DEFAULT = '#9ef01a';
  const PEN_DEFAULT = '#e03131';
  const W_NORMAL = { hl: 0.022, pen: 0.0052 };   /* desk WIDTH[t].normal */
  const PAGE_TTL = 15000;           /* 같은 쪽을 다시 열 때 서버를 다시 보는 간격 */
  const POLL_MS = 15000;            /* 보고 있는 동안 현재 쪽 재조회 간격 */
  const FAIL_TTL = 5000;            /* 실패한 뒤 잠깐 쉬는 시간 */
  const MAX_POINTS = 4000;
  const MAX_PAGES = 60;

  /* ── 쪽별 메모리 캐시 (서버 읽기 전용) ── */
  const cache = new Map();          /* pageNum -> { strokes, updatedAt, loaded, fetchedAt, failAt, loading, lastUse } */

  function pageState(page) {
    let pg = cache.get(page);
    if (!pg) {
      pg = { strokes: [], updatedAt: 0, loaded: false, fetchedAt: 0, failAt: 0, loading: null, lastUse: Date.now() };
      cache.set(page, pg);
      if (cache.size > MAX_PAGES) {
        const cand = Array.from(cache.entries()).filter(([p]) => p !== page && p !== curPage)
          .sort((a, b) => a[1].lastUse - b[1].lastUse);
        while (cache.size > MAX_PAGES && cand.length) cache.delete(cand.shift()[0]);
      }
    }
    pg.lastUse = Date.now();
    return pg;
  }

  const r4 = v => Math.round(v * 10000) / 10000;
  const urlOf = page => BASE + page + '.json';

  /* ── 서버 값 정리·병합 (desk/ink.js sanitize + 읽기 전용 병합과 같은 규칙) ── */
  function sanitize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = String(raw.id || '').slice(0, 80);
    if (!id) return null;
    const t = raw.t === 'hl' ? 'hl' : raw.t === 'pen' ? 'pen' : '';
    if (!t) return null;
    const c = /^#[0-9a-fA-F]{3,8}$/.test(String(raw.c || '')) ? raw.c : (t === 'hl' ? HL_DEFAULT : PEN_DEFAULT);
    let w = +raw.w;
    if (!(w > 0.0005 && w < 0.3)) w = W_NORMAL[t];
    const s = raw.s ? 1 : 0;
    const p = [];
    if (Array.isArray(raw.p)) {
      for (const pt of raw.p) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const x = +pt[0], y = +pt[1];
        if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) continue;
        p.push([r4(x), r4(y)]);
        if (p.length >= MAX_POINTS) break;
      }
    }
    if (!p.length) return null;
    const u = +raw.u || +raw.at || 0;
    return { id, t, c, w, s, p: s ? [p[0], p[p.length - 1]] : p, u };
  }

  /* 서버의 쪽 상태를 그대로 표시 상태로 만든다(이 기기에는 쓰는 획이 없으므로 서버가 전부).
     삭제(del) 시각이 획의 u 보다 새로우면 빼고, 아니면(되돌리기로 살아난 획) 남긴다 — desk 와 같은 비교. */
  function applyServer(pg, sv) {
    const map = new Map();
    const del = {};
    if (sv && typeof sv === 'object') {
      const sDel = (sv.del && typeof sv.del === 'object' && !Array.isArray(sv.del)) ? sv.del : {};
      for (const id in sDel) { const t = +sDel[id] || 0; if (t > 0) del[id] = t; }
      const sStrokes = Array.isArray(sv.strokes) ? sv.strokes : [];
      for (const raw of sStrokes) {
        const st = sanitize(raw);
        if (!st) continue;
        const cur = map.get(st.id);
        if (!cur || (st.u || 0) > (cur.u || 0)) map.set(st.id, st);
      }
      if ((+sv.updatedAt || 0) > pg.updatedAt) pg.updatedAt = +sv.updatedAt || 0;
    }
    const out = [];
    for (const [id, st] of map) {
      const d = del[id] || 0;
      if (d && d > (st.u || 0)) continue;     /* 삭제가 더 새롭다 → 표시하지 않음 */
      out.push(st);
    }
    pg.strokes = out;
  }

  /* ── 서버 읽기 (GET 전용) ── */
  function fetchPage(page, force) {
    const pg = pageState(page);
    if (pg.loading) return pg.loading;
    if (pg.failAt && (Date.now() - pg.failAt) < FAIL_TTL) return Promise.resolve();
    if (!force && pg.loaded && (Date.now() - pg.fetchedAt) < PAGE_TTL) return Promise.resolve();
    pg.loading = (async () => {
      try {
        const r = await fetch(urlOf(page), { method: 'GET', cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const sv = await r.json().catch(() => null);
        pg.loaded = true; pg.fetchedAt = Date.now(); pg.failAt = 0;
        applyServer(pg, sv);
      } catch (e) {
        pg.failAt = Date.now();               /* 조용히 무시 — 콘솔 출력 없음 */
      } finally {
        pg.loading = null;
      }
      if (curPage === page && cv && !cv.hidden) redraw();
    })();
    return pg.loading;
  }

  /* ── 그리기 (desk/ink.js drawStroke 와 1:1) ── */
  function drawStroke(ctx, st, W, H) {
    const pts = st.p;
    if (!pts || !pts.length) return;
    const lw = Math.max(1, (st.w || 0.004) * W);
    ctx.save();
    ctx.globalAlpha = (st.t === 'hl') ? HL_ALPHA : 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = st.c;
    ctx.fillStyle = st.c;
    ctx.lineWidth = lw;
    if (st.s) {
      const a = pts[0], b = pts[pts.length - 1];
      if (pts.length === 1 || (a[0] === b[0] && a[1] === b[1])) {
        ctx.beginPath(); ctx.arc(a[0] * W, a[1] * H, lw / 2, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.beginPath(); ctx.moveTo(a[0] * W, a[1] * H); ctx.lineTo(b[0] * W, b[1] * H); ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (pts.length === 1) {
      ctx.beginPath(); ctx.arc(pts[0][0] * W, pts[0][1] * H, lw / 2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0] * W, pts[0][1] * H);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * W, pts[i][1] * H);
    ctx.stroke();
    ctx.restore();
  }

  function redraw() {
    if (!cv) return;
    const W = cv.width, H = cv.height;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!curPage || !W || !H) return;
    const pg = cache.get(curPage);
    if (!pg || !pg.strokes.length) return;
    for (const st of pg.strokes) drawStroke(ctx, st, W, H);
  }

  /* ── 오버레이 캔버스 ── */
  let cv = null;                    /* 지금 붙어 있는 canvas.inkcv-ro */
  let curPw = null;
  let curImg = null;
  let curPage = 0;
  let ro = null, roPw = null, roImg = null;
  const loadBound = typeof WeakSet !== 'undefined' ? new WeakSet() : null;

  function parsePage(img) {
    if (!img) return 0;
    const m = /(\d+)\s*쪽/.exec(img.getAttribute('alt') || '');
    const n = m ? parseInt(m[1], 10) : 0;
    return n > 0 ? n : 0;
  }

  function ensureCV(pw) {
    if (cv && cv.isConnected && cv.parentElement === pw) return cv;
    if (cv && cv.parentNode) cv.parentNode.removeChild(cv);
    cv = document.createElement('canvas');
    cv.className = 'inkcv-ro';
    cv.setAttribute('aria-hidden', 'true');
    cv.hidden = true;
    pw.appendChild(cv);
    return cv;
  }

  function hideOverlay() {
    if (cv) cv.hidden = true;
  }

  /* #pgImg 의 실제 표시 상자와 정확히 겹치게 — #pw 의 스크롤 내용 좌표 기준 */
  function layout(c, pw, img) {
    const pr = pw.getBoundingClientRect();
    const ir = img.getBoundingClientRect();
    const w = ir.width, h = ir.height;
    if (w < 10 || h < 10) { c.hidden = true; return false; }
    const left = ir.left - pr.left - (pw.clientLeft || 0) + (pw.scrollLeft || 0);
    const top = ir.top - pr.top - (pw.clientTop || 0) + (pw.scrollTop || 0);
    c.style.left = left + 'px';
    c.style.top = top + 'px';
    c.style.width = w + 'px';
    c.style.height = h + 'px';
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const bw = Math.max(1, Math.round(w * dpr)), bh = Math.max(1, Math.round(h * dpr));
    if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
    c.hidden = false;
    return true;
  }

  function observe(pw, img) {
    if (!ro) return;
    if (roPw !== pw) { if (roPw) { try { ro.unobserve(roPw); } catch (_) { } } ro.observe(pw); roPw = pw; }
    if (roImg !== img) { if (roImg) { try { ro.unobserve(roImg); } catch (_) { } } ro.observe(img); roImg = img; }
  }

  function resetCurrent() {
    if (ro && roPw) { try { ro.unobserve(roPw); } catch (_) { } }
    if (ro && roImg) { try { ro.unobserve(roImg); } catch (_) { } }
    roPw = null; roImg = null;
    curPw = null; curImg = null; curPage = 0;
  }

  /* ── 화면과 맞추기 ── */
  function sync() {
    const pw = document.getElementById('pw');
    if (!pw) {
      if (cv) cv.hidden = true;
      if (cv && !cv.isConnected) cv = null;
      resetCurrent();
      return;
    }
    const img = pw.querySelector('#pgImg');
    if (!img) {
      /* showNoSource 등으로 #pgImg 가 사라짐 → 오버레이도 숨김 */
      if (cv) cv.hidden = true;
      if (cv && (!cv.isConnected || cv.parentElement !== pw)) cv = null;
      resetCurrent();
      return;
    }
    curPw = pw; curImg = img;
    observe(pw, img);
    if (loadBound && !loadBound.has(img)) {
      loadBound.add(img);
      img.addEventListener('load', scheduleSync);
    }
    const page = parsePage(img);
    if (!page || img.hidden || !img.isConnected || img.naturalWidth === 0 || img.clientWidth < 10 || img.clientHeight < 10) {
      hideOverlay();
      if (!page) curPage = 0;
      return;
    }
    const c = ensureCV(pw);
    if (!layout(c, pw, img)) return;
    const pageChanged = curPage !== page;
    curPage = page;
    redraw();
    const pg = pageState(page);
    if (pageChanged || !pg.loaded || (Date.now() - pg.fetchedAt) >= PAGE_TTL) fetchPage(page, false);
  }

  let queued = false;
  function scheduleSync() {
    if (queued) return;
    queued = true;
    const run = () => { queued = false; try { sync(); } catch (_) { /* 조용히 */ } };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  /* ── DOM 변화 감지 (app.js 무수정) ── */
  function onMutations(muts) {
    for (const m of muts) {
      if (cv && m.target === cv) continue;                         /* 우리 캔버스 속성 변화는 무시 */
      if (m.type === 'childList') {
        let foreign = false;
        for (const n of m.addedNodes) { if (n !== cv) { foreign = true; break; } }
        if (!foreign) for (const n of m.removedNodes) { if (n !== cv) { foreign = true; break; } }
        if (!foreign) continue;
      }
      scheduleSync();
      return;
    }
  }

  function init() {
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => scheduleSync());
    }
    const stage = document.getElementById('stage');
    if (stage && typeof MutationObserver !== 'undefined') {
      new MutationObserver(onMutations).observe(stage, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ['hidden', 'src', 'alt', 'style', 'class']
      });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (curPage && curImg && curImg.isConnected && !curImg.hidden) fetchPage(curPage, true);
        scheduleSync();
      }
    });
    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('orientationchange', scheduleSync, { passive: true });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('pageshow', scheduleSync);
    setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!curPage || !curPw || !curImg || !curImg.isConnected || curImg.hidden) return;
      if (!cv || cv.hidden) return;
      fetchPage(curPage, true);                  /* 15초마다 현재 쪽을 가볍게 다시 읽는다 */
    }, POLL_MS);
    scheduleSync();
  }

  window.EbookInkView = {
    refresh: () => { if (curPage) return fetchPage(curPage, true); return Promise.resolve(); },
    sync: scheduleSync,
    debug: () => ({
      page: curPage, hasCanvas: !!cv, canvasHidden: !cv || cv.hidden,
      canvasRect: cv ? (() => { const r = cv.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })() : null,
      imgRect: curImg ? (() => { const r = curImg.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })() : null,
      backing: cv ? { w: cv.width, h: cv.height } : null,
      pages: cache.size, strokes: curPage && cache.get(curPage) ? cache.get(curPage).strokes.length : 0
    }),
    strokes: page => { const pg = cache.get(page); return pg ? pg.strokes.map(s => ({ ...s, p: s.p.map(x => x.slice()) })) : []; },
    serverURL: urlOf
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
