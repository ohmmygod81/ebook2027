/* 2027 전기기사 필기 치트키 · 공학용 계산기(fx-570ES PLUS) 구석 버튼 + 팝업 패널 (2026-12-28)
   - 화면 우측 하단 구석의 작은 원형 버튼 → 바로 위에 작은 iframe 패널로 계산기를 띄운다(새 탭·주소 이동 없음).
   - iframe은 버튼을 처음 누를 때만 로딩(lazy). 닫기(×)는 hidden만 — 다시 열면 계산기 상태가 그대로 남는다.
   - 404 위장판: 잠금 화면(#gate)이 떠 있는 동안 버튼·패널을 완전히 숨긴다. 잠그기(lockNow·2분 무조작 자동 잠금) 때
     패널을 닫고 iframe src를 about:blank로 완전히 비운다. app.js는 손대지 않고 #gate의 hidden 변화를
     MutationObserver로 관찰하고, EbookInk.wipe(잠그기 때 app.js가 부르는 함수)를 한 번 감싸 즉시 비운다.
   - localStorage·sessionStorage·IndexedDB는 전혀 쓰지 않는다. 통합판(desk)과 404 위장판에 같은 파일을 쓴다. */
(function () {
  'use strict';

  const CALC_URL = 'https://ohmmygod81.github.io/workout/calc/';
  const ICO_CALC = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<rect x="5" y="3" width="14" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/>' +
    '<rect x="8" y="6" width="8" height="3.4" rx="1" fill="currentColor"/>' +
    '<circle cx="9" cy="12.6" r="1.15" fill="currentColor"/><circle cx="12" cy="12.6" r="1.15" fill="currentColor"/><circle cx="15" cy="12.6" r="1.15" fill="currentColor"/>' +
    '<circle cx="9" cy="16.2" r="1.15" fill="currentColor"/><circle cx="12" cy="16.2" r="1.15" fill="currentColor"/><circle cx="15" cy="16.2" r="1.15" fill="currentColor"/>' +
    '</svg>';
  const ICO_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const ICO_GRIP = '<svg viewBox="0 0 12 16" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.5"/><circle cx="9" cy="3" r="1.5"/><circle cx="3" cy="8" r="1.5"/><circle cx="9" cy="8" r="1.5"/><circle cx="3" cy="13" r="1.5"/><circle cx="9" cy="13" r="1.5"/></g></svg>';

  let fab = null, panel = null, head = null, frame = null;
  let open = false;
  let drag = null;
  let mo = null;

  function gateEl() { return document.getElementById('gate'); }
  function isLocked() { const g = gateEl(); return !!(g && !g.hidden); }   /* 통합판에는 #gate가 없다 → 항상 false */

  function build() {
    if (fab) return;
    fab = document.createElement('button');
    fab.id = 'calcFab';
    fab.type = 'button';
    fab.className = 'calcfab';
    fab.title = 'fx-570ES PLUS 공학용 계산기';
    fab.setAttribute('aria-label', 'fx-570ES PLUS 공학용 계산기');
    fab.setAttribute('aria-haspopup', 'dialog');
    fab.setAttribute('aria-expanded', 'false');
    fab.setAttribute('aria-controls', 'calcPanel');
    fab.innerHTML = ICO_CALC;
    fab.addEventListener('click', function () { if (open) closePanel(); else openPanel(); try { fab.blur(); } catch (_) { } });

    panel = document.createElement('div');
    panel.id = 'calcPanel';
    panel.className = 'calcpanel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'fx-570ES PLUS 공학용 계산기');
    panel.hidden = true;

    head = document.createElement('div');
    head.id = 'calcHead';
    head.className = 'calchead';
    head.title = '끌어서 옮기기';
    head.innerHTML = '<span class="calcgrip" aria-hidden="true">' + ICO_GRIP + '</span>' +
      '<b class="calctitle">fx-570ES PLUS<small>공학용 계산기</small></b>' +
      '<button type="button" class="calcx" id="calcClose" title="닫기" aria-label="계산기 닫기">' + ICO_X + '</button>';
    head.addEventListener('pointerdown', onHeadDown);
    head.addEventListener('pointermove', onHeadMove);
    head.addEventListener('pointerup', onHeadUp);
    head.addEventListener('pointercancel', onHeadUp);
    head.addEventListener('lostpointercapture', onHeadUp);

    frame = document.createElement('iframe');
    frame.id = 'calcFrame';
    frame.className = 'calcframe';
    frame.title = 'fx-570ES PLUS 공학용 계산기';
    /* src는 아직 넣지 않는다 — 버튼을 처음 누를 때만 로딩한다(lazy). */

    panel.appendChild(head);
    panel.appendChild(frame);

    const closeBtn = head.querySelector('#calcClose');
    closeBtn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    closeBtn.addEventListener('click', function (e) { e.stopPropagation(); closePanel(); });

    document.body.appendChild(fab);
    document.body.appendChild(panel);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && open) closePanel();
    }, false);

    hookInkWipe();
    watchGate();
  }

  /* ── 열기·닫기 ── */
  function openPanel() {
    if (!panel || isLocked()) return;
    const cur = frame.getAttribute('src');
    if (!cur || cur === 'about:blank') frame.setAttribute('src', CALC_URL);
    panel.hidden = false;
    open = true;
    fab.classList.add('on');
    fab.setAttribute('aria-expanded', 'true');
  }

  /* 닫기(×): 패널만 숨긴다 — iframe은 그대로라 다시 열어도 계산기 상태가 남는다 */
  function closePanel() {
    if (panel) panel.hidden = true;
    open = false;
    if (fab) { fab.classList.remove('on'); fab.setAttribute('aria-expanded', 'false'); }
  }

  /* 잠그기: 패널을 닫고 iframe을 about:blank로 완전히 비운다 + 드래그 위치 원복 */
  function hardReset() {
    closePanel();
    if (frame && frame.getAttribute('src') !== 'about:blank') frame.setAttribute('src', 'about:blank');
    if (panel) { panel.style.left = ''; panel.style.top = ''; panel.style.right = ''; panel.style.bottom = ''; }
    drag = null;
    if (head) head.classList.remove('dragging');
  }

  function syncLock() {
    if (!fab) return;
    const locked = isLocked();
    if (locked) {
      const src = frame ? frame.getAttribute('src') : null;
      if (open || (src && src !== 'about:blank')) hardReset();
      if (panel && !panel.hidden) panel.hidden = true;
      if (!fab.hidden) fab.hidden = true;
    } else if (fab.hidden) {
      fab.hidden = false;
    }
  }

  function watchGate() {
    const g = gateEl();
    if (!g || typeof MutationObserver === 'undefined') return;
    if (mo) mo.disconnect();
    mo = new MutationObserver(function () { syncLock(); });
    mo.observe(g, { attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
  }

  function hookInkWipe() {
    try {
      if (window.EbookInk && typeof window.EbookInk.wipe === 'function' && !window.EbookInk.__calcHooked) {
        const orig = window.EbookInk.wipe;
        window.EbookInk.wipe = function () {
          try { hardReset(); } catch (_) { }
          return orig.apply(this, arguments);
        };
        window.EbookInk.__calcHooked = true;
      }
    } catch (_) { }
  }

  /* ── 드래그로 옮기기 ── */
  function onHeadDown(e) {
    if (!panel || (e.button !== undefined && e.button !== 0)) return;
    if (e.target && e.target.closest && e.target.closest('.calcx')) return;
    const r = panel.getBoundingClientRect();
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, left: r.left, top: r.top, w: r.width, h: r.height };
    panel.style.left = r.left + 'px';
    panel.style.top = r.top + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
    head.classList.add('dragging');
    try { head.setPointerCapture(e.pointerId); } catch (_) { }
    e.preventDefault();
  }
  function onHeadMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const maxL = Math.max(8, window.innerWidth - drag.w - 8);
    const maxT = Math.max(8, window.innerHeight - drag.h - 8);
    const L = Math.min(maxL, Math.max(8, drag.left + (e.clientX - drag.sx)));
    const T = Math.min(maxT, Math.max(8, drag.top + (e.clientY - drag.sy)));
    panel.style.left = L + 'px';
    panel.style.top = T + 'px';
    e.preventDefault();
  }
  function onHeadUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    head.classList.remove('dragging');
    try { head.releasePointerCapture(e.pointerId); } catch (_) { }
  }

  function init() {
    build();
    syncLock();          /* 404: 잠금 화면이면 버튼 숨김 · 통합판: 버튼 표시 */
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.EbookCalc = {
    url: CALC_URL,
    isOpen: function () { return open; },
    isLocked: isLocked,
    open: openPanel,
    close: closePanel,
    reset: hardReset
  };
})();
