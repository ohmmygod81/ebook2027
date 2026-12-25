/* 2027 전기기사 필기 치트키 · 통합 반응형 셸 (2026-12-25)
   한 주소(/ebook2027/)로 열고, device-mode.js가 판별한 모드에 맞는 화면을 iframe에 띄운다.
     · phone        → phone/index.html  (아이폰 UI: 강의·기출 743·과년도 2,200·홈)
     · tablet / pc  → desk/index.html   (1·2·3쪽 펼침·오른쪽 목차·유튜브·인쇄·전체화면·5뷰)

   · 폭 경계(767↔768)를 넘나들면 보던 자리를 먼저 저장(ebookUnifiedFlush)한 뒤 iframe만 바꿔 끼운다.
     페이지 새로고침 없이 바뀌고, 상태는 각 화면의 localStorage/Firebase에 그대로 남는다.
   · tablet↔pc 는 같은 desk 화면 안에서 <html data-device>만 바뀐다(다시 불러오지 않음).
   · 수동 전환: 주소 ?mode=phone|tablet|pc · ?switch=1(작은 전환기 표시) · Alt+Shift+1/2/3/0 ·
     window.ebookUnified.setMode('phone'|'tablet'|'pc'|null) */
(function () {
  'use strict';
  var DM = window.EbookDeviceMode;
  var frame = document.getElementById('appFrame');
  var dock = document.getElementById('modeDock');
  var probe = document.getElementById('safeProbe');
  var root = document.documentElement;
  var FAMILY = { phone: 'phone', tablet: 'desk', pc: 'desk' };
  var FLUSH_WAIT = 260;          /* 보던 자리 저장(작은 PUT/localStorage)을 마칠 여유 */
  var mountedFamily = '';
  var mountedMode = '';
  var swapTimer = 0;
  var loadedOnce = false;

  function qs(k) {
    try { return new URLSearchParams(location.search).get(k) || ''; } catch (e) { return ''; }
  }
  function urlMode() { var m = qs('mode'); return DM.MODES.indexOf(m) >= 0 ? m : ''; }
  function frameSrc(mode) {
    var base = FAMILY[mode] === 'phone' ? 'phone/index.html' : 'desk/index.html';
    var um = urlMode();
    return um ? base + '?mode=' + encodeURIComponent(um) : base;
  }
  function rootState(mode, reason) {
    root.dataset.mode = mode;
    root.dataset.modeReason = reason || '';
  }
  /* 셸 배경을 지금 화면의 테마에 맞춘다(화면이 바뀌는 순간 흰 번쩍임 방지) */
  function paintTheme(mode) {
    var dark = false;
    try {
      var key = FAMILY[mode] === 'phone' ? 'ebook2027.iphone.v1' : 'ebook2027.v3';
      var o = JSON.parse(localStorage.getItem(key) || 'null');
      dark = !!(o && o.state && o.state.theme === 'dark');
    } catch (e) { dark = false; }
    root.classList.toggle('dark', dark);
  }
  /* iOS 노치·홈인디케이터 여백: 셸에서 재서 iframe 안 :root 의 --sat/--sar/--sab/--sal 로 넣는다.
     (iframe 안에서 env(safe-area-inset-*)가 0으로 계산되는 브라우저에서도 여백이 유지되게) */
  function injectSafeArea() {
    try {
      var doc = frame.contentDocument;
      if (!doc || !doc.documentElement) return;
      var cs = getComputedStyle(probe);
      doc.documentElement.style.setProperty('--sat', cs.paddingTop || '0px');
      doc.documentElement.style.setProperty('--sar', cs.paddingRight || '0px');
      doc.documentElement.style.setProperty('--sab', cs.paddingBottom || '0px');
      doc.documentElement.style.setProperty('--sal', cs.paddingLeft || '0px');
    } catch (e) { /* 다른 문서면 무시 */ }
  }
  function paintDock() {
    if (!dock || dock.hidden) return;
    var cur = DM.override();           /* '' = 자동 */
    Array.prototype.forEach.call(dock.querySelectorAll('button[data-m]'), function (b) {
      var on = (b.dataset.m === 'auto' && !cur && !urlMode()) || b.dataset.m === cur || b.dataset.m === urlMode();
      b.classList.toggle('on', !!on);
    });
  }
  function mount(mode, reason) {
    var fam = FAMILY[mode];
    if (fam === mountedFamily) {                    /* 같은 화면(예: tablet↔pc) — 다시 불러오지 않는다 */
      mountedMode = mode;
      rootState(mode, reason);
      try { if (frame.contentWindow && frame.contentWindow.EbookDeviceMode) frame.contentWindow.EbookDeviceMode.refresh(); } catch (e) { /* */ }
      injectSafeArea();
      paintDock();
      return;
    }
    /* 다른 가족으로 바꿔 끼우기 — 이미 예약된 교체가 있으면 먼저 취소한다.
       (같은 가족으로의 중복 호출은 위에서 바로 돌아가므로 예약된 교체를 취소하지 않는다) */
    clearTimeout(swapTimer);
    var prevWin = loadedOnce ? frame.contentWindow : null;
    var flushed = false;
    if (prevWin) {
      try { if (typeof prevWin.ebookUnifiedFlush === 'function') { prevWin.ebookUnifiedFlush(); flushed = true; } } catch (e) { /* */ }
    }
    mountedFamily = fam;
    mountedMode = mode;
    rootState(mode, reason);
    paintTheme(mode);
    paintDock();
    swapTimer = setTimeout(function () {
      loadedOnce = true;
      frame.src = frameSrc(mode);
    }, flushed ? FLUSH_WAIT : 0);
  }
  function sync() {
    var r = DM.detect();
    mount(r.mode, r.reason);
    return r;
  }

  /* 수동 선택 — 주소의 ?mode= 를 지우고 이 탭(sessionStorage)에만 기억한다 */
  function setManual(m) {
    try {
      var u = new URL(location.href);
      if (u.searchParams.has('mode')) {
        u.searchParams.delete('mode');
        history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
      }
    } catch (e) { /* */ }
    DM.setOverride(m || '');
    return sync();
  }
  function setSwitchDock(on) {
    dockOn = !!on;
    if (dock) dock.hidden = !dockOn;
    paintDock();
  }

  frame.addEventListener('load', function () {
    injectSafeArea();
    paintTheme(mountedMode);
  });
  DM.watch(function () { sync(); });
  /* 화면 안 앱이 테마를 바꿀 때(다크/밝게) 셸 배경도 함께 맞춘다 */
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin) return;
    var d = e.data;
    if (d && d.source === 'ebook2027' && d.type === 'theme') root.classList.toggle('dark', !!d.dark);
  });

  /* ?switch=1 · Alt+Shift+D — 작은 수동 전환기(기본 숨김) */
  var dockOn = qs('switch') === '1';
  if (dock) {
    dock.hidden = !dockOn;
    dock.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-m]') : null;
      if (!b) return;
      setManual(b.dataset.m === 'auto' ? '' : b.dataset.m);
    });
  }
  window.addEventListener('keydown', function (e) {
    if (!e.altKey || !e.shiftKey) return;
    var k = String(e.key || '').toLowerCase();
    if (k === 'd') { setSwitchDock(!dockOn); e.preventDefault(); }
    else if (k === '1') { setManual('phone'); e.preventDefault(); }
    else if (k === '2') { setManual('tablet'); e.preventDefault(); }
    else if (k === '3') { setManual('pc'); e.preventDefault(); }
    else if (k === '0') { setManual(''); e.preventDefault(); }
  });

  window.ebookUnified = {
    get mode() { return mountedMode; },
    get family() { return mountedFamily; },
    get reason() { return root.dataset.modeReason || ''; },
    detect: function () { return DM.detect(); },
    setMode: function (m) { return setManual(m || ''); },
    showSwitch: setSwitchDock,
    frame: function () { return frame; }
  };

  sync();
})();
