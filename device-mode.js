/* 2027 전기기사 필기 치트키 · 통합판 — 여는 기기 판별 (2026-12-25)
   HTML(JS) 자체가 화면 폭과 기기(UA/터치)를 함께 보고 모드를 정한다.

   · phone  : innerWidth <= 767  또는 휴대폰 UA(아이폰 가로 956×440 처럼 폭이 넓어도 phone 유지)
   · tablet : innerWidth 768~1199, 또는 iPad — iPad UA · iPadOS 데스크톱 UA(MacIntel + 터치).
              iPad Air 가로 1180×820 은 폭 기준, iPad Pro(1366 등)는 iPad 판별로 tablet 이 된다.
   · pc     : 그 밖 — 1200px 이상 + iPad 아님

   강제 지정(테스트·수동): 주소에 ?mode=phone | tablet | pc  ·  또는 EbookDeviceMode.setOverride()
   판별 결과는 <html data-device="phone|tablet|pc" data-device-reason="…"> 에 적힌다. */
(function () {
  'use strict';
  var MODES = ['phone', 'tablet', 'pc'];
  var OV_KEY = 'ebook2027.unified.override';     /* sessionStorage: 이 탭에서만 수동 선택 기억 */
  var PHONE_MAX = 767;                           /* 이 폭 이하는 phone */
  var TABLET_MAX = 1199;                         /* 이 폭까지는 tablet (그 위는 iPad 만 tablet) */

  function urlMode() {
    try {
      var m = new URLSearchParams(location.search).get('mode');
      return MODES.indexOf(m) >= 0 ? m : '';
    } catch (e) { return ''; }
  }
  function storedOverride() {
    try {
      var m = sessionStorage.getItem(OV_KEY);
      return MODES.indexOf(m) >= 0 ? m : '';
    } catch (e) { return ''; }
  }
  /* 휴대폰 UA — 아이폰(가로 포함) · 아이팟 · 안드로이드 폰 · 윈도우 폰 */
  function isPhoneUA() {
    var ua = navigator.userAgent || '';
    if (/iPad/i.test(ua)) return false;
    if (/iPhone|iPod|Windows Phone|IEMobile/i.test(ua)) return true;
    if (/Android/i.test(ua) && /Mobile/i.test(ua)) return true;
    return false;
  }
  /* iPad — iPad UA(구형·홈화면 앱) 또는 iPadOS 13+ 의 데스크톱 UA(MacIntel + 멀티터치) */
  function isIPad() {
    var ua = navigator.userAgent || '';
    if (/iPad/i.test(ua)) return true;
    return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  }

  function detect() {
    var w = Math.round(window.innerWidth || document.documentElement.clientWidth || 0);
    var h = Math.round(window.innerHeight || document.documentElement.clientHeight || 0);
    var m = urlMode();
    if (m) return { mode: m, reason: 'url:?mode=' + m, width: w, height: h };
    m = storedOverride();
    if (m) return { mode: m, reason: 'manual', width: w, height: h };
    if (isPhoneUA()) return { mode: 'phone', reason: 'ua:phone', width: w, height: h };
    if (w <= PHONE_MAX) return { mode: 'phone', reason: 'width<=' + PHONE_MAX, width: w, height: h };
    if (isIPad()) return { mode: 'tablet', reason: 'ua:ipad', width: w, height: h };
    if (w <= TABLET_MAX) return { mode: 'tablet', reason: 'width<' + (TABLET_MAX + 1), width: w, height: h };
    return { mode: 'pc', reason: 'width>=' + (TABLET_MAX + 1), width: w, height: h };
  }

  var subs = [];
  function apply() {
    var r = detect();
    var root = document.documentElement;
    if (root.dataset.device !== r.mode) root.dataset.device = r.mode;
    if (root.dataset.deviceReason !== r.reason) root.dataset.deviceReason = r.reason;
    return r;
  }
  function notify() {
    var r = apply();
    for (var i = 0; i < subs.length; i++) { try { subs[i](r); } catch (e) { /* */ } }
    return r;
  }
  var timer = 0;
  function schedule() { clearTimeout(timer); timer = setTimeout(notify, 160); }

  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  window.addEventListener('pageshow', schedule);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', schedule);

  window.EbookDeviceMode = {
    MODES: MODES,
    OV_KEY: OV_KEY,
    detect: detect,
    apply: apply,
    refresh: notify,
    watch: function (fn) { subs.push(fn); return function () { subs = subs.filter(function (x) { return x !== fn; }); }; },
    isPhoneUA: isPhoneUA,
    isIPad: isIPad,
    /* null/'' 이면 자동, 아니면 'phone' | 'tablet' | 'pc' 로 이 탭에서 고정 */
    setOverride: function (m) {
      try {
        if (m && MODES.indexOf(m) >= 0) sessionStorage.setItem(OV_KEY, m);
        else sessionStorage.removeItem(OV_KEY);
      } catch (e) { /* */ }
      return notify();
    },
    override: storedOverride,
    label: function (m) { return m === 'phone' ? '휴대폰' : m === 'tablet' ? '태블릿' : 'PC'; }
  };
  apply();
})();
