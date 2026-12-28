/* 2027 전기기사 필기 치트키 · 이론 PDF 필기 레이어 (2026-12-28)
   형광펜(연두·주황·분홍 형광톤, 50% 투명도) · 펜(빨강·검정, 100%) · 지우개(획 단위) · 직선 밑줄 · 되돌리기 · 이 쪽 지우기(2단계)
   - 평소에는 꺼져 있다. 상단 바의 '필기' 버튼을 누를 때만 작은 플로팅 도구 바가 뜬다(쪽 크기 변화 0px).
   - 모든 획 좌표는 쪽(pageNum) 기준 정규화 비율 0~1, 굵기 w 도 쪽 너비 비율이다 →
     1·2쪽 · 확대 · 창 크기 · 유튜브 열기/닫기 · 기기 전환에서도 같은 글자 위에 그대로 그려진다.
   - 저장: Firebase RTDB ebook2027_sync_v1/choi_ebook_ink_v1/{pageNum}.json
     { strokes: [{ id, t:'hl'|'pen', c, w, s:0|1, p:[[x,y],...], u }], del: { id: 삭제시각 }, updatedAt }
     기존 choi_ebook·choi_ebook_pos 칸은 건드리지 않는다. 쪽 단위 800ms 디바운스 PUT.
   - 공용 PC(404 위장판)는 localStorage·IndexedDB를 쓰지 않는다(메모리 캐시만) —
     잠그면 EbookInk.wipe()가 메모리 캐시·캔버스·도구 바를 즉시 전부 비운다. */
(function () {
  'use strict';

  const BASE = 'https://hoho-a270e-default-rtdb.firebaseio.com/ebook2027_sync_v1/choi_ebook_ink_v1/';
  const HL_COLORS = ['#9ef01a', '#ff9914', '#ff5ea8'];   /* 연두형광 · 주황형광 · 분홍형광 */
  const HL_LABELS = { '#9ef01a': '연두', '#ff9914': '주황', '#ff5ea8': '분홍' };
  const HL_ALPHA = 0.5;            /* 형광펜 획만 50% 투명도로 그린다(펜은 100% 선명) */
  const PEN_COLORS = ['#e03131', '#212529'];
  const WIDTH = { hl: { thin: 0.014, normal: 0.022 }, pen: { thin: 0.0028, normal: 0.0052 } };
  const SAVE_DEBOUNCE = 800;
  const PAGE_TTL = 15000;          /* 쪽을 다시 열 때 서버를 다시 보는 간격 */
  const POLL_MS = 15000;           /* 필기 바가 열려 있으면 보이는 쪽을 이 간격으로 갱신 */
  const ERASER_R = 0.02;           /* 지우개 반경(쪽 너비 비율) */
  const DEL_KEEP_MS = 14 * 86400000;
  const MAX_PAGES = 60;
  const MAX_UNDO = 40;
  const MAX_POINTS = 4000;

  const q = (s, r) => (r || document).querySelector(s);
  const qa = (s, r) => Array.from((r || document).querySelectorAll(s));
  const r4 = v => Math.round(v * 10000) / 10000;
  const clamp01 = v => Math.min(1, Math.max(0, v));
  const urlOf = page => BASE + page + '.json';

  /* ── 상태 ── */
  let inkOpen = false;
  let curTool = 'hl';              /* 'hand' | 'hl' | 'pen' | 'eraser' */
  let lastDrawTool = 'hl';
  let hlColor = HL_COLORS[0];
  let penColor = PEN_COLORS[0];
  let straight = false;
  let thick = 'normal';            /* 'thin' | 'normal' */
  let activePage = 0;
  let bar = null;
  let drawing = null;
  let wipeGen = 0;
  let seq = 0;
  let clearArmUntil = 0;
  let clearArmPage = 0;            /* 2단계 확인 중 지우기로 예약된 쪽(그 쪽만 지운다) */
  let clearArmTimer = null;
  let pollTimer = null;
  const cache = new Map();         /* pageNum -> 쪽 상태 (메모리에만) */

  function pageState(page) {
    let pg = cache.get(page);
    if (!pg) {
      pg = { strokes: [], del: {}, updatedAt: 0, loaded: false, fetchedAt: 0, failAt: 0,
             loading: null, dirty: false, saving: false, saveTimer: null, rev: 0, undo: [], lastUse: Date.now() };
      cache.set(page, pg);
      /* 너무 많이 쌓이면 오래된 쪽부터 비운다(저장 안 된 쪽·지금 보는 쪽은 남긴다) */
      if (cache.size > MAX_PAGES) {
        const cand = [...cache.entries()].filter(([p, s]) => p !== page && !s.dirty && !s.saving && p !== activePage)
          .sort((a, b) => a[1].lastUse - b[1].lastUse);
        while (cache.size > MAX_PAGES && cand.length) cache.delete(cand.shift()[0]);
      }
    }
    pg.lastUse = Date.now();
    return pg;
  }

  function newId() {
    seq = (seq + 1) % 46656;
    return Date.now().toString(36) + '-' + seq.toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  function isReadView() {
    try {
      return typeof S !== 'undefined' && S.view === 'read' && typeof BOOK !== 'undefined' && !!BOOK.doc;
    } catch (e) { return false; }
  }

  /* ── 쪽(leaf)과 필기 캔버스 ── */
  function leafPage(leaf) {
    for (const c of leaf.children) {
      if (c.tagName === 'CANVAS' && !c.classList.contains('inkcv')) {
        const n = parseInt(c.getAttribute('aria-label') || '', 10);
        if (n > 0) return n;
      }
    }
    return 0;
  }
  function visibleLeaves() {
    return qa('#spread .leaf').filter(l => !l.hidden && l.clientWidth > 10 && l.clientHeight > 10);
  }
  function visiblePageNums() {
    const out = [];
    for (const l of visibleLeaves()) { const p = leafPage(l); if (p) out.push(p); }
    return out;
  }
  function leafOfPage(page) {
    for (const l of visibleLeaves()) if (leafPage(l) === page) return l;
    return null;
  }

  function childInkCv(leaf) {
    if (!leaf) return null;
    for (const c of leaf.children) if (c.tagName === 'CANVAS' && c.classList.contains('inkcv')) return c;
    return null;
  }

  let ro = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(entries => {
      for (const en of entries) {
        const leaf = en.target;
        if (!leaf.isConnected || leaf.hidden) continue;
        const cv = childInkCv(leaf);
        if (!cv) continue;
        fitCanvas(cv, leaf);
        redrawLeaf(leaf);
      }
    });
  }

  function ensureCanvas(leaf, page) {
    let cv = null;
    for (const c of leaf.children) if (c.tagName === 'CANVAS' && c.classList.contains('inkcv')) { cv = c; break; }
    if (!cv) {
      cv = document.createElement('canvas');
      cv.className = 'inkcv';
      cv.setAttribute('aria-hidden', 'true');
      cv.dataset.inkPage = String(page);
      leaf.appendChild(cv);
      bindPointer(cv);
      if (ro) ro.observe(leaf);
    } else if (cv.dataset.inkPage !== String(page)) {
      cv.dataset.inkPage = String(page);
    }
    return cv;
  }

  function fitCanvas(cv, leaf) {
    const w = leaf.clientWidth, h = leaf.clientHeight;
    if (w < 10 || h < 10) return false;
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const bw = Math.max(1, Math.round(w * dpr)), bh = Math.max(1, Math.round(h * dpr));
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; return true; }
    return false;
  }

  /* ── 그리기 ── */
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

  function redrawLeaf(leaf) {
    if (!leaf) return;
    const cv = childInkCv(leaf);
    if (!cv) return;
    const page = parseInt(cv.dataset.inkPage, 10) || 0;
    const W = cv.width, H = cv.height;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!page || !W || !H) return;
    const pg = cache.get(page);
    if (!pg) return;
    for (const st of pg.strokes) drawStroke(ctx, st, W, H);
  }

  function redrawPaper(page) {
    if (page) { const l = leafOfPage(page); if (l) redrawLeaf(l); }
    else for (const l of visibleLeaves()) redrawLeaf(l);
  }

  /* ── 서버 동기화 (쪽 단위) ── */
  function sanitize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = String(raw.id || '').slice(0, 80);
    if (!id) return null;
    const t = raw.t === 'hl' ? 'hl' : raw.t === 'pen' ? 'pen' : '';
    if (!t) return null;
    const c = /^#[0-9a-fA-F]{3,8}$/.test(String(raw.c || '')) ? raw.c : (t === 'hl' ? HL_COLORS[0] : PEN_COLORS[0]);
    let w = +raw.w;
    if (!(w > 0.0005 && w < 0.3)) w = WIDTH[t].normal;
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

  /* 서버 값과 지금 상태를 id 기준으로 합친다. 삭제(del)와 획(u)은 시각이 더 새로운 쪽이 이긴다.
     바뀐 게 있으면 true. */
  function mergeInto(pg, sv) {
    if (!sv || typeof sv !== 'object') return false;
    const sDel = (sv.del && typeof sv.del === 'object' && !Array.isArray(sv.del)) ? sv.del : {};
    const sStrokes = Array.isArray(sv.strokes) ? sv.strokes : [];
    let changed = false;

    for (const id in sDel) {
      const t = +sDel[id] || 0;
      if (t > (pg.del[id] || 0)) { pg.del[id] = t; changed = true; }
    }

    const map = new Map();
    for (const st of pg.strokes) if (st && st.id) map.set(st.id, st);
    for (const raw of sStrokes) {
      const st = sanitize(raw);
      if (!st) continue;
      const cur = map.get(st.id);
      if (!cur) { map.set(st.id, st); changed = true; }
      else if ((st.u || 0) > (cur.u || 0)) { map.set(st.id, st); changed = true; }
    }

    for (const [id, st] of Array.from(map.entries())) {
      const d = pg.del[id] || 0;
      if (d && d > (st.u || 0)) { map.delete(id); changed = true; }               /* 삭제가 더 새롭다 */
      else if (d && d <= (st.u || 0)) { delete pg.del[id]; changed = true; }      /* 되돌리기로 살아났다 */
    }

    if (changed) pg.strokes = Array.from(map.values());
    return changed;
  }

  function ensureLoaded(page, force) {
    const pg = pageState(page);
    if (pg.loading) return pg.loading;
    if (!force) {
      if (pg.loaded && (Date.now() - pg.fetchedAt) < PAGE_TTL) return Promise.resolve();
      if (pg.failAt && (Date.now() - pg.failAt) < 5000) return Promise.resolve();
    }
    const gen = wipeGen;
    const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    pg.loading = (async () => {
      try {
        const r = await fetch(urlOf(page), { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const sv = await r.json().catch(() => null);
        if (gen !== wipeGen) return;
        pg.loaded = true; pg.fetchedAt = Date.now(); pg.failAt = 0;
        if (sv && (+sv.updatedAt || 0) > pg.updatedAt) pg.updatedAt = +sv.updatedAt || 0;
        const changed = mergeInto(pg, sv);
        if (changed) redrawPaper(page);
        if (pg.dirty) scheduleSave(page);
      } catch (e) {
        if (gen === wipeGen && e && e.name !== 'AbortError') pg.failAt = Date.now();
      } finally {
        pg.loading = null;
      }
    })();
    return pg.loading;
  }

  function buildBody(pg) {
    const now = Date.now(), cutoff = now - DEL_KEEP_MS;
    const del = {};
    for (const id in pg.del) {
      const t = +pg.del[id] || 0;
      if (t >= cutoff) del[id] = t; else delete pg.del[id];
    }
    const strokes = pg.strokes.map(st => ({ id: st.id, t: st.t, c: st.c, w: st.w, s: st.s ? 1 : 0,
      p: st.p.map(pt => [pt[0], pt[1]]), u: st.u || 0 }));
    return { strokes, del, updatedAt: now };
  }

  function scheduleSave(page, delay) {
    const pg = pageState(page);
    if (pg.saveTimer) clearTimeout(pg.saveTimer);
    pg.saveTimer = setTimeout(() => {
      pg.saveTimer = null;
      if (pg.saving) { scheduleSave(page, 400); return; }
      savePage(page);
    }, delay == null ? SAVE_DEBOUNCE : delay);
  }

  function markDirty(page, delay) {
    const pg = pageState(page);
    pg.rev = (pg.rev || 0) + 1;
    pg.dirty = true;
    scheduleSave(page, delay);
  }

  async function savePage(page) {
    const pg = pageState(page);
    if (!pg.dirty || pg.saving) return;
    const gen = wipeGen;
    const rev = pg.rev;
    pg.saving = true;
    pg.savedAt = 0;
    const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    try {
      /* 다른 기기가 방금 쓴 획을 덮어쓰지 않도록 서버 값을 먼저 읽어 합친다 */
      try {
        const r = await fetch(urlOf(page), { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
        if (r.ok) {
          const sv = await r.json().catch(() => null);
          if (gen !== wipeGen) return;
          if (sv && (+sv.updatedAt || 0) > pg.updatedAt) pg.updatedAt = +sv.updatedAt || 0;
          if (mergeInto(pg, sv)) redrawPaper(page);
        }
      } catch (e) {
        if (gen !== wipeGen && e && e.name === 'AbortError') return;
      }
      if (gen !== wipeGen) return;
      const body = buildBody(pg);
      const empty = !body.strokes.length && !Object.keys(body.del).length;
      const res = empty
        ? await fetch(urlOf(page), { method: 'DELETE', signal: ctrl ? ctrl.signal : undefined })
        : await fetch(urlOf(page), { method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body), signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      if (gen !== wipeGen) return;
      pg.updatedAt = body.updatedAt;
      pg.fetchedAt = Date.now(); pg.loaded = true; pg.failAt = 0; pg.savedAt = Date.now();
      if (pg.rev === rev) pg.dirty = false;
    } catch (e) {
      if (gen === wipeGen) {
        pg.dirty = true; pg.failAt = Date.now();
        scheduleSave(page, 5000);
      }
    } finally {
      pg.saving = false;
      if (gen === wipeGen && pg.dirty && pg.saveTimer == null) scheduleSave(page, 300);
    }
  }

  /* 보이는 쪽을 서버와 맞춘다. force=true 면 TTL을 무시하고 다시 읽는다 */
  async function refresh(force) {
    if (!isReadView()) return;
    const pages = visiblePageNums();
    if (!pages.length) return;
    await Promise.all(pages.map(p => ensureLoaded(p, !!force)));
    redrawPaper(0);
  }

  /* ── 그리기 입력 ── */
  function normFromEvent(e, cv) {
    const r = cv.getBoundingClientRect();
    const x = r.width ? (e.clientX - r.left) / r.width : 0;
    const y = r.height ? (e.clientY - r.top) / r.height : 0;
    return { x: clamp01(x), y: clamp01(y) };
  }

  function newStroke(page, pt, shift) {
    const isHl = curTool === 'hl';
    const kind = isHl ? 'hl' : 'pen';
    const st = {
      id: newId(), t: kind, c: isHl ? hlColor : penColor,
      w: WIDTH[kind][thick] || WIDTH[kind].normal,
      s: (straight || shift) ? 1 : 0,
      p: [[r4(pt.x), r4(pt.y)]],
      u: Date.now()
    };
    return st;
  }

  function extendStroke(page, st, pt, shift) {
    const x = r4(pt.x), y = r4(pt.y);
    const last = st.p[st.p.length - 1];
    if (st.s || shift) {
      if (!st.s) { st.s = 1; st.p = [st.p[0]]; }
      if (st.p.length === 1) st.p.push([x, y]);
      else st.p[1] = [x, y];
    } else {
      if (last && Math.abs(last[0] - x) < 0.0008 && Math.abs(last[1] - y) < 0.0008) return;
      if (st.p.length >= MAX_POINTS) return;
      st.p.push([x, y]);
    }
    st.u = Math.max((st.u || 0) + 1, Date.now());
  }

  function segDist2(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const L = dx * dx + dy * dy;
    let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = ax + dx * t, qy = ay + dy * t;
    return (px - qx) * (px - qx) + (py - qy) * (py - qy);
  }

  /* 쪽 너비 단위 좌표(x, y*ratio)로 거리를 잰다 — 지우개 반경 안을 지나는 획을 통째로 지운다 */
  function strokeHit(st, x, y, ratio, r) {
    const pts = st.p;
    if (!pts || !pts.length) return false;
    const rr = r + (st.w || 0.003) / 2;
    const px = x, py = y * ratio;
    if (pts.length === 1) {
      const dx = px - pts[0][0], dy = py - pts[0][1] * ratio;
      return dx * dx + dy * dy <= rr * rr;
    }
    if (st.s) {
      const a = pts[0], b = pts[pts.length - 1];
      if (a[0] === b[0] && a[1] === b[1]) {
        const dx = px - a[0], dy = py - a[1] * ratio;
        return dx * dx + dy * dy <= rr * rr;
      }
      return segDist2(px, py, a[0], a[1] * ratio, b[0], b[1] * ratio) <= rr * rr;
    }
    for (let i = 0; i < pts.length - 1; i++) {
      if (segDist2(px, py, pts[i][0], pts[i][1] * ratio, pts[i + 1][0], pts[i + 1][1] * ratio) <= rr * rr) return true;
    }
    return false;
  }

  function eraseAt(page, pt) {
    if (!drawing || drawing.mode !== 'erase') return;
    const pg = pageState(page);
    const ratio = drawing.cv.width ? drawing.cv.height / drawing.cv.width : 1.414;
    let hit = false;
    for (let i = pg.strokes.length - 1; i >= 0; i--) {
      const st = pg.strokes[i];
      if (strokeHit(st, pt.x, pt.y, ratio, ERASER_R)) {
        pg.strokes.splice(i, 1);
        pg.del[st.id] = Date.now();
        drawing.op.items.push(st);
        hit = true;
      }
    }
    if (hit) {
      redrawLeaf(leafOfPage(page));
      markDirty(page);
    }
  }

  function pushUndo(pg, op) {
    pg.undo.push(op);
    while (pg.undo.length > MAX_UNDO) pg.undo.shift();
  }

  function bindPointer(cv) {
    cv.addEventListener('pointerdown', e => {
      if (!inkOpen || !isReadView() || curTool === 'hand') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (drawing) return;                              /* 두 손가락 중 두 번째는 무시 */
      const page = parseInt(cv.dataset.inkPage, 10) || 0;
      if (!page) return;
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (_) { /* */ }
      activePage = page;
      disarmClear();
      const pt = normFromEvent(e, cv);
      if (curTool === 'eraser') {
        drawing = { mode: 'erase', page, cv, pointerId: e.pointerId, op: { type: 'erase', items: [] } };
        eraseAt(page, pt);
        return;
      }
      const st = newStroke(page, pt, e.shiftKey);
      const pg = pageState(page);
      pg.strokes.push(st);
      pushUndo(pg, { type: 'add', id: st.id });
      drawing = { mode: 'draw', page, cv, pointerId: e.pointerId, st };
      redrawLeaf(cv.parentElement);
      paintBar();
      markDirty(page);
    });

    cv.addEventListener('pointermove', e => {
      if (!drawing || drawing.pointerId !== e.pointerId || drawing.cv !== cv) return;
      e.preventDefault();
      let evs = [e];
      if (e.getCoalescedEvents) { try { const c = e.getCoalescedEvents(); if (c && c.length) evs = c; } catch (_) { } }
      for (const ev of evs) {
        const pt = normFromEvent(ev, cv);
        if (drawing.mode === 'erase') eraseAt(drawing.page, pt);
        else extendStroke(drawing.page, drawing.st, pt, ev.shiftKey || e.shiftKey);
      }
      redrawLeaf(cv.parentElement);
    });

    const finish = e => {
      if (!drawing || drawing.pointerId !== e.pointerId || drawing.cv !== cv) return;
      const d = drawing;
      drawing = null;
      try { cv.releasePointerCapture(e.pointerId); } catch (_) { }
      if (d.mode === 'erase') {
        const pg = pageState(d.page);
        if (d.op.items.length) { pushUndo(pg, d.op); markDirty(d.page); }
      } else {
        d.st.u = Math.max((d.st.u || 0) + 1, Date.now());
        markDirty(d.page);
      }
      paintBar();
    };
    cv.addEventListener('pointerup', finish);
    cv.addEventListener('pointercancel', finish);
    cv.addEventListener('lostpointercapture', finish);
  }

  /* ── 되돌리기 · 이 쪽 지우기 ── */
  function targetPage() {
    const pages = visiblePageNums();
    if (!pages.length) return 0;
    return pages.indexOf(activePage) >= 0 ? activePage : pages[0];
  }

  function canUndo() {
    const t = targetPage();
    if (!t) return false;
    const pg = pageState(t);
    return pg.undo.length > 0;
  }

  function undo() {
    const page = targetPage();
    if (!page) return false;
    const pg = pageState(page);
    const op = pg.undo.pop();
    if (!op) { paintBar(); return false; }
    if (op.type === 'add') {
      const i = pg.strokes.findIndex(st => st.id === op.id);
      if (i >= 0) { pg.strokes.splice(i, 1); pg.del[op.id] = Date.now(); }
    } else if (op.type === 'erase' || op.type === 'clear') {
      for (const st of op.items) {
        if (!pg.strokes.some(x => x.id === st.id)) { st.u = Math.max((st.u || 0) + 1, Date.now()); pg.strokes.push(st); }
        delete pg.del[st.id];
      }
    }
    redrawLeaf(leafOfPage(page));
    markDirty(page);
    paintBar();
    return true;
  }

  function disarmClear() {
    clearArmUntil = 0;
    clearArmPage = 0;
    if (clearArmTimer) { clearTimeout(clearArmTimer); clearArmTimer = null; }
    const b = bar && bar.querySelector('#inkClear');
    if (b) {
      b.classList.remove('arm');
      const s = b.querySelector('span');
      if (s) s.textContent = '모두 지우기';
    }
  }

  /* 모두 지우기 — 2쪽 보기에서도 지금 선택된 쪽(targetPage) 한 쪽만 지운다 */
  function clearActivePage() {
    const page = targetPage();
    if (!page) return;
    const pg = pageState(page);
    if (!pg.strokes.length) { paintBar(); return; }
    const items = pg.strokes.slice();
    pushUndo(pg, { type: 'clear', items });
    const now = Date.now();
    for (const st of items) pg.del[st.id] = now;
    pg.strokes = [];
    redrawLeaf(leafOfPage(page));
    markDirty(page, 0);
    paintBar();
  }

  function onClearClick() {
    const b = bar && bar.querySelector('#inkClear');
    if (!b) return;
    const page = targetPage();
    if (!page) return;
    if (Date.now() < clearArmUntil && clearArmPage === page) { disarmClear(); clearActivePage(); return; }
    /* 실수 방지 2단계 — 어느 쪽이 지워지는지 버튼에 적고 한 번 더 누르게 한다.
       그 사이 다른 쪽이 선택되면 지우지 않고 그 쪽 기준으로 다시 확인을 받는다. */
    clearArmUntil = Date.now() + 3500;
    clearArmPage = page;
    b.classList.add('arm');
    const s = b.querySelector('span');
    if (s) s.textContent = page + '쪽 지우기?';
    if (clearArmTimer) clearTimeout(clearArmTimer);
    clearArmTimer = setTimeout(disarmClear, 3500);
  }

  /* ── 도구 바 ── */
  function svg(path) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + path + '</svg>'; }
  const ICO = {
    hand: '<path d="M7.5 12.5V6.8a1.3 1.3 0 0 1 2.6 0v4.2M10.1 11V5.2a1.3 1.3 0 0 1 2.6 0V11M12.7 11V6a1.3 1.3 0 0 1 2.6 0v5M15.3 11.2V8a1.3 1.3 0 0 1 2.6 0v5.6c0 3.2-2 5.4-5.2 5.4-2.6 0-4-.9-5.4-2.7L5 13.4a1.4 1.4 0 0 1 2.2-1.7l.3.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
    hl: '<path d="M9.2 14.8 15.3 5.9l2.8 1.9-6.1 8.9-3.4 1.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M5 19.5h6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    pen: '<path d="M4.5 19.5 5.6 15l9.8-9.8a2.1 2.1 0 0 1 3 3L8.6 18z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M13.6 6.9l3.4 3.4" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    line: '<path d="M4.5 17.5 19.5 6.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="4.5" cy="17.5" r="1.8" fill="currentColor"/><circle cx="19.5" cy="6.5" r="1.8" fill="currentColor"/>',
    eraser: '<path d="M8.5 18.5h10M4.8 15.2l7-7a1.8 1.8 0 0 1 2.6 0l3.4 3.4a1.8 1.8 0 0 1 0 2.6l-4.4 4.3H8.2l-3.4-3.3z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
    undo: '<path d="M8.4 7 4.8 10.6 8.4 14.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.2 10.6h8.6a5 5 0 0 1 0 10H9.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    thick: '<path d="M5 8.5h14M5 15.5h14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".45"/><path d="M5 12h14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>'
  };

  function buildBar() {
    const el = document.createElement('div');
    el.id = 'inkBar';
    el.className = 'inkbar';
    el.setAttribute('role', 'toolbar');
    el.setAttribute('aria-label', '필기 도구');
    el.hidden = true;
    const hlSw = HL_COLORS.map(c => { const n = HL_LABELS[c] || ''; return `<button class="ink-sw hl" type="button" data-tool="hl" data-color="${c}" style="--c:${c}" title="${n} 형광펜" aria-label="${n} 형광펜"></button>`; }).join('');
    const penSw = PEN_COLORS.map(c => `<button class="ink-sw pen" type="button" data-tool="pen" data-color="${c}" style="--c:${c}" title="${c === '#e03131' ? '빨강' : '검정'} 펜" aria-label="${c === '#e03131' ? '빨강' : '검정'} 펜"></button>`).join('');
    el.innerHTML =
      `<button class="ink-t" type="button" data-tool="hand" title="손 — 평소처럼 넘기기·스크롤·확대">${svg(ICO.hand)}<span>손</span></button>` +
      `<span class="ink-sep"></span>` +
      `<span class="ink-grp" role="group" aria-label="형광펜"><span class="ink-ico" aria-hidden="true">${svg(ICO.hl)}</span>${hlSw}</span>` +
      `<span class="ink-grp" role="group" aria-label="펜"><span class="ink-ico" aria-hidden="true">${svg(ICO.pen)}</span>${penSw}</span>` +
      `<span class="ink-sep"></span>` +
      `<button class="ink-t" id="inkLine" type="button" title="직선 — 켜 두면 반듯한 직선으로 (Shift를 누르고 그어도 직선)" aria-pressed="false">${svg(ICO.line)}<span>직선</span></button>` +
      `<button class="ink-t" type="button" data-tool="eraser" title="지우개 — 획을 통째로 지웁니다" aria-pressed="false">${svg(ICO.eraser)}<span>지우개</span></button>` +
      `<span class="ink-sep"></span>` +
      `<button class="ink-t" id="inkUndo" type="button" title="되돌리기 (Ctrl+Z)">${svg(ICO.undo)}<span>되돌리기</span></button>` +
      `<button class="ink-t ink-clear" id="inkClear" type="button" title="선택한 한 쪽(마지막으로 그린 쪽)의 필기만 모두 지웁니다 — 두 번 눌러 확인"><span>모두 지우기</span></button>` +
      `<span class="ink-sep"></span>` +
      `<button class="ink-t ink-thick" id="inkThick" type="button" title="굵기 바꾸기 (보통 ↔ 얇게)">${svg(ICO.thick)}<b>보통</b></button>`;
    el.addEventListener('click', e => {
      const t = e.target && e.target.closest ? e.target : null;
      if (!t) return;
      const sw = t.closest('.ink-sw');
      if (sw) { setTool(sw.dataset.tool, sw.dataset.color); blurFocus(); return; }
      const tb = t.closest('button[data-tool]');
      if (tb) { setTool(tb.dataset.tool); blurFocus(); return; }
      if (t.closest('#inkLine')) { straight = !straight; paintBar(); blurFocus(); return; }
      if (t.closest('#inkUndo')) { undo(); blurFocus(); return; }
      if (t.closest('#inkClear')) { onClearClick(); blurFocus(); return; }
      if (t.closest('#inkThick')) { thick = thick === 'normal' ? 'thin' : 'normal'; paintBar(); blurFocus(); return; }
    });
    return el;
  }

  function blurFocus() { try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (_) { } }

  function setTool(tool, color) {
    if (tool === 'hl' || tool === 'pen') {
      curTool = tool;
      lastDrawTool = tool;
      if (color) { if (tool === 'hl') hlColor = color; else penColor = color; }
    } else if (tool === 'eraser' || tool === 'hand') {
      curTool = tool;
      if (tool === 'eraser') lastDrawTool = 'eraser';
    }
    disarmClear();
    applyModeClasses();
    paintBar();
  }

  function applyModeClasses() {
    const on = inkOpen && isReadView();
    const root = document.documentElement;
    const draw = on && (curTool === 'hl' || curTool === 'pen' || curTool === 'eraser');
    root.classList.toggle('ink-open', on);
    root.classList.toggle('ink-draw', draw);
    root.classList.toggle('ink-hand', on && curTool === 'hand');
    root.classList.toggle('ink-eraser', on && curTool === 'eraser');
    root.dataset.inkTool = on ? curTool : '';
  }

  function paintBar() {
    if (!bar) return;
    bar.hidden = !(inkOpen && isReadView());
    bar.dataset.cur = curTool;
    qa('.ink-sw', bar).forEach(b => {
      const on = b.dataset.tool === curTool && b.dataset.color === (b.dataset.tool === 'hl' ? hlColor : penColor);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const hand = bar.querySelector('[data-tool="hand"]');
    if (hand) { hand.classList.toggle('on', curTool === 'hand'); hand.setAttribute('aria-pressed', String(curTool === 'hand')); }
    const er = bar.querySelector('[data-tool="eraser"]');
    if (er) { er.classList.toggle('on', curTool === 'eraser'); er.setAttribute('aria-pressed', String(curTool === 'eraser')); }
    const ln = bar.querySelector('#inkLine');
    if (ln) { ln.classList.toggle('on', straight); ln.setAttribute('aria-pressed', String(straight)); }
    const th = bar.querySelector('#inkThick b');
    if (th) th.textContent = thick === 'thin' ? '얇게' : '보통';
    const un = bar.querySelector('#inkUndo');
    if (un) un.disabled = !canUndo();
  }

  function setOpen(v) {
    const want = !!v && isReadView();
    if (want === inkOpen) { applyModeClasses(); paintBar(); return; }
    inkOpen = want;
    if (!inkOpen) {
      if (curTool === 'hand') curTool = lastDrawTool;
      disarmClear();
      drawing = null;
    } else if (curTool === 'hand') {
      curTool = lastDrawTool;
    }
    applyModeClasses();
    sync();
  }

  function onKeyDown(e) {
    if (!inkOpen || !isReadView()) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); return; }
    if (e.key === 'Escape') { const b = bar && bar.querySelector('#inkClear.arm'); if (b) { disarmClear(); e.preventDefault(); } }
  }

  /* ── 화면과 맞추기 (render · paintSpread · 창 크기 뒤에 app.js가 부른다) ── */
  function sync() {
    const btn = q('#inkBtn');
    const readOk = isReadView();
    if (btn) {
      btn.hidden = !readOk;
      btn.classList.toggle('on', inkOpen && readOk);
      btn.setAttribute('aria-pressed', String(inkOpen && readOk));
    }
    if (!bar) return;
    if (!readOk) {
      if (!bar.hidden) bar.hidden = true;
      document.documentElement.classList.remove('ink-open', 'ink-draw', 'ink-hand', 'ink-eraser');
      document.documentElement.dataset.inkTool = '';
      activePage = 0;
      disarmClear();
      drawing = null;
      return;
    }
    if (!q('#spread')) return;
    const pages = [];
    for (const leaf of visibleLeaves()) {
      const page = leafPage(leaf);
      if (!page) continue;
      const cv = ensureCanvas(leaf, page);
      fitCanvas(cv, leaf);
      pages.push(page);
      ensureLoaded(page);
      redrawLeaf(leaf);
    }
    if (pages.length && pages.indexOf(activePage) < 0) { activePage = pages[0]; disarmClear(); }
    const pagecol = q('.pagecol');
    if (pagecol && bar.parentElement !== pagecol) pagecol.appendChild(bar);
    bar.hidden = !inkOpen;
    applyModeClasses();
    paintBar();
  }

  /* 공용 PC 잠그기(lockNow) 때 부른다 — 메모리 캐시·캔버스·도구 바를 즉시 전부 비운다 */
  function wipe() {
    wipeGen++;
    for (const pg of cache.values()) {
      if (pg.saveTimer) { clearTimeout(pg.saveTimer); pg.saveTimer = null; }
    }
    cache.clear();
    drawing = null;
    inkOpen = false;
    disarmClear();
    for (const cv of qa('canvas.inkcv')) {
      try { cv.width = 0; cv.height = 0; } catch (_) { }
      cv.remove();
    }
    if (bar) { bar.hidden = true; }
    const btn = q('#inkBtn');
    if (btn) { btn.classList.remove('on'); btn.setAttribute('aria-pressed', 'false'); }
    const root = document.documentElement;
    root.classList.remove('ink-open', 'ink-draw', 'ink-hand', 'ink-eraser');
    root.dataset.inkTool = '';
    activePage = 0;
    curTool = 'hl'; lastDrawTool = 'hl'; hlColor = HL_COLORS[0]; penColor = PEN_COLORS[0];
    straight = false; thick = 'normal';
  }

  function debugState() {
    let strokes = 0, dirty = 0, undo = 0, loaded = 0;
    for (const pg of cache.values()) { strokes += pg.strokes.length; if (pg.dirty) dirty++; undo += pg.undo.length; if (pg.loaded) loaded++; }
    return {
      open: inkOpen, tool: curTool, straight, thick, hlColor, penColor, activePage,
      pages: cache.size, loadedPages: loaded, strokes, dirty, undo, wipeGen,
      barHidden: !bar || bar.hidden || !bar.isConnected, canvases: qa('canvas.inkcv').length,
      rootClass: document.documentElement.className
    };
  }

  /* ── 시작 ── */
  function init() {
    bar = buildBar();
    document.body.appendChild(bar);
    const btn = q('#inkBtn');
    if (btn) {
      btn.addEventListener('click', () => { setOpen(!inkOpen); blurFocus(); });
    }
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && inkOpen) refresh(false);
    });
    window.addEventListener('focus', () => { if (inkOpen) refresh(false); });
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && inkOpen && isReadView()) refresh(false);
    }, POLL_MS);
    sync();
  }

  window.EbookInk = {
    sync, wipe, refresh, setOpen, undo,
    isOpen: () => inkOpen,
    debug: debugState,
    strokes: page => { const pg = cache.get(page); return pg ? pg.strokes.map(s => ({ ...s, p: s.p.map(x => x.slice()) })) : []; },
    serverURL: urlOf
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
