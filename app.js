/*
 * 프라이멀 어스 — 첫 조각(v0) 화면·3D 연결.
 *   · 규칙(수치·상태 변화)은 전부 core.js(TPCore)에 있고, 이 파일은 Three.js 무대와 DOM UI를 붙인다.
 *   · 모델은 전부 코드로 만든 로우폴리 도형이다(외부 이미지·모델·음원 없음).
 *   · 톤: 이른 새벽의 서늘한 안개·차가운 빛 + 모닥불 주위만 따뜻한 주황.
 */
(function () {
  'use strict';

  // ───────────────────────── 렌더러 선택 ─────────────────────────
  // WebGL을 켤 수 없는 환경(피클 앱 안드로이드 WebView 등)에서는 Three.js 대신
  // Canvas 2D 2.5D 쿼터뷰 렌더러(canvas2d.js → window.TP25D)로 자동 전환한다.
  function webglUsable() {
    try {
      if (typeof window.WebGLRenderingContext === 'undefined') return false;
      var tc = document.createElement('canvas');
      var gl = tc.getContext('webgl2') || tc.getContext('webgl') || tc.getContext('experimental-webgl');
      if (!gl) return false;
      var lose = gl.getExtension && gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return true;
    } catch (e) { return false; }
  }
  function bootCanvas2d() {
    if (window.TP25D && typeof window.TP25D.boot === 'function') { window.TP25D.boot(); return true; }
    return false;
  }
  if (typeof THREE === 'undefined' || !webglUsable()) {
    if (bootCanvas2d()) return;
  }

  var C = window.TPCore;
  var D = C.DATA;
  var K = D.keys;
  var app = document.getElementById('app');
  var stageEl = document.getElementById('stage');
  function $(s) { return document.querySelector(s); }

  // ───────────────────────── 저장 ─────────────────────────
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    remove: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  var state = C.fromStorage(store.get);
  // 첫 미션(불 지키기) 완료 여부 — core.js 저장 키 목록은 건드리지 않고 화면 표시용으로만 기억한다.
  var woodGiven = store.get('tp.mission.woodGiven') === '1';
  (function offlineDecay() {
    var at = parseInt(store.get(K.savedAt), 10);
    if (isFinite(at) && at > 0) C.applyOfflineDecay(state, (Date.now() - at) / 1000);
  })();
  var lastSaved = {};
  function saveState() {
    var snap = C.toStorage(state);
    Object.keys(snap).forEach(function (k) {
      if (lastSaved[k] !== snap[k]) { store.set(k, snap[k]); lastSaved[k] = snap[k]; }
    });
    var now = String(Date.now());
    store.set(K.savedAt, now);
    lastSaved[K.savedAt] = now;
  }

  // ───────────────────────── 제목(한 곳에서만) ─────────────────────────
  document.title = C.GAME_TITLE;
  $('#game-title').textContent = C.GAME_TITLE;
  $('#game-sub').textContent = C.GAME_SUBTITLE + ' · 첫 조각';
  $('#goal').textContent = D.goal;
  var modeBadge3d = $('#mode-badge');
  if (modeBadge3d) { modeBadge3d.textContent = '3D'; modeBadge3d.hidden = false; }

  // ───────────────────────── 토스트·모달 ─────────────────────────
  var toastTimer = 0;
  function toast(text, ms) {
    var el = $('#toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 1900);
  }
  function openModal(sel) { $(sel).hidden = false; }
  function closeModal(sel) { $(sel).hidden = true; }
  function anyModalOpen() {
    return !$('#modal-craft').hidden || !$('#modal-help').hidden || !$('#modal-reset').hidden || !$('#modal-fire').hidden || !$('#modal-tribe').hidden || !$('#modal-hunt').hidden;
  }
  function closeAllModals() {
    ['#modal-craft', '#modal-help', '#modal-reset', '#modal-fire', '#modal-tribe', '#modal-hunt'].forEach(closeModal);
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (el) {
    el.addEventListener('click', function () {
      var m = el.closest('.modal');
      if (m) m.hidden = true;
    });
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && anyModalOpen() && !(battle && battle.active)) closeAllModals();
  });

  // ───────────────────────── HUD ─────────────────────────
  function fmtTime(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    if (m > 0) return m + '분 ' + (s < 10 ? '0' : '') + s + '초';
    return s + '초';
  }

  // v2 「돈 외 무수치」 — 체력·기운은 숫자 대신 상태 말과 점으로 보여 준다
  var MOOD_KEYS = ['fine', 'tired', 'hurt', 'critical', 'down'];
  var WX_KEYS = ['day', 'dusk', 'night', 'rain'];
  function staminaPips(n, max) {
    var s = '';
    for (var i = 0; i < max; i++) s += '<i class="' + (i < n ? 'on' : '') + '"></i>';
    return s;
  }
  function applyWeatherClass(id) {
    WX_KEYS.forEach(function (k) { app.classList.toggle('wx-' + k, k === id); });
  }
  function weatherHint() {
    var w = C.weatherOf(state);
    if (w.id === 'dusk') return '바람이 분다 — 불씨가 조금 빨리 준다';
    if (w.id === 'night') return '추위 — 불씨가 빨리 준다';
    if (w.id === 'rain') return '비 — 불씨가 빨리 준다 · 샘물 채집이 빠르다';
    return '불씨가 천천히 준다';
  }

  function renderFire() {
    var f = state.fire;
    var pct = Math.round(f);
    var overMax = D.fire.overMax;
    $('#fire-fill').style.width = Math.max(0, Math.min(100, f / overMax * 100)) + '%';
    var row = $('#fire-row');
    var low = state.opened && f > 0 && f < D.fire.lowAt;
    var out = state.opened && f <= 0;
    var stocked = state.opened && f > D.fire.max;
    row.classList.toggle('low', low);
    row.classList.toggle('out', out);
    row.classList.toggle('stocked', stocked);
    if (!state.opened) {
      $('#fire-text').textContent = '불씨 —';
      $('#fire-time').textContent = state.ember > 0 ? '첫 불씨 있음' : '아직 없음';
    } else if (out) {
      $('#fire-text').textContent = '불씨 0%';
      $('#fire-time').textContent = state.flame > 0 ? '🔥 새 불꽃 있음' : '꺼짐';
    } else {
      $('#fire-text').textContent = '불씨 ' + pct + '%' + (stocked ? ' · 비축' : '');
      $('#fire-time').textContent = '약 ' + fmtTime(C.fireRemainingSec(state)) + ' 남음';
    }
    app.classList.toggle('fire-low', low);
    app.classList.toggle('fire-out', out);
  }

  // 미션 안내: 1 불 지키기 → 2 채집 → 3 제작 → 4 첫 사냥 (표시 전용, 규칙·저장 키는 core.js 그대로)
  function missionInfo() {
    var woodDone = woodGiven || state.axeEquipped || state.firstHuntDone || state.kills.rabbit > 0;
    if (!state.opened) {
      var lineO = state.ember > 0 ? '모닥불 자리를 탭해 첫 불씨로 불을 피우자' : '번개로 타는 나무에서 첫 불씨를 얻자';
      return { key: 'open', done: false, line: lineO, goal: '미션 1 · 불 지키기 — ' + lineO };
    }
    if (!woodDone) {
      var lineF;
      if (state.fire <= 0) lineF = state.flame > 0 ? '모닥불을 탭해 새 불꽃으로 다시 피우자' : '불이 꺼졌다 — 채집으로 새 불꽃을 찾아오자';
      else lineF = C.available(state, 'wood') > 0 ? '모닥불을 탭해 장작 넣기 (최대 200% 비축)' : '잔가지를 모아 모닥불에 장작을 넣자';
      return { key: 'fire', done: false, line: lineF, goal: '미션 1 · 불 지키기 — ' + lineF };
    }
    if (!state.axeEquipped && !C.canCraftAxe(state)) {
      var lineG = '잔가지 ' + C.available(state, 'wood') + '/3 · 돌 ' + C.available(state, 'stone') + '/2 — 나무·바위·풀섶을 탭해 채집';
      return { key: 'gather', done: false, line: lineG, goal: '미션 2 · 채집 — 잔가지·돌·섬유를 모으자' };
    }
    if (!state.axeEquipped) {
      var lineC = '재료가 모였다 — 🔨 제작을 눌러 돌도끼를 만들자';
      return { key: 'craft', done: false, line: lineC, goal: '미션 3 · 제작 — 돌도끼 만들기' };
    }
    if (!state.firstHuntDone) {
      var lineH = '⚔️ 사냥하러 가서 들토끼를 잡자';
      return { key: 'hunt', done: false, line: lineH, goal: '미션 4 · 첫 사냥 — 들토끼 사냥 성공' };
    }
    // v3: 호칭 → 깊은 숲길(야생 멧돼지) → 전진 거점
    if (!C.boarUnlocked(state)) {
      var lineT = (state.kills.rabbit || 0) < 2 ? '⚔️ 들토끼를 한 번 더 잡으면 새 호칭이 열린다' : '⚔️ 들토끼를 더 잡아 「토끼 학살자」 호칭을 노리자';
      return { key: 'title', done: false, line: lineT, goal: '미션 5 · 호칭 — 들토끼를 더 잡아 호칭을 올리자' };
    }
    if ((state.kills.boar || 0) < 1) {
      var lineB = '🐗 사냥하러 가서 「야생 멧돼지」를 잡아보자';
      return { key: 'boar', done: false, line: lineB, goal: '미션 6 · 깊은 숲길 — 야생 멧돼지 사냥' };
    }
    if (!C.outpostBuilt(state)) {
      var lineP = '🔨 제작 → 거점·보관 → 「전진 거점 세우기」 (잔가지 8 · 돌 6 · 섬유 4)';
      return { key: 'outpost', done: false, line: lineP, goal: '미션 7 · 전진 거점 — 먼 곳에 두 번째 캠프를 세우자' };
    }
    return { key: 'done', done: true, line: D.goalDone, goal: D.goalDone };
  }

  function renderHud() {
    var P = D.player;
    var maxHp = C.maxHpOf(state);
    var mood = C.hpMood(state.hp, maxHp);
    $('#hp-fill').style.width = Math.round(Math.min(1, state.hp / maxHp) * 100) + '%';
    var hpEl = $('#hp-text');
    hpEl.textContent = mood.word;
    hpEl.className = 'num hp-word ' + mood.key;
    MOOD_KEYS.forEach(function (k) { app.classList.toggle('hp-' + k, mood.key === k); });
    app.dataset.hpMood = mood.key;
    var hv = $('#hurt-vignette');
    if (hv) hv.style.opacity = String(mood.vignette);
    $('#stamina-text').innerHTML = staminaPips(state.stamina, P.maxStamina);
    var bm = C.bagMood(state);
    var bagEl = $('#bag-text');
    bagEl.textContent = '🎒 ' + bm.word;
    bagEl.className = 'num bag-word ' + bm.key;
    app.dataset.bagState = bm.key;
    ['wood', 'stone', 'fiber', 'meat', 'hide', 'berry', 'water', 'jerky', 'drywood', 'resinwood'].forEach(function (r) {
      $('#res-' + r).textContent = String(state.res[r] || 0);
    });
    ['drywood', 'resinwood'].forEach(function (r) {
      var chip = $('#chip-' + r);
      if (chip) chip.hidden = !((state.res[r] || 0) > 0 || ((state.stash && state.stash[r]) || 0) > 0);
    });
    // v2: 날씨 뱃지 · 화면 톤 (낮·해 질 녘·밤·비)
    var wx = C.weatherOf(state);
    $('#badge-weather').textContent = wx.label;
    applyWeatherClass(wx.id);
    app.dataset.weather = wx.id;

    var g = $('#goal');
    var m = missionInfo();
    g.textContent = m.goal;
    g.classList.toggle('done', m.done);

    // v3: 종족 · 종족 의복 · 호칭 · 거점 배지 (숫자 없음 — 이름만)
    var tribe = C.tribeOf(state);
    var idRow = $('#id-row');
    if (idRow) idRow.hidden = !tribe;
    if (tribe) {
      var tBadge = $('#tribe-badge');
      if (tBadge) tBadge.textContent = tribe.icon + ' ' + tribe.name;
      var cl = C.clothingOf(state);
      var cBadge = $('#cloth-badge');
      if (cBadge) { cBadge.hidden = !cl; if (cl) cBadge.textContent = cl.icon + ' ' + cl.name; }
      var ttl = C.titleOf(state);
      var titleBadge = $('#title-badge');
      if (titleBadge) { titleBadge.hidden = !ttl.word; if (ttl.word) titleBadge.textContent = ttl.word; }
      var campBadge = $('#camp-badge');
      if (campBadge) {
        campBadge.hidden = !C.outpostBuilt(state);
        if (C.outpostBuilt(state)) campBadge.textContent = state.camp === 'outpost' ? '⛺ 전진 거점' : '🏕️ 본 거점';
      }
      var tBtn = $('#btn-tribe');
      if (tBtn) tBtn.textContent = tribe.icon;
    }

    var ns = C.nextStep(state);
    var nsText = ns.text, nsKey = ns.key;
    if (state.crawling) { nsKey = 'crawl'; }
    else if (m.key === 'fire' && ns.key !== 'fire') { nsText = m.line; nsKey = 'mission'; }
    else if (m.key === 'gather' && (ns.key === 'gather' || ns.key === 'craft')) { nsText = m.line; nsKey = 'mission'; }
    else if ((m.key === 'title' || m.key === 'boar' || m.key === 'outpost') && (ns.key === 'huntmore' || ns.key === 'boar' || ns.key === 'outpost')) { nsText = m.line; nsKey = 'mission'; }
    $('#next-step-text').textContent = nsText;
    $('#next-step').setAttribute('data-step', nsKey);

    $('#craft-badge').hidden = !(C.canCraftAxe(state) || C.canRepairAxe(state) || C.canCraftClothing(state) || C.canCraftBigBag(state) || C.canBuildOutpost(state));
    $('#craft-sub').textContent = state.axeEquipped ? ('돌도끼 · ' + C.axeWord(state)) : '작업대 · 돌도끼';
    $('#hunt-sub').textContent = state.crawling ? '들토끼 · 탈진 상태' : (C.boarUnlocked(state) ? '들토끼 · 멧돼지' : ('들토끼 · ' + C.weaponWord(state)));
    if (charAxe) charAxe.visible = C.axeUsable(state);   // 부러진 돌도끼는 손에서 사라진다
    if (charCloth) {
      var wornCloth = C.clothingOf(state);
      charCloth.visible = !!wornCloth;
      if (wornCloth) {
        charClothMat.color.setHex(wornCloth.tribe === 'giant' ? 0x5a4230 : (wornCloth.tribe === 'dwarf' ? 0xb89a6e : 0xc7b28a));
        charCloth.scale.setScalar(wornCloth.tribe === 'giant' ? 1.16 : 1.0);
      }
    }

    // v1: 회복 포션 줄 (HP가 줄었거나 탈진일 때만 보인다)
    var showFood = C.hasAnyFood(state) && (state.hp < maxHp || state.crawling);
    $('#food-row').hidden = !showFood;
    ['jerky', 'berry', 'water'].forEach(function (f) {
      var btn = $('#eat-' + f);
      btn.querySelector('b').textContent = String(state.res[f] || 0);
      btn.disabled = state.res[f] < 1 || state.hp >= maxHp;
    });
    // v1: 상태 뱃지 (조용한 표시)
    var dark = C.isDark(state);
    var badges = 0;
    $('#badge-dark').hidden = !dark; if (dark) badges++;
    $('#badge-crawl').hidden = !state.crawling; if (state.crawling) badges++;
    $('#badge-flame').hidden = !(state.flame > 0); if (state.flame > 0) badges++;
    var srow = $('#status-row');
    var wasHidden = srow.hidden;
    srow.hidden = badges === 0;
    if (wasHidden !== srow.hidden) hudBandChanged();

    renderFire();
    if (!$('#modal-craft').hidden) renderCraft();
    if (!$('#modal-fire').hidden) renderFireModal();
    if (!$('#modal-encounter').hidden) renderEncounter();
  }

  // 상단 HUD 높이가 바뀌면 무대 크기를 다시 계산
  function hudBandChanged() { try { resize(); } catch (e) {} }

  function pulseChip(res) {
    var el = document.querySelector('.res-chip[data-res="' + res + '"]');
    if (!el) return;
    el.classList.add('gain');
    setTimeout(function () { el.classList.remove('gain'); }, 450);
  }

  // ───────────────────────── 제작 시트 (v2: 4갈래 탭) ─────────────────────────
  var craftTab = 'weapon';
  function showCraftTab(name) {
    craftTab = name;
    Array.prototype.forEach.call(document.querySelectorAll('.craft-tab'), function (b) {
      var on = b.getAttribute('data-tab') === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tab-panel'), function (p) {
      p.hidden = p.getAttribute('data-panel') !== name;
    });
  }

  function renderCraft() {
    // 무기·도구 — 돌도끼
    var need = D.axe.cost;
    var w = C.available(state, 'wood'), s = C.available(state, 'stone');
    var cw = $('#cost-wood'), cs = $('#cost-stone');
    cw.innerHTML = '🪵 잔가지 <b>' + w + '/' + need.wood + '</b>';
    cs.innerHTML = '🪨 돌 <b>' + s + '/' + need.stone + '</b>';
    cw.classList.toggle('ok', w >= need.wood);
    cs.classList.toggle('ok', s >= need.stone);
    var st = $('#axe-state'), btn = $('#btn-craft-now');
    st.classList.remove('ok');
    if (state.axeEquipped) {
      st.textContent = '장착 · ' + C.axeWord(state); st.classList.add('ok');
      btn.disabled = true; btn.textContent = '장착됨 ✔ 돌도끼';
    } else if (C.canCraftAxe(state)) {
      st.textContent = '제작 가능'; st.classList.add('ok');
      btn.disabled = false; btn.textContent = '제작하기';
    } else {
      st.textContent = '미제작';
      btn.disabled = true; btn.textContent = '재료가 부족하다';
    }
    // 무기·도구 — 돌도끼 수리 (무기 지키기)
    var rs = $('#repair-state'), rb = $('#btn-repair-now');
    var rpStone = C.available(state, 'stone'), rpWood = C.available(state, 'wood');
    var crs = $('#cost-repair-stone'), crw = $('#cost-repair-wood');
    crs.innerHTML = '🪨 돌 <b>' + rpStone + '/' + D.repair.cost.stone + '</b>';
    crw.innerHTML = '🪵 잔가지 <b>' + rpWood + '/' + D.repair.cost.wood + '</b>';
    crs.classList.toggle('ok', rpStone >= D.repair.cost.stone);
    crw.classList.toggle('ok', rpWood >= D.repair.cost.wood);
    var rwhy = C.repairReason(state);
    rs.classList.remove('ok');
    if (rwhy === null) {
      rs.textContent = '수리 필요 · ' + C.axeWord(state); rs.classList.add('ok');
      rb.disabled = false; rb.textContent = '🛠️ 수리하기 (다시 튼튼함)';
    } else if (rwhy === 'fine') {
      rs.textContent = '튼튼함'; rs.classList.add('ok');
      rb.disabled = true; rb.textContent = '아직 튼튼하다';
    } else if (rwhy === 'no-axe') {
      rs.textContent = '돌도끼 필요';
      rb.disabled = true; rb.textContent = '돌도끼를 먼저 만들자';
    } else {
      rs.textContent = '재료 부족 · ' + C.axeWord(state);
      rb.disabled = true; rb.textContent = '돌 1 · 잔가지 1이 필요하다';
    }
    // 생존·식량 — 육포 (불이 켜져 있을 때만)
    var why = C.jerkyReason(state);
    var meatNeed = D.jerky.cost.meat;
    var availMeat = C.available(state, 'meat');
    var cm = $('#cost-meat'), cf = $('#cost-fire-cost');
    cm.innerHTML = '🥩 고기 <b>' + availMeat + '/' + meatNeed + '</b>';
    cm.classList.toggle('ok', availMeat >= meatNeed);
    var lit = state.opened && state.fire > 0;
    cf.innerHTML = '🔥 불씨 <b>' + (lit ? Math.round(state.fire) + '%' : '꺼짐') + '</b>';
    cf.classList.toggle('ok', lit && state.fire > D.jerky.fireCost);
    var js = $('#jerky-state'), jb = $('#btn-jerky-now');
    js.classList.remove('ok');
    if (why === null) {
      js.textContent = '말릴 수 있다'; js.classList.add('ok');
      jb.disabled = false; jb.textContent = '🍖 육포 말리기 (고기 1 → 육포 1)';
    } else if (why === 'no-fire' || why === 'low-fire') {
      js.textContent = '불 필요';
      jb.disabled = true; jb.textContent = '불이 켜져 있어야 육포를 말릴 수 있다';
    } else if (why === 'lack') {
      js.textContent = '고기 부족';
      jb.disabled = true; jb.textContent = '🥩 고기가 필요하다 (보유 ' + availMeat + ')';
    } else {
      js.textContent = '가득';
      jb.disabled = true; jb.textContent = '🍖 육포가 가득 찼다';
    }
    // 생존·식량 — 마른 장작 (잔가지 2 → 말려서 제작 · 불씨 +75%)
    var dwItem = D.firewood.items.drywood;
    var aw = C.available(state, 'wood');
    var cdw = $('#cost-dry-wood');
    cdw.innerHTML = '🪵 잔가지 <b>' + aw + '/' + dwItem.craft.wood + '</b>';
    cdw.classList.toggle('ok', aw >= dwItem.craft.wood);
    var dwhy = C.drywoodReason(state);
    var dstate = $('#dry-state'), dbtn = $('#btn-dry-now');
    dstate.classList.remove('ok');
    if (dwhy === null) {
      dstate.textContent = '말릴 수 있다'; dstate.classList.add('ok');
      dbtn.disabled = false; dbtn.textContent = '🪵 마른 장작 만들기 (잔가지 2 → 1)';
    } else if (dwhy === 'no-fire' || dwhy === 'low-fire') {
      dstate.textContent = '불 필요';
      dbtn.disabled = true; dbtn.textContent = '불이 켜져 있어야 말릴 수 있다';
    } else if (dwhy === 'lack') {
      dstate.textContent = '잔가지 부족';
      dbtn.disabled = true; dbtn.textContent = '🪵 잔가지가 필요하다 (보유 ' + aw + ')';
    } else {
      dstate.textContent = '가득';
      dbtn.disabled = true; dbtn.textContent = '🪵 마른 장작이 가득 찼다';
    }
    // 생존·식량 — 송진 장작 (마른 장작 2, 또는 잔가지 3 + 불씨 −3% · 불씨 +120%)
    var rnItem = D.firewood.items.resinwood;
    var adry = C.available(state, 'drywood');
    var crd = $('#cost-resin-dry'), crw2 = $('#cost-resin-wood');
    crd.innerHTML = '🪵 마른 장작 <b>' + adry + '/' + rnItem.craft.drywood + '</b>';
    crd.classList.toggle('ok', adry >= rnItem.craft.drywood);
    crw2.innerHTML = '🪵 잔가지 ' + rnItem.altCraft.wood + ' + 불씨 −' + rnItem.altCraft.fireCost + '%';
    crw2.classList.toggle('ok', adry < rnItem.craft.drywood && aw >= rnItem.altCraft.wood && lit && state.fire > rnItem.altCraft.fireCost);
    var rwhy2 = C.resinwoodReason(state);
    var rnState = $('#resin-state'), rnBtn = $('#btn-resin-now');
    rnState.classList.remove('ok');
    if (rwhy2 === null) {
      rnState.textContent = adry >= rnItem.craft.drywood ? '마른 장작으로 가능' : '잔가지로 가능'; rnState.classList.add('ok');
      rnBtn.disabled = false; rnBtn.textContent = '🔥 송진 장작 만들기';
    } else if (rwhy2 === 'no-fire' || rwhy2 === 'low-fire') {
      rnState.textContent = '불 필요';
      rnBtn.disabled = true; rnBtn.textContent = '불이 켜져 있어야 만들 수 있다';
    } else if (rwhy2 === 'lack') {
      rnState.textContent = '재료 부족';
      rnBtn.disabled = true; rnBtn.textContent = '마른 장작 2 또는 잔가지 3이 필요하다';
    } else {
      rnState.textContent = '가득';
      rnBtn.disabled = true; rnBtn.textContent = '🔥 송진 장작이 가득 찼다';
    }
    // v3: 방어구·의복 (종족 의복 · 확장 가방) · 거점·보관 (전진 거점)
    renderClothingRecipe();
    renderBigBagRecipe();
    renderOutpostRecipe();
  }

  // ───────────────────────── v3: 종족 의복 · 확장 가방 · 전진 거점 제작 ─────────────────────────
  function renderClothingRecipe() {
    var item = C.clothingItemOf(state.tribe);
    var icon = $('#clothing-icon'), nm = $('#clothing-name'), sub = $('#clothing-sub'), eff = $('#clothing-effect');
    var stEl = $('#clothing-state'), btn = $('#btn-clothing-now');
    if (!item) {
      icon.textContent = '🧥'; nm.textContent = '종족 의복'; sub.textContent = '종족을 먼저 고르자';
      eff.textContent = '종족마다 다른 옷을 짓는다.'; stEl.textContent = '종족 없음'; stEl.classList.remove('ok');
      btn.disabled = true; btn.textContent = '종족이 필요하다';
      return;
    }
    var t = D.tribes.list[item.tribe];
    icon.textContent = item.icon; nm.textContent = item.name;
    sub.textContent = t.name + ' 의복 · 가죽과 섬유로 짓기';
    eff.textContent = item.effect;
    var hide = C.available(state, 'hide'), fiber = C.available(state, 'fiber');
    var ch = $('#cost-hide'), cf = $('#cost-fiber-cloth');
    ch.innerHTML = '🟫 가죽 <b>' + hide + '/' + item.cost.hide + '</b>';
    cf.innerHTML = '🌾 섬유 <b>' + fiber + '/' + item.cost.fiber + '</b>';
    ch.classList.toggle('ok', hide >= item.cost.hide);
    cf.classList.toggle('ok', fiber >= item.cost.fiber);
    var why = C.clothingReason(state);
    stEl.classList.remove('ok');
    if (why === null) {
      stEl.textContent = '지을 수 있다'; stEl.classList.add('ok');
      btn.disabled = false; btn.textContent = item.icon + ' ' + item.name + ' 짓기';
    } else if (why === 'owned') {
      stEl.textContent = '입고 있음'; stEl.classList.add('ok');
      btn.disabled = true; btn.textContent = '입고 있음 ✔ ' + item.name;
    } else {
      stEl.textContent = '재료 부족';
      btn.disabled = true; btn.textContent = '가죽·섬유가 더 필요하다';
    }
  }

  function renderBigBagRecipe() {
    var card = $('#recipe-bigbag');
    var show = state.tribe === 'human';
    card.hidden = !show;
    if (!show) return;
    var bb = D.bigBag;
    var hide = C.available(state, 'hide'), fiber = C.available(state, 'fiber');
    var ch = $('#cost-bigbag-hide'), cf = $('#cost-bigbag-fiber');
    ch.innerHTML = '🟫 가죽 <b>' + hide + '/' + bb.cost.hide + '</b>';
    cf.innerHTML = '🌾 섬유 <b>' + fiber + '/' + bb.cost.fiber + '</b>';
    ch.classList.toggle('ok', hide >= bb.cost.hide);
    cf.classList.toggle('ok', fiber >= bb.cost.fiber);
    var why = C.bigBagReason(state);
    var stEl = $('#bigbag-state'), btn = $('#btn-bigbag-now');
    stEl.classList.remove('ok');
    if (why === null) {
      stEl.textContent = '지을 수 있다'; stEl.classList.add('ok');
      btn.disabled = false; btn.textContent = '🎒 확장 가방 짓기';
    } else if (why === 'owned') {
      stEl.textContent = '메고 다님'; stEl.classList.add('ok');
      btn.disabled = true; btn.textContent = '메고 다님 ✔ 확장 가방';
    } else {
      stEl.textContent = '재료 부족';
      btn.disabled = true; btn.textContent = '가죽·섬유가 더 필요하다';
    }
  }

  function renderOutpostRecipe() {
    var op = D.outpost;
    var w = C.available(state, 'wood'), s = C.available(state, 'stone'), f = C.available(state, 'fiber');
    var cw = $('#cost-outpost-wood'), cs = $('#cost-outpost-stone'), cf = $('#cost-outpost-fiber');
    cw.innerHTML = '🪵 잔가지 <b>' + w + '/' + op.cost.wood + '</b>';
    cs.innerHTML = '🪨 돌 <b>' + s + '/' + op.cost.stone + '</b>';
    cf.innerHTML = '🌾 섬유 <b>' + f + '/' + op.cost.fiber + '</b>';
    cw.classList.toggle('ok', w >= op.cost.wood);
    cs.classList.toggle('ok', s >= op.cost.stone);
    cf.classList.toggle('ok', f >= op.cost.fiber);
    var why = C.outpostReason(state);
    var stEl = $('#outpost-state'), btn = $('#btn-outpost-now');
    stEl.classList.remove('ok');
    if (why === null) {
      stEl.textContent = '세울 수 있다'; stEl.classList.add('ok');
      btn.disabled = false; btn.textContent = '⛺ 전진 거점 세우기';
    } else if (why === 'built') {
      stEl.textContent = '세워짐'; stEl.classList.add('ok');
      btn.disabled = true; btn.textContent = '세워짐 ✔ 전진 거점';
    } else if (why === 'not-lit') {
      stEl.textContent = '불 필요';
      btn.disabled = true; btn.textContent = '먼저 모닥불을 피우자';
    } else {
      stEl.textContent = '재료 부족';
      btn.disabled = true; btn.textContent = '잔가지 8 · 돌 6 · 섬유 4가 필요하다';
    }
  }

  function doClothing() {
    var r = C.craftClothing(state);
    if (!r.ok) { toast('🟫 가죽과 🌾 섬유가 더 필요하다'); return; }
    var item = C.clothingItemOf(state.tribe);
    toast(item.icon + ' ' + r.name + ' 완성! ' + item.effect, 3000);
    saveState(); renderHud(); renderCraft();
  }
  function doBigBag() {
    var r = C.craftBigBag(state);
    if (!r.ok) { toast('🟫 가죽과 🌾 섬유가 더 필요하다'); return; }
    toast('🎒 확장 가방 완성! 가방 한계가 크게 넓어졌다', 2400);
    saveState(); renderHud(); renderCraft();
  }
  function doOutpost() {
    var r = C.buildOutpost(state);
    if (!r.ok) {
      if (r.reason === 'built') toast('⛺ 이미 전진 거점이 서 있다');
      else if (r.reason === 'not-lit') toast('🔥 먼저 모닥불을 피우자');
      else toast('🪵 잔가지 8 · 🪨 돌 6 · 🌾 섬유 4가 필요하다');
      return;
    }
    toast('⛺ 전진 거점을 세웠다 — 화면의 ⛺ 표지를 탭해 오가자', 2800);
    saveState(); renderHud(); renderCraft();
  }

  function openCraft() {
    if (battle.active) return;
    renderCraft();
    openModal('#modal-craft');
  }

  function doCraft() {
    if (battle.active) return;
    var r = C.craftAxe(state);
    if (!r.ok) { toast('재료가 부족하다'); return; }
    if (charAxe) charAxe.visible = true;
    saveState(); renderHud(); renderCraft();
    toast('🪓 돌도끼 완성! 이제 채집이 훨씬 빠르다', 2200);
  }

  function doRepair() {
    if (battle.active) return;
    var r = C.repairAxe(state);
    if (!r.ok) {
      if (r.reason === 'fine') toast('🛠️ 돌도끼가 아직 튼튼하다');
      else if (r.reason === 'no-axe') toast('🪓 돌도끼가 없다');
      else toast('🪨 돌 1 · 🪵 잔가지 1이 필요하다');
      return;
    }
    saveState(); renderHud(); renderCraft();
    toast('🛠️ 돌도끼를 수리했다 — 다시 튼튼함!', 2000);
  }

  function doDrywood() {
    var r = C.craftDrywood(state);
    if (!r.ok) {
      if (r.reason === 'no-fire' || r.reason === 'low-fire') toast('🔥 불이 켜져 있어야 말릴 수 있다');
      else if (r.reason === 'lack') toast('🪵 잔가지가 부족하다 (2개 필요)');
      else if (r.reason === 'full') toast('🪵 마른 장작이 가득 찼다');
      return;
    }
    toast('🪵 마른 장작 완성! 불씨 +75% · 비·바람에 조금 버틴다', 2200);
    saveState(); renderHud();
    if (!$('#modal-craft').hidden) renderCraft();
    if (!$('#modal-fire').hidden) renderFireModal();
  }

  function doResin() {
    var r = C.craftResinwood(state);
    if (!r.ok) {
      if (r.reason === 'no-fire' || r.reason === 'low-fire') toast('🔥 불이 켜져 있어야 만들 수 있다');
      else if (r.reason === 'lack') toast('🪵 마른 장작 2 또는 잔가지 3이 필요하다');
      else if (r.reason === 'full') toast('🔥 송진 장작이 가득 찼다');
      return;
    }
    toast(r.via === 'drywood' ? '🔥 송진 장작 완성! (마른 장작 2 → 1) 불씨 +120%' : '🔥 송진 장작 완성! (잔가지 3 · 불씨 −3%) 불씨 +120%', 2400);
    saveState(); renderHud();
    if (!$('#modal-craft').hidden) renderCraft();
    if (!$('#modal-fire').hidden) renderFireModal();
  }

  // ───────────────────────── 모닥불 시트 ─────────────────────────
  var STASH_NAMES = { wood: '🪵 잔가지', stone: '🪨 돌', fiber: '🌾 섬유', meat: '🥩 고기', hide: '🟫 가죽', drywood: '🪵 마른 장작', resinwood: '🔥 송진 장작' };
  function renderStash() {
    var list = $('#stash-list');
    if (!list) return;
    var html = '';
    D.stashable.forEach(function (r) {
      var bag = state.res[r] || 0, st = (state.stash && state.stash[r]) || 0;
      if (bag + st < 1) return;
      html += '<div class="stash-row" data-res="' + r + '">' +
        '<span class="st-nm">' + STASH_NAMES[r] + '</span>' +
        '<span class="st-cnt">가방 <b>' + bag + '</b> · 보관 <b>' + st + '</b></span>' +
        '<button type="button" class="st-btn put" data-stash-put="' + r + '"' + (bag < 1 ? ' disabled' : '') + '>넣기</button>' +
        '<button type="button" class="st-btn" data-stash-take="' + r + '"' + (st < 1 ? ' disabled' : '') + '>꺼내기</button>' +
        '</div>';
    });
    list.innerHTML = html || '<p class="stash-empty">아직 내려놓을 재료가 없다. 잔가지·돌·섬유 같은 재료를 모으면 여기서 가방에서 내려놓을 수 있다.</p>';
  }
  function doStashPut(res) {
    var r = C.stashPut(state, res);
    if (!r.ok) { toast(r.reason === 'none' ? '가방에 그 재료가 없다' : '보관할 수 없는 물건이다'); return; }
    toast('📦 ' + D.resNames[res] + ' ' + r.moved + '개를 보관함에 내려놓았다 — 가방 ' + C.bagMood(state).word, 1900);
    saveState(); renderHud();
  }
  function doStashTake(res) {
    var r = C.stashTake(state, res);
    if (!r.ok) { toast(r.reason === 'full' ? '가방이 가득 차서 더 못 꺼낸다' : '보관함이 비어 있다'); return; }
    toast('📦 ' + D.resNames[res] + ' ' + r.moved + '개를 가방에 챙겼다 — 가방 ' + C.bagMood(state).word, 1900);
    saveState(); renderHud();
  }

  function renderFireModal() {
    var f = state.fire;
    var out = state.opened && f <= 0;
    // v3: 지금 있는 거점의 모닥불 · 보관함
    var atOut = state.camp === 'outpost';
    var ftEl = $('#fire-modal-title'); if (ftEl) ftEl.textContent = atOut ? '⛺ 전진 거점 모닥불' : '🔥 본 거점 모닥불';
    var stEl0 = $('#stash-title'); if (stEl0) stEl0.textContent = atOut ? '📦 전진 거점 보관함' : '📦 본 거점 보관함';
    var overMax = D.fire.overMax;
    $('#fire-modal-fill').style.width = Math.max(0, Math.min(100, f / overMax * 100)) + '%';
    var stocked = state.opened && f > D.fire.max;
    if (!state.opened) {
      $('#fire-modal-state').textContent = '아직 불이 없다';
      $('#fire-modal-time').textContent = '';
    } else if (out) {
      $('#fire-modal-state').textContent = '꺼짐 — 새 불꽃이 필요하다';
      $('#fire-modal-time').textContent = state.flame > 0 ? '🔥 새 불꽃 보유 — 다시 피울 수 있다' : '채집으로 새 불꽃을 찾아오자 (속도 1.8배 느림)';
    } else {
      $('#fire-modal-state').textContent = '불씨 ' + Math.round(f) + '%' + (stocked ? ' · 장작 비축' : '');
      $('#fire-modal-time').textContent = '약 ' + fmtTime(C.fireRemainingSec(state)) + ' 남음 (최대 5분)' + (state.fuelGuardSec > 0 && C.weatherOf(state).wind ? ' · 비·바람 저항' : '');
    }
    $('#fire-modal-ico').style.opacity = out || !state.opened ? 0.35 : 1;

    var addBtn = $('#btn-add-wood'), relightBtn = $('#btn-relight'), restBtn = $('#btn-rest');
    var best = C.bestFirewood(state);
    if (!state.opened) {
      addBtn.disabled = true; addBtn.innerHTML = '🪵 장작 넣기<small>아직 모닥불이 없다</small>';
      relightBtn.hidden = true;
    } else if (out) {
      addBtn.disabled = true;
      addBtn.innerHTML = '🪵 장작 넣기<small>불이 꺼졌다 — 채집으로 새 불꽃을 찾아오자</small>';
      relightBtn.hidden = false;
      relightBtn.disabled = state.flame < 1;
      relightBtn.innerHTML = '🔥 새 불꽃으로 다시 피우기<small>' + (state.flame < 1 ? '채집으로 새 불꽃을 찾아오자 (보유 0)' : '불꽃석 1 → 불씨 ' + D.fire.relight + '% (보유 ' + state.flame + ')') + '</small>';
    } else {
      relightBtn.hidden = true;
      var sub;
      if (f >= overMax) sub = '최대 비축이다 (5분)';
      else if (!best) sub = '넣을 장작이 없다 — 잔가지를 모으자';
      else {
        var bi = C.firewoodOf(best);
        var next = Math.min(overMax, f + bi.restore);
        sub = bi.name + ' 1개 → +' + bi.restore + '% → 불씨 ' + Math.round(next) + '%' + (bi.guard > 0 ? ' · 비·바람 저항' : '');
      }
      addBtn.disabled = !best || f >= overMax;
      addBtn.innerHTML = '🪵 장작 넣기<small>' + sub + '</small>';
    }
    // v2: 장작 고르기 (잔가지 / 마른 장작 / 송진 장작) — 보관함 재료 포함 보유 수
    [['wood', '#btn-add-wood-wood', '#wp-wood'], ['drywood', '#btn-add-wood-dry', '#wp-dry'], ['resinwood', '#btn-add-wood-resin', '#wp-resin']].forEach(function (p) {
      var have = C.available(state, p[0]);
      var nEl = $(p[2]), bEl = $(p[1]);
      if (nEl) nEl.textContent = String(have);
      if (bEl) bEl.disabled = !state.opened || out || have < 1 || f >= overMax;
    });
    var jf = $('#btn-jerky-fire');
    if (jf) {
      var why = C.jerkyReason(state);
      jf.disabled = why !== null;
      var jsub;
      if (why === null) jsub = '🥩 고기 1 → 🍖 육포 1 · 기운을 크게 회복 · 불씨 −' + D.jerky.fireCost + '%';
      else if (why === 'no-fire' || why === 'low-fire') jsub = '불이 켜져 있어야 육포를 말릴 수 있다';
      else if (why === 'lack') jsub = '🥩 고기가 필요하다 (보유 ' + C.available(state, 'meat') + ')';
      else jsub = '육포가 가득 찼다';
      jf.innerHTML = '🍖 육포 말리기<small>' + jsub + '</small>';
    }
    var restSub, restDisabled;
    if (!state.opened || out) { restDisabled = true; restSub = '꺼진 불로는 쉴 수 없다'; }
    else if (state.hp >= C.maxHpOf(state) && state.stamina >= D.player.maxStamina) { restDisabled = false; restSub = '이미 기운이 가득하다'; }
    else { restDisabled = false; restSub = '지금 ' + C.hpMood(state.hp, C.maxHpOf(state)).word + ' → 거뜬함' + (state.crawling ? ' · 탈진 해제' : ''); }
    restBtn.disabled = restDisabled;
    restBtn.innerHTML = '💤 잠시 쉬기<small>' + restSub + '</small>';
    renderStash();
  }

  function openFireModal() {
    if (battle.active) return;
    renderFireModal();
    openModal('#modal-fire');
  }

  function doAddWood(kind) {
    var r = C.addWoodToFire(state, kind);
    if (!r.ok) {
      if (r.reason === 'out') toast('💨 불이 꺼졌다 — 채집으로 새 불꽃을 찾아오자');
      else if (r.reason === 'no-wood') toast(kind ? ('🪵 ' + D.resNames[kind] + '이(가) 없다') : '🪵 장작으로 넣을 재료가 없다 — 잔가지부터 모으자');
      else if (r.reason === 'full') toast('🔥 장작이 가득 비축됐다 (최대 5분)');
      return;
    }
    fireBurst = 1;
    if (!woodGiven) { woodGiven = true; store.set('tp.mission.woodGiven', '1'); }
    var label = '🪵 ' + r.name;
    var tail = r.guard > 0 ? ' · 비·바람 저항' : '';
    toast(r.over ? label + ' 비축! 불씨 ' + Math.round(r.fire) + '% — 약 ' + fmtTime(C.fireRemainingSec(state)) + ' 남음' + tail
      : label + '을 넣었다 — 불씨 +' + r.gained + '%' + tail, 2200);
    saveState(); renderHud();
  }

  function doRelight() {
    var r = C.relightFire(state);
    if (!r.ok) {
      if (r.reason === 'no-flame') toast('🔥 새 불꽃이 없다 — 채집으로 찾아오자');
      else if (r.reason === 'lit') toast('🔥 불이 살아 있다');
      return;
    }
    fireBurst = 1;
    if (!woodGiven) { woodGiven = true; store.set('tp.mission.woodGiven', '1'); }
    toast('🔥 새 불꽃으로 모닥불을 다시 피웠다! 불씨 ' + Math.round(r.fire) + '%', 2200);
    saveState(); renderHud();
  }

  function doJerky() {
    var r = C.craftJerky(state);
    if (!r.ok) {
      if (r.reason === 'no-fire' || r.reason === 'low-fire') toast('🔥 불이 켜져 있어야 육포를 말릴 수 있다');
      else if (r.reason === 'lack') toast('🥩 고기가 부족하다 — 들토끼를 사냥하자');
      else if (r.reason === 'full') toast('🍖 육포가 가득 찼다');
      return;
    }
    toast('🍖 육포 완성! (고기 1 → 육포 1 · 불씨 −' + D.jerky.fireCost + '%)', 2000);
    saveState(); renderHud();
    if (!$('#modal-craft').hidden) renderCraft();
    if (!$('#modal-fire').hidden) renderFireModal();
  }

  function doRest() {
    var r = C.restAtCampfire(state);
    if (r.reason === 'no-fire') { toast('💨 모닥불이 꺼져 있어 쉴 수 없다'); return; }
    if (!r.ok) { toast('🔥 이미 기운이 가득하다'); return; }
    toast('💤 모닥불 곁에서 쉬었다 — 체력·스태미나 회복!', 1900);
    saveState(); renderHud();
    closeModal('#modal-fire');
  }

  // ───────────────────────── v3: 종족 고르기 · 바꾸기 (진행은 그대로) ─────────────────────────
  function tribeCardHtml(id, isNow) {
    var t = D.tribes.list[id];
    return '<button type="button" class="tribe-card' + (isNow ? ' now' : '') + '" data-tribe="' + id + '">' +
      '<span class="t-ico" aria-hidden="true">' + t.icon + '</span>' +
      '<span class="t-txt"><b>' + t.name + '</b><small>' + t.line + '</small></span>' +
      (isNow ? '<span class="t-now">지금</span>' : '') + '</button>';
  }
  function buildTribeLists() {
    var first = $('#tribe-list-first');
    if (first) first.innerHTML = D.tribes.order.map(function (id) { return tribeCardHtml(id, false); }).join('');
    var sheet = $('#tribe-list-sheet');
    if (sheet) sheet.innerHTML = D.tribes.order.map(function (id) { return tribeCardHtml(id, state.tribe === id); }).join('');
  }
  function showTribeSelect() {
    buildTribeLists();
    $('#tribe-select').hidden = false;
  }
  function hideTribeSelect() { $('#tribe-select').hidden = true; }
  function chooseTribe(id) {
    var first = !state.tribe;
    var r = C.setTribe(state, id);
    if (!r.ok) return;
    buildTribeLists();
    hideTribeSelect();
    closeModal('#modal-tribe');
    saveState(); renderHud();
    if (first && !state.opened && !opening.active) {
      burnTree.visible = true;
      beginOpening();
    } else {
      toast(r.same ? ('🦣 지금도 ' + r.name + '이다') : ('🦣 종족을 ' + r.name + '으로 바꿨다 — 진행은 그대로'), 2200);
    }
  }

  // ───────────────────────── v3: 사냥터 고르기 (깊은 숲길 = 야생 멧돼지) ─────────────────────────
  function openHuntModal() {
    if (battle.active || gatherState) return;
    var unlocked = C.boarUnlocked(state);
    var boar = $('#hunt-boar');
    boar.classList.toggle('locked', !unlocked);
    boar.disabled = !unlocked;
    $('#hunt-boar-tag').textContent = unlocked ? '깊은 숲길' : '호칭 필요';
    boar.querySelector('small').textContent = unlocked
      ? '큰 돌진을 예고한다 · 몸을 틀어 피한다 · 전리품이 두툼하다'
      : '「토끼 학살자」 호칭을 얻으면 깊은 숲길이 열린다';
    openModal('#modal-hunt');
  }

  // ───────────────────────── v3: 거점 이동 (본 거점 ↔ 전진 거점) ─────────────────────────
  function campTravel() {
    if (battle.active || anyModalOpen()) return;
    if (!C.outpostBuilt(state)) return;
    var target = state.camp === 'outpost' ? 'home' : 'outpost';
    var r = C.travelTo(state, target);
    if (!r.ok) {
      if (r.reason === 'crawl') toast('😮‍💨 탈진한 몸으로는 먼 길을 갈 수 없다');
      else if (r.reason === 'already') toast('이미 그 거점에 있다');
      return;
    }
    if (r.fireOut) onFireOut();
    var place = target === 'outpost' ? D.outpost.name : '본 거점';
    toast((target === 'outpost' ? '⛺ ' : '🏕️ ') + place + '에 도착했다 — ' + r.sec + '초 걸렸다 (불씨 −' + Math.round(r.fireLost) + '%)', 2600);
    saveState(); renderHud();
  }

  // v3: 새 호칭 배너 (전투 결과 위에 뜼어 오른다)
  var titleBannerTimer = 0;
  function showTitleBanner(word, note) {
    var el = $('#title-banner');
    if (!el) return;
    $('#title-banner-word').textContent = word;
    $('#title-banner-sub').textContent = note || '';
    el.classList.add('show');
    clearTimeout(titleBannerTimer);
    titleBannerTimer = setTimeout(function () { el.classList.remove('show'); }, 3800);
  }

  // ───────────────────────── 3D 무대 ─────────────────────────
  var canvas = $('#scene');
  var renderer = null;
  var webglErrors = [];

  function showWebglError(detail) {
    var box = $('#webgl-fallback');
    if (box) {
      var p = box.querySelector('p');
      if (p) {
        p.innerHTML = '이 화면에서는 3D(WebGL)를 켜지 못했습니다.<br>' +
          '아래 원인을 헤인이에게 알려 주시면 바로 맞춰 고칠게요.<br><br>' +
          '<small style="opacity:.78;word-break:break-all;">' + detail + '</small>';
      }
      box.hidden = false;
    }
  }

  function makeFreshCanvas(oldCanvas) {
    var c = document.createElement('canvas');
    c.id = oldCanvas.id;
    c.className = oldCanvas.className;
    c.setAttribute('aria-label', oldCanvas.getAttribute('aria-label') || '');
    oldCanvas.parentNode.replaceChild(c, oldCanvas);
    return c;
  }

  if (typeof THREE === 'undefined') {
    showWebglError('THREE 미로드 (three.min.js 확인 필요)');
    return;
  }

  var attempts = [
    function (c) { return new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: false }); },
    function (c) { return new THREE.WebGLRenderer({ canvas: c, antialias: false, alpha: false, failIfMajorPerformanceCaveat: false }); },
    function (c) {
      var gl = c.getContext('webgl2', { antialias: false, alpha: false }) ||
               c.getContext('webgl', { antialias: false, alpha: false }) ||
               c.getContext('experimental-webgl', { antialias: false, alpha: false });
      if (!gl) throw new Error('no-gl-context');
      return new THREE.WebGLRenderer({ canvas: c, context: gl, antialias: false });
    }
  ];

  for (var ai = 0; ai < attempts.length; ai++) {
    try {
      if (ai > 0) canvas = makeFreshCanvas(canvas);
      renderer = attempts[ai](canvas);
      if (renderer) break;
    } catch (e) {
      webglErrors.push('#' + (ai + 1) + ':' + (e && e.message ? e.message : String(e)));
      renderer = null;
    }
  }

  if (!renderer) {
    // WebGL 컨텍스트를 끝내 열지 못하면 2.5D Canvas 렌더러로 자동 전환한다.
    if (bootCanvas2d()) return;
    var hasW2 = false, hasW1 = false;
    try {
      var tc = document.createElement('canvas');
      hasW2 = !!tc.getContext('webgl2');
      hasW1 = !!(tc.getContext('webgl') || tc.getContext('experimental-webgl'));
    } catch (e2) {}
    showWebglError('THREE r' + (THREE.REVISION || '?') + ' · W2=' + hasW2 + ' W1=' + hasW1 + ' · ' + webglErrors.join(' | '));
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  try {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  } catch (e) {
    renderer.shadowMap.enabled = false;
  }

  var scene = new THREE.Scene();
  var FOG_COLOR = 0x222d3b;
  scene.fog = new THREE.Fog(FOG_COLOR, 15, 42);
  scene.background = makeSkyTexture();

  function makeSkyTexture() {
    var cv = document.createElement('canvas'); cv.width = 8; cv.height = 256;
    var g = cv.getContext('2d');
    var gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0.00, '#0f1723');
    gr.addColorStop(0.40, '#22303f');
    gr.addColorStop(0.64, '#465663');
    gr.addColorStop(0.80, '#6c7579');
    gr.addColorStop(0.90, '#847d73');
    gr.addColorStop(1.00, '#4e5257');
    g.fillStyle = gr; g.fillRect(0, 0, 8, 256);
    var tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  function makeRadialTexture(stops) {
    var cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
    var g = cv.getContext('2d');
    var gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    stops.forEach(function (s) { gr.addColorStop(s[0], s[1]); });
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    var tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  var camera = new THREE.PerspectiveCamera(46, 1, 0.1, 90);

  // 카메라 자세: 거점(집), 전투, 첫 장면(먼 곳 → 타는 나무)
  var camHome = { pos: new THREE.Vector3(0, 10.6, 12.9), look: new THREE.Vector3(0, 0.75, -0.55) };
  var camBattle = { pos: new THREE.Vector3(0, 7.4, 10.2), look: new THREE.Vector3(0, 1.1, 2.5) };
  var CAM_DEF = {
    home: { pos: camHome.pos.clone(), look: camHome.look.clone() },
    battle: { pos: camBattle.pos.clone(), look: camBattle.look.clone() }
  };
  var bandTop = 192, bandBottom = 687;
  var camOpenFar = { pos: new THREE.Vector3(0.2, 12.5, 18.5), look: new THREE.Vector3(0.5, 1.9, -1.6) };
  var camOpenTree = { pos: new THREE.Vector3(1.3, 5.3, 8.6), look: new THREE.Vector3(0.5, 1.95, -1.6) };
  var camCur = { pos: camHome.pos.clone(), look: camHome.look.clone() };
  var camGoal = camHome;
  var camRate = 4;

  // 빛: 차가운 새벽빛 + 모닥불 주황
  var hemiBase = 0.82, moonBase = 1.15, sunBase = 0.34;
  var hemi = new THREE.HemisphereLight(0x8ea8c8, 0x2a2c25, hemiBase);
  scene.add(hemi);
  var moon = new THREE.DirectionalLight(0xa4bcd8, moonBase);
  moon.position.set(-5.5, 11, 4.5);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.camera.left = -6.5; moon.shadow.camera.right = 6.5;
  moon.shadow.camera.top = 6.5; moon.shadow.camera.bottom = -6.5;
  moon.shadow.camera.near = 1; moon.shadow.camera.far = 30;
  moon.shadow.bias = -0.0006;
  scene.add(moon);
  var sun = new THREE.DirectionalLight(0xffb27a, sunBase);
  sun.position.set(5, 2.5, 9);
  scene.add(sun);

  function mat(color) { return new THREE.MeshLambertMaterial({ color: color, flatShading: true }); }
  function basic(color, opts) {
    var m = new THREE.MeshBasicMaterial({ color: color });
    if (opts) Object.keys(opts).forEach(function (k) { m[k] = opts[k]; });
    return m;
  }
  function shadowOn(obj) {
    obj.traverse(function (o) { if (o.isMesh) { o.castShadow = true; } });
    return obj;
  }

  // ── 땅 ──
  var ground = new THREE.Mesh(new THREE.CircleGeometry(32, 48), mat(0x4c5a40));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  var dirtTex = makeRadialTexture([[0, 'rgba(70,58,44,0.95)'], [0.55, 'rgba(70,58,44,0.75)'], [1, 'rgba(70,58,44,0)']]);
  var dirt = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 6.6), new THREE.MeshLambertMaterial({ map: dirtTex, transparent: true, depthWrite: false }));
  dirt.rotation.x = -Math.PI / 2;
  dirt.position.set(0, 0.012, 0.3);
  dirt.receiveShadow = true;
  scene.add(dirt);

  // 마른 풀숲(인스턴스) — 채도 낮은 이끼빛·마른 풀빛
  (function grass() {
    var geo = new THREE.ConeGeometry(0.055, 0.46, 3);
    geo.translate(0, 0.23, 0);
    var m = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    var COUNT = 190;
    var mesh = new THREE.InstancedMesh(geo, m, COUNT);
    var dummy = new THREE.Object3D();
    var col = new THREE.Color();
    var palette = [0x5c6a46, 0x4f5c3d, 0x66734b, 0x5a6238, 0x6f7750, 0x586246];
    var FIRE_X = 0, FIRE_Z = 0.42;
    for (var i = 0; i < COUNT; i++) {
      var x, z, tries = 0;
      do {
        x = (Math.random() - 0.5) * 11;
        z = (Math.random() - 0.5) * 9 - 0.4;
        tries++;
      } while (tries < 12 && Math.sqrt((x - FIRE_X) * (x - FIRE_X) + (z - FIRE_Z) * (z - FIRE_Z)) < 1.55);
      dummy.position.set(x, 0, z);
      dummy.rotation.set(0, Math.random() * 6.28, 0);
      var s = 0.7 + Math.random() * 0.9;
      dummy.scale.set(s, s * (0.8 + Math.random() * 0.7), s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      col.setHex(palette[i % palette.length]);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);
  })();

  // 먼 기슭 실루엣 (안개에 잠긴 언덕)
  [[-9, -19, 9, 5], [2, -22, 12, 6], [12, -18, 8, 4.4], [-16, -16, 7, 4]].forEach(function (h) {
    var hill = new THREE.Mesh(new THREE.ConeGeometry(h[2], h[3], 6), new THREE.MeshLambertMaterial({ color: 0x2a3745, flatShading: true }));
    hill.position.set(h[0], h[3] / 2 - 0.2, h[1]);
    hill.rotation.y = 0.4;
    scene.add(hill);
  });

  // ── 나무 · 바위 · 풀섶 빌더 ──
  function makeTree(seed) {
    var g = new THREE.Group();
    var trunkMat = mat(0x5a4735);
    var leaf = [mat(0x334e3a), mat(0x3c5a40), mat(0x466647)];
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.31, 1.55, 6), trunkMat);
    trunk.position.y = 0.78; g.add(trunk);
    var c1 = new THREE.Mesh(new THREE.ConeGeometry(1.02, 1.2, 7), leaf[seed % 3]); c1.position.y = 1.92; g.add(c1);
    var c2 = new THREE.Mesh(new THREE.ConeGeometry(0.78, 1.0, 7), leaf[(seed + 1) % 3]); c2.position.y = 2.62; c2.rotation.y = 0.5; g.add(c2);
    var c3 = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.86, 7), leaf[(seed + 2) % 3]); c3.position.y = 3.2; c3.rotation.y = 0.9; g.add(c3);
    return shadowOn(g);
  }
  function makeRock(seed) {
    var g = new THREE.Group();
    var m1 = mat(0x666c73), m2 = mat(0x585e65);
    var r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.6, 0), m1);
    r.scale.set(1, 0.72, 0.9); r.position.y = 0.34; r.rotation.set(0.25, seed * 1.3, 0.1); g.add(r);
    var r2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), m2);
    r2.position.set(0.5, 0.17, 0.28); r2.rotation.y = seed * 2.1; g.add(r2);
    var r3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.19, 0), m1);
    r3.position.set(-0.42, 0.12, 0.36); r3.rotation.y = seed; g.add(r3);
    return shadowOn(g);
  }
  function makeFiber(seed) {
    var g = new THREE.Group();
    var m = mat(0xb6a45c), m2 = mat(0x9c8c4c);
    for (var i = 0; i < 8; i++) {
      var a = (i / 8) * Math.PI * 2 + seed;
      var b = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.72 + (i % 3) * 0.14, 4), i % 2 ? m : m2);
      b.position.set(Math.cos(a) * 0.15, 0.36, Math.sin(a) * 0.15);
      b.rotation.set(Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42);
      g.add(b);
    }
    var base = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 4), mat(0x4b573b));
    base.scale.y = 0.45; base.position.y = 0.07; g.add(base);
    return shadowOn(g);
  }
  // v1: 샘물(물 채집 노드) · 열매 덤불(열매 채집 노드) — 3D 모형
  function makeSpring(seed) {
    var g = new THREE.Group();
    var bank = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.96, 0.1, 14), mat(0x5a4d3a));
    bank.position.y = 0.05; g.add(bank);
    var water = new THREE.Mesh(new THREE.CircleGeometry(0.72, 16), new THREE.MeshLambertMaterial({ color: 0x3f86a8, emissive: 0x0d2a3a }));
    water.rotation.x = -Math.PI / 2; water.position.y = 0.115; g.add(water);
    for (var i = 0; i < 4; i++) {
      var a = i * 1.7 + seed;
      var st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), mat(0x6c7279));
      st.position.set(Math.cos(a) * 0.82, 0.1, Math.sin(a) * 0.82); g.add(st);
    }
    return shadowOn(g);
  }
  function makeBerryBush(seed) {
    var g = new THREE.Group();
    var leaf = [mat(0x35583a), mat(0x2f4f35), mat(0x3f6744)];
    var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.36, 5), mat(0x4d3d28));
    stem.position.y = 0.18; g.add(stem);
    [[-0.24, 0.48, 0.05, 0.3], [0.24, 0.5, -0.04, 0.29], [0, 0.68, 0, 0.34]].forEach(function (b, i) {
      var m = new THREE.Mesh(new THREE.IcosahedronGeometry(b[3], 0), leaf[i % 3]);
      m.position.set(b[0], b[1], b[2]); m.scale.set(1, 0.85, 1); g.add(m);
    });
    var berryMat = basic(0xd9473f);
    for (var k = 0; k < 10; k++) {
      var a = k * 2.4 + seed, r = 0.26 + (k % 3) * 0.1;
      var berry = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 5), berryMat);
      berry.position.set(Math.cos(a) * r, 0.45 + (k % 4) * 0.1, Math.sin(a) * r * 0.8 + 0.12);
      g.add(berry);
    }
    return shadowOn(g);
  }

  // ── 모닥불 ──
  var FIRE_POS = new THREE.Vector3(0, 0, 0.42);
  var fireGroup = new THREE.Group();
  fireGroup.position.copy(FIRE_POS);
  scene.add(fireGroup);

  var coalsMat = new THREE.MeshBasicMaterial({ color: 0xff6a1f });
  var flameGroup = new THREE.Group();
  var glowMat, glow, fireLight;
  (function buildFire() {
    for (var i = 0; i < 8; i++) {
      var a = (i / 8) * Math.PI * 2 + 0.25;
      var st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.135, 0), mat(0x5c5f63));
      st.position.set(Math.cos(a) * 0.5, 0.08, Math.sin(a) * 0.5);
      st.rotation.set(i, i * 0.7, 0.3);
      st.castShadow = true;
      fireGroup.add(st);
    }
    var logMat = mat(0x4a3524);
    for (var j = 0; j < 3; j++) {
      var post = new THREE.Group();
      post.rotation.y = j * Math.PI / 3 + 0.2;
      var lg = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.072, 0.8, 5), logMat);
      lg.rotation.x = Math.PI / 2 - 0.3;
      lg.position.set(0, 0.16, 0.12);
      lg.castShadow = true;
      post.add(lg);
      fireGroup.add(post);
    }
    var coal = new THREE.Mesh(new THREE.CircleGeometry(0.34, 16), coalsMat);
    coal.rotation.x = -Math.PI / 2; coal.position.y = 0.035;
    fireGroup.add(coal);

    // 불꽃: 바깥(주황) → 가운데(호박) → 속(노랑)
    var f1 = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.62, 6), basic(0xff6a1c, { transparent: true, opacity: 0.82 }));
    f1.position.y = 0.42;
    var f2 = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.5, 6), basic(0xffa436, { transparent: true, opacity: 0.9 }));
    f2.position.y = 0.46; f2.rotation.y = 0.4;
    var f3 = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.36, 5), basic(0xffe18c));
    f3.position.y = 0.42;
    flameGroup.add(f1, f2, f3);
    flameGroup.visible = false;
    fireGroup.add(flameGroup);

    fireLight = new THREE.PointLight(0xff8a38, 0, 15, 1.7);
    fireLight.position.set(0, 0.85, 0);
    fireGroup.add(fireLight);

    glowMat = new THREE.MeshBasicMaterial({
      map: makeRadialTexture([[0, 'rgba(255,170,80,0.9)'], [0.4, 'rgba(255,140,55,0.42)'], [1, 'rgba(255,120,40,0)']]),
      transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false
    });
    glow = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(0, 0.03, 0);
    fireGroup.add(glow);
  })();

  // ── 첫 장면: 번개 맞은 타는 나무 ──
  var BURN_POS = new THREE.Vector3(0.6, 0, -1.6);
  var burnTree = new THREE.Group();
  burnTree.position.copy(BURN_POS);
  scene.add(burnTree);
  var burnFlames = new THREE.Group();
  var burnFlameParts = [];
  var burnLight = new THREE.PointLight(0xff7a22, 0, 16, 1.6);
  (function buildBurnTree() {
    var charMat = mat(0x2f2620), charMat2 = mat(0x3a2f26);
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.38, 2.3, 6), charMat);
    trunk.position.y = 1.15; burnTree.add(trunk);
    var br1 = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 1.0, 5), charMat2);
    br1.position.set(0.52, 1.85, 0); br1.rotation.z = -0.95; burnTree.add(br1);
    var br2 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.9, 5), charMat2);
    br2.position.set(-0.45, 2.05, 0.05); br2.rotation.z = 0.9; burnTree.add(br2);
    var br3 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.8, 5), charMat);
    br3.position.set(0.1, 2.45, -0.1); br3.rotation.z = -0.25; br3.rotation.x = 0.3; burnTree.add(br3);
    // 타는 가지 잎 대신 불꽃 덩어리들
    var specs = [
      [0, 2.68, 0, 0.44, 0.98, 0xff6a1c], [0.05, 3.02, 0, 0.3, 0.76, 0xffa235], [0, 3.22, 0, 0.18, 0.52, 0xffe08a],
      [0.66, 2.3, 0, 0.27, 0.7, 0xff7a22], [-0.54, 2.42, 0.05, 0.25, 0.65, 0xff8a28],
      [0.17, 1.5, 0.2, 0.25, 0.62, 0xff7a22], [-0.14, 1.12, 0.22, 0.2, 0.5, 0xffa235]
    ];
    specs.forEach(function (s, i) {
      var m = new THREE.Mesh(new THREE.ConeGeometry(s[3], s[4], 6), basic(s[5], { transparent: true, opacity: 0.88 }));
      m.position.set(s[0], s[1], s[2]);
      m.userData = { bx: s[0], by: s[1], ph: i * 1.7, amp: 0.12 + (i % 3) * 0.05 };
      burnFlames.add(m);
      burnFlameParts.push(m);
    });
    burnFlames.visible = false;
    burnTree.add(burnFlames);
    burnLight.position.set(0, 2.3, 0.3);
    burnTree.add(burnLight);
    shadowOn(burnTree);
    burnTree.visible = false;
  })();

  // ── 사람(주인공) ──
  var CHAR_POS = new THREE.Vector3(1.08, 0, 1.55);
  var charGroup = new THREE.Group();
  var charAxe = null;
  var charCloth = null, charClothMat = null;
  (function buildChar() {
    var skin = mat(0xd9b48e), tunic = mat(0x7c5c3d), fur = mat(0xb69c7d), dark = mat(0x35271d), pants = mat(0x4b3c30);
    [-0.1, 0.1].forEach(function (x) {
      var l = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.34, 0.15), pants); l.position.set(x, 0.17, 0); charGroup.add(l);
    });
    var body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.26, 0.5, 7), tunic); body.position.y = 0.58; charGroup.add(body);
    var collar = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.23, 0.11, 7), fur); collar.position.y = 0.83; charGroup.add(collar);
    var armL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.34, 0.1), tunic); armL.position.set(-0.25, 0.62, 0.02); armL.rotation.z = 0.2; charGroup.add(armL);
    var armR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.34, 0.1), tunic); armR.position.set(0.26, 0.64, 0.06); armR.rotation.z = -0.28; charGroup.add(armR);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.175, 10, 8), skin); head.position.y = 0.995; charGroup.add(head);
    var hair = new THREE.Mesh(new THREE.SphereGeometry(0.182, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), dark); hair.position.y = 1.005; charGroup.add(hair);
    [-0.06, 0.06].forEach(function (x) {
      var e = new THREE.Mesh(new THREE.SphereGeometry(0.023, 6, 4), mat(0x241a12)); e.position.set(x, 0.99, 0.16); charGroup.add(e);
    });
    // 돌도끼(제작하면 보인다)
    charAxe = new THREE.Group();
    var handle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.64, 5), mat(0x6a4b2f)); handle.position.y = 0.1;
    var headStone = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.15, 0.07), mat(0x8b9096)); headStone.position.set(0.07, 0.4, 0); headStone.rotation.z = -0.3;
    charAxe.add(handle, headStone);
    charAxe.position.set(0.36, 0.42, 0.08);
    charAxe.rotation.z = -0.5;
    charAxe.visible = false;
    charGroup.add(charAxe);
    // v3: 종족 의복을 입으면 몸 뒤에 두르개가 보인다
    charClothMat = mat(0x5a4230);
    charCloth = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.62, 7, 1, true), charClothMat);
    charCloth.position.set(0, 0.56, -0.1);
    charCloth.rotation.x = 0.1;
    charCloth.material.side = THREE.DoubleSide;
    charCloth.visible = false;
    charGroup.add(charCloth);
    shadowOn(charGroup);
    charGroup.position.copy(CHAR_POS);
    charGroup.rotation.y = -0.3;
    charGroup.scale.setScalar(1.12);
    scene.add(charGroup);
  })();

  // ── 들토끼 / 야생 멧돼지 (v3: 같은 몸을 멧돼지로 바꿔 쓴다) ──
  var RABBIT_POS = new THREE.Vector3(-0.78, 0, 1.32);
  var RABBIT_SCALE = 1.32;
  var rabbit = new THREE.Group();
  var rTusks = null;
  (function buildRabbit() {
    var fur = mat(0x968875), light = mat(0xc7b8a2), dark = mat(0x241c16), pink = mat(0xc08b83);
    var body = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), fur); body.scale.set(1, 0.9, 1.15); body.position.y = 0.36; rabbit.add(body);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), fur); head.position.set(0, 0.63, 0.28); rabbit.add(head);
    [-0.09, 0.09].forEach(function (x) {
      var ear = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.44, 5), fur);
      ear.position.set(x, 0.94, 0.2); ear.rotation.set(-0.14, 0, -x * 1.6); ear.userData.ear = true; rabbit.add(ear);
    });
    [-0.09, 0.09].forEach(function (x) {
      var e = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 4), dark); e.position.set(x, 0.67, 0.47); rabbit.add(e);
    });
    var nose = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 4), pink); nose.position.set(0, 0.6, 0.5); rabbit.add(nose);
    var tail = new THREE.Mesh(new THREE.SphereGeometry(0.1, 7, 5), light); tail.position.set(0, 0.36, -0.38); rabbit.add(tail);
    [-0.16, 0.16].forEach(function (x) {
      var f = new THREE.Mesh(new THREE.SphereGeometry(0.1, 7, 5), fur); f.scale.set(0.9, 0.5, 1.5); f.position.set(x, 0.07, 0.12); rabbit.add(f);
    });
    // v3: 멧돼지의 엄니 (멧돼지 전투에서만 보인다)
    rTusks = new THREE.Group();
    [-0.1, 0.1].forEach(function (x) {
      var tk = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.2, 5), mat(0xe8e0cc));
      tk.position.set(x, 0.56, 0.5); tk.rotation.x = -1.0; tk.rotation.z = x > 0 ? -0.3 : 0.3; rTusks.add(tk);
    });
    rTusks.visible = false; rabbit.add(rTusks);
    rabbit.userData.mats = { fur: fur, light: light, pink: pink };
    shadowOn(rabbit);
    rabbit.position.copy(RABBIT_POS);
    rabbit.scale.setScalar(RABBIT_SCALE);
    rabbit.rotation.y = 0.35;
    rabbit.visible = false;
    scene.add(rabbit);
  })();

  // ── 작업대(제작 버튼의 3D 설거지) ──
  (function workbench() {
    var g = new THREE.Group();
    var top = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.62), mat(0x5e4832)); top.position.y = 0.46; g.add(top);
    [[-0.45, 0.2], [0.45, 0.2], [-0.45, -0.2], [0.45, -0.2]].forEach(function (p) {
      var leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.1), mat(0x4b3928)); leg.position.set(p[0], 0.21, p[1]); g.add(leg);
    });
    var stoneA = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13, 0), mat(0x7c8087)); stoneA.position.set(-0.28, 0.56, 0.05); g.add(stoneA);
    var stoneB = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.14), mat(0x8b9096)); stoneB.position.set(0.2, 0.56, -0.02); stoneB.rotation.y = 0.5; g.add(stoneB);
    var logW = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 5), mat(0x6a4b2f)); logW.rotation.z = Math.PI / 2; logW.position.set(0.05, 0.56, 0.16); g.add(logW);
    shadowOn(g);
    g.position.set(-1.72, 0, 1.5);
    g.rotation.y = 0.5;
    scene.add(g);
  })();

  // ── v3: 전진 거점 (세워졌을 때만 보인다) — 천막 · 작은 모닥불 ──
  var OUTPOST_POS = new THREE.Vector3(-2.8, 0, 2.28);
  var OUTPOST_CHAR_POS = new THREE.Vector3(-1.95, 0, 2.55);
  var outpostGroup = new THREE.Group();
  var outpostFlame = new THREE.Group();
  (function buildOutpost() {
    var tent = new THREE.Mesh(new THREE.ConeGeometry(0.92, 1.5, 6), mat(0x8a7052));
    tent.position.y = 0.75; outpostGroup.add(tent);
    var door = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.85, 4), mat(0x3d2d1f));
    door.position.set(0, 0.43, 0.62); door.rotation.y = Math.PI / 4; outpostGroup.add(door);
    [[0.22, 0.1], [-0.22, 0.1]].forEach(function (p) {
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.9, 5), mat(0x5a4735));
      pole.position.set(p[0], 0.85, -0.05); pole.rotation.z = p[0] > 0 ? -0.22 : 0.22; outpostGroup.add(pole);
    });
    var fx = 0.95, fz = 0.35;
    for (var i = 0; i < 6; i++) {
      var a = (i / 6) * Math.PI * 2 + 0.2;
      var st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.1, 0), mat(0x5c5f63));
      st.position.set(fx + Math.cos(a) * 0.32, 0.06, fz + Math.sin(a) * 0.32); outpostGroup.add(st);
    }
    var lg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.56, 5), mat(0x4a3524));
    lg.rotation.z = Math.PI / 2 - 0.2; lg.position.set(fx, 0.13, fz); outpostGroup.add(lg);
    var f1 = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 6), basic(0xff6a1c, { transparent: true, opacity: 0.84 }));
    f1.position.y = 0.3;
    var f2 = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 5), basic(0xffe18c));
    f2.position.y = 0.28;
    outpostFlame.add(f1, f2);
    outpostFlame.position.set(fx, 0, fz); outpostFlame.visible = false; outpostGroup.add(outpostFlame);
    shadowOn(outpostGroup);
    outpostGroup.visible = false;
    outpostGroup.position.copy(OUTPOST_POS);
    scene.add(outpostGroup);
  })();

  // ── 파티클 (불티 · 연기) ──
  var SOFT_TEX = makeRadialTexture([[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]);
  function makeParticleSet(count, size, color, opacity, additive) {
    var geo = new THREE.BufferGeometry();
    var pos = new Float32Array(count * 3);
    var seeds = [];
    for (var i = 0; i < count; i++) {
      seeds.push({ ph: Math.random(), sp: 0.55 + Math.random() * 0.75, rad: 0.1 + Math.random() * 0.26, sw: Math.random() * 6.28, jx: (Math.random() - 0.5), jz: (Math.random() - 0.5) });
      pos[i * 3 + 1] = -20;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var m = new THREE.PointsMaterial({ color: color, size: size, map: SOFT_TEX, transparent: true, opacity: opacity, depthWrite: false, sizeAttenuation: true });
    if (additive) m.blending = THREE.AdditiveBlending;
    var pts = new THREE.Points(geo, m);
    pts.frustumCulled = false;
    pts.visible = false;
    scene.add(pts);
    return { pts: pts, pos: pos, geo: geo, mat: m, seeds: seeds, count: count };
  }
  var fireSparks = makeParticleSet(30, 0.14, 0xffb055, 0.9, true);
  var burnSparks = makeParticleSet(34, 0.16, 0xff9a3c, 0.9, true);
  var burnSmoke = makeParticleSet(18, 1.15, 0x66727e, 0.3, false);

  function updateParticleSet(set, origin, height, t, dt, rate, disperse) {
    if (rate <= 0.02) { set.pts.visible = false; return; }
    set.pts.visible = true;
    var p = set.pos;
    for (var i = 0; i < set.count; i++) {
      var s = set.seeds[i];
      s.ph += dt * s.sp * 0.42;
      if (s.ph >= 1) s.ph -= 1;
      var spread = (0.15 + s.ph * 1.5) * disperse;
      p[i * 3] = origin.x + s.jx * spread + Math.cos(s.sw + t * 0.9 + s.ph * 5) * s.rad * (0.3 + s.ph);
      p[i * 3 + 1] = origin.y + s.ph * height;
      p[i * 3 + 2] = origin.z + s.jz * spread + Math.sin(s.sw + t * 0.9 + s.ph * 5) * s.rad * (0.3 + s.ph);
    }
    set.geo.attributes.position.needsUpdate = true;
    set.mat.opacity = Math.min(1, rate) * (set === burnSmoke ? 0.3 : 0.9);
  }

  // ── 노드(채집 대상) ──
  var NODE_DEFS = [
    { id: 'tree-1', type: 'tree', x: -2.45, z: -1.05, scale: 1.0, top: 3.3, hitR: 1.05, hitY: 1.5 },
    { id: 'tree-2', type: 'tree', x: 2.35, z: -1.55, scale: 0.92, top: 3.3, hitR: 1.05, hitY: 1.5 },
    { id: 'tree-3', type: 'tree', x: -0.55, z: -2.2, scale: 0.94, top: 3.3, hitR: 1.0, hitY: 1.4 },
    { id: 'rock-1', type: 'rock', x: 2.35, z: 0.95, scale: 1.0, top: 0.95, hitR: 0.85, hitY: 0.35 },
    { id: 'rock-2', type: 'rock', x: -2.55, z: 0.9, scale: 0.85, top: 0.95, hitR: 0.8, hitY: 0.32 },
    { id: 'rock-3', type: 'rock', x: 1.45, z: -3.05, scale: 0.72, top: 0.95, hitR: 0.75, hitY: 0.28 },
    { id: 'fiber-1', type: 'fiber', x: -1.25, z: 2.35, scale: 1.0, top: 0.85, hitR: 0.7, hitY: 0.3 },
    { id: 'fiber-2', type: 'fiber', x: 2.45, z: 2.55, scale: 1.0, top: 0.85, hitR: 0.7, hitY: 0.3 },
    // 불빛 밖 조금 먼 곳의 자원 하나
    { id: 'farrock-1', type: 'farrock', x: -2.95, z: -2.95, scale: 1.2, top: 0.95, hitR: 0.9, hitY: 0.4 },
    // v1 생존: 거점의 샘물(물) · 열매 덤불(열매) — 회복 포션 재료
    { id: 'spring-1', type: 'spring', x: -1.2, z: -1.45, scale: 1.0, top: 0.30, hitR: 0.8, hitY: 0.12 },
    { id: 'berry-1', type: 'berrybush', x: -0.2, z: -3.45, scale: 1.0, top: 0.75, hitR: 0.75, hitY: 0.3 }
  ];
  var nodes = [];
  var hitMeshes = [];
  var tagsEl = $('#tags');
  var floatsEl = $('#floats');

  NODE_DEFS.forEach(function (nd, i) {
    var def = D.nodes[nd.type];
    var grp;
    if (nd.type === 'tree') grp = makeTree(i);
    else if (nd.type === 'fiber') grp = makeFiber(i);
    else if (nd.type === 'spring') grp = makeSpring(i);
    else if (nd.type === 'berrybush') grp = makeBerryBush(i);
    else grp = makeRock(i + 1);
    grp.position.set(nd.x, 0, nd.z);
    grp.rotation.y = (i * 1.7) % 6.28;
    grp.scale.setScalar(nd.scale);
    scene.add(grp);

    // 누르기 쉽게 넉넉한 투명 판정 구
    var hit = new THREE.Mesh(
      new THREE.SphereGeometry(nd.hitR, 8, 6),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hit.position.set(nd.x, nd.hitY, nd.z);
    scene.add(hit);

    var tag = document.createElement('button');
    tag.type = 'button';
    tag.className = 'node-tag';
    tag.setAttribute('aria-label', def.name + ' 채집');
    tag.innerHTML = '<span class="bubble">' + def.icon + '</span>';
    tagsEl.appendChild(tag);

    var node = {
      id: nd.id, type: nd.type, def: def, group: grp, hit: hit, tag: tag,
      scale: nd.scale, top: nd.top, pos: new THREE.Vector3(nd.x, 0, nd.z),
      anchor: new THREE.Vector3(nd.x, nd.scale * nd.top + 0.18, nd.z),
      present: true, vis: 1, respawnAt: 0, enabled: true, tagOff: null
    };
    hit.userData = { kind: 'node', node: node };
    hitMeshes.push(hit);
    nodes.push(node);
    tag.addEventListener('click', function () { startGather(node); });
  });
  var hitByNode = function (node) { return node.hit; };

  // 모닥불 판정 구
  var fireHit = new THREE.Mesh(new THREE.SphereGeometry(1.05, 8, 6), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  fireHit.position.set(FIRE_POS.x, 0.42, FIRE_POS.z);
  fireHit.userData = { kind: 'fire' };
  scene.add(fireHit);
  hitMeshes.push(fireHit);

  // v3: 전진 거점 판정 구 (세워졌을 때만 화면에 보이고 · 누르면 거점 이동/모닥불)
  var outpostHit = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 6), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  outpostHit.position.set(OUTPOST_POS.x, 0.6, OUTPOST_POS.z);
  outpostHit.userData = { kind: 'outpost' };
  scene.add(outpostHit);
  hitMeshes.push(outpostHit);

  // 타는 나무 판정 구
  var burnHit = new THREE.Mesh(new THREE.SphereGeometry(1.0, 8, 6), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  burnHit.position.set(BURN_POS.x, 1.1, BURN_POS.z + 0.2);
  burnHit.userData = { kind: 'burn' };
  scene.add(burnHit);

  // ───────────────────────── 카메라·화면 크기 ─────────────────────────
  function resize() {
    var w = stageEl.clientWidth || window.innerWidth;
    var h = stageEl.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // HUD 위·아래 사이에 남는 무대 높이가 좁으면(짧은 화면) 카메라를 그만큼 뒤로 물러나게 한다
    var ht = $('#hud-top').getBoundingClientRect().bottom;
    var hb = $('#hud-bottom').getBoundingClientRect().top;
    if (hb > ht + 80) { bandTop = ht; bandBottom = hb; }
    var band = Math.max(0.18, (bandBottom - bandTop) / h);
    var z = Math.max(1, Math.min(1.5, 0.58 / band));
    [['home', camHome], ['battle', camBattle]].forEach(function (pair) {
      var def = CAM_DEF[pair[0]], t = pair[1];
      t.look.copy(def.look);
      t.pos.copy(def.look).add(def.pos.clone().sub(def.look).multiplyScalar(z));
    });
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stageEl);
  window.addEventListener('resize', resize);
  resize();

  var projV = new THREE.Vector3();
  function projectToStage(v3) {
    projV.copy(v3).project(camera);
    var w = stageEl.clientWidth, h = stageEl.clientHeight;
    return { x: (projV.x * 0.5 + 0.5) * w, y: (-projV.y * 0.5 + 0.5) * h };
  }

  // ───────────────────────── 첫 장면 ─────────────────────────
  var opening = { active: false, phase: 'none', t0: 0 }; // phase: 'storm' | 'ember' | 'light' | 'done'
  var openingTag = null, openingTagKind = null;
  var campTag = document.getElementById('camp-tag'), campTagOff = true;
  var burnAmt = 0, burnGoal = 0;
  var fireVis = 0, fireBurst = 0;

  function flashScreen() {
    var f = $('#flash');
    f.classList.remove('on');
    void f.offsetWidth;
    f.classList.add('on');
  }

  function removeOpeningTag() {
    if (openingTag && openingTag.parentNode) openingTag.parentNode.removeChild(openingTag);
    openingTag = null; openingTagKind = null;
  }

  function showOpeningTag(kind) {
    removeOpeningTag();
    openingTagKind = kind;
    openingTag = document.createElement('button');
    openingTag.type = 'button';
    openingTag.className = 'open-tag';
    openingTag.innerHTML = '<span class="open-tag-in">' + (kind === 'ember' ? '🔥 첫 불씨 얻기' : '🔥 모닥불 피우기') + '</span>';
    openingTag.addEventListener('click', function () {
      if (openingTagKind === 'ember') collectEmberAction();
      else lightFireAction();
    });
    tagsEl.appendChild(openingTag);
    updateTagPositions();
  }

  function beginOpening() {
    opening.active = true; opening.phase = 'storm'; opening.t0 = performance.now();
    app.classList.add('opening');
    burnTree.visible = true; burnFlames.visible = false; burnLight.intensity = 0;
    burnAmt = 0; burnGoal = 1;
    nodes.forEach(function (n) { n.enabled = false; });
    removeOpeningTag();
    camGoal = camOpenFar; camRate = 6;
    camCur.pos.copy(camOpenFar.pos); camCur.look.copy(camOpenFar.look);
    renderHud();

    setTimeout(function () { flashScreen(); }, 650);
    setTimeout(function () {
      flashScreen();
      burnFlames.visible = true;
      burnAmt = 0.55;
      camGoal = camOpenTree; camRate = 1.15;   // 타는 나무로 천천히 다가간다
      opening.phase = 'ember';
      toast('⚡ 번개가 내리쳤다!', 1800);
    }, 900);
    setTimeout(function () {
      if (opening.active && opening.phase === 'ember') showOpeningTag('ember');
      if (opening.active) toast('타는 나무 곁에서 첫 불씨를 얻자', 2400);
    }, 3900);
  }

  function collectEmberAction() {
    if (!opening.active || opening.phase !== 'ember') return;
    var r = C.collectEmber(state);
    if (!r.ok) return;
    opening.phase = 'light';
    removeOpeningTag();
    burnGoal = 0.16;                  // 불길이 잦아들고 불티만 남는다
    fireBurst = 0;
    toast('✨ 첫 불씨를 얻었다! (불꽃석 1)', 2200);
    saveState(); renderHud();
    setTimeout(function () {
      if (opening.active && opening.phase === 'light') showOpeningTag('light');
    }, 420);
  }

  function lightFireAction() {
    if (!opening.active || opening.phase !== 'light') return;
    var r = C.lightCampfire(state);
    if (!r.ok) return;
    opening.phase = 'done'; opening.active = false;
    removeOpeningTag();
    app.classList.remove('opening');
    nodes.forEach(function (n) { n.enabled = true; });
    camGoal = camHome; camRate = 2.4;
    burnGoal = 0;                     // 숯만 남는다
    fireBurst = 1;
    fireVis = 0.15;
    toast('🔥 모닥불에 불이 붙었다 — 거점이 열렸다!', 2400);
    saveState(); renderHud();
    setTimeout(function () { toast('불씨는 계속 줄어든다 — 모닥불을 탭해 장작을 넣자', 2600); }, 3000);
  }

  // ───────────────────────── 채집 ─────────────────────────
  var gatherState = null;

  function startGather(node) {
    if (!node || !node.enabled || !node.present) return;
    if (battle.active || anyModalOpen()) return;
    if (gatherState) return;
    var def = node.def;
    var secs = C.gatherSeconds(node.type, state);
    gatherState = { node: node, t0: performance.now(), dur: secs * 1000 };
    var note = C.speedNote(state);
    $('#gather-label').textContent = def.icon + ' ' + def.name + ' 채집 중…' + (note ? ' (' + note + ')' : '');
    $('#gather-fill').style.width = '0%';
    $('#gather').hidden = false;
  }

  function floatingText(worldPos, text) {
    var p = projectToStage(worldPos);
    var el = document.createElement('div');
    el.className = 'float-txt';
    el.textContent = text;
    var Wp = stageEl.clientWidth || window.innerWidth;
    el.style.left = Math.max(52, Math.min(Wp - 52, p.x + (Math.random() * 14 - 7))).toFixed(1) + 'px';
    el.style.top = Math.max(bandTop + 20, Math.min(bandBottom - 10, p.y - 8)).toFixed(1) + 'px';
    floatsEl.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1250);
  }

  function completeGather() {
    var g = gatherState; gatherState = null;
    $('#gather').hidden = true;
    var node = g.node, def = node.def;
    var res = C.gatherNode(state, node.type);
    if (!res.ok) { toast('🎒 ' + D.resNames[def.res] + '이(가) 가득 찼다'); return; }
    node.present = false;
    node.respawnAt = performance.now() + def.respawnMs;
    pulseChip(def.res);
    floatingText(node.anchor, '+' + res.gained + ' ' + def.icon);
    var msg = def.icon + ' ' + D.resNames[def.res] + ' +' + res.gained + (res.capped ? ' (가방 가득)' : '');
    var msgMs = 1900;
    // v1: 불이 꺼져 있는 동안의 채집 → 새 불꽃 탐색 (2회 안에 반드시 발견)
    if (C.isDark(state)) {
      var ff = C.rollFlameFind(state);
      if (ff.found) {
        floatingText(new THREE.Vector3(node.anchor.x, node.anchor.y + 0.4, node.anchor.z), '🔥 새 불꽃 +1');
        msg = '🔥 새 불꽃을 찾았다! 모닥불에 갖다 대어 다시 피우자';
        msgMs = 2600;
      } else {
        msg += ' · 어둠 속에서 무언가 반짝인다…';
      }
    }
    // v1: 탈진 중 샘물·열매를 캐면 바로 먹어서 탈진에서 일어난다
    if (state.crawling && (def.res === 'water' || def.res === 'berry')) {
      var eat = C.eatFood(state, def.res);
      if (eat.ok) {
        floatingText(new THREE.Vector3(node.anchor.x, node.anchor.y + 0.4, node.anchor.z), '기운 회복');
        msg = def.icon + ' ' + (def.res === 'water' ? '샘물을 바로 마셨다' : '열매를 바로 먹었다') + ' — 기운이 돌아왔다 · 탈진에서 일어났다!';
        msgMs = 2600;
      }
    }
    toast(msg, msgMs);
    saveState(); renderHud();
    // v1: 탈진 상태로 계속 채집하다가는 낮은 확률로 야생 들토끼가 기습한다
    if (state.crawling && C.rollAmbush(state)) {
      setTimeout(function () { if (!battle.active) openEncounter(); }, 650);
    }
  }

  // ───────────────────────── 전투 ─────────────────────────
  var battle = { active: false, b: null, busy: false, fin: null };
  var rabbitFx = { hit: 0, dissolve: 0 }, charFx = { hit: 0 };
  var battleStartAt = 0;

  function showRabbit(on, kind) {
    rabbit.visible = on;
    if (on) {
      var boar = kind === 'boar';
      rabbit.scale.setScalar(boar ? RABBIT_SCALE * 1.55 : RABBIT_SCALE);
      rabbit.position.copy(RABBIT_POS);
      rabbit.rotation.set(0, 0.35, 0);
      rabbitFx.hit = 0; rabbitFx.dissolve = 0;
      var mm = rabbit.userData.mats;
      if (mm) {
        mm.fur.color.setHex(boar ? 0x5f4a38 : 0x968875);
        mm.light.color.setHex(boar ? 0x87694a : 0xc7b8a2);
        mm.pink.color.setHex(boar ? 0x9c8a72 : 0xc08b83);
      }
      if (rTusks) rTusks.visible = boar;
      rabbit.traverse(function (o) { if (o.userData && o.userData.ear) o.visible = !boar; });
    }
  }

  function addLog(kind, text) {
    var log = $('#battle-log');
    var line = document.createElement('div');
    line.className = 'log-line ' + kind;
    line.textContent = text;
    log.appendChild(line);
    while (log.children.length > 7) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;
  }

  function renderBattleBars() {
    var b = battle.b;
    if (!b) return;
    var eh = Math.round(b.enemy.hp / b.enemy.maxHp * 100);
    $('#enemy-hp-fill').style.width = eh + '%';
    var em = C.enemyMood(b.enemy.hp, b.enemy.maxHp);
    var eTxt = $('#enemy-hp-text');
    eTxt.textContent = em.word;
    eTxt.className = 'num enemy-word ' + em.key;
    var ebar = $('#enemy-hp-bar');
    if (ebar) { ebar.classList.toggle('tired', em.key === 'tired'); ebar.classList.toggle('critical', em.key === 'critical'); }
    var ph = Math.round(b.player.hp / b.player.maxHp * 100);
    $('#b-hp-fill').style.width = ph + '%';
    var pm = C.hpMood(b.player.hp, b.player.maxHp);
    var pTxt = $('#b-hp-text');
    pTxt.textContent = pm.word;
    pTxt.className = 'num hp-word ' + pm.key;
    $('#b-stamina-text').innerHTML = staminaPips(b.player.stamina, b.player.maxStamina);
  }

  function renderBattle() {
    var b = battle.b;
    if (!b) return;
    renderBattleBars();
    var intent = C.battleIntent(b);
    var box = $('#intent'), tag = $('#intent-tag'), txt = $('#intent-text');
    box.classList.remove('charge', 'stunned');
    if (intent.type === 'charge') {
      box.classList.add('charge');
      tag.textContent = '⚠️ 이번 턴 예고';
      txt.textContent = intent.line + ' — ' + intent.name + ' · 방어하면 막아낸다';
    } else if (intent.type === 'stunned') {
      box.classList.add('stunned');
      tag.textContent = '경직';
      txt.textContent = intent.line + ' (이번 턴 행동 불가)';
    } else {
      tag.textContent = '이번 턴 예고';
      txt.textContent = intent.line + ' — ' + intent.name;
    }
    $('#enemy-name').textContent = b.enemy.name;
    var gradeEl = $('#enemy-grade');
    if (gradeEl) gradeEl.textContent = C.enemyData(b.kind).grade;
    $('#act-attack-sub').textContent = state.axeEquipped ? ('돌도끼 · ' + C.axeWord(state)) : '맨손';
    renderBattleEatButton();
  }

  // v1: 전투 중 회복 포션 버튼 — 가장 좋은 것(육포 > 열매 > 물)을 쓴다 (v2: 숫자 없이)
  function renderBattleEatButton() {
    var b = battle.b;
    if (!b) return;
    var btn = $('#act-eat'), sub = $('#act-eat-sub');
    var what = C.bestFood(state);
    if (what) {
      btn.firstChild.nodeValue = D.resIcons[what] + (what === 'water' ? ' 마시기' : ' 먹기');
      sub.textContent = D.resNames[what] + ' · ' + state.res[what] + '개';
    } else {
      btn.firstChild.nodeValue = '🍖 먹기';
      sub.textContent = '먹을 것 없음';
    }
    btn.disabled = !(what && b.player.hp < b.player.maxHp);
  }

  function setActsEnabled(on) {
    ['#act-attack', '#act-defend', '#act-flee'].forEach(function (s) { $(s).disabled = !on; });
    var eat = $('#act-eat');
    if (!on) eat.disabled = true;
    else renderBattleEatButton();
  }

  function startHunt(enemy) {
    if (battle.active || gatherState) return;
    // v1: 탈진 상태에서 사냥을 누르면 전투 대신 몬스터 조우(죽은 척) 화면
    if (state.crawling) { closeAllModals(); openEncounter(); return; }
    // v3: 「토끼 학살자」 호칭으로 깊은 숲길이 열리면 사냥터를 고른다
    if (!enemy && C.boarUnlocked(state)) { closeAllModals(); openHuntModal(); return; }
    closeAllModals();
    battle.active = true; battle.busy = false; battle.fin = null;
    battle.b = C.createBattle(state, { enemy: enemy === 'boar' ? 'boar' : 'rabbit' });
    battleStartAt = performance.now();
    $('#battle').hidden = false;
    $('#battle-result').hidden = true;
    $('#battle-actions').hidden = false;
    $('#intent').hidden = false;
    $('#battle-log').innerHTML = '';
    app.classList.add('in-battle');
    camGoal = camBattle; camRate = 4.5;
    showRabbit(true, battle.b.kind);
    nodes.forEach(function (n) { n.enabled = false; });
    var E = C.enemyData(battle.b.kind);
    addLog('system', E.name + '와 마주쳤다!');
    if (battle.b.kind === 'boar') addLog('system', '묵직한 들이받기와 큰 돌진! — 돌진이 예고되면 방어로 받아쳐 휘청하게 만들자.');
    if (!state.axeEquipped) addLog('system', '맨손으로는 ' + E.name + '을(를) 쓰러뜨리기 어렵다 — 돌도끼가 있으면 훨씬 수월하다.');
    else if (!C.axeUsable(state)) addLog('system', '돌도끼가 부러진 채다 — 맨손으로 싸워야 한다.');
    if (state.fire <= D.fire.lowAt) addLog('system', state.fire <= 0 ? '모닥불이 꺼져 있다…' : '불씨가 약해지고 있다…');
    renderBattle();
    setActsEnabled(true);
  }

  function playEvents(events) {
    return new Promise(function (resolve) {
      var i = 0;
      function step() {
        if (i >= events.length) { resolve(); return; }
        var e = events[i++];
        addLog(e.kind, e.text);
        if (e.kind === 'player' && e.dmg) rabbitFx.hit = 1;
        if (e.kind === 'enemy' && e.dmg) { if (e.blocked) charFx.hit = 0.4; else charFx.hit = 1; }
        renderBattleBars();
        setTimeout(step, e.kind === 'system' ? 620 : 520);
      }
      step();
    });
  }

  function act(action) {
    if (!battle.active || battle.busy || battle.b.phase !== 'choose') return;
    battle.busy = true;
    setActsEnabled(false);
    var r = C.battleAct(battle.b, action);
    if (!r.ok) { battle.busy = false; setActsEnabled(true); return; }
    playEvents(r.events).then(function () {
      renderBattle();
      if (battle.b.phase === 'choose') {
        battle.busy = false; setActsEnabled(true);
      } else {
        finishBattleUI();
      }
    });
  }

  function lootHtml(loot) {
    var html = '';
    if (loot) {
      Object.keys(loot).forEach(function (r) {
        if (loot[r] > 0) html += '<span class="loot-chip">' + D.resIcons[r] + ' ' + D.resNames[r] + ' +' + loot[r] + '</span>';
      });
    }
    return html;
  }

  function finishBattleUI() {
    var fin = C.finishBattle(state, battle.b);
    battle.fin = fin;
    if (fin.outcome === 'won') rabbitFx.dissolve = 1;
    saveState(); renderHud();
    $('#battle-actions').hidden = true;
    $('#battle-result').hidden = false;
    $('#intent').hidden = true;
    if (fin.outcome === 'won') {
      $('#result-title').textContent = fin.firstWin ? '🎉 첫 사냥 성공!' : '🎉 사냥 성공!';
      $('#result-loot').innerHTML = lootHtml(fin.loot);
      // v3: 처치 수 숫자 없이 — 호칭 단어와 몸 상태 말만
      var tt = C.titleOf(state);
      var mx = C.maxHpOf(state);
      $('#result-sub').textContent = (tt.word ? '호칭 ' + tt.word + ' · ' : '') + '몸 상태 ' + C.hpMood(state.hp, mx).word +
        (state.hp < mx ? ' · 모닥불을 탭해 쉬면 회복' : '');
      if (fin.titleUp) showTitleBanner(fin.titleUp.word, fin.titleUp.unlockNote || (fin.unlockedBoar ? '깊은 숲길이 열렸습니다!' : ''));
    } else if (fin.outcome === 'fled') {
      $('#result-title').textContent = '🏃 도망쳤다';
      $('#result-loot').innerHTML = '';
      $('#result-sub').textContent = C.enemyData(battle.b.kind).name + '이(가) 어디론가 사라졌다. 숨을 고르자.';
    } else {
      // v1: HP 0 = 게임 오버가 아니라 탈진(기어가기)
      $('#result-title').textContent = '😮‍💨 탈진 — 기어가기';
      $('#result-loot').innerHTML = '';
      $('#result-sub').textContent = '게임 오버는 아니다. 물·열매·육포를 먹거나 샘물·열매를 채집해 일어나자. (채집 2배 느림 · 들토끼를 만나면 죽은 척)';
    }
  }

  function closeBattle() {
    if (!battle.active) return;
    battle.active = false; battle.busy = false; battle.b = null;
    $('#battle').hidden = true;
    app.classList.remove('in-battle');
    camGoal = camHome; camRate = 4.5;
    showRabbit(false);
    nodes.forEach(function (n) { n.enabled = true; });
    renderHud();
  }

  // ───────────────────────── 불이 꺼졌을 때 ─────────────────────────
  function onFireOut() {
    toast('💨 불이 꺼졌다! 채집으로 새 불꽃을 찾아오자 (속도 1.8배 느림)', 2800);
    renderHud();
    if (battle.active) addLog('system', '모닥불이 꺼져 버렸다…');
  }

  // v3: 지금 있는 거점의 사람 위치 (3D)
  function charPosV(h) {
    var cp = state.camp === 'outpost' ? OUTPOST_CHAR_POS : CHAR_POS;
    return new THREE.Vector3(cp.x, h, cp.z);
  }

  // ───────────────────────── v1: 회복 포션 먹기 · 탈진 조우(죽은 척) ─────────────────────────
  function doEat(what) {
    if (battle.active) return;
    $('#playdead').hidden = true;
    var r = C.eatFood(state, what);
    if (!r.ok) {
      if (r.reason === 'full') toast('❤️ 체력이 이미 가득하다');
      else if (r.reason === 'none') toast('🎒 그 음식이 없다');
      return;
    }
    floatingText(charPosV(1.5), '기운 회복');
    toast(D.resIcons[r.what] + ' ' + D.resNames[r.what] + ' — 기운이 올라온다' + (r.recovered ? ' · 탈진에서 일어났다!' : ''), 2100);
    saveState(); renderHud();
  }

  function doBattleEat() {
    if (!battle.active || battle.busy || battle.b.phase !== 'choose') return;
    var r = C.battleEat(state, battle.b);
    if (!r.ok) {
      if (r.reason === 'none') toast('🍖 먹을 것이 없다 — 샘물·열매를 채집하거나 육포를 말리자');
      else if (r.reason === 'full') toast('❤️ 체력이 이미 가득하다');
      return;
    }
    battle.busy = true;
    setActsEnabled(false);
    playEvents(r.events).then(function () {
      battle.busy = false;
      saveState(); renderHud();
      renderBattle();
      setActsEnabled(true);
    });
  }

  function renderEncounter() {
    var best = C.bestFood(state);
    $('#encounter-title').textContent = '🐇 들토끼가 다가온다…';
    var pctLost = Math.min(state.fire, C.fireDecayPerSec(state) * D.crawl.playDeadSec);
    $('#encounter-text').innerHTML = state.crawling
      ? '탈진한 몸으로는 싸울 수 없다. 숨을 참고 <b>죽은 척</b>하면 지나갈지도 모른다.<br><small>죽은 척하는 동안 ' + D.crawl.playDeadSec + '초가 흐르고 불씨도 그만큼 줄어든다.</small>'
      : '들토끼와 마주쳤다.';
    $('#btn-playdead').hidden = !state.crawling;
    $('#playdead-sub').textContent = '숨을 참는다 · 약 ' + D.crawl.playDeadSec + '초 · 불씨 −' + Math.round(pctLost) + '%';
    var eatBtn = $('#btn-encounter-eat');
    eatBtn.hidden = !best;
    if (best) {
      var howMuch = best === 'jerky' ? '기운을 크게 회복' : (best === 'berry' ? '기운을 꽤 회복' : '기운을 조금 회복');
      eatBtn.innerHTML = D.resIcons[best] + ' ' + (best === 'water' ? '마시고' : '먹고') + ' 일어서기<small>' + D.resNames[best] + ' · ' + howMuch + ' (보유 ' + state.res[best] + ') — 바로 전투</small>';
    }
  }
  function openEncounter() {
    if (battle.active) return;
    renderEncounter();
    openModal('#modal-encounter');
  }
  function closeEncounter() { closeModal('#modal-encounter'); }

  function doPlayDead() {
    closeEncounter();
    var r = C.playDead(state);
    var pd = $('#playdead');
    $('#playdead-txt').textContent = '숨을 참고 죽은 척한다… (' + r.sec + '초)';
    pd.hidden = false;
    setTimeout(function () { pd.hidden = true; }, 1300);
    if (r.fireOut) {
      toast('숨을 참고 죽은 척했다… 들토끼가 지나갔다 (−' + r.sec + '초) · 💨 불이 꺼졌다!', 3000);
    } else {
      toast('숨을 참고 죽은 척했다… 들토끼가 지나갔다 (−' + r.sec + '초 · 불씨 −' + Math.round(r.fireLost) + '%)', 2800);
    }
    saveState(); renderHud();
  }

  function doEncounterEat() {
    closeEncounter();
    var r = C.eatFood(state);
    if (!r.ok) { toast('먹을 것이 없다'); return; }
    floatingText(charPosV(1.2), '기운 회복');
    toast(D.resIcons[r.what] + ' ' + D.resNames[r.what] + '을(를) 먹었다 — 기운이 돌아온다! 다시 싸운다', 1900);
    saveState(); renderHud();
    startHunt();
  }

  // ───────────────────────── 입력 ─────────────────────────
  var raycaster = new THREE.Raycaster();
  var ndc = new THREE.Vector2();
  canvas.addEventListener('pointerdown', function (ev) {
    if (battle.active || anyModalOpen()) return;
    var rect = canvas.getBoundingClientRect();
    ndc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    var targets = hitMeshes.concat(opening.active ? [burnHit] : []);
    var hits = raycaster.intersectObjects(targets, false);
    if (!hits.length) return;
    var obj = hits[0].object;
    var kind = obj.userData.kind;
    if (kind === 'node') {
      var n = obj.userData.node;
      if (!n.enabled) return;
      if (n.present) startGather(n);
      else toast('🌱 아직 자라는 중이다');
    } else if (kind === 'fire') {
      if (opening.active) {
        if (opening.phase === 'light') lightFireAction();
        else if (opening.phase === 'ember') toast('먼저 타는 나무 곁에서 첫 불씨를 얻자');
      } else if (state.opened) {
        // v3: 전진 거점에 있을 때 본 거점 모닥불을 탭하면 본 거점으로 돌아간다
        if (C.outpostBuilt(state) && state.camp === 'outpost') campTravel();
        else openFireModal();
      }
    } else if (kind === 'outpost') {
      // v3: 전진 거점 — 본 거점에 있으면 그곳으로 이동, 그곳에 있으면 모닥불을 연다
      if (C.outpostBuilt(state) && !opening.active) {
        if (state.camp === 'outpost') openFireModal();
        else campTravel();
      }
    } else if (kind === 'burn') {
      if (opening.active && opening.phase === 'ember') collectEmberAction();
      else if (opening.active && opening.phase === 'storm') toast('⚡ 번개가 내리치고 있다!');
    }
  });

  $('#btn-help').addEventListener('click', function () { if (!battle.active) openModal('#modal-help'); });
  $('#btn-reset').addEventListener('click', function () { if (!battle.active) openModal('#modal-reset'); });
  // v3: 종족 바꾸기 (상단 단추 · 종족 고르기 오버레이 · 종족 시트)
  $('#btn-tribe').addEventListener('click', function () {
    if (battle.active) return;
    if (!state.tribe) { showTribeSelect(); return; }
    buildTribeLists();
    openModal('#modal-tribe');
  });
  ['#tribe-list-first', '#tribe-list-sheet'].forEach(function (sel) {
    var box = $(sel);
    if (!box) return;
    box.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('button[data-tribe]') : null;
      if (t) chooseTribe(t.getAttribute('data-tribe'));
    });
  });
  // v3: 사냥터 고르기 · 거점 이동 표지
  $('#hunt-rabbit').addEventListener('click', function () { closeModal('#modal-hunt'); startHunt('rabbit'); });
  $('#hunt-boar').addEventListener('click', function () { if (!C.boarUnlocked(state)) return; closeModal('#modal-hunt'); startHunt('boar'); });
  var campTagEl = document.getElementById('camp-tag');
  if (campTagEl) campTagEl.addEventListener('click', function () { campTravel(); });
  // v3: 종족 의복 · 확장 가방 · 전진 거점 제작
  $('#btn-clothing-now').addEventListener('click', doClothing);
  $('#btn-bigbag-now').addEventListener('click', doBigBag);
  $('#btn-outpost-now').addEventListener('click', doOutpost);
  $('#btn-craft').addEventListener('click', openCraft);
  $('#btn-hunt').addEventListener('click', function () { startHunt(); });
  $('#btn-craft-now').addEventListener('click', doCraft);
  $('#btn-repair-now').addEventListener('click', doRepair);
  $('#btn-dry-now').addEventListener('click', doDrywood);
  $('#btn-resin-now').addEventListener('click', doResin);
  $('#btn-add-wood').addEventListener('click', function () { doAddWood(); });
  $('#btn-add-wood-wood').addEventListener('click', function () { doAddWood('wood'); });
  $('#btn-add-wood-dry').addEventListener('click', function () { doAddWood('drywood'); });
  $('#btn-add-wood-resin').addEventListener('click', function () { doAddWood('resinwood'); });
  Array.prototype.forEach.call(document.querySelectorAll('.craft-tab'), function (b) {
    b.addEventListener('click', function () { showCraftTab(b.getAttribute('data-tab')); });
  });
  var stashListEl = $('#stash-list');
  if (stashListEl) {
    stashListEl.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('button[data-stash-put],button[data-stash-take]') : null;
      if (!t || t.disabled) return;
      if (t.hasAttribute('data-stash-put')) doStashPut(t.getAttribute('data-stash-put'));
      else doStashTake(t.getAttribute('data-stash-take'));
    });
  }
  $('#btn-relight').addEventListener('click', doRelight);
  $('#btn-jerky-fire').addEventListener('click', doJerky);
  $('#btn-jerky-now').addEventListener('click', doJerky);
  $('#btn-rest').addEventListener('click', doRest);
  $('#act-attack').addEventListener('click', function () { act('attack'); });
  $('#act-defend').addEventListener('click', function () { act('defend'); });
  $('#act-eat').addEventListener('click', doBattleEat);
  $('#act-flee').addEventListener('click', function () { act('flee'); });
  $('#btn-battle-close').addEventListener('click', closeBattle);
  $('#btn-playdead').addEventListener('click', doPlayDead);
  $('#btn-encounter-eat').addEventListener('click', doEncounterEat);
  ['jerky', 'berry', 'water'].forEach(function (f) {
    $('#eat-' + f).addEventListener('click', function () { doEat(f); });
  });
  $('#btn-reset-yes').addEventListener('click', function () {
    closeAllModals();
    closeEncounter();
    $('#playdead').hidden = true;
    if (battle.active) closeBattle();
    C.storageKeyList().forEach(function (k) { store.remove(k); });
    store.remove('tp.mission.woodGiven'); woodGiven = false;
    lastSaved = {};
    state = C.newState();
    gatherState = null; $('#gather').hidden = true;
    nodes.forEach(function (n) { n.present = true; n.respawnAt = 0; n.vis = 0; });
    fireVis = 0; fireBurst = 0; burnAmt = 0;
    if (charAxe) charAxe.visible = false;
    showCraftTab('weapon');
    applyWeatherClass(state.weather);
    renderHud();
    // v3: 초기화 뒤에는 종족 고르기부터 다시
    opening.active = false; opening.phase = 'none';
    removeOpeningTag();
    burnTree.visible = true; burnFlames.visible = false; burnGoal = 0;
    showTribeSelect();
    if (window.parent && window.parent !== window) { /* 미니앱에서는 state 자동 저장 */ }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { saveState(); hiddenAt = Date.now(); }
    else if (hiddenAt) {
      C.applyOfflineDecay(state, (Date.now() - hiddenAt) / 1000);
      hiddenAt = 0;
      renderHud();
    }
  });
  var hiddenAt = 0;

  // ───────────────────────── 매 프레임 ─────────────────────────
  function updateTagPositions() {
    var minY = bandTop + 52, maxY = bandBottom - 4;
    var Wp = stageEl.clientWidth || window.innerWidth;
    var items = [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.tagOff) continue;
      var p = projectToStage(n.anchor);
      items.push({ el: n.tag, x: Math.max(26, Math.min(Wp - 26, p.x)), y: Math.max(minY, Math.min(maxY, p.y)) });
    }
    // v1: 말풍선 겹침 방지 — 위에서부터 46px 이상 떨어뜨린다
    items.sort(function (a, b) { return a.y - b.y; });
    var placed = [];
    for (var k = 0; k < items.length; k++) {
      var it = items[k];
      var y = it.y, guard = 0, moved = true;
      while (moved && guard++ < 10) {
        moved = false;
        for (var q = 0; q < placed.length; q++) {
          if (Math.abs(placed[q].x - it.x) < 46 && Math.abs(placed[q].y - y) < 46) { y = placed[q].y + 46; moved = true; }
        }
      }
      if (y > maxY) {
        y = it.y; var g2 = 0, up = true;
        while (up && g2++ < 10) {
          up = false;
          for (var q2 = 0; q2 < placed.length; q2++) {
            if (Math.abs(placed[q2].x - it.x) < 46 && Math.abs(placed[q2].y - y) < 46) { y = placed[q2].y - 46; up = true; }
          }
        }
      }
      it.y = Math.max(minY, Math.min(maxY, y));
      placed.push(it);
      it.el.style.transform = 'translate(' + it.x.toFixed(1) + 'px,' + it.y.toFixed(1) + 'px) translate(-50%,-100%)';
    }
    if (openingTag) {
      var a = openingTagKind === 'ember'
        ? new THREE.Vector3(BURN_POS.x, 1.15, BURN_POS.z + 0.55)
        : new THREE.Vector3(FIRE_POS.x, 1.0, FIRE_POS.z + 0.1);
      var p2 = projectToStage(a);
      var py2 = Math.max(minY, Math.min(maxY, p2.y));
      openingTag.style.transform = 'translate(' + p2.x.toFixed(1) + 'px,' + py2.toFixed(1) + 'px) translate(-50%,-100%)';
    }
    // v3: 거점 이동 표지 (전진 거점 ↔ 본 거점)
    if (campTag) {
      var campVis = C.outpostBuilt(state) && !battle.active && !opening.active;
      if (campTagOff !== !campVis) { campTagOff = !campVis; campTag.classList.toggle('off', !campVis); }
      if (campVis) {
        var atOutTag = state.camp === 'outpost';
        var v = atOutTag ? new THREE.Vector3(FIRE_POS.x, 1.25, FIRE_POS.z) : new THREE.Vector3(OUTPOST_POS.x, 0.9, OUTPOST_POS.z);
        var pc = projectToStage(v);
        campTag.style.transform = 'translate(' + Math.max(44, Math.min(Wp - 44, pc.x)).toFixed(1) + 'px,' + Math.max(minY, Math.min(maxY, pc.y)).toFixed(1) + 'px) translate(-50%,-100%)';
        var ct = $('#camp-tag-text');
        if (ct) ct.textContent = atOutTag ? '본 거점으로' : '전진 거점';
        var ci = campTag.querySelector('.ci');
        if (ci) ci.textContent = atOutTag ? '🏕️' : '⛺';
      }
    }
  }

  var lastT = performance.now(), fireUiAcc = 1, tmpV = new THREE.Vector3();

  function tick(now) {
    requestAnimationFrame(tick);
    var dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    var t = now / 1000;

    // 1) 불씨는 언제나 줄어든다 (채집·전투·모달 중에도) + v2: 날씨·낮밤 순환
    if (state.opened) {
      var r = C.tickFire(state, dt);
      if (r.out) onFireOut();
    }
    if (C.tickWeather(state, dt)) {
      saveState();
      toast(C.weatherOf(state).label + ' — ' + weatherHint(), 2200);
    }
    fireUiAcc += dt;
    if (fireUiAcc >= 0.25) {
      fireUiAcc = 0;
      renderHud();   // 불씨 경고/다음 할 일 안내도 함께 갱신
    }

    // 2) 카메라
    var ck = 1 - Math.exp(-dt * camRate);
    camCur.pos.lerp(camGoal.pos, ck);
    camCur.look.lerp(camGoal.look, ck);
    camera.position.copy(camCur.pos);
    camera.lookAt(camCur.look);

    // 3) 모닥불 불빛·불꽃 (v1: 100% 이상 비축분은 불꽃 크기를 더 키우지 않고 밝기 유지)
    var target = state.opened ? Math.min(1, state.fire / D.fire.max) : 0;
    fireVis += (target - fireVis) * (1 - Math.exp(-dt * 2.6));
    var k = fireVis;
    flameGroup.visible = k > 0.02;
    var flick = 1 + 0.10 * Math.sin(t * 9.3) + 0.06 * Math.sin(t * 17.1 + 1.3) + 0.04 * Math.sin(t * 29.7);
    var burst = fireBurst > 0 ? 1 + fireBurst * 0.9 : 1;
    var fs = (0.5 + 0.62 * k) * flick * burst;
    flameGroup.scale.set(fs * (0.94 + 0.06 * Math.sin(t * 13.3)), fs, fs * (0.94 + 0.06 * Math.cos(t * 11.7)));
    flameGroup.rotation.y = t * 0.7;
    flameGroup.position.x = Math.sin(t * 6.3) * 0.03;
    fireLight.intensity = (30 * k + 4 * k * flick) * burst;
    fireLight.position.set(Math.sin(t * 7) * 0.05, 0.85 + 0.05 * Math.sin(t * 11), 0.02 + Math.cos(t * 6) * 0.03);
    glowMat.opacity = k > 0.01 ? 0.14 + 0.46 * k : 0;
    glow.scale.setScalar((0.6 + 0.6 * k) * (1 + 0.03 * Math.sin(t * 5)));
    glow.visible = k > 0.01;
    coalsMat.color.setHex(k > 0.05 ? 0xff6a1f : 0x5a2a16);
    if (fireBurst > 0) fireBurst = Math.max(0, fireBurst - dt * 1.6);

    // 환경광: 불이 약할수록(또는 꺼지면) 어두워진다
    var env = state.opened ? (0.38 + 0.62 * Math.min(1, k * 1.25)) : 0.6;
    hemi.intensity = hemiBase * env;
    moon.intensity = moonBase * env;
    sun.intensity = sunBase * env;

    // 불티
    updateParticleSet(fireSparks, tmpV.set(FIRE_POS.x, 0.35, FIRE_POS.z), 1.7, t, dt, k, 0.55);

    // 4) 타는 나무(첫 장면)
    burnAmt += (burnGoal - burnAmt) * (1 - Math.exp(-dt * 1.8));
    if (burnAmt > 0.02) {
      burnFlames.visible = true;
      for (var bi = 0; bi < burnFlameParts.length; bi++) {
        var fm = burnFlameParts[bi];
        var ph = fm.userData.ph;
        var sc = burnAmt * (1 + 0.16 * Math.sin(t * (8 + (bi % 3)) + ph) + 0.08 * Math.sin(t * 19 + ph * 2));
        fm.scale.set(sc * (0.92 + 0.08 * Math.sin(t * 11 + ph)), sc, sc * (0.92 + 0.08 * Math.cos(t * 9 + ph)));
        fm.position.x = fm.userData.bx + Math.sin(t * 5 + ph) * 0.03;
        fm.rotation.y = t * 0.6 + ph;
      }
      burnLight.intensity = 46 * burnAmt * (0.9 + 0.1 * Math.sin(t * 12));
    } else {
      burnFlames.visible = false;
      burnLight.intensity = 0;
    }
    var burnSmokeRate = opening.active ? (opening.phase === 'light' ? 0.25 : 1) : (opening.phase === 'done' || state.opened ? 0.0 : 0);
    if (!state.opened && opening.phase === 'storm') burnSmokeRate = 0;
    updateParticleSet(burnSparks, tmpV.set(BURN_POS.x, 1.7, BURN_POS.z), 2.6, t, dt, burnAmt * 1.2, 0.9);
    updateParticleSet(burnSmoke, tmpV.set(BURN_POS.x, 2.8, BURN_POS.z), 4.6, t, dt, burnSmokeRate, 1.5);

    // 5) 사람·토끼 연출
    var moodNow = C.hpMood(state.hp, C.maxHpOf(state));
    // v3: 지금 있는 거점에 따라 사람 자리가 바뀐다 + 전진 거점 보이기
    var atOutpost = state.camp === 'outpost';
    var cpNow = atOutpost ? OUTPOST_CHAR_POS : CHAR_POS;
    charGroup.position.x = cpNow.x; charGroup.position.z = cpNow.z;
    outpostGroup.visible = C.outpostBuilt(state);
    if (outpostGroup.visible) {
      var outK = state.opened ? (atOutpost ? Math.min(1, state.fire / D.fire.max) : Math.min(1, state.fire / D.fire.max) * 0.42) : 0;
      var flickO = 1 + 0.10 * Math.sin(t * 8.7) + 0.05 * Math.sin(t * 15.3 + 0.7);
      outpostFlame.visible = outK > 0.02;
      if (outpostFlame.visible) outpostFlame.scale.setScalar((0.55 + 0.7 * outK) * flickO);
    }
    if (state.crawling) {
      // v1: 탈진(기어가기) — 엎드린 낮은 자세
      charGroup.position.y = 0.16 + Math.sin(t * 3.6) * 0.025;
      charGroup.rotation.z = -1.22 + Math.sin(t * 3.6) * 0.05;
      charGroup.rotation.x = 0;
      charGroup.scale.y = 1.12;
    } else {
      // v2: 다칠수록(지침→숨 참→위태로움) 자세가 굽고 내려앉는다
      charGroup.position.y = Math.sin(t * 1.9) * 0.012 - moodNow.hunch * 0.05;
      charGroup.rotation.x = moodNow.hunch * 0.26;
      charGroup.scale.y = 1.12 * (1 - moodNow.hunch * 0.05);
      if (charFx.hit > 0) {
        charGroup.rotation.z = Math.sin(t * 50) * 0.08 * charFx.hit;
        charFx.hit = Math.max(0, charFx.hit - dt * 2.5);
      } else charGroup.rotation.z = Math.sin(t * 2.0) * 0.035 * moodNow.hunch;
    }

    if (rabbit.visible) {
      if (rabbitFx.dissolve > 0) {
        rabbitFx.dissolve = Math.max(0, rabbitFx.dissolve - dt * 2.2);
        var ds = RABBIT_SCALE * rabbitFx.dissolve;
        rabbit.scale.setScalar(Math.max(0.01, ds));
        rabbit.position.y = (1 - rabbitFx.dissolve) * 0.5;
        if (rabbitFx.dissolve <= 0) rabbit.visible = false;
      } else {
        rabbit.position.y = Math.abs(Math.sin(t * 5.2)) * 0.07;
        if (rabbitFx.hit > 0) {
          rabbitFx.hit = Math.max(0, rabbitFx.hit - dt * 2.8);
          rabbit.rotation.z = Math.sin(t * 55) * 0.22 * rabbitFx.hit;
          rabbit.position.x = RABBIT_POS.x + Math.sin(t * 70) * 0.05 * rabbitFx.hit;
        } else { rabbit.rotation.z = 0; rabbit.position.x = RABBIT_POS.x; }
      }
    }

    // 6) 노드(자라는 중 · 사라지는 중 · 흔들림)
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (!n.present && now >= n.respawnAt && n.enabled) {
        n.present = true; n.respawnAt = 0;
        if (state.opened && opening.phase === 'done') { /* 회복은 조용히 */ }
      }
      var tgt = (n.enabled && n.present) ? 1 : 0;
      n.vis += (tgt - n.vis) * (1 - Math.exp(-dt * 9));
      var sxz = n.scale * (0.5 + 0.5 * n.vis);
      var sy = n.scale * (0.12 + 0.88 * n.vis);
      n.group.scale.set(sxz, sy, sxz);
      var shaking = gatherState && gatherState.node === n;
      n.group.rotation.z = shaking ? Math.sin(now * 0.045) * 0.055 : 0;
      n.group.rotation.x = shaking ? Math.sin(now * 0.036 + 1) * 0.03 : 0;
      var avail = n.enabled && n.present;
      if (n.tagOff !== !avail) { n.tagOff = !avail; n.tag.classList.toggle('off', !avail); }
    }

    // 7) 채집 게이지
    if (gatherState) {
      var gp = Math.min(1, (now - gatherState.t0) / gatherState.dur);
      $('#gather-fill').style.width = (gp * 100).toFixed(1) + '%';
      if (gp >= 1) completeGather();
    }

    updateTagPositions();
    renderer.render(scene, camera);
  }

  // ───────────────────────── 시작 ─────────────────────────
  if (charAxe) charAxe.visible = state.axeEquipped;
  if (!state.tribe) {
    // v3: 첫 실행 — 종족을 고르면 거점이 열린다 (고르기 전까지는 첫 장면을 시작하지 않는다)
    burnTree.visible = true; burnFlames.visible = false; burnGoal = 0; burnAmt = 0;
    opening.phase = 'none'; opening.active = false;
    showTribeSelect();
  } else if (state.opened) {
    camCur.pos.copy(camHome.pos); camCur.look.copy(camHome.look);
    camGoal = camHome; camRate = 4;
    fireVis = Math.min(1, state.fire / D.fire.max);
    burnTree.visible = true; burnFlames.visible = false; burnGoal = 0; burnAmt = 0;
    opening.phase = 'done'; opening.active = false;
    app.classList.remove('opening');
  } else {
    burnTree.visible = true;
    beginOpening();
  }
  renderHud();
  requestAnimationFrame(tick);

  // 테스트용 손잡이 (화면에는 보이지 않음)
  window.__TP = {
    renderer: '3d',
    getState: function () { return state; },
    nodes: nodes, startGather: startGather, startHunt: startHunt, act: act,
    camera: camera, openFireModal: openFireModal, openCraft: openCraft,
    fireHit: fireHit, burnHit: burnHit,
    openEncounter: openEncounter, doPlayDead: doPlayDead, doEncounterEat: doEncounterEat,
    doEat: doEat, doBattleEat: doBattleEat, doJerky: doJerky, doRelight: doRelight,
    doAddWood: doAddWood, renderHud: renderHud, saveState: saveState,
    showCraftTab: showCraftTab, doRepair: doRepair, doDrywood: doDrywood, doResin: doResin,
    doStashPut: doStashPut, doStashTake: doStashTake,
    setWeather: function (id) { var ok = C.setWeather(state, id); renderHud(); saveState(); return ok; },
    getMood: function () { return C.hpMood(state.hp, C.maxHpOf(state)); },
    getBattle: function () { return battle; }, getGather: function () { return gatherState; },
    // v3
    chooseTribe: chooseTribe, showTribeSelect: showTribeSelect, openHuntModal: openHuntModal,
    campTravel: campTravel, doClothing: doClothing, doBigBag: doBigBag, doOutpost: doOutpost,
    outpostHit: outpostHit, outpostGroup: outpostGroup, charGroup: charGroup
  };
})();
