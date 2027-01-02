/*
 * 프라이멀 어스 — 첫 조각(v0) 화면·3D 연결.
 *   · 규칙(수치·상태 변화)은 전부 core.js(TPCore)에 있고, 이 파일은 Three.js 무대와 DOM UI를 붙인다.
 *   · v4까지: 모델은 전부 코드로 만든 로우폴리 도형 + 캔버스 절차적 텍스처.
 *   · v5: assets/models/*.glb(Kenney CC0) · assets/textures/*.jpg(ambientCG CC0)를 로컬에서 불러와
 *         자연물·소품·지면 질감을 바꾸고, 로드 전·실패 시에는 v4 절차적 모델로 자동 폴백한다.
 *   · v6: 로우폴리 flatShading 을 걷어내고 부드러운 노멀 + PBR(색·노멀·거칠기)로 실사 톤을 통일한다.
 *         잎·풀·이끼·천·가죽·털·피부·물결은 캔버스 절차적 PBR, 껍질·바위는 ambientCG. 소품 팔레트는 재염색.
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
  // v14: 지구 시계 — 진입(재진입 포함) 때 기기 실제 시각·날짜(KST)로 맞춘다. 검수용 강제 계절/날씨(seasonForce·weatherForce)가 있으면 그대로 둔다.
  (function syncRealClock() {
    try {
      C.syncClock(state, Date.now());
      if (!state.seasonForce) state.season = C.seasonForDate(C.climateOf(state), state.gameDay);
    } catch (e) {}
  })();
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
  var toastTimer = 0, toastSeq = 0;
  function toast(text, ms) {
    var el = $('#toast');
    toastSeq++;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 1900);
  }
  function openModal(sel) {
    $(sel).hidden = false;
    if (sel === '#modal-craft') { app.classList.add('drawer-open'); try { renderDrawerInv(); } catch (e) {} }
  }
  function closeModal(sel) {
    $(sel).hidden = true;
    if (sel === '#modal-craft') app.classList.remove('drawer-open');
  }
  function anyModalOpen() {
    return !$('#modal-craft').hidden || !$('#modal-help').hidden || !$('#modal-reset').hidden || !$('#modal-fire').hidden || !$('#modal-tribe').hidden;
  }
  function closeAllModals() {
    ['#modal-craft', '#modal-help', '#modal-reset', '#modal-fire', '#modal-tribe'].forEach(closeModal);
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (el) {
    el.addEventListener('click', function () {
      var m = el.closest('.modal');
      if (m) { if (m.id === 'modal-craft') closeModal('#modal-craft'); else m.hidden = true; }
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
  var WX_KEYS = ['day', 'dusk', 'night', 'rain', 'dawn'];
  var CLIMATE_KEYS = ['meadow', 'wetland', 'desert', 'snow'];
  var SEASON_KEYS = ['spring', 'summer', 'autumn', 'winter'];
  function applyClimateClass(id) {
    CLIMATE_KEYS.forEach(function (k) { app.classList.toggle('cl-' + k, k === id); });
  }
  function applySeasonClass(id) {
    SEASON_KEYS.forEach(function (k) { app.classList.toggle('se-' + k, k === id); });
  }
  function staminaPips(n, max) {
    var s = '';
    for (var i = 0; i < max; i++) s += '<i class="' + (i < n ? 'on' : '') + '"></i>';
    return s;
  }
  function applyWeatherClass(id) {
    WX_KEYS.forEach(function (k) { app.classList.toggle('wx-' + k, k === id); });
  }
  function weatherHint() {
    // v12: 불을 다그치기보다 돌보는 어조 — 날씨 배율 정보는 그대로 '더 빨리/천천히 탄다'로 전한다
    var w = C.weatherOf(state);
    if (w.id === 'dawn') return '여명 — 안개가 깔리고 불씨가 조금 빨리 탄다';
    if (w.id === 'dusk') return '바람이 분다 — 불씨가 조금 빨리 탄다';
    if (w.id === 'night') {
      if (state.climate === 'desert') return '한파 — 불씨가 빨리 탄다';
      if (state.climate === 'snow') return '혹한 — 불씨가 빨리 탄다';
      if (state.climate === 'wetland') return '습한 냉기 — 불씨가 조금 빨리 탄다';
      return '추위 — 불씨가 빨리 탄다';
    }
    if (w.id === 'rain') {
      if (state.climate === 'desert') return '모래바람 — 불씨가 빨리 탄다';
      if (state.climate === 'snow') return '눈보라 — 불씨가 빨리 탄다';
      if (state.climate === 'wetland') return '폭우 — 물이 불어난다 · 불씨가 빨리 탄다';
      return '비 — 불씨가 빨리 탄다 · 샘물 채집이 빠르다';
    }
    if (state.climate === 'desert') return '폭염 — 물 관리가 중요하다';
    if (state.climate === 'wetland') return '무더위 — 덥고 습하다';
    if (state.climate === 'snow') return '눈부심 — 불씨가 조금 빨리 탄다';
    return '불씨가 천천히 탄다';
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
      // v12: 불씨가 넉넉하면 기존 시간 자리에 짧게 안정감을 주는 한 마디를 붙인다
      $('#fire-time').textContent = '약 ' + fmtTime(C.fireRemainingSec(state)) + ' 남음' + (f >= D.fire.steadyAt ? ' · 넉넉' : '');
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
      else lineF = C.available(state, 'wood') > 0 ? '모닥불을 탭해 장작 넣어 주기 (최대 200% 비축)' : '잔가지를 모아 모닥불에 장작을 넣어 주자';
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
    ['wood', 'stone', 'fiber', 'meat', 'hide', 'berry', 'water', 'jerky', 'drywood', 'resinwood', 'fat'].forEach(function (r) {
      var el = $('#res-' + r); if (el) el.textContent = String(state.res[r] || 0);
    });
    ['drywood', 'resinwood', 'fat'].forEach(function (r) {
      var chip = $('#chip-' + r);
      if (chip) chip.hidden = !((state.res[r] || 0) > 0 || ((state.stash && state.stash[r]) || 0) > 0);
    });
    // v2: 날씨 뱃지 · 화면 톤 (낮·해 질 녘·밤·비)
    var wx = C.weatherOf(state);
    // v15(F-07): 날씨 배지 = 실제 날씨 결(맑음·비·눈보라·모래바람), 밤/낮 배지는 아래 dnEl 이 따로 맡는다
    (function () {
      var el = $('#badge-weather'); if (!el) return;
      var en = C.envOf ? C.envOf(state) : null;
      var clW = state.climate || 'meadow';
      var t;
      if (en && en.rainy) t = clW === 'snow' ? '🌨️ 눈보라' : (clW === 'desert' ? '🌪️ 모래바람' : '🌧️ 비');
      else t = (en && en.phase === 'night') ? '🌙 맑음' : '🌤️ 맑음';
      el.textContent = t;
    })();
    var dnEl = $('#badge-daynight');
    if (dnEl) {
      var phNow = C.phaseFor ? C.phaseFor(state) : state.weather;
      var DN = { day: '☀️ 낮', dawn: '🌅 여명', dusk: '🌆 해 질 녘', night: '🌙 밤' };
      dnEl.textContent = DN[phNow] || '☀️ 낮';
    }
    applyWeatherClass(wx.id);
    app.dataset.weather = wx.id;
    // v11: 지역(기후)·계절 — 뱃지·지역 단추·화면 클래스
    var clNow = C.climateOf(state), seaNow = C.seasonOf(state);
    applyClimateClass(clNow.id);
    applySeasonClass(seaNow.id);
    app.dataset.climate = clNow.id; app.dataset.season = seaNow.id;
    var regBadge = $('#region-badge');
    if (regBadge) regBadge.textContent = clNow.icon + ' ' + clNow.name + ' · ' + seaNow.icon + ' ' + seaNow.name;
    var regBtn = $('#btn-region');
    if (regBtn) {
      regBtn.textContent = clNow.icon;
      regBtn.setAttribute('aria-label', '지역 선택 — ' + clNow.name + ' · ' + seaNow.name);
      regBtn.classList.toggle('unlocked', C.regionCleared(state, clNow.id));
    }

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
      // v8: 세 종족 모두 사람 아이콘(체구만 다름) — 체격에 맞게 글자 크기만 다르게
      if (tBadge) tBadge.innerHTML = '<span class="tb-ico ti-' + tribe.id + '">' + tribe.icon + '</span> ' + tribe.name;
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
      if (tBtn) tBtn.innerHTML = '<span class="tb-ico ti-' + tribe.id + '">' + tribe.icon + '</span>';
    }

    var ns = C.nextStep(state);
    var nsText = ns.text, nsKey = ns.key;
    if (state.crawling) { nsKey = 'crawl'; }
    else if (m.key === 'fire' && ns.key !== 'fire') { nsText = m.line; nsKey = 'mission'; }
    else if (m.key === 'gather' && (ns.key === 'gather' || ns.key === 'craft')) { nsText = m.line; nsKey = 'mission'; }
    else if ((m.key === 'title' || m.key === 'boar' || m.key === 'outpost') && (ns.key === 'huntmore' || ns.key === 'boar' || ns.key === 'outpost')) { nsText = m.line; nsKey = 'mission'; }
    // v11: 기본 미션을 다 마치면 지역 토벌 목표로 이어진다 (상단 #goal 문구는 그대로)
    if (m.key === 'done') {
      var rgNow = C.regionGoal(state);
      if (!rgNow.cleared) {
        nsKey = 'mission';
        nsText = '🌍 ' + rgNow.name + ' 토벌 — 사냥터에서 들짐승을 사냥해 ' + rgNow.name + '을 지키자';
      } else {
        var nx0 = C.nextRegion(state);
        nsKey = 'done';
        nsText = nx0 ? ('🌍 ' + rgNow.name + ' 토벌 완료 — 상단 ' + clNow.icon + ' 지역에서 ' + D.climates.list[nx0].name + '으로 이동할 수 있다') : D.goalDone;
      }
    }
    $('#next-step-text').textContent = nsText;
    $('#next-step').setAttribute('data-step', nsKey);

    $('#craft-badge').hidden = !(C.canCraftAxe(state) || C.canRepairAxe(state) || C.canCraftClothing(state) || C.canCraftBigBag(state) || C.canBuildOutpost(state) || C.canCraftSpear(state) || C.canCraftPolished(state) || C.canCraftGrind(state));
    $('#craft-sub').textContent = '가방 · 제작';
    syncCharWeapon();
    if (charCloth) {
      var wornCloth = C.clothingOf(state);
      charCloth.visible = !!wornCloth;
      if (wornCloth) {
        charClothMat.color.setHex(wornCloth.tribe === 'giant' ? 0x7e5c3c : (wornCloth.tribe === 'dwarf' ? 0xb89a6e : 0xc7b28a));
        var cws = wornCloth.tribe === 'giant' ? 1.16 : 1.0;
        charCloth.scale.set(cws, cws, cws);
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
    var wetS = C.wetStage(state); var wetB = $('#badge-wet');
    if (wetB) { wetB.hidden = !wetS.word; if (wetS.word) { wetB.textContent = '💧 ' + wetS.word; badges++; } }
    var srow = $('#status-row');
    var wasHidden = srow.hidden;
    srow.hidden = badges === 0;
    if (wasHidden !== srow.hidden) hudBandChanged();

    renderFire();
    if (!$('#modal-craft').hidden) { renderCraft(); renderDrawerInv(); }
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
  // v15(F-08): 자원·채집 수량은 상단 HUD 에서 빼고 왼쪽 드로어 «가방(인벤토리)» 안에서만 보여 준다
  function renderDrawerInv() {
    var resEl = $('#di-res'); if (!resEl) return;
    var order = ['wood', 'stone', 'fiber', 'meat', 'hide', 'berry', 'water', 'jerky', 'fat', 'drywood', 'resinwood'];
    var html = '';
    order.forEach(function (r) {
      var n = state.res[r] || 0;
      html += '<span class="di-chip' + (n > 0 ? '' : ' zero') + '" data-res="' + r + '"><span class="ico">' + D.resIcons[r] + '</span><span class="nm">' + D.resNames[r] + '</span><b>' + n + '</b></span>';
    });
    resEl.innerHTML = html;
    var bagEl = $('#di-bag'); if (bagEl) bagEl.textContent = C.bagMood(state).word;
    var gearEl = $('#di-gear');
    if (gearEl) {
      var g = [];
      g.push('<span>🗡️ 돌창 <b>' + (state.spear === 'ready' ? '있음' : (state.spear === 'broken' ? '부러짐' : '없음')) + '</b></span>');
      g.push('<span>🪓 돌도끼 <b>' + (axeOwned() ? C.axeWord(state) : (state.axeEquipped ? '부러짐' : '없음')) + '</b></span>');
      var cl0 = C.clothingOf(state);
      g.push('<span>🧥 의복 <b>' + (cl0 ? cl0.name : '없음') + '</b></span>');
      if (C.outpostBuilt(state)) g.push('<span>⛺ 전진 거점 <b>있음</b></span>');
      var st = state.stash || {}, stN = 0;
      Object.keys(st).forEach(function (k) { stN += st[k] || 0; });
      g.push('<span>📦 보관함 <b>' + (stN > 0 ? '재료 있음' : '비어 있음') + '</b></span>');
      gearEl.innerHTML = g.join('');
    }
  }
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
    // v13: 돌창 · 간석기 도끼 · 갈돌
    renderSpearRecipe();
    renderPolishedRecipe();
    renderGrindRecipe();
  }

  // ───────────── v13: 돌창 · 간석기 도끼 · 갈돌 제작 ─────────────
  function renderSpearRecipe() {
    var sp = D.spear, stEl = $('#spear-state'), btn = $('#btn-spear-now');
    if (!stEl || !btn) return;
    var broken = state.spear === 'broken';
    var cost = broken ? sp.repair : sp.cost;
    var w = C.available(state, 'wood'), s = C.available(state, 'stone');
    var cw = $('#cost-spear-wood'), cs = $('#cost-spear-stone');
    cw.innerHTML = '🪵 잔가지 <b>' + w + '/' + cost.wood + '</b>'; cs.innerHTML = '🪨 돌 <b>' + s + '/' + cost.stone + '</b>';
    cw.classList.toggle('ok', w >= cost.wood); cs.classList.toggle('ok', s >= cost.stone);
    stEl.classList.remove('ok');
    if (state.spear === 'ready') {
      stEl.textContent = '한 자루 소지'; stEl.classList.add('ok');
      btn.disabled = true; btn.textContent = '소지 중 ✔ 돌창';
    } else if (C.canCraftSpear(state)) {
      stEl.textContent = broken ? '부러짐 — 손질 가능' : '제작 가능'; stEl.classList.add('ok');
      btn.disabled = false; btn.textContent = broken ? '🗡️ 손질해 다시 만들기' : '🗡️ 돌창 만들기';
    } else {
      stEl.textContent = broken ? '부러진 돌창' : '미제작';
      btn.disabled = true; btn.textContent = broken ? '🪨 돌 1 · 🪵 잔가지 1이 필요하다' : '🪵 잔가지 2 · 🪨 돌 2가 필요하다';
    }
  }
  function renderPolishedRecipe() {
    var pa = D.polishedAxe, stEl = $('#polished-state'), btn = $('#btn-polished-now');
    if (!stEl || !btn) return;
    var s = C.available(state, 'stone'), f = C.available(state, 'fiber');
    var cs = $('#cost-pol-stone'), cf = $('#cost-pol-fiber');
    cs.innerHTML = '🪨 돌 <b>' + s + '/' + pa.cost.stone + '</b>'; cf.innerHTML = '🌾 섬유 <b>' + f + '/' + pa.cost.fiber + '</b>';
    cs.classList.toggle('ok', s >= pa.cost.stone); cf.classList.toggle('ok', f >= pa.cost.fiber);
    var why = C.polishedReason(state);
    stEl.classList.remove('ok');
    if (why === null) {
      stEl.textContent = '갈아 다듬을 수 있다'; stEl.classList.add('ok');
      btn.disabled = false; btn.textContent = '🪓 간석기 도끼 만들기';
    } else if (why === 'owned') {
      stEl.textContent = '가지고 있음'; stEl.classList.add('ok');
      btn.disabled = true; btn.textContent = '완성 ✔ 간석기 도끼';
    } else if (why === 'no-axe') {
      stEl.textContent = '돌도끼 필요'; btn.disabled = true; btn.textContent = '돌도끼를 먼저 만들자';
    } else {
      stEl.textContent = '재료 부족'; btn.disabled = true; btn.textContent = '🪨 돌 3 · 🌾 섬유 1이 필요하다';
    }
  }
  function renderGrindRecipe() {
    var gr = D.grindstone, stEl = $('#grind-state'), btn = $('#btn-grind-now');
    if (!stEl || !btn) return;
    var s = C.available(state, 'stone'), w = C.available(state, 'wood');
    var cs = $('#cost-grind-stone'), cw = $('#cost-grind-wood');
    cs.innerHTML = '🪨 돌 <b>' + s + '/' + gr.cost.stone + '</b>'; cw.innerHTML = '🪵 잔가지 <b>' + w + '/' + gr.cost.wood + '</b>';
    cs.classList.toggle('ok', s >= gr.cost.stone); cw.classList.toggle('ok', w >= gr.cost.wood);
    var why = C.grindReason(state);
    stEl.classList.remove('ok');
    if (why === null) {
      stEl.textContent = '만들 수 있다'; stEl.classList.add('ok');
      btn.disabled = false; btn.textContent = '🪨 갈돌 만들기';
    } else if (why === 'owned') {
      stEl.textContent = '세워 둠'; stEl.classList.add('ok');
      btn.disabled = true; btn.textContent = '완성 ✔ 갈돌';
    } else {
      stEl.textContent = '재료 부족'; btn.disabled = true; btn.textContent = '🪨 돌 3 · 🪵 잔가지 2가 필요하다';
    }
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
    if (r.first) firstCraftScene('axe');
    else toast('🪓 돌도끼 완성! 이제 채집이 훨씬 빠르다', 2200);
  }
  // v13 A3: 첫 제작 '발명' 연출 — 처음 만든 도구일 때만 1.2초 느린 장면 + 한 줄 + 불티
  var firstCraft = { kind: null, t: 0, label: '' };
  var FIRST_CRAFT_LINE = {
    axe: ['사람이 처음으로 손도끼를 다듬었다', '돌을 깨고 갈아 — 이제 나무와 바위를 헤쳐 나간다'],
    spear: ['사람이 처음으로 돌을 긴 자루에 묶어 던졌다', '한 자루뿐 — 던지면 부러진다'],
    polished: ['거친 돌을 갈아 매끈한 날을 세웠다', '신석기의 손 — 더 단단하고 오래간다']
  };
  function firstCraftScene(kind) {
    var L = FIRST_CRAFT_LINE[kind] || FIRST_CRAFT_LINE.axe;
    closeModal('#modal-craft');   // 모달 뒤에 가리지 않게 장면을 보여 준다
    firstCraft.kind = kind; firstCraft.t = 1.25; firstCraft.label = L[0];
    showTitleBanner(L[0], L[1], '처음 만든 도구');
    burstFx(sparkFx, player.x, 1.0, player.z, 14, 1.8, 1.4);
    sfxPlay('ready');
  }
  function doSpear() {
    if (battle.active) return;
    var r = C.craftSpear(state);
    if (!r.ok) { toast(r.reason === 'owned' ? '🗡️ 돌창은 한 자루만 가진다' : '🪵 잔가지·🪨 돌이 더 필요하다'); return; }
    saveState(); renderHud(); renderCraft();
    if (r.first) firstCraftScene('spear');
    else toast(r.repaired ? '🗡️ 부러진 돌창을 손질해 다시 들었다 — 한 자루뿐' : '🗡️ 돌창 완성', 2200);
  }
  function doPolished() {
    if (battle.active) return;
    var r = C.craftPolished(state);
    if (!r.ok) {
      if (r.reason === 'owned') toast('🪓 이미 간석기 도끼를 쓰고 있다');
      else if (r.reason === 'no-axe') toast('🪓 돌도끼를 먼저 만들자');
      else toast('🪨 돌 3 · 🌾 섬유 1이 필요하다');
      return;
    }
    saveState(); renderHud(); renderCraft();
    if (r.first) firstCraftScene('polished');
    else toast('🪓 간석기 도끼 완성 — 더 매끈하고 오래간다', 2200);
  }
  function doGrind() {
    if (battle.active) return;
    var r = C.craftGrind(state);
    if (!r.ok) { toast(r.reason === 'owned' ? '🪨 갈돌이 이미 있다' : '🪨 돌 3 · 🪵 잔가지 2가 필요하다'); return; }
    saveState(); renderHud(); renderCraft();
    toast('🪨 갈돌 완성 — 육포를 말리면 지방이 두 조각 나온다', 2400);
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
  var STASH_NAMES = { wood: '🪵 잔가지', stone: '🪨 돌', fiber: '🌾 섬유', meat: '🥩 고기', hide: '🟫 가죽', drywood: '🪵 마른 장작', resinwood: '🔥 송진 장작', jerky: '🍖 육포', berry: '🍓 열매', water: '💧 물' };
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
      $('#fire-modal-time').textContent = '약 ' + fmtTime(C.fireRemainingSec(state)) + ' 남음 (최대 20분)' + (f >= D.fire.steadyAt ? ' · 불씨가 넉넉하다' : '') + (state.fuelGuardSec > 0 && C.weatherOf(state).wind ? ' · 비·바람 저항' : '');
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
      if (f >= overMax) sub = '최대 비축이다 (20분)';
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
      else if (r.reason === 'full') toast('🔥 장작이 가득 비축됐다 (최대 20분)');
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
    toast('🍖 육포 완성! (고기 1 → 육포 1 · 불씨 −' + D.jerky.fireCost + '%)' + (r.fat ? ' · 🧈 지방 +' + r.fat : ''), 2200);
    saveState(); renderHud();
    if (!$('#modal-craft').hidden) renderCraft();
    if (!$('#modal-fire').hidden) renderFireModal();
  }

  function doRest() {
    var r = C.restAtCampfire(state);
    if (r.reason === 'no-fire') { toast('💨 모닥불이 꺼져 있어 쉴 수 없다'); return; }
    if (!r.ok) { toast('🔥 이미 기운이 가득하다'); return; }
    toast(r.slowed ? '💤 젖은 몸으로 불 곁에 앉았다 — 몸이 마르며 기운이 조금씩 돌아온다' : '💤 모닥불 곁에서 쉬었다 — 체력·스태미나 회복!', 2000);
    saveState(); renderHud();
    closeModal('#modal-fire');
  }

  // ───────────────────────── v3: 종족 고르기 · 바꾸기 (진행은 그대로) ─────────────────────────
  function tribeCardHtml(id, isNow) {
    var t = D.tribes.list[id];
    var ev = TRIBE_EVADE[id];
    var sk = TRIBE_SKILL_LINE[id];
    return '<button type="button" class="tribe-card' + (isNow ? ' now' : '') + '" data-tribe="' + id + '">' +
      '<span class="t-ico ti-' + id + '" aria-hidden="true">' + t.icon + '</span>' +
      '<span class="t-txt"><b>' + t.name + '</b><small>' + t.line + '</small>' +
      (ev ? '<small class="t-evade">🌀 회피 특성 · ' + ev.name + '</small>' : '') +
      (sk ? '<small class="t-skill">⚔️ 초반 기술 · ' + sk + '</small>' : '') + '</span>' +
      (isNow ? '<span class="t-now">지금</span>' : '') + '</button>';
  }
  function buildTribeLists() {
    var first = $('#tribe-list-first');
    if (first) first.innerHTML = D.tribes.order.map(function (id) { return tribeCardHtml(id, false); }).join('');
    var sheet = $('#tribe-list-sheet');
    if (sheet) sheet.innerHTML = D.tribes.order.map(function (id) { return tribeCardHtml(id, state.tribe === id); }).join('');
  }
  // ───────────────────────── v11: 지역(기후) 선택 카드 ─────────────────────────
  function regionCardHtml(id, mode) {
    var cl = D.climates.list[id];
    var tag = '', cls = '';
    if (mode === 'first') {
      if (id === (state.climate || 'meadow')) { cls = ' now'; tag = '<span class="r-tag">선택</span>'; }
    } else {
      var cur = id === state.climate;
      var curCleared = C.regionCleared(state, state.climate);
      var unlocked = C.regionCleared(state, id);
      var nxId = C.nextRegion(state);
      if (cur) { cls = ' now'; tag = '<span class="r-tag">지금</span>'; }
      else if (unlocked) tag = '<span class="r-tag">해금됨</span>';
      else if (curCleared && id === nxId) tag = '<span class="r-tag">해금</span>';
      else tag = '<span class="r-tag lock">미리보기</span>';
    }
    return '<button type="button" class="region-card' + cls + '" data-region="' + id + '" aria-label="' + cl.name + ' — ' + cl.line + '">' + tag +
      '<span class="r-ico" aria-hidden="true">' + cl.icon + '</span><b>' + cl.name + '</b><small>' + cl.line + '</small></button>';
  }
  function buildRegionLists() {
    var first = $('#region-first');
    if (first) first.innerHTML = D.climates.order.map(function (id) { return regionCardHtml(id, 'first'); }).join('');
    var sheet = $('#region-list');
    if (sheet) sheet.innerHTML = D.climates.order.map(function (id) { return regionCardHtml(id, 'sheet'); }).join('');
  }
  function openRegionModal() {
    if (battle.active) return;
    buildRegionLists();
    openModal('#modal-region');
  }
  function showTribeSelect() {
    buildTribeLists();
    buildRegionLists();
    $('#tribe-select').hidden = false;
  }
  function pickFirstRegion(id) {
    var r = C.setClimate(state, id);
    if (!r.ok) return;
    applyClimateVisuals(true);
    buildRegionLists();
    renderHud();
  }
  function hideTribeSelect() { $('#tribe-select').hidden = true; }
  function chooseTribe(id) {
    var first = !state.tribe;
    var r = C.setTribe(state, id);
    if (!r.ok) return;
    buildTribeLists();
    hideTribeSelect();
    closeModal('#modal-tribe');
    applyTribeBody();   // v9: 종족 체형(키·어깨 비율)이 3D 사람 몸에 바로 반영된다
    if (first) { try { applyClimateVisuals(true); } catch (e) {} }
    saveState(); renderHud();
    if (first && !state.opened && !opening.active) {
      burnTree.visible = true;
      beginOpening();
    } else {
      toast(r.same ? ('🧍 지금도 ' + r.name + '이다') : ('🧍 종족을 ' + r.name + '으로 바꿨다 — 진행은 그대로'), 2200);
    }
  }

  // (v15: 사냥터 고르기 모달 제거 — 필드에서 직접 짐승을 만나고 미끼로 유인한다)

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
    // v7: 도착 좌표(CHAR_POS / OUTPOST_CHAR_POS, x = -1.95)로 옮기고 새 거점의 3인칭 시점으로
    placePlayerAtCamp(state.camp, true);
    saveState(); renderHud();
  }

  // v3: 새 호칭 배너 (전투 결과 위에 뜼어 오른다)
  var titleBannerTimer = 0;
  function showTitleBanner(word, note, smallLabel) {
    var el = $('#title-banner');
    if (!el) return;
    var sm = el.querySelector('.tb-small'); if (sm) sm.textContent = smallLabel || '새 호칭 획득';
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

  // ═════════════════════ v4 그래픽 1차 손질 ═════════════════════
  //  · 외부 이미지·모델·유료 에셋 없이 캔버스 절차적 텍스처 + Three.js 기본 도형만으로
  //    질감 · 조명 · 그림자가 살아 있는 거친 야생 느낌을 만든다.
  //  · 게임 규칙(불씨·채집·제작·날씨 순환·전투)과 수치는 core.js 그대로이고 여기서는 그리기만 바꾼다.
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  // v5: WebGL 문맥이 죽으면(webglcontextlost) 멈추지 않고 Canvas 2.5D 렌더러로 안전하게 넘긴다.
  var dead3d = false;
  canvas.addEventListener('webglcontextlost', function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    if (dead3d) return;
    dead3d = true;
    try { renderer.setAnimationLoop && renderer.setAnimationLoop(null); } catch (e) {}
    try { renderer.dispose(); } catch (e2) {}
    try { canvas = makeFreshCanvas(canvas); } catch (e3) {}
    if (bootCanvas2d()) {
      if (window.__TP) { try { window.__TP.renderer = '2.5d'; } catch (e4) {} }
      return;
    }
    showWebglError('WebGL 문맥 손실 (context lost)');
  }, false);

  var scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xa9bdc4, 16, 46);

  var MAX_ANISO = 4;
  try { MAX_ANISO = Math.min(4, renderer.capabilities.getMaxAnisotropy()); } catch (e) {}

  // ═════════════════════ v5 CC0 3D 에셋 · PBR 텍스처 ═════════════════════
  //  · 모델: assets/models/*.glb — Kenney Nature Kit / Survival Kit (CC0, ASSETS-LICENSE.md 참고)
  //  · 질감: assets/textures/*.jpg — ambientCG 1K-JPG (CC0) Color / NormalGL / Roughness
  //  · 모든 로드는 비동기이고, 하나라도 실패하면 그 자리는 v4 절차적 모델·캔버스 텍스처가 그대로 남는다.
  var ASSET_BASE = 'assets/';
  var assetsState = { total: 0, done: 0, ok: 0, failed: [], ready: false, models: 0, tex: 0 };
  var MODELS = {};
  var PBR = {};
  var pbrLoader = new THREE.TextureLoader();
  var PBR_DEFS = {
    ground: { base: 'ground_Ground037', rep: [13, 13] },
    dirt:   { base: 'dirt_Ground068',   rep: [3.0, 2.4] },
    rock:   { base: 'rock_Rock064',     rep: [1, 1] },
    bark:   { base: 'bark_Bark014',     rep: [2, 2] }
  };
  function loadTexFile(url, srgb, rep) {
    return new Promise(function (resolve, reject) {
      pbrLoader.load(url, function (t) {
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        if (rep) t.repeat.set(rep[0], rep[1]);
        t.anisotropy = MAX_ANISO;
        resolve(t);
      }, undefined, function (err) { reject(err); });
    });
  }
  function loadPBRSets() {
    var names = Object.keys(PBR_DEFS);
    var jobs = [];
    names.forEach(function (name) {
      var d = PBR_DEFS[name];
      var p = Promise.all([
        loadTexFile(ASSET_BASE + 'textures/' + d.base + '_color.jpg', true, d.rep),
        loadTexFile(ASSET_BASE + 'textures/' + d.base + '_normal.jpg', false, d.rep),
        loadTexFile(ASSET_BASE + 'textures/' + d.base + '_rough.jpg', false, d.rep)
      ]).then(function (arr) {
        PBR[name] = { color: arr[0], normal: arr[1], rough: arr[2] };
        assetsState.tex++;
        return true;
      }).catch(function () { assetsState.failed.push('tex:' + name); return false; });
      jobs.push(p);
    });
    return Promise.all(jobs);
  }
  function applyPBRToMat(material, set, normalScale) {
    if (!material || !set) return;
    material.map = set.color;
    material.normalMap = set.normal;
    if (material.normalScale && material.normalScale.set) material.normalScale.set(normalScale || 0.9, normalScale || 0.9);
    material.roughnessMap = set.rough;
    material.roughness = 1.0;
    material.needsUpdate = true;
  }
  function applyLoadedPBR() {
    if (PBR.ground) {
      applyPBRToMat(groundMat, PBR.ground, 0.85);
      groundMat.color.setHex(0xa8b59b);   // v4의 어스름한 톤에 맞춰 살짝 가라앉힌다
      groundMat.needsUpdate = true;
      if (springBankMat) applyPBRToMat(springBankMat, PBR.ground, 0.8);
    }
    if (PBR.dirt && dirtMat) {
      applyPBRToMat(dirtMat, PBR.dirt, 0.9);
      dirtMat.map = PBR.dirt.color;
      dirtMat.alphaMap = dirtAlphaTex;
      dirtMat.color.setHex(0xc4b59d);
      dirtMat.needsUpdate = true;
    }
    if (PBR.rock) { applyPBRToMat(rockMat, PBR.rock, 0.8); applyPBRToMat(rockDarkMat, PBR.rock, 0.8); }
    if (PBR.bark) { applyPBRToMat(barkMat, PBR.bark, 0.8); applyPBRToMat(barkDarkMat, PBR.bark, 0.8); }
    // v6: 캐시된 자연물 재질(껍질·바위)에도 ambientCG PBR 을 덮어쓴다 — UV 배율은 메시에 이미 곱해 두었다
    Object.keys(_matCache).forEach(function (key) {
      var m = _matCache[key], kind = m.userData && m.userData.kind;
      if (kind === 'bark' && PBR.bark) upgradeNatMat(m, PBR.bark, m.userData.ns);
      else if (kind === 'rock' && PBR.rock) upgradeNatMat(m, PBR.rock, m.userData.ns);
    });
  }
  function upgradeNatMat(m, set, ns) {
    if (!m || !set) return;
    m.map = set.color; m.normalMap = set.normal || null;
    if (set.rough) { m.roughnessMap = set.rough; m.roughness = 1.0; }
    if (m.normalMap && m.normalScale && m.normalScale.set) m.normalScale.set(ns || 0.9, ns || 0.9);
    m.needsUpdate = true;
  }
  // ── 절차적 텍스처 도구: 타일 가능한 값 노이즈(fbm) ──
  function hash2(ix, iy, seed) {
    var h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 2246822519)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }
  function vnoise(x, y, period, seed) {
    var x0 = Math.floor(x), y0 = Math.floor(y);
    var fx = x - x0, fy = y - y0;
    var sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    var p = period || 256;
    var xa = ((x0 % p) + p) % p, xb = (xa + 1) % p;
    var ya = ((y0 % p) + p) % p, yb = (ya + 1) % p;
    var a = hash2(xa, ya, seed), b = hash2(xb, ya, seed), c = hash2(xa, yb, seed), d = hash2(xb, yb, seed);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  function fbm(x, y, oct, period, seed) {
    var v = 0, amp = 0.5, f = 1, norm = 0;
    for (var i = 0; i < oct; i++) {
      v += vnoise(x * f, y * f, period * f, seed + i * 17) * amp;
      norm += amp; amp *= 0.5; f *= 2;
    }
    return v / norm;
  }
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  function mix3(a, b, t) { t = clamp01(t); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function makeRng(seed) {
    var s = seed >>> 0;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function paintCanvas(size, fn) {
    var cv = document.createElement('canvas'); cv.width = size; cv.height = size;
    var g = cv.getContext('2d');
    var img = g.createImageData(size, size), d = img.data;
    var i = 0;
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var c = fn(x / size, y / size, x, y);
        d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c.length > 3 ? c[3] : 255;
        i += 4;
      }
    }
    g.putImageData(img, 0, 0);
    return cv;
  }
  function texFrom(cv, rep) {
    var t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (rep) t.repeat.set(rep[0], rep[1]);
    t.anisotropy = MAX_ANISO;
    return t;
  }

  // ① 지면 — 이끼·마른풀·흙·자갈 얼룩 (타일 가능)
  var groundTex = texFrom(paintCanvas(256, function (u, v) {
    var big = fbm(u * 4, v * 4, 4, 4, 11);
    var mid = fbm(u * 10, v * 10, 3, 10, 23);
    var fine = fbm(u * 44, v * 44, 2, 44, 37);
    var c = mix3([42, 54, 34], [76, 88, 54], big);
    c = mix3(c, [94, 78, 56], clamp01((mid - 0.52) * 4.0) * 0.85);
    var light = 0.80 + 0.38 * fine;
    c = [c[0] * light, c[1] * light, c[2] * light];
    if (hash2(Math.floor(u * 256), Math.floor(v * 256), 71) > 0.992) c = mix3(c, [124, 114, 94], 0.6);
    return c;
  }), [14, 14]);

  // ② 거점 흙바닥 — 밟혀 흙이 드러난 곳(가장자리 투명 페이드 + 모닥불 자리 재)
  var dirtTex = texFrom(paintCanvas(256, function (u, v) {
    var dx = u - 0.5, dy = v - 0.5;
    var r = Math.sqrt(dx * dx + dy * dy) * 2;
    var n = fbm(u * 6, v * 6, 3, 6, 51);
    var fine = fbm(u * 34, v * 34, 2, 34, 53);
    var c = mix3([62, 50, 36], [102, 86, 62], n * 0.7 + fine * 0.3);
    var ash = clamp01(1.15 - r * 2.3);
    c = mix3(c, [44, 40, 36], ash * 0.72);
    var edge = clamp01((0.97 - r) / 0.42);
    var alpha = clamp01(edge * (0.5 + 0.62 * n));
    return [c[0], c[1], c[2], Math.round(alpha * 255)];
  }), [1, 1]);
  dirtTex.wrapS = dirtTex.wrapT = THREE.ClampToEdgeWrapping;

  // v5: PBR 흙 텍스처(Ground068)를 거점 흙바닥에 깔 때 쓰는 알파 — 가장자리 페이드 + 모닥불 자리 퍼짐
  var dirtAlphaTex = (function () {
    var t = texFrom(paintCanvas(256, function (u, v) {
      var dx = u - 0.5, dy = v - 0.5;
      var r = Math.sqrt(dx * dx + dy * dy) * 2;
      var n = fbm(u * 6, v * 6, 3, 6, 51);
      var ash = clamp01(1.15 - r * 2.3);
      var edge = clamp01((0.97 - r) / 0.42);
      var a = clamp01(edge * (0.5 + 0.62 * n)) * (1 - ash * 0.35);
      var c = Math.round(a * 255);
      return [c, c, c, 255];
    }), [1, 1]);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = THREE.NoColorSpace;
    return t;
  })();

  // ③ 나무껍질 — 세로 골
  var barkTex = texFrom(paintCanvas(128, function (u, v) {
    var groove = fbm(u * 14, v * 2, 3, 14, 5);
    var fleck = fbm(u * 30, v * 9, 2, 30, 9);
    var ridge = 1 - Math.abs(2 * groove - 1);
    var c = mix3([46, 34, 22], [122, 96, 64], clamp01(ridge * 0.8 + fleck * 0.32));
    var shade = 0.86 + 0.28 * vnoise(u * 40, v * 40, 40, 13);
    return [c[0] * shade, c[1] * shade, c[2] * shade];
  }), [2, 2]);

  // ④ 잎 — 바늘결 얼룩
  var leafTex = texFrom(paintCanvas(128, function (u, v) {
    var n = fbm(u * 9, v * 9, 3, 9, 3);
    var s = fbm(u * 34, v * 34, 2, 34, 7);
    var sp = hash2(Math.floor(u * 128), Math.floor(v * 128), 19);
    var c = mix3([28, 52, 36], [80, 110, 62], n * 0.6 + s * 0.4);
    if (sp > 0.92) c = mix3(c, [124, 146, 88], 0.5);
    else if (sp < 0.08) c = mix3(c, [16, 30, 22], 0.6);
    return c;
  }), [2, 2]);

  // ⑤ 바위 — 회색 반점 · 금 간 틈 · 이끼
  var rockTex = texFrom(paintCanvas(128, function (u, v) {
    var n = fbm(u * 5, v * 5, 4, 5, 15);
    var crack = Math.abs(fbm(u * 6, v * 6, 3, 6, 29) - 0.5);
    var fine = fbm(u * 30, v * 30, 2, 30, 31);
    var c = mix3([78, 82, 86], [148, 148, 142], n * 0.7 + fine * 0.3);
    if (crack < 0.035) c = mix3(c, [32, 34, 38], 0.7);
    var moss = fbm(u * 4, v * 4, 2, 4, 41);
    if (moss > 0.56) c = mix3(c, [84, 100, 66], 0.45);
    return c;
  }), [1, 1]);

  // ⑥ 목재 — 결
  var woodTex = texFrom(paintCanvas(128, function (u, v) {
    var grain = fbm(u * 3, v * 16, 3, 3, 21);
    var ring = Math.abs(fbm(u * 8, v * 8, 2, 8, 27) - 0.5);
    return mix3([96, 68, 42], [176, 136, 88], clamp01(grain * 0.7 + (1 - ring * 2) * 0.25));
  }), [1, 1]);

  // ⑦ 가죽·천 — 얼룩진 결
  var hideTex = texFrom(paintCanvas(128, function (u, v) {
    var m = fbm(u * 7, v * 7, 3, 7, 43);
    var stroke = fbm(u * 28, v * 6, 2, 28, 47);
    return mix3([120, 94, 66], [200, 172, 132], clamp01(m * 0.5 + stroke * 0.5));
  }), [2, 2]);

  // ⑧ 털 — 밝은 회색 디테일(재질 색으로 염색)
  var furTex = texFrom(paintCanvas(128, function (u, v) {
    var m = fbm(u * 6, v * 6, 2, 6, 61);
    var stroke = fbm(u * 40, v * 8, 2, 40, 67);
    var val = Math.round(168 + 87 * clamp01(m * 0.42 + stroke * 0.62));
    return [val, val, val];
  }), [1, 1]);

  // ⑨ 물 — 잔물결(타일 가능, v6: UV 를 굴려 흐르게 쓴다)
  var waterTex = texFrom(paintCanvas(128, function (u, v) {
    var rip = fbm(u * 6, v * 6, 3, 6, 73);
    var fine = fbm(u * 16, v * 16, 2, 16, 79);
    return mix3([22, 50, 58], [96, 136, 140], clamp01(rip * 0.58 + fine * 0.42));
  }), [3, 3]);

  // ═════════════════════ v6: 절차적 PBR 캔버스 텍스처 (color + normal + rough) ═════════════════════
  //  · ambientCG 4세트(지면·흙·바위·껍질)에 더해, 잎·풀·이끼·천·가죽·털·피부·목재·물결은
  //    캔버스 높이맵 → 노멀맵·거칠기맵까지 구워 '플라스틱 단색' 느낌을 걷어낸다(외부 요청 0).
  function texLinear(cv) {
    var t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = MAX_ANISO;
    return t;
  }
  function scaleTex(t, rx, ry) {
    var c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(rx, ry); c.needsUpdate = true; return c;
  }
  function buildPBR(size, heightFn, colorFn, roughFn, strength) {
    var n = size, hm = new Float32Array(n * n), x, y;
    for (y = 0; y < n; y++) for (x = 0; x < n; x++) hm[y * n + x] = heightFn(x / n, y / n, x, y);
    var ccv = paintCanvas(n, function (u, v, px2, py2) { return colorFn(u, v, px2, py2, hm[py2 * n + px2]); });
    var ncv = document.createElement('canvas'); ncv.width = n; ncv.height = n;
    var ng = ncv.getContext('2d'), nimg = ng.createImageData(n, n), nd = nimg.data;
    var k = strength || 2.0;
    for (y = 0; y < n; y++) {
      for (x = 0; x < n; x++) {
        var xl = hm[y * n + ((x - 1 + n) % n)], xr = hm[y * n + ((x + 1) % n)];
        var yu = hm[((y - 1 + n) % n) * n + x], yd = hm[((y + 1) % n) * n + x];
        var vx = (xl - xr) * k, vy = (yd - yu) * k, vz = 1;
        var l = Math.sqrt(vx * vx + vy * vy + vz * vz);
        var o = (y * n + x) * 4;
        nd[o] = Math.round((vx / l * 0.5 + 0.5) * 255);
        nd[o + 1] = Math.round((vy / l * 0.5 + 0.5) * 255);
        nd[o + 2] = Math.round((vz / l * 0.5 + 0.5) * 255);
        nd[o + 3] = 255;
      }
    }
    ng.putImageData(nimg, 0, 0);
    var rcv = null;
    if (roughFn) rcv = paintCanvas(n, function (u, v, px2, py2) {
      var r = Math.round(clamp01(roughFn(u, v, px2, py2, hm[py2 * n + px2])) * 255);
      return [r, r, r];
    });
    return { color: texFrom(ccv, [1, 1]), normal: texLinear(ncv), rough: rcv ? texLinear(rcv) : null };
  }

  // ⑪ 침엽(소나무) — 짙은 젖은 솔잎 바늘결
  var leafConiferPBR = buildPBR(128,
    function (u, v) {
      var cl = fbm(u * 6, v * 6, 3, 6, 301);
      var nd = fbm(u * 40, v * 14, 2, 40, 309);
      var sp = vnoise(u * 72, v * 12, 72, 317);
      return cl * 0.5 + nd * 0.28 + sp * 0.22;
    },
    function (u, v, x, y, h) {
      var c = mix3([12, 26, 19], [48, 76, 44], clamp01((h - 0.30) * 2.0));
      var tip = clamp01((fbm(u * 30, v * 30, 2, 30, 331) - 0.60) * 3.6);
      c = mix3(c, [92, 112, 66], tip * 0.5);
      var dry = clamp01((fbm(u * 5, v * 5, 2, 5, 337) - 0.62) * 3.0);
      return mix3(c, [86, 72, 44], dry * 0.32);
    },
    function (u, v, x, y, h) { return 0.9 + 0.08 * h; }, 2.1);

  // ⑫ 활엽 — 밝은 이끼빛 잎 뭉치
  var leafBroadPBR = buildPBR(128,
    function (u, v) {
      var cl = fbm(u * 5, v * 5, 3, 5, 351);
      var leaf = fbm(u * 22, v * 22, 2, 22, 357);
      return cl * 0.55 + leaf * 0.45;
    },
    function (u, v, x, y, h) {
      var c = mix3([20, 38, 22], [70, 98, 48], clamp01((h - 0.28) * 2.0));
      var hi = clamp01((fbm(u * 26, v * 26, 2, 26, 361) - 0.6) * 3.4);
      c = mix3(c, [120, 138, 72], hi * 0.5);
      var dry = clamp01((fbm(u * 4, v * 4, 2, 4, 367) - 0.64) * 3.0);
      return mix3(c, [116, 92, 48], dry * 0.36);
    },
    function (u, v, x, y, h) { return 0.88 + 0.09 * h; }, 2.0);

  // ⑬ 풀 — 세로로 곧은 잎결(마른 풀빛 섞임)
  var grassBladePBR = buildPBR(128,
    function (u, v) {
      var blade = Math.pow(1 - Math.abs(2 * vnoise(u * 44, v * 2.2, 44, 401) - 1), 1.3);
      var clump = fbm(u * 5, v * 3, 2, 5, 409);
      return blade * 0.6 + clump * 0.4;
    },
    function (u, v, x, y, h) {
      var c = mix3([34, 46, 24], [112, 122, 60], clamp01((h - 0.2) * 1.5));
      var dry = clamp01((fbm(u * 4, v * 2, 2, 4, 421) - 0.55) * 3.0);
      return mix3(c, [146, 128, 72], dry * 0.5);
    },
    function (u, v, x, y, h) { return 0.86 + 0.12 * h; }, 2.3);

  // ⑬b 볏짚(마른 풀섶) — 같은 잎결에 볏짚빛
  var strawBladePBR = buildPBR(128,
    function (u, v) {
      var blade = Math.pow(1 - Math.abs(2 * vnoise(u * 44, v * 2.2, 44, 431) - 1), 1.3);
      var clump = fbm(u * 5, v * 3, 2, 5, 437);
      return blade * 0.6 + clump * 0.4;
    },
    function (u, v, x, y, h) {
      var c = mix3([66, 52, 26], [168, 140, 78], clamp01((h - 0.2) * 1.5));
      var dry = clamp01((fbm(u * 4, v * 2, 2, 4, 443) - 0.5) * 3.0);
      return mix3(c, [190, 168, 108], dry * 0.45);
    },
    function (u, v, x, y, h) { return 0.88 + 0.1 * h; }, 2.3);

  // ⑭ 이끼 — 젖은 숲 이끼 (바위 윗면·샘 가장자리)
  var mossPBR = buildPBR(128,
    function (u, v) { return fbm(u * 9, v * 9, 3, 9, 431) * 0.6 + fbm(u * 36, v * 36, 2, 36, 437) * 0.4; },
    function (u, v, x, y, h) {
      var c = mix3([24, 36, 20], [84, 102, 52], clamp01((h - 0.25) * 1.9));
      var hi = clamp01((fbm(u * 28, v * 28, 2, 28, 441) - 0.6) * 3.2);
      return mix3(c, [128, 132, 70], hi * 0.45);
    },
    function (u, v, x, y, h) { return 0.92 + 0.07 * h; }, 2.4);

  // ⑮ 천(캔버스)·가죽·털·피부 — 밝은 회색 결(재질 color 로 염색해서 쓴다)
  var canvasPBR = buildPBR(128,
    function (u, v) {
      var th = Math.sin(u * 6.2832 * 40) * 0.5 + 0.5, tv = Math.sin(v * 6.2832 * 40) * 0.5 + 0.5;
      return Math.max(th, tv) * 0.32 + fbm(u * 16, v * 16, 2, 16, 501) * 0.4 + fbm(u * 5, v * 5, 2, 5, 511) * 0.28;
    },
    function (u, v, x, y, h) {
      var stain = fbm(u * 6, v * 6, 3, 6, 521);
      var g = Math.round(168 + 70 * clamp01(h * 0.62 + stain * 0.38));
      var d = 0.82 + 0.18 * clamp01((0.62 - stain) * 3);
      return [g * d, g * d * 0.985, g * d * 0.94];
    },
    function (u, v, x, y, h) { return 0.93 + 0.05 * (1 - h); }, 2.6);

  var leatherPBR = buildPBR(128,
    function (u, v) {
      var wr = fbm(u * 12, v * 12, 3, 12, 541);
      var pore = fbm(u * 48, v * 48, 2, 48, 547);
      return wr * 0.6 + pore * 0.25 + 0.2 * Math.abs(fbm(u * 7, v * 7, 2, 7, 551) - 0.5) * 2;
    },
    function (u, v, x, y, h) {
      var n = fbm(u * 14, v * 14, 2, 14, 557);
      var g = Math.round(158 + 78 * clamp01(h * 0.55 + n * 0.45));
      return [g, g * 0.96, g * 0.9];
    },
    function (u, v, x, y, h) { return 0.82 + 0.15 * h; }, 2.8);

  var furPBR = buildPBR(128,
    function (u, v) {
      return vnoise(u * 56, v * 5, 56, 561) * 0.62 + fbm(u * 9, v * 9, 2, 9, 567) * 0.38;
    },
    function (u, v, x, y, h) {
      var g = Math.round(132 + 118 * clamp01(h * 0.75 + fbm(u * 12, v * 12, 2, 12, 571) * 0.25));
      return [g, g, g];
    },
    function (u, v, x, y, h) { return 0.95 + 0.04 * h; }, 2.9);

  var skinPBR = buildPBR(96,
    function (u, v) { return fbm(u * 8, v * 8, 3, 8, 581) * 0.6 + fbm(u * 30, v * 30, 2, 30, 587) * 0.4; },
    function (u, v, x, y, h) {
      var g = Math.round(200 + 44 * h);
      return [g, g * 0.98, g * 0.95];
    },
    function (u, v, x, y, h) { return 0.78 + 0.14 * h; }, 1.1);

  // ⑯ 물결 노멀 — 시간에 따라 UV 를 굴려 흐르는 잔물결
  var waterRipplePBR = buildPBR(128,
    function (u, v) {
      var w1 = Math.sin((u * 3 + v * 2) * 6.2832 + fbm(u * 4, v * 4, 2, 4, 601) * 2.4) * 0.5 + 0.5;
      var w2 = Math.sin((u * -1 + v * 4) * 6.2832 + fbm(u * 3, v * 3, 2, 3, 607) * 3.1) * 0.5 + 0.5;
      return w1 * 0.45 + w2 * 0.35 + fbm(u * 10, v * 10, 2, 10, 611) * 0.2;
    },
    function (u, v, x, y, h) { var g = Math.round(90 + 100 * h); return [g, g, g]; },
    null, 3.4);
  var waterRippleTex = scaleTex(waterRipplePBR.normal, 2, 2);

  // ⑰ 목재 결 — 풍화된 판재·잘린 단면
  var woodGrainPBR = buildPBR(128,
    function (u, v) {
      var grain = fbm(u * 3, v * 18, 3, 3, 621);
      var ring = Math.abs(fbm(u * 7, v * 7, 2, 7, 627) - 0.5);
      return clamp01(grain * 0.7 + (1 - ring * 2) * 0.28);
    },
    function (u, v, x, y, h) {
      var c = mix3([54, 40, 28], [150, 118, 82], clamp01(h * 1.05 - 0.02));
      var w = 0.86 + 0.22 * fbm(u * 24, v * 5, 2, 24, 631);
      return [c[0] * w, c[1] * w, c[2] * w];
    },
    function (u, v, x, y, h) { return 0.86 + 0.1 * h; }, 2.0);

  //  종류별 텍스처 세트 (bark·rock 은 ambientCG 로드 전 절차적 폴백 → 로드 후 덮어씀)
  var NAT_TEXSETS = {
    bark: { color: barkTex, normal: null, rough: null },
    rock: { color: rockTex, normal: null, rough: null },
    leafC: leafConiferPBR, leafB: leafBroadPBR, grass: grassBladePBR, straw: strawBladePBR,
    moss: mossPBR, cloth: canvasPBR, leather: leatherPBR, fur: furPBR, skin: skinPBR,
    wood: woodGrainPBR, end: woodGrainPBR
  };

  // ⑩ 불꽃 스프라이트 — 물방울 모양 방사형 그라데이션(가산 합성)
  function makeFlameTexture() {
    var cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
    var g = cv.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    var grad = g.createRadialGradient(64, 86, 3, 64, 76, 64);
    grad.addColorStop(0.00, 'rgba(255,252,232,1)');
    grad.addColorStop(0.22, 'rgba(255,228,142,0.96)');
    grad.addColorStop(0.48, 'rgba(255,150,52,0.72)');
    grad.addColorStop(0.78, 'rgba(255,86,18,0.26)');
    grad.addColorStop(1.00, 'rgba(255,60,0,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(64, 4);
    g.bezierCurveTo(78, 34, 106, 62, 100, 92);
    g.bezierCurveTo(94, 118, 38, 120, 28, 92);
    g.bezierCurveTo(20, 62, 50, 34, 64, 4);
    g.closePath();
    g.fill();
    var tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  var flameTex = makeFlameTexture();
  function flameSprite(color, w, h, opacity) {
    var m = new THREE.SpriteMaterial({ map: flameTex, color: color, transparent: true, opacity: opacity || 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    var s = new THREE.Sprite(m);
    s.scale.set(w, h, 1);
    return s;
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

  // ── 하늘 그라데이션(화면 배경) — 낮 · 해 질 녘 · 밤 · 비 ──
  function makeSkyTexture(stops) {
    var cv = document.createElement('canvas'); cv.width = 8; cv.height = 256;
    var g = cv.getContext('2d');
    var gr = g.createLinearGradient(0, 0, 0, 256);
    stops.forEach(function (s) { gr.addColorStop(s[0], s[1]); });
    g.fillStyle = gr; g.fillRect(0, 0, 8, 256);
    var tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  // v11: 4대 기후 × 날씨(낮·해 질 녘·밤·비/모래바람/눈보라) 하늘
  var CLIMATE_SKY_STOPS = {
    meadow: [
      [[0, '#2c5a8c'], [0.26, '#6797c0'], [0.40, '#b6cfdd'], [0.52, '#cfd7c8'], [1, '#7e8a78']],
      [[0, '#2a3760'], [0.24, '#7a5270'], [0.38, '#e88f55'], [0.50, '#c97a48'], [1, '#4e403c']],
      [[0, '#050a16'], [0.28, '#0f1c36'], [0.42, '#1d3157'], [0.55, '#223048'], [1, '#151e2e']],
      [[0, '#364655'], [0.28, '#5f7180'], [0.42, '#8b9aa4'], [0.55, '#7f8c92'], [1, '#4a575e']]
    ],
    wetland: [
      [[0, '#3a5c62'], [0.28, '#6f9888'], [0.44, '#b9cfb8'], [0.55, '#9db392'], [1, '#54664a']],
      [[0, '#2c3c52'], [0.26, '#5d6a62'], [0.40, '#c99a6a'], [0.52, '#8e8a68'], [1, '#3d4a3e']],
      [[0, '#06100f'], [0.28, '#0e2220'], [0.42, '#1c3a34'], [0.55, '#1e3530'], [1, '#12211f']],
      [[0, '#2a3a3c'], [0.28, '#4e6462'], [0.44, '#7c908a'], [0.55, '#6c8078'], [1, '#3c4c48']]
    ],
    desert: [
      [[0, '#3d72b4'], [0.28, '#86b2d6'], [0.42, '#f2dfb0'], [0.54, '#eccb8e'], [1, '#c9a468']],
      [[0, '#3a3660'], [0.24, '#8a5a60'], [0.40, '#f0a05c'], [0.52, '#d98a4e'], [1, '#7a5438']],
      [[0, '#040814'], [0.28, '#0c1732'], [0.42, '#1a2a54'], [0.55, '#1e2c48'], [1, '#121b2c']],
      [[0, '#6e5a3c'], [0.28, '#a8895c'], [0.44, '#dcc08a'], [0.55, '#cfae78'], [1, '#8e744a']]
    ],
    snow: [
      [[0, '#5f8cc0'], [0.28, '#9fc0dc'], [0.44, '#e8f1f8'], [0.55, '#dbe6ee'], [1, '#c2d0dc']],
      [[0, '#3a4870'], [0.26, '#8a7898'], [0.40, '#e2b49c'], [0.52, '#c2a4a8'], [1, '#6f748a']],
      [[0, '#050a18'], [0.28, '#12203e'], [0.42, '#243a66'], [0.55, '#2a3c5a'], [1, '#18233a']],
      [[0, '#5c6b7c'], [0.28, '#8e9eae'], [0.44, '#c2ced8'], [0.55, '#b6c2cc'], [1, '#7a8894']]
    ]
  };
  var CLIMATE_SKY = {};
  Object.keys(CLIMATE_SKY_STOPS).forEach(function (cid) { CLIMATE_SKY[cid] = CLIMATE_SKY_STOPS[cid].map(function (st) { return makeSkyTexture(st); }); });
  var SKY_TEX = CLIMATE_SKY.meadow;
  scene.background = SKY_TEX[0];

  var camera = new THREE.PerspectiveCamera(47, 1, 0.1, 120);

  // 카메라 자세: 거점(집), 전투, 첫 장면(먼 곳 → 타는 나무)
  // 3인칭다운 낮은 눈높이로 거리를 줄여, 사람과 모닥불이 화면에서 너무 작지 않게.
  var camHome = { pos: new THREE.Vector3(0, 6.6, 12.1), look: new THREE.Vector3(0, 1.45, -0.35) };
  var camBattle = { pos: new THREE.Vector3(0, 5.4, 9.7), look: new THREE.Vector3(0, 1.15, 1.95) };
  var CAM_DEF = {
    home: { pos: camHome.pos.clone(), look: camHome.look.clone() },
    battle: { pos: camBattle.pos.clone(), look: camBattle.look.clone() }
  };
  var bandTop = 192, bandBottom = 687;
  var camOpenFar = { pos: new THREE.Vector3(0.2, 10.2, 16.5), look: new THREE.Vector3(0.5, 1.9, -1.4) };
  var camOpenTree = { pos: new THREE.Vector3(1.25, 4.6, 8.4), look: new THREE.Vector3(0.5, 1.95, -1.6) };
  var camCur = { pos: camHome.pos.clone(), look: camHome.look.clone() };
  var camGoal = camHome;
  var camRate = 4;

  // ── 빛: 하늘광(Hemisphere) + 그림자 지는 주광(DirectionalLight 1개) + 모닥불 PointLight ──
  //    모바일 비용을 줄이려고 광원 수를 최소로 둔다(그림자 광원은 주광 1개만).
  var hemi = new THREE.HemisphereLight(0xc4dcf4, 0x625a45, 1.75);
  scene.add(hemi);
  var moon = new THREE.DirectionalLight(0xfff1d6, 2.7);
  moon.position.set(-6.5, 13, 5.5);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.camera.left = -8; moon.shadow.camera.right = 8;
  moon.shadow.camera.top = 8; moon.shadow.camera.bottom = -8;
  moon.shadow.camera.near = 1; moon.shadow.camera.far = 40;
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.03;
  scene.add(moon);
  // v6: 림 라이트 — 해 질 녘·밤에도 사람·동물 실루엣이 배경과 분리돼 읽히게(그림자 없음 · 뒤쪽 위에서)
  var rim = new THREE.DirectionalLight(0xbcd0e4, 0.45);
  rim.position.set(3.6, 4.8, -8.5);
  scene.add(rim);
  // v9: 캐릭터·적 분리용 낮은 정면 보조광 — 그림자 없이 아주 약하게 얼굴·옷 결을 살린다
  var fillLight = new THREE.DirectionalLight(0xfff0d8, 0.22);
  fillLight.position.set(2.5, 2.2, 7.5);
  scene.add(fillLight);

  // 날씨별 조명·안개·하늘 (스무스하게 이어서 바뀐다)
  // v6: 차분한 서바이벌 톤 — 낮은 과노출 없이, 밤은 달빛 푸름 + 모닥불 온기. fireK=낮에 모닥불 빛을 줄이는 비율
  // v8: 낮(day)을 눈에 띄게 밝고 선명하게 — 숲·풀·모닥불·토끼·사람이 또렷이 보이도록 하늘광·주광·노출·안개를 함께 올린다
  // v11: 기후별 조명·안개·하늘 · 초원은 v10 그대로에 밤 가독성만 한 단계 올림(밤 hemi 1.22→1.42 · key 1.72→2.10 · exp 1.02→1.08)
  var CLIMATE_LOOK = {
    meadow: {
      day:   { hemiC: [0xcee2f2, 0x6f6e58, 2.10], keyC: [0xfff4de, 3.20], fogC: 0xc4d7dd, fogNear: 15.5, fogFar: 58, exp: 1.13, sky: 0, rimC: 0xcfe2f4, rimI: 0.72, fireK: 0.36 },
      dusk:  { hemiC: [0xc59273, 0x3c332e, 1.08], keyC: [0xffa268, 2.05], fogC: 0xa9764f, fogNear: 13, fogFar: 40, exp: 0.95, sky: 1, rimC: 0xffb37c, rimI: 0.55, fireK: 0.82 },
      night: { hemiC: [0x5b79ba, 0x252c42, 1.42], keyC: [0xb6cef6, 2.10], fogC: 0x22344f, fogNear: 12, fogFar: 40, exp: 1.08, sky: 2, rimC: 0x9db6ea, rimI: 0.76, fireK: 1.06 },
      rain:  { hemiC: [0x96a9b9, 0x38403c, 1.34], keyC: [0xcbd5dc, 1.58], fogC: 0x76858e, fogNear: 10.5, fogFar: 36, exp: 1.02, sky: 3, rimC: 0xa9b8c6, rimI: 0.46, fireK: 0.64 }
    },
    wetland: {
      day:   { hemiC: [0xc4dcc6, 0x5a6250, 1.84], keyC: [0xfff2d8, 2.55], fogC: 0xb2c6b2, fogNear: 9, fogFar: 34, exp: 1.06, sky: 0, rimC: 0xcfe6d2, rimI: 0.52, fireK: 0.58 },
      dusk:  { hemiC: [0xb59a7e, 0x3c3f34, 1.10], keyC: [0xffb27a, 2.00], fogC: 0x8e9a80, fogNear: 8.5, fogFar: 30, exp: 0.97, sky: 1, rimC: 0xffc090, rimI: 0.50, fireK: 0.84 },
      night: { hemiC: [0x54708e, 0x232c2c, 1.36], keyC: [0xb0c8d8, 1.98], fogC: 0x26383a, fogNear: 8, fogFar: 30, exp: 1.07, sky: 2, rimC: 0x98b8c0, rimI: 0.56, fireK: 1.06 },
      rain:  { hemiC: [0x8ea4a4, 0x303a34, 1.26], keyC: [0xc2d0d0, 1.42], fogC: 0x6a7e72, fogNear: 7, fogFar: 26, exp: 0.99, sky: 3, rimC: 0xa4b8b4, rimI: 0.40, fireK: 0.72 }
    },
    desert: {
      day:   { hemiC: [0xffe9c8, 0x8a7450, 2.20], keyC: [0xfff0d2, 3.35], fogC: 0xe6d2a4, fogNear: 17, fogFar: 62, exp: 1.15, sky: 0, rimC: 0xffe0b0, rimI: 0.58, fireK: 0.26 },
      dusk:  { hemiC: [0xcc9a74, 0x4a3a2c, 1.16], keyC: [0xffa868, 2.10], fogC: 0xcc9a60, fogNear: 13, fogFar: 46, exp: 1.00, sky: 1, rimC: 0xffb880, rimI: 0.55, fireK: 0.82 },
      night: { hemiC: [0x4d6396, 0x1e2334, 1.30], keyC: [0xaec4f2, 1.94], fogC: 0x1c2844, fogNear: 11, fogFar: 40, exp: 1.05, sky: 2, rimC: 0x9ab2e8, rimI: 0.66, fireK: 1.08 },
      rain:  { hemiC: [0xd9bc90, 0x6b573a, 1.46], keyC: [0xf2d8a4, 1.72], fogC: 0xc9a26c, fogNear: 7, fogFar: 27, exp: 1.00, sky: 3, rimC: 0xe0c090, rimI: 0.46, fireK: 0.82 }
    },
    snow: {
      day:   { hemiC: [0xdfeefc, 0x8894a6, 2.22], keyC: [0xf3f7ff, 3.10], fogC: 0xd8e4ee, fogNear: 15, fogFar: 54, exp: 1.12, sky: 0, rimC: 0xe0ecfa, rimI: 0.62, fireK: 0.42 },
      dusk:  { hemiC: [0xc6a8b4, 0x3f4054, 1.28], keyC: [0xffc8a0, 2.00], fogC: 0xb8a4b2, fogNear: 12, fogFar: 40, exp: 0.98, sky: 1, rimC: 0xffc0a8, rimI: 0.52, fireK: 0.85 },
      night: { hemiC: [0x627cbc, 0x252d48, 1.46], keyC: [0xbdd2f8, 2.12], fogC: 0x283c5e, fogNear: 12, fogFar: 40, exp: 1.09, sky: 2, rimC: 0xa8c0f0, rimI: 0.74, fireK: 1.08 },
      rain:  { hemiC: [0xaebccd, 0x4a5566, 1.50], keyC: [0xd8e3ee, 1.68], fogC: 0x9fb0c2, fogNear: 7.5, fogFar: 27, exp: 1.02, sky: 3, rimC: 0xc0d0de, rimI: 0.48, fireK: 0.78 }
    }
  };
  var WX_LOOK = CLIMATE_LOOK.meadow;
  var lookHemiSky = new THREE.Color(0xc4dcf4), lookHemiGnd = new THREE.Color(0x625a45);
  var lookKey = new THREE.Color(0xfff1d6), lookFog = new THREE.Color(0xa9bdc4), lookRim = new THREE.Color(0xbcd0e4);
  var lookHemiI = 1.75, lookKeyI = 2.7, lookFogNear = 16, lookFogFar = 46, lookExp = 1.05, lookSkyIdx = -1, lookRimI = 0.45, lookFireK = 0.6;
  var _lookC = new THREE.Color();
  function applyLook(dt, env) {
    var lookCl = CLIMATE_LOOK[state.climate || 'meadow'] || CLIMATE_LOOK.meadow;
    var wl = lookCl[state.weather] || lookCl.day;
    var k = dt > 0 ? (1 - Math.exp(-dt * 1.6)) : 1;
    lookHemiSky.lerp(_lookC.setHex(wl.hemiC[0]), k);
    lookHemiGnd.lerp(_lookC.setHex(wl.hemiC[1]), k);
    lookKey.lerp(_lookC.setHex(wl.keyC[0]), k);
    lookFog.lerp(_lookC.setHex(wl.fogC), k);
    lookRim.lerp(_lookC.setHex(wl.rimC), k);
    lookHemiI += (wl.hemiC[2] - lookHemiI) * k;
    lookKeyI += (wl.keyC[1] - lookKeyI) * k;
    lookFogNear += (wl.fogNear - lookFogNear) * k;
    lookFogFar += (wl.fogFar - lookFogFar) * k;
    lookExp += (wl.exp - lookExp) * k;
    lookRimI += (wl.rimI - lookRimI) * k;
    lookFireK += (wl.fireK - lookFireK) * k;
    hemi.color.copy(lookHemiSky); hemi.groundColor.copy(lookHemiGnd);
    moon.color.copy(lookKey);
    rim.color.copy(lookRim);
    // v13 A4: 밤에는 모닥불 온기 밖을 더 어둡게 — 불이 넉넉하면 숨을 쉴 만하고, 약하거나 꺼지면 더 컴컴하다.
    //  (HUD는 DOM이라 영향 없음 · v11 밤 가독성 위에서 불 곁만 따뜻하게 남긴다)
    var nightDim = 1, nightFog = 1;
    if (state.weather === 'night') {
      var fkL = state.opened ? Math.max(0, Math.min(1, state.fire / D.fire.max)) : 0;
      if (!state.opened) { nightDim = 0.92; nightFog = 0.90; }
      else if (fkL < 0.02) { nightDim = 0.62; nightFog = 0.50; }
      else if (fkL < 0.42) { nightDim = 0.72; nightFog = 0.62; }
      else { nightDim = 0.84; nightFog = 0.74; }
    }
    hemi.intensity = lookHemiI * env * nightDim;
    moon.intensity = lookKeyI * env * nightDim;
    rim.intensity = lookRimI * env;
    fillLight.intensity = 0.22 * env * (state.weather === 'day' ? 1 : 0.35);
    // v8: 지도 줌아웃 시 안개를 멀리 밀어 지형·숲이 멀리까지 읽히게
    var zf = 1 + (zoomCur - 1) * 0.45;
    scene.fog.color.copy(lookFog); scene.fog.near = lookFogNear * zf * nightFog; scene.fog.far = lookFogFar * Math.max(1, zf - 0.15) * nightFog;
    renderer.toneMappingExposure = lookExp;
    var skyKey = (state.climate || 'meadow') + ':' + wl.sky;
    if (lookSkyIdx !== skyKey) {
      lookSkyIdx = skyKey;
      var skyArr = CLIMATE_SKY[state.climate || 'meadow'] || CLIMATE_SKY.meadow;
      scene.background = skyArr[wl.sky] || skyArr[0];
    }
  }

  // ── 재질 도우미 ──
  function mat(color) { return new THREE.MeshStandardMaterial({ color: color, roughness: 0.96, metalness: 0.0, flatShading: true }); }
  function basic(color, opts) {
    var m = new THREE.MeshBasicMaterial({ color: color });
    if (opts) Object.keys(opts).forEach(function (k) { m[k] = opts[k]; });
    return m;
  }
  function shadowOn(obj) {
    obj.traverse(function (o) { if (o.isMesh) { o.castShadow = true; } });
    return obj;
  }
  // v6: 절차적 폴백·소도구용 재질도 flatShading 을 걷고 PBR(노멀·거칠기)을 붙인다
  var barkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 1.0, metalness: 0 });
  var barkDarkMat = new THREE.MeshStandardMaterial({ map: barkTex, color: 0xa29080, roughness: 1.0, metalness: 0 });
  var leafMats = [
    new THREE.MeshStandardMaterial({ map: leafConiferPBR.color, normalMap: leafConiferPBR.normal, color: 0xe6ecdc, roughness: 1.0, metalness: 0 }),
    new THREE.MeshStandardMaterial({ map: leafBroadPBR.color, normalMap: leafBroadPBR.normal, color: 0xe6ecdc, roughness: 1.0, metalness: 0 }),
    new THREE.MeshStandardMaterial({ map: leafConiferPBR.color, normalMap: leafConiferPBR.normal, color: 0xd8dfd0, roughness: 1.0, metalness: 0 })
  ];
  var rockMat = new THREE.MeshStandardMaterial({ map: rockTex, color: 0xd6d2ca, roughness: 1.0 });
  var rockDarkMat = new THREE.MeshStandardMaterial({ map: rockTex, color: 0x908c88, roughness: 1.0 });
  var woodMat = new THREE.MeshStandardMaterial({ map: woodGrainPBR.color, normalMap: woodGrainPBR.normal, roughness: 0.95 });
  var woodDarkMat = new THREE.MeshStandardMaterial({ map: woodGrainPBR.color, normalMap: woodGrainPBR.normal, color: 0xa08a74, roughness: 0.95 });
  var hideMat = new THREE.MeshStandardMaterial({ map: leatherPBR.color, normalMap: leatherPBR.normal, roughness: 1.0 });
  var endGrainMat = new THREE.MeshStandardMaterial({ map: woodGrainPBR.color, normalMap: woodGrainPBR.normal, color: 0xe0c090, roughness: 0.9 });

  // ── 땅 ──
  var groundMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1.0, metalness: 0 });
  var ground = new THREE.Mesh(new THREE.CircleGeometry(96, 96), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  // v8: 지도 줌아웃(조감) 때도 지면 원판 가장자리가 하늘에 동강 나 보이지 않도록 먼 지면을 이어 붙인다(안개로 멀어지며 사라짐)
  var farGround = new THREE.Mesh(new THREE.CircleGeometry(600, 48), new THREE.MeshStandardMaterial({ color: 0x66754e, roughness: 1.0, metalness: 0 }));
  farGround.rotation.x = -Math.PI / 2;
  farGround.position.y = -0.03;
  scene.add(farGround);

  var dirtMat = new THREE.MeshStandardMaterial({ map: dirtTex, transparent: true, depthWrite: false, roughness: 1.0, metalness: 0 });
  var dirt = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 7.4), dirtMat);
  dirt.rotation.x = -Math.PI / 2;
  dirt.position.set(0, 0.012, 0.2);
  dirt.receiveShadow = true;
  scene.add(dirt);

  // 마른 풀숲(인스턴스) — 채도 낮은 이끼빛·마른 풀빛
  var grassProc = (function grass() {
    var geo = new THREE.ConeGeometry(0.05, 0.5, 3);
    geo.translate(0, 0.25, 0);
    var m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1.0, flatShading: true });
    var COUNT = 230;
    var mesh = new THREE.InstancedMesh(geo, m, COUNT);
    var dummy = new THREE.Object3D(), col = new THREE.Color();
    var palette = [0x5f6f46, 0x54633e, 0x6b7648, 0x5e6b3c, 0x50603c, 0x74794a, 0x66724a];
    var FIRE_X = 0, FIRE_Z = 0.42;
    var rng = makeRng(777);
    for (var i = 0; i < COUNT; i++) {
      var x, z, tries = 0;
      do {
        x = (rng() - 0.5) * 11.5;
        z = (rng() - 0.5) * 9.5 - 0.4;
        tries++;
      } while (tries < 14 && Math.sqrt((x - FIRE_X) * (x - FIRE_X) + (z - FIRE_Z) * (z - FIRE_Z)) < 1.5);
      dummy.position.set(x, 0, z);
      dummy.rotation.set((rng() - 0.5) * 0.3, rng() * 6.28, (rng() - 0.5) * 0.3);
      var s = 0.7 + rng() * 0.95;
      dummy.scale.set(s, s * (0.8 + rng() * 0.8), s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      col.setHex(palette[i % palette.length]);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);
    return mesh;
  })();

  // 먼 기슭 실루엣 (안개에 잠긴 언덕) — v8: 밝은 낮·조감 줌에서도 파란 벽처럼 보이지 않게 숲과 어울리는 먹빛 물빛으로
  //   · 기본 3인칭에서는 지평선 실루엣으로 보이고, 지도 줌아웃(zoomCur > 1.35)에서는 서서히 사라져 먼 지면·안개로 이어진다
  var hillMeshes = [];
  [[-20, -40, 17, 8], [4, -46, 22, 9], [26, -38, 15, 7], [-34, -34, 13, 6]].forEach(function (h) {
    var hill = new THREE.Mesh(new THREE.ConeGeometry(h[2], h[3], 6), new THREE.MeshLambertMaterial({ color: 0x4a6258, flatShading: true, transparent: true, opacity: 1 }));
    hill.position.set(h[0], h[3] / 2 - 0.2, h[1]);
    hill.rotation.y = 0.4;
    scene.add(hill);
    hillMeshes.push(hill);
  });

  // 먼 숲 가장자리(인스턴스 1회 드로우) — 무대 뒤·옆을 채워 세계가 덩그러니 뜨지 않게
  var farForestProc = (function farForest() {
    var geo = new THREE.ConeGeometry(0.85, 4.2, 6);
    geo.translate(0, 2.1, 0);
    var m = new THREE.MeshLambertMaterial({ color: 0x2c423c, flatShading: true });
    var COUNT = 56;
    var mesh = new THREE.InstancedMesh(geo, m, COUNT);
    var dm = new THREE.Object3D(), rng = makeRng(20261226);
    var n = 0, guard = 0;
    while (n < COUNT && guard++ < 1200) {
      var ang = rng() * Math.PI * 2;
      var rad = 23 + rng() * 11;
      var fx = Math.cos(ang) * rad, fz = Math.sin(ang) * rad;
      if (fz > 3.0) continue;
      if (Math.abs(fx) < 3.4 && fz > -7.0) continue;
      dm.position.set(fx, 0, fz);
      dm.rotation.set(0, rng() * 6.28, 0);
      var s = 0.75 + rng() * 0.9;
      dm.scale.set(s, s * (0.85 + rng() * 0.5), s);
      dm.updateMatrix();
      mesh.setMatrixAt(n++, dm.matrix);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    scene.add(mesh);
    return mesh;
  })();

  // ── 나무 · 바위 · 풀섶 · 샘물 · 열매 빌더 ──
  function makeTree(seed) {
    var g = new THREE.Group();
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.3, 1.72, 8, 2), barkMat);
    trunk.position.y = 0.84;
    trunk.rotation.z = 0.03 * ((seed % 3) - 1);
    trunk.receiveShadow = true;
    g.add(trunk);
    for (var r = 0; r < 4; r++) {
      var ra = r * 1.55 + seed * 0.8;
      var root = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.42, 5), barkDarkMat);
      root.position.set(Math.cos(ra) * 0.2, 0.08, Math.sin(ra) * 0.2);
      root.rotation.set(Math.sin(ra) * 1.2, 0, -Math.cos(ra) * 1.2);
      g.add(root);
    }
    var tiers = [
      [1.1, 1.05, 1.82], [0.94, 0.95, 2.32], [0.76, 0.88, 2.8], [0.56, 0.78, 3.24], [0.34, 0.64, 3.62]
    ];
    for (var i = 0; i < tiers.length; i++) {
      var t = tiers[i];
      var cone = new THREE.Mesh(new THREE.ConeGeometry(t[0], t[1], 8, 1), leafMats[(seed + i) % 3]);
      cone.position.y = t[2];
      cone.rotation.y = seed * 0.7 + i * 0.55;
      cone.rotation.z = 0.035 * Math.sin(seed * 1.3 + i);
      g.add(cone);
    }
    return shadowOn(g);
  }
  function rockBlob(rad, seed, sx, sy, sz, x, y, z, rot, matr) {
    var geo = new THREE.IcosahedronGeometry(rad, 1);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      var n = hash2(Math.round(vx * 41) + seed * 17, Math.round(vy * 37) + Math.round(vz * 29), 5 + seed);
      var k2 = 1 + (n - 0.5) * 0.36;
      pos.setXYZ(i, vx * k2, vy * k2, vz * k2);
    }
    geo.computeVertexNormals();
    var m = new THREE.Mesh(geo, matr);
    m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.set(rot[0], rot[1], rot[2]);
    return m;
  }
  function makeRock(seed) {
    var g = new THREE.Group();
    g.add(rockBlob(0.62, seed, 1.0, 0.72, 0.92, 0, 0.3, 0, [0.2, seed * 1.3, 0.08], rockMat));
    g.add(rockBlob(0.3, seed + 3, 1.0, 0.62, 0.9, 0.5, 0.15, 0.27, [0, seed * 2.1, 0.2], rockDarkMat));
    g.add(rockBlob(0.2, seed + 7, 1.0, 0.6, 1.0, -0.44, 0.1, 0.34, [0.1, seed, 0], rockMat));
    return shadowOn(g);
  }
  function makeFiber(seed) {
    var g = new THREE.Group();
    var straw = [0xc4b064, 0xa89450, 0xd2c07a];
    for (var i = 0; i < 11; i++) {
      var a = (i / 11) * Math.PI * 2 + seed;
      var hgt = 0.62 + (i % 4) * 0.1;
      var b = new THREE.Mesh(new THREE.ConeGeometry(0.036, hgt, 4), mat(straw[i % 3]));
      b.position.set(Math.cos(a) * 0.15, hgt * 0.5, Math.sin(a) * 0.15);
      b.rotation.set(Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42);
      g.add(b);
      if (i % 4 === 0) {
        var head = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), mat(0x8f7c46));
        head.scale.set(1, 1.9, 1);
        head.position.set(Math.cos(a) * (0.15 + Math.sin(0.42) * hgt * 0.5), hgt * 0.96, Math.sin(a) * (0.15 + Math.sin(0.42) * hgt * 0.5));
        head.rotation.set(Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42);
        g.add(head);
      }
    }
    var base = new THREE.Mesh(new THREE.SphereGeometry(0.2, 7, 5), mat(0x4b573b));
    base.scale.y = 0.45; base.position.y = 0.07; g.add(base);
    return shadowOn(g);
  }
  // 샘물(물 채집 노드) · 열매 덤불(열매 채집 노드)
  var springBankMat = new THREE.MeshStandardMaterial({ map: groundTex, color: 0x9a9384, roughness: 1, flatShading: false });
  // v6: 샘물 — 흐르는 잔물결 노멀 + 하늘 반사(envMap) · 물가 이끼 띠
  var springWaterMat = null, springMossMat = null, WATER_ENV = null;
  var mossRingTex = (function () {
    var cv = document.createElement('canvas'); cv.width = cv.height = 128;
    var g = cv.getContext('2d'), img = g.createImageData(128, 128), d = img.data, i = 0;
    for (var y = 0; y < 128; y++) for (var x = 0; x < 128; x++) {
      var u = x / 128, v = y / 128;
      var dx = u - 0.5, dy = v - 0.5, r = Math.sqrt(dx * dx + dy * dy) * 2;
      var n = fbm(u * 9, v * 9, 3, 9, 641), f = fbm(u * 26, v * 26, 2, 26, 643);
      var inner = clamp01((r - 0.60) / 0.05), outer = clamp01((1.0 - r) / 0.12);
      var a = inner * outer * (0.45 + 0.75 * n);
      var c = mix3([26, 38, 22], [86, 100, 52], clamp01(n * 0.6 + f * 0.5));
      c = mix3(c, [62, 52, 36], clamp01((f - 0.55) * 2.4) * 0.5);
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = Math.round(clamp01(a) * 255); i += 4;
    }
    g.putImageData(img, 0, 0);
    var t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO;
    return t;
  })();
  (function makeWaterEnv() {
    try {
      if (!THREE.PMREMGenerator || !THREE.DataTexture) return;
      var w = 32, h = 16, data = new Uint8Array(w * h * 4);
      for (var y = 0; y < h; y++) {
        var v = y / (h - 1);
        var c = v < 0.5 ? mix3([96, 132, 168], [196, 208, 206], v * 2) : mix3([64, 70, 58], [30, 36, 30], (v - 0.5) * 2);
        for (var x = 0; x < w; x++) {
          var o = (y * w + x) * 4;
          data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
        }
      }
      var dt = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
      dt.mapping = THREE.EquirectangularReflectionMapping;
      dt.colorSpace = THREE.SRGBColorSpace;
      dt.needsUpdate = true;
      var pm = new THREE.PMREMGenerator(renderer);
      var rt = pm.fromEquirectangular(dt);
      WATER_ENV = rt.texture;
      dt.dispose();
      pm.dispose();
    } catch (e) { WATER_ENV = null; }
  })();
  function makeSpring(seed) {
    var g = new THREE.Group();
    var bank = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 1.0, 0.09, 18), springBankMat);
    bank.position.y = 0.045; g.add(bank);
    springWaterMat = new THREE.MeshStandardMaterial({
      map: waterTex, normalMap: waterRippleTex, color: 0xc2d4d8, roughness: 0.16, metalness: 0.12,
      envMap: WATER_ENV || null, envMapIntensity: 1.2, transparent: true, opacity: 0.9,
      emissive: 0x08161f, emissiveIntensity: 0.35
    });
    if (springWaterMat.normalScale) springWaterMat.normalScale.set(0.85, 0.85);
    var water = new THREE.Mesh(new THREE.CircleGeometry(0.68, 28), springWaterMat);
    water.rotation.x = -Math.PI / 2; water.position.y = 0.095; water.renderOrder = 2; g.add(water);
    springMossMat = new THREE.MeshStandardMaterial({ map: mossRingTex, transparent: true, depthWrite: false, roughness: 0.95, metalness: 0 });
    var mossRing = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.02, 28, 1), springMossMat);
    mossRing.rotation.x = -Math.PI / 2; mossRing.position.y = 0.094; mossRing.renderOrder = 1; g.add(mossRing);
    for (var i = 0; i < 9; i++) {
      var a = (i / 9) * Math.PI * 2 + seed * 0.4;
      var st = rockBlob(0.1 + (i % 3) * 0.028, seed + i, 1.0, 0.62, 0.9, Math.cos(a) * 0.82, 0.085, Math.sin(a) * 0.82, [0, i * 1.1, 0.2], i % 2 ? rockMat : rockDarkMat);
      g.add(st);
    }
    // 물가 풀 (v6: 풀잎 PBR 재질)
    var reedMat = naturalMat('grass', 'nature');
    for (var k = 0; k < 5; k++) {
      var ka = 1.2 + k * 0.5 + seed;
      var reed = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.42 + (k % 2) * 0.14, 4), reedMat);
      reed.position.set(Math.cos(ka) * 0.74, 0.24, Math.sin(ka) * 0.74);
      reed.rotation.set(Math.sin(ka) * 0.18, 0, -Math.cos(ka) * 0.18);
      g.add(reed);
    }
    return shadowOn(g);
  }
  function makeBerryBush(seed) {
    var g = new THREE.Group();
    var leaf = [mat(0x3c6342), mat(0x32553a), mat(0x4a744c)];
    var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, 0.4, 6), barkDarkMat);
    stem.position.y = 0.2; g.add(stem);
    [[-0.25, 0.46, 0.05, 0.27], [0.25, 0.48, -0.04, 0.26], [0, 0.66, 0, 0.3], [-0.1, 0.5, 0.2, 0.2], [0.12, 0.54, -0.2, 0.21]].forEach(function (b, i) {
      var m = rockBlob(b[3], seed + 20 + i, 1.0, 0.85, 1.0, b[0], b[1], b[2], [i * 0.4, i * 1.2, 0], leaf[i % 3]);
      g.add(m);
    });
    var berryMat = new THREE.MeshStandardMaterial({ color: 0xc93a32, roughness: 0.5, emissive: 0x2a0605 });
    for (var k = 0; k < 11; k++) {
      var a = k * 2.4 + seed, r = 0.25 + (k % 3) * 0.1;
      var berry = new THREE.Mesh(new THREE.SphereGeometry(0.052, 6, 5), berryMat);
      berry.position.set(Math.cos(a) * r, 0.45 + (k % 4) * 0.09, Math.sin(a) * r * 0.8 + 0.12);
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
  var glowMat, glow, fireLight, fireRingProc;
  (function buildFire() {
    // 돌 테두리 (v5: GLB campfire_stones 를 불러오면 그걸로 교체하고 이 절차적 돌무리는 숨긴다)
    fireRingProc = new THREE.Group();
    fireGroup.add(fireRingProc);
    for (var i = 0; i < 11; i++) {
      var a = (i / 11) * Math.PI * 2 + 0.15;
      var st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14 + (i % 3) * 0.022, 0), i % 2 ? rockMat : rockDarkMat);
      st.position.set(Math.cos(a) * 0.52, 0.075, Math.sin(a) * 0.52);
      st.scale.set(1, 0.74, 1);
      st.rotation.set(i * 0.7, i * 1.3, 0.4);
      st.castShadow = true;
      fireRingProc.add(st);
    }
    // 장작 — 가운데로 기댄 통나무 5개 (겉은 껍질, 잘린 단면은 밝은 나무결)
    for (var j = 0; j < 5; j++) {
      var ja = j * 1.257 + 0.3;
      var log = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.075, 0.74, 7), [barkMat, endGrainMat, endGrainMat]);
      log.position.set(Math.cos(ja) * 0.3, 0.22, Math.sin(ja) * 0.3);
      log.rotation.z = Math.cos(ja) * 0.52;
      log.rotation.x = -Math.sin(ja) * 0.52;
      log.castShadow = true;
      fireGroup.add(log);
    }
    // 숯·불씨 덩어리
    for (var e = 0; e < 7; e++) {
      var ea = e * 0.9, er = 0.08 + (e % 3) * 0.07;
      var em = new THREE.Mesh(new THREE.DodecahedronGeometry(0.05 + (e % 2) * 0.015, 0), coalsMat);
      em.position.set(Math.cos(ea) * er, 0.06, Math.sin(ea) * er);
      fireGroup.add(em);
    }
    // 불꽃 스프라이트: 바깥 주황 → 가운데 호박 → 속 노랑
    var s1 = flameSprite(0xff7a24, 0.74, 1.26, 0.84); s1.position.set(0, 0.62, 0);
    var s2 = flameSprite(0xff8c2e, 0.52, 0.98, 0.8); s2.position.set(0.09, 0.54, 0.05);
    var s3 = flameSprite(0xff5f1a, 0.46, 0.86, 0.68); s3.position.set(-0.09, 0.5, -0.04);
    var s4 = flameSprite(0xffc24a, 0.4, 0.78, 0.85); s4.position.set(0, 0.46, 0.02);
    var s5 = flameSprite(0xffe9a8, 0.24, 0.52, 0.95); s5.position.set(0, 0.38, 0.03);
    flameGroup.add(s1, s2, s3, s4, s5);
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
    var charMat = new THREE.MeshStandardMaterial({ map: barkTex, color: 0x3a3430, flatShading: true, roughness: 1 });
    var charMat2 = new THREE.MeshStandardMaterial({ map: barkTex, color: 0x4c433d, flatShading: true, roughness: 1 });
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.38, 2.3, 8, 2), charMat);
    trunk.position.y = 1.15; burnTree.add(trunk);
    var br1 = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 1.0, 6), charMat2);
    br1.position.set(0.52, 1.85, 0); br1.rotation.z = -0.95; burnTree.add(br1);
    var br2 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.9, 6), charMat2);
    br2.position.set(-0.45, 2.05, 0.05); br2.rotation.z = 0.9; burnTree.add(br2);
    var br3 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.8, 6), charMat);
    br3.position.set(0.1, 2.45, -0.1); br3.rotation.z = -0.25; br3.rotation.x = 0.3; burnTree.add(br3);
    // 타는 가지 잎 대신 불꽃 스프라이트 덩어리들
    var specs = [
      [0, 2.72, 0, 0.62, 1.05, 0xff6a1c, 0.9],
      [0.06, 3.05, 0, 0.44, 0.82, 0xffa235, 0.9],
      [0, 3.24, 0, 0.28, 0.56, 0xffe08a, 0.95],
      [0.66, 2.32, 0, 0.4, 0.74, 0xff7a22, 0.86],
      [-0.54, 2.44, 0.05, 0.38, 0.7, 0xff8a28, 0.86],
      [0.2, 1.55, 0.25, 0.34, 0.62, 0xff7a22, 0.85],
      [-0.16, 1.2, 0.26, 0.3, 0.52, 0xffa235, 0.85]
    ];
    specs.forEach(function (s, i) {
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: s[5], transparent: true, opacity: s[6], blending: THREE.AdditiveBlending, depthWrite: false }));
      sp.position.set(s[0], s[1], s[2]);
      sp.scale.set(s[3], s[4], 1);
      sp.userData = { bx: s[0], by: s[1], ph: i * 1.7, amp: 0.12 + (i % 3) * 0.05, w: s[3], h: s[4] };
      burnFlames.add(sp);
      burnFlameParts.push(sp);
    });
    burnFlames.visible = false;
    burnTree.add(burnFlames);
    burnLight.position.set(0, 2.3, 0.3);
    burnTree.add(burnLight);
    shadowOn(burnTree);
    burnTree.visible = false;
  })();

  // ── 사람(주인공) — v9: 둥근 눈사람·인형 실루엣을 걷어내고 각진 인간 체형으로 재구축 ──
  //   · 각진 사각뿔대(어깨 패드·가슴·허리·골반·장화·턱) + 관절 피벗(어깨·팔꿈치·엉덩이·무릎·목).
  //   · 가죽 튜닉·허리띠·부츠·털 숄·머리카락·얼굴 윤곽·손에 든 돌도끼(없으면 몽둥이).
  //   · 종족 체형 차이는 안쪽 charBody 배율로만 — 바깥 charGroup 스케일/회전은 tick 애니메이션이 그대로 쓴다.
  var CHAR_POS = new THREE.Vector3(1.08, 0, 1.55);
  var charGroup = new THREE.Group();
  var charBody = new THREE.Group();
  var charAxe = null, charClub = null, charSpear = null;
  var charCloth = null, charClothMat = null;
  // v7: 걷기·달리기·웅크리기 때 팔다리를 흔들 수 있게 어깨·엉덩이 관절(피벗)에 매단다 — v9: 무릎·팔꿈치·몸통·머리 관절 추가
  var charRig = { legL: null, legR: null, armL: null, armR: null,
                  kneeL: null, kneeR: null, elbowL: null, elbowR: null, torso: null, head: null };
  var charMats = {};
  var charBodyTribe = null;
  var charShape = {};   // v11: 체형 부위 참조(어깨·가슴·팔·허벅지·머리) — 종족마다 두께·너비를 다듬는다
  var ghostPool = [], ghostCursor = 0;
  // v9: 각진 사각뿔대 — 아래(밑면) 폭 wB×dB, 위 폭 wT×dT, 높이 h. 꼭짓점을 공유하지 않게 쪼개(crisp) 각진 면을 살린다
  function taperGeom(wB, dB, wT, dT, h) {
    var hbW = wB / 2, hbD = dB / 2, htW = wT / 2, htD = dT / 2;
    var v = [ -hbW, 0, -hbD,  hbW, 0, -hbD,  hbW, 0, hbD,  -hbW, 0, hbD,
              -htW, h, -htD,  htW, h, -htD,  htW, h, htD,  -htW, h, htD ];
    var idx = [ 0, 1, 2, 0, 2, 3,   4, 6, 5, 4, 7, 6,   0, 4, 5, 0, 5, 1,
                2, 6, 7, 2, 7, 3,   1, 5, 6, 1, 6, 2,   3, 7, 4, 3, 4, 0 ];
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(idx);
    g = g.toNonIndexed();
    g.computeVertexNormals();
    return g;
  }
  function taperBox(wB, dB, wT, dT, h, matr) {
    return new THREE.Mesh(taperGeom(wB, dB, wT, dT, h), matr);
  }
  // v9: 관절이 위(y=0), 팔다리가 아래로 뻗는 테이퍼 원기둥(6각 근육 면)
  function taperCyl(rTop, rBot, len, matr, seg, flatZ) {
    var g = new THREE.CylinderGeometry(rTop, rBot, len, seg || 6, 1);
    g.translate(0, -len / 2, 0);
    var m = new THREE.Mesh(g, matr);
    if (flatZ) m.scale.z = flatZ;
    return m;
  }
  var TRIBE_BODY_BUILD = {
    giant: { body: [1.24, 1.12, 1.20], shoulder: 1.18, chest: 1.12, arm: 1.24, leg: 1.22, hip: 1.08, waist: 1.00, head: 0.92, hair: 1.0, muscle: 1.28 },
    dwarf: { body: [0.84, 0.78, 0.84], shoulder: 0.82, chest: 0.80, arm: 0.78, leg: 0.82, hip: 0.84, waist: 0.82, head: 1.12, hair: 1.22, muscle: 0.50 },
    human: { body: [1.00, 1.00, 1.00], shoulder: 1.00, chest: 1.00, arm: 1.00, leg: 1.00, hip: 1.00, waist: 1.00, head: 1.00, hair: 1.00, muscle: 0.88 }
  };
  (function buildChar() {
    // v6: 피부·가죽·털결 PBR(색+노멀) — 지면·소품과 같은 야생 톤
    var skinMat = new THREE.MeshStandardMaterial({ map: scaleTex(skinPBR.color, 2, 2), normalMap: scaleTex(skinPBR.normal, 2, 2), color: 0xbd9068, roughness: 0.82, metalness: 0 });
    var tunicMat = new THREE.MeshStandardMaterial({ map: scaleTex(leatherPBR.color, 3, 3), normalMap: scaleTex(leatherPBR.normal, 3, 3), color: 0x916b45, roughness: 0.95, metalness: 0 });
    tunicMat.normalScale.set(0.7, 0.7);
    var furMatC = new THREE.MeshStandardMaterial({ map: scaleTex(furPBR.color, 3, 3), normalMap: scaleTex(furPBR.normal, 3, 3), color: 0x9a8468, roughness: 0.98, metalness: 0 });
    furMatC.normalScale.set(0.55, 0.55);
    var darkMat = new THREE.MeshStandardMaterial({ color: 0x2a211a, roughness: 0.95 });
    var pantsMat = new THREE.MeshStandardMaterial({ map: scaleTex(leatherPBR.color, 3, 3), normalMap: scaleTex(leatherPBR.normal, 3, 3), color: 0x6c5540, roughness: 0.96, metalness: 0 });
    var bootMat = new THREE.MeshStandardMaterial({ map: scaleTex(leatherPBR.color, 2, 2), normalMap: scaleTex(leatherPBR.normal, 2, 2), color: 0x503d29, roughness: 0.9, metalness: 0 });
    var hairMat = new THREE.MeshStandardMaterial({ color: 0x2e2118, roughness: 0.92 });
    var eyeMat = new THREE.MeshStandardMaterial({ color: 0x120c08, roughness: 0.55 });
    var eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xd9d0c2, roughness: 0.6 });
    var trimMat = new THREE.MeshStandardMaterial({ color: 0x9c7b4a, roughness: 0.8 });
    charMats = { skin: skinMat, tunic: tunicMat, fur: furMatC, dark: darkMat, pants: pantsMat, boot: bootMat, hair: hairMat, eye: eyeMat, white: eyeWhiteMat };
    charBody.userData.ghostSkip = false;
    charGroup.add(charBody);

    // ── 다리: 엉덩이(hip) → 무릎(knee) → 발목 · 장화 ──
    [-1, 1].forEach(function (side) {
      var leg = new THREE.Group(); leg.position.set(side * 0.105, 0.84, 0); charBody.add(leg);
      var thigh = taperCyl(0.098, 0.070, 0.38, pantsMat, 6, 0.92); leg.add(thigh);
      charShape[side < 0 ? 'thighL' : 'thighR'] = thigh;
      var thighStrap = taperBox(0.155, 0.145, 0.16, 0.145, 0.045, darkMat); thighStrap.position.set(0, -0.205, 0.008); leg.add(thighStrap);
      var knee = new THREE.Group(); knee.position.set(0, -0.38, 0); leg.add(knee);
      var shin = taperCyl(0.064, 0.046, 0.37, pantsMat, 6, 0.92); knee.add(shin);
      charShape[side < 0 ? 'shinL' : 'shinR'] = shin;
      // 장화 통 — 각진 가죽 기둥 + 무릎 아래 털 깃
      var bootShaft = taperBox(0.118, 0.13, 0.104, 0.114, 0.31, bootMat); bootShaft.position.set(0, -0.365, 0.006); knee.add(bootShaft);
      var cuff = taperBox(0.142, 0.148, 0.124, 0.132, 0.05, furMatC); cuff.position.set(0, -0.085, 0.006); knee.add(cuff);
      // 장화 앞코 — 앞으로 길게 뻗은 각진 쐐기
      var foot = taperBox(0.10, 0.25, 0.096, 0.15, 0.088, bootMat); foot.position.set(0, -0.46, 0.048); knee.add(foot);
      var toeCap = taperBox(0.104, 0.05, 0.09, 0.04, 0.07, darkMat); toeCap.position.set(0, -0.455, 0.155); knee.add(toeCap);
      if (side < 0) { charRig.legL = leg; charRig.kneeL = knee; } else { charRig.legR = leg; charRig.kneeR = knee; }
    });

    // ── 골반 · 가죽 튜닉 자락 · 허리띠 · 가방 ──
    var pelvis = taperBox(0.285, 0.175, 0.30, 0.19, 0.16, pantsMat); pelvis.position.set(0, 0.80, 0); charBody.add(pelvis);
    var skirt = taperBox(0.40, 0.285, 0.30, 0.20, 0.25, tunicMat); skirt.position.set(0, 0.74, 0); charBody.add(skirt);
    var skirtTrim = taperBox(0.415, 0.30, 0.405, 0.29, 0.035, furMatC); skirtTrim.position.set(0, 0.74, 0); charBody.add(skirtTrim);
    var belt = taperBox(0.325, 0.215, 0.33, 0.22, 0.07, darkMat); belt.position.set(0, 0.925, 0); charBody.add(belt);
    charShape.pelvis = pelvis; charShape.skirt = skirt; charShape.skirtTrim = skirtTrim; charShape.belt = belt;
    var buckle = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.066, 0.03), trimMat); buckle.position.set(0, 0.955, 0.112); buckle.rotation.z = Math.PI / 4; charBody.add(buckle);
    var pouch = taperBox(0.085, 0.065, 0.075, 0.055, 0.105, furMatC); pouch.position.set(0.165, 0.855, 0.035); pouch.rotation.z = 0.10; charBody.add(pouch);

    // ── 몸통: 허리 → 가슴 → 어깨 (위로 갈수록 넓어지는 각진 V형) ──
    var torso = new THREE.Group(); torso.position.set(0, 0.99, 0); charBody.add(torso); charRig.torso = torso;
    var waist = taperBox(0.275, 0.18, 0.30, 0.195, 0.10, tunicMat); torso.add(waist);
    var chest = taperBox(0.30, 0.195, 0.435, 0.265, 0.29, tunicMat); chest.position.y = 0.10; torso.add(chest);
    var yoke = taperBox(0.445, 0.265, 0.50, 0.25, 0.10, tunicMat); yoke.position.y = 0.39; torso.add(yoke);
    charShape.waist = waist; charShape.chest = chest; charShape.yoke = yoke;
    // 가슴 가죽 끈(가로·대각선)
    var chestBand = taperBox(0.30, 0.022, 0.325, 0.022, 0.04, darkMat); chestBand.position.set(0, 0.155, 0.112); torso.add(chestBand);
    var strapD = taperBox(0.05, 0.022, 0.05, 0.022, 0.46, darkMat); strapD.position.set(-0.02, 0.05, 0.127); strapD.rotation.z = -0.64; torso.add(strapD);
    // 털 숄(어깨 망토) — 어깨 위로 비스듬히 내려앉는 각진 털 판 + 양어깨 털 cap + 앞깃 V자 + 등 뒤 깃
    var mantleB = taperBox(0.52, 0.32, 0.40, 0.22, 0.13, furMatC); mantleB.position.set(0, 0.345, 0); torso.add(mantleB);
    charShape.mantleB = mantleB;
    [-1, 1].forEach(function (s) {
      var cap = taperBox(0.13, 0.29, 0.065, 0.19, 0.075, furMatC); cap.position.set(s * 0.262, 0.44, 0.0); cap.rotation.z = s * -0.34; torso.add(cap);
      var tail = taperBox(0.15, 0.12, 0.11, 0.09, 0.22, furMatC); tail.position.set(s * 0.14, 0.27, -0.135); tail.rotation.x = -0.20; torso.add(tail);
      var lap = taperBox(0.072, 0.034, 0.055, 0.03, 0.23, furMatC); lap.position.set(s * 0.085, 0.235, 0.122); lap.rotation.z = s * 0.20; lap.rotation.x = 0.05; torso.add(lap);
    });

    // ── 목 · 머리(각진 턱 + 콧등 + 눈썹 + 머리카락) ──
    var headG = new THREE.Group(); headG.position.set(0, 0.485, 0.005); torso.add(headG); charRig.head = headG;
    charShape.headG = headG;
    var neck = taperCyl(0.046, 0.054, 0.105, skinMat, 6); neck.position.y = 0.10; headG.add(neck);
    var skull = new THREE.Mesh(new THREE.SphereGeometry(0.108, 7, 6), skinMat);
    skull.position.set(0, 0.205, 0.005); skull.scale.set(0.95, 1.08, 1.02); headG.add(skull);
    charShape.skull = skull;
    var jaw = taperBox(0.098, 0.10, 0.152, 0.15, 0.095, skinMat); jaw.position.set(0, 0.09, 0.014); headG.add(jaw);
    var brow = taperBox(0.168, 0.035, 0.155, 0.045, 0.028, skinMat); brow.position.set(0, 0.228, 0.078); brow.rotation.x = 0.16; headG.add(brow);
    [-1, 1].forEach(function (s) {
      var ew = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.020, 0.012), eyeWhiteMat); ew.position.set(s * 0.043, 0.208, 0.096); headG.add(ew);
      var ep = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.012), eyeMat); ep.position.set(s * 0.043, 0.208, 0.102); headG.add(ep);
      var eb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.014), hairMat); eb.position.set(s * 0.043, 0.231, 0.099); eb.rotation.z = s * -0.16; headG.add(eb);
      var ear = taperBox(0.018, 0.036, 0.024, 0.046, 0.062, skinMat); ear.position.set(s * 0.102, 0.16, -0.004); headG.add(ear);
    });
    var nose = taperBox(0.028, 0.046, 0.034, 0.028, 0.062, skinMat); nose.position.set(0, 0.148, 0.096); nose.rotation.x = -0.22; headG.add(nose);
    var mouth = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.008, 0.01), darkMat); mouth.position.set(0, 0.118, 0.086); headG.add(mouth);
    var hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.117, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.52), hairMat);
    hairTop.position.set(0, 0.214, 0.002); hairTop.scale.set(0.99, 1.08, 1.05); headG.add(hairTop);
    var hairBack = new THREE.Mesh(new THREE.CylinderGeometry(0.107, 0.094, 0.17, 7), hairMat);
    hairBack.position.set(0, 0.175, -0.036); hairBack.scale.set(0.97, 1, 0.84); headG.add(hairBack);
    charShape.hairTop = hairTop; charShape.hairBack = hairBack;
    [[-0.06, 0.258, 0.03, -0.45, 0.4], [0.03, 0.278, -0.01, -0.6, 0.1], [-0.02, 0.268, 0.072, -0.3, 0.2]].forEach(function (t) {
      var tuft = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.10, 4), hairMat);
      tuft.position.set(t[0], t[1], t[2]); tuft.rotation.set(t[3], 0, t[4]); headG.add(tuft);
    });

    // ── 팔: 어깨(shoulder) → 팔꿈치(elbow) → 손 + 가죽 보호대 ──
    [-1, 1].forEach(function (s) {
      var arm = new THREE.Group(); arm.position.set(s * 0.268, 0.415, 0.005); torso.add(arm);
      var upper = taperCyl(0.060, 0.050, 0.27, skinMat, 6); upper.scale.set(1.08, 1, 1); arm.add(upper);
      var sleeve = taperBox(0.125, 0.125, 0.098, 0.098, 0.115, tunicMat); sleeve.position.set(0, -0.10, 0); arm.add(sleeve);
      var elbow = new THREE.Group(); elbow.position.set(0, -0.27, 0); arm.add(elbow);
      var fore = taperCyl(0.048, 0.038, 0.25, skinMat, 6); elbow.add(fore);
      var bracer = taperBox(0.094, 0.094, 0.078, 0.078, 0.15, bootMat); bracer.position.set(0, -0.215, 0); elbow.add(bracer);
      var hand = taperBox(0.062, 0.064, 0.072, 0.072, 0.085, skinMat); hand.position.set(0, -0.335, 0.006); elbow.add(hand);
      arm.rotation.z = s * 0.14;
      if (s < 0) { charRig.armL = arm; charRig.elbowL = elbow; } else { charRig.armR = arm; charRig.elbowR = elbow; }
    });
    // v11: 체형 근육 디테일 — 종족마다 크기·두께가 달라진다(거인 근육질 · 소인 날렵 · 평인 균형)
    charShape.muscles = [];
    function addMuscle(grp, geo, matr, x, y, z, sx, sy, sz, kind) {
      var m = new THREE.Mesh(geo, matr);
      m.position.set(x, y, z); m.scale.set(sx, sy, sz);
      m.userData.baseVec = new THREE.Vector3(sx, sy, sz);
      m.userData.basePos = new THREE.Vector3(x, y, z);
      m.userData.muscleKind = kind || '';
      grp.add(m); charShape.muscles.push(m);
      return m;
    }
    addMuscle(torso, new THREE.SphereGeometry(0.085, 8, 6), tunicMat, -0.088, 0.255, 0.118, 1.15, 0.72, 0.52, 'pec');
    addMuscle(torso, new THREE.SphereGeometry(0.085, 8, 6), tunicMat, 0.088, 0.255, 0.118, 1.15, 0.72, 0.52, 'pec');
    addMuscle(torso, new THREE.SphereGeometry(0.082, 7, 6), furMatC, -0.285, 0.435, 0.0, 1.0, 0.9, 1.05, 'delt');
    addMuscle(torso, new THREE.SphereGeometry(0.082, 7, 6), furMatC, 0.285, 0.435, 0.0, 1.0, 0.9, 1.05, 'delt');
    [-1, 1].forEach(function (s) {
      var armG = s < 0 ? charRig.armL : charRig.armR;
      addMuscle(armG, new THREE.SphereGeometry(0.062, 7, 6), skinMat, 0, -0.135, 0.018, 0.95, 1.35, 0.85, 'bicep');
      var legG = s < 0 ? charRig.legL : charRig.legR;
      addMuscle(legG, new THREE.SphereGeometry(0.075, 7, 6), pantsMat, 0, -0.15, 0.05, 0.95, 1.45, 0.7, 'quad');
    });
    // 돌도끼 — 자루(목재) · 돌머리(각진 다면체) · 가죽 끈. 없으면 몽둥이를 든다
    charAxe = new THREE.Group();
    var handle = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.028, 0.72, 6), woodDarkMat);
    handle.position.y = 0.16; charAxe.add(handle);
    var headStone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.105, 0), rockDarkMat);
    headStone.scale.set(1.35, 0.82, 0.42); headStone.position.set(0.085, 0.44, 0); headStone.rotation.z = -0.35; charAxe.add(headStone);
    var cord1 = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.05, 6), furMatC); cord1.position.set(0, 0.455, 0); charAxe.add(cord1);
    var cord2 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.04, 6), furMatC); cord2.position.set(0, 0.405, 0); charAxe.add(cord2);
    charAxe.position.set(0, -0.33, 0.03); charAxe.rotation.z = -0.36; charAxe.visible = false; charAxe.userData.ghostSkip = true;
    charRig.elbowR.add(charAxe);
    // v15: 돌창 — 긴 자루 끝에 뾰족한 돌촉. 기본 무기로 손에 쥔다
    charSpear = new THREE.Group();
    var spShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.024, 1.22, 6), woodDarkMat);
    spShaft.position.y = 0.40; charSpear.add(spShaft);
    var spTip = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.20, 5), rockDarkMat);
    spTip.position.y = 1.08; charSpear.add(spTip);
    var spBind = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.07, 6), furMatC);
    spBind.position.y = 0.96; charSpear.add(spBind);
    charSpear.position.set(0, -0.33, 0.03); charSpear.rotation.set(0.14, 0, -0.06); charSpear.visible = false; charSpear.userData.ghostSkip = true;
    charRig.elbowR.add(charSpear);
    charClub = new THREE.Group();
    var clubShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.025, 0.62, 6), woodDarkMat); clubShaft.position.y = 0.20; charClub.add(clubShaft);
    var clubKnob = new THREE.Mesh(new THREE.DodecahedronGeometry(0.075, 0), rockDarkMat); clubKnob.position.y = 0.49; clubKnob.scale.set(1, 1.15, 1); charClub.add(clubKnob);
    charClub.position.set(0, -0.33, 0.03); charClub.rotation.z = -0.36; charClub.visible = true; charClub.userData.ghostSkip = true;
    charRig.elbowR.add(charClub);
    // v3: 종족 의복을 입으면 몸 뒤에 두르개가 보인다
    // v9: 두르개 — 등에 두르는 가죽 망토(두 쪽으로 갈라진 판). 등 뒤에서 몸을 덮되 팔·다리는 보이게
    charClothMat = new THREE.MeshStandardMaterial({ map: scaleTex(canvasPBR.color, 4, 2), normalMap: scaleTex(canvasPBR.normal, 4, 2), color: 0x8a6a48, roughness: 0.96, side: THREE.DoubleSide });
    charCloth = new THREE.Group();
    [-1, 1].forEach(function (s) {
      var panel = new THREE.Mesh(taperGeom(0.175, 0.035, 0.125, 0.07, 0.56), charClothMat);
      panel.position.set(s * 0.085, 0.76, -0.135); panel.rotation.x = -0.17; panel.rotation.z = s * -0.05; panel.rotation.y = s * 0.12;
      charCloth.add(panel);
    });
    charCloth.visible = false;
    charCloth.userData.ghostSkip = true;
    charBody.add(charCloth);
    shadowOn(charGroup);
    charGroup.position.copy(CHAR_POS);
    charGroup.rotation.y = -0.3;
    charGroup.scale.setScalar(1.12);
    scene.add(charGroup);
    applyTribeBody();
  })();
  // v11: 3종족 체형을 뚜렷하게 — 거인(묵직한 근육질: 넓은 각진 어깨·두툼한 가슴·팔·허벅지) ·
  //       소인(호빗처럼 아담하지만 날렵·슬림) · 평인(균형 잡힌 현대인 체형). 전원 사람.
  //       키 높이(y)만 종족 배율을 그대로 쓰고, 부위별 두께·너비(x/z)로 실루엣을 가른다.
  function applyTribeBody() {
    var t = state.tribe || 'human';
    var BB = TRIBE_BODY_BUILD || {};
    var b = BB[t] || BB.human || { body: [1, 1, 1], shoulder: 1, chest: 1, arm: 1, leg: 1, hip: 1, waist: 1, head: 1, hair: 1, muscle: 1 };
    charBody.scale.set(b.body[0], b.body[1], b.body[2]);
    var cs = charShape;
    if (cs.yoke) cs.yoke.scale.set(b.shoulder, 1, b.chest);
    if (cs.mantleB) cs.mantleB.scale.set(b.shoulder, 1, b.chest);
    if (cs.chest) cs.chest.scale.set(b.chest, 1, b.chest);
    if (cs.waist) cs.waist.scale.set(b.waist, 1, b.waist);
    if (cs.pelvis) cs.pelvis.scale.set(b.hip, 1, b.hip);
    if (cs.skirt) cs.skirt.scale.set(b.hip, 1, b.hip);
    if (cs.skirtTrim) cs.skirtTrim.scale.set(b.hip, 1, b.hip);
    if (cs.belt) cs.belt.scale.set(b.hip, 1, b.hip);
    if (cs.headG) cs.headG.scale.set(b.head, 1, b.head);
    if (cs.hairTop) cs.hairTop.scale.set(0.99 * b.hair, 1.08, 1.05 * b.hair);
    if (cs.hairBack) cs.hairBack.scale.set(0.97 * b.hair, 1, 0.84 * b.hair);
    if (charRig.armL) { charRig.armL.position.x = -0.268 * b.shoulder; charRig.armL.scale.set(b.arm, 1, b.arm); }
    if (charRig.armR) { charRig.armR.position.x = 0.268 * b.shoulder; charRig.armR.scale.set(b.arm, 1, b.arm); }
    if (charRig.legL) charRig.legL.scale.set(b.leg, 1, b.leg);
    if (charRig.legR) charRig.legR.scale.set(b.leg, 1, b.leg);
    (cs.muscles || []).forEach(function (m) {
      var v = m.userData.baseVec;
      m.scale.set(v.x * b.muscle, v.y * b.muscle, v.z * b.muscle);
      var bp = m.userData.basePos, k = m.userData.muscleKind;
      if (k === 'pec') { m.position.x = bp.x * b.chest; m.position.z = bp.z * b.chest; }
      else if (k === 'delt') { m.position.x = bp.x * b.shoulder; m.position.z = bp.z * b.chest; }
    });
    charBodyTribe = t;
    rebuildGhosts();
  }
  // ── v15(F-04): 무기 체계 — 기본 무기 = 돌창(탭 찌르기 / 꾹 누르면 투척 → 부러지면 돌도끼로 자동 전환) ──
  var WEAPON_KEY = 'tp.weapon';
  var SPEAR_MELEE = { add: 1, kb: 0.45, arcR: 1.95, arcDot: 0.42 };
  function spearOwned() { return state.spear === 'ready'; }
  function axeOwned() { return C.axeUsable(state); }
  function currentWeapon() {
    var w = store.get(WEAPON_KEY);
    if (w === 'axe' && axeOwned()) return 'axe';
    if (w === 'spear' && spearOwned()) return 'spear';
    if (spearOwned()) return 'spear';       // 기본 무기 = 돌창
    if (axeOwned()) return 'axe';
    return 'fist';
  }
  function weaponLabel(w) { return w === 'spear' ? '돌창' : (w === 'axe' ? (state.polishedAxe ? '간석기 도끼' : '돌도끼') : '맨손'); }
  function weaponIco(w) { return w === 'spear' ? '🗡️' : (w === 'axe' ? '🪓' : '✊'); }
  function ownedWeapons() {
    var list = [];
    if (spearOwned()) list.push('spear');
    if (axeOwned()) list.push('axe');
    return list;
  }
  function updateWeaponBtn() {
    var w = currentWeapon();
    var ico = document.getElementById('rt-swap-ico'), lbl = document.getElementById('rt-swap-lbl'), btn = document.getElementById('rt-swap');
    if (ico) ico.textContent = weaponIco(w);
    if (lbl) lbl.textContent = weaponLabel(w);
    if (btn) {
      btn.classList.toggle('only-one', ownedWeapons().length < 2);
      btn.setAttribute('aria-label', '무기 교체 — 지금 ' + weaponLabel(w));
      btn.setAttribute('data-weapon', w);
    }
  }
  function swapWeapon() {
    var owned = ownedWeapons();
    if (owned.length < 2) {
      var w0 = currentWeapon();
      toast(w0 === 'spear' ? '🗡️ 돌창뿐이다 — 돌도끼를 만들면 바꿔 들 수 있다' : (w0 === 'axe' ? '🪓 돌도끼뿐이다 — 돌창을 만들면 바꿔 들 수 있다' : '✊ 아직 무기가 없다 — 돌창이나 돌도끼를 만들자'), 2000);
      return currentWeapon();
    }
    var next = currentWeapon() === 'spear' ? 'axe' : 'spear';
    store.set(WEAPON_KEY, next);
    syncCharWeapon();
    if (battle.active && rt.phase === 'fight') rtToast(weaponIco(next) + ' ' + weaponLabel(next) + '로 바꿔 들었다', '', 900);
    else toast(weaponIco(next) + ' ' + weaponLabel(next) + '로 바꿔 들었다', 1200);
    return next;
  }
  function syncCharWeapon() {
    var w = currentWeapon();
    if (charAxe) charAxe.visible = (w === 'axe');
    if (charSpear) charSpear.visible = (w === 'spear');
    if (charClub) charClub.visible = (w === 'fist');
    updateWeaponBtn();
  }
  // v9: 관절을 기본 자세로 되돌린다 — 매 프레임 tick 이 여기서부터 자세를 쌓는다
  function resetRigPose() {
    var r = charRig;
    if (r.legL) r.legL.rotation.x = 0; if (r.legR) r.legR.rotation.x = 0;
    if (r.kneeL) r.kneeL.rotation.x = 0; if (r.kneeR) r.kneeR.rotation.x = 0;
    if (r.armL) { r.armL.rotation.x = 0; r.armL.rotation.z = -0.14; }
    if (r.armR) { r.armR.rotation.x = 0; r.armR.rotation.z = 0.14; }
    if (r.elbowL) r.elbowL.rotation.x = 0; if (r.elbowR) r.elbowR.rotation.x = 0;
    if (r.torso) { r.torso.rotation.x = 0; r.torso.rotation.y = 0; r.torso.rotation.z = 0; }
    if (r.head) { r.head.rotation.x = 0; r.head.rotation.y = 0; }
  }
  // v9: 구르기 잔상 — 현재 모습을 통째로 복제한 반투명 껍데기 2장(종족 색). 구를 때 charGroup 자리에 찍어 흐린다
  function rebuildGhosts() {
    for (var gi = 0; gi < ghostPool.length; gi++) { if (ghostPool[gi].parent) ghostPool[gi].parent.remove(ghostPool[gi]); }
    ghostPool = []; ghostCursor = 0;
    var tint = charBodyTribe === 'dwarf' ? 0x8fd8ff : (charBodyTribe === 'giant' ? 0xffc46a : 0xdfe9ff);
    for (var i = 0; i < 2; i++) {
      var mat = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0, depthWrite: false });
      var g = charGroup.clone(true);
      g.traverse(function (o) {
        if (o.isMesh) { o.material = mat; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 5; }
        if (o.userData && o.userData.ghostSkip) o.visible = false;
      });
      g.visible = false;
      g.userData = { life: 0, max: 0.26, mat: mat };
      scene.add(g);
      ghostPool.push(g);
    }
  }
  function spawnRollGhost(life) {
    if (!ghostPool.length) return;
    var g = ghostPool[ghostCursor]; ghostCursor = (ghostCursor + 1) % ghostPool.length;
    g.position.copy(charGroup.position); g.rotation.copy(charGroup.rotation); g.scale.copy(charGroup.scale);
    g.userData.life = life || 0.26; g.userData.max = life || 0.26; g.visible = true;
  }
  function updateGhosts(dt) {
    for (var i = 0; i < ghostPool.length; i++) {
      var g = ghostPool[i]; if (!g.visible) continue;
      g.userData.life -= dt;
      if (g.userData.life <= 0) { g.visible = false; g.userData.mat.opacity = 0; continue; }
      g.userData.mat.opacity = 0.20 * (g.userData.life / g.userData.max);
    }
  }

  // ── 들토끼 / 야생 멧돼지 (v3: 같은 몸을 멧돼지로 바꿔 쓴다) — v9: 둥근 덩어리에서 비율·관절이 살아 있는 들짐승으로 재구축 ──
  var RABBIT_POS = new THREE.Vector3(-0.78, 0, 1.32);
  var RABBIT_SCALE = 1.58;   // v9: 새 덜 둥근 들토끼 모델 — 2m 사람 옆에서도 들짐승으로 읽히게 살짝 키웠다
  var rabbit = new THREE.Group();
  var rTusks = null;
  var rabbitRig = { head: null, earL: null, earR: null, legL: null, legR: null, body: null, foreL: null, foreR: null };
  var rabbitMats = null;
  (function buildRabbit() {
    var fur = new THREE.MeshStandardMaterial({ map: scaleTex(furPBR.color, 3, 2), normalMap: scaleTex(furPBR.normal, 3, 2), color: 0x9c8670, roughness: 0.97, metalness: 0 });
    var light = new THREE.MeshStandardMaterial({ map: scaleTex(furPBR.color, 3, 2), normalMap: scaleTex(furPBR.normal, 3, 2), color: 0xc9b89e, roughness: 0.97, metalness: 0 });
    var dark = new THREE.MeshStandardMaterial({ color: 0x1e1712, roughness: 0.55 });
    var pink = new THREE.MeshStandardMaterial({ color: 0xa87a74, roughness: 0.88 });
    var body = new THREE.Group(); rabbit.add(body); rabbitRig.body = body;
    // 몸통 — 앞가슴은 좁고 엉덩이는 둥글게 솟은 토끼 비율(구체 + 각진 가슴)
    var torso = new THREE.Mesh(new THREE.SphereGeometry(0.23, 9, 7), fur);
    torso.scale.set(0.82, 0.9, 1.3); torso.position.set(0, 0.40, -0.03); body.add(torso);
    var backArch = new THREE.Mesh(new THREE.SphereGeometry(0.185, 8, 6), fur);
    backArch.scale.set(0.86, 0.8, 1.1); backArch.position.set(0, 0.46, -0.16); body.add(backArch);
    var chest = taperBox(0.25, 0.24, 0.20, 0.19, 0.22, light); chest.position.set(0, 0.29, 0.115); body.add(chest);
    var chestFur = new THREE.Mesh(new THREE.SphereGeometry(0.145, 8, 6), light);
    chestFur.scale.set(0.92, 1.0, 0.82); chestFur.position.set(0, 0.435, 0.175); body.add(chestFur);
    // 뒷다리 — 큰 허벅지(haunch) + 긴 발(hop 관절)
    [-1, 1].forEach(function (s) {
      var leg = new THREE.Group(); leg.position.set(s * 0.125, 0.27, -0.14); body.add(leg);
      var haunch = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), fur);
      haunch.scale.set(0.62, 1.05, 1.28); haunch.position.set(0, -0.02, -0.03); leg.add(haunch);
      var shin = taperCyl(0.062, 0.042, 0.17, fur, 6); shin.position.set(0, -0.14, 0.0); shin.rotation.x = -0.25; leg.add(shin);
      var foot = taperBox(0.082, 0.30, 0.068, 0.14, 0.06, fur); foot.position.set(0, -0.24, -0.05); leg.add(foot);
      var paw = taperBox(0.09, 0.075, 0.078, 0.06, 0.03, light); paw.position.set(0, -0.27, 0.085); leg.add(paw);
      if (s < 0) rabbitRig.legL = leg; else rabbitRig.legR = leg;
    });
    // 앞다리 — 가슴에서 곧게 선 가느다란 두 다리
    [-1, 1].forEach(function (s) {
      var fore = new THREE.Group(); fore.position.set(s * 0.085, 0.33, 0.205); body.add(fore);
      var fleg = taperCyl(0.042, 0.03, 0.22, fur, 6); fore.add(fleg);
      var fpaw = taperBox(0.072, 0.10, 0.058, 0.06, 0.045, light); fpaw.position.set(0, -0.245, 0.02); fore.add(fpaw);
      if (s < 0) rabbitRig.foreL = fore; else rabbitRig.foreR = fore;
    });
    // 머리 — 두개골 · 앞으로 좁아지는 주둥이 · 코 · 눈 · 볼 털
    var headG = new THREE.Group(); headG.position.set(0, 0.60, 0.255); body.add(headG); rabbitRig.head = headG;
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 9, 7), fur);
    head.scale.set(0.94, 0.9, 1.04); head.position.set(0, 0.02, 0); headG.add(head);
    var muzzle = taperBox(0.082, 0.07, 0.118, 0.10, 0.14, light); muzzle.position.set(0, -0.06, 0.03); muzzle.rotation.x = -Math.PI / 2; headG.add(muzzle);
    var nose = new THREE.Mesh(new THREE.DodecahedronGeometry(0.032, 0), pink); nose.position.set(0, -0.008, 0.185); nose.scale.set(1.1, 0.85, 0.8); headG.add(nose);
    [-1, 1].forEach(function (s) {
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 7, 5), dark); eye.position.set(s * 0.098, 0.035, 0.075); eye.scale.set(0.6, 1.05, 1); headG.add(eye);
      var glint = new THREE.Mesh(new THREE.SphereGeometry(0.011, 5, 4), new THREE.MeshBasicMaterial({ color: 0xfff2dc }));
      glint.position.set(s * 0.112, 0.05, 0.082); headG.add(glint);
      var cheek = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.13, 4), fur); cheek.position.set(s * 0.12, -0.03, 0.015); cheek.rotation.set(0, 0, s * 2.1); headG.add(cheek);
    });
    // 귀 — 길고 끝이 좁아지는 토끼 귀(피벗이 있어 쫑긋/납작하게 움직인다) + 안쪽 분홍
    [-1, 1].forEach(function (s) {
      var earP = new THREE.Group(); earP.position.set(s * 0.058, 0.125, -0.01); earP.rotation.set(-0.12, 0, s * 0.16); headG.add(earP);
      var ear = taperBox(0.06, 0.042, 0.028, 0.022, 0.42, fur); ear.position.set(0, 0, 0); earP.add(ear);
      var earIn = taperBox(0.028, 0.014, 0.012, 0.01, 0.31, pink); earIn.position.set(0, 0.03, 0.016); earP.add(earIn);
      earP.userData.ear = true;
      if (s < 0) rabbitRig.earL = earP; else rabbitRig.earR = earP;
    });
    // 멧돼지 귀 · 갈기 (멧돼지일 때만 보인다)
    var boarEars = new THREE.Group();
    [-1, 1].forEach(function (s) {
      var be = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 4), fur);
      be.position.set(s * 0.095, 0.115, 0.015); be.rotation.set(-0.15, 0, s * -0.5); boarEars.add(be);
    });
    for (var mi = 0; mi < 5; mi++) {
      var mane = new THREE.Mesh(new THREE.ConeGeometry(0.045 - mi * 0.004, 0.14, 4), fur);
      mane.position.set(0, 0.57 - mi * 0.035, 0.13 - mi * 0.105); mane.rotation.x = -0.55; boarEars.add(mane);
    }
    boarEars.visible = false; boarEars.userData.boarEar = true; body.add(boarEars);
    // 꼬리 — 각진 솜뭉치
    var tail = new THREE.Mesh(new THREE.IcosahedronGeometry(0.085, 0), light);
    tail.position.set(0, 0.42, -0.40); tail.scale.set(1.05, 1.05, 0.9); body.add(tail);
    // v3: 멧돼지의 엄니 (멧돼지 전투에서만 보인다)
    rTusks = new THREE.Group();
    [-1, 1].forEach(function (s) {
      var tk = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.18, 5), mat(0xe8e0cc));
      tk.position.set(s * 0.07, 0.585, 0.39); tk.rotation.set(-0.9, 0, s * -0.34); rTusks.add(tk);
      var tk2 = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.24, 5), mat(0xe8e0cc));
      tk2.position.set(s * 0.087, 0.085, 0.18); tk2.rotation.set(-0.55, 0, s * 0.9); headG.add(tk2); tk2.userData.boarTusk = true; tk2.visible = false;
    });
    rTusks.visible = false; rTusks.userData.boarTusk = true; body.add(rTusks);
    rabbitMats = { fur: fur, light: light, pink: pink, dark: dark };
    rabbit.userData.mats = rabbitMats;
    shadowOn(rabbit);
    rabbit.position.copy(RABBIT_POS);
    rabbit.scale.setScalar(RABBIT_SCALE);
    rabbit.rotation.y = 0.35;
    rabbit.visible = false;
    scene.add(rabbit);
  })();
  var rabbitEars = [];
  rabbit.traverse(function (o) { if (o.userData && o.userData.ear) { o.userData.baseRx = o.rotation.x; rabbitEars.push(o); } });

  // ═════════════════════ v9: 평화 구역(불빛 경계) · 불이 약해지면 들쥐부터 슬쓸 다가온다 ═════════════════════
  //  · 불이 타오르는 동안: 모닥불 빛 반경(SAFE_R) 안은 평화 구역 — 몬스터는 바깥쪽 사냥터(ARENA) 필드에 머문다.
  //  · 불이 약해지면: 들쥐들이 사냥터를 빠져나와 불빛 경계 바깥까지 기여 들어온다.
  //  · 불이 꺼지면: 들쥐가 더 가까이(불꺼진 모닥불 주변) 기어오고, 들토끼가 뒤따라 합류. (기존 원시 생태계 연쇄:
  //    ① 식량 냄새 → 들쥐·멧돼지 → ② 들쥐 냄새 → 여우·살쾡이 → ③ 소동 → 늑대. v9는 모델이 있는 들쥐·들토끼까지만,
  //    뒤 단계는 CRITTER_ORDER 로 확장 자리만 열어 둔다. 숫자는 일절 표시하지 않는다.)
  var SAFE_R_MAX = 4.4;
  var safeRing = new THREE.Mesh(new THREE.RingGeometry(0.885, 1.0, 56), new THREE.MeshBasicMaterial({ color: 0xffb066, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  safeRing.rotation.x = -Math.PI / 2; safeRing.position.y = 0.028; safeRing.visible = false; safeRing.renderOrder = 1; scene.add(safeRing);
  function safeRadius() {
    var fk = Math.max(0, Math.min(1, state.fire / D.fire.max));
    return SAFE_R_MAX * (0.5 + 0.5 * fk);
  }
  // v11: 지역별 소동물 팔레트 — 같은 생태계 규칙(작은 소동물 먼저 → 뒤따라 큰 소동물)이지만 생김새·이름이 지역마다 다르다
  var CRITTER_PAL = {
    meadow:  { mouse: { fur: 0x4a423a, belly: 0x7d7265, pink: 0xb08678, eye: 0xe8dcc0, model: 'mouse' },
               rabbit: { fur: 0x8a7a68, belly: 0xbfae94, eye: 0x0c0906, model: 'rabbit' } },
    wetland: { mouse: { fur: 0x3c3a32, belly: 0x6b6654, pink: 0xa58c7c, eye: 0xe8dcc0, model: 'mouse' },
               rabbit: { fur: 0x4f8f3a, belly: 0xc9d86a, eye: 0x141c0a, model: 'frog' } },
    desert:  { mouse: { fur: 0xc9a26a, belly: 0xe8d2a2, pink: 0xc49078, eye: 0x2a1c10, model: 'mouse' },
               rabbit: { fur: 0xc8a978, belly: 0xe9d4a8, eye: 0x1a120a, model: 'rabbit' } },
    snow:    { mouse: { fur: 0xe8ecf0, belly: 0xffffff, pink: 0xc9b0b0, eye: 0x3a2c2c, model: 'mouse' },
               rabbit: { fur: 0xeef2f6, belly: 0xffffff, eye: 0x2a2630, model: 'rabbit' } }
  };
  function makeMouseModel(pal) {
    pal = pal || CRITTER_PAL.meadow.mouse;
    var g = new THREE.Group();
    var furM = new THREE.MeshStandardMaterial({ color: pal.fur, roughness: 0.95 });
    var bellyM = new THREE.MeshStandardMaterial({ color: pal.belly, roughness: 0.95 });
    var pinkM = new THREE.MeshStandardMaterial({ color: pal.pink, roughness: 0.85 });
    var eyeM = new THREE.MeshBasicMaterial({ color: pal.eye || 0xe8dcc0 });
    var body = new THREE.Mesh(new THREE.SphereGeometry(0.085, 7, 5), furM); body.scale.set(0.85, 0.82, 1.5); body.position.set(0, 0.10, -0.02); g.add(body);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 5), furM); head.scale.set(0.9, 0.85, 1.15); head.position.set(0, 0.115, 0.125); g.add(head);
    var snout = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.075, 5), bellyM); snout.rotation.x = Math.PI / 2; snout.position.set(0, 0.098, 0.185); g.add(snout);
    var nose = new THREE.Mesh(new THREE.SphereGeometry(0.014, 5, 4), pinkM); nose.position.set(0, 0.098, 0.225); g.add(nose);
    [-1, 1].forEach(function (s) {
      var ear = new THREE.Mesh(new THREE.SphereGeometry(0.034, 6, 4), furM); ear.scale.set(1, 1.05, 0.38); ear.position.set(s * 0.045, 0.168, 0.085); ear.rotation.z = s * -0.25; g.add(ear);
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.010, 5, 4), eyeM); eye.position.set(s * 0.03, 0.125, 0.168); g.add(eye);
      var paw = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.02, 0.05), pinkM); paw.position.set(s * 0.05, 0.02, 0.09); g.add(paw);
      var hp = new THREE.Mesh(new THREE.SphereGeometry(0.036, 6, 4), furM); hp.scale.set(0.8, 0.9, 1.3); hp.position.set(s * 0.06, 0.045, -0.09); g.add(hp);
    });
    var tailPts = [new THREE.Vector3(0, 0.10, -0.14), new THREE.Vector3(0.05, 0.075, -0.27), new THREE.Vector3(0.12, 0.065, -0.38), new THREE.Vector3(0.20, 0.06, -0.46)];
    var tail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tailPts), 8, 0.010, 5, false), pinkM); g.add(tail);
    shadowOn(g);
    return g;
  }
  function makeAmbientRabbitModel(pal) {
    pal = pal || CRITTER_PAL.meadow.rabbit;
    var g = new THREE.Group();
    var furM = new THREE.MeshStandardMaterial({ color: pal.fur, roughness: 0.96 });
    var bellyM = new THREE.MeshStandardMaterial({ color: pal.belly, roughness: 0.96 });
    var body = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), furM); body.scale.set(0.82, 0.9, 1.35); body.position.set(0, 0.24, 0); g.add(body);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), furM); head.position.set(0, 0.40, 0.17); g.add(head);
    var muzzle = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.1, 5), bellyM); muzzle.rotation.x = Math.PI / 2; muzzle.position.set(0, 0.385, 0.25); g.add(muzzle);
    [-1, 1].forEach(function (s) {
      var ear = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 0.022), furM); ear.position.set(s * 0.038, 0.56, 0.14); ear.rotation.z = s * 0.14; ear.rotation.x = -0.12; g.add(ear);
      var haunch = new THREE.Mesh(new THREE.SphereGeometry(0.095, 7, 5), furM); haunch.scale.set(0.62, 1.0, 1.25); haunch.position.set(s * 0.085, 0.17, -0.09); g.add(haunch);
      var foot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.19), furM); foot.position.set(s * 0.085, 0.02, 0.02); g.add(foot);
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 5, 4), new THREE.MeshBasicMaterial({ color: pal.eye || 0x0c0906 })); eye.position.set(s * 0.06, 0.42, 0.24); g.add(eye);
    });
    var tail = new THREE.Mesh(new THREE.IcosahedronGeometry(0.055, 0), bellyM); tail.position.set(0, 0.27, -0.21); g.add(tail);
    shadowOn(g);
    return g;
  }
  // v11: 습지 소동물 — 개구리(폴짝 뛰는 뒷다리 · 불룩한 눈 · 초록 등)
  function makeFrogModel(pal) {
    pal = pal || CRITTER_PAL.wetland.rabbit;
    var g = new THREE.Group();
    var bodyM = new THREE.MeshStandardMaterial({ color: pal.fur, roughness: 0.72 });
    var bellyM = new THREE.MeshStandardMaterial({ color: pal.belly, roughness: 0.78 });
    var darkM = new THREE.MeshBasicMaterial({ color: pal.eye || 0x141c0a });
    var body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), bodyM);
    body.scale.set(1.05, 0.72, 1.25); body.position.set(0, 0.16, 0.02); g.add(body);
    var belly = new THREE.Mesh(new THREE.SphereGeometry(0.125, 7, 5), bellyM);
    belly.scale.set(1.0, 0.5, 1.05); belly.position.set(0, 0.085, 0.06); g.add(belly);
    [-1, 1].forEach(function (s) {
      var eyeBulge = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 5), bodyM); eyeBulge.position.set(s * 0.085, 0.30, 0.12); g.add(eyeBulge);
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 4), darkM); eye.position.set(s * 0.095, 0.325, 0.155); g.add(eye);
      var haunch = new THREE.Mesh(new THREE.SphereGeometry(0.085, 7, 5), bodyM);
      haunch.scale.set(0.72, 0.9, 1.2); haunch.position.set(s * 0.145, 0.11, -0.10); g.add(haunch);
      var foot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.17), bellyM); foot.position.set(s * 0.16, 0.015, 0.02); g.add(foot);
      var fore = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.14, 5), bodyM); fore.position.set(s * 0.1, 0.065, 0.15); fore.rotation.x = 0.5; g.add(fore);
    });
    shadowOn(g);
    return g;
  }
  // 기존 확정 생태계 순서(들쥐 → 들토끼 → 여우·살쾡이 → 늑대; 큰 놈은 용량·깊은 어둠 뒤) — v9는 앞의 둘만 모델
  var CRITTER_ORDER = ['mouse', 'rabbit', 'fox', 'lynx', 'wolf'];
  var CRITTER_CFG = {
    mouse: { n: 4, creep: 0.50, retreat: 1.5, stageAt: 1 },
    rabbit: { n: 2, creep: 0.62, retreat: 1.7, stageAt: 3 }
  };
  var critters = [], critterState = { darkT: 0, lastHint: 0, hintCd: 0 };
  function initCritters() {
    if (critters.length) return;
    var clC = C.climateOf(state);
    var palAll = CRITTER_PAL[clC.id] || CRITTER_PAL.meadow;
    var defs = clC.critters || [];
    CRITTER_ORDER.forEach(function (kind) {
      var cfg = CRITTER_CFG[kind]; if (!cfg) return;
      var def = null;
      for (var di = 0; di < defs.length; di++) { if (defs[di].kind === kind) { def = defs[di]; break; } }
      var pal = palAll[kind] || palAll.mouse;
      for (var i = 0; i < cfg.n; i++) {
        var g = pal.model === 'frog' ? makeFrogModel(pal) : (kind === 'mouse' ? makeMouseModel(pal) : makeAmbientRabbitModel(pal));
        g.visible = false; scene.add(g);
        var a = (i / cfg.n) * Math.PI * 2 + (kind === 'mouse' ? 0.4 : 1.7);
        var hr = ARENA.r - (kind === 'mouse' ? 0.55 + (i % 2) * 0.45 : 1.05);
        var hx = ARENA.x + Math.cos(a) * hr, hz = ARENA.z + Math.sin(a) * hr;
        critters.push({ kind: kind, name: def ? def.name : '들짐승', icon: def ? def.icon : '🐭', g: g, x: hx, z: hz, hx: hx, hz: hz, yaw: Math.atan2(FIRE_POS.x - hx, FIRE_POS.z - hz), t: i * 1.37, cyc: (i * 0.29) % 1, moving: false, spd: 0 });
      }
    });
  }
  // v11: 지역(기후)을 바꾸면 그 땅의 소동물로 갈아 끼운다
  function rebuildCrittersForClimate() {
    for (var ci = 0; ci < critters.length; ci++) { if (critters[ci].g && critters[ci].g.parent) critters[ci].g.parent.remove(critters[ci].g); }
    critters = []; critterState = { darkT: 0, lastHint: 0, hintCd: 0 };
    initCritters();
  }
  function updateCritters(dt, t) {
    initCritters();
    if (!critters.length) return;
    var fk = Math.max(0, Math.min(1, state.fire / D.fire.max));
    var on = state.opened && !!state.tribe && !battle.active && !opening.active;
    var stage = fk < 0.02 ? 3 : (fk < 0.42 ? 2 : (fk < 0.70 ? 1 : 0));
    if (on && stage === 3) critterState.darkT += dt; else critterState.darkT = Math.max(0, critterState.darkT - dt * 1.5);
    // 한 줄 안내(숫자 없음) — 단계가 바뀔 때 한 번씩 (v11: 그 지역 소동물 이름으로)
    var clCrit = C.climateOf(state).critters || [];
    var cSmall = clCrit[0] || { name: '들쥐', icon: '🐭' }, cMid = clCrit[1] || { name: '들토끼', icon: '🐇' };
    if (on && stage !== critterState.lastHint) {
      if (stage === 2) toast(cSmall.icon + ' 불빛이 줄자 ' + cSmall.name + '들이 어둠에서 슬쓸 기어 나온다… 불씨를 다시 키워 주자', 2800);
      else if (stage === 3) toast('🐭🐇 불이 꺼졌다 — ' + cSmall.name + '에 이어 ' + cMid.name + '도 거점으로 다가온다', 3000);
      critterState.lastHint = stage;
    }
    var sR = safeRadius();
    for (var i = 0; i < critters.length; i++) {
      var c = critters[i], cfg = CRITTER_CFG[c.kind];
      if (!on) { c.g.visible = false; continue; }
      c.g.visible = true;
      // 목표 거리(모닥불에서) — 평소엔 사냥터 자기 자리, 접근 단계에선 불빛 경계 바깥
      var active = (stage >= cfg.stageAt) || (c.kind === 'mouse' && stage === 2);
      var dxf = c.hx - FIRE_POS.x, dzf = c.hz - FIRE_POS.z, dl = Math.sqrt(dxf * dxf + dzf * dzf) || 1;
      var dirx = dxf / dl, dirz = dzf / dl;
      var tx, tz, spd;
      if (active) {
        var tr;
        if (c.kind === 'mouse') tr = stage === 3 ? Math.max(1.5, sR + 0.75 - critterState.darkT * 0.045) : sR + 0.55;
        else tr = stage === 3 ? Math.max(2.4, sR + 1.7 - critterState.darkT * 0.03) : sR + 2.6;
        tx = FIRE_POS.x + dirx * tr; tz = FIRE_POS.z + dirz * tr;
        spd = cfg.creep;
      } else {
        tx = c.hx; tz = c.hz; spd = cfg.retreat;
      }
      var mdx = tx - c.x, mdz = tz - c.z, md = Math.sqrt(mdx * mdx + mdz * mdz);
      // 종종걸음 — 접근 중에는 잠깐 걷고 잠깐 얼어붙는다. 사람이 코앞이면 얼어붙는다
      var pdx = player.x - c.x, pdz = player.z - c.z, pdist = Math.sqrt(pdx * pdx + pdz * pdz);
      c.t += dt; c.cyc += dt;
      var scared = active && pdist < (c.kind === 'mouse' ? 1.7 : 2.6);   // 다가오는 중일 때만 사람을 보고 엄어붙는다(돌아갈 땐 멈추지 않는다)
      c.moving = false;
      if (md > 0.12 && !scared) {
        var bursting = active && stage < 3 ? ((c.cyc % 1.0) < 0.55) : true;
        if (bursting) { c.moving = true; }
      }
      if (c.moving) {
        var mv = Math.min(md, spd * dt);
        c.x += mdx / md * mv; c.z += mdz / md * mv;
        c.yaw += wrapAngle(Math.atan2(mdx, mdz) - c.yaw) * (1 - Math.exp(-dt * 6));
      } else if (scared) {
        c.yaw += wrapAngle(Math.atan2(pdx, pdz) - c.yaw) * (1 - Math.exp(-dt * 5));
      } else if (active) {
        c.yaw += wrapAngle(Math.atan2(FIRE_POS.x - c.x, FIRE_POS.z - c.z) - c.yaw) * (1 - Math.exp(-dt * 3));
      }
      // 모델 배치 — 들쥐는 낮게 기듯 종종걸음, 들토끼는 가볍게 폴짝
      var hopY = 0, tilt = 0;
      if (c.kind === 'mouse') {
        hopY = c.moving ? Math.abs(Math.sin(t * 16 + i)) * 0.012 : 0.004 * Math.sin(t * 2.2 + i);
        tilt = c.moving ? Math.sin(t * 16 + i) * 0.06 : 0;
        c.g.scale.setScalar(1.0 + (stage === 3 ? 0.08 : 0));
      } else {
        hopY = c.moving ? Math.abs(Math.sin(t * 7.5 + i)) * 0.075 : 0;
        tilt = c.moving ? -0.10 : 0.04 * Math.sin(t * 2 + i);
      }
      c.g.position.set(c.x, hopY, c.z);
      c.g.rotation.set(tilt, c.yaw, c.kind === 'mouse' && c.moving ? Math.sin(t * 8 + i) * 0.08 : 0);
    }
  }

  // ── 작업대(제작 버튼의 3D 설거지) ──
  var workbenchProc = (function workbench() {
    var g = new THREE.Group();
    var top = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.62), woodMat); top.position.y = 0.46; g.add(top);
    [[-0.45, 0.2], [0.45, 0.2], [-0.45, -0.2], [0.45, -0.2]].forEach(function (p) {
      var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.42, 6), barkDarkMat); leg.position.set(p[0], 0.21, p[1]); g.add(leg);
    });
    var beam = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.08), barkDarkMat); beam.position.set(0, 0.16, 0.2); g.add(beam);
    var beam2 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.08), barkDarkMat); beam2.position.set(0, 0.16, -0.2); g.add(beam2);
    g.add(rockBlob(0.13, 44, 1.0, 0.8, 1.0, -0.28, 0.58, 0.05, [0.2, 0.6, 0], rockMat));
    var stoneB = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.14), rockDarkMat); stoneB.position.set(0.2, 0.56, -0.02); stoneB.rotation.y = 0.5; g.add(stoneB);
    var logW = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.42, 6), barkMat); logW.rotation.z = Math.PI / 2; logW.position.set(0.05, 0.56, 0.16); g.add(logW);
    shadowOn(g);
    g.position.set(-1.72, 0, 1.5);
    g.rotation.y = 0.5;
    scene.add(g);
    return g;
  })();

  // ── v3: 전진 거점 (세워졌을 때만 보인다) — 천막 · 작은 모닥불 ──
  var OUTPOST_POS = new THREE.Vector3(-2.8, 0, 2.28);
  var OUTPOST_CHAR_POS = new THREE.Vector3(-1.95, 0, 2.55);
  var outpostGroup = new THREE.Group();
  var outpostFlame = new THREE.Group();
  var outpostTentProc, outpostRingProc;
  (function buildOutpost() {
    outpostTentProc = new THREE.Group();
    outpostRingProc = new THREE.Group();
    outpostGroup.add(outpostTentProc);
    outpostGroup.add(outpostRingProc);
    var tentMat = new THREE.MeshStandardMaterial({ map: hideTex, color: 0xba9a74, roughness: 1, flatShading: true });
    var tent = new THREE.Mesh(new THREE.ConeGeometry(0.93, 1.52, 7), tentMat);
    tent.position.y = 0.76; outpostTentProc.add(tent);
    var door = new THREE.Mesh(new THREE.ConeGeometry(0.33, 0.86, 4), new THREE.MeshStandardMaterial({ color: 0x2c2118, roughness: 1, flatShading: true }));
    door.position.set(0, 0.43, 0.62); door.rotation.y = Math.PI / 4; outpostTentProc.add(door);
    [[0.22, 0.1], [-0.22, 0.1]].forEach(function (p) {
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 1.95, 6), barkDarkMat);
      pole.position.set(p[0], 0.86, -0.05); pole.rotation.z = p[0] > 0 ? -0.22 : 0.22; outpostTentProc.add(pole);
    });
    // 깔개(털 담요)
    var bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.72, 8), new THREE.MeshStandardMaterial({ map: furTex, color: 0xa1896c, roughness: 1, flatShading: true }));
    bedroll.rotation.z = Math.PI / 2; bedroll.scale.set(1, 1, 0.42); bedroll.position.set(-0.62, 0.06, 0.36); outpostTentProc.add(bedroll);
    // 작은 모닥불
    var fx = 0.95, fz = 0.35;
    for (var i = 0; i < 7; i++) {
      var a = (i / 7) * Math.PI * 2 + 0.2;
      var st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.1 + (i % 2) * 0.015, 0), i % 2 ? rockMat : rockDarkMat);
      st.position.set(fx + Math.cos(a) * 0.3, 0.06, fz + Math.sin(a) * 0.3);
      st.scale.set(1, 0.75, 1); st.rotation.set(i, i * 0.9, 0.3); outpostRingProc.add(st);
    }
    for (var lj = 0; lj < 3; lj++) {
      var la = lj * 2.09 + 0.4;
      var lg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.052, 0.5, 6), [barkMat, endGrainMat, endGrainMat]);
      lg.position.set(fx + Math.cos(la) * 0.14, 0.15, fz + Math.sin(la) * 0.14);
      lg.rotation.z = Math.cos(la) * 0.55; lg.rotation.x = -Math.sin(la) * 0.55; outpostGroup.add(lg);
    }
    var fo = flameSprite(0xff7a24, 0.36, 0.62, 0.85); fo.position.set(0, 0.36, 0);
    var fi = flameSprite(0xffd77a, 0.2, 0.4, 0.92); fi.position.set(0, 0.3, 0.02);
    outpostFlame.add(fo, fi);
    outpostFlame.position.set(fx, 0, fz); outpostFlame.visible = false; outpostGroup.add(outpostFlame);
    // (v4) 광원 수를 줄이려고 전진 거점 전용 점광원은 뺐다 — 본 모닥불 빛이 닿는다
    shadowOn(outpostGroup);
    outpostGroup.visible = false;
    outpostGroup.position.copy(OUTPOST_POS);
    scene.add(outpostGroup);
  })();

  // ═════════════════════ v7: 자유 이동 · 3인칭 따라가는 카메라 ═════════════════════
  //  · 사람 자리를 (player.x, player.z, player.yaw) 상태로 두고 키보드/조이스틱으로 직접 걷는다.
  //  · 카메라는 평상시 사람 뒤·위에서 부드럽게 따라오고(화면 오른쪽 드래그로 360° 회전),
  //    오프닝(타는 나무)과 전투 화면은 기존 전용 구도(camOpen*/camBattle)를 그대로 쓴다.
  //  · 거점 이동(campTravel)은 기존 도착 좌표(CHAR_POS / OUTPOST_CHAR_POS, x = -1.95)로 옮겨 흐름·테스트와 호환한다.
  var PLAYER_R = 0.30;
  // v8(15:09 지시): 기본 이동을 경쾌한 달리기 기준으로 올리고, 웅크리기일 때만 조용히 천천히
  var WALK_SPEED = 2.6, RUN_SPEED = 4.0, CROUCH_SPEED = 0.95, PRONE_SPEED = 0.5, GATHER_R = 3.2;
  // v11: 넓은 맵 — 반경 24.5m → v14: 반경 75m (연결형 대륙 한 조각: 거점·들판·숲·바위 지대·강·호수·사냥터)
  var BOUND_C = { x: 0, z: -0.35 }, BOUND_R = 75, CAM_BOUND_R = 78.5;
  // v9(22:25~22:26 지시): 거점(모닥불)과 분리된 전용 사냥터(전투 필드) — 모닥불에서 약 8.7m 떨어진 탁 트인 마른풀 초원
  var ARENA = { x: 7.4, z: 4.4, r: 3.7 };

  // ═════════════════════ v13: 온기 반경 · 밤 눈빛 · 부족민 · 돌창 투적 ═════════════════════
  // A1: 모닥불 온기 반경 — 지면에 번지는 따뜻한 빛 한 겹. 반경은 safeRadius()와 같은 값으로 묶는다(온기 = 안전 반경).
  var warmTex = makeRadialTexture([[0, 'rgba(255,180,96,0.58)'], [0.5, 'rgba(255,150,68,0.28)'], [0.85, 'rgba(255,132,54,0.11)'], [1, 'rgba(255,120,40,0)']]);
  var warmDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ map: warmTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  warmDisc.rotation.x = -Math.PI / 2; warmDisc.position.set(FIRE_POS.x, 0.034, FIRE_POS.z); warmDisc.renderOrder = 1; warmDisc.visible = false; scene.add(warmDisc);
  var warmInfo = { radius: 0, discR: 0, opacity: 0, pose: 0 };
  var warmT = 0, warmPoseAmt = 0;

  // A4: 풀숲 눈빛 — 밤에 사냥터 풀숲 가장자리에서 작은 점 2~4쌍이 번짝였다 사라진다 (낮 0, 불이 약할수록 늘어남)
  var nightEyes = { pairs: [], visible: false, count: 0 };
  (function buildNightEyes() {
    var eyeTex = makeRadialTexture([[0, 'rgba(255,250,220,1)'], [0.25, 'rgba(255,240,180,0.9)'], [0.6, 'rgba(220,200,120,0.25)'], [1, 'rgba(200,180,100,0)']]);
    var spots = [[-4.2, -2.0], [4.5, -2.7], [ARENA.x - 3.9, ARENA.z - 0.4], [ARENA.x + 0.4, ARENA.z + 4.0]];
    for (var i = 0; i < spots.length; i++) {
      var g = new THREE.Group();
      for (var s = -1; s <= 1; s += 2) {
        var m = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.085), new THREE.MeshBasicMaterial({ map: eyeTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xfff0b8 }));
        m.position.set(s * 0.075, 0.26 + (i % 2) * 0.08, 0);
        g.add(m);
      }
      g.position.set(spots[i][0], 0, spots[i][1]); g.visible = false; g.renderOrder = 3; scene.add(g);
      nightEyes.pairs.push({ g: g, phase: i * 1.7 + 0.5, rate: 0.62 + i * 0.19, mats: [g.children[0].material, g.children[1].material] });
    }
  })();
  function updateNightEyes(t) {
    var night = (state.weather === 'night') && state.opened && !battle.active && !opening.active;
    var fk = Math.max(0, Math.min(1, state.fire / D.fire.max));
    var want = !night ? 0 : (fk < 0.02 ? 4 : (fk < 0.42 ? 3 : 2));
    nightEyes.count = want; nightEyes.visible = want > 0;
    for (var i = 0; i < nightEyes.pairs.length; i++) {
      var p = nightEyes.pairs[i], on = night && i < want;
      p.g.visible = on;
      if (!on) { p.mats[0].opacity = 0; p.mats[1].opacity = 0; continue; }
      var ph = (t * p.rate + p.phase) % 4.6;
      var op = ph < 2.4 ? Math.sin(ph / 2.4 * Math.PI) : 0;
      op = Math.max(0, Math.min(1, op)) * (fk < 0.42 ? 0.95 : 0.8);
      p.mats[0].opacity = op; p.mats[1].opacity = op;
      p.g.position.y = 0.02 * Math.sin(t * 0.8 + p.phase);
      p.g.lookAt(player.x, 0.26, player.z);
    }
  }

  // A5: 부족민 — 기존 사람 리그(charBody)를 복제해 기후별 복식 색·체형으로. 말 대신 몸짓(웅크리기 → 손바닥 → 고기).
  var TRIBESMAN_WAIT = { x: -3.9, z: -1.1 };
  var TRIBESMAN_FIRE = { x: 0.98, z: -0.42 };
  var tribesman = { g: null, rig: {}, shelter: null, climate: null, x: TRIBESMAN_WAIT.x, z: TRIBESMAN_WAIT.z, moving: false, approachT: 0 };
  // ═════════════════════ v14: 필드 배회 몬스터 · 잠행 미끼 유인 ═════════════════════
  //  · 사냥 버튼으로 사냥터에 들어가기 전에, 넓은 맵 곳곳을 실제로 돌아다니는 짐승과 마주친다.
  //  · 웅크리기로 조용히 다가가 지방 미끼를 놓으면 냄새를 맡고 다가와 멈춘다 → 기습(첫 일격 ×1.5).
  var fieldMobs = [], fieldMobBattle = null;
  var FIELD_MOB_SPECS = [
    { kind: 'rabbit', x: -30, z: 18 }, { kind: 'rabbit', x: -27, z: 14 }, { kind: 'rabbit', x: -25, z: 23 },
    { kind: 'rabbit', x: -24, z: -30 }, { kind: 'rabbit', x: -19, z: -26 },
    { kind: 'rabbit', x: 30, z: -26 }, { kind: 'rabbit', x: 36, z: -22 },
    { kind: 'rabbit', x: 2, z: -42 }, { kind: 'rabbit', x: -5, z: -38 },
    { kind: 'rabbit', x: 0, z: 46 }, { kind: 'rabbit', x: 18, z: 30 },
    { kind: 'boar', x: -32, z: -34 }, { kind: 'boar', x: 28, z: -30 }, { kind: 'boar', x: -10, z: -46 },
    { kind: 'boar', x: 14, z: 40 }, { kind: 'boar', x: -38, z: 26 }
  ];
  function rebuildFieldMobs() {
    for (var i = 0; i < fieldMobs.length; i++) { if (fieldMobs[i].g && fieldMobs[i].g.parent) fieldMobs[i].g.parent.remove(fieldMobs[i].g); }
    fieldMobs = [];
    var cueBox = document.getElementById('mob-cues');
    if (cueBox) cueBox.innerHTML = '';
    var cl = C.climateOf(state);
    var palR = (CRITTER_PAL[cl.id] || CRITTER_PAL.meadow).rabbit || CRITTER_PAL.meadow.rabbit;
    var palB = { fur: 0x5a4a3c, belly: 0x8c7a64, eye: 0x140c06 };
    var rng = makeRng(7171);
    FIELD_MOB_SPECS.forEach(function (sp, i) {
      var g = makeAmbientRabbitModel(sp.kind === 'boar' ? palB : palR);
      g.traverse(function (o) { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });   // v14: 필드 짐승은 그림자 생략(성능)
      var s = sp.kind === 'boar' ? 1.75 : 1.0;
      g.scale.setScalar(s * (0.95 + rng() * 0.15));
      var x = sp.x + (rng() - 0.5) * 5, z = sp.z + (rng() - 0.5) * 5;
      g.position.set(x, 0, z);
      g.visible = false;
      scene.add(g);
      var cueEl = null;
      if (cueBox) { cueEl = document.createElement('div'); cueEl.className = 'mob-cue'; cueEl.innerHTML = '<b class="mc-in"></b>'; cueBox.appendChild(cueEl); }
      fieldMobs.push({ kind: sp.kind, g: g, x: x, z: z, hx: x, hz: z, tx: x, tz: z, yaw: rng() * 6.28, t: i * 1.3,
        state: 'wander', wait: 0.5 + rng() * 2.4, baitT: 0, fleeT: 0, scale: s, cueEl: cueEl, cue: '', baitPhase: '', checkT: 0 });
    });
  }
  function fieldMobNearest(maxD) {
    var best = null, bd = maxD || 2.6;
    for (var i = 0; i < fieldMobs.length; i++) {
      var m = fieldMobs[i];
      if (!m.g.visible) continue;
      var d = Math.hypot(m.x - player.x, m.z - player.z);
      if (d <= bd) { bd = d; best = m; }
    }
    return best;
  }
  function updateFieldMobs(dt, t) {
    if (!fieldMobs.length || fieldMobs.length !== FIELD_MOB_SPECS.length) rebuildFieldMobs();
    var show = state.opened && !opening.active && !battle.active;
    var posture = player.posture || 0;
    for (var i = 0; i < fieldMobs.length; i++) {
      var m = fieldMobs[i], g = m.g;
      // v14: 가까이 있는 짐승만 그린다(38m 밖은 숨김) — 넓은 맵에서도 그리기 부담을 아낀다
      g.visible = !!show && Math.hypot(player.x - m.x, player.z - m.z) < 38;
      if (!g.visible) { if (m.cueEl && m.cueEl.className !== 'mob-cue') m.cueEl.className = 'mob-cue'; m.cue = ''; continue; }
      m.t += dt;
      var pd = Math.hypot(player.x - m.x, player.z - m.z);
      var spd = 0;
      var cue = '';   // v15: '' | 'dots'(간 보기 ...) | 'bang'(발견·먹으러 온다 ! / 달아남)
      if (m.state === 'baited') {
        if (m.baitPhase === 'check') {
          // v15(F-02): 미끼를 «간 볼 때» — 머리 위 ... (경계·탐색)
          cue = 'dots';
          m.yaw += wrapAngle(Math.atan2(m.tx - m.x, m.tz - m.z) - m.yaw) * (1 - Math.exp(-dt * 5));
          m.checkT -= dt;
          if (m.checkT <= 0) { m.baitPhase = 'come'; m.baitT = 0; }
        } else {
          // v15(F-02): 미끼를 발견하고 «먹으러 올 때» — 머리 위 !
          cue = 'bang';
          m.baitT += dt;
          var bd = Math.hypot(m.tx - m.x, m.tz - m.z);
          if (bd > 0.45 && m.baitT < 9) spd = m.kind === 'boar' ? 1.2 : 1.65;
          if (bd <= 0.45 || m.baitT >= 9) { m.x = m.tx; m.z = m.tz; m.state = 'stunned'; m.stunT = 14; m.baitPhase = ''; }
        }
      } else if (m.state === 'stunned') {
        // 먹이 앞에서 머문다 — 다가가 «기습»
        m.stunT -= dt;
        if (m.stunT <= 0) { m.state = 'wander'; m.wait = 0.6; }
      } else if (m.state === 'flee') {
        m.fleeT -= dt;
        var fdx = m.x - player.x, fdz = m.z - player.z, fl = Math.hypot(fdx, fdz) || 1;
        m.tx = m.x + fdx / fl * 3; m.tz = m.z + fdz / fl * 3; spd = m.kind === 'boar' ? 1.8 : 2.6;
        cue = 'bang';
        if (m.fleeT <= 0 || pd > 16) { m.state = 'wander'; m.wait = 1.2; }
        if (Math.hypot(m.x, m.z) > BOUND_R - 4) { m.state = 'wander'; m.wait = 2; m.tx = m.hx; m.tz = m.hz; }
      } else {
        // 배회 — 집 주변을 천천히 돌아다닌다
        if (pd < 6 && posture === 0 && pd > 0.1) {
          // 서 있는 사람을 보면 경계 — 가까우면 달아난다 (웅크리기·엎드리기는 조용히 다가간다)
          if (pd < 3.2) { m.state = 'flee'; m.fleeT = 2.2; }
        } else if (pd < 0.9 && posture === 2) {
          // 엎드려 기어가도 코앞까지 닿으면 놀라 달아난다
          m.state = 'flee'; m.fleeT = 1.8;
        }
        if (m.state === 'wander') {
          m.wait -= dt;
          var wd = Math.hypot(m.tx - m.x, m.tz - m.z);
          if (wd < 0.3) {
            if (m.wait <= 0) {
              var a = Math.random() * 6.28, rr = 2 + Math.random() * 5.5;
              var nx = m.hx + Math.cos(a) * rr, nz = m.hz + Math.sin(a) * rr;
              if (Math.hypot(nx, nz) < BOUND_R - 4 && Math.hypot(nx, nz - 0.42) > 8) { m.tx = nx; m.tz = nz; }
              m.wait = 1.8 + Math.random() * 3.4;
            }
          } else spd = (m.kind === 'boar' ? 0.42 : 0.62) * (pd < 5 ? 0.55 : 1);
        }
        if (m.state === 'flee') cue = 'bang';
      }
      if (spd > 0) {
        var dx = m.tx - m.x, dz = m.tz - m.z, dl = Math.hypot(dx, dz) || 1;
        var step = Math.min(dl, spd * dt);
        m.x += dx / dl * step; m.z += dz / dl * step;
        m.yaw += wrapAngle(Math.atan2(dx, dz) - m.yaw) * (1 - Math.exp(-dt * 6));
        g.position.y = Math.abs(Math.sin(m.t * (m.kind === 'boar' ? 5 : 8))) * (m.kind === 'boar' ? 0.05 : 0.08);
      } else {
        g.position.y += (0 - g.position.y) * (1 - Math.exp(-dt * 10));
      }
      g.position.x = m.x; g.position.z = m.z; g.rotation.y = m.yaw;
      if (m.cueEl) {
        var wantCls = cue ? ('mob-cue show ' + cue) : 'mob-cue';
        if (m.cueEl.className !== wantCls) m.cueEl.className = wantCls;
        var inner = m.cueEl.firstChild;
        var wantTxt = cue === 'dots' ? '...' : (cue === 'bang' ? '!' : '');
        if (inner && inner.textContent !== wantTxt) inner.textContent = wantTxt;
        m.cue = cue;
      }
    }
  }
  // 필드 짐승과의 조우 → 기존 실시간 전투(사냥터 아레나)로 이어진다. 끝나면 그 짐승은 제 자리로 돌아간다
  function fieldMobStart(m, ambush) {
    if (!m || battle.active) return false;
    fieldMobBattle = m;
    m.g.visible = false;
    if (m.cueEl) { m.cueEl.className = 'mob-cue'; var inner0 = m.cueEl.firstChild; if (inner0) inner0.textContent = ''; }
    m.cue = '';
    // v15(F-02): 사냥터로 이동하지 않고 «그 자리에서» 실시간 전투로 연결
    startHunt(m.kind, false, { at: { x: m.x, z: m.z }, ambush: !!ambush });
    return battle.active;
  }
  function fieldMobAfterBattle() {
    var m = fieldMobBattle; fieldMobBattle = null;
    if (!m) return;
    m.state = 'wander'; m.wait = 1.2; m.stunT = 0; m.baitT = 0; m.baitPhase = ''; m.checkT = 0; m.cue = '';
    m.x = m.hx; m.z = m.hz; m.tx = m.hx; m.tz = m.hz;
    m.g.position.set(m.x, 0, m.z);
    m.g.visible = state.opened && !battle.active;
  }

  function buildTribesmanShelter(tb) {
    var g = new THREE.Group();
    var clothC = tb.shelter === 'grass' ? 0xb9aa70 : (tb.shelter === 'reed' ? 0x6f7f56 : (tb.shelter === 'hide' ? 0x9a7a56 : 0xd8dee6));
    var clothM = new THREE.MeshStandardMaterial({ color: clothC, roughness: 0.95, side: THREE.DoubleSide, flatShading: true });
    if (tb.shelter === 'grass' || tb.shelter === 'hide') {
      var cone = new THREE.Mesh(new THREE.ConeGeometry(1.02, 1.45, 7, 1, true), clothM); cone.position.y = 0.74; g.add(cone);
      for (var i = 0; i < 5; i++) {
        var a = i / 5 * Math.PI * 2;
        var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 1.75, 5), barkDarkMat);
        pole.position.set(Math.cos(a) * 0.34, 0.86, Math.sin(a) * 0.34); pole.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3); g.add(pole);
      }
    } else {
      for (var s = -1; s <= 1; s += 2) {
        var post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.25, 5), woodMat); post.position.set(s * 0.62, 0.6, 0); g.add(post);
      }
      var ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.5, 5), woodMat); ridge.rotation.z = Math.PI / 2; ridge.position.y = 1.22; g.add(ridge);
      var drape = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.25), clothM); drape.position.set(0, 0.62, 0); drape.rotation.x = -0.32; g.add(drape);
      var back = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.25), clothM); back.position.set(0, 0.62, -0.34); back.rotation.x = -0.5; g.add(back);
    }
    for (var k = 0; k < 5; k++) {
      var ha = k / 5 * Math.PI * 2;
      var hs = new THREE.Mesh(new THREE.DodecahedronGeometry(0.075, 0), rockDarkMat); hs.position.set(0.92 + Math.cos(ha) * 0.2, 0.05, 0.32 + Math.sin(ha) * 0.2); g.add(hs);
    }
    shadowOn(g);
    g.position.set(TRIBESMAN_WAIT.x + 0.9, 0, TRIBESMAN_WAIT.z - 1.05);
    g.rotation.y = -0.5; g.visible = false;
    scene.add(g);
    return g;
  }
  function buildTribesman() {
    var tb = C.tribesmanOf(state);
    if (tribesman.g && tribesman.climate === state.climate) return;
    if (tribesman.g) scene.remove(tribesman.g);
    if (tribesman.shelter) scene.remove(tribesman.shelter);
    ['legL', 'legR', 'armL', 'armR', 'kneeL', 'kneeR', 'elbowL', 'elbowR', 'torso', 'head'].forEach(function (k) { if (charRig[k]) charRig[k].name = 'rig_' + k; });
    var g = new THREE.Group();
    var body = charBody.clone(true);
    var swap = {};
    function matKey(m) { return m === charMats.tunic ? 'tunic' : (m === charMats.pants ? 'pants' : (m === charMats.fur ? 'accent' : null)); }
    body.traverse(function (o) {
      if (o.userData && o.userData.ghostSkip) { o.visible = false; return; }
      if (!o.isMesh) return;
      var k = matKey(o.material);
      if (!k) return;
      if (!swap[k]) { swap[k] = o.material.clone(); swap[k].color.setHex(k === 'tunic' ? tb.tunic : (k === 'pants' ? tb.pants : tb.accent)); }
      o.material = swap[k];
    });
    g.add(body);
    var rig = {};
    ['legL', 'legR', 'armL', 'armR', 'kneeL', 'kneeR', 'elbowL', 'elbowR', 'torso', 'head'].forEach(function (k) { var n = body.getObjectByName('rig_' + k); if (n) rig[k] = n; });
    g.scale.setScalar(1.12 * tb.scale);
    g.position.set(TRIBESMAN_WAIT.x, 0, TRIBESMAN_WAIT.z);
    g.rotation.y = 0.5;
    scene.add(g);
    tribesman.g = g; tribesman.rig = rig; tribesman.climate = state.climate; tribesman.body = body;
    tribesman.colors = { tunic: swap.tunic ? '#' + swap.tunic.color.getHexString() : null, pants: swap.pants ? '#' + swap.pants.color.getHexString() : null, accent: swap.accent ? '#' + swap.accent.color.getHexString() : null };
    tribesman.shelter = buildTribesmanShelter(tb);
    tribesman.shelter.visible = true;
    tribesman.x = TRIBESMAN_WAIT.x; tribesman.z = TRIBESMAN_WAIT.z;
  }
  function tribesmanDist() { return Math.hypot(player.x - tribesman.x, player.z - tribesman.z); }
  function updateTribesman(dt, t) {
    buildTribesman();
    var st = state.tribesman || { step: 0, joined: false };
    var g = tribesman.g; if (!g) return;
    g.visible = !!state.opened && !opening.active;
    if (!g.visible) return;
    var body = tribesman.body, rig = tribesman.rig;
    var near = tribesmanDist();
    if (!st.joined) {
      g.position.set(tribesman.x, 0, tribesman.z);
      body.position.y = -0.30 + 0.012 * Math.sin(t * 1.7);
      if (rig.legL) { rig.legL.rotation.x = -0.95; rig.legR.rotation.x = -0.8; }
      if (rig.kneeL) { rig.kneeL.rotation.x = 1.55; rig.kneeR.rotation.x = 1.4; }
      if (rig.torso) rig.torso.rotation.x = 0.28 + (st.step >= 1 ? 0.04 : 0.12);
      if (rig.armL) { rig.armL.rotation.x = -0.75; rig.armR.rotation.x = -0.6; }
      if (rig.head) rig.head.rotation.x = st.step >= 1 ? -0.12 : 0.2;
      if (near < 5.2) g.rotation.y += wrapAngle(Math.atan2(player.x - g.position.x, player.z - g.position.z) - g.rotation.y) * (1 - Math.exp(-dt * 3));
      if (st.step === 0 && player.crouch && near <= D.tribesman.nearR - 0.2 && !battle.active) {
        tribesman.approachT += dt;
        if (tribesman.approachT >= D.tribesman.approachSec) {
          tribesman.approachT = 0;
          var r = C.tribesmanGreet(state, 'crouch');
          if (r.ok) { toast('🧍 ' + C.tribesmanOf(state).name + ' 부족민과 눈이 마주쳤다 — ' + r.text, 3200); saveState(); renderHud(); }
        }
      } else tribesman.approachT = 0;
      return;
    }
    var dx = TRIBESMAN_FIRE.x - tribesman.x, dz = TRIBESMAN_FIRE.z - tribesman.z, d = Math.sqrt(dx * dx + dz * dz);
    tribesman.moving = d > 0.08;
    if (tribesman.moving) {
      var step = Math.min(d, 1.5 * dt);
      tribesman.x += dx / d * step; tribesman.z += dz / d * step;
      g.rotation.y += wrapAngle(Math.atan2(dx, dz) - g.rotation.y) * (1 - Math.exp(-dt * 6));
      body.position.y = 0.03 * Math.abs(Math.sin(t * 7));
      if (rig.legL) { rig.legL.rotation.x = Math.sin(t * 7) * 0.4; rig.legR.rotation.x = -Math.sin(t * 7) * 0.4; }
      if (rig.kneeL) { rig.kneeL.rotation.x = 0.2; rig.kneeR.rotation.x = 0.2; }
      if (rig.torso) rig.torso.rotation.x = 0.06;
      if (rig.armL) { rig.armL.rotation.x = -Math.sin(t * 7) * 0.3; rig.armR.rotation.x = Math.sin(t * 7) * 0.3; }
    } else {
      // 불 곁에 앉아 사람이 가까이 오면 고개를 끄덕인다
      g.rotation.y += wrapAngle(Math.atan2(FIRE_POS.x - tribesman.x, FIRE_POS.z - tribesman.z) - g.rotation.y) * (1 - Math.exp(-dt * 4));
      body.position.y = -0.40 + 0.012 * Math.sin(t * 1.5);
      if (rig.legL) { rig.legL.rotation.x = -1.35; rig.legR.rotation.x = -1.25; }
      if (rig.kneeL) { rig.kneeL.rotation.x = 2.15; rig.kneeR.rotation.x = 2.0; }
      if (rig.torso) rig.torso.rotation.x = 0.16;
      if (rig.armL) { rig.armL.rotation.x = -0.55; rig.armR.rotation.x = -0.45; }
      var nod = near < 3.4 ? Math.max(0, Math.sin(t * 2.2)) * 0.2 : 0;
      if (rig.head) rig.head.rotation.x = -0.05 + nod;
    }
    g.position.set(tribesman.x, 0, tribesman.z);
  }

  // B2: 던지는 돌창 — 포물선으로 날아가 맞힌 뒤 부러진다(회수 없음)
  var spearMesh = (function () {
    var g = new THREE.Group();
    var shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 1.35, 6), woodMat); shaft.rotation.x = Math.PI / 2; g.add(shaft);
    var tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 5), rockDarkMat); tip.rotation.x = Math.PI / 2; tip.position.z = 0.75; g.add(tip);
    g.visible = false; g.rotation.order = 'YXZ'; scene.add(g);
    return g;
  })();
  var spearThrow = { active: false, t: 0, dur: 0.22, from: { x: 0, y: 1.2, z: 0 }, to: { x: 0, y: 0.6, z: 0 } };
  // v10: 사냥터 입구 깃발을 흙길 입구(4.95, 2.85)에서 길 오른쪽 바깥 2.4m + 거점 쪽 0.6m 물러난 자리로 — 대치(전투) 시야에서 완전히 빠진다
  var HUNT_ENTRY = { x: 4.95, z: 2.85 };
  var HUNT_FLAG = { x: 5.56, z: 0.45 };
  var huntFlagGroup = null;
  var FOLLOW_DIST = 4.4, FOLLOW_LOOK_H = 1.18, FOLLOW_PITCH = 0.40;
  var CAM_PITCH_MIN = 0.12, CAM_PITCH_MAX = 0.95;
  // v8: 지도 축소·확대(두 손가락 핀치 · 마우스 휠 · +/- 키) — 따라가는 카메라 거리 배율(1 = 기본 3인칭, 클수록 멀리 조감)
  var ZOOM_MIN = 0.74, ZOOM_MAX = 3.2, ZOOM_DEF = 1.0;
  var zoomTarget = ZOOM_DEF, zoomCur = ZOOM_DEF;
  function setZoom(k, snap) {
    zoomTarget = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, k));
    if (snap) zoomCur = zoomTarget;
  }
  function zoomAllowed() {
    if (dead3d || opening.active) return false;
    if (!state.tribe || !state.opened) return false;
    if (anyModalOpen()) return false;
    var enc = document.getElementById('modal-encounter'); if (enc && !enc.hidden) return false;
    var ts = document.getElementById('tribe-select'); if (ts && !ts.hidden) return false;
    return true;
  }
  function arrivalFor(camp) {
    var cp = camp === 'outpost' ? OUTPOST_CHAR_POS : CHAR_POS;
    var aim = camp === 'outpost' ? OUTPOST_POS : FIRE_POS;
    return {
      x: cp.x, z: cp.z,
      yaw: Math.atan2(aim.x - cp.x, aim.z - cp.z),       // 모닥불·천막 쪽을 바라본다
      camYaw: Math.atan2(cp.x - aim.x, cp.z - aim.z)     // 카메라는 그 반대쪽(사람 뒤)에 선다
    };
  }
  var _arr0 = arrivalFor(state.camp === 'outpost' ? 'outpost' : 'home');
  var player = { x: _arr0.x, z: _arr0.z, yaw: _arr0.yaw, vx: 0, vz: 0, speed: 0, moveAmt: 0, runAmt: 0, crouchAmt: 0, crouch: false, posture: 0, proneAmt: 0, crawling: false };
  var playerCamp = state.camp === 'outpost' ? 'outpost' : 'home';
  var camMode = 'follow';                 // 'follow' | 'battle' | 'opening' | 'free'(__TP.aim 검수용)
  var camYaw = _arr0.camYaw, camPitch = FOLLOW_PITCH;
  var followGoal = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  var walkPhase = 0;
  var curNear = null;
  var input = { keys: {}, joy: { active: false, id: null, x: 0, y: 0, mag: 0 } };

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
  var fireSmoke = makeParticleSet(16, 1.05, 0x8b949c, 0.26, false);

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
    set.mat.opacity = Math.min(1, rate) * (set === burnSmoke ? 0.3 : (set === fireSmoke ? 0.24 : 0.9));
  }

  // ═════════════════════ v5: CC0 모델 로더 · 인스턴싱 · 접지 그림자 · 장식 ═════════════════════
  // ═════════════════════ v6: 실사 톤 통일 — 로우폴리 단색을 부드러운 노멀 + PBR 재질로 ═════════════════════
  //  · Kenney .glb 의 단색(unlit) 재질 → 재질 이름별 PBR(색·노멀·거칠기). 껍질·바위는 ambientCG,
  //    잎·풀·이끼·천·가죽·목재는 절차적 캔버스 PBR(NAT_TEXSETS).
  //  · 색은 젖은 숲·이끼·흙빛으로 가라앉히고, 메시마다 UV 배율을 곱해 타일이 늘어나지 않게 맞춘다.
  var NAT_MAT = {
    woodBark:     { t: 'bark',    c: 0xcdbfae, uv: 0.040, ns: 0.95 },
    woodBarkDark: { t: 'bark',    c: 0x9a8b7c, uv: 0.040, ns: 0.95 },
    woodDark:     { t: 'bark',    c: 0x7f7266, uv: 0.040, ns: 0.90 },
    woodBirch:    { t: 'bark',    c: 0xd8ccb8, uv: 0.040, ns: 0.70 },
    wood:         { t: 'wood',    c: 0xd9c9b4, uv: 0.11,  ns: 0.90 },
    woodInner:    { t: 'end',     c: 0xe2c9a0, uv: 0.10,  ns: 0.70 },
    leafsGreen:   { t: 'leafB',   c: 0xdfe6d0, uv: 0.13,  ns: 0.75 },
    leafsDark:    { t: 'leafC',   c: 0xc6d1c0, uv: 0.11,  ns: 0.80 },
    leafsFall:    { t: 'leafB',   c: 0xf0d9b0, uv: 0.13,  ns: 0.75 },
    grass:        { t: 'grass',   c: 0xd9dcc4, uv: 0.16,  ns: 0.80 },
    stone:        { t: 'rock',    c: 0xb4b6ae, uv: 0.030, ns: 0.95 },
    stoneDark:    { t: 'rock',    c: 0x8b8d86, uv: 0.030, ns: 0.95 },
    dirt:         { t: 'rock',    c: 0xa89a86, uv: 0.030, ns: 0.95 },
    dirtDark:     { t: 'rock',    c: 0x8a7e6c, uv: 0.030, ns: 0.95 },
    water:        { t: 'cloth',   c: 0x4f7a86, uv: 0.30,  ns: 0.50 },
    colorRed:     { t: 'cloth',   c: 0x9a3a30, uv: 0.50,  ns: 0.40 },
    colorRedDark: { t: 'cloth',   c: 0x7a2c26, uv: 0.50,  ns: 0.40 },
    colorYellow:  { t: 'cloth',   c: 0xb98f3e, uv: 0.50,  ns: 0.40 },
    colorPurple:  { t: 'cloth',   c: 0x6d618f, uv: 0.50,  ns: 0.40 },
    colorTan:     { t: 'cloth',   c: 0xa5865f, uv: 0.50,  ns: 0.40 },
    colorWhite:   { t: 'cloth',   c: 0xcbc5b6, uv: 0.50,  ns: 0.40 },
    _defaultMat:  { t: 'leather', c: 0x9c8f7c, uv: 0.35,  ns: 0.80 }
  };
  // 바위 계열은 몸통(흙 묻은 바위)·이끼 낀 윗면·맨 바위를 따로
  var NAT_THEME_ROCK = {
    dirt:        { t: 'rock',  c: 0x8f8371, uv: 0.030, ns: 1.0 },
    dirtDark:    { t: 'rock',  c: 0x776c5d, uv: 0.030, ns: 1.0 },
    grass:       { t: 'moss',  c: 0xe0e8d0, uv: 0.07,  ns: 1.0 },
    _defaultMat: { t: 'rock',  c: 0xb0b3ab, uv: 0.030, ns: 1.0 },
    stone:       { t: 'rock',  c: 0xa6a8a1, uv: 0.030, ns: 1.0 },
    stoneDark:   { t: 'rock',  c: 0x82847e, uv: 0.030, ns: 1.0 }
  };
  // 마른 풀섶(섬유 노드) — 볏짚빛
  var NAT_THEME_STRAW = {
    grass:       { t: 'straw', c: 0xffffff, uv: 0.16, ns: 0.8 },
    leafsGreen:  { t: 'straw', c: 0xf0e0c0, uv: 0.16, ns: 0.8 },
    leafsDark:   { t: 'straw', c: 0xc8b490, uv: 0.16, ns: 0.8 },
    leafsFall:   { t: 'straw', c: 0xf4e4c4, uv: 0.16, ns: 0.8 }
  };
  var _matCache = {};
  function defaultThemeFor(name) {
    if (name.indexOf('rock') === 0) return 'rock';
    if (name === 'grass_b') return 'straw';
    return 'nature';
  }
  function natPreset(matName, theme) {
    var tbl = theme === 'rock' ? NAT_THEME_ROCK : (theme === 'straw' ? NAT_THEME_STRAW : NAT_MAT);
    return tbl[matName] || NAT_MAT[matName] || NAT_MAT._defaultMat;
  }
  function naturalMat(matName, theme) {
    var key = theme + '|' + matName;
    if (_matCache[key]) return _matCache[key];
    var p = natPreset(matName, theme);
    var set = NAT_TEXSETS[p.t] || NAT_TEXSETS.cloth;
    var m = new THREE.MeshStandardMaterial({ color: p.c, metalness: 0.0, roughness: 1.0, flatShading: false });
    m.map = set.color; m.normalMap = set.normal || null;
    if (set.rough) m.roughnessMap = set.rough; else m.roughness = 0.94;
    if (m.normalMap && m.normalScale && m.normalScale.set) m.normalScale.set(p.ns || 0.8, p.ns || 0.8);
    m.userData = { kind: p.t, uv: p.uv || 0.05, ns: p.ns || 0.8, baseColor: p.c };
    _matCache[key] = m;
    return m;
  }
  //  메시 꼭짓점 노멀을 위치 기준으로 모아 면적 가중 평균 → 각진 로우폴리 면을 유기적인 곡면 음영으로
  function smoothGeometry(geo, eps) {
    var pos = geo.attributes.position, nor = geo.attributes.normal, idx = geo.index;
    if (!pos || !nor) return;
    var q = eps || 0.002, n = pos.count, i, k;
    var keys = new Array(n), acc = {};
    for (i = 0; i < n; i++) {
      k = Math.round(pos.getX(i) / q) + ',' + Math.round(pos.getY(i) / q) + ',' + Math.round(pos.getZ(i) / q);
      keys[i] = k;
      if (!acc[k]) acc[k] = [0, 0, 0];
    }
    var tri = idx ? idx.count : n;
    for (i = 0; i < tri; i += 3) {
      var a = idx ? idx.getX(i) : i, b = idx ? idx.getX(i + 1) : i + 1, c = idx ? idx.getX(i + 2) : i + 2;
      var ax = pos.getX(a), ay = pos.getY(a), az = pos.getZ(a);
      var bx = pos.getX(b) - ax, by = pos.getY(b) - ay, bz = pos.getZ(b) - az;
      var cx = pos.getX(c) - ax, cy = pos.getY(c) - ay, cz = pos.getZ(c) - az;
      var nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
      var ks = [keys[a], keys[b], keys[c]];
      for (var j = 0; j < 3; j++) { var t = acc[ks[j]]; t[0] += nx; t[1] += ny; t[2] += nz; }
    }
    for (i = 0; i < n; i++) {
      var v = acc[keys[i]];
      var l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
      if (l > 1e-9) nor.setXYZ(i, v[0] / l, v[1] / l, v[2] / l);
    }
    nor.needsUpdate = true;
  }
  function scaleUV(geo, k) {
    var uv = geo.attributes.uv;
    if (!uv || !k) return;
    for (var i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * k);
    uv.needsUpdate = true;
  }
  //  Survival Kit 팔레트 텍스처(colormap) → 흙 묻은 천막·가죽·풍화 목재 톤으로 재염색
  var COLORMAP_RAMP = {
    tent_canvas:  { lo: [54, 50, 38], mid: [124, 116, 92], hi: [166, 156, 126], cold: [[46, 48, 46], [104, 108, 104], [146, 150, 144]] },
    bedroll:      { lo: [36, 26, 20], mid: [98, 70, 50], hi: [140, 108, 78], cold: [[46, 48, 46], [104, 108, 104], [146, 150, 144]] },
    workbench:    { lo: [40, 31, 24], mid: [96, 78, 58], hi: [148, 124, 94], cold: [[48, 50, 52], [108, 112, 118], [158, 162, 168]] },
    campfire_pit: { lo: [46, 40, 32], mid: [104, 92, 74], hi: [148, 134, 108], cold: [[48, 50, 52], [108, 112, 118], [158, 162, 168]] }
  };
  function rampColor(ramp, y01) {
    var a = ramp.lo || ramp[0], b = ramp.mid || ramp[1], c = ramp.hi || ramp[2], t;
    if (y01 < 0.55) { t = clamp01(y01 / 0.55); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
    t = clamp01((y01 - 0.55) / 0.45); return [b[0] + (c[0] - b[0]) * t, b[1] + (c[1] - b[1]) * t, b[2] + (c[2] - b[2]) * t];
  }
  function makeColormapMat(oldMap, name, side) {
    var span = COLORMAP_RAMP[name] || COLORMAP_RAMP.workbench;
    var set = name === 'tent_canvas' ? NAT_TEXSETS.cloth : (name === 'bedroll' ? NAT_TEXSETS.leather : NAT_TEXSETS.wood);
    try {
      var img = oldMap.image, w = img.width || 512, h = img.height || 512;
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      var g = cv.getContext('2d');
      g.drawImage(img, 0, 0, w, h);
      var id = g.getImageData(0, 0, w, h), d = id.data;
      for (var i = 0; i < d.length; i += 4) {
        var r = d[i], gg = d[i + 1], b = d[i + 2];
        if (d[i + 3] < 8) continue;
        if (r + gg + b < 24) continue;   // 팔레트의 검은 영역은 그대로
        var y01 = clamp01((0.299 * r + 0.587 * gg + 0.114 * b) / 255);
        var cold = (b > r * 1.12 && b > gg * 1.02);
        var c = rampColor(cold ? span.cold : span, y01);
        d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
      }
      g.putImageData(id, 0, 0);
      var tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;            // glTF UV 원점(왼쪽 위)에 맞춘다
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = MAX_ANISO;
      var m = new THREE.MeshStandardMaterial({ map: tex, color: 0xf2ede4, roughness: 1.0, metalness: 0.0, side: side });
      if (set && set.normal) { m.normalMap = scaleTex(set.normal, 18, 18); m.normalScale.set(0.45, 0.45); }
      return m;
    } catch (e) {
      // 캔버스 재염색을 못 하면 원본 팔레트를 색만 가라앉혀 쓴다
      if (window.console && console.warn) console.warn('v6 colormap recolour skipped (' + name + '):', e && e.message);
      return new THREE.MeshStandardMaterial({ map: oldMap, color: 0x7d7468, roughness: 0.95, metalness: 0.0, side: side });
    }
  }
  //  주의: Object3D.clone() 은 userData 를 JSON 으로 복사하므로 재질 같은 객체는 userData 에 넣지 않는다.
  //  팔레트 텍스처 재질은 COLORMAP_MATS[name] 에 따로 둔다.
  var COLORMAP_MATS = {};
  function prepareTemplate(root, name) {
    root.updateMatrixWorld(true);
    var theme = defaultThemeFor(name);
    COLORMAP_MATS[name] = {};
    root.traverse(function (o) {
      if (!o.isMesh) return;
      var old = o.material;
      var mname = (old && old.name) || '_defaultMat';
      o.userData.matName = mname;
      if (old && old.map && old.map.image) {
        // Kenney Survival Kit — 팔레트 텍스처(colormap) → 천·가죽·풍화 목재로 재염색
        var cm = COLORMAP_MATS[name][mname] || makeColormapMat(old.map, name, old.side);
        COLORMAP_MATS[name][mname] = cm;
        o.userData.hasColormap = true;
        o.material = cm;
        o.geometry = o.geometry.clone();
        smoothGeometry(o.geometry, 0.002);
      } else {
        // Kenney Nature Kit — 단색(unlit) → PBR 재질 + 메시별 UV 배율·부드러운 노멀
        o.userData.theme = theme;
        var p = natPreset(mname, theme);
        o.material = naturalMat(mname, theme);
        o.geometry = o.geometry.clone();
        scaleUV(o.geometry, p.uv || 0.05);
        if (p.t !== 'end') smoothGeometry(o.geometry, 0.0015);
      }
      o.castShadow = true;
      o.receiveShadow = false;
    });
    return root;
  }
  function instantiateModel(name, opts) {
    var tpl = MODELS[name];
    if (!tpl) return null;
    opts = opts || {};
    var g = tpl.clone(true);
    var theme = opts.theme || defaultThemeFor(name);
    g.traverse(function (o) {
      if (!o.isMesh) return;
      if (o.userData.hasColormap) {
        var cm = COLORMAP_MATS[name] && COLORMAP_MATS[name][o.userData.matName];
        o.material = cm || naturalMat(o.userData.matName, theme);
      } else if (theme !== o.userData.theme) {
        o.material = naturalMat(o.userData.matName, theme); o.userData.theme = theme;
      }
      o.castShadow = true;
    });
    return g;
  }
  function fitModel(obj, opts) {
    obj.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(obj);
    var size = new THREE.Vector3(); box.getSize(size);
    var s = 1;
    if (opts.h) s = opts.h / Math.max(0.001, size.y);
    else if (opts.w) s = opts.w / Math.max(0.001, Math.max(size.x, size.z));
    obj.scale.multiplyScalar(s);
    if (opts.squashXZ) { obj.scale.x *= opts.squashXZ; obj.scale.z *= opts.squashXZ; }
    obj.updateMatrixWorld(true);
    box.setFromObject(obj);
    obj.position.x -= (box.min.x + box.max.x) / 2;
    obj.position.z -= (box.min.z + box.max.z) / 2;
    obj.position.y -= box.min.y;
    return obj;
  }
  function propAt(parent, name, opts, x, y, z, rotY) {
    var m = instantiateModel(name, opts);
    if (!m) return null;
    fitModel(m, opts);
    var g = new THREE.Group();
    g.add(m);
    g.position.set(x || 0, y || 0, z || 0);
    if (rotY) g.rotation.y = rotY;
    parent.add(g);
    return g;
  }
  function templateParts(tpl) {
    tpl.updateMatrixWorld(true);
    var out = [];
    tpl.traverse(function (o) {
      if (!o.isMesh) return;
      var g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      g.computeBoundingBox();
      out.push({ geo: g, mat: o.material });
    });
    return out;
  }

  // ── 접지 그림자(AO) 데칼 — 부드러운 검은 라디얼 텍스처를 땅에 살짝 띄워 깐다 ──
  var AO_GEO = new THREE.PlaneGeometry(2, 2);
  var AO_TEX = (function () {
    var cv = document.createElement('canvas'); cv.width = cv.height = 128;
    var g = cv.getContext('2d');
    var gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0.00, 'rgba(0,0,0,0.78)');
    gr.addColorStop(0.42, 'rgba(0,0,0,0.5)');
    gr.addColorStop(0.78, 'rgba(0,0,0,0.16)');
    gr.addColorStop(1.00, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    var t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  var nodeDecals = [], decorProps = [], charDecal = null, rabbitDecal = null, outpostDecal = null;
  function makeDecal(x, z, r, op) {
    var m = new THREE.Mesh(AO_GEO, new THREE.MeshBasicMaterial({ map: AO_TEX, transparent: true, opacity: op || 0.5, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.022, z);
    m.scale.set(r, r, 1);
    m.renderOrder = 1;
    scene.add(m);
    return m;
  }

  // ── 채집 노드 → CC0 모델 매핑 (h=높이 맞춤, w=너비 맞춤) ──
  var NODE_MODEL = {
    'tree-1': { m: 'pine_a', h: 3.35, yaw: 0.5 },
    'tree-2': { m: 'pine_b', h: 3.35, yaw: 2.1 },
    'tree-3': { m: 'oak_a', h: 3.3, yaw: 0.9 },
    'rock-1': { m: 'rock_b', w: 1.28, yaw: 0.7 },
    'rock-2': { m: 'rock_c', w: 1.18, yaw: 2.4 },
    'rock-3': { m: 'rock_a', w: 0.95, yaw: 1.3 },
    'farrock-1': { m: 'rock_e', w: 1.05, yaw: 0.3 },
    'fiber-1': { m: 'grass_b', h: 0.78, squashXZ: 0.72, yaw: 0.4, theme: 'straw' },
    'fiber-2': { m: 'grass_b', h: 0.78, squashXZ: 0.72, yaw: 1.9, theme: 'straw' },
    'berry-1': { m: 'bush_a', h: 0.72, yaw: 0.6, berries: true }
  };
  // 주변 장식(채집 불가) — 거점 소품·풀·버섯·꽃·돌
  var DECOR = [
    { m: 'log_a', o: { w: 1.0 }, p: [0.95, 0, -1.0], r: 0.7 },
    { m: 'log_b', o: { w: 0.9 }, p: [-1.55, 0, 0.62], r: -0.5 },
    { m: 'stump_a', o: { w: 0.5 }, p: [-3.35, 0, -0.05], r: 1.1 },
    { m: 'stump_b', o: { w: 0.4 }, p: [3.1, 0, -0.35], r: 0.3 },
    { m: 'mushroom_a', o: { w: 0.36 }, p: [-1.95, 0, -2.1], r: 0.4 },
    { m: 'mushroom_b', o: { w: 0.32 }, p: [2.05, 0, -2.5], r: 1.0 },
    { m: 'flower_a', o: { w: 0.26 }, p: [0.55, 0, 2.8], r: 0.2 },
    { m: 'flower_b', o: { w: 0.26 }, p: [-0.7, 0, 3.15], r: 1.2 },
    { m: 'flower_b', o: { w: 0.24 }, p: [1.9, 0, 0.15], r: 2.2 },
    { m: 'rock_small_a', o: { w: 0.42 }, p: [0.35, 0, -1.4], r: 0.5 },
    { m: 'rock_small_b', o: { w: 0.5 }, p: [-3.45, 0, 1.7], r: 1.4 },
    { m: 'bush_b', o: { w: 0.8 }, p: [3.2, 0, 1.9], r: 0.9 },
    { m: 'bush_a', o: { w: 0.72 }, p: [-3.6, 0, -2.15], r: 2.0 },
    // v6: 예비 모델 3종을 장식으로 쓴다(rock_d 바위 · fence_a 울타리 2칸) / grass_tuft 는 인스턴스 풀
    { m: 'rock_d', o: { w: 0.95 }, p: [-4.1, 0, 0.85], r: 0.6 },
    { m: 'fence_a', o: { w: 1.2 }, p: [3.95, 0, -2.4], r: 0.35, nd: true },
    { m: 'fence_a', o: { w: 1.2 }, p: [4.78, 0, -1.62], r: 1.25, nd: true }
  ];
  var DECOR_TREES = [
    { m: 'pine_c', o: { h: 3.9 }, p: [-5.3, 0, -3.9], r: 0.6 },
    { m: 'pine_a', o: { h: 3.7 }, p: [4.9, 0, -4.3], r: 1.7 },
    { m: 'oak_b', o: { h: 3.3 }, p: [5.5, 0, 0.4], r: 0.4 },
    { m: 'pine_b', o: { h: 4.1 }, p: [-5.4, 0, 1.1], r: 2.2 },
    { m: 'oak_a', o: { h: 3.5 }, p: [-2.4, 0, -6.1], r: 1.3 },
    { m: 'pine_c', o: { h: 4.4 }, p: [0.9, 0, -6.0], r: 2.8 },
    { m: 'pine_a', o: { h: 3.6 }, p: [6.2, 0, -2.6], r: 0.9 }
  ];
  var grassInst = null, lastGrassSway = 0;

  // ── v7: 원형 충돌 장애물 (사람을 밀어내는 원) ──
  //  모닥불·작업대·타는 나무·채집 노드·장식 소품·먼 나무. 풀·꽃·버섯은 충돌 없음.
  //  전진 거점 천막은 지을 때만(동적) — 도착 좌표 OUTPOST_CHAR_POS 가 밀리지 않게 반경을 0.55 로 잡는다.
  var DECOR_R = { log_a: 0.5, log_b: 0.46, stump_a: 0.26, stump_b: 0.22, rock_small_a: 0.24, rock_small_b: 0.28, bush_b: 0.42, bush_a: 0.4, rock_d: 0.48, fence_a: 0.52 };
  var colliders = [];
  function buildColliders() {
    colliders.length = 0;
    colliders.push({ x: FIRE_POS.x, z: FIRE_POS.z, r: 0.92, tall: false });
    colliders.push({ x: -1.72, z: 1.5, r: 0.68, tall: false });
    colliders.push({ x: BURN_POS.x, z: BURN_POS.z, r: 0.34, tall: true });
    nodes.forEach(function (nd) {
      // v7: 풀섶은 작고 납작해서 충돌 반경을 작게(0.5x) — 전진 거점 도착 좌표가 풀섶과 겹치지 않게
      var hr = nd.type === 'fiber' ? 0.7 : (nd.type === 'berrybush' ? 0.75 : (nd.type === 'tree' ? 1.05 : (nd.type === 'spring' ? 0.8 : (nd.type === 'farrock' ? 0.9 : 0.85))));
      var rr = nd.type === 'fiber' ? hr * 0.5 : (nd.type === 'berrybush' ? hr * 0.72 : (nd.type === 'tree' ? hr * 0.88 : hr * 0.82));
      colliders.push({ x: nd.pos.x, z: nd.pos.z, r: rr, tall: nd.type === 'tree' });
    });
    DECOR.forEach(function (d) {
      var r = DECOR_R[d.m];
      if (r) colliders.push({ x: d.p[0], z: d.p[2], r: r, tall: false });
    });
    DECOR_TREES.forEach(function (d) {
      colliders.push({ x: d.p[0], z: d.p[2], r: 0.46, tall: true });
    });
    WILDS.forEach(function (d) {
      colliders.push({ x: d.x, z: d.z, r: d.r, tall: true });
    });
  }

  function makeBerryCluster() {
    var g = new THREE.Group();
    var bm = new THREE.MeshStandardMaterial({ color: 0xc2362e, roughness: 0.5, metalness: 0, emissive: 0x2a0605 });
    var rng = makeRng(4242);
    for (var i = 0; i < 14; i++) {
      var a = i * 2.4 + rng() * 0.6, r = 0.17 + rng() * 0.15, y = 0.2 + rng() * 0.28;
      var b = new THREE.Mesh(new THREE.SphereGeometry(0.045 + rng() * 0.012, 6, 5), bm);
      b.position.set(Math.cos(a) * r, y, Math.sin(a) * r * 0.9);
      g.add(b);
    }
    return g;
  }
  // v11: 기후별 나무·바위 모델 갈래 (초원은 v10 NODE_MODEL 그대로)
  var CLIMATE_MODEL_OVERRIDE = {
    wetland: { tree: ['oak_a', 'oak_b', 'oak_a', 'oak_b', 'oak_a'], rock: ['rock_d', 'rock_b', 'rock_c', 'rock_a', 'rock_e'], berrybush: ['bush_a', 'bush_b'] },
    desert:  { tree: ['oak_b', 'oak_a'], rock: ['rock_e', 'rock_b', 'rock_c', 'rock_d', 'rock_a'], fiber: ['grass_b'] },
    snow:    { tree: ['pine_a', 'pine_b', 'pine_c', 'pine_a', 'pine_b'], rock: ['rock_d', 'rock_e', 'rock_b', 'rock_c'], berrybush: ['bush_b', 'bush_a'] }
  };
  var TYPE_FALLBACK_MODEL = {
    tree: ['pine_c', 'oak_a', 'oak_b', 'pine_b'],
    rock: ['rock_d', 'rock_b', 'rock_c', 'rock_a', 'rock_e'],
    farrock: ['rock_e', 'rock_d'],
    fiber: ['grass_b'],
    berrybush: ['bush_b', 'bush_a']
  };
  function nodeModelSpec(node, orderIdx) {
    var cid = state.climate || 'meadow';
    var ov = CLIMATE_MODEL_OVERRIDE[cid] && CLIMATE_MODEL_OVERRIDE[cid][node.type];
    if (ov && ov.length) {
      var mname = ov[orderIdx % ov.length];
      var base = { m: mname, yaw: (orderIdx * 1.3) % 6.28 };
      if (node.type === 'tree') base.h = 3.3 + (orderIdx % 3) * 0.25;
      else if (node.type === 'rock') base.w = 1.15 + (orderIdx % 3) * 0.08;
      else if (node.type === 'farrock') base.w = 1.05;
      else if (node.type === 'fiber') { base.h = 0.78; base.squashXZ = 0.72; base.theme = 'straw'; }
      else if (node.type === 'berrybush') { base.h = 0.72; base.berries = true; }
      return base;
    }
    if (NODE_MODEL[node.id]) return NODE_MODEL[node.id];
    var list = TYPE_FALLBACK_MODEL[node.type];
    if (!list) return null;
    var m2 = list[orderIdx % list.length], sp = { m: m2, yaw: (orderIdx * 1.7) % 6.28 };
    if (node.type === 'tree') sp.h = 3.15 + (orderIdx % 3) * 0.2;
    else if (node.type === 'rock') sp.w = 1.12 + (orderIdx % 2) * 0.1;
    else if (node.type === 'farrock') sp.w = 1.05;
    else if (node.type === 'fiber') { sp.h = 0.78; sp.squashXZ = 0.72; sp.theme = 'straw'; }
    else if (node.type === 'berrybush') { sp.h = 0.72; sp.berries = true; }
    return sp;
  }
  function upgradeNodes() {
    var counts = {};
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var oi = counts[node.type] || 0; counts[node.type] = oi + 1;
      if (node.id && node.id.indexOf('v14-') === 0) continue;   // v14: 바깥 권역 채집터는 절차 모델 그대로 둔다(GL B 복제 부담 줄임)
      var spec = nodeModelSpec(node, oi);
      if (!spec || !MODELS[spec.m]) continue;
      var inst = instantiateModel(spec.m, { theme: spec.theme });
      if (!inst) continue;
      fitModel(inst, { h: spec.h, w: spec.w, squashXZ: spec.squashXZ });
      var wrap = new THREE.Group();
      wrap.rotation.y = spec.yaw || 0;
      wrap.add(inst);
      if (spec.berries) wrap.add(makeBerryCluster());
      while (node.group.children.length) node.group.remove(node.group.children[0]);
      node.group.add(wrap);
      node.model = spec.m;
    }
  }
  function upgradeProps() {
    if (MODELS.campfire_stones && fireRingProc) {
      var ring = propAt(fireGroup, 'campfire_stones', { w: 1.16 }, 0, 0, 0, 0.4);
      if (ring) fireRingProc.visible = false;
    }
    if (MODELS.workbench && workbenchProc) {
      var wb = propAt(scene, 'workbench', { w: 1.05 }, -1.72, 0, 1.5, 0.5);
      if (wb) workbenchProc.visible = false;
    }
    if (MODELS.tent_canvas && outpostTentProc) {
      var tent = propAt(outpostGroup, 'tent_canvas', { w: 1.7 }, 0, 0, -0.05, -0.35);
      if (tent) {
        outpostTentProc.visible = false;
        propAt(outpostGroup, 'bedroll', { w: 0.78 }, -0.72, 0, 0.5, 1.15);
      }
      if (MODELS.campfire_stones && outpostRingProc) {
        var ofire = propAt(outpostGroup, 'campfire_stones', { w: 0.7 }, 0.95, 0, 0.35, 1.1);
        if (ofire) outpostRingProc.visible = false;
      }
    }
  }
  function addDecor() {
    DECOR.forEach(function (d) {
      if (!MODELS[d.m]) return;
      var g = propAt(scene, d.m, d.o, d.p[0], d.p[1], d.p[2], d.r);
      if (g) decorProps.push({ g: g, d: d });
    });
    DECOR_TREES.forEach(function (d) {
      if (!MODELS[d.m]) return;
      var g = propAt(scene, d.m, d.o, d.p[0], d.p[1], d.p[2], d.r);
      if (g) decorProps.push({ g: g, d: d });
    });
  }
  function addDecals() {
    addNodeDecals();
    makeDecal(FIRE_POS.x, FIRE_POS.z, 1.05, 0.55);
    makeDecal(-1.72, 1.5, 0.72, 0.5);
    outpostDecal = makeDecal(OUTPOST_POS.x, OUTPOST_POS.z, 1.5, 0.5);
    outpostDecal.visible = outpostGroup.visible;
    charDecal = makeDecal(CHAR_POS.x, CHAR_POS.z, 0.52, 0.55);
    rabbitDecal = makeDecal(RABBIT_POS.x, RABBIT_POS.z, 0.6, 0.5);
    rabbitDecal.visible = false;
    decorProps.forEach(function (it) {
      var d = it.d;
      if (d.nd) return;   // v6: 얇은 울타리 등은 접지 그림자를 건너뛴다
      var r2 = d.o.h ? d.o.h * 0.22 : (d.o.w || 0.5) * 0.5;
      makeDecal(d.p[0], d.p[2], r2, 0.45);
    });
  }
  function buildGrassField() {
    if (!MODELS.grass_b || !grassProc) return;
    var parts = templateParts(MODELS.grass_b);
    if (!parts.length) return;
    var COUNT = 240;
    var rng = makeRng(7771);
    var data = [];
    var FIRE_X = 0, FIRE_Z = 0.42;
    for (var i = 0; i < COUNT; i++) {
      var x, z, tries = 0;
      if (i < 216) {
        do {
          x = (rng() - 0.5) * 17;
          z = (rng() - 0.5) * 15 - 0.4;
          tries++;
        } while (tries < 14 && Math.sqrt((x - FIRE_X) * (x - FIRE_X) + (z - FIRE_Z) * (z - FIRE_Z)) < 1.4);
      } else {
        // v14: 넓어진 들판에도 풀을 흗어 곳곳이 빈 땅으로 보이지 않게
        do {
          x = (rng() - 0.5) * 146;
          z = (rng() - 0.5) * 146;
          tries++;
        } while (tries < 14 && (Math.hypot(x, z) > 73 || Math.hypot(x - FIRE_X, z - FIRE_Z) < 5 || (climateHarvestClear && climateHarvestClear(x, z))));
      }
      data.push({ x: x, z: z, s: 1.05 + rng() * 0.9, ry: rng() * 6.28, ph: rng() * 6.28 });
    }
    var dummy = new THREE.Object3D(), col = new THREE.Color();
    var meshes = [];
    var tints = [0xd4dcc0, 0xbcc9a4, 0xe2e6cc, 0xaebd92, 0xc6cfac, 0xd8ddbc];
    var grassBase = naturalMat('grass', 'nature');
    for (var p = 0; p < parts.length; p++) {
      var gmat = grassBase.clone();          // v6: 풀잎 PBR(색+노멀+거칠기) — 인스턴스 색으로만 밝기를 바꾼다
      gmat.color.setHex(0xffffff);
      gmat.flatShading = false;
      gmat.roughness = 1.0;
      var im = new THREE.InstancedMesh(parts[p].geo, gmat, COUNT);
      im.receiveShadow = false;
      for (var k = 0; k < COUNT; k++) {
        var it = data[k];
        dummy.position.set(it.x, 0, it.z);
        dummy.rotation.set(0, it.ry, 0);
        dummy.scale.set(it.s, it.s, it.s);
        dummy.updateMatrix();
        im.setMatrixAt(k, dummy.matrix);
        col.setHex(tints[k % tints.length]);
        im.setColorAt(k, col);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      scene.add(im);
      meshes.push(im);
    }
    grassProc.visible = false;
    grassInst = { meshes: meshes, data: data, dummy: new THREE.Object3D() };
  }
  function buildTuftField() {
    // v6: 예비 모델 grass_tuft(36 tri)를 가장자리에 54포기 인스턴스로 — 드로우 1회
    if (!MODELS.grass_tuft) return;
    var parts = templateParts(MODELS.grass_tuft);
    if (!parts.length) return;
    var COUNT = 54, tints = [0xcdd6b8, 0xb6c49c, 0xdfe3c6, 0xa9b88e];
    var grassBase = naturalMat('grass', 'nature');
    var dummy = new THREE.Object3D(), col = new THREE.Color();
    for (var p = 0; p < parts.length; p++) {
      var gmat = grassBase.clone();
      gmat.color.setHex(0xffffff);
      gmat.flatShading = false;
      gmat.roughness = 1.0;
      var im = new THREE.InstancedMesh(parts[p].geo, gmat, COUNT);
      var rng = makeRng(9091), n = 0, guard = 0;
      while (n < COUNT && guard++ < 400) {
        var ang = rng() * Math.PI * 2, rad = 2.6 + rng() * 4.6;
        var x = Math.cos(ang) * rad, z = Math.sin(ang) * rad * 0.82 - 0.2;
        if (Math.abs(x) < 0.9 && z > -1.4 && z < 1.6) continue;
        dummy.position.set(x, 0, z);
        dummy.rotation.set(0, rng() * 6.28, 0);
        var s = 0.7 + rng() * 0.8;
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        im.setMatrixAt(n, dummy.matrix);
        col.setHex(tints[n % tints.length]);
        im.setColorAt(n, col);
        n++;
      }
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      scene.add(im);
    }
  }
  function swayGrass(t) {
    if (!grassInst) return;
    var d = grassInst.data, dm = grassInst.dummy, ms = grassInst.meshes;
    for (var i = 0; i < d.length; i++) {
      var it = d[i];
      var sway = Math.sin(t * 1.7 + it.ph) * 0.09 + Math.sin(t * 3.1 + it.ph * 1.9) * 0.045;
      dm.position.set(it.x, 0, it.z);
      dm.rotation.set(sway * 0.6, it.ry, sway);
      dm.scale.set(it.s, it.s, it.s);
      dm.updateMatrix();
      for (var k = 0; k < ms.length; k++) ms[k].setMatrixAt(i, dm.matrix);
    }
    for (var m = 0; m < ms.length; m++) ms[m].instanceMatrix.needsUpdate = true;
  }
  // v14: 강줄기·호수·거점은 나무·풀을 비워 길이 트이게 (외딴 숲 배치와 풀 배치가 같이 쓴다)
  var RIVER_PTS = [[4, -66], [2, -56], [6, -47], [2, -38], [-6, -30], [-13, -20], [-15, -9], [-12, 2], [-6, 12], [2, 22], [8, 34], [8, 46], [4, 58], [0, 68]];
  function climateHarvestClear(x, z) {
    if (Math.hypot(x, z - 0.42) < 6) return true;
    if (Math.hypot(x - 2, z + 44) < 13) return true;
    if (Math.hypot(x - 1.5, z + 18) < 6) return true;
    for (var i = 0; i < RIVER_PTS.length; i++) if (Math.hypot(x - RIVER_PTS[i][0], z - RIVER_PTS[i][1]) < 5.5) return true;
    return false;
  }
  // v14: 넓어진 맵(반지름 75m)의 거친 숲·바위 빙둘러쌈 — 충돌 판정용 목록
  var WILDS = [];
  function buildFarForest() {
    if (!MODELS.pine_far || !farForestProc) return;
    var COUNT = 72;
    var rng = makeRng(20261226);
    var spots = [], n = 0, guard = 0;
    while (n < COUNT && guard++ < 4000) {
      var ang = rng() * Math.PI * 2;
      var rad = 23 + rng() * 49;
      var fx = Math.cos(ang) * rad, fz = Math.sin(ang) * rad;
      if (rad < 38 && fz > 3.0) continue;                 // 거점 남쪽 시야는 트인다
      if (rad < 30 && Math.abs(fx) < 4.0 && fz > -7.0) continue;
      if (Math.abs(fx) < 4.0 && Math.abs(fz) < 4.0) continue;
      if (climateHarvestClear && climateHarvestClear(fx, fz)) continue;   // 강줄기·호수는 비워 둔다
      spots.push({ x: fx, z: fz, s: 0.85 + rng() * 0.8, ry: rng() * 6.28 });
      WILDS.push({ x: fx, z: fz, r: 0.5, tall: true });
      n++;
    }
    if (!spots.length) return;
    var kinds = [
      { tpl: MODELS.pine_far, list: spots.filter(function (_, i) { return i % 4 !== 3; }), h: 4.8 },
      { tpl: MODELS.oak_a, list: spots.filter(function (_, i) { return i % 4 === 3; }), h: 4.2 }
    ];
    var made = 0;
    kinds.forEach(function (kd) {
      if (!kd.tpl || !kd.list.length) return;
      var parts = templateParts(kd.tpl);
      if (!parts.length) return;
      var bb = new THREE.Box3();
      parts.forEach(function (p) { bb.union(p.geo.boundingBox); });
      var base = kd.h / Math.max(0.001, bb.max.y - bb.min.y);
      var dummy = new THREE.Object3D(), col = new THREE.Color();
      parts.forEach(function (p) {
        var im = new THREE.InstancedMesh(p.geo, p.mat, kd.list.length);
        for (var i = 0; i < kd.list.length; i++) {
          var sp = kd.list[i];
          var sc = base * sp.s;
          dummy.position.set(sp.x, -bb.min.y * sc, sp.z);
          dummy.rotation.set(0, sp.ry, 0);
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          im.setMatrixAt(i, dummy.matrix);
          var v = 0.82 + ((i * 37) % 10) * 0.03;
          col.setRGB(v, v, v);
          im.setColorAt(i, col);
        }
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.frustumCulled = false;
        scene.add(im);
        made++;
      });
    });
    if (made) farForestProc.visible = false;
  }
  function applyLoadedAssets() {
    applyLoadedPBR();
    upgradeNodes();
    upgradeProps();
    addDecor();
    buildGrassField();
    buildTuftField();
    buildFarForest();
    addDecals();
    buildHuntField();   // v9: 거점과 분리된 사냥터(전투 필드) — 마른풀 초원·흙길·경계 표지
    try { buildColliders(); } catch (e0) {}
    try { applyVisualProfile(true); } catch (e) {}
  }
  // ═════════════════════ v9: 사냥터 초원(전투 필드) ═════════════════════
  //  · 모닥불 거점(초록 이끼 흙)에서 약 8.7m 떨어진 곳에 탁 트인 원형 초원을 만든다.
  //  · 밟혀 누렇게 뜨 마른풀 바닥(가장자리 페이드) + 거점에서 이어지는 흙길 자국 + 입구 사냥 깃발 +
  //    둘레 경계 돌·바위·풀숲 + 뒤쪽 원경 나무들. 필드 안에는 충돌 장애물을 두지 않는다(넉넉한 교전 공간).
  var huntFieldBuilt = false;
  function buildHuntField() {
    if (huntFieldBuilt) return;
    huntFieldBuilt = true;
    // ① 마른풀 바닥 패치
    var cv = paintCanvas(256, function (u, v) {
      var dx = u - 0.5, dy = v - 0.5, r = Math.sqrt(dx * dx + dy * dy) * 2;
      var n = fbm(u * 5, v * 5, 3, 5, 811), fine = fbm(u * 26, v * 26, 2, 26, 823);
      var dry = clamp01(n * 0.6 + fine * 0.4);
      var c = mix3([112, 104, 62], [176, 154, 94], dry);
      var worn = clamp01(1.05 - r * 2.1);
      c = mix3(c, [156, 128, 86], worn * 0.40);
      var edge = clamp01((0.98 - r) / 0.32);
      var a = clamp01(edge * (0.55 + 0.45 * n)) * 0.9;
      return [c[0], c[1], c[2], Math.round(a * 255)];
    });
    var patchTex = new THREE.CanvasTexture(cv); patchTex.colorSpace = THREE.SRGBColorSpace; patchTex.anisotropy = MAX_ANISO;
    var patchMat = new THREE.MeshStandardMaterial({ map: patchTex, transparent: true, roughness: 1.0, metalness: 0, depthWrite: false });
    var patch = new THREE.Mesh(new THREE.CircleGeometry(ARENA.r + 1.0, 48), patchMat);
    patch.rotation.x = -Math.PI / 2; patch.position.set(ARENA.x, 0.018, ARENA.z); patch.receiveShadow = true;
    scene.add(patch);
    // ② 거점 → 사냥터 입구 흙길 자국(얇은 누른 흙 패치들)
    var trailMat = new THREE.MeshStandardMaterial({ map: patchTex, color: 0xd8b98c, transparent: true, opacity: 0.85, roughness: 1.0, metalness: 0, depthWrite: false });
    [[2.5, 2.2, 1.5, 1.1, 0.5], [3.5, 2.56, 1.5, 1.1, 0.9], [4.5, 2.95, 1.5, 1.2, 0.7], [5.35, 3.34, 1.4, 1.2, 0.9]].forEach(function (p) {
      var seg = new THREE.Mesh(new THREE.PlaneGeometry(p[2], p[3]), trailMat);
      seg.rotation.x = -Math.PI / 2; seg.rotation.z = p[4]; seg.position.set(p[0], 0.015, p[1]);
      scene.add(seg);
    });
    // ③ 입구 사냥 깃발(나무 기둥 + 붉은 천)
    var flag = new THREE.Group();
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 2.0, 6), woodDarkMat); pole.position.y = 1.0; flag.add(pole);
    var clothMat = new THREE.MeshStandardMaterial({ map: scaleTex(canvasPBR.color, 2, 2), color: 0xa23c2c, roughness: 0.95, side: THREE.DoubleSide });
    var cloth = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.32, 0.024), clothMat); cloth.position.set(0.30, 1.68, 0); flag.add(cloth);
    var skullBone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.075, 0), new THREE.MeshStandardMaterial({ color: 0xd8cfb8, roughness: 0.8 })); skullBone.position.set(0, 2.06, 0); skullBone.scale.set(1, 1.1, 0.8); flag.add(skullBone);
    shadowOn(flag); flag.position.set(HUNT_FLAG.x, 0, HUNT_FLAG.z); flag.rotation.y = -0.5; scene.add(flag); huntFlagGroup = flag;
    // ④ 둘레 경계 표식 — 입구(거점 쪽)는 비우고 돌·바위·풀숲을 고리처럼(충돌 없음)
    var ringN = 16;
    for (var ri = 0; ri < ringN; ri++) {
      var a = (ri / ringN) * Math.PI * 2 + 0.18;
      var rr = ARENA.r + 0.55 + (ri % 3) * 0.16;
      var sx2 = ARENA.x + Math.cos(a) * rr, sz2 = ARENA.z + Math.sin(a) * rr;
      if (Math.hypot(sx2 - HUNT_ENTRY.x, sz2 - HUNT_ENTRY.z) < 1.4) continue;   // 입구
      if (Math.hypot(sx2 - HUNT_FLAG.x, sz2 - HUNT_FLAG.z) < 1.7) continue;    // v10: 옆으로 옮긴 깃발 자리
      var mdl = (ri % 4 === 0) ? 'rock_small_b' : ((ri % 4 === 1) ? 'rock_small_a' : ((ri % 4 === 2) ? 'bush_b' : 'grass_tuft'));
      if (!MODELS[mdl]) continue;
      var o = mdl === 'grass_tuft' ? { w: 0.85 } : { w: mdl === 'bush_b' ? 0.85 : 0.55 };
      var g = propAt(scene, mdl, o, sx2, 0, sz2, a * 2.1 + ri);
      if (g) decorProps.push({ g: g, d: { m: mdl, o: o, p: [sx2, 0, sz2], r: a * 2.1 + ri, nd: true } });
    }
    // ⑤ 필드 안쪽에 성긴 풀숲 몇 포기(충돌 없음 — 밟고 지나간다)
    [[6.0, 4.0, 0.8], [8.6, 5.5, 0.9], [7.9, 2.6, 0.75], [9.3, 4.0, 0.8], [6.8, 6.5, 0.85]].forEach(function (p, i) {
      if (!MODELS.grass_tuft) return;
      var gg = propAt(scene, 'grass_tuft', { w: p[2] }, p[0], 0, p[1], i * 1.7);
      if (gg) decorProps.push({ gg: 1, g: gg, d: { m: 'grass_tuft', o: { w: p[2] }, p: [p[0], 0, p[1]], r: i * 1.7, nd: true } });
    });
    // ⑥ 사냥터 뒤쪽 원경 — 숲 가장자리 나무들(필드 밖, 충돌 없음)
    [[11.6, 6.4, 'pine_a', 4.0], [13.0, 4.0, 'oak_b', 3.5], [12.2, 8.8, 'pine_c', 4.3], [9.4, 9.9, 'oak_a', 3.5], [13.6, 7.0, 'pine_b', 4.1], [7.0, 10.7, 'pine_a', 3.9], [10.6, 11.2, 'pine_c', 4.4]].forEach(function (t, i) {
      if (!MODELS[t[2]]) return;
      var g2 = propAt(scene, t[2], { h: t[3] }, t[0], 0, t[1], i * 1.3);
      if (g2) decorProps.push({ g: g2, d: { m: t[2], o: { h: t[3] }, p: [t[0], 0, t[1]], r: i * 1.3 } });
    });
  }
  // v6: 미배치 예비 모델 5종 중 rock_d·grass_tuft·fence_a 는 장식으로 배치하고,
  //     tent_open·campfire_pit 는 MODEL_FILES 에서 빼 요청을 2건 줄였다(파일은 assets 에 보존)
  var MODEL_FILES = ['pine_a', 'pine_b', 'pine_c', 'oak_a', 'oak_b', 'pine_far', 'rock_a', 'rock_b', 'rock_c', 'rock_d', 'rock_e',
    'rock_small_a', 'rock_small_b', 'bush_a', 'bush_b', 'grass_tuft', 'grass_b', 'log_a', 'log_b', 'stump_a', 'stump_b',
    'mushroom_a', 'mushroom_b', 'flower_a', 'flower_b', 'campfire_stones', 'fence_a', 'tent_canvas', 'bedroll', 'workbench'];
  function finishAssetLoad() {
    if (assetsState.ready) return;
    assetsState.ready = true;
    var el = document.getElementById('asset-load');
    if (el) { el.classList.add('done'); setTimeout(function () { el.hidden = true; }, 600); }
    try { applyLoadedAssets(); } catch (e) { if (window.console && console.warn) console.warn('v5 assets apply skipped:', e && e.message); }
  }
  function startAssetLoad() {
    var el = document.getElementById('asset-load'), txt = document.getElementById('asset-load-text');
    assetsState.total = MODEL_FILES.length + Object.keys(PBR_DEFS).length * 3;
    if (typeof THREE.GLTFLoader !== 'function') {
      assetsState.failed.push('GLTFLoader');
      finishAssetLoad();
      return;
    }
    if (el) { el.hidden = false; el.classList.remove('done'); }
    function refresh() {
      if (txt) txt.textContent = '숲을 불러오는 중… ' + Math.min(assetsState.done, assetsState.total) + '/' + assetsState.total;
    }
    refresh();
    function onOne() {
      assetsState.done++;
      refresh();
      if (assetsState.done >= assetsState.total) finishAssetLoad();
    }
    var loader = new THREE.GLTFLoader();
    MODEL_FILES.forEach(function (name) {
      loader.load(ASSET_BASE + 'models/' + name + '.glb', function (gltf) {
        try { MODELS[name] = prepareTemplate(gltf.scene, name); assetsState.models++; }
        catch (e) { assetsState.failed.push(name); }
        onOne();
      }, undefined, function () { assetsState.failed.push(name); onOne(); });
    });
    Object.keys(PBR_DEFS).forEach(function (name) {
      var d = PBR_DEFS[name];
      var got = {}, left = 3;
      [['color', true], ['normal', false], ['rough', false]].forEach(function (pr) {
        pbrLoader.load(ASSET_BASE + 'textures/' + d.base + '_' + pr[0] + '.jpg', function (t) {
          if (pr[1]) t.colorSpace = THREE.SRGBColorSpace;
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(d.rep[0], d.rep[1]);
          t.anisotropy = MAX_ANISO;
          got[pr[0]] = t;
          if (--left === 0) { PBR[name] = got; assetsState.tex++; }
          onOne();
        }, undefined, function () { assetsState.failed.push('tex:' + name + ':' + pr[0]); onOne(); });
      });
    });
    setTimeout(function () { if (!assetsState.ready) finishAssetLoad(); }, 8000);
  }

  // ═════════════════════ v11: 넓은 맵 구역 · 4대 기후 세계(바닥·오브젝트·물·눈) ═════════════════════
  // v14: 반지름 75m 대륙 한 조각 — 거점 곁에 들판·숲·바위 지대, 북쪽에 강·호수, 동쪽에 사냥터
  var ZONES = [
    { id: 'camp',   name: '거점',       ico: '🔥', x: 0,     z: 0.42,  r: 4.4 },
    { id: 'grass',  name: '들판',       ico: '🌾', x: -30,   z: 18,    r: 16 },
    { id: 'forest', name: '숲',         ico: '🌲', x: -24,   z: -30,   r: 16 },
    { id: 'rocky',  name: '바위 지대',  ico: '🪨', x: 30,    z: -26,   r: 16 },
    { id: 'water',  name: '강·호수',    ico: '💧', x: 2,     z: -42,   r: 18 },
    { id: 'hunt',   name: '사냥터',     ico: '⚔️', x: 7.4,   z: 4.4,   r: 3.7 }
  ];
  function zoneOf(x, z) {
    var best = ZONES[0], bd = 1e9;
    for (var i = 0; i < ZONES.length; i++) {
      var zn = ZONES[i], d = Math.sqrt((x - zn.x) * (x - zn.x) + (z - zn.z) * (z - zn.z)) - zn.r;
      if (d < bd) { bd = d; best = zn; }
    }
    return best;
  }
  // 기후·계절별 시각 프로필 — 바닥·잎·풀·바위·물 색, 물높이, 눈/얼음 여부 (초원 spring 은 v10 색 그대로)
  //   tint+*Mix: 잎·풀·바위·껍질의 텍스처를 그 기후 색으로 물들인다(0 = 원본 텍스처 그대로).
  var CLIMATE_PROFILE = {
    meadow: {
      base: { ground: 'meadow', groundTint: '#a8b59b', dirt: '#c4b59d', farGround: '#66754e', hill: '#4a6258', farCone: '#2c423c',
              rockMul: '#ffffff', barkMul: '#ffffff', rockTint: '#a8aaa2', rockMix: 0, barkTint: '#8a7a68', barkMix: 0,
              leafTint: '#6f9a55', leafMix: 0, leaf0Tint: '#5d8a4a', leaf0Mix: 0, grassTint: '#8aa860', grassMix: 0,
              natLeafMul: '#ffffff', natGrassMul: '#ffffff',
              grassPal: [0xd4dcc0, 0xbcc9a4, 0xe2e6cc, 0xaebd92, 0xc6cfac, 0xd8ddbc], water: '#c2d4d8', waterEm: '#08161f', stream: '#9fc4d4' },
      seasons: {
        spring: {},
        summer: { groundTint: '#9fb67e', farGround: '#587244', hill: '#465f45', farCone: '#2f4a3a', leafTint: '#4f8c3c', leafMix: 0.36, leaf0Tint: '#427a36', leaf0Mix: 0.34, grassTint: '#6f9a45', grassMix: 0.26, natLeafMul: '#dff5d2', natGrassMul: '#e2f2c8', grassPal: [0xbfd99e, 0xa6c98c, 0xd4e6b4, 0x9ac07e, 0xb6d194, 0xc8de9e] },
        autumn: { groundTint: '#c2aa80', farGround: '#8a6a40', hill: '#7a5c3a', farCone: '#6e5230', leafTint: '#d98a2e', leafMix: 0.86, leaf0Tint: '#c47a2a', leaf0Mix: 0.8, grassTint: '#b99a4a', grassMix: 0.66, natLeafMul: '#ffe2b0', natGrassMul: '#f0dca8', grassPal: [0xd9c07a, 0xc9a85c, 0xe8d28e, 0xbfa052, 0xd2b46a, 0xe2cc84], water: '#a8c2d0' },
        winter: { ground: 'snow', groundTint: '#ffffff', farGround: '#c4d0dc', hill: '#a9b8c8', farCone: '#8fa2b4', rockTint: '#b9c6d4', rockMix: 0.5, barkTint: '#8f8a84', barkMix: 0.25,
                  leafTint: '#f2f8fc', leafMix: 0.94, leaf0Tint: '#e8f0f6', leaf0Mix: 0.92, grassTint: '#f0f6fb', grassMix: 0.93, natLeafMul: '#dfeffc', natGrassMul: '#d8e4ec',
                  grassPal: [0xdde8f0, 0xc9d8e4, 0xeef5fa, 0xbccbda, 0xd2e0ea, 0xe8f0f6], water: '#cfe4ee', stream: '#dbeaf2', dirt: '#b8b4ac' }
      }
    },
    wetland: {
      base: { ground: 'wetland', groundTint: '#ffffff', dirt: '#a89c80', farGround: '#46543e', hill: '#3c5145', farCone: '#283e36',
              rockMul: '#ffffff', barkMul: '#ffffff', rockTint: '#6f7a68', rockMix: 0.32, barkTint: '#7e7666', barkMix: 0.2,
              leafTint: '#3f7a4a', leafMix: 0.5, leaf0Tint: '#356e42', leaf0Mix: 0.46, grassTint: '#5f8a4a', grassMix: 0.45,
              natLeafMul: '#b8e0ae', natGrassMul: '#c2dca8',
              grassPal: [0x86a86a, 0x74965c, 0x9ab878, 0x688a54, 0x8eb070, 0xa4c080], water: '#7a8f5c', waterEm: '#0a1408', stream: '#7a9a6a', waterScale: 1.0, waterOp: 0.94 },
      seasons: {
        spring: { groundTint: '#c6d2c0', farGround: '#44543c', hill: '#3a4e40', leafTint: '#4a8a48', leafMix: 0.52, leaf0Tint: '#407e40', leaf0Mix: 0.48, grassTint: '#6a9450', grassMix: 0.5, natLeafMul: '#bfe4b0', natGrassMul: '#c2dca8', waterScale: 1.04, waterOp: 0.95, water: '#7a9a6c', dirt: '#b0a890' },
        summer: { groundTint: '#b9c9b6', farGround: '#3d4c38', hill: '#35483c', leafTint: '#2f6e40', leafMix: 0.56, leaf0Tint: '#2a6238', leaf0Mix: 0.52, grassTint: '#4f7a42', grassMix: 0.5, natLeafMul: '#a2dc9c', natGrassMul: '#a6d090', waterScale: 1.14, waterOp: 1.0, water: '#6a8250', dirt: '#8e927a' },
        autumn: { groundTint: '#f2e8c8', farGround: '#5e6448', hill: '#4e5a40', leafTint: '#6f8a4a', leafMix: 0.46, leaf0Tint: '#5f7c42', leaf0Mix: 0.44, grassTint: '#a8a05e', grassMix: 0.58, natLeafMul: '#d2dca8', natGrassMul: '#ded6a4', waterScale: 0.70, waterOp: 0.82, water: '#8a9a5c', dirt: '#c8b890' },
        winter: { groundTint: '#e2e0cc', farGround: '#56605a', hill: '#48544e', leafTint: '#7c8460', leafMix: 0.42, leaf0Tint: '#6e7856', leaf0Mix: 0.4, grassTint: '#b0aa78', grassMix: 0.6, natLeafMul: '#c8ccc0', natGrassMul: '#c4c0a8', waterScale: 0.72, waterOp: 0.80, water: '#8a9a8a', dirt: '#a8a490' }
      }
    },
    desert: {
      base: { ground: 'desert', groundTint: '#ffffff', dirt: '#d9bc8c', farGround: '#c9a468', hill: '#b8925a', farCone: '#a8854c',
              rockMul: '#ffffff', barkMul: '#ffffff', rockTint: '#c98f52', rockMix: 0.55, barkTint: '#a88960', barkMix: 0.32,
              leafTint: '#b0a050', leafMix: 0.82, leaf0Tint: '#a09448', leaf0Mix: 0.8, grassTint: '#c8aa5c', grassMix: 0.84,
              natLeafMul: '#ddd49c', natGrassMul: '#e8d69a',
              grassPal: [0xd2bd7a, 0xc4a860, 0xe2cf90, 0xb89c54, 0xccb46a, 0xdcc884], water: '#4e9c9a', waterEm: '#08201e', stream: '#58a8a2' },
      seasons: {
        spring: { groundTint: '#f6ecd0', farGround: '#d2b078', hill: '#bb965c', leafTint: '#b6a852', leafMix: 0.82, leaf0Tint: '#a89a4c', leaf0Mix: 0.8, grassTint: '#c8ac60', grassMix: 0.84, natGrassMul: '#ecdca0', water: '#4aa6a0' },
        summer: { groundTint: '#ffe8bc', farGround: '#dcb272', hill: '#c89a58', leafTint: '#c2ac54', leafMix: 0.84, leaf0Tint: '#b4a04c', leaf0Mix: 0.82, grassTint: '#d2b060', grassMix: 0.86, natGrassMul: '#f4e0a4', water: '#4aa6a0' },
        autumn: { groundTint: '#eedcb4', farGround: '#bd9c64', hill: '#a98a5a', leafTint: '#9c9650', leafMix: 0.76, leaf0Tint: '#8e8c48', leaf0Mix: 0.74, grassTint: '#b8a25e', grassMix: 0.78, natGrassMul: '#d2cc9c', water: '#5a9aa8' },
        winter: { groundTint: '#e9dcc0', farGround: '#bfa574', hill: '#ab9062', leafTint: '#a09a58', leafMix: 0.78, leaf0Tint: '#928e50', leaf0Mix: 0.76, grassTint: '#bca868', grassMix: 0.8, natGrassMul: '#d8d0a8', water: '#5a9cb0' }
      }
    },
    snow: {
      base: { ground: 'snow', groundTint: '#ffffff', dirt: '#c8d2dc', farGround: '#cfdbe6', hill: '#b4c2d2', farCone: '#8ea0b2',
              rockMul: '#ffffff', barkMul: '#ffffff', rockTint: '#a8b8c8', rockMix: 0.5, barkTint: '#8e8882', barkMix: 0.28,
              leafTint: '#e8f2f6', leafMix: 0.92, leaf0Tint: '#dce8ee', leaf0Mix: 0.9, grassTint: '#e8f0f6', grassMix: 0.92,
              natLeafMul: '#cfe0dc', natGrassMul: '#c8d6d6',
              grassPal: [0xd8e2e8, 0xc4d2dc, 0xe8f0f6, 0xb8c8d4, 0xcfdbe4, 0xe2ebf2], water: '#bfe0f0', waterEm: '#102a38', stream: '#c8e6f2' },
      seasons: {
        spring: { groundTint: '#d2dad8', farGround: '#aeb8bc', hill: '#9eacb6', leafTint: '#a8c0a8', leafMix: 0.72, leaf0Tint: '#98b298', leaf0Mix: 0.7, grassTint: '#a8b89a', grassMix: 0.7, natLeafMul: '#c0d8be', natGrassMul: '#b6c8a6', waterScale: 0.9, dirt: '#a8a898' },
        summer: { groundTint: '#cfd6cc', farGround: '#9fae9e', hill: '#8fa094', leafTint: '#7fae6a', leafMix: 0.62, leaf0Tint: '#74a45e', leaf0Mix: 0.6, grassTint: '#9bb07e', grassMix: 0.55, natLeafMul: '#c8e6b4', natGrassMul: '#c0dca0', waterScale: 0.95, dirt: '#9c9c84' },
        autumn: { groundTint: '#dfe4e6', farGround: '#b4bec2', hill: '#a4b0b8', leafTint: '#b4a878', leafMix: 0.72, leaf0Tint: '#a89a6c', leaf0Mix: 0.7, grassTint: '#b0b290', grassMix: 0.7, natLeafMul: '#d0d8c4', natGrassMul: '#c8c8ac', waterScale: 0.85, dirt: '#a0a090' },
        winter: { groundTint: '#ffffff', farGround: '#dbe5ee', hill: '#c2d0de', leafTint: '#f4fafd', leafMix: 0.95, leaf0Tint: '#eaf2f7', leaf0Mix: 0.94, grassTint: '#f2f8fc', grassMix: 0.95, natLeafMul: '#e2f0ee', waterScale: 1.0, dirt: '#d4dce4' }
      }
    }
  };
  var CLIMATE_GROUND_TEX = {};
  (function buildClimateGroundTex() {
    // 습지 — 젖은 진흙·이끼 물기
    CLIMATE_GROUND_TEX.wetland = texFrom(paintCanvas(256, function (u, v) {
      var big = fbm(u * 4, v * 4, 4, 4, 311), mid = fbm(u * 11, v * 11, 3, 11, 323), fine = fbm(u * 40, v * 40, 2, 40, 337);
      var c = mix3([48, 54, 36], [92, 98, 64], big);
      c = mix3(c, [48, 58, 50], clamp01((mid - 0.5) * 3.4) * 0.75);
      c = mix3(c, [76, 82, 52], clamp01((fbm(u * 7, v * 7, 2, 7, 347) - 0.56) * 3.0) * 0.5);
      var light = 0.82 + 0.34 * fine;
      return [c[0] * light, c[1] * light, c[2] * light];
    }), [14, 14]);
    // 사막 — 따뜻한 모래결 + 바람결 물결
    CLIMATE_GROUND_TEX.desert = texFrom(paintCanvas(256, function (u, v) {
      var big = fbm(u * 4, v * 4, 3, 4, 411), fine = fbm(u * 36, v * 36, 2, 36, 427);
      var ripple = 0.5 + 0.5 * Math.sin((v * 18 + fbm(u * 3, v * 3, 2, 3, 431) * 2.4) * Math.PI * 2);
      var c = mix3([186, 150, 90], [230, 198, 132], big * 0.7 + 0.3 * ripple);
      var light = 0.9 + 0.2 * fine;
      c = [c[0] * light, c[1] * light, c[2] * light * 0.96];
      if (hash2(Math.floor(u * 256), Math.floor(v * 256), 441) > 0.994) c = mix3(c, [250, 236, 206], 0.7);
      return c;
    }), [14, 14]);
    // 설원 — 눈결 + 푸른 그림자
    CLIMATE_GROUND_TEX.snow = texFrom(paintCanvas(256, function (u, v) {
      var big = fbm(u * 4, v * 4, 4, 4, 511), fine = fbm(u * 30, v * 30, 2, 30, 523);
      var c = mix3([196, 210, 226], [248, 251, 255], big);
      var light = 0.96 + 0.08 * fine;
      c = [c[0] * light, c[1] * light, c[2] * light];
      if (hash2(Math.floor(u * 256), Math.floor(v * 256), 531) > 0.995) c = [255, 255, 255];
      return c;
    }), [14, 14]);
    CLIMATE_GROUND_TEX.meadow = groundTex;
  })();
  var climateGroups = {}, climateRefs = {};
  function makeWaterMat(color, emissive, opacity) {
    var m = new THREE.MeshStandardMaterial({
      map: waterTex, normalMap: waterRippleTex, color: color, roughness: 0.16, metalness: 0.12,
      envMap: WATER_ENV || null, envMapIntensity: 1.15, transparent: true, opacity: opacity === undefined ? 0.9 : opacity,
      emissive: emissive || 0x08161f, emissiveIntensity: 0.35
    });
    if (m.normalScale && m.normalScale.set) m.normalScale.set(0.85, 0.85);
    return m;
  }
  function addFlatDisc(parent, x, z, rx, rz, y, matr, rot) {
    var m = new THREE.Mesh(new THREE.CircleGeometry(1, 30), matr);
    m.rotation.x = -Math.PI / 2; if (rot) m.rotation.z = rot;
    m.position.set(x, y || 0.055, z); m.scale.set(rx, rz, 1);
    m.renderOrder = 2; parent.add(m); return m;
  }
  function makeMangrove(seed) {
    var g = new THREE.Group();
    var rng = makeRng(900 + seed * 13);
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.22, 1.7, 6), barkDarkMat);
    trunk.position.y = 0.95; trunk.rotation.z = (rng() - 0.5) * 0.24; g.add(trunk);
    for (var r = 0; r < 5; r++) {
      var ra = (r / 5) * Math.PI * 2 + seed;
      var root = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.85, 4), barkDarkMat);
      root.position.set(Math.cos(ra) * 0.26, 0.36, Math.sin(ra) * 0.26);
      root.rotation.set(Math.sin(ra) * 0.7, 0, -Math.cos(ra) * 0.7); g.add(root);
    }
    for (var i = 0; i < 5; i++) {
      var a = i * 1.26 + seed * 0.7;
      var blob = rockBlob(0.62 + (i % 2) * 0.14, seed * 7 + i, 1.25, 0.62, 1.15, Math.cos(a) * 0.55, 2.05 + (i % 2) * 0.22, Math.sin(a) * 0.55, [i * 0.4, i * 0.9, 0], leafMats[i % 2]);
      g.add(blob);
    }
    var top = rockBlob(0.55, seed * 11 + 3, 1.2, 0.6, 1.1, 0, 2.42, 0, [0.2, 0.5, 0], leafMats[2]);
    g.add(top);
    return shadowOn(g);
  }
  function makePalm(seed) {
    var g = new THREE.Group();
    var trunkM = new THREE.MeshStandardMaterial({ map: barkTex, color: 0xa8865c, roughness: 0.95 });
    var lean = 0.12 + (seed % 3) * 0.05;
    var segs = 5;
    for (var i = 0; i < segs; i++) {
      var t = new THREE.Mesh(new THREE.CylinderGeometry(0.07 - i * 0.006, 0.1 - i * 0.007, 0.56, 6), trunkM);
      t.position.set(Math.sin(lean * i * 0.5) * 0.36, 0.26 + i * 0.5, 0); t.rotation.z = -lean * i * 0.16; g.add(t);
    }
    var topY = 0.26 + segs * 0.5 - 0.1, topX = Math.sin(lean * segs * 0.28) * 0.4;
    var frondM = new THREE.MeshStandardMaterial({ color: 0x4f8a44, roughness: 0.9, side: THREE.DoubleSide });
    for (var f = 0; f < 7; f++) {
      var a = (f / 7) * Math.PI * 2 + seed;
      var frond = new THREE.Mesh(new THREE.ConeGeometry(0.13, 1.35, 4), frondM);
      frond.scale.set(1, 1, 0.3);
      frond.position.set(topX + Math.cos(a) * 0.52, topY + 0.08, Math.sin(a) * 0.52);
      frond.rotation.set(Math.sin(a) * 1.18, -a, -Math.cos(a) * 1.18);
      g.add(frond);
    }
    return shadowOn(g);
  }
  function makeCactus(seed) {
    var g = new THREE.Group();
    var gm = new THREE.MeshStandardMaterial({ color: 0x4f8f4a, roughness: 0.85 });
    var fm = new THREE.MeshStandardMaterial({ color: 0xe07a8a, roughness: 0.7 });
    var h = 1.25 + (seed % 3) * 0.28;
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, h, 7), gm); trunk.position.y = h / 2; g.add(trunk);
    var cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 7, 5), gm); cap.position.y = h; g.add(cap);
    [-1, 1].forEach(function (s, si) {
      if ((seed + si) % 3 === 0) return;
      var ah = h * (0.42 + si * 0.08), ay = h * (0.42 + si * 0.1);
      var arm = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 6), gm);
      arm.rotation.z = s * Math.PI / 2; arm.position.set(s * 0.26, ay, 0); g.add(arm);
      var up = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, ah, 6), gm);
      up.position.set(s * 0.44, ay + ah / 2, 0); g.add(up);
      var c2 = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), gm); c2.position.set(s * 0.44, ay + ah, 0); g.add(c2);
    });
    var fl = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 4), fm); fl.position.y = h + 0.12; g.add(fl);
    return shadowOn(g);
  }
  function makeSnowPine(seed) {
    var g = new THREE.Group();
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.24, 1.5, 7), barkDarkMat); trunk.position.y = 0.75; g.add(trunk);
    var snowM = new THREE.MeshStandardMaterial({ color: 0xf4f8fc, roughness: 0.95 });
    var tiers = [[1.02, 0.9, 1.45], [0.84, 0.82, 1.95], [0.64, 0.74, 2.42], [0.44, 0.66, 2.84], [0.26, 0.56, 3.2]];
    for (var i = 0; i < tiers.length; i++) {
      var t = tiers[i];
      var cone = new THREE.Mesh(new THREE.ConeGeometry(t[0], t[1], 8), leafMats[(seed + i) % 2]);
      cone.position.y = t[2]; cone.rotation.y = seed * 0.6 + i * 0.5; g.add(cone);
      var cap = new THREE.Mesh(new THREE.ConeGeometry(t[0] * 0.74, t[1] * 0.52, 8), snowM);
      cap.position.y = t[2] + t[1] * 0.26; cap.rotation.y = cone.rotation.y; g.add(cap);
    }
    return shadowOn(g);
  }
  var rockBlobSnowMat = new THREE.MeshStandardMaterial({ map: rockTex, color: 0xb8c6d6, roughness: 1.0 });
  function buildClimateWorld() {
    ['meadow', 'wetland', 'desert', 'snow'].forEach(function (cid) {
      var g = new THREE.Group(); g.visible = false; scene.add(g); climateGroups[cid] = g;
    });
    // ── 초원: 시냇물 + 들꽃 ──
    (function () {
      var g = climateGroups.meadow;
      climateRefs.meadowStreamMat = makeWaterMat(0x9fc4d4, 0x0a1a24, 0.88);
      addFlatDisc(g, 1.5, -18.0, 11.5, 1.9, 0.052, climateRefs.meadowStreamMat, 0.34);
      for (var i = 0; i < 10; i++) {
        var t = i / 9, x = 1.5 + Math.cos(0.34) * (t - 0.5) * 20, z = -18.0 - Math.sin(0.34) * (t - 0.5) * 20;
        var side = (i % 2) ? 1 : -1, sx = x + Math.sin(0.34) * side * 2.0, sz = z - Math.cos(0.34) * side * 2.0;
        g.add(rockBlob(0.26 + (i % 3) * 0.06, 40 + i, 1.1, 0.6, 1.0, sx, 0.12, sz, [0, i * 1.1, 0.2], i % 2 ? rockMat : rockDarkMat));
      }
      var fcols = [0xf2b6c8, 0xffe08a, 0xffffff, 0xc8a8f0, 0xffc890];
      for (var fi = 0; fi < 20; fi++) {
        var fa = (fi * 2.39) % 6.28, fr = 1.4 + (fi * 0.77) % 4.6;
        var fx = -12.5 + Math.cos(fa) * fr, fz = 7.0 + Math.sin(fa) * fr * 0.85;
        var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.24, 4), mat(0x5e7a48)); stem.position.set(fx, 0.12, fz); g.add(stem);
        var bloom = new THREE.Mesh(new THREE.SphereGeometry(0.055, 5, 4), mat(fcols[fi % fcols.length])); bloom.position.set(fx, 0.26, fz); bloom.scale.y = 0.6; g.add(bloom);
      }
    })();
    // ── 습지: 늪·웅덩이·갈대·수련잎·맹그로브 ──
    (function () {
      var g = climateGroups.wetland;
      climateRefs.wetlandMat = makeWaterMat(0x7a8f5c, 0x0a1408, 0.94);
      climateRefs.wetlandPonds = [];
      [[1.5, -18.2, 4.8, 3.4, 0.2], [-3.4, -15.4, 2.7, 2.0, -0.3], [5.8, -20.0, 2.4, 1.8, 0.5]].forEach(function (p) {
        var m = addFlatDisc(g, p[0], p[1], p[2], p[3], 0.052, climateRefs.wetlandMat, p[4]);
        climateRefs.wetlandPonds.push({ mesh: m, rx: p[2], rz: p[3] });
        // 둘레 진흙 둑
        for (var k = 0; k < 5; k++) {
          var a = k * 1.26 + p[4];
          g.add(rockBlob(0.3 + (k % 2) * 0.1, 70 + k, 1.4, 0.34, 1.1, p[0] + Math.cos(a) * (p[2] + 0.2), 0.06, p[1] + Math.sin(a) * (p[3] + 0.2), [0, k, 0], rockDarkMat));
        }
      });
      var padM = new THREE.MeshStandardMaterial({ color: 0x5c8a4e, roughness: 0.75, side: THREE.DoubleSide });
      for (var li = 0; li < 14; li++) {
        var la = (li * 2.11) % 6.28, lr = 0.5 + (li * 0.37) % 2.6;
        var pad = addFlatDisc(g, 1.5 + Math.cos(la) * lr * 1.4, -18.2 + Math.sin(la) * lr * 0.85, 0.26 + (li % 3) * 0.05, 0.2 + (li % 2) * 0.04, 0.062, padM, li);
        pad.renderOrder = 3;
      }
      var reedM = [mat(0x6f8f4a), mat(0x8a9a52), mat(0x5c7a42)];
      for (var ri = 0; ri < 54; ri++) {
        var ra = (ri * 1.73) % 6.28, rr = 1.2 + ((ri * 0.61) % 4.2);
        var rx = 1.5 + Math.cos(ra) * rr, rz = -18.2 + Math.sin(ra) * rr * 0.72;
        var rh = 0.8 + (ri % 4) * 0.16;
        var reed = new THREE.Mesh(new THREE.ConeGeometry(0.022, rh, 4), reedM[ri % 3]);
        reed.position.set(rx, rh / 2, rz); reed.rotation.set((ri % 3 - 1) * 0.08, 0, (ri % 2 ? 1 : -1) * 0.06); g.add(reed);
      }
      [[-11.2, -11.8, 1.0], [-8.2, -13.6, 1.15], [-6.4, -10.2, 0.9], [4.8, -17.0, 1.05], [-1.4, -13.8, 0.95], [-13.4, -8.4, 1.0]].forEach(function (t, i) {
        var mg = makeMangrove(i + 1); mg.scale.setScalar(t[2] * 1.25); mg.position.set(t[0], 0, t[1]); g.add(mg);
      });
    })();
    // ── 사막: 모래언덕·사암 바위·선인장·오아시스·마른 풀 ──
    (function () {
      var g = climateGroups.desert;
      var sandM = new THREE.MeshStandardMaterial({ color: 0xd9b877, roughness: 1.0 });
      var sandRockM = new THREE.MeshStandardMaterial({ map: rockTex, color: 0xd9a05c, roughness: 1.0 });
      [[15.8, 6.2, 4.6, 0.55, 3.2], [-20.2, -4.0, 4.0, 0.5, 3.0], [-6.0, 16.2, 5.0, 0.52, 3.4], [8.6, -7.6, 3.4, 0.45, 2.6], [-18.0, -12.0, 3.8, 0.45, 2.8], [15.0, -17.0, 3.4, 0.42, 2.6]].forEach(function (d, i) {
        var m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), sandM);
        m.position.set(d[0], -0.12, d[1]); m.scale.set(d[2], d[3], d[4]); m.rotation.y = i * 0.7; m.receiveShadow = true; g.add(m);
      });
      [[12.2, -9.0, 1.0], [15.2, -12.6, 1.25], [13.6, -14.2, 0.9], [17.0, -8.6, 1.1], [10.2, -12.0, 0.85], [-14.6, -13.4, 1.15]].forEach(function (r, i) {
        g.add(rockBlob(r[2], 90 + i, 1.0, 1.25 + (i % 2) * 0.4, 0.95, r[0], r[2] * 0.75, r[1], [0.1, i * 1.3, 0.08], sandRockM));
      });
      [[-9.4, 6.2, 1.0], [-14.6, 9.8, 1.2], [-12.0, 12.4, 0.9], [-11.2, 3.6, 1.05], [12.8, -6.2, 1.1], [16.4, -14.8, 0.95], [-3.8, 11.2, 1.0], [9.6, 9.8, 0.95]].forEach(function (c, i) {
        var cc = makeCactus(i + 1); cc.scale.setScalar(c[2]); cc.position.set(c[0], 0, c[1]); cc.rotation.y = i * 1.1; g.add(cc);
      });
      // 오아시스(물가 구역)
      var oasisG = new THREE.Group(); g.add(oasisG);
      var greenDisc = addFlatDisc(oasisG, 1.5, -18.0, 4.4, 3.4, 0.028, new THREE.MeshStandardMaterial({ color: 0x6f8f54, roughness: 1.0 }), 0);
      climateRefs.oasisMat = makeWaterMat(0x3f9aa0, 0x08201e, 0.92);
      addFlatDisc(oasisG, 1.5, -18.2, 2.3, 1.8, 0.056, climateRefs.oasisMat, 0.3);
      [[-1.2, -15.6, 1.05], [4.2, -16.0, 1.15], [3.6, -20.6, 1.0], [-0.4, -20.2, 1.1]].forEach(function (t, i) {
        var pm = makePalm(i + 1); pm.scale.setScalar(t[2]); pm.position.set(t[0], 0, t[1]); pm.rotation.y = i * 0.9; oasisG.add(pm);
      });
      var dryM = [mat(0xb09a58), mat(0x9c8648), mat(0xc4ac68)];
      for (var si = 0; si < 26; si++) {
        var sa = (si * 2.31) % 6.28, sr = 1.0 + (si * 0.53) % 4.6;
        var sx = -12.5 + Math.cos(sa) * sr, sz = 7.0 + Math.sin(sa) * sr * 0.85;
        if (Math.hypot(sx - 1.5, sz + 18.0) < 4.6) continue;
        for (var b = 0; b < 3; b++) {
          var cone2 = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.5 + (si % 3) * 0.1, 4), dryM[(si + b) % 3]);
          cone2.position.set(sx + (b - 1) * 0.07, 0.26, sz + (b % 2) * 0.06); cone2.rotation.z = (b - 1) * 0.35; g.add(cone2);
        }
      }
    })();
    // ── 설원: 눈더미·얼음·해빙 웅덩이·눈 소나무 ──
    (function () {
      var g = climateGroups.snow;
      var snowM = new THREE.MeshStandardMaterial({ color: 0xf3f8fc, roughness: 0.95 });
      [[-11.6, -10.2, 2.2, 0.45, 1.8], [14.2, -9.0, 1.9, 0.42, 1.6], [-3.8, -14.8, 2.4, 0.4, 1.9], [6.4, 10.2, 2.6, 0.45, 2.0], [-16.0, 6.4, 2.4, 0.42, 1.9], [16.4, -14.0, 2.0, 0.4, 1.7], [-6.6, 12.6, 2.2, 0.4, 1.8], [9.0, -12.4, 2.4, 0.42, 1.8]].forEach(function (d, i) {
        var m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 7), snowM);
        m.position.set(d[0], -0.08, d[1]); m.scale.set(d[2], d[3], d[4]); m.rotation.y = i * 0.8; m.receiveShadow = true; g.add(m);
      });
      [[-9.8, -12.0, 1.15], [-12.4, -9.6, 1.05], [-7.4, -13.8, 1.1], [-14.0, 4.8, 1.05], [4.4, -14.8, 1.0], [-13.0, 9.8, 0.95]].forEach(function (t, i) {
        var sp = makeSnowPine(i + 1); sp.scale.setScalar(t[2]); sp.position.set(t[0], 0, t[1]); g.add(sp);
      });
      // 얼어붙은 호수(긴 겨울) ↔ 해빙 웅덩이(해빙기)
      var iceM = new THREE.MeshStandardMaterial({ color: 0xcfe8f6, roughness: 0.16, metalness: 0.18, transparent: true, opacity: 0.9, envMap: WATER_ENV || null, envMapIntensity: 1.0 });
      var iceG = new THREE.Group(); g.add(iceG); climateRefs.snowIce = iceG;
      [[1.5, -18.2, 4.2, 3.1], [-3.2, -15.2, 2.0, 1.5], [5.4, -19.8, 1.8, 1.4]].forEach(function (p, i) {
        addFlatDisc(iceG, p[0], p[1], p[2], p[3], 0.05, iceM, i * 0.4);
      });
      var thawG = new THREE.Group(); g.add(thawG); climateRefs.snowThaw = thawG;
      climateRefs.snowThawMat = makeWaterMat(0x6fa8c4, 0x102a38, 0.86);
      [[1.5, -18.2, 3.0, 2.2], [-3.2, -15.2, 1.4, 1.05], [5.4, -19.8, 1.3, 1.0]].forEach(function (p, i) {
        addFlatDisc(thawG, p[0], p[1], p[2], p[3], 0.052, climateRefs.snowThawMat, i * 0.4);
      });
      thawG.visible = false;
      [[12.6, -9.4, 0.95], [15.6, -12.2, 1.15], [13.4, -14.0, 0.85], [16.8, -8.4, 1.0], [10.4, -12.6, 0.9]].forEach(function (r, i) {
        g.add(rockBlob(r[2], 120 + i, 1.0, 0.95, 0.95, r[0], r[2] * 0.5, r[1], [0, i * 1.2, 0], rockBlobSnowMat || rockMat));
      });
    })();
  }
  buildClimateWorld();
  // v14: 맵을 가로지르는 강줄기 — 북쪽 호수(발원)에서 남쪽 들판까지 굽이쳐 흐른다.
  //   사막은 마른 강바닥(와디), 설원은 해 빙·여름에만 물이 드러난다(snowThaw 그룹과 함께 보임).
  (function buildV14River() {
    var path = [[4, -66, 3.4, 3.0], [2, -56, 3.0, 3.2], [6, -47, 2.8, 3.4], [2, -38, 2.6, 3.2], [-6, -30, 2.6, 3.4], [-13, -20, 2.4, 3.4], [-15, -9, 2.4, 3.2], [-12, 2, 2.4, 3.4], [-6, 12, 2.6, 3.4], [2, 22, 2.8, 3.4], [8, 34, 3.0, 3.4], [8, 46, 3.2, 3.4], [4, 58, 3.4, 3.2], [0, 68, 3.6, 3.0]];
    var wadiMat = new THREE.MeshStandardMaterial({ color: 0xb99a68, roughness: 1.0 });
    ['meadow', 'wetland', 'desert', 'snow'].forEach(function (cid) {
      if (cid === 'snow') {
        if (climateRefs.snowThaw) path.forEach(function (p, i) { addFlatDisc(climateRefs.snowThaw, p[0], p[1], p[2], p[3], 0.048, climateRefs.snowThawMat, i * 0.3); });
        return;
      }
      var g = climateGroups[cid]; if (!g) return;
      var m = cid === 'meadow' ? climateRefs.meadowStreamMat : (cid === 'wetland' ? climateRefs.wetlandMat : wadiMat);
      path.forEach(function (p, i) { addFlatDisc(g, p[0], p[1], p[2], p[3], cid === 'desert' ? 0.036 : 0.05, m, i * 0.3); });
    });
  })();
  function currentProfile() {
    var cid = state.climate || 'meadow', sid = state.season || 'spring';
    var cdef = CLIMATE_PROFILE[cid] || CLIMATE_PROFILE.meadow;
    var base = cdef.base, ov = (cdef.seasons && cdef.seasons[sid]) || {};
    var p = {};
    Object.keys(base).forEach(function (k) { p[k] = base[k]; });
    Object.keys(ov).forEach(function (k) { p[k] = ov[k]; });
    p.climate = cid; p.season = sid;
    return p;
  }
  // v11: 잎·풀·바위·껍질 텍스처를 기후 색으로 물들이는 캔버스 재염색 (원본 텍스처는 그대로 두고 결과만 캐시)
  var _tintTexCache = {};
  function makeTintedTex(kind, src, tintHex, mixAmt) {
    var key = kind + '|' + tintHex + '|' + Math.round(mixAmt * 100);
    if (_tintTexCache[key]) return _tintTexCache[key];
    try {
      var img = src && src.image;
      if (!img || !img.getContext) { _tintTexCache[key] = src; return src; }
      var w = img.width, h = img.height;
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      var g = cv.getContext('2d'); g.drawImage(img, 0, 0);
      var id = g.getImageData(0, 0, w, h), d = id.data;
      var tc = parseInt(String(tintHex).replace('#', ''), 16), tr = (tc >> 16) & 255, tg = (tc >> 8) & 255, tb = tc & 255;
      var k = clamp01(mixAmt);
      for (var i = 0; i < d.length; i += 4) {
        var a = d[i + 3]; if (a < 4) continue;
        var lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        var val = 0.5 + lum * 1.05;   // 원본 명암 결을 살려 tint 색 쪽으로 섞는다
        var r = d[i] * (1 - k) + Math.min(255, tr * val) * k;
        var gg = d[i + 1] * (1 - k) + Math.min(255, tg * val) * k;
        var b = d[i + 2] * (1 - k) + Math.min(255, tb * val) * k;
        d[i] = r; d[i + 1] = gg; d[i + 2] = b;
      }
      g.putImageData(id, 0, 0);
      var t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO;
      _tintTexCache[key] = t;
      return t;
    } catch (e) { _tintTexCache[key] = src; return src; }
  }
  var BASE_LEAF_C = [new THREE.Color(0xe6ecdc), new THREE.Color(0xe6ecdc), new THREE.Color(0xd8dfd0)];
  var BASE_LEAF_MAP = [leafConiferPBR.color, leafBroadPBR.color, leafConiferPBR.color];
  var BASE_LEAF_KIND = ['leafC', 'leafB', 'leafC'];
  function recolorGrass(p) {
    var pal = p.grassPal;
    if (!pal || !pal.length) return;
    if (grassInst) {
      var solid = (p.grassMix || 0) > 0.05;
      var gBase = naturalMat('grass', 'nature');
      var gMap = solid ? makeTintedTex('grass', NAT_TEXSETS.grass.color, p.grassTint || '#8aa860', p.grassMix) : NAT_TEXSETS.grass.color;
      var col = new THREE.Color();
      for (var m = 0; m < grassInst.meshes.length; m++) {
        var im = grassInst.meshes[m];
        grassInst.tinted = solid;
        if (im.material.map !== gMap) { im.material.map = gMap; im.material.color.set(0xffffff); im.material.needsUpdate = true; }
        for (var k = 0; k < grassInst.data.length; k++) { col.setHex(pal[k % pal.length]); im.setColorAt(k, col); }
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    }
    if (grassProc) {
      var col2 = new THREE.Color();
      for (var i = 0; i < grassProc.count; i++) { col2.setHex(pal[i % pal.length]); grassProc.setColorAt(i, col2); }
      if (grassProc.instanceColor) grassProc.instanceColor.needsUpdate = true;
    }
  }
  function applyVisualProfile(snap) {
    var p = currentProfile();
    var cid = p.climate, sid = p.season;
    for (var gk in climateGroups) if (Object.prototype.hasOwnProperty.call(climateGroups, gk)) climateGroups[gk].visible = (gk === cid);
    // 바닥 — 초원(봄·여름·가을)은 PBR 흙 텍스처 그대로, 나머지/초원 겨울은 기후 캔버스 텍스처
    var useCanvas = (cid !== 'meadow') || (sid === 'winter');
    if (!useCanvas && PBR.ground) {
      groundMat.map = PBR.ground.color;
      groundMat.color.set(p.groundTint);
    } else {
      groundMat.map = CLIMATE_GROUND_TEX[p.ground] || CLIMATE_GROUND_TEX[cid] || groundTex;
      groundMat.color.set(p.groundTint || '#ffffff');
    }
    groundMat.needsUpdate = true;
    farGround.material.color.set(p.farGround);
    dirtMat.color.set(p.dirt || '#c4b59d');
    // ── 바위·껍질·잎 (절차 + GLB 공용) — 텍스처 재염색 ──
    var rMap = (p.rockMix || 0) > 0.02 ? makeTintedTex('rock', rockTex, p.rockTint || '#a8aaa2', p.rockMix) : rockTex;
    rockMat.map = rMap; rockMat.color.set(p.rockMix > 0.02 ? '#ffffff' : (p.rockMul || '#ffffff')); rockMat.needsUpdate = true;
    rockDarkMat.map = rMap; rockDarkMat.color.set(p.rockMix > 0.02 ? '#9a9a9a' : '#908c88'); rockDarkMat.needsUpdate = true;
    var bMap = (p.barkMix || 0) > 0.02 ? makeTintedTex('bark', barkTex, p.barkTint || '#8a7a68', p.barkMix) : barkTex;
    barkMat.map = bMap; barkMat.color.set(p.barkMix > 0.02 ? '#ffffff' : '#ffffff'); barkMat.needsUpdate = true;
    barkDarkMat.map = bMap; barkDarkMat.color.set(p.barkMix > 0.02 ? '#b4b4b4' : '#a29080'); barkDarkMat.needsUpdate = true;
    for (var li = 0; li < leafMats.length; li++) {
      var lkind = BASE_LEAF_KIND[li], lt = li === 0 || li === 2 ? (p.leaf0Tint || p.leafTint) : p.leafTint;
      var lmix = li === 0 || li === 2 ? (p.leaf0Mix !== undefined ? p.leaf0Mix : p.leafMix) : p.leafMix;
      var lmap = (lmix || 0) > 0.02 ? makeTintedTex(lkind, BASE_LEAF_MAP[li], lt || '#6f9a55', lmix) : BASE_LEAF_MAP[li];
      leafMats[li].map = lmap; leafMats[li].color.set((lmix || 0) > 0.02 ? '#ffffff' : BASE_LEAF_C[li]); leafMats[li].needsUpdate = true;
    }
    // GLB 자연물 재질 캐시 — 종류별로 같은 재염색 텍스처를 공유한다
    Object.keys(_matCache).forEach(function (key) {
      var m = _matCache[key], ud = m.userData || {}, k = ud.kind, bc = ud.baseColor;
      if (bc === undefined) return;
      if (!ud.baseMap) ud.baseMap = m.map;
      var tint = null, mix = 0, tintKind = k;
      if (k === 'leafB' || k === 'leafC') { tint = p.leafTint; mix = p.leafMix; }
      else if (k === 'grass' || k === 'moss') { tint = p.grassTint; mix = p.grassMix; }
      else if (k === 'straw') { tint = p.grassTint; mix = Math.min(1, (p.grassMix || 0) + 0.15); }
      else if (k === 'rock') { tint = p.rockTint; mix = p.rockMix; }
      else if (k === 'bark') { tint = p.barkTint; mix = p.barkMix; }
      if (mix && mix > 0.02 && ud.baseMap) {
        m.map = makeTintedTex(tintKind, ud.baseMap, tint || '#888888', mix);
        m.color.set(0xffffff);
      } else {
        if (ud.baseMap) m.map = ud.baseMap;
        m.color.set(bc);
      }
      m.needsUpdate = true;
    });
    recolorGrass(p);
    if (springWaterMat) { springWaterMat.color.set(p.water || '#c2d4d8'); springWaterMat.emissive.set(p.waterEm || '#08161f'); }
    if (climateRefs.meadowStreamMat) climateRefs.meadowStreamMat.color.set(p.stream || p.water || '#9fc4d4');
    if (climateRefs.wetlandPonds) {
      var sc = p.waterScale || 1;
      climateRefs.wetlandPonds.forEach(function (pd) {
        pd.mesh.scale.set(pd.rx * sc, pd.rz * sc, 1);
        pd.mesh.material.opacity = p.waterOp === undefined ? 0.94 : p.waterOp;
      });
    }
    if (p.water) { if (climateRefs.oasisMat) climateRefs.oasisMat.color.set(p.water); if (climateRefs.snowThawMat) climateRefs.snowThawMat.color.set(p.water); }
    if (climateRefs.snowIce) climateRefs.snowIce.visible = (cid === 'snow' && sid === 'winter');
    if (climateRefs.snowThaw) climateRefs.snowThaw.visible = (cid === 'snow' && sid !== 'winter');
    if (farForestProc) farForestProc.material.color.set(p.farCone || '#2c423c');
    for (var hi = 0; hi < hillMeshes.length; hi++) hillMeshes[hi].material.color.set(p.hill || '#4a6258');
    if (snap) applyLook(0, state.opened ? (0.56 + 0.44 * Math.min(1, fireVis * 1.7)) : 0.80);
  }
  function applyClimateVisuals(snap) {
    applyVisualProfile(snap !== false);
    try { rebuildCrittersForClimate(); } catch (e) {}
    try { rebuildFieldMobs(); } catch (e3) {}
    try { setNodesForClimate(state.climate || 'meadow'); } catch (e2) {}
  }
  function switchClimate(id) {
    if (!D.climates.list[id]) return false;
    if (id === state.climate) { closeModal('#modal-region'); return true; }
    var wasCleared = C.regionCleared(state, state.climate);
    var r = C.setClimate(state, id);
    if (!r.ok) return false;
    closeModal('#modal-region');
    applyClimateVisuals(true);
    saveState(); renderHud();
    var cl = D.climates.list[id];
    toast('🌍 ' + r.name + '으로 왔다 — ' + cl.line + (wasCleared ? '' : ' (미리보기)'), 2800);
    return true;
  }

  // ── 노드(채집 대상) — v11: 6개 구역에 흩어 배치(초원·습지·사막·설원마다 다른 채집물) ──
  var NODE_TYPE_DEF = {
    tree:      { scale: 1.0,  top: 3.3,  hitR: 1.05, hitY: 1.5 },
    rock:      { scale: 0.95, top: 0.95, hitR: 0.82, hitY: 0.33 },
    farrock:   { scale: 1.15, top: 0.95, hitR: 0.9,  hitY: 0.4 },
    fiber:     { scale: 1.0,  top: 0.85, hitR: 0.7,  hitY: 0.3 },
    spring:    { scale: 1.0,  top: 0.30, hitR: 0.8,  hitY: 0.12 },
    berrybush: { scale: 1.0,  top: 0.75, hitR: 0.75, hitY: 0.3 }
  };
  function nd(id, type, x, z, extra) {
    var d0 = NODE_TYPE_DEF[type], o = { id: id, type: type, x: x, z: z, scale: d0.scale, top: d0.top, hitR: d0.hitR, hitY: d0.hitY };
    if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
    return o;
  }
  // 거점 옆에는 rock-1(테스트·초반용) · spring-1 · berry-1 만 — 나머지는 숲·바위 지대·풀밭·물가로 흩어 탐험하며 찾는다
  var CLIMATE_NODE_DEFS = {
    meadow: [
      nd('tree-1', 'tree', -10.5, -13.0), nd('tree-2', 'tree', -12.6, -9.2), nd('tree-3', 'tree', -6.8, -14.4), nd('tree-4', 'tree', -14.8, 4.6),
      nd('rock-1', 'rock', 2.35, 0.95, { scale: 1.0, top: 0.95, hitR: 0.85, hitY: 0.35 }),
      nd('rock-2', 'rock', 14.6, -10.4), nd('rock-3', 'rock', 11.2, -13.0), nd('rock-4', 'rock', 15.8, -7.4),
      nd('farrock-1', 'farrock', 17.6, -12.8), nd('farrock-2', 'farrock', 12.4, -16.2),
      nd('fiber-1', 'fiber', -11.4, 6.4), nd('fiber-2', 'fiber', -14.8, 8.8), nd('fiber-3', 'fiber', -9.0, 10.6), nd('fiber-4', 'fiber', 2.2, -14.4),
      nd('spring-1', 'spring', -1.2, -1.45, { top: 0.30, hitR: 0.8, hitY: 0.12 }),
      nd('spring-2', 'spring', 0.6, -18.4), nd('spring-3', 'spring', 4.4, -19.4),
      nd('berry-1', 'berrybush', -0.2, -3.45, { top: 0.75, hitR: 0.75, hitY: 0.3 }),
      nd('berry-2', 'berrybush', -13.2, 9.6), nd('berry-3', 'berrybush', -8.2, -9.6), nd('berry-4', 'berrybush', 5.4, -16.2)
    ],
    wetland: [
      nd('tree-1', 'tree', -9.8, -12.4), nd('tree-2', 'tree', -12.6, -9.2), nd('tree-3', 'tree', -6.6, -13.8), nd('tree-4', 'tree', 5.2, -17.6), nd('tree-5', 'tree', -14.4, 4.8),
      nd('rock-1', 'rock', 2.35, 0.95, { scale: 1.0, top: 0.95, hitR: 0.85, hitY: 0.35 }),
      nd('rock-2', 'rock', 14.4, -10.6), nd('rock-3', 'rock', 11.6, -13.2), nd('farrock-1', 'farrock', 16.8, -12.0),
      nd('fiber-1', 'fiber', -11.0, 6.6), nd('fiber-2', 'fiber', -14.6, 8.6), nd('fiber-3', 'fiber', 3.2, -15.6), nd('fiber-4', 'fiber', -1.6, -16.2),
      nd('spring-1', 'spring', -1.2, -1.45, { top: 0.30, hitR: 0.8, hitY: 0.12 }),
      nd('spring-2', 'spring', 1.6, -18.2), nd('spring-3', 'spring', 5.2, -19.6), nd('spring-4', 'spring', -3.0, -15.6),
      nd('berry-1', 'berrybush', -0.2, -3.45, { top: 0.75, hitR: 0.75, hitY: 0.3 }),
      nd('berry-2', 'berrybush', -12.4, 9.2), nd('berry-3', 'berrybush', 2.6, -14.0)
    ],
    desert: [
      nd('tree-1', 'tree', 0.4, -16.6), nd('tree-2', 'tree', 3.6, -17.4),
      nd('rock-1', 'rock', 2.35, 0.95, { scale: 1.0, top: 0.95, hitR: 0.85, hitY: 0.35 }),
      nd('rock-2', 'rock', 14.6, -10.4), nd('rock-3', 'rock', 11.0, -13.2), nd('rock-4', 'rock', 16.0, -7.4), nd('rock-5', 'rock', 13.4, -15.8),
      nd('farrock-1', 'farrock', 17.8, -12.6), nd('farrock-2', 'farrock', 10.2, -15.4),
      nd('fiber-1', 'fiber', -11.4, 6.4), nd('fiber-2', 'fiber', -14.8, 8.8), nd('fiber-3', 'fiber', -9.0, 10.6), nd('fiber-4', 'fiber', 6.6, 10.6),
      nd('spring-1', 'spring', -1.2, -1.45, { top: 0.30, hitR: 0.8, hitY: 0.12 }),
      nd('spring-2', 'spring', 1.8, -18.6), nd('spring-3', 'spring', 4.6, -19.4),
      nd('berry-1', 'berrybush', -0.2, -3.45, { top: 0.75, hitR: 0.75, hitY: 0.3 }), nd('berry-2', 'berrybush', 2.8, -16.6)
    ],
    snow: [
      nd('tree-1', 'tree', -10.5, -13.0), nd('tree-2', 'tree', -12.6, -9.2), nd('tree-3', 'tree', -6.8, -14.4), nd('tree-4', 'tree', -14.6, 4.6), nd('tree-5', 'tree', 4.2, -15.4),
      nd('rock-1', 'rock', 2.35, 0.95, { scale: 1.0, top: 0.95, hitR: 0.85, hitY: 0.35 }),
      nd('rock-2', 'rock', 14.6, -10.4), nd('rock-3', 'rock', 11.2, -13.0), nd('rock-4', 'rock', 15.8, -7.6), nd('farrock-1', 'farrock', 17.6, -12.8),
      nd('fiber-1', 'fiber', -11.4, 6.4), nd('fiber-2', 'fiber', -14.8, 8.8), nd('fiber-3', 'fiber', 1.4, -14.8),
      nd('spring-1', 'spring', -1.2, -1.45, { top: 0.30, hitR: 0.8, hitY: 0.12 }),
      nd('spring-2', 'spring', 1.8, -18.4), nd('spring-3', 'spring', 4.8, -19.4),
      nd('berry-1', 'berrybush', 5.4, -16.2, { top: 0.75, hitR: 0.75, hitY: 0.3 })
    ]
  };
  var NODE_DEFS = CLIMATE_NODE_DEFS.meadow;   // 호환용 — 실제 노드는 setNodesForClimate 가 만든다
  // v14: 넓어진 맵(반지름 75m) 바깥 권역의 채집터 — 기후마다 씨앗 고정으로 같은 자리에 흩어 놓는다
  (function v14OuterNodes() {
    function gen(cid, seed) {
      var rng = makeRng(seed), out = [], i, ang, rad, x, z, tries;
      function spot(rmin, rmax, cx, cz, wr) {
        for (tries = 0; tries < 24; tries++) {
          ang = rng() * Math.PI * 2; rad = wr * Math.sqrt(rng());
          x = cx + Math.cos(ang) * rad; z = cz + Math.sin(ang) * rad;
          if (Math.hypot(x, z - 0.42) < 7.5) continue;
          if (Math.hypot(x, z) > BOUND_R - 3) continue;
          var ok = true;
          for (i = 0; i < out.length; i++) if (Math.hypot(out[i].x - x, out[i].z - z) < 1.8) { ok = false; break; }
          if (ok) return { x: x, z: z };
        }
        return null;
      }
      var plans = [
        ['tree', 4, -24, -30, 15], ['tree', 3, 26, 32, 20], ['tree', 3, -34, 44, 16],
        ['rock', 3, 30, -26, 15], ['rock', 2, -40, -6, 14], ['farrock', 2, 34, -28, 15],
        ['fiber', 3, -30, 18, 15], ['fiber', 2, 24, 48, 14],
        ['berrybush', 2, -30, 18, 15], ['berrybush', 2, 22, 30, 18], ['berrybush', 1, -26, -32, 14],
        ['spring', 2, 2, -42, 16], ['spring', 1, 0, 40, 20]
      ];
      var cnt = {};
      plans.forEach(function (pl) {
        for (var k = 0; k < pl[1]; k++) {
          var s = spot(0, 0, pl[2], pl[3], pl[4]);
          if (!s) continue;
          cnt[pl[0]] = (cnt[pl[0]] || 0) + 1;
          out.push(nd('v14-' + pl[0] + '-' + cnt[pl[0]], pl[0], Math.round(s.x * 10) / 10, Math.round(s.z * 10) / 10));
        }
      });
      return out;
    }
    ['meadow', 'wetland', 'desert', 'snow'].forEach(function (cid, ci) {
      CLIMATE_NODE_DEFS[cid] = CLIMATE_NODE_DEFS[cid].concat(gen(cid, 1401 + ci * 97));
    });
  })();
  var nodes = [];
  var hitMeshes = [];
  var tagsEl = $('#tags');
  var floatsEl = $('#floats');

  function makeNodeGroup(nd, i) {
    var grp;
    if (nd.type === 'tree') grp = makeTree(i);
    else if (nd.type === 'fiber') grp = makeFiber(i);
    else if (nd.type === 'spring') grp = makeSpring(i);
    else if (nd.type === 'berrybush') grp = makeBerryBush(i);
    else grp = makeRock(i + 1);
    grp.position.set(nd.x, 0, nd.z);
    grp.rotation.y = (i * 1.7) % 6.28;
    grp.scale.setScalar(nd.scale);
    return grp;
  }
  function clearNodes() {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.group && n.group.parent) n.group.parent.remove(n.group);
      if (n.hit && n.hit.parent) n.hit.parent.remove(n.hit);
      if (n.tag && n.tag.parentNode) n.tag.parentNode.removeChild(n.tag);
    }
    hitMeshes = hitMeshes.filter(function (h) { return !(h.userData && h.userData.kind === 'node'); });
    for (var di = 0; di < nodeDecals.length; di++) { var dm = nodeDecals[di] && nodeDecals[di].mesh; if (dm && dm.parent) dm.parent.remove(dm); }
    nodeDecals = [];
    nodes = [];
  }
  function addNodeDecals() {
    for (var di = 0; di < nodeDecals.length; di++) { var dm = nodeDecals[di] && nodeDecals[di].mesh; if (dm && dm.parent) dm.parent.remove(dm); }
    nodeDecals = [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var r = (n.type === 'tree' ? 1.1 : n.type === 'spring' ? 0.95 : n.type === 'berrybush' ? 0.62 : n.type === 'fiber' ? 0.46 : 0.85) * n.scale;
      nodeDecals.push({ mesh: makeDecal(n.pos.x, n.pos.z, r, 0.5), r: r, node: n });
    }
  }
  function createNode(nd, i) {
    var def = D.nodes[nd.type];
    var grp = makeNodeGroup(nd, i);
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
    tag.className = 'node-tag far';   // v11: 가까이 다가가야 보인다
    tag.setAttribute('aria-label', def.name + ' 채집');
    tag.innerHTML = '<span class="bubble">' + def.icon + '</span>';
    tagsEl.appendChild(tag);
    var zn = zoneOf(nd.x, nd.z);
    var node = {
      id: nd.id, type: nd.type, def: def, group: grp, hit: hit, tag: tag, zone: zn.id, zoneName: zn.name,
      scale: nd.scale, top: nd.top, pos: new THREE.Vector3(nd.x, 0, nd.z),
      anchor: new THREE.Vector3(nd.x, nd.scale * nd.top + 0.18, nd.z),
      present: true, vis: 1, respawnAt: 0, enabled: true, tagOff: null, far: true, near: false, model: null
    };
    hit.userData = { kind: 'node', node: node };
    hitMeshes.push(hit);
    nodes.push(node);
    tag.addEventListener('click', function () { startGather(node); });
  }
  function setNodesForClimate(cid) {
    clearNodes();
    var defs = CLIMATE_NODE_DEFS[cid] || CLIMATE_NODE_DEFS.meadow;
    defs.forEach(function (d, i) { createNode(d, i); });
    if (assetsState.ready && Object.keys(MODELS).length) { try { upgradeNodes(); } catch (e) {} }
    addNodeDecals();
    buildColliders();
    var open = !!(state.opened && !(opening && opening.active));
    nodes.forEach(function (n) { n.enabled = open; n.vis = open ? 1 : 0; });
  }
  var hitByNode = function (node) { return node.hit; };
  setNodesForClimate(state.climate || 'meadow');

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

  // v7: 충돌 원 목록 만들기 (노드·장식·모닥불 등이 모두 만들어진 뒤)
  buildColliders();

  // ───────────────────────── 카메라·화면 크기 ─────────────────────────
  function resize() {
    var w = stageEl.clientWidth || window.innerWidth;
    var h = stageEl.clientHeight || window.innerHeight;
    // v10: 가로모드(viewport width > height) — 화면을 꽉 채우고 시원한 광각(FOV 56)으로
    //      (stage 크기는 #app max-width 에 좌우되므로 viewport 기준으로 판단)
    var isLand = window.innerWidth > window.innerHeight;
    app.classList.toggle('land', isLand);
    var wantFov = isLand ? 56 : 47;
    if (Math.abs(camera.fov - wantFov) > 0.01) { camera.fov = wantFov; }
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    try { updateRotateGuard(); } catch (e) {}
    // HUD 위·아래 사이에 남는 무대 높이가 좁으면(짧은 화면) 카메라를 그만큼 뒤로 물러나게 한다
    var topEl = $('#hud-top'), botEl = $('#hud-bottom');
    var ht = topEl ? topEl.getBoundingClientRect().bottom : 0;
    // v8: 전투 중에는 하단 HUD 를 숨기므로(hud-bottom display:none) 무대 아래 끝은 화면 끝
    var hb = (botEl && botEl.offsetParent !== null) ? botEl.getBoundingClientRect().top : h;
    if (hb > ht + 80) { bandTop = ht; bandBottom = hb; }
    // v7: 조이스틱·웅크리기·상호작용 버튼은 하단 HUD 바로 위 무대 모서리에 놓는다
    try { stageEl.style.setProperty('--band-b', Math.max(0, Math.round(h - bandBottom)) + 'px'); } catch (e) {}
    try { app.style.setProperty('--band-t', Math.round(bandTop) + 'px'); } catch (e) {}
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
    camMode = 'opening'; camGoal = camOpenFar; camRate = 6;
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
    camMode = 'follow'; camRate = 2.2;    // v7: 타는 나무 구도에서 사람을 따라가는 3인칭으로 부드럽게 돌아온다
    placePlayerAtCamp(state.camp, false);
    burnGoal = 0;                     // 숯만 남는다
    fireBurst = 1;
    fireVis = 0.15;
    toast('🔥 모닥불에 불이 붙었다 — 거점이 열렸다!', 2400);
    saveState(); renderHud();
    var seq0 = toastSeq;   // v9: 3초 뒤 안내가 그 사이 다른 토스트(종족 변경 등)를 덮지 않게
    setTimeout(function () { if (toastSeq === seq0) toast('불씨가 타오르기 시작했다 — 한동안 든든히 타오르니 천천히 둘러보자', 2600); }, 3000);
  }

  // ───────────────────────── 채집 ─────────────────────────
  var gatherState = null;

  // v15(F-2027-01-03-01): 채집은 물체 가까이(< GATHER_R) 있을 때만 — 멀면 시작 불가, 도중에 멀어지면 자동 취소
  function startGather(node) {
    if (!node || !node.enabled || !node.present) return false;
    if (battle.active || anyModalOpen()) return false;
    if (gatherState) return false;
    var gd = Math.hypot(node.pos.x - player.x, node.pos.z - player.z);
    if (gd > GATHER_R) { toast('🌿 조금 더 가까이 다가가서 채집하자', 1400); return false; }
    var def = node.def;
    var secs = C.gatherSeconds(node.type, state);
    gatherState = { node: node, t0: performance.now(), dur: secs * 1000 };
    var note = C.speedNote(state);
    $('#gather-label').textContent = def.icon + ' ' + def.name + ' 채집 중…' + (note ? ' (' + note + ')' : '');
    $('#gather-fill').style.width = '0%';
    $('#gather').hidden = false;
    // v15: 하단 팝업 대신 채집 중인 물체 바로 위 얇은 게이지
    var gpin = document.getElementById('gather-pin');
    if (gpin) {
      gpin.hidden = false;
      var gpl = document.getElementById('gather-pin-label'); if (gpl) gpl.textContent = def.icon;
      var gpf = document.getElementById('gather-pin-fill'); if (gpf) gpf.style.width = '0%';
    }
    return true;
  }
  function hideGatherPin() { var gp0 = document.getElementById('gather-pin'); if (gp0) gp0.hidden = true; }
  function cancelGatherNote() {
    gatherState = null;
    var ge = $('#gather'); if (ge) ge.hidden = true;
    hideGatherPin();
    toast('🚶 멀어져서 채집을 멈췄다', 1300);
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
    hideGatherPin();
    var node = g.node, def = node.def;
    var res = C.gatherNode(state, node.type);
    if (!res.ok) { toast('🎒 ' + D.resNames[def.res] + '이(가) 가득 찼다'); return; }
    node.present = false;
    node.respawnAt = performance.now() + def.respawnMs * (C.isWinter(state) ? D.winter.respawnMult : 1);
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

  // ───────────────────────── 전투 (v8: 순수 실시간·유동 전투) ─────────────────────────
  //  · 턴제 로그 창을 없앴다. 3D 무대 전체를 보며 자유 이동·카메라 회전·지도 줌을 그대로 쓴다.
  //  · core.js 는 그대로: createBattle 의 battle.b(enemy.hp·player.hp·stamina·kind·dodged)를
  //    실시간으로 깎고, 끝날 때 C.finishBattle 로 전리품·호칭·탈진을 기존 규칙대로 반영한다.
  //  · 공격 액티브 스킬(강타·돌진)은 전 종족 공통 — 철기 시대에 직업별 스킬이 열린다.
  //  · 구르기(회피)는 원시~현대 평생 가져가는 종족 고유 특성: 소인=빠르게 구르기 · 거인=단단하게 구르기 · 평인=두 번 구르기.
  //  · 쿨타임은 숫자 없이 버튼 위 링(채우기)과 점으로 보여 준다.
  var battle = { active: false, b: null, busy: false, fin: null };
  var rabbitFx = { hit: 0, dissolve: 0 }, charFx = { hit: 0 };
  var battleStartAt = 0;

  var RT_SKILLS = [
    { id: 'heavy', name: '강타', ico: '💥', desc: '내려치기 — 큰 피해와 강한 넉백·경직' },
    { id: 'dash',  name: '돌진', ico: '🏃', desc: '뛰어들기 — 빠르게 파고들어 타격' }
  ];
  var TRIBE_EVADE = {
    dwarf: { id: 'quick',  name: '날렵한 구르기',   line: '빠르게 굴러 스쳐도 크게 흘린다 — 연달아 세 번, 소진되면 잠시 숨을 돌린다' },
    giant: { id: 'sturdy', name: '묵직한 구르기',   line: '느리지만 몸으로 받아내 피해를 거의 이겨낸다 — 한 번 굴리면 잠시 쉰다' },
    human: { id: 'double', name: '연속 구르기',     line: '한 번은 흘리고, 연달아 두 번 굴리면 거의 스치지 않는다' }
  };
  var EVADE_TUNE = {
    // v15(F-06) 최종 확정값 — 무적 판정(i-frame) 없음. 범위 밖으로 완전히 굴러 빠지면 피해 0%(거리 회피),
    //   범위 안에서 스쳤을 때만 절감율: 소인 75%(피해 25%)·연속 3회·쿨 없음(3회 소진 시 1.5초 회복)
    //   거인 90%(피해 10%·몸빵)·쿨 1.5초 / 평인 1회 70%(피해 30%)·쿨 1.0초, 2회 연속 85%(피해 15%)·쿨 1.5초
    dwarf: { dur: 0.32, speed: 10.4, invuln: 0, cd: 1.5, charges: 3, reduce: 0.75, land: 0.24 },
    giant: { dur: 0.50, speed: 6.2, invuln: 0, cd: 1.5, charges: 1, reduce: 0.90, land: 0.26 },
    human: { dur: 0.34, speed: 8.8, invuln: 0, cd: 1.0, cd2: 1.5, charges: 2, reduce: 0.70, reduce2: 0.85, land: 0.22 }
  };
  // v11: 초반 2슬롯(강타·돌진) 종족 개성 — 버튼은 여전히 두 개. 구르기 특성은 평생 유지,
  //      철기 시대에 직업으로 전직하면 두 슬롯은 직업에 맞게 교체 또는 상위 업그레이드된다(GDD-v1.md).
  var TRIBE_SKILL_LINE = {
    giant: '💥 내려찍기(땅 울림) · 🏃 어깨 돌진(밀어내기·휘청)',
    dwarf: '💥 도약 강타 · 🏃 낮은 기습 돌진 · 급소 노리기(치명타)',
    human: '💥 정석 강타 · 🏃 정석 돌진 · 구르기 연계'
  };
  var TRIBE_SKILLS = {
    giant: {
      heavy: { id: 'slam', name: '내려찍기', windup: 0.32, dur: 0.56, add: 2, kb: 1.55, arcR: 2.16, arcDot: 0.12, quake: true },
      dash:  { id: 'shoulder', name: '어깨 돌진', add: 1, kb: 1.35, dur: 0.26, speed: 11.6, hitR: 1.16, staggerOnHit: 0.72, quake: true }
    },
    dwarf: {
      heavy: { id: 'leap', name: '도약 강타', windup: 0.24, dur: 0.46, add: 2, kb: 1.05, arcR: 1.86, arcDot: 0.22, critMul: 1.6 },
      dash:  { id: 'lowdash', name: '낮은 기습 돌진', add: 1, kb: 0.75, dur: 0.24, speed: 13.6, hitR: 1.10, critMul: 1.6 }
    },
    human: {
      heavy: { id: 'steady', name: '정석 강타', windup: 0.32, dur: 0.56, add: 2, kb: 1.4, arcR: 2.0, arcDot: 0.2 },
      dash:  { id: 'steady', name: '정석 돌진', add: 1, kb: 0.9, dur: 0.26, speed: 12.0, hitR: 1.12 }
    }
  };
  var CRIT_WINDOW = 1.5, CRIT_MUL = 1.6;
  function tribeSkills() { return TRIBE_SKILLS[state.tribe] || TRIBE_SKILLS.human; }
  var RT_MOVES = {
    basic: { cd: 0.46, add: 0, kb: 0.32, arcR: 1.62, arcDot: 0.34, stam: 0 },
    heavy: { cd: 5.5, add: 2, kb: 1.45, arcR: 1.95, arcDot: 0.22, stam: 1, windup: 0.32, dur: 0.56 },
    dash:  { cd: 4.0, add: 1, kb: 0.85, stam: 1, dur: 0.26, speed: 12.0, hitR: 1.12 },
    guardRegen: 1.15
  };
  var FOE_DEF = {
    rabbit: { scale: RABBIT_SCALE, r: 0.42, move: 2.05, windBasic: 0.56, windCharge: 0.98, strikeBasic: 0.95, strikeCharge: 2.55, speedBasic: 4.8, speedCharge: 8.6, hitR: 1.0, recover: 0.56, stagger: 1.5, alertY: 1.42 },
    boar:   { scale: RABBIT_SCALE * 1.42, r: 0.56, move: 1.85, windBasic: 0.72, windCharge: 1.18, strikeBasic: 1.05, strikeCharge: 3.05, speedBasic: 4.4, speedCharge: 7.8, hitR: 1.22, recover: 0.80, stagger: 1.35, alertY: 2.05 }
  };
  var foe = { kind: 'rabbit', x: 0, z: 0, yaw: 0, r: 0.38, state: 'none', t: 0, dur: 0, seq: 0, atkKind: 'basic',
              dirX: 0, dirZ: 1, strikeD: 0, strikeMax: 0, struck: false, kbx: 0, kbz: 0, cd: 0,
              glow: 0, hitFlash: 0, dissolve: 0, alertText: '', alertCls: '', _lockDir: false };
  var rtPaused = false;   // 검수용(스크린샷 순간 정지)
  // v9: 구르기 선입력 버퍼(초) · 히트스톱 길이(초)
  var ROLL_BUFFER = 0.22;
  var HITSTOP = { basic: 0.045, heavy: 0.085, dash: 0.06, kill: 0.12 };
  var rt = { phase: 'none', over: null, finDelay: 0, overShown: false, lock: 0, invuln: 0, guard: false, guardStart: -99, guardRegen: 0,
             guardWasOn: false, guardTapAt: 0, camAlign: 0,
             atkCd: 0, cdS1: 0, cdS2: 0, cdRoll: 0, cdFlee: 0, rollCharges: 1, rollDur: 0.42, rollSpd: 6.2,
             action: null, dashT: 0, dashX: 0, dashZ: 1, dashHit: false, rollT: 0, rollX: 0, rollZ: 1, rollSpin: 0,
             shake: 0, hurt: 0, clock: 0, _toastTimer: 0,
             // v9
             hitstop: 0, rollBuf: 0, bufX: 0, bufZ: 1, chainT: 0, chainArmed: false, rollGhostT: 0, sparkT: 0,
             lastDrag: -99, autoHold: 0, slashT: 0, slashDur: 0.2, slashKind: 'basic', shock: 0, slashCount: 0, rollCount: 0,
             // v11: 소인 급소(치명타) 창 · 마지막 타격 기록 · 돌진 속도
             critT: 0, critHitT: 0, lastHit: null, dashSpeed: 0,
             // v13: 착지 스킬 창(구르기 끝 0.22초) · 유인 기습
             landT: 0, landBuff: null, landCount: 0, landLast: null, ambush: false,
             // v15: 필드 그 자리 전투 · 연속 구르기 콤보 · 거리 회피 창
             fieldFight: false, rollCombo: 0, lastRollAt: -99, rollEvadeT: 0 };

  function foeDef() { return FOE_DEF[foe.kind] || FOE_DEF.rabbit; }
  // 받침 유무에 맞춰 '을/를' 조사 — '도약 박치기를', '들이받기를'처럼 자연스럽게
  function objParticle(word) {
    var c = word.charCodeAt(word.length - 1);
    var hasBatchim = (c >= 0xAC00 && c <= 0xD7A3) ? ((c - 0xAC00) % 28) !== 0 : false;
    return hasBatchim ? '을' : '를';
  }
  function tribeEvade() { return TRIBE_EVADE[state.tribe] || TRIBE_EVADE.human; }
  function evadeTune() { return EVADE_TUNE[state.tribe] || EVADE_TUNE.human; }

  // ── v8: 짧은 파티클 버스트(먼지·타격 불꽃) ──
  function makeBurstPool(count, size, color, opacity, additive) {
    var geo = new THREE.BufferGeometry();
    var pos = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) pos[i * 3 + 1] = -30;
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var m = new THREE.PointsMaterial({ color: color, size: size, map: SOFT_TEX, transparent: true, opacity: opacity, depthWrite: false, sizeAttenuation: true });
    if (additive) m.blending = THREE.AdditiveBlending;
    var pts = new THREE.Points(geo, m); pts.frustumCulled = false; pts.visible = false; scene.add(pts);
    var parts = [];
    for (var j = 0; j < count; j++) parts.push({ life: 0, max: 1, x: 0, y: -30, z: 0, vx: 0, vy: 0, vz: 0 });
    return { geo: geo, pos: pos, pts: pts, mat: m, parts: parts, count: count, cursor: 0 };
  }
  var dustFx = makeBurstPool(28, 0.30, 0xd9c4a0, 0.78, false);
  var hitFx = makeBurstPool(24, 0.24, 0xffd27a, 0.95, true);
  var sparkFx = makeBurstPool(24, 0.22, 0xff7a3a, 0.95, true);
  var critFx = makeBurstPool(26, 0.26, 0xffe45a, 1.0, true);   // v11: 소인 급소 — 황금 스파크
  function burstFx(pool, x, y, z, n, power, up) {
    for (var k = 0; k < n; k++) {
      var i = pool.cursor; pool.cursor = (pool.cursor + 1) % pool.count;
      var p = pool.parts[i];
      var a = Math.random() * Math.PI * 2, sp = (0.5 + Math.random()) * power;
      p.x = x + (Math.random() - 0.5) * 0.24; p.y = y + (Math.random() - 0.5) * 0.2; p.z = z + (Math.random() - 0.5) * 0.24;
      p.vx = Math.cos(a) * sp; p.vz = Math.sin(a) * sp; p.vy = (up === undefined ? 1 : up) * (0.7 + Math.random() * 0.9) * power;
      p.max = 0.32 + Math.random() * 0.28; p.life = p.max;
    }
    pool.pts.visible = true;
  }
  function updateBurstPool(pool, dt) {
    if (!pool.pts.visible) return;
    var alive = 0, pos = pool.pos;
    for (var i = 0; i < pool.count; i++) {
      var p = pool.parts[i];
      if (p.life > 0) {
        p.life -= dt;
        p.vy -= 5.5 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < 0.02) { p.y = 0.02; p.vy = 0; p.vx *= 0.8; p.vz *= 0.8; }
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
        alive++;
      } else { pos[i * 3 + 1] = -30; }
    }
    pool.geo.attributes.position.needsUpdate = true;
    if (!alive) pool.pts.visible = false;
  }
  // v8: 적 예고 바닥 고리(붉은 빛)
  var foeRing = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.82, 28), new THREE.MeshBasicMaterial({ color: 0xff5a2a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  foeRing.rotation.x = -Math.PI / 2; foeRing.position.y = 0.032; foeRing.visible = false; foeRing.renderOrder = 2; scene.add(foeRing);

  // ═════════════════════ v9: 전투 연출 FX — 슬래시 아크 · 충격파/오라/연계/카운터 링 · 거인 실드 · 적 돌진선 ═════════════════════
  function makeArcMesh(inner, outer, halfRad, color) {
    var g = new THREE.RingGeometry(inner, outer, 22, 1, -Math.PI / 2 - halfRad, halfRad * 2);
    var m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: color || 0xffe2b0, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 8;
    return m;
  }
  var slashGroup = new THREE.Group(); scene.add(slashGroup);
  var slashWide = makeArcMesh(0.55, 1.95, 1.05, 0xffdc9a); slashGroup.add(slashWide);
  var slashEdge = makeArcMesh(1.62, 1.95, 1.02, 0xfff2d0); slashGroup.add(slashEdge);
  slashGroup.visible = false;
  function makeGroundRing(rIn, rOut, color) {
    var m = new THREE.Mesh(new THREE.RingGeometry(rIn, rOut, 36), new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.035; m.visible = false; m.renderOrder = 3; scene.add(m); return m;
  }
  var shockRing = makeGroundRing(0.5, 0.68, 0xf0c070);      // 거인 구르기 충격파
  var auraRing = makeGroundRing(0.50, 0.58, 0x9fe0ff);      // 소인 1초 회피 오라
  var chainRing = makeGroundRing(0.68, 0.75, 0xffe08a);      // 평인 연계 타이밍 링
  var counterRing = makeGroundRing(0.82, 0.92, 0xffd45a);    // 적 휘청·빈틈 카운터 찬스
  var shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(0.66, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffb45a, transparent: true, opacity: 0, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending }));
  shieldMesh.visible = false; shieldMesh.position.y = 0.85; shieldMesh.renderOrder = 4; scene.add(shieldMesh);
  var foeLine = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1), new THREE.MeshBasicMaterial({ color: 0xff4a1e, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  foeLine.rotation.order = 'YXZ';
  foeLine.rotation.set(-Math.PI / 2, 0, 0); foeLine.position.y = 0.03; foeLine.visible = false; foeLine.renderOrder = 2; scene.add(foeLine);

  // ═════════════════════ v9: 짧은 효과음(Web Audio 합성) — 외부 음원 0 · 🔊 단추로 음소거(저장) ═════════════════════
  var sfx = { ctx: null, muted: store.get('tp.sfxMuted') === '1', master: null, noise: null, unlockHooked: false };
  function sfxInit() {
    if (sfx.ctx) return sfx.ctx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      sfx.ctx = new AC();
      sfx.master = sfx.ctx.createGain();
      sfx.master.gain.value = 0.55; sfx.master.connect(sfx.ctx.destination);
      var len = Math.floor(sfx.ctx.sampleRate * 0.5), buf = sfx.ctx.createBuffer(1, len, sfx.ctx.sampleRate), ch = buf.getChannelData(0);
      for (var i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      sfx.noise = buf;
    } catch (e) { sfx.ctx = null; }
    return sfx.ctx;
  }
  function sfxUnlock() {
    var c = sfxInit();
    if (c && c.state === 'suspended') { try { c.resume(); } catch (e) {} }
  }
  function sfxTone(type, f0, f1, dur, vol, delay) {
    var c = sfx.ctx; if (!c) return;
    try {
      var t0 = c.currentTime + (delay || 0);
      var o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t0);
      if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(sfx.master); o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) {}
  }
  function sfxNoise(dur, vol, f0, f1, q, delay) {
    var c = sfx.ctx; if (!c || !sfx.noise) return;
    try {
      var t0 = c.currentTime + (delay || 0);
      var s = c.createBufferSource(); s.buffer = sfx.noise; s.loop = true;
      var bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q || 0.9;
      bp.frequency.setValueAtTime(f0, t0); if (f1) bp.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
      var g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      s.connect(bp); bp.connect(g); g.connect(sfx.master); s.start(t0); s.stop(t0 + dur + 0.03);
    } catch (e) {}
  }
  function sfxPlay(name) {
    if (sfx.muted || rtPaused) return;
    var c = sfxInit(); if (!c) return;
    if (c.state === 'suspended') { try { c.resume(); } catch (e) {} }
    try {
      if (name === 'swing') { sfxNoise(0.13, 0.16, 900, 2100, 1.2); }
      else if (name === 'swing_heavy') { sfxNoise(0.26, 0.22, 420, 1300, 1.0); sfxTone('sine', 180, 70, 0.24, 0.14, 0.16); }
      else if (name === 'hit') { sfxTone('triangle', 170, 70, 0.11, 0.26); sfxNoise(0.07, 0.22, 1600, 500, 0.8); }
      else if (name === 'hit_heavy') { sfxTone('sine', 120, 42, 0.24, 0.42); sfxNoise(0.16, 0.3, 900, 220, 0.7); sfxTone('square', 520, 300, 0.07, 0.08); }
      else if (name === 'hit_dash') { sfxTone('triangle', 220, 90, 0.1, 0.24); sfxNoise(0.09, 0.2, 1800, 600, 0.9); }
      else if (name === 'kill') { sfxTone('sine', 150, 45, 0.32, 0.38); sfxNoise(0.22, 0.24, 700, 180, 0.6); }
      else if (name === 'dash') { sfxNoise(0.2, 0.22, 500, 2400, 1.1); }
      else if (name === 'roll') { sfxNoise(0.17, 0.13, 350, 950, 1.0); }
      else if (name === 'roll_quick') { sfxNoise(0.13, 0.13, 700, 2300, 1.2); }
      else if (name === 'roll_heavy') { sfxNoise(0.28, 0.22, 160, 420, 0.8); sfxTone('sine', 85, 48, 0.24, 0.2); }
      else if (name === 'guard') { sfxTone('triangle', 760, 880, 0.16, 0.16); sfxTone('sine', 1320, 1180, 0.12, 0.08, 0.01); sfxNoise(0.06, 0.16, 2400, 1200, 1.4); }
      else if (name === 'dodge') { sfxNoise(0.16, 0.12, 1400, 500, 1.3); }
      else if (name === 'hurt') { sfxTone('sawtooth', 210, 85, 0.2, 0.2); sfxNoise(0.1, 0.18, 700, 300, 0.8); }
      else if (name === 'warn') { sfxTone('square', 660, 660, 0.07, 0.06); sfxTone('square', 494, 494, 0.09, 0.06, 0.09); }
      else if (name === 'ready') { sfxTone('sine', 1250, 1500, 0.06, 0.07); }
      else if (name === 'flee') { sfxNoise(0.25, 0.16, 300, 1500, 0.9); }
      else if (name === 'crit') { sfxTone('triangle', 1500, 2300, 0.07, 0.2); sfxTone('sine', 2700, 1900, 0.14, 0.12, 0.02); sfxNoise(0.06, 0.22, 3400, 1400, 2.2); }
      else if (name === 'win') { sfxTone('triangle', 523, 523, 0.14, 0.14); sfxTone('triangle', 659, 659, 0.14, 0.14, 0.11); sfxTone('triangle', 784, 784, 0.26, 0.16, 0.22); }
    } catch (e) {}
  }
  function updateSoundBtn() {
    var b = document.getElementById('btn-sound'); if (!b) return;
    b.textContent = sfx.muted ? '🔇' : '🔊';
    b.setAttribute('aria-label', sfx.muted ? '소리 켜기' : '소리 끄기');
    b.setAttribute('aria-pressed', sfx.muted ? 'true' : 'false');
  }
  (function hookSoundUnlock() {
    var un = function () { sfxUnlock(); };
    window.addEventListener('pointerdown', un, { passive: true });
    window.addEventListener('keydown', un);
  })();

  // ═════ v13 A2/A1: 앰비언트 — 날싸 바람·비·천둥 + 모닥불 타닥. Web Audio 합성, 사용자 제스처(sfxUnlock) 뒤 재생 ═════
  var amb = { built: false, gains: { wind: 0, rain: 0, thunder: 0, fireCrackle: 0 }, tgt: { wind: 0, rain: 0, fireCrackle: 0 },
    layers: { wind: null, rain: null, fireCrackle: null }, crackleAt: 0, thunderIn: 0, nextFlash: 5, thunderCount: 0, flashCount: 0, time: 0 };
  function ambBuild() {
    if (amb.built) return true;
    var c = sfxInit(); if (!c || !sfx.noise) return false;
    try {
      var nSrc = function () { var s = c.createBufferSource(); s.buffer = sfx.noise; s.loop = true; s.start(0); return s; };
      var wf = c.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 320; wf.Q.value = 0.5;
      var wg = c.createGain(); wg.gain.value = 0.0001;
      var wl = c.createOscillator(); wl.frequency.value = 0.13; var wlg = c.createGain(); wlg.gain.value = 0.05; wl.connect(wlg); wlg.connect(wg.gain); wl.start();
      nSrc().connect(wf); wf.connect(wg); wg.connect(sfx.master);
      var rf = c.createBiquadFilter(); rf.type = 'bandpass'; rf.frequency.value = 2400; rf.Q.value = 0.4;
      var rg = c.createGain(); rg.gain.value = 0.0001;
      nSrc().connect(rf); rf.connect(rg); rg.connect(sfx.master);
      var cg = c.createGain(); cg.gain.value = 1; cg.connect(sfx.master);
      amb.layers.wind = wg; amb.layers.rain = rg; amb.layers.fireCrackle = cg;
      amb.built = true;
      return true;
    } catch (e) { amb.built = false; return false; }
  }
  function ambThunder() {
    var c = sfx.ctx; if (!c || !sfx.noise) return;
    try {
      var t0 = c.currentTime;
      var s = c.createBufferSource(); s.buffer = sfx.noise; s.loop = true;
      var f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(180, t0); f.frequency.exponentialRampToValueAtTime(60, t0 + 1.8);
      var g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.34, t0 + 0.08); g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.2);
      s.connect(f); f.connect(g); g.connect(sfx.master); s.start(t0); s.stop(t0 + 2.3);
    } catch (e) {}
    amb.thunderCount++;
    amb.gains.thunder = 1;
  }
  function updateAmbient(dt) {
    amb.time += dt;
    var c = sfx.ctx;
    var running = !!(c && c.state === 'running');
    if (!sfx.muted && running && !amb.built) ambBuild();
    var cl = state.climate || 'meadow', w = state.weather;
    var fk = Math.max(0, Math.min(1, state.fire / D.fire.max));
    var fdx = player.x - FIRE_POS.x, fdz = player.z - FIRE_POS.z, fdist = Math.sqrt(fdx * fdx + fdz * fdz);
    var tw = 0.02, tr = 0;
    if (w === 'dusk') tw = 0.12; else if (w === 'night') tw = 0.05; else if (w === 'rain') tw = cl === 'desert' ? 0.17 : 0.12;
    if (w === 'rain') {
      if (cl === 'wetland') tr = 0.17; else if (cl === 'meadow') tr = 0.12; else tr = 0.04;
      if (cl === 'snow') tw = 0.17;   // 눈보라 = 칼바람
    }
    if (cl === 'snow' && w === 'dusk') tw = 0.15;
    var tc = (state.opened && fk > 0.02 && fdist < 16) ? Math.pow(Math.max(0, 1 - fdist / 16), 1.8) * (0.35 + 0.65 * fk) : 0;
    var muted = sfx.muted || !amb.built;
    var k = 1 - Math.exp(-dt * (muted ? 8 : 1.4));
    amb.tgt.wind = tw; amb.tgt.rain = tr; amb.tgt.fireCrackle = tc;
    amb.gains.wind += ((muted ? 0 : tw) - amb.gains.wind) * k;
    amb.gains.rain += ((muted ? 0 : tr) - amb.gains.rain) * k;
    amb.gains.fireCrackle += ((muted ? 0 : tc) - amb.gains.fireCrackle) * k;
    amb.gains.thunder = Math.max(0, amb.gains.thunder - dt * 0.8);
    if (amb.built) {
      try {
        amb.layers.wind.gain.value = Math.max(0.0001, amb.gains.wind * 0.5);
        amb.layers.rain.gain.value = Math.max(0.0001, amb.gains.rain * 0.42);
      } catch (e) {}
      if (amb.gains.fireCrackle > 0.02 && !sfx.muted && amb.time >= amb.crackleAt) {
        amb.crackleAt = amb.time + (0.09 + Math.random() * 0.32) / (0.3 + amb.gains.fireCrackle);
        if (running) {
          try { sfxNoise(0.02 + Math.random() * 0.03, 0.05 + amb.gains.fireCrackle * 0.22, 1600 + Math.random() * 3600, null, 2.6); } catch (e) {}
        }
      }
      if (amb.thunderIn > 0) {
        amb.thunderIn -= dt;
        if (amb.thunderIn <= 0) { amb.thunderIn = 0; ambThunder(); }
      }
      if (w === 'rain' && cl !== 'desert' && state.opened) {
        amb.nextFlash -= dt;
        if (amb.nextFlash <= 0) {
          amb.nextFlash = 9 + Math.random() * 9;
          flashScreen(); amb.flashCount++;
          amb.thunderIn = 0.9 + Math.random() * 1.0;
        }
      } else if (w !== 'rain') { amb.nextFlash = 3 + Math.random() * 3; }
    }
  }

  // ── v8: 슬림 전투 HUD 헬퍼 ──
  function rtToast(text, cls, ms) {
    var el = $('#rt-toast'); if (!el) return;
    if (!text) { el.classList.remove('show'); return; }
    el.textContent = text;
    el.className = 'rt-toast show' + (cls ? ' ' + cls : '');
    clearTimeout(rt._toastTimer);
    rt._toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 1400);
  }
  function rtSetAlert(text, cls) {
    var el = $('#rt-alert'); if (!el) return;
    if (!text) {
      if (foe.alertText) { foe.alertText = ''; foe.alertCls = ''; el.classList.add('off'); }
      return;
    }
    if (foe.alertText !== text || foe.alertCls !== (cls || '')) {
      foe.alertText = text; foe.alertCls = cls || '';
      var tx = $('#rt-alert-txt'); if (tx) tx.textContent = text;
      el.className = 'rt-alert' + (cls ? ' ' + cls : '');
    }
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
  function applyEvadeUI() {
    var ev = tribeEvade(), tn = evadeTune();
    var sk = tribeSkills();
    var tr = document.getElementById('rt-trait');
    if (tr) tr.textContent = '🌀 ' + ev.name;
    var s1 = document.getElementById('rt-skill1'), s2 = document.getElementById('rt-skill2');
    if (s1) s1.setAttribute('aria-label', '강타 — ' + sk.heavy.name + ' (' + TRIBE_SKILL_LINE[state.tribe || 'human'] + ')');
    if (s2) s2.setAttribute('aria-label', '돌진 — ' + sk.dash.name);
    var rb = document.getElementById('rt-roll');
    if (rb) rb.setAttribute('aria-label', '구르기 — ' + ev.name + ': ' + ev.line);
    var dots = document.getElementById('rt-roll-dots');
    if (dots) dots.hidden = tn.charges < 2;
  }

  // v11: 소인 급소(치명타) — 회피 직후(1.5초) 또는 적이 휘청·빈틈일 때 다음 타격이 급소를 찌른다 (숫자 없음)
  function dwarfCritReady() {
    if ((state.tribe || 'human') !== 'dwarf') return false;
    if (!battle.active || rt.phase !== 'fight') return false;
    if (rt.critT > 0) return true;
    return foe.state === 'stagger' || foe.state === 'recover';
  }
  var critBadgeTimer = 0;
  function showCritBadge(mode) {
    var el = document.getElementById('rt-crit'); if (!el) return;
    if (mode === 'hide') { el.className = 'rt-crit'; clearTimeout(critBadgeTimer); return; }
    el.textContent = mode === 'hit' ? '💥 급소!' : '⚡ 급소!';
    el.className = 'rt-crit ' + mode;
    clearTimeout(critBadgeTimer);
    if (mode === 'hit') critBadgeTimer = setTimeout(function () { showCritBadge(dwarfCritReady() ? 'ready' : 'hide'); }, 900);
  }

  // ── v8: 적 표시·스폰 (v9: 새 들짐승 모델의 재질·엄니·멧돼지 귀·갈기 겉봠이 대응) ──
  function resetFoeMats(kind) {
    var boar = kind === 'boar';
    var mm = rabbit.userData.mats;
    if (mm) {
      mm.fur.color.setHex(boar ? 0x6f5846 : 0x9c8670);
      mm.light.color.setHex(boar ? 0x93795e : 0xc9b89e);
      mm.pink.color.setHex(boar ? 0x8f7e68 : 0xb88880);
      mm.fur.emissiveIntensity = 0; mm.light.emissiveIntensity = 0; mm.pink.emissiveIntensity = 0;
    }
    if (rTusks) rTusks.visible = boar;
    rabbit.traverse(function (o) {
      if (!o.userData) return;
      if (o.userData.ear) o.visible = !boar;
      if (o.userData.boarEar) o.visible = boar;
      if (o.userData.boarTusk) o.visible = boar;
    });
    if (rabbitRig.head && rabbitRig.head.scale) rabbitRig.head.scale.setScalar(boar ? 1.08 : 1);
  }
  function showFoe(on, kind) {
    rabbit.visible = on;
    rabbitFx.hit = 0; rabbitFx.dissolve = 0;
    if (on) resetFoeMats(kind);
  }
  function foePointFree(x, z) {
    if (battle.active && battle.b && !rt.fieldFight) {
      // v9: 전투 중에는 사냥터 필드 안에만 — 사람 반대편 가장자리도 들어올 수 있게 필드 경계로 판정
      var adx = x - ARENA.x, adz = z - ARENA.z;
      if (adx * adx + adz * adz > (ARENA.r - 0.35) * (ARENA.r - 0.35)) return false;
    } else {
      var bx = x - BOUND_C.x, bz = z - BOUND_C.z;
      if (bx * bx + bz * bz > (BOUND_R - 0.5) * (BOUND_R - 0.5)) return false;
    }
    for (var i = 0; i < colliders.length; i++) {
      var c = colliders[i];
      var dx = x - c.x, dz = z - c.z, rr = c.r + 0.55;
      if (dx * dx + dz * dz < rr * rr) return false;
    }
    if (C.outpostBuilt(state) && Math.hypot(x - OUTPOST_POS.x, z - (OUTPOST_POS.z - 0.05)) < 1.3) return false;
    return true;
  }
  function spawnFoe(kind, at) {
    var def = FOE_DEF[kind === 'boar' ? 'boar' : 'rabbit'];
    foe.kind = kind === 'boar' ? 'boar' : 'rabbit';
    foe.r = def.r;
    var px, pz;
    if (at) {
      // v15: 필드 전투 — 짐승이 있던 그 자리에서 시작
      px = at.x; pz = at.z;
      if (!foePointFree(px, pz)) {
        var bdx = at.x - player.x, bdz = at.z - player.z, bl = Math.hypot(bdx, bdz) || 1;
        px = at.x + bdx / bl * 0.5; pz = at.z + bdz / bl * 0.5;
        if (!foePointFree(px, pz)) { px = at.x; pz = at.z; }
      }
    } else {
      // v9: 사냥터(전투 필드) 안 — 사람이 선 쪽 반대편, 필드 안쪽 가장자리에 넉넉한 간격으로 선다(모닥불과는 멀리)
      var pcx = ARENA.x - player.x, pcz = ARENA.z - player.z, pl = Math.sqrt(pcx * pcx + pcz * pcz);
      var ax = pl > 0.25 ? pcx / pl : Math.sin(player.yaw), az = pl > 0.25 ? pcz / pl : Math.cos(player.yaw);
      px = ARENA.x + ax * (ARENA.r - 1.85); pz = ARENA.z + az * (ARENA.r - 1.85);
      if (!foePointFree(px, pz)) { px = ARENA.x; pz = ARENA.z; }
    }
    foe.x = px; foe.z = pz;
    foe.yaw = Math.atan2(player.x - px, player.z - pz);
    foe.state = 'spawn'; foe.t = 0; foe.dur = 0.42; foe.seq = 0; foe.atkKind = 'basic'; foe.cd = 0.7;
    foe.kbx = 0; foe.kbz = 0; foe.glow = 0; foe.hitFlash = 0; foe.dissolve = 0; foe.strikeD = 0; foe.struck = false; foe._lockDir = false;
    foe.alertText = ''; foe.alertCls = '';
  }
  function foeWorldSet() {
    // v9: 전투 중에는 사냥터 필드 안으로만 — v15: 필드 그 자리 전투에서는 세계 경계를 쓴다
    if (battle.active && battle.b && !rt.fieldFight) {
      var ax = foe.x - ARENA.x, az = foe.z - ARENA.z, ad = Math.sqrt(ax * ax + az * az), limA = ARENA.r - 0.12;
      if (ad > limA) { foe.x = ARENA.x + ax / ad * limA; foe.z = ARENA.z + az / ad * limA; }
    } else {
      var bx = foe.x - BOUND_C.x, bz = foe.z - BOUND_C.z, bd = Math.sqrt(bx * bx + bz * bz), lim = BOUND_R - 0.2;
      if (bd > lim) { foe.x = BOUND_C.x + bx / bd * lim; foe.z = BOUND_C.z + bz / bd * lim; }
    }
    for (var i = 0; i < colliders.length; i++) {
      var c = colliders[i];
      var dx = foe.x - c.x, dz = foe.z - c.z, minD = c.r + foe.r, d2 = dx * dx + dz * dz;
      if (d2 < minD * minD) {
        var d = Math.sqrt(d2) || 0.001;
        foe.x = c.x + dx / d * minD; foe.z = c.z + dz / d * minD;
      }
    }
  }
  function setFoeState(st, dur) {
    foe.state = st; foe.t = 0; foe.dur = dur || 0;
    updateRtStateChip();
  }
  function foeFaceTo(px, pz, k) {
    var ty = Math.atan2(px - foe.x, pz - foe.z);
    foe.yaw += wrapAngle(ty - foe.yaw) * (k === undefined ? 1 : k);
  }
  function foeStagger(dur) {
    if (foe.state === 'dead' || foe.state === 'flee') return;
    setFoeState('stagger', dur);
    foe.kbx = 0; foe.kbz = 0; foe._lockDir = false; foe.t = 0;
    rtSetAlert('💫 휘청', 'stagger');
  }

  // ── v8: 플레이어 스태미나·피해·공격 ──
  function spendStamina(n) {
    state.stamina = Math.max(0, state.stamina - n);
    if (battle.b && battle.b.player) battle.b.player.stamina = state.stamina;
  }
  function addStamina(n) {
    state.stamina = Math.min(D.player.maxStamina, state.stamina + n);
    if (battle.b && battle.b.player) battle.b.player.stamina = state.stamina;
    renderHud();
  }
  function playerAtk() {
    var w = currentWeapon();
    if (w === 'spear') return D.player.baseAtk + SPEAR_MELEE.add;   // v15: 돌창 찌르기
    if (w === 'axe') return D.player.baseAtk + D.axe.atkBonus;
    return D.player.baseAtk;
  }
  function faceFoe() {
    if (!battle.active) return;
    var dx = foe.x - player.x, dz = foe.z - player.z, d = Math.sqrt(dx * dx + dz * dz);
    if (d > 0.001 && d < 6.5) player.yaw = Math.atan2(dx, dz);
  }
  function canAct() {
    return battle.active && rt.phase === 'fight' && rt.lock <= 0 && rt.dashT <= 0 && rt.rollT <= 0;
  }
  function inPlayerArc(radius, dotMin) {
    var dx = foe.x - player.x, dz = foe.z - player.z, d = Math.sqrt(dx * dx + dz * dz);
    if (d > radius) return false;
    if (d < 0.01) return true;
    var fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
    return (dx * fx + dz * fz) / d >= dotMin;
  }
  function tryBasicAttack() {
    var w = currentWeapon();
    if (!battle.active) {
      // v15: 필드에서도 공격 버튼은 무기 궤적만 보여 준다 — 타격은 짐승과 맞닥뜨렸을 때(그 자리 전투)
      if (!(controlsAllowed() && !gatherState && !state.crawling && camMode !== 'opening')) return false;
      if (rt.atkCd > 0 || rt.rollT > 0 || rt.dashT > 0) return false;
      rt.atkCd = RT_MOVES.basic.cd;
      rt.action = { type: 'attack', t: 0, dur: w === 'spear' ? 0.34 : 0.30, hitAt: 0.11, hit: true, field: true, spearThrust: w === 'spear' };
      return true;
    }
    if (!canAct() || rt.atkCd > 0) return false;
    if (rt.action && rt.action.type !== 'attack') return false;
    faceFoe();
    rt.atkCd = RT_MOVES.basic.cd;
    rt.action = { type: 'attack', t: 0, dur: w === 'spear' ? 0.34 : 0.30, hitAt: 0.11, hit: false, spearThrust: w === 'spear' };
    return true;
  }
  function tryHeavy() {
    if (!canAct() || rt.cdS1 > 0) return false;
    if (rt.action && rt.action.type !== 'attack') return false;
    if (state.stamina < RT_MOVES.heavy.stam) { rtToast('기운이 모자라다 — 숨을 고르자', 'hit', 1100); return false; }
    consumeLand();
    spendStamina(RT_MOVES.heavy.stam);
    faceFoe();
    var skh = tribeSkills().heavy;
    rt.cdS1 = RT_MOVES.heavy.cd;
    rt.lock = skh.windup;
    rt.action = { type: 'heavy', t: 0, dur: skh.dur, hitAt: skh.windup, hit: false, skill: skh };
    if ((state.tribe || 'human') === 'dwarf') burstFx(dustFx, player.x, 0.08, player.z, 5, 1.1, 0.45);
    sfxPlay('swing_heavy');
    renderHud(); updateRtPads();
    return true;
  }
  function tryDash() {
    var w = currentWeapon();
    if (!battle.active) {
      // 필드 돌진 — 바라보던(또는 조이스틱) 방향으로 창을 겨누고 달려든다
      if (!(controlsAllowed() && !gatherState && !state.crawling && camMode !== 'opening')) return false;
      if (rt.cdS2 > 0 || rt.dashT > 0 || rt.rollT > 0) return false;
      if (state.stamina < RT_MOVES.dash.stam) { rtToast('기운이 모자라다 — 숨을 고르자', 'hit', 1100); return false; }
      consumeLand();
      spendStamina(RT_MOVES.dash.stam);
      var dirF = rollDirFromInput();
      rt.dashX = dirF.input ? dirF.x : Math.sin(player.yaw); rt.dashZ = dirF.input ? dirF.z : Math.cos(player.yaw);
      var skdF = tribeSkills().dash;
      rt.cdS2 = RT_MOVES.dash.cd; rt.dashSpeed = skdF.speed; rt.dashT = skdF.dur; rt.dashHit = false; rt.lock = skdF.dur;
      rt.action = { type: 'dash', t: 0, dur: skdF.dur, spear: w === 'spear' };
      burstFx(dustFx, player.x, 0.12, player.z, 6, 1.4, 0.4);
      sfxPlay('dash'); renderHud(); updateRtPads();
      return true;
    }
    if (!canAct() || rt.cdS2 > 0) return false;
    if (rt.action && rt.action.type !== 'attack') return false;
    if (state.stamina < RT_MOVES.dash.stam) { rtToast('기운이 모자라다 — 숨을 고르자', 'hit', 1100); return false; }
    consumeLand();
    spendStamina(RT_MOVES.dash.stam);
    var dx = foe.x - player.x, dz = foe.z - player.z, d = Math.sqrt(dx * dx + dz * dz);
    if (d > 0.01 && d < 7.5) { rt.dashX = dx / d; rt.dashZ = dz / d; player.yaw = Math.atan2(dx, dz); }
    else { rt.dashX = Math.sin(player.yaw); rt.dashZ = Math.cos(player.yaw); }
    var skd = tribeSkills().dash;
    rt.cdS2 = RT_MOVES.dash.cd;
    rt.dashSpeed = skd.speed;
    rt.dashT = skd.dur; rt.dashHit = false;
    rt.lock = skd.dur;
    // v15(F-05): 돌진 스킬 — 창을 앞으로 겨눈 채 돌진(도끼면 기존 근접 돌진으로 자연 폴백)
    rt.action = { type: 'dash', t: 0, dur: skd.dur, spear: w === 'spear' };
    burstFx(dustFx, player.x, 0.12, player.z, skd.id === 'shoulder' ? 11 : 6, skd.id === 'shoulder' ? 2.0 : 1.4, 0.4);
    sfxPlay('dash');
    renderHud(); updateRtPads();
    return true;
  }
  // v9: 구르기 방향 — 조이스틱/키 입력. 무입력이면 적 반대쪽에서 살작 측면으로 비켜서는 각도
  function rollDirFromInput() {
    var ix = 0, iz = 0;
    if (input.joy.active) {
      var fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
      ix = fx * input.joy.y + rx * input.joy.x; iz = fz * input.joy.y + rz * input.joy.x;
    }
    var k = input.keys;
    var kx = (k['d'] || k['arrowright'] ? 1 : 0) - (k['a'] || k['arrowleft'] ? 1 : 0);
    var ky = (k['w'] || k['arrowup'] ? 1 : 0) - (k['s'] || k['arrowdown'] ? 1 : 0);
    if (kx || ky) { ix = -Math.sin(camYaw) * ky + Math.cos(camYaw) * kx; iz = -Math.cos(camYaw) * ky - Math.sin(camYaw) * kx; }
    var il = Math.sqrt(ix * ix + iz * iz);
    if (il > 0.2) return { x: ix / il, z: iz / il, input: true };
    var ax = player.x - foe.x, az = player.z - foe.z, al = Math.sqrt(ax * ax + az * az) || 1;
    var ux = ax / al, uz = az / al;
    var rx2 = Math.cos(camYaw), rz2 = -Math.sin(camYaw);
    var sideSign = ((ux * rx2 + uz * rz2) >= 0) ? 1 : -1;
    var mx = ux * 0.86 + rx2 * sideSign * 0.5, mz = uz * 0.86 + rz2 * sideSign * 0.5;
    var ml = Math.sqrt(mx * mx + mz * mz) || 1;
    return { x: mx / ml, z: mz / ml, input: false };
  }
  // v13 B1: 구르기 착지 창(0.22초) 안에 스킬을 이으면 종족별 착지 스킬이 붙는다
  function consumeLand() {
    if (!(rt.landT > 0 && !rt.landBuff)) return null;
    var tr = state.tribe || 'human';
    rt.landT = 0; rt.landBuff = tr; rt.landCount++;
    if (tr === 'giant') { rt.shock = 0.42; burstFx(dustFx, player.x, 0.08, player.z, 12, 2.2, 0.5); rtToast('🦶 착지 땅울림 — 이어지는 한 방에 적이 휘청한다', 'good', 1200); sfxPlay('roll_heavy'); }
    else if (tr === 'dwarf') { burstFx(dustFx, player.x, 0.06, player.z, 4, 0.9, 0.3); rtToast('🤫 소리 없이 착지 — 이어지는 한 방은 급소!', 'good', 1200); }
    else { rtToast('🌀 착지 연계 — 다음 한 방이 더 묵직하다', 'good', 1000); }
    return tr;
  }
  // v13 B2: 돌창은 공격을 길게 눌러(0.35초) 던진다 — 맞히면 크게 휘청, 던지면 부러진다(회수 없음)
  function tryThrow() {
    if (!canAct() || rt.atkCd > 0) return false;
    if (rt.action && rt.action.type !== 'attack') return false;
    if (state.spear !== 'ready') { rtToast('🗡️ 돌창이 없다 — 제작 → 무기·도구에서 돌창을 만들자', '', 1400); return false; }
    faceFoe();
    rt.action = { type: 'throw', t: 0, dur: 0.42, hitAt: 0.20, hit: false };
    rt.atkCd = 1.05;
    var dx = foe.x - player.x, dz = foe.z - player.z, dd = Math.sqrt(dx * dx + dz * dz) || 1;
    spearThrow.active = true; spearThrow.t = 0; spearThrow.dur = 0.20;
    spearThrow.from = { x: player.x + Math.sin(player.yaw) * 0.5, y: 1.35, z: player.z + Math.cos(player.yaw) * 0.5 };
    spearThrow.to = { x: foe.x, y: foe.kind === 'boar' ? 0.85 : 0.6, z: foe.z };
    spearMesh.position.set(spearThrow.from.x, spearThrow.from.y, spearThrow.from.z);
    spearMesh.visible = true;
    sfxPlay('swing_heavy');
    rtToast('🗡️ 돌창을 던졌다!', '', 700);
    updateRtPads();
    return true;
  }
  function updateSpearThrow(t) {
    if (!spearThrow.active) return;
    var u = Math.max(0, Math.min(1, t / spearThrow.dur));
    var fx = spearThrow.from.x + (spearThrow.to.x - spearThrow.from.x) * u;
    var fz = spearThrow.from.z + (spearThrow.to.z - spearThrow.from.z) * u;
    var fy = spearThrow.from.y + (spearThrow.to.y - spearThrow.from.y) * u + Math.sin(u * Math.PI) * 0.55;
    var dx = spearThrow.to.x - spearThrow.from.x, dz = spearThrow.to.z - spearThrow.from.z;
    spearMesh.position.set(fx, fy, fz);
    spearMesh.rotation.set(-Math.sin(u * Math.PI) * 0.35, Math.atan2(dx, dz), 0);
    if (u >= 1) { spearThrow.active = false; spearMesh.visible = false; }
  }
  function resolveSpearHit() {
    if (!battle.active || rt.phase !== 'fight') return;
    hitFoe(playerAtk() + D.spear.throwAdd, D.spear.throwKb, { heavy: true, axe: false, unerring: true, stagger: foeDef().stagger, spear: true });
    // 던지면 무조건 부러진다 — 회수 없음. 손질해 다시 만든다.
    var br = C.breakSpear(state);
    if (br.ok) {
      // v15(F-04): 던져 부러지면 자동으로 돌도끼 전환(없으면 맨손)
      var autoAxe = axeOwned();
      if (autoAxe) store.set(WEAPON_KEY, 'axe');
      syncCharWeapon();
      rtToast('🗡️ 돌창이 부러졌다 — ' + (autoAxe ? '돌도끼로 바꿔 든다' : '손에 든 무기가 없다 · 손질해 다시 만들자'), 'hit', 1800);
      burstFx(dustFx, player.x + Math.sin(player.yaw) * 1.2, 0.8, player.z + Math.cos(player.yaw) * 1.2, 8, 1.6, 0.8);
      renderHud(); saveState();
    }
  }
  function startRoll(dirX, dirZ) {
    var tn = evadeTune(), tr = state.tribe || 'human';
    // v15(F-06): 종족별 구르기 충전·쿨타임 — 소인 3회 연속(쿨 없음, 소진 시 1.5초 회복) · 거인 1회/1.5초 · 평인 1회(1.0초)·2회 연속(1.5초)
    var sinceLast = rt.lastRollAt >= 0 ? (rt.clock - rt.lastRollAt) : 99;
    rt.rollCombo = (sinceLast < 1.5) ? Math.min(2, (rt.rollCombo || 0) + 1) : 1;
    rt.lastRollAt = rt.clock;
    rt.rollCharges -= 1;
    if (tr === 'dwarf') { if (rt.rollCharges <= 0) rt.cdRoll = tn.cd; }            // 3회 소진 시 1.5초 회복
    else if (tr === 'human') { rt.cdRoll = (rt.rollCombo >= 2) ? tn.cd2 : tn.cd; }   // 1회 1.0초 / 2회 연속 1.5초
    else { if (rt.rollCharges <= 0) rt.cdRoll = tn.cd; }                            // 거인 1회 · 1.5초
    rt.rollT = tn.dur; rt.rollDur = tn.dur; rt.rollSpd = tn.speed; rt.invuln = 0; rt.rollSpin = 0;
    rt.rollEvadeT = tn.dur + 0.32;   // v14: 구른 직후 잠깐은 "거리로 피함" 판정
    rt.rollX = dirX; rt.rollZ = dirZ;
    rt.action = { type: 'roll', t: 0, dur: tn.dur };
    rt.lock = 0; rt.dashT = 0; rt.rollBuf = 0; rt.chainT = 0; rt.chainArmed = false;
    rt.rollCount = (rt.rollCount || 0) + 1;
    // 종족 특성 손맛 — 소인: 가볍게 혼항 + 잔상 / 거인: 충격파 먼지 + 짙은 섬광 / 평인: 가벼운 먼지 + 잔상
    if (tr === 'giant') {
      burstFx(dustFx, player.x, 0.1, player.z, 16, 2.4, 0.5);
      rt.shock = 0.42; rt.shake = Math.max(rt.shake, 0.32);
      sfxPlay('roll_heavy');
    } else if (tr === 'dwarf') {
      burstFx(dustFx, player.x, 0.1, player.z, 4, 0.9, 0.3);
      sfxPlay('roll_quick');
    } else {
      burstFx(dustFx, player.x, 0.1, player.z, 6, 1.2, 0.38);
      sfxPlay('roll');
    }
    spawnRollGhost(tr === 'dwarf' ? 0.30 : 0.24);
    rt.rollGhostT = tr === 'dwarf' ? 0.045 : 0.07;
    updateRtPads();
    return true;
  }
  function tryRoll() {
    var inFight = battle.active && rt.phase === 'fight';
    if (!inFight && !(controlsAllowed() && !gatherState && !state.crawling && camMode !== 'opening')) return false;
    var tn = evadeTune();
    var dir = rollDirFromInput();
    var rolling = rt.rollT > 0 || (rt.action && rt.action.type === 'roll');
    if (rolling) {
      // 구르는 도중 다시 누르면 → 끝나자마자 이어 구를 선입력(평인 두 번 구르기 연계). 구르기가 끝날 때까지 버퍼가 남는다
      if (rt.rollCharges >= 1) {
        rt.rollBuf = Math.max(rt.rollBuf, Math.max(0.05, rt.rollT + 0.04));
        rt.bufX = dir.x; rt.bufZ = dir.z;
      }
      return false;
    }
    if (rt.rollCharges < 1) {
      // 아직 충전 중 — 선입력 버퍼에 남겨 두고, 차는 순간 바로 구른다
      rt.rollBuf = ROLL_BUFFER; rt.bufX = dir.x; rt.bufZ = dir.z;
      var rb = document.getElementById('rt-roll');
      if (rb) { rb.classList.remove('deny'); void rb.offsetWidth; rb.classList.add('deny'); }
      rtToast('🌀 숨을 고르는 중…', '', 700);
      return false;
    }
    // v9: 공격·강타·돌진·먹기·잠금 도중에도 구르기가 즉시 캔슬한다(모션 캔슬)
    var cancelled = !!(rt.action && rt.action.type !== 'roll') || rt.dashT > 0 || rt.lock > 0;
    if (rt.action && rt.action.type !== 'roll') rt.action = null;
    rt.dashT = 0; rt.lock = 0;
    if (cancelled) { rtToast('🌀 휙 — 흐름을 끊고 구른다!', '', 750); }
    var chained = (state.tribe === 'human') && rt.chainArmed && rt.chainT > 0;
    if (chained) {
      rt.chainT = 0; rt.chainArmed = false;
      rtToast('🌀🌀 치고 빠지기!', 'good', 850);
    }
    startRoll(dir.x, dir.z);
    if (chained) { spawnRollGhost(0.30); rt.rollGhostT = 0.035; }
    return true;
  }
  function setGuard(on) { rt.guard = false; rt.guardRegen = 0; updateRtPads(); return false; }   // v15: 방어 버튼 제거
  // v8(15:09): 웅크리면 조용히 — 적이 더디게 눈치채고 예고가 길어진다. 뛰면(달리면) 더 빨리 눈치챈다
  function foeAggroNow() {
    if (player.crouch) return 0.62;
    if (player.speed > WALK_SPEED + 0.25) return 1.3;
    return 1.0;
  }

  function hitFoe(dmg, kb, opts) {
    if (!battle.active || !battle.b || foe.state === 'dead' || foe.state === 'flee') return;
    opts = opts || {};
    var b = battle.b;
    if (opts.land === 'giant') opts.stagger = Math.max(opts.stagger || 0, 1.0);
    if (!opts.unerring) {
      var ev = C.evadeChanceFor ? C.evadeChanceFor(b) : 0;
      if (ev > 0 && Math.random() < ev) {
        floatingText(new THREE.Vector3(foe.x, 0.9, foe.z), '휙!');
        rtToast(C.enemyData(foe.kind).name + '가 몸을 비틀어 슬쩍 피했다!', '', 1000);
        return;
      }
    }
    // v11: 소인 급소(치명타) — 회피 직후·휘청/빈틈 반격이면 피해가 커지고 황금 스파크·멈춤·날카로운 소리·급소! 배지
    var crit = false, baseDmg = dmg;
    // v13: 유인 기습 첫 일격 · 착지 스킬(소인=급소 / 평인=묵직한 연계)
    if (rt.ambush) { rt.ambush = false; dmg = Math.max(1, Math.round(dmg * 1.5)); floatingText(new THREE.Vector3(foe.x, 1.0, foe.z), '기습!'); }
    if (opts.land === 'dwarf' && !dwarfCritReady()) { crit = true; dmg = Math.max(1, Math.round(dmg * CRIT_MUL)); rt.critT = 0; }
    else if (opts.land === 'human') { dmg += 2; rt.cdS1 = Math.min(rt.cdS1, 1.2); rt.cdS2 = Math.min(rt.cdS2, 1.0); }
    if (opts.land) rt.landLast = { tribe: opts.land, t: performance.now() };
    if (dwarfCritReady()) { crit = true; dmg = Math.max(1, Math.round(dmg * CRIT_MUL)); rt.critT = 0; }
    b.enemy.hp = Math.max(0, b.enemy.hp - dmg);
    foe.hitFlash = 1;
    var nx = foe.x - player.x, nz = foe.z - player.z, nd = Math.sqrt(nx * nx + nz * nz) || 1;
    foe.kbx += nx / nd * kb * 10; foe.kbz += nz / nd * kb * 10;
    var hy = foe.kind === 'boar' ? 0.78 : 0.56;
    burstFx(hitFx, foe.x - nx / nd * 0.2, hy, foe.z - nz / nd * 0.2, opts.heavy ? 14 : 8, opts.heavy ? 2.6 : 1.7, 0.9);
    // v9: 짧은 히트스톱 + 효과음 — 맞은 순간 아주 잠깐 얼어붙어 타격이 박힌다
    rt.hitstop = Math.max(rt.hitstop, b.enemy.hp <= 0 ? HITSTOP.kill : (opts.heavy ? HITSTOP.heavy : (opts.dash ? HITSTOP.dash : HITSTOP.basic)));
    sfxPlay(b.enemy.hp <= 0 ? 'kill' : (opts.heavy ? 'hit_heavy' : (opts.dash ? 'hit_dash' : 'hit')));
    rt.lastHit = { crit: crit, dmg: dmg, base: baseDmg, kind: opts.heavy ? 'heavy' : (opts.dash ? 'dash' : 'basic'), t: performance.now() };
    if (opts.heavy) {
      burstFx(sparkFx, foe.x, hy, foe.z, 12, 2.4, 1.2);
      rt.shake = Math.max(rt.shake, 0.62);
      floatingText(new THREE.Vector3(foe.x, hy + 0.55, foe.z), '강타!');
      if (opts.skill && opts.skill.quake) { rt.shock = 0.42; burstFx(dustFx, foe.x, 0.1, foe.z, 14, 2.2, 0.5); }
    } else if (opts.dash) {
      burstFx(sparkFx, foe.x, hy, foe.z, 5, 1.6, 0.8);
      rt.shake = Math.max(rt.shake, 0.36);
      floatingText(new THREE.Vector3(foe.x, hy + 0.5, foe.z), '돌진!');
      if (opts.skill && opts.skill.quake) { rt.shock = 0.34; burstFx(dustFx, foe.x, 0.1, foe.z, 12, 2.0, 0.5); }
    } else if (Math.random() < 0.5) {
      floatingText(new THREE.Vector3(foe.x, hy + 0.45, foe.z), '퍽!');
    }
    if (crit) {
      rt.critHitT = 0.9;
      burstFx(critFx, foe.x, hy + 0.05, foe.z, 16, 2.6, 1.3);
      rt.hitstop = Math.max(rt.hitstop, 0.11);
      rt.shake = Math.max(rt.shake, 0.42);
      sfxPlay('crit');
      floatingText(new THREE.Vector3(foe.x, hy + 0.68, foe.z), '급소!');
      showCritBadge('hit');
    }
    // 돌도끼는 휘두를 때마다 닳고, 부러지면 그 순간부터 맨손 수준(core 규칙)
    if (opts.axe !== false && C.axeUsable(state)) {
      var wear = C.wearAxe(state, 1);
      if (wear.broke) {
        rtToast('🪓 돌도끼가 부러졌다! 이제 맨손으로 싸워야 한다', 'hit', 1600);
        if (charAxe) charAxe.visible = false;
        syncCharWeapon();
      }
      renderHud();
    }
    if (opts.stagger) foeStagger(opts.stagger);
    if (b.enemy.hp <= 0) { foeDefeated(); return; }
    renderRtBattle();
  }
  function doBasicHit() {
    if (!battle.active || rt.phase !== 'fight') return;
    var w = currentWeapon();
    if (w === 'spear') {
      // v15(F-04): 기본 무기 돌창 — 탭 = 찌르기(사거리가 길고 뾰족하다)
      if (!inPlayerArc(SPEAR_MELEE.arcR, SPEAR_MELEE.arcDot)) return;
      hitFoe(playerAtk(), SPEAR_MELEE.kb, { axe: false, spear: true });
    } else {
      if (!inPlayerArc(RT_MOVES.basic.arcR, RT_MOVES.basic.arcDot)) return;
      hitFoe(playerAtk() + RT_MOVES.basic.add, RT_MOVES.basic.kb, { axe: w === 'axe' });
    }
  }
  function doHeavyHit() {
    if (!battle.active || rt.phase !== 'fight') return;
    if (foe.state === 'dead' || foe.state === 'flee') return;
    var skh = tribeSkills().heavy;
    var fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
    // 강타는 정면 부채꼴 + 짧은 전방 충격 — 약간 벗어나 있어도 맞는다
    var dx = foe.x - player.x, dz = foe.z - player.z, d = Math.sqrt(dx * dx + dz * dz);
    var ok = d <= skh.arcR && (d < 0.05 || (dx * fx + dz * fz) / d >= skh.arcDot);
    if (!ok) {
      rtToast(skh.quake ? '내려찍은 땅이 울린다 — 허공을 갈랐다' : '강타가 허공을 갈랐다', '', 900);
      burstFx(dustFx, player.x + fx * 1.1, 0.08, player.z + fz * 1.1, skh.quake ? 14 : 7, skh.quake ? 2.4 : 1.6, 0.5);
      if (skh.quake) { rt.shock = 0.42; rt.shake = Math.max(rt.shake, 0.5); }
      return;
    }
    hitFoe(playerAtk() + skh.add, skh.kb, { heavy: true, axe: true, stagger: foeDef().stagger * 0.9, unerring: true, skill: skh, land: rt.landBuff });
    rt.landBuff = null;
  }
  function hurtPlayer(out, blocked) {
    if (!battle.active || !battle.b) return;
    battle.b.player.hp = Math.max(0, battle.b.player.hp - out);
    state.hp = battle.b.player.hp;
    charFx.hit = blocked ? 0.45 : 1;
    rt.hurt = blocked ? 0.25 : 0.5;
    rt.shake = Math.max(rt.shake, blocked ? 0.28 : 0.62);
    if (!blocked) sfxPlay('hurt');
    if (!blocked) {
      var nx = player.x - foe.x, nz = player.z - foe.z, nd = Math.sqrt(nx * nx + nz * nz) || 1;
      player.vx += nx / nd * 3.4; player.vz += nz / nd * 3.4;
      burstFx(dustFx, player.x, 0.5, player.z, 8, 2.0, 0.8);
    }
    renderHud();
    if (battle.b.player.hp <= 0) {
      rt.phase = 'over'; rt.over = 'down'; rt.finDelay = 0.45; rt.overShown = false;
      setFoeState('chase', 0); rtSetAlert('');
      rtToast('😮‍💨 눈앞이 깜깜해졌다…', 'hit', 1300);
    }
  }
  function resolveFoeHit() {
    if (!battle.active || rt.phase !== 'fight') return;
    var E = C.enemyData(foe.kind);
    var p = foe.atkKind === 'charge' ? E.charge : E.basic;
    var tn = evadeTune(), trNow = state.tribe || 'human';
    var tdx = foe.x - player.x, tdz = foe.z - player.z, td = Math.sqrt(tdx * tdx + tdz * tdz) || 0.001;
    var big = foe.kind === 'boar';
    // v15(F-06): 무적 판정(i-frame) 없음 — 맞는 자리에서 «구르는 중»이면 스친 것으로 보고 종족별 절감율만 적용한다.
    //   범위 밖으로 완전히 굴러 빠지면 이 함수가 아예 불리지 않아 피해 0%(거리 회피, updateFoeAI 의 strike 판정).
    if (rt.rollT > 0) {
      var red = tn.reduce || 0;
      var combo = rt.rollCombo || 1;
      if (trNow === 'human' && combo >= 2) red = (tn.reduce2 !== undefined ? tn.reduce2 : red);
      var baseDmg = big ? p.dmg + 2 : p.dmg;
      var out = Math.max(1, Math.round(baseDmg * (1 - red)));
      hurtPlayer(out, true);
      sfxPlay('dodge');
      burstFx(hitFx, player.x + tdx * 0.4, 0.75, player.z + tdz * 0.4, 8, 1.5, 0.6);
      rt.hitstop = Math.max(rt.hitstop, 0.04);
      if (trNow === 'giant') rtToast('💪 묵직하게 버텼다 — 몸으로 받아냈다', 'good', 1200);
      else if (trNow === 'dwarf') rtToast('🌀 스쳐 지나갔다 — 날렵하게 흘렸다', 'good', 1100);
      else rtToast(combo >= 2 ? '🌀🌀 연달아 흘렸다 — 거의 스치지 않았다' : '🌀 몸을 틀어 흘렸다', 'good', 1100);
      return;
    }
    // 거인 가죽 망토 — 예고된 큰 기술을 전투당 한 번 흘려 넘긴다(core 규칙)
    var cl = C.clothingOf(state);
    if (p.telegraph && cl && cl.dodge && battle.b && !battle.b.dodged) {
      battle.b.dodged = true;
      rtToast('🧥 가죽 망토를 휘날리며 흘려 넘겼다!', 'good', 1400);
      sfxPlay('dodge');
      burstFx(dustFx, player.x, 0.2, player.z, 6, 1.0, 0.4);
      return;
    }
    // 정통 피해 — v14: 맞으면 곧 치명타(상처). 소형은 작은 상처, 중형 이상은 큰 상처
    var dmgOut = big ? p.dmg + 2 : p.dmg;
    hurtPlayer(dmgOut, false);
    state.wound = Math.min(1, (state.wound || 0) + (big ? 0.62 : 0.3));
    if (big) rtToast('💢 ' + E.name + '의 ' + p.name + '! 큰 상처를 입었다 — 몸이 무겁다', 'hit', 1500);
    else rtToast('💢 ' + E.name + '의 ' + p.name + '! 상처를 입었다', 'hit', 1300);
  }
  function foeDefeated() {
    if (foe.state === 'dead') return;
    foe.state = 'dead'; foe.t = 0; foe.dissolve = 0; foe.kbx = 0; foe.kbz = 0;
    battle.b.phase = 'won'; battle.b.enemy.hp = 0;
    rt.phase = 'over'; rt.over = 'won'; rt.finDelay = 0.9; rt.overShown = false;
    rtSetAlert('');
    burstFx(dustFx, foe.x, 0.5, foe.z, 16, 2.8, 1.0);
    burstFx(sparkFx, foe.x, 0.6, foe.z, 10, 2.0, 1.2);
    sfxPlay('win');
    rtToast('🎉 ' + C.enemyData(foe.kind).name + '가 쓰러졌다!', 'good', 1400);
    renderRtBattle();
  }
  function doFlee() {
    if (!battle.active || rt.phase !== 'fight' || rt.cdFlee > 0) return false;
    if (rt.action && (rt.action.type === 'roll' || rt.action.type === 'dash' || rt.action.type === 'heavy' || rt.action.type === 'eat')) return false;
    var E = C.enemyData(foe.kind);
    rt.cdFlee = 0.9;
    if (Math.random() < E.fleeChance + (foe.state === 'stagger' ? 0.25 : 0)) {
      rt.phase = 'over'; rt.over = 'fled'; rt.finDelay = 0.55; rt.overShown = false;
      battle.b.phase = 'fled';
      setFoeState('flee', 0.5); rtSetAlert('');
      sfxPlay('flee');
      rtToast('🏃 도망쳤다!', 'good', 1300);
      return true;
    }
    rtToast('도망치지 못했다!', 'hit', 1200);
    rt.lock = 0.35;
    if (foe.state === 'chase') foe.cd = Math.min(foe.cd, 0.2);
    return false;
  }
  function doBattleEat() {
    if (!battle.active || rt.phase !== 'fight') return;
    if (rt.action && rt.action.type !== 'attack') return;
    if (rt.lock > 0 || rt.dashT > 0) return;
    var what = C.bestFood(state);
    if (!what) { rtToast('🍖 먹을 것이 없다 — 샘물·열매를 채집하거나 육포를 말리자', 'hit', 1400); return; }
    if (battle.b.player.hp >= battle.b.player.maxHp) { rtToast('❤️ 몸이 이미 멀쩡하다', '', 1000); return; }
    var r = C.battleEat(state, battle.b);
    if (!r.ok) { rtToast('🍖 지금은 먹을 수 없다', '', 1000); return; }
    state.hp = battle.b.player.hp;
    rt.action = { type: 'eat', t: 0, dur: 0.5 };
    rt.lock = 0.45;
    floatingText(charPosV(1.5), '기운 회복');
    burstFx(hitFx, player.x, 0.9, player.z, 7, 1.0, 1.4);
    rtToast(D.resIcons[r.what] + ' ' + D.resNames[r.what] + '을(를) ' + (r.what === 'water' ? '마셨다' : '먹었다') + ' — 기운이 올라온다', 'good', 1300);
    saveState(); renderHud(); renderRtBattle();
  }
  // 기존 호출 호환(검수 핸들 __TP.act('flee') 등) — 모두 실시간 동작으로 연결
  function act(action) {
    if (action === 'attack') return tryBasicAttack();
    if (action === 'defend') { setGuard(!rt.guard); return true; }
    if (action === 'flee') return doFlee();
    if (action === 'heavy' || action === 'skill1') return tryHeavy();
    if (action === 'dash' || action === 'skill2') return tryDash();
    if (action === 'roll') return tryRoll();
    return false;
  }

  // ── v8: 적 AI (실시간 상태 기계) ──
  function updateFoeAI(dt, now) {
    var def = foeDef();
    var E = C.enemyData(foe.kind);
    var dx = player.x - foe.x, dz = player.z - foe.z;
    var dist = Math.sqrt(dx * dx + dz * dz) || 0.001;
    foe.t += dt;
    if (foe.kbx || foe.kbz) {
      foe.x += foe.kbx * dt; foe.z += foe.kbz * dt;
      var kd = Math.exp(-dt * 10);
      foe.kbx *= kd; foe.kbz *= kd;
      if (Math.abs(foe.kbx) + Math.abs(foe.kbz) < 0.02) { foe.kbx = 0; foe.kbz = 0; }
    }
    foe.hitFlash = Math.max(0, foe.hitFlash - dt * 6);
    if (foe.state === 'spawn') {
      foeFaceTo(player.x, player.z, 1 - Math.exp(-dt * 10));
      if (foe.t >= foe.dur) { setFoeState('chase', 0); foe.cd = 0.55; }
    } else if (foe.state === 'chase') {
      foeFaceTo(player.x, player.z, 1 - Math.exp(-dt * 8));
      var agg = foeAggroNow();
      if (dist > 1.5) {
        var sp = def.move * (dist > 4.5 ? 1.25 : 1) * (agg < 1 ? 0.72 : (agg > 1 ? 1.14 : 1));
        foe.x += dx / dist * sp * dt; foe.z += dz / dist * sp * dt;
      } else {
        var strafe = Math.sin(now * 0.0016 + foe.seq) * 0.55;
        foe.x += (-dz / dist) * strafe * dt; foe.z += (dx / dist) * strafe * dt;
      }
      foe.cd -= dt * agg;
      if (foe.cd <= 0 && dist < 3.4) {
        foe.atkKind = (foe.seq % 2 === 0) ? 'basic' : 'charge';
        var pp = foe.atkKind === 'charge' ? E.charge : E.basic;
        var wdur = (foe.atkKind === 'charge' ? def.windCharge : def.windBasic) * (agg < 1 ? 1.2 : (agg > 1 ? 0.92 : 1));
        setFoeState('windup', wdur);
        foe.struck = false; foe._lockDir = false;
        rtSetAlert('⚠️ ' + pp.name + '!', '');
        rtToast(pp.line, '', 1200);
        sfxPlay('warn');
      }
    } else if (foe.state === 'windup') {
      // 앞 절반은 천천히 따라오고, 뒤 절반은 방향 고정 → 옆으로 피할 수 있다
      if (foe.t < foe.dur * 0.55) foeFaceTo(player.x, player.z, 1 - Math.exp(-dt * 9));
      if (foe.t >= foe.dur * 0.55 && !foe._lockDir) {
        foe._lockDir = true;
        foe.dirX = Math.sin(foe.yaw); foe.dirZ = Math.cos(foe.yaw);
      }
      if (foe.t >= foe.dur) {
        if (!foe._lockDir) { foe.dirX = Math.sin(foe.yaw); foe.dirZ = Math.cos(foe.yaw); }
        foe._lockDir = false;
        foe.strikeD = 0; foe.struck = false;
        foe.strikeMax = foe.atkKind === 'charge' ? def.strikeCharge : def.strikeBasic;
        setFoeState('strike', foe.strikeMax / (foe.atkKind === 'charge' ? def.speedCharge : def.speedBasic));
        rtSetAlert('');
      }
    } else if (foe.state === 'strike') {
      var spd = foe.atkKind === 'charge' ? def.speedCharge : def.speedBasic;
      var step = Math.min(spd * dt, foe.strikeMax - foe.strikeD);
      foe.x += foe.dirX * step; foe.z += foe.dirZ * step; foe.strikeD += step;
      if (!foe.struck) {
        var ddx = player.x - foe.x, ddz = player.z - foe.z;
        if (Math.sqrt(ddx * ddx + ddz * ddz) <= def.hitR) { foe.struck = true; resolveFoeHit(); }
      }
      if (foe.strikeD >= foe.strikeMax - 0.001 && rt.phase === 'fight') {
        // v14: 위치로 흘려 피했다 — 구르기로 범위 밖으로 빠지면 «구르기로 피했다»(소인은 급소 창)
        if (!foe.struck) {
          var evd = Math.hypot(player.x - foe.x, player.z - foe.z);
          if (evd > def.hitR && (rt.rollT > 0 || (rt.rollEvadeT || 0) > 0)) {
            rtToast('🌀 휙 — 구르기로 피했다!', 'good', 1100);
            sfxPlay('dodge');
            burstFx(dustFx, player.x, 0.12, player.z, 6, 1.2, 0.5);
            if ((state.tribe || 'human') === 'dwarf') { rt.critT = CRIT_WINDOW; showCritBadge('ready'); }
          }
        }
        setFoeState('recover', def.recover); rtSetAlert('빈틈!', 'recover');
      }
    } else if (foe.state === 'recover') {
      if (foe.t >= foe.dur) { rtSetAlert(''); setFoeState('chase', 0); foe.seq += 1; foe.cd = 0.38 + Math.random() * 0.42; }
    } else if (foe.state === 'stagger') {
      if (foe.t >= foe.dur) { rtSetAlert(''); setFoeState('chase', 0); foe.cd = 0.32; }
    } else if (foe.state === 'flee') {
      var fl = Math.sqrt(dx * dx + dz * dz) || 1;
      foe.x -= dx / fl * 6.5 * dt; foe.z -= dz / fl * 6.5 * dt;
      foe.t += dt;
    }
    foeWorldSet();
  }

  // v9: 전투 연출 메시 갱신(슬래시 아크·충격파/오라/연계/카운터 링·거인 실드·적 돌진선) — tick 과 검수용 syncFx 가 함께 쓴다
  function updateFxVisuals(t) {
    // v9: 전투 연출 메시 — 슬래시 아크 · 충격파/오라/연계/카운터 링 · 거인 실드 · 적 돌진선
    if (rt.slashT > 0) {
      var sp3 = 1 - rt.slashT / (rt.slashDur || 0.2);
      var sKind = rt.slashKind;
      var sOp = Math.sin(Math.min(1, sp3 * 1.12) * Math.PI) * (sKind === 'heavy' ? 0.98 : 0.85);
      slashGroup.visible = true;
      slashGroup.position.set(player.x, sKind === 'heavy' ? 0.62 : 0.98, player.z);
      var sScale = sKind === 'heavy' ? 1.10 : (sKind === 'dash' ? 0.95 : 0.96);
      slashGroup.scale.set(sScale, 1, sScale);
      var sweep = (sKind === 'heavy') ? 0.7 : 1.05;
      slashGroup.rotation.y = player.yaw + (sweep - sweep * 2 * sp3) * (sKind === 'heavy' ? 0.75 : 1);
      slashWide.material.opacity = sOp * 0.62; slashEdge.material.opacity = Math.min(1, sOp * 1.15);
      slashWide.material.color.setHex(sKind === 'heavy' ? 0xffb45a : (sKind === 'dash' ? 0x9fd8ff : 0xffcf70));
      slashEdge.material.color.setHex(sKind === 'heavy' ? 0xfff2cc : 0xffffff);
      var sStretch = 1 + 0.5 * sp3;
      slashWide.scale.set(sStretch, sStretch, 1); slashEdge.scale.set(sStretch, sStretch, 1);
    } else slashGroup.visible = false;
    var trNow = state.tribe || 'human';
    if (rt.shock > 0) {
      var shp = 1 - rt.shock / 0.42;
      shockRing.visible = true; shockRing.position.set(player.x, 0.035, player.z);
      var shs = 0.7 + shp * 2.1; shockRing.scale.set(shs, shs, 1);
      shockRing.material.opacity = (1 - shp) * 0.85;
    } else shockRing.visible = false;
    var auraOn = battle.active && rt.phase === 'fight' && trNow === 'dwarf' && rt.rollT > 0.02;
    auraRing.visible = auraOn;
    if (auraOn) {
      auraRing.position.set(player.x, 0.05, player.z);
      var auS = 0.95 + 0.08 * Math.sin(t * 12);
      auraRing.scale.set(auS, auS, 1);
      auraRing.rotation.z = t * 5;
      auraRing.material.opacity = 0.35 + 0.35 * Math.min(1, rt.rollT * 3);
    }
    var chainOn = battle.active && rt.phase === 'fight' && rt.chainArmed && rt.chainT > 0;
    chainRing.visible = chainOn;
    if (chainOn) {
      chainRing.position.set(player.x, 0.04, player.z);
      var chS = 0.85 + 0.25 * (1 - rt.chainT / 0.55) + 0.06 * Math.sin(t * 16);
      chainRing.scale.set(chS, chS, 1);
      chainRing.material.opacity = 0.35 + 0.5 * Math.abs(Math.sin(t * 10));
    }
    var shieldOn = battle.active && rt.phase === 'fight' && trNow === 'giant' && rt.rollT > 0;
    shieldMesh.visible = shieldOn;
    if (shieldOn) {
      shieldMesh.position.set(player.x, 0.92, player.z);
      var shk = 1 + 0.04 * Math.sin(t * 22);
      shieldMesh.scale.set(shk, shk, shk);
      shieldMesh.material.opacity = 0.22 + 0.10 * Math.sin(t * 18);
    }
    var counterOn = battle.active && (foe.state === 'stagger' || foe.state === 'recover') && rabbit.visible;
    counterRing.visible = counterOn;
    if (counterOn) {
      counterRing.position.set(foe.x, 0.034, foe.z);
      var crs = (foe.kind === 'boar' ? 1.45 : 1.0) * (0.95 + 0.06 * Math.sin(t * 12));
      counterRing.scale.set(crs, crs, 1);
      counterRing.material.opacity = 0.55 + 0.3 * Math.abs(Math.sin(t * 8));
    }
    var lineOn = !!(battle.active && battle.b && foe.atkKind === 'charge' && foe._lockDir && (foe.state === 'windup' || foe.state === 'strike') && rabbit.visible);
    foeLine.visible = lineOn;
    if (lineOn) {
      var ldef = foeDef();
      var lmax = ldef.strikeCharge, prog2 = foe.state === 'strike' ? foe.strikeD : 0;
      var remain = Math.max(0.4, lmax - prog2);
      foeLine.position.set(foe.x + foe.dirX * (0.4 + remain * 0.5), 0.03, foe.z + foe.dirZ * (0.4 + remain * 0.5));
      foeLine.rotation.y = Math.atan2(foe.dirX, foe.dirZ);
      foeLine.scale.set(foe.kind === 'boar' ? 1.5 : 1.15, remain, 1);
      foeLine.material.opacity = 0.32 + 0.22 * Math.abs(Math.sin(t * 10));
    }
  }
  // ── v8: 매 프레임 — 쿨타임·행동 프레임·AI ──
  function flashReady(which) {
    var map = { s1: 'rt-skill1', s2: 'rt-skill2', roll: 'rt-roll' };
    var btn = document.getElementById(map[which]);
    if (!btn) return;
    btn.classList.remove('ready'); void btn.offsetWidth; btn.classList.add('ready');
  }
  function updateRtBattle(dt, now) {
    if (!battle.active) {
      // v15: 필드에서도 구르기·공격(헛스윙)·돌진 모션과 쿨타임이 흐른다
      rt.clock += dt;
      rt.atkCd = Math.max(0, rt.atkCd - dt);
      if (rt.slashT > 0) rt.slashT = Math.max(0, rt.slashT - dt);
      if (rt.rollEvadeT > 0) rt.rollEvadeT = Math.max(0, rt.rollEvadeT - dt);
      if (rt.landT > 0) { rt.landT = Math.max(0, rt.landT - dt); if (rt.landT === 0) rt.landBuff = null; }
      var tnF = evadeTune(), trF = state.tribe || 'human';
      if (rt.cdRoll > 0) {
        var wasF = rt.cdRoll;
        rt.cdRoll = Math.max(0, rt.cdRoll - dt);
        if (wasF > 0 && rt.cdRoll <= 0) {
          if (trF === 'dwarf') rt.rollCharges = tnF.charges;
          else if (rt.rollCharges < tnF.charges) rt.rollCharges += 1;
          if (rt.rollCharges < tnF.charges) rt.cdRoll = tnF.cd;
          else { rt.cdRoll = 0; rt.rollCombo = 0; flashReady('roll'); sfxPlay('ready'); }
        }
      }
      if (rt.action) {
        var af = rt.action; af.t += dt;
        if (af.type === 'attack' && !af.hit && af.t >= af.hitAt) { af.hit = true; spawnSlash('basic'); sfxPlay('swing'); }
        if (rt.action === af && af.t >= af.dur) { rt.action = null; }
      }
      if (rt.cdS1 > 0 || rt.cdS2 > 0) { rt.cdS1 = Math.max(0, rt.cdS1 - dt); rt.cdS2 = Math.max(0, rt.cdS2 - dt); }
      updateRtPads();
      return;
    }
    rt.clock += dt;
    // v9: 전투 카메라 — 사용자가 드래그하지 않은 동안은 사람 등 뒤 측면(3/4 구도)에서 적을 바라보게 천천히 정렬한다
    if (rt.autoHold > 0) rt.autoHold = Math.max(0, rt.autoHold - dt);
    if (rt.phase === 'fight' && rt.autoHold <= 0 && (rt.clock - rt.lastDrag) > 0.8) {
      var adx = player.x - foe.x, adz = player.z - foe.z;
      if (adx * adx + adz * adz > 0.25) {
        // v9: 사람 등 뒤에서 살짝 측면(3/4 구도)으로 — 큰 사람 몸에 적이 가려지지 않게
        var wantYaw = Math.atan2(adx, adz) + 0.42;
        camYaw += wrapAngle(wantYaw - camYaw) * (1 - Math.exp(-dt * 2.6));
      }
    }
    // v9: 화면 효과 타이머(히트스톱 중에도 연출은 돌아간다)
    if (rt.slashT > 0) rt.slashT = Math.max(0, rt.slashT - dt);
    if (rt.shock > 0) rt.shock = Math.max(0, rt.shock - dt);
    if (rt.chainT > 0) { rt.chainT = Math.max(0, rt.chainT - dt); if (rt.chainT <= 0) rt.chainArmed = false; }
    rt.shake = Math.max(0, rt.shake - dt * 2.6);
    // v9: 히트스톱 — 명중 순간 아주 짧게 시간이 맴운다(몸과 AI는 멈추고 연출만 흐른다)
    if (rt.hitstop > 0) {
      rt.hitstop = Math.max(0, rt.hitstop - dt);
      updateRtPads();
      return;
    }
    // v9: 구르기 잔상 — 구르는 동안 작은 간격으로 껍데기를 뿌린다
    if (rt.rollT > 0) {
      rt.rollGhostT -= dt;
      if (rt.rollGhostT <= 0) {
        var gt = state.tribe || 'human';
        rt.rollGhostT = gt === 'dwarf' ? 0.045 : 0.07;
        spawnRollGhost(gt === 'dwarf' ? 0.28 : 0.22);
      }
    }
    // v9: 구르기 선입력 버퍼 — 버퍼가 남아 있고 구르기가 풀리면 그 즉시 발동
    if (rt.rollBuf > 0) {
      rt.rollBuf = Math.max(0, rt.rollBuf - dt);
      if (rt.rollBuf > 0 && rt.phase === 'fight' && rt.rollT <= 0 && !(rt.action && rt.action.type === 'roll') && rt.rollCharges >= 1 && (rt.clock - rt.lastDrag) >= -1) {
        var chainedB = state.tribe === 'human' && rt.chainArmed && rt.chainT > 0;
        rt.rollBuf = 0;
        if (rt.action) rt.action = null;
        rt.dashT = 0; rt.lock = 0;
        if (chainedB) { rtToast('🌀🌀 치고 빠지기!', 'good', 850); }
        startRoll(rt.bufX || Math.sin(player.yaw), rt.bufZ || Math.cos(player.yaw));
        if (chainedB) { spawnRollGhost(0.30); rt.rollGhostT = 0.035; }
      }
    }
    rt.atkCd = Math.max(0, rt.atkCd - dt);
    rt.lock = Math.max(0, rt.lock - dt);
    rt.invuln = Math.max(0, rt.invuln - dt);
    // v13: 착지 스킬 창 — 구르기가 끝난 직후 0.22초 동안만 열린다
    if (rt.landT > 0) { rt.landT = Math.max(0, rt.landT - dt); if (rt.landT === 0) rt.landBuff = null; }
    rt.cdFlee = Math.max(0, rt.cdFlee - dt);
    rt.hurt = Math.max(0, rt.hurt - dt * 2.2);
    var wasS1 = rt.cdS1, wasS2 = rt.cdS2;
    rt.cdS1 = Math.max(0, rt.cdS1 - dt);
    rt.cdS2 = Math.max(0, rt.cdS2 - dt);
    if (wasS1 > 0 && rt.cdS1 <= 0) { flashReady('s1'); sfxPlay('ready'); }
    if (wasS2 > 0 && rt.cdS2 <= 0) { flashReady('s2'); sfxPlay('ready'); }
    // v15(F-06): 구르기 충전 — 소인 3칸(칸 사이 쿨 없음 · 3회 소진 시 1.5초에 모두 회복) · 평인 2칸(한 칸씩) · 거인 1칸(1.5초)
    var tn = evadeTune(), trRoll = state.tribe || 'human';
    if (rt.cdRoll > 0) {
      var wasCd = rt.cdRoll;
      rt.cdRoll = Math.max(0, rt.cdRoll - dt);
      if (wasCd > 0 && rt.cdRoll <= 0) {
        if (trRoll === 'dwarf') rt.rollCharges = tn.charges;
        else if (rt.rollCharges < tn.charges) rt.rollCharges += 1;
        if (rt.rollCharges < tn.charges) rt.cdRoll = tn.cd;
        else { rt.cdRoll = 0; rt.rollCombo = 0; flashReady('roll'); sfxPlay('ready'); }
      }
    }

    if (rt.phase === 'over') {
      rt.finDelay -= dt;
      foe.t += dt * 0.2;
      if (rt.finDelay <= 0 && !rt.overShown) showRtResult();
      updateRtPads();
      return;
    }
    // 플레이어 행동 프레임
    if (rt.action) {
      var a = rt.action; a.t += dt;
      if (a.type === 'attack' && !a.hit && a.t >= a.hitAt) { a.hit = true; spawnSlash('basic'); sfxPlay('swing'); doBasicHit(); }
      if (a.type === 'heavy' && !a.hit && a.t >= a.hitAt) { a.hit = true; spawnSlash('heavy'); doHeavyHit(); }
      if (a.type === 'throw') { updateSpearThrow(a.t); if (!a.hit && a.t >= a.hitAt) { a.hit = true; resolveSpearHit(); } }
      if (a.type === 'roll' && a.t >= a.dur && rt.action === a) {
        rt.action = null;
        rt.landT = 0.22; rt.landBuff = null;   // v13 B1: 착지 스킬 창 열기
        // v9: 평인 두 번 구르기 — 1회차 직후 아직 한 칸 남아 있으면 짧은 연계 타이밍을 연다
        if ((state.tribe || 'human') === 'human' && rt.rollCharges >= 1) { rt.chainT = 0.55; rt.chainArmed = true; }
      }
      if (a.type === 'throw' && a.t >= a.dur && rt.action === a) { rt.action = null; }
      if (rt.action === a && a.t >= a.dur && rt.dashT <= 0 && rt.rollT <= 0) { rt.action = null; rt.landBuff = null; }
    }
    // 돌진 중 적과 부딪히면 타격 — v11: 종족마다 돌진 결이 다르다(거인 어깨 돌진=밀어내기·휘청 / 소인 낮은 기습 / 평인 정석)
    if (rt.dashT > 0 && !rt.dashHit && rt.phase === 'fight') {
      var skdNow = tribeSkills().dash;
      var dx = foe.x - player.x, dz = foe.z - player.z;
      if (Math.sqrt(dx * dx + dz * dz) <= skdNow.hitR) {
        rt.dashHit = true;
        spawnSlash('dash');
        var stg = 0;
        if (skdNow.staggerOnHit) stg = (foe.state === 'dead' || foe.state === 'stagger') ? 0 : skdNow.staggerOnHit;
        else stg = (foe.state === 'windup' || foe.state === 'chase') ? 0.6 : 0;
        var wDash = currentWeapon();
        hitFoe(playerAtk() + skdNow.add, skdNow.kb, { dash: true, axe: wDash === 'axe', spear: wDash === 'spear', stagger: stg, unerring: true, skill: skdNow, land: rt.landBuff });
        rt.landBuff = null;
        rt.dashT = Math.min(rt.dashT, 0.06);
      }
    }
    // v11: 소인 급소 창·배지 갱신
    if (rt.critT > 0) rt.critT = Math.max(0, rt.critT - dt);
    if (rt.rollEvadeT > 0) rt.rollEvadeT = Math.max(0, rt.rollEvadeT - dt);
    if ((state.tribe || 'human') === 'dwarf' && rt.phase === 'fight') {
      var ce = document.getElementById('rt-crit');
      if (ce) {
        if (rt.critHitT > 0) { rt.critHitT = Math.max(0, rt.critHitT - dt); }
        else {
          var wantCls = 'rt-crit' + (dwarfCritReady() ? ' ready' : '');
          if (ce.className !== wantCls) ce.className = wantCls;
        }
      }
    }
    if (rt.phase === 'fight') updateFoeAI(dt, now);
    var targetGlow = (foe.state === 'windup') ? 0.55 + 0.45 * Math.sin(now * 0.02) : 0;
    foe.glow += (targetGlow - foe.glow) * (1 - Math.exp(-dt * 12));
    updateRtPads();
  }
  // v9: 슬래시 아크 발동(무기 궤적)
  function spawnSlash(kind) {
    rt.slashKind = kind || 'basic';
    rt.slashDur = kind === 'heavy' ? 0.30 : (kind === 'dash' ? 0.20 : 0.18);
    rt.slashT = rt.slashDur;
    rt.slashCount = (rt.slashCount || 0) + 1;
    slashGroup.visible = true;
  }

  function updateRtStateChip() {
    var stEl = document.getElementById('rt-enemy-state');
    if (!stEl) return;
    var st = foe.state, txt = '', cls = '';
    if (st === 'windup') { txt = '예고'; }
    else if (st === 'stagger') { txt = '휘청'; cls = 'stagger'; }
    else if (st === 'recover') { txt = '빈틈'; cls = 'recover'; }
    if (txt) { stEl.textContent = txt; stEl.className = 'rt-state' + (cls ? ' ' + cls : ''); stEl.hidden = false; }
    else stEl.hidden = true;
  }
  function renderRtBattle() {
    var b = battle.b; if (!b) return;
    var eh = Math.round(b.enemy.hp / b.enemy.maxHp * 100);
    var fill = document.getElementById('rt-enemy-fill'); if (fill) fill.style.width = Math.max(0, eh) + '%';
    var em = C.enemyMood(b.enemy.hp, b.enemy.maxHp);
    var ew = document.getElementById('rt-enemy-word');
    if (ew) { ew.textContent = em.word; ew.className = 'num ' + em.key; }
    var eGrade = document.getElementById('rt-enemy-grade'), eName = document.getElementById('rt-enemy-name');
    if (eGrade) eGrade.textContent = C.enemyData(b.kind).grade;
    if (eName) eName.textContent = b.enemy.name;
    updateRtStateChip();
    var eatBtn = document.getElementById('rt-eat'), eatIco = document.getElementById('rt-eat-ico'), eatLbl = document.getElementById('rt-eat-lbl');
    if (eatBtn) {
      var what = C.bestFood(state);
      if (what) { if (eatIco) eatIco.textContent = D.resIcons[what]; if (eatLbl) eatLbl.textContent = what === 'water' ? '마시기' : '먹기'; }
      else { if (eatIco) eatIco.textContent = '🍖'; if (eatLbl) eatLbl.textContent = '먹기'; }
      eatBtn.disabled = !(what && b.player.hp < b.player.maxHp);
    }
    var atkBtn = document.getElementById('rt-attack');
    if (atkBtn) atkBtn.setAttribute('aria-label', '공격 — ' + (state.axeEquipped ? ('돌도끼 · ' + C.axeWord(state)) : '맨손'));
    updateRtPads();
  }
  function setRing(btnId, ringId, frac, noStam) {
    var ring = document.getElementById(ringId), btn = document.getElementById(btnId);
    if (!ring || !btn) return;
    frac = Math.max(0, Math.min(1, frac || 0));
    ring.style.setProperty('--cd', (frac * 360).toFixed(1) + 'deg');
    btn.classList.toggle('cooling', frac > 0.001);
    btn.classList.toggle('no-stam', !!noStam);
  }
  function updateRtPads() {
    setRing('rt-skill1', 'rt-skill1-ring', rt.cdS1 / RT_MOVES.heavy.cd, state.stamina < RT_MOVES.heavy.stam);
    setRing('rt-skill2', 'rt-skill2-ring', rt.cdS2 / RT_MOVES.dash.cd, state.stamina < RT_MOVES.dash.stam);
    var tn = evadeTune();
    var rollFrac = rt.rollCharges >= tn.charges ? 0 : Math.max(0, Math.min(1, rt.cdRoll / tn.cd));
    setRing('rt-roll', 'rt-roll-ring', rollFrac, rt.rollCharges < 1);
    var dots = document.querySelectorAll('#rt-roll-dots i');
    for (var di = 0; di < dots.length; di++) dots[di].classList.toggle('on', di < rt.rollCharges);
    // v9: 평인 연계 창(1회차 뒤 한 번 더) · 버프 선입력 표시
    var rbtn = document.getElementById('rt-roll');
    if (rbtn) {
      rbtn.classList.toggle('chain', !!(rt.chainArmed && rt.chainT > 0));
      rbtn.classList.toggle('buffered', rt.rollBuf > 0);
    }
  }

  function startHunt(enemy, bait, opts) {
    if (battle.active || gatherState) return;
    opts = opts || {};
    if (!enemy) return;   // v15(F-02): 사냥 버튼·사냥터 모달 제거 — 필드의 짐승에게 다가가 싸운다
    // v1: 탈진 상태에서는 전투 대신 몬스터 조우(죽은 척) 화면
    if (state.crawling) {
      if (fieldMobBattle) { fieldMobBattle.g.visible = state.opened; fieldMobBattle.cue = ''; fieldMobBattle = null; }
      closeAllModals(); openEncounter(); return;
    }
    var ambush = !!opts.ambush;
    if (bait) {
      var bu = C.useBait(state);
      if (!bu.ok) { closeAllModals(); toast('🧈 지방이 없다 — 육포를 말리면 지방이 나온다', 2400); return; }
      ambush = true;
    }
    closeAllModals();
    var atSpot = opts.at || null;
    rt.fieldFight = !!atSpot;   // v15: 필드 짐승과는 그 자리에서 싸운다(사냥터로 텔레포트하지 않음)
    if (atSpot) huntReturn = null;
    else { huntReturn = { x: player.x, z: player.z, yaw: player.yaw, camYaw: camYaw }; enterHuntField(); }
    setPosture(0, true);        // 전투를 시작하면 몸을 세운다(웅크리기·엎드리기에서 일어나 싸운다)
    battle.active = true; battle.busy = false; battle.fin = null;
    battle.b = C.createBattle(state, { enemy: enemy === 'boar' ? 'boar' : 'rabbit' });
    battleStartAt = performance.now();
    // v8: 실시간 상태 초기화
    var tn = evadeTune();
    rt.phase = 'fight'; rt.over = null; rt.finDelay = 0; rt.overShown = false;
    rt.action = null; rt.lock = 0; rt.invuln = 0; rt.guard = false; rt.guardRegen = 0; rt.guardStart = -99;
    rt.atkCd = 0; rt.cdS1 = 0; rt.cdS2 = 0; rt.cdRoll = 0; rt.cdFlee = 0;
    rt.dashT = 0; rt.dashHit = false; rt.rollT = 0; rt.rollDur = tn.dur; rt.rollSpd = tn.speed; rt.rollCharges = tn.charges;
    rt.rollCombo = 0; rt.lastRollAt = -99; rt.rollEvadeT = 0;
    rt.shake = 0; rt.hurt = 0; rt.clock = 0; rt.camAlign = 0.95;   // 전투 시작 순간에만 카메라가 적 쪽으로 부드럽게 돌아간다(사용자가 드래그하면 멈춤)
    // v9: 히트스톱·버퍼·연계·슬래시·자동 카메라 초기화
    rt.hitstop = 0; rt.rollBuf = 0; rt.chainT = 0; rt.chainArmed = false; rt.rollGhostT = 0;
    rt.slashT = 0; rt.shock = 0; rt.autoHold = 0; rt.lastDrag = -99;
    rt.slashKind = 'basic'; rt.slashDur = 0.2; rt.slashCount = 0; rt.rollCount = 0;
    rt.critT = 0; rt.critHitT = 0; rt.lastHit = null; rt.dashSpeed = 0;
    rt.landT = 0; rt.landBuff = null; rt.ambush = false;
    spearThrow.active = false; spearMesh.visible = false;
    showCritBadge('hide');
    slashGroup.visible = false; foeLine.visible = false;
    spawnFoe(battle.b.kind, atSpot);
    showFoe(true, battle.b.kind);
    if (ambush) {
      rt.ambush = true;
      foeStagger(atSpot ? 1.8 : 1.6);
      var E0 = C.enemyData(battle.b.kind);
      rtToast(atSpot ? ('🌿 풀숲에 엎드려 다가갔다 — ' + E0.name + '이(가) 등을 보인다! 첫 일격을 기습으로 넣자') : ('🧈 지방 냄새에 이끌려 ' + E0.name + '이(가) 다가온다 — 첫 일격을 기습으로 넣자!'), 'good', 2000);
      saveState(); renderHud();
    }
    applyEvadeUI();
    var rr = document.getElementById('rt-result'); if (rr) rr.hidden = true;
    var ra = document.getElementById('rt-actions'); if (ra) ra.hidden = false;
    app.classList.add('in-battle');
    if (camMode !== 'follow' && camMode !== 'opening') camMode = 'follow';
    if (zoomTarget > 1.5) zoomTarget = 1.05;   // 너무 멀리서 조감 중이었으면 전투에 맞게 가깝게
    nodes.forEach(function (n) { n.enabled = false; });
    var E = C.enemyData(battle.b.kind);
    renderRtBattle();
    rtToast(atSpot ? ('⚔️ ' + E.name + '와 맞닥뜨렸다!') : ('⚔️ 사냥터 초원 — ' + E.name + '와 맞닥뜨렸다!'), '', 1400);
    renderHud();
    resize();
  }

  function showRtResult() {
    if (!battle.b) return;
    rt.overShown = true;
    var fin = C.finishBattle(state, battle.b);
    battle.fin = fin;
    if (fin.outcome === 'won') foe.dissolve = 1;
    saveState(); renderHud();
    var actEl = document.getElementById('rt-actions'); if (actEl) actEl.hidden = true;
    var res = document.getElementById('rt-result'); if (res) res.hidden = false;
    var title = document.getElementById('rt-result-title'), loot = document.getElementById('rt-result-loot'), sub = document.getElementById('rt-result-sub');
    if (fin.outcome === 'won') {
      title.textContent = fin.firstWin ? '🎉 첫 사냥 성공!' : '🎉 사냥 성공!';
      loot.innerHTML = lootHtml(fin.loot);
      var tt = C.titleOf(state), mx = C.maxHpOf(state);
      sub.textContent = (tt.word ? '호칭 ' + tt.word + ' · ' : '') + '몸 상태 ' + C.hpMood(state.hp, mx).word +
        (state.hp < mx ? ' · 모닥불을 탭해 쉬면 회복' : '');
      if (fin.titleUp) showTitleBanner(fin.titleUp.word, fin.titleUp.unlockNote || (fin.unlockedBoar ? '깊은 숲길이 열렸습니다!' : ''));
    } else if (fin.outcome === 'fled') {
      title.textContent = '🏃 도망쳤다';
      loot.innerHTML = '';
      sub.textContent = C.enemyData(battle.b.kind).name + '이(가) 어디론가 사라졌다. 숨을 고르자.';
    } else {
      title.textContent = '😮‍💨 탈진 — 기어가기';
      loot.innerHTML = '';
      sub.textContent = '게임 오버는 아니다. 물·열매·육포를 먹거나 샘물·열매를 채집해 일어나자. (채집 2배 느림 · 들토끼를 만나면 죽은 척)';
    }
    // v11: 지역 토벌 목표를 넘기면 「다음 지역 열기」 버튼 활성화 + 안내 배너
    var rbtn = document.getElementById('rt-btn-region');
    if (rbtn) {
      if (fin.outcome === 'won' && fin.region && fin.region.cleared) {
        var nxR = C.nextRegion(state);
        rbtn.hidden = false;
        rbtn.textContent = nxR ? ('🌍 다음 지역 열기 — ' + D.climates.list[nxR].name) : '🌍 지역 둘러보기';
      } else rbtn.hidden = true;
    }
    if (fin.outcome === 'won' && fin.region && fin.region.justCleared) {
      showTitleBanner('🌍 ' + fin.region.name + ' 토벌 완료!', '다음 지역이 열렸습니다 — 이어서 이동할 수 있다');
    }
    rtToast('');
  }

  function closeBattle() {
    if (!battle.active) return;
    battle.active = false; battle.busy = false; battle.b = null; battle.fin = null;
    rt.phase = 'none'; rt.over = null; rt.action = null; rt.lock = 0; rt.dashT = 0; rt.rollT = 0; rt.guard = false; rt.invuln = 0; rt.overShown = false;
    rt.cdS1 = rt.cdS2 = rt.cdRoll = rt.cdFlee = 0; rt.shake = 0; rt.hurt = 0;
    rt.hitstop = 0; rt.rollBuf = 0; rt.chainT = 0; rt.chainArmed = false; rt.slashT = 0; rt.shock = 0;
    rt.critT = 0; rt.critHitT = 0; rt.lastHit = null; showCritBadge('hide');
    rt.landT = 0; rt.landBuff = null; rt.ambush = false; spearThrow.active = false; spearMesh.visible = false;
    rt.rollCombo = 0; rt.lastRollAt = -99; rt.rollEvadeT = 0; rt.fieldFight = false;
    slashGroup.visible = false; foeLine.visible = false; shieldMesh.visible = false;
    shockRing.visible = false; auraRing.visible = false; chainRing.visible = false; counterRing.visible = false;
    var rr = document.getElementById('rt-result'); if (rr) rr.hidden = true;
    var ra = document.getElementById('rt-actions'); if (ra) ra.hidden = false;
    var tt = document.getElementById('rt-toast'); if (tt) tt.classList.remove('show');
    app.classList.remove('in-battle');
    showFoe(false);
    rtSetAlert('');
    nodes.forEach(function (n) { n.enabled = true; });
    fieldMobAfterBattle();
    renderHud();
    resize();
    returnFromHunt(true);   // v9: 모닥불 거점으로 돌아온다
  }

  // ───────────────────────── 불이 꺼졌을 때 ─────────────────────────
  function onFireOut() {
    toast('💨 불이 꺼졌다! 채집으로 새 불꽃을 찾아오자 (속도 1.8배 느림)', 2800);
    renderHud();
    if (battle.active) rtToast('💨 모닥불이 꺼져 버렸다…', 'hit', 1500);
  }

  // v3: 지금 있는 거점의 사람 위치 (3D) — v7: 자유 이동 좌표(player)를 따른다
  function charPosV(h) {
    return new THREE.Vector3(player.x, h, player.z);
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

  function renderEncounter() {
    var best = C.bestFood(state);
    $('#encounter-title').textContent = '🐇 들토끼가 다가온다…';
    // v12: 유예 배율을 반영해 실제 줄어들 양을 미리 보여 준다(유예 중이면 0%)
    var pctLost = Math.min(state.fire, C.fireDecayPerSec(state) * D.crawl.playDeadSec * C.warmupFactor(state));
    $('#encounter-text').innerHTML = state.crawling
      ? '탈진한 몸으로는 싸울 수 없다. 숨을 참고 <b>죽은 척</b>하면 지나갈지도 모른다.<br><small>죽은 척하는 동안 ' + D.crawl.playDeadSec + '초가 흐르고 불씨도 그만큼 탄다.</small>'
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

  // ───────────────────────── v7: 자유 이동 · 3인칭 카메라 · 근처 상호작용 ─────────────────────────
  function controlsAllowed() {
    if (dead3d || opening.active) return false;
    if (!state.tribe || !state.opened) return false;
    if (battle.active && rt.phase === 'over') return false;   // v8: 전투 결과 패널 동안만 조작을 멈춘다
    if (anyModalOpen()) return false;
    var enc = document.getElementById('modal-encounter');
    if (enc && !enc.hidden) return false;
    var ts = document.getElementById('tribe-select');
    if (ts && !ts.hidden) return false;
    return true;
  }
  function canFreeMove() {
    // v8: 실시간 전투 중에도 자유롭게 돌아다닌다(강타 준비·돌진·먹기·결과 패널 동안만 잠김)
    return controlsAllowed() && !gatherState && !state.crawling && camMode !== 'opening' && !(battle.active && rt.lock > 0.001);
  }
  function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
  function collideCircle(cx, cz, r) {
    var dx = player.x - cx, dz = player.z - cz;
    var minD = r + PLAYER_R;
    var d2 = dx * dx + dz * dz;
    if (d2 >= minD * minD) return;
    var d = Math.sqrt(d2);
    if (d < 1e-4) { dx = 1; dz = 0; d = 1; }
    player.x = cx + dx / d * minD;
    player.z = cz + dz / d * minD;
  }
  function resolvePlayer() {
    for (var pass = 0; pass < 2; pass++) {
      for (var i = 0; i < colliders.length; i++) collideCircle(colliders[i].x, colliders[i].z, colliders[i].r);
      // 전진 거점 천막은 지을 때만 — 반경 0.55(+0.30)로 잡아 도착 좌표 OUTPOST_CHAR_POS 가 밖이 되게 한다
      if (C.outpostBuilt(state)) collideCircle(OUTPOST_POS.x, OUTPOST_POS.z - 0.05, 0.55);
      // v8: 실시간 전투 — 적 몸통과는 서로 밀어내며 붙어 싸운다
      if (battle.active && (foe.state === 'chase' || foe.state === 'windup' || foe.state === 'strike' || foe.state === 'recover' || foe.state === 'stagger')) {
        collideCircle(foe.x, foe.z, foe.r * 0.86);
      }
    }
    // v9: 전투 중에는 사냥터 필드 안에서만 싸운다(넉넉한 원형 교전 공간) — v15: 필드 그 자리 전투는 세계 경계
    if (battle.active && battle.b && !rt.fieldFight) {
      var ax = player.x - ARENA.x, az = player.z - ARENA.z, ad = Math.sqrt(ax * ax + az * az), alim = ARENA.r + 0.12;
      if (ad > alim) { player.x = ARENA.x + ax / ad * alim; player.z = ARENA.z + az / ad * alim; }
    } else {
      var bx = player.x - BOUND_C.x, bz = player.z - BOUND_C.z;
      var bd = Math.sqrt(bx * bx + bz * bz);
      if (bd > BOUND_R) { player.x = BOUND_C.x + bx / bd * BOUND_R; player.z = BOUND_C.z + bz / bd * BOUND_R; }
    }
  }

  // v9: 사냥터로 나가기 / 끝나면 거점으로 돌아오기 — 모닥불과 전투 필드를 공간으로 나눈다
  var huntReturn = null;
  function enterHuntField() {
    var cx = ARENA.x - FIRE_POS.x, cz = ARENA.z - FIRE_POS.z, l = Math.sqrt(cx * cx + cz * cz) || 1;
    cx /= l; cz /= l;
    var d0 = ARENA.r - 1.9;   // 사람은 필드 안쪽 가장자리, 적은 반대편 → 시작 간격 약 3.7m
    player.x = ARENA.x - cx * d0; player.z = ARENA.z - cz * d0;
    player.yaw = Math.atan2(cx, cz);
    player.vx = 0; player.vz = 0; player.speed = 0; player.moveAmt = 0; player.runAmt = 0;
    camYaw = Math.atan2(-cx, -cz); camPitch = FOLLOW_PITCH;
    charGroup.position.x = player.x; charGroup.position.z = player.z; charGroup.rotation.y = player.yaw;
    if (charDecal) { charDecal.position.x = player.x; charDecal.position.z = player.z; }
    updateFollowGoal(); camGoal = followGoal; camCur.pos.copy(followGoal.pos); camCur.look.copy(followGoal.look); camera.position.copy(camCur.pos); camera.lookAt(camCur.look);
  }
  function returnFromHunt(snap) {
    if (!huntReturn) return;
    player.x = huntReturn.x; player.z = huntReturn.z; player.yaw = huntReturn.yaw;
    player.vx = 0; player.vz = 0; player.speed = 0; player.moveAmt = 0; player.runAmt = 0;
    camYaw = huntReturn.camYaw; camPitch = FOLLOW_PITCH;
    charGroup.position.x = player.x; charGroup.position.z = player.z; charGroup.rotation.y = player.yaw;
    if (charDecal) { charDecal.position.x = player.x; charDecal.position.z = player.z; }
    huntReturn = null;
    if (snap && camMode === 'follow') {
      updateFollowGoal(); camGoal = followGoal; camCur.pos.copy(followGoal.pos); camCur.look.copy(followGoal.look); camera.position.copy(camCur.pos); camera.lookAt(camCur.look);
    }
  }

  // 거점 도착 좌표(CHAR_POS / OUTPOST_CHAR_POS, x = -1.95)로 옮기고 카메라를 새 거점의 3인칭 시점으로 맞춘다
  function placePlayerAtCamp(camp, snapCam) {
    var a = arrivalFor(camp === 'outpost' ? 'outpost' : 'home');
    player.x = a.x; player.z = a.z; player.yaw = a.yaw;
    player.vx = 0; player.vz = 0; player.speed = 0; player.moveAmt = 0; player.runAmt = 0; player.crouchAmt = 0; player.proneAmt = 0; player.crawling = false;
    player.crouch = false; player.posture = 0;
    playerCamp = state.camp === 'outpost' ? 'outpost' : 'home';
    camYaw = a.camYaw; camPitch = FOLLOW_PITCH;
    charGroup.position.x = player.x; charGroup.position.z = player.z;
    charGroup.rotation.y = player.yaw;
    if (charDecal) { charDecal.position.x = player.x; charDecal.position.z = player.z; }
    updateCrouchUI();
    if (gatherState) { gatherState = null; var ge = $('#gather'); if (ge) ge.hidden = true; }
    if (snapCam && camMode === 'follow') {
      updateFollowGoal();
      camCur.pos.copy(followGoal.pos); camCur.look.copy(followGoal.look);
      camera.position.copy(camCur.pos); camera.lookAt(camCur.look);
    }
    huntReturn = null;
  }

  function updateFollowGoal() {
    var aspect = camera.aspect || 0.5;
    var mul = Math.max(1, Math.min(1.4, 0.66 / aspect));      // 세로 화면(폰)에선 조금 더 뒤에서
    // v10: 가로모드(width > height)에서는 한 뼘 넉넉히 뒤로 밀어 거점↔사냥터·좌우 회피 공간이 시원하게 보이게
    if (aspect > 1) mul *= 1.16;
    var d = FOLLOW_DIST * mul * zoomCur;                     // v8: 지도 줌 배율
    var pitchEff = Math.max(CAM_PITCH_MIN, Math.min(CAM_PITCH_MAX, camPitch + (zoomCur - 1) * 0.055));
    var fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    var lx = player.x + fx * 0.55, ly = FOLLOW_LOOK_H, lz = player.z + fz * 0.55;
    // v9: 실시간 전투 카메라 — 사람과 적 사이를 시선으로 잡고, 둘 사이 거리에 따라 거리·높이를 자동 조절해
    //     둘 다 화면 중앙권에 잡히게 한다(시선은 사람 쪽에 조금 더 두어 내 캐릭터가 크게 보이게)
    if (battle.active && (rt.phase === 'fight' || rt.phase === 'over')) {
      var sep = Math.sqrt((foe.x - player.x) * (foe.x - player.x) + (foe.z - player.z) * (foe.z - player.z));
      var bw = Math.max(0.26, Math.min(0.46, 0.28 + sep * 0.05));
      lx = lx * (1 - bw) + foe.x * bw; lz = lz * (1 - bw) + foe.z * bw;
      ly = 1.04 + Math.min(0.36, sep * 0.06);
      // 어깨 너머 시점 — 큰 몸집(거인)이 적을 가리지 않도록 시선을 오른쪽으로 살짝 민다(오른쪽 = (−fz, fx))
      lx += -fz * 0.22; lz += fx * 0.22;
      var extra = Math.min(4.6, Math.max(0, sep - 1.3) * 0.68);   // 멀수록 더 뒤로
      d = (FOLLOW_DIST * 0.88 + extra) * mul * Math.min(zoomCur, 1.7);
      pitchEff = Math.max(CAM_PITCH_MIN, Math.min(CAM_PITCH_MAX, camPitch + 0.04 + Math.min(0.08, sep * 0.02)));
    }
    var cp = Math.cos(pitchEff), sp = Math.sin(pitchEff);
    var dx = Math.sin(camYaw) * cp, dy = sp, dz = Math.cos(camYaw) * cp;
    // 나무·바위에 카메라가 파묻히면 사람 쪽으로 당긴다 — 멀리 조감할 때는 높이 떠서 생략
    var k = 1;
    if (ly + dy * d <= 4.2) {
      // v9: 카메라 자리가 나무·바위에 막히면 — 먼저 좌우로 살짝 돌려 비켜 보고(둘 다 화면에 남게), 그래도 막히면 당기면서 높인다
      var offs = [0, 0.30, -0.30, 0.58, -0.58, 0.88, -0.88];
      var foundClear = false;
      for (var oi = 0; oi < offs.length && !foundClear; oi++) {
        var ccy = camYaw + offs[oi];
        var ddx = Math.sin(ccy) * cp, ddz = Math.cos(ccy) * cp;
        var okc = true;
        for (var ci = 0; ci < colliders.length; ci++) {
          var c0 = colliders[ci];
          if (!c0.tall) continue;
          var qx0 = lx + ddx * d - c0.x, qz0 = lz + ddz * d - c0.z, rr0 = c0.r + 0.4;
          if (qx0 * qx0 + qz0 * qz0 < rr0 * rr0) { okc = false; break; }
        }
        if (okc) { dx = ddx; dz = ddz; foundClear = true; }
      }
      if (!foundClear) {
        for (var it = 0; it < 4; it++) {
          var cx = lx + dx * d * k, cz = lz + dz * d * k, blocked = false;
          for (var i = 0; i < colliders.length; i++) {
            var c = colliders[i];
            if (!c.tall) continue;
            var qx = cx - c.x, qz = cz - c.z, rr = c.r + 0.4;
            if (qx * qx + qz * qz < rr * rr) { blocked = true; break; }
          }
          if (!blocked) break;
          k *= 0.78;
        }
      }
    }
    if (k < 0.52) k = 0.52;
    var px = lx + dx * d * k, py = ly + dy * d * k, pz = lz + dz * d * k;
    // v9: 장애물에 막혀 카메라가 당겨지면 동시에 높이 올려 나무·바위 너머로 내려다보게
    if (k < 1) py += (1 - k) * 2.3;
    if (py < 0.62) py = 0.62;
    var camR = CAM_BOUND_R + (zoomCur - 1) * 8.0;    // v8: 조감할 때는 카메라도 더 멀리 나간다
    var bc = BOUND_C;
    if (battle.active && battle.b && !rt.fieldFight) { bc = { x: ARENA.x, z: ARENA.z }; camR = ARENA.r + 4.8 + (zoomCur - 1) * 5.0; }
    var bx = px - bc.x, bz = pz - bc.z, bd = Math.sqrt(bx * bx + bz * bz);
    if (bd > camR) { px = bc.x + bx / bd * camR; pz = bc.z + bz / bd * camR; }
    followGoal.pos.set(px, py, pz);
    followGoal.look.set(lx, ly, lz);
  }

  function updatePlayer(dt) {
    // v9: 히트스톱 — 명중 순간 아주 짧은 동안 플레이어·적·AI 가 함께 멈춘다
    if (battle.active && rt.hitstop > 0) return;
    // v8: 돌진·구르기 — 잠깐 입력 대신 정해진 방향으로 빠르게 움직인다
    if (rt.dashT > 0) {
      rt.dashT = Math.max(0, rt.dashT - dt);
      var dspd = (rt.dashSpeed || RT_MOVES.dash.speed) * (rt.dashT > 0.05 ? 1 : 0.6);
      player.vx = rt.dashX * dspd; player.vz = rt.dashZ * dspd;
      player.x += player.vx * dt; player.z += player.vz * dt;
      resolvePlayer();
      player.speed = Math.sqrt(player.vx * player.vx + player.vz * player.vz);
      player.moveAmt = 1; player.runAmt = 1;
      player.yaw += wrapAngle(Math.atan2(rt.dashX, rt.dashZ) - player.yaw) * (1 - Math.exp(-dt * 20));
      walkPhase += dt * 10;
      return;
    }
    if (rt.rollT > 0) {
      rt.rollT = Math.max(0, rt.rollT - dt);
      var rspd = rt.rollSpd * (rt.rollT > 0.08 ? 1 : 0.55);
      player.vx = rt.rollX * rspd; player.vz = rt.rollZ * rspd;
      player.x += player.vx * dt; player.z += player.vz * dt;
      resolvePlayer();
      player.speed = Math.sqrt(player.vx * player.vx + player.vz * player.vz);
      player.moveAmt = 1; player.runAmt = 0.6;
      rt.rollSpin = 1 - rt.rollT / (rt.rollDur || 0.42);
      return;
    }
    var canMove = canFreeMove();
    var ix = 0, iy = 0, wantRun = false, stickMag = 0;
    if (canMove) {
      var j = input.joy;
      if (j.active) { ix += j.x; iy += j.y; stickMag = j.mag; }
      var k = input.keys;
      var kx = (k['d'] || k['arrowright'] ? 1 : 0) - (k['a'] || k['arrowleft'] ? 1 : 0);
      var ky = (k['w'] || k['arrowup'] ? 1 : 0) - (k['s'] || k['arrowdown'] ? 1 : 0);
      if (kx || ky) { ix += kx; iy += ky; }
      if (k['shift']) wantRun = true;
    }
    var len = Math.sqrt(ix * ix + iy * iy);
    if (len > 1) { ix /= len; iy /= len; len = 1; }
    var dead = 0.14;
    var moving = canMove && len > dead;
    var posture = player.posture || 0;
    var running = moving && posture === 0 && (wantRun || stickMag > 0.86);
    var crawlingNow = posture === 2 && moving;
    // v15(F-03): 눕기(엎드리기) 상태에서 조이스틱을 밀면 기어간다 — 느리고 낮게, 조용히
    var sp = posture === 2 ? PRONE_SPEED : (posture === 1 ? CROUCH_SPEED : (running ? RUN_SPEED : WALK_SPEED));
    if (state.wound > 0) sp *= 1 - 0.30 * state.wound;   // v14: 상처가 깊을수록 발이 무겁다
    var kk = moving ? (len - dead) / (1 - dead) : 0;
    // 카메라가 보는 방향 기준: 위 = 화면 안쪽(멀어지는 쪽), 오른쪽 = 화면 오른쪽
    var fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    var rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    var mx = fx * iy + rx * ix, mz = fz * iy + rz * ix;
    var ml = Math.sqrt(mx * mx + mz * mz);
    var tvx = 0, tvz = 0;
    if (moving && ml > 1e-4) { tvx = mx / ml * sp * kk; tvz = mz / ml * sp * kk; }
    var acc = 1 - Math.exp(-dt * (moving ? 11 : 14));
    player.vx += (tvx - player.vx) * acc;
    player.vz += (tvz - player.vz) * acc;
    if (canMove) { player.x += player.vx * dt; player.z += player.vz * dt; }
    else { player.vx *= 0.6; player.vz *= 0.6; }
    resolvePlayer();
    player.speed = Math.sqrt(player.vx * player.vx + player.vz * player.vz);
    player.moveAmt += (Math.min(1, player.speed / WALK_SPEED) - player.moveAmt) * (1 - Math.exp(-dt * 10));
    player.runAmt += ((running ? 1 : 0) - player.runAmt) * (1 - Math.exp(-dt * 8));
    player.crouchAmt += ((posture === 1 ? 1 : 0) - player.crouchAmt) * (1 - Math.exp(-dt * 12));
    player.proneAmt = (player.proneAmt || 0) + ((posture === 2 ? 1 : 0) - (player.proneAmt || 0)) * (1 - Math.exp(-dt * 10));
    player.crawling = crawlingNow;
    if (player.speed > 0.25) {
      var ty = Math.atan2(player.vx, player.vz);
      player.yaw += wrapAngle(ty - player.yaw) * (1 - Math.exp(-dt * 11));
      walkPhase += dt * (posture === 2 ? 5.4 : (4.0 + player.speed * 3.4));
    } else if (player.moveAmt < 0.02) {
      player.moveAmt = 0;
    }
  }

  var TAG_SHOW_R = 3.2;   // v11: 채집 아이콘은 이 거리 안으로 다가갔을 때만 보인다
  // 가까이 간 상호작용 대상 (가장 가까운 하나) — 모닥불 · 전진 거점 · 작업대 · 부족민 · 필드 짐승(사냥/기습/미끼)
  // v15(F-2027-01-03-01): 채집은 상황 버튼에서 뺐다 — 월드 물체를 직접 탭해 바로 채집한다
  function computeNear() {
    if (!controlsAllowed() || !state.opened) return null;
    if (battle.active || camMode === 'battle' || camMode === 'opening') return null;   // v8: 전투 중에는 채집·불씨 후보를 띄우지 않는다
    var posture = player.posture || 0;
    // v15(F-04): 웅크리기·눕기 중에는 상황 버튼이 «미끼 놓기»(먹이 먹는 짐승 곁이면 «기습»)로 바뀐다
    if (posture > 0) {
      var fmc = fieldMobNearest(2.8);
      if (fmc && fmc.g.visible && fmc.state === 'stunned') return { kind: 'mobAmbush', mob: fmc, label: '기습', ico: '🗡️' };
      return { kind: 'mobBait', label: '미끼 놓기', ico: '🧈' };
    }
    var best = null, bestD = 1e9;
    var fdx = FIRE_POS.x - player.x, fdz = FIRE_POS.z - player.z;
    var df = Math.sqrt(fdx * fdx + fdz * fdz);
    if (state.camp === 'home') {
      if (df <= 2.7 && df < bestD) { bestD = df; best = { kind: 'fire', label: '불씨', ico: '🔥' }; }
    } else if (df <= 2.6 && df < bestD) { bestD = df; best = { kind: 'fireTravel', label: '이동', ico: '🏕️' }; }
    if (C.outpostBuilt(state)) {
      var odx = OUTPOST_POS.x - player.x, odz = OUTPOST_POS.z - player.z;
      var dout = Math.sqrt(odx * odx + odz * odz);
      if (dout <= 2.7 && dout < bestD) {
        bestD = dout;
        best = state.camp === 'outpost' ? { kind: 'outpostFire', label: '불씨', ico: '🔥' } : { kind: 'outpost', label: '이동', ico: '⛺' };
      }
    }
    var wdx = -1.72 - player.x, wdz = 1.5 - player.z;
    var db = Math.sqrt(wdx * wdx + wdz * wdz);
    if (db <= 2.4 && db < bestD) { bestD = db; best = { kind: 'bench', label: '제작', ico: '🔨' }; }
    // v13: 부족민 — 가까이 가면 몸짓으로 교감한다(말 없음)
    if (tribesman.g && state.tribesman) {
      var tbx = tribesman.x - player.x, tbz = tribesman.z - player.z, dtb = Math.sqrt(tbx * tbx + tbz * tbz);
      if (dtb <= D.tribesman.nearR && (dtb <= 2.2 || dtb < bestD)) {
        var stT = state.tribesman.joined ? 3 : (state.tribesman.step || 0);
        var lbl = stT === 0 ? '다가가기' : (stT === 1 ? '손바닥 보이기' : (stT === 2 ? '고기 건네기' : '고개 끄덕임'));
        var ibc = stT === 2 ? '🥩' : (stT === 1 ? '✋' : '🧍');
        bestD = dtb; best = { kind: 'tribesman', label: lbl, ico: ibc };
      }
    }
    // v14→v15: 필드 배회 짐승 — 서 있을 때는 다가가 «사냥»(그 자리에서 실시간 전투), 먹이 먹는 중이면 «기습»
    var fm = fieldMobNearest(2.6);
    if (fm && fm.g.visible) {
      var fd2 = Math.hypot(fm.x - player.x, fm.z - player.z);
      if (fd2 < bestD) {
        bestD = fd2;
        if (fm.state === 'stunned') best = { kind: 'mobAmbush', mob: fm, label: '기습', ico: '🗡️' };
        else best = { kind: 'mobHunt', mob: fm, label: '사냥', ico: '⚔️' };
      }
    }
    return best;
  }

  function doInteract() {
    var c = curNear;
    if (!c || !controlsAllowed()) return;
    if (c.kind === 'node') { if (c.node.enabled && c.node.present) startGather(c.node); }
    else if (c.kind === 'fire') { if (state.opened) openFireModal(); }
    else if (c.kind === 'bench') openCraft();
    else if (c.kind === 'outpost' || c.kind === 'fireTravel') campTravel();
    else if (c.kind === 'outpostFire') { if (C.outpostBuilt(state)) openFireModal(); }
    else if (c.kind === 'mobHunt') { fieldMobStart(c.mob, false); }
    else if (c.kind === 'mobAmbush') { fieldMobStart(c.mob, true); }
    else if (c.kind === 'mobBait') { placeBait(); }
    else if (c.kind === 'tribesman') {
      var stJ = state.tribesman || { step: 0, joined: false };
      var actT = stJ.joined ? 'nod' : (stJ.step === 1 ? 'palm' : (stJ.step === 2 ? 'meat' : 'crouch'));
      if (actT === 'crouch') { toast('🧍 ' + C.tribesmanOf(state).name + ' 부족민이 경계하며 몸을 웅크린다 — 웅크리기 버튼으로 천천히 다가가 보자', 2800); return; }
      var rg = C.tribesmanGreet(state, actT);
      if (!rg.ok) { toast(rg.reason === 'no-meat' ? '🥩 고기가 없다 — 들토끼를 사냥해 고기를 마련하자' : '🧍 아직 경계를 풀지 않았다', 2200); return; }
      if (rg.joined && rg.act === 'meat') {
        showTitleBanner(C.tribesmanOf(state).name + '과 합류했다', '모닥불 곁에 사람이 하나 늘었다', '부족민 합류');
      } else toast('🧍 ' + rg.text, 2800);
      saveState(); renderHud();
    }
  }

  // v15(F-02): 필드에서 지방 미끼를 놓아 짐승을 유인 — 가까운 짐승이 «...»(간 보기) → «!»(먹으러 온다) → 먹이 앞에서 멈춤 → «기습»
  function placeBait() {
    if (battle.active) return false;
    if ((state.res.fat || 0) < 1) { toast('🧈 지방이 없다 — 육포를 말리면 지방이 나온다', 2400); return false; }
    var fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
    var bx = Math.max(-BOUND_R + 6, Math.min(BOUND_R - 6, player.x + fx * 0.9));
    var bz = Math.max(-BOUND_R + 6, Math.min(BOUND_R - 6, player.z + fz * 0.9));
    var cand = null, bd = 11;
    for (var i = 0; i < fieldMobs.length; i++) {
      var m = fieldMobs[i];
      if (!m.g.visible || m.state !== 'wander') continue;
      var d = Math.hypot(m.x - bx, m.z - bz);
      if (d < bd) { bd = d; cand = m; }
    }
    if (!cand) { toast('🧈 여기에는 미끼 냄새를 맡을 짐승이 없다 — 풀밭의 짐승 가까이에서 놓아 보자', 2200); return false; }
    var ub = C.useBait(state);
    if (!ub.ok) { toast('🧈 지방이 없다 — 육포를 말리면 지방이 나온다', 2400); return false; }
    cand.state = 'baited'; cand.baitPhase = 'check'; cand.checkT = 1.5 + Math.random() * 0.5; cand.baitT = 0;
    cand.tx = bx; cand.tz = bz; cand.fleeT = 0; cand.wait = 0.6;
    toast('🧈 미끼를 놓았다 — ' + (cand.kind === 'boar' ? '멧돼지' : '들토끼') + '가 냄새를 맡고 살핀다', 2300);
    saveState(); renderHud();
    return true;
  }

  var touchCtlEl = document.getElementById('touch-ctl');
  var joyEl = document.getElementById('joy-zone'), joyKnob = document.getElementById('joy-knob');
  var crouchBtn = document.getElementById('btn-crouch'), interactBtn = document.getElementById('btn-interact');
  var ctlShown = null, interactKey = '', campTagNear = false;
  // v15(F-03): 웅크리기 단일 버튼 3단계 — 서기(0) → 웅크리기(1) → 눕기/엎드리기(2) → 서기(0). 눕고 조이스틱으로 밀면 기어간다
  var POSTURE_LABEL = ['웅크리기', '눕기', '일어서기'];
  var POSTURE_ICO = ['🧎', '🛌', '🧍'];
  function updateCrouchUI() {
    if (!crouchBtn) return;
    var pp = player.posture || 0;
    crouchBtn.classList.toggle('on', pp > 0);
    crouchBtn.classList.toggle('prone', pp === 2);
    crouchBtn.setAttribute('aria-pressed', pp > 0 ? 'true' : 'false');
    crouchBtn.setAttribute('aria-label', pp === 0 ? '웅크리기' : (pp === 1 ? '눕기 — 엎드려 기어간다' : '일어서기'));
    crouchBtn.setAttribute('data-posture', String(pp));
    var ct = document.getElementById('crouch-txt');
    if (ct) ct.textContent = POSTURE_LABEL[pp] || '웅크리기';
    var ci = crouchBtn.querySelector('.c-ico');
    if (ci) ci.textContent = POSTURE_ICO[pp] || '🧎';
  }
  function setPosture(n, quiet) {
    n = ((n % 3) + 3) % 3;
    var was = player.posture || 0;
    player.posture = n;
    player.crouch = n > 0;           // 기존 규칙(적이 더디게 눈치챔·은신) 호환
    updateCrouchUI();
    if (battle.active && rt.phase === 'fight' && was !== n && !quiet) {
      rtToast(n > 0 ? '🤫 몸을 낮췄다 — 적이 더디게 눈치챈다' : '몸을 폈다 — 뛰면 적이 더 빨리 눈치챈다', '', 1200);
    }
  }
  function cyclePosture() {
    var n = (((player.posture || 0) + 1) % 3);
    setPosture(n, true);
    if (!battle.active) {
      if (n === 1) toast('🧎 몸을 낮췄다 — 조용히 다가가 미끼를 놓을 수 있다', 1300);
      else if (n === 2) toast('🛌 엎드렸다 — 조이스틱으로 앞으로 밀면 기어간다 · 미끼 놓기', 1500);
      else toast('🧍 일어섰다', 900);
    } else if (n === 1) rtToast('🧎 몸을 낮췄다', '', 700);
    else if (n === 2) rtToast('🛌 엎드렸다', '', 700);
    return n;
  }
  function setCrouch(on) { setPosture(on ? 1 : 0, true); }
  function updateControlsUI() {
    var show = controlsAllowed();
    if (ctlShown !== show) {
      ctlShown = show;
      if (touchCtlEl) touchCtlEl.classList.toggle('off', !show);
      if (!show && input.joy.active) joyReset();
      if (!show) { curNear = null; }
    }
    // v15: 오른쪽 엄지 반원(전투·스킬 구역)과 왼쪽 드로어 핸들은 필드에 있는 동안 계속 떠 있다
    var padReady = !!(state.opened && state.tribe && !opening.active && !(battle.active && rt.phase === 'over') && camMode !== 'opening');
    if (app.classList.contains('pad-ready') !== padReady) app.classList.toggle('pad-ready', padReady);
    var dh = document.getElementById('drawer-handle');
    if (dh) dh.classList.toggle('on', app.classList.contains('drawer-open'));
    var c = curNear;
    var key = c ? (c.kind + '|' + c.ico + '|' + c.label + '|' + (c.node ? c.node.id : '')) : '';
    if (key !== interactKey) {
      interactKey = key;
      if (c && interactBtn) {
        var ii = document.getElementById('interact-ico'), it = document.getElementById('interact-txt');
        if (ii) ii.textContent = c.ico;
        if (it) it.textContent = c.label;
        interactBtn.hidden = false;
      } else if (interactBtn) interactBtn.hidden = true;
    }
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var near = !!(c && c.kind === 'node' && c.node === n);
      if (n.near !== near) { n.near = near; n.tag.classList.toggle('near', near); }
    }
    var cn = !!(c && (c.kind === 'outpost' || c.kind === 'fireTravel'));
    if (cn !== campTagNear) { campTagNear = cn; if (campTag) campTag.classList.toggle('near', cn); }
  }

  // ── 왼쪽 조이스틱 (터치·마우스 드래그) ──
  var JOY_R = 36;   // 손잡이가 움직일 수 있는 반경(px)
  function joyUpdate(ev) {
    var r = joyEl.getBoundingClientRect();
    var dx = ev.clientX - (r.left + r.width / 2), dy = ev.clientY - (r.top + r.height / 2);
    var len = Math.sqrt(dx * dx + dy * dy);
    var mag = Math.min(1, len / JOY_R);
    if (len > JOY_R) { dx = dx / len * JOY_R; dy = dy / len * JOY_R; }
    joyKnob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
    input.joy.x = dx / JOY_R; input.joy.y = -dy / JOY_R; input.joy.mag = mag;
  }
  function joyReset() {
    input.joy.active = false; input.joy.id = null; input.joy.x = 0; input.joy.y = 0; input.joy.mag = 0;
    if (joyKnob) joyKnob.style.transform = 'translate(0px,0px)';
    if (joyEl) joyEl.classList.remove('active');
  }
  if (joyEl) {
    joyEl.addEventListener('pointerdown', function (ev) {
      if (!canFreeMove()) return;
      ev.preventDefault();
      input.joy.active = true; input.joy.id = ev.pointerId;
      joyEl.classList.add('active');
      try { joyEl.setPointerCapture(ev.pointerId); } catch (e) {}
      joyUpdate(ev);
    });
    joyEl.addEventListener('pointermove', function (ev) {
      if (!input.joy.active || input.joy.id !== ev.pointerId) return;
      ev.preventDefault();
      joyUpdate(ev);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) {
      joyEl.addEventListener(t, function (ev) { if (input.joy.id === ev.pointerId) joyReset(); });
    });
  }
  if (crouchBtn) crouchBtn.addEventListener('click', function () { if (controlsAllowed()) cyclePosture(); });
  if (interactBtn) interactBtn.addEventListener('click', function () { doInteract(); });

  // ── 키보드: WASD·방향키 이동 · Shift 달리기 · C 웅크리기 · E/Space 상호작용 ──
  var MOVE_KEYS = { w: 1, a: 1, s: 1, d: 1, arrowup: 1, arrowdown: 1, arrowleft: 1, arrowright: 1, shift: 1 };
  function keyName(ev) {
    if (ev.code === 'Space') return ' ';
    return (ev.key || '').toLowerCase();
  }
  window.addEventListener('keydown', function (ev) {
    var k = keyName(ev);
    // v8: 실시간 전투 키 — J/Space 공격 · K 강타 · L 돌진 · R 구르기 · F 방어(토글) · E 먹기
    if (battle.active && rt.phase === 'fight' && !ev.repeat) {
      var rk = (ev.key || '').toLowerCase();
      if (rk === 'j' || rk === ' ' || rk === 'enter') { tryBasicAttack(); if (rk === ' ') ev.preventDefault(); return; }
      if (rk === 'k') { tryHeavy(); return; }
      if (rk === 'l') { tryDash(); return; }
      if (rk === 'r') { tryRoll(); return; }
      if (rk === 'e') { doBattleEat(); return; }
    }
    if (MOVE_KEYS[k]) {
      if (controlsAllowed()) { input.keys[k] = true; if (k !== 'shift') ev.preventDefault(); }
      return;
    }
    // v8: 지도 줌 키 — +/− (0 = 기본 거리로)
    if (zoomAllowed() && (k === '+' || k === '=')) { setZoom(zoomTarget / 1.16); return; }
    if (zoomAllowed() && (k === '-' || k === '_')) { setZoom(zoomTarget * 1.16); return; }
    if (zoomAllowed() && k === '0') { setZoom(ZOOM_DEF); return; }
    if (k === 'c' || k === 'e' || k === ' ') {
      if (!controlsAllowed() || ev.repeat) return;
      var ae = document.activeElement;
      var onBtn = ae && ae !== document.body && (ae.tagName === 'BUTTON' || ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
      if (k === 'c') { cyclePosture(); return; }
      if (onBtn && k === ' ') return;   // 포커스된 버튼은 Space 로 누르게 둔다
      if (curNear) { doInteract(); ev.preventDefault(); }
    }
  });
  window.addEventListener('keyup', function (ev) {
    var k = keyName(ev);
    if (MOVE_KEYS[k]) input.keys[k] = false;
  });
  window.addEventListener('blur', function () { input.keys = {}; if (input.joy.active) joyReset(); });

  // ───────────────────────── 입력 ─────────────────────────
  var raycaster = new THREE.Raycaster();
  var ndc = new THREE.Vector2();
  var drag = { id: null, x: 0, y: 0, moved: 0, t0: 0 };
  function canvasTapAt(clientX, clientY) {
    if (battle.active || anyModalOpen()) return;
    var rect = canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    var targets = hitMeshes.concat(opening.active ? [burnHit] : []);
    var hits = raycaster.intersectObjects(targets, false);
    if (!hits.length) return;
    var obj = hits[0].object;
    var kind = obj.userData.kind;
    if (kind === 'node') {
      var n = obj.userData.node;
      if (!n.enabled) return;
      if (n.present) startGather(n);   // v15: 가까이 있을 때만 — 물체를 직접 탭해 바로 채집(별도 채집 버튼 없음)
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
  }
  // v7: 무대를 끌면(조이스틱·버튼 바깥) 카메라를 360° 돌리고, 짧게 누르면 기존처럼 탭 상호작용
  // v8: 두 손가락 핀치로 지도 줌 · PC 휠로 줌
  var canvasPtrs = {}, pinch = { active: false, d0: 0, z0: 1 };
  canvas.addEventListener('pointerdown', function (ev) {
    canvasPtrs[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
    var ids = Object.keys(canvasPtrs);
    if (ids.length === 2 && zoomAllowed()) {
      var pa = canvasPtrs[ids[0]], pb = canvasPtrs[ids[1]];
      pinch.active = true; pinch.d0 = Math.max(20, Math.hypot(pa.x - pb.x, pa.y - pb.y)); pinch.z0 = zoomTarget;
      drag.id = null; drag.moved = 0;
      return;
    }
    if (pinch.active || drag.id !== null) return;
    drag.id = ev.pointerId; drag.x = ev.clientX; drag.y = ev.clientY; drag.moved = 0; drag.t0 = performance.now();
  });
  canvas.addEventListener('pointermove', function (ev) {
    if (canvasPtrs[ev.pointerId]) { canvasPtrs[ev.pointerId].x = ev.clientX; canvasPtrs[ev.pointerId].y = ev.clientY; }
    if (pinch.active) {
      var pids = Object.keys(canvasPtrs);
      if (pids.length >= 2) {
        var pa = canvasPtrs[pids[0]], pb = canvasPtrs[pids[1]];
        var dd = Math.max(20, Math.hypot(pa.x - pb.x, pa.y - pb.y));
        setZoom(pinch.z0 * (pinch.d0 / dd));    // 손가락을 벌리면 가까이, 오므리면 멀리
      }
      return;
    }
    if (drag.id !== ev.pointerId) return;
    var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    drag.x = ev.clientX; drag.y = ev.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    if (drag.moved > 6 && camMode === 'follow' && controlsAllowed()) {
      var sens = ev.pointerType === 'mouse' ? 0.0062 : 0.0076;
      camYaw -= dx * sens;
      camPitch = Math.max(CAM_PITCH_MIN, Math.min(CAM_PITCH_MAX, camPitch + dy * sens * 0.8));
      rt.lastDrag = rt.clock;   // v9: 사용자가 직접 돌린 직후에는 전투 카메라 자동 정렬을 잠시 멈춘다
      rt.autoHold = 0;
    }
  });
  canvas.addEventListener('pointerup', function (ev) {
    delete canvasPtrs[ev.pointerId];
    if (pinch.active) {
      if (Object.keys(canvasPtrs).length < 2) { pinch.active = false; drag.id = null; }
      return;
    }
    if (drag.id !== ev.pointerId) return;
    drag.id = null;
    try { canvas.releasePointerCapture(ev.pointerId); } catch (e) {}
    if (drag.moved <= 6 && performance.now() - drag.t0 < 700) canvasTapAt(ev.clientX, ev.clientY);
  });
  canvas.addEventListener('pointercancel', function (ev) {
    delete canvasPtrs[ev.pointerId];
    if (pinch.active && Object.keys(canvasPtrs).length < 2) { pinch.active = false; drag.id = null; }
    if (drag.id === ev.pointerId) drag.id = null;
  });
  // v8: PC 마우스 휠 — 아래로 굴리면 조감(멀리), 위로 굴리면 당김(가까이)
  stageEl.addEventListener('wheel', function (ev) {
    if (!zoomAllowed()) return;
    ev.preventDefault();
    setZoom(zoomTarget * Math.exp(ev.deltaY * 0.0012));
  }, { passive: false });

  // v14: 전체화면 단추 — 한 번 탭으로 주소창을 숨기고 화면을 꽉 채운다(지원하지 않는 브라우저면 숨김)
  (function () {
    var fb = document.getElementById('btn-full');
    if (!fb) return;
    var canFs = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
    if (!canFs) { fb.hidden = true; return; }
    function fsOn() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
    function syncFs() {
      var on = fsOn();
      fb.textContent = on ? '⤡' : '⛶';
      fb.setAttribute('aria-label', on ? '전체화면 끄기' : '전체화면');
    }
    fb.addEventListener('click', function () {
      try {
        if (fsOn()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); }
        else {
          var el = document.documentElement;
          var p = (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
          if (p && p.then) p.then(function () { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape'); } catch (e) {} }).catch(function () {});
        }
      } catch (e) {}
      setTimeout(syncFs, 80);
    });
    document.addEventListener('fullscreenchange', function () { syncFs(); setTimeout(resize, 120); });
    document.addEventListener('webkitfullscreenchange', function () { syncFs(); setTimeout(resize, 120); });
    syncFs();
  })();
  // v14: 미니맵 — 연결형 맵(구역·강·캠프·필드 짐승·플레이어). 숫자·좌표 없음
  var mmEl = document.getElementById('minimap'), mmCtx = mmEl && mmEl.getContext ? mmEl.getContext('2d') : null;
  var MM_LAST = { drawn: 0, mobs: 0 };
  function drawMinimap() {
    if (!mmCtx) return;
    var S = mmEl.width, R = S / 2 - 3, sc = R / (BOUND_R + 1), cx = S / 2, cy = S / 2;
    mmCtx.clearRect(0, 0, S, S);
    mmCtx.save(); mmCtx.beginPath(); mmCtx.arc(cx, cy, R + 2, 0, 6.2832); mmCtx.clip();
    mmCtx.fillStyle = 'rgba(26,38,28,0.62)'; mmCtx.fillRect(0, 0, S, S);
    var zc = { camp: 'rgba(255,170,70,0.55)', grass: 'rgba(140,180,90,0.38)', forest: 'rgba(56,112,66,0.5)', rocky: 'rgba(160,146,124,0.42)', water: 'rgba(70,140,190,0.48)', hunt: 'rgba(200,120,80,0.36)' };
    ZONES.forEach(function (z) {
      mmCtx.beginPath(); mmCtx.fillStyle = zc[z.id] || 'rgba(120,120,120,0.3)';
      mmCtx.arc(cx + z.x * sc, cy + z.z * sc, Math.max(3, z.r * sc), 0, 6.2832); mmCtx.fill();
    });
    mmCtx.strokeStyle = 'rgba(120,180,228,0.85)'; mmCtx.lineWidth = Math.max(2, 2.2 * sc); mmCtx.beginPath();
    RIVER_PTS.forEach(function (p, i) { var X = cx + p[0] * sc, Y = cy + p[1] * sc; if (i === 0) mmCtx.moveTo(X, Y); else mmCtx.lineTo(X, Y); });
    mmCtx.stroke();
    mmCtx.fillStyle = '#ffb14a'; mmCtx.beginPath(); mmCtx.arc(cx + FIRE_POS.x * sc, cy + FIRE_POS.z * sc, 3.4, 0, 6.2832); mmCtx.fill();
    var mobs = 0;
    if (state.opened) {
      fieldMobs.forEach(function (m) {
        if (!m.g.visible) return; mobs++;
        mmCtx.fillStyle = (m.state === 'stunned' || m.state === 'baited') ? '#ffe066' : (m.kind === 'boar' ? '#d68c5a' : '#efe6cf');
        mmCtx.beginPath(); mmCtx.arc(cx + m.x * sc, cy + m.z * sc, m.kind === 'boar' ? 2.8 : 2.1, 0, 6.2832); mmCtx.fill();
      });
    }
    var px = cx + player.x * sc, py = cy + player.z * sc;
    mmCtx.fillStyle = '#ffffff'; mmCtx.beginPath(); mmCtx.arc(px, py, 3.4, 0, 6.2832); mmCtx.fill();
    mmCtx.strokeStyle = 'rgba(255,255,255,0.8)'; mmCtx.lineWidth = 1.5; mmCtx.beginPath(); mmCtx.moveTo(px, py);
    mmCtx.lineTo(px + Math.sin(player.yaw) * 7, py + Math.cos(player.yaw) * 7); mmCtx.stroke();
    mmCtx.restore();
    MM_LAST.drawn = (MM_LAST.drawn || 0) + 1; MM_LAST.mobs = mobs;
  }
  $('#btn-help').addEventListener('click', function () { if (!battle.active) openModal('#modal-help'); });
  $('#btn-reset').addEventListener('click', function () { if (!battle.active) openModal('#modal-reset'); });
  (function () {
    var sb = document.getElementById('btn-sound');
    if (!sb) return;
    updateSoundBtn();
    sb.addEventListener('click', function () {
      sfx.muted = !sfx.muted;
      store.set('tp.sfxMuted', sfx.muted ? '1' : '0');
      updateSoundBtn();
      if (!sfx.muted) { sfxUnlock(); sfxPlay('ready'); }
      toast(sfx.muted ? '🔇 소리를 꿻다' : '🔊 소리를 켰다', 1200);
    });
  })();
  // v11: 지역(기후) 단추 · 지역 카드 · 결과 화면의 다음 지역 열기
  (function () {
    var br = document.getElementById('btn-region');
    if (br) br.addEventListener('click', openRegionModal);
    [['#region-first', 'first'], ['#region-list', 'sheet']].forEach(function (pair) {
      var box = $(pair[0]); if (!box) return;
      box.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('button[data-region]') : null;
        if (!b) return;
        var id = b.getAttribute('data-region');
        if (pair[1] === 'first') { pickFirstRegion(id); return; }
        if (!state.tribe || !state.opened) { C.setClimate(state, id); applyClimateVisuals(true); buildRegionLists(); closeModal('#modal-region'); return; }
        switchClimate(id);
      });
    });
    var rbr = document.getElementById('rt-btn-region');
    if (rbr) rbr.addEventListener('click', function () { closeBattle(); openRegionModal(); });
  })();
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
  // 거점 이동 표지
  var campTagEl = document.getElementById('camp-tag');
  if (campTagEl) campTagEl.addEventListener('click', function () { campTravel(); });
  // v3: 종족 의복 · 확장 가방 · 전진 거점 제작
  $('#btn-clothing-now').addEventListener('click', doClothing);
  $('#btn-bigbag-now').addEventListener('click', doBigBag);
  $('#btn-outpost-now').addEventListener('click', doOutpost);
  $('#btn-craft').addEventListener('click', openCraft);
  $('#btn-craft-now').addEventListener('click', doCraft);
  $('#btn-repair-now').addEventListener('click', doRepair);
  $('#btn-spear-now').addEventListener('click', doSpear);
  $('#btn-polished-now').addEventListener('click', doPolished);
  $('#btn-grind-now').addEventListener('click', doGrind);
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
  // v8: 실시간 전투 조작 버튼 (3D 본선) — 공격·강타·돌진·방어(홀드/토글)·구르기·먹기·도망 · v13: 공격 길게 누르기 = 돌창 던지기
  (function () {
    var atk = $('#rt-attack'), holdAt = 0, sawPtr = false;
    atk.addEventListener('pointerdown', function () { sawPtr = true; holdAt = performance.now(); });
    atk.addEventListener('pointerup', function (e) {
      if (!holdAt) return; var held = performance.now() - holdAt; holdAt = 0;
      if (held >= 350 && battle.active && rt.phase === 'fight') {
        if (state.spear === 'ready') { if (tryThrow()) { e.preventDefault(); return; } }
        else rtToast('🗡️ 돌창이 없다 — 제작 → 무기·도구에서 돌창을 만들자', '', 1400);
      }
      tryBasicAttack();
    });
    atk.addEventListener('pointercancel', function () { holdAt = 0; });
    atk.addEventListener('click', function () { if (!sawPtr) tryBasicAttack(); sawPtr = false; });
  })();
  $('#rt-skill1').addEventListener('click', function () { tryHeavy(); });
  $('#rt-skill2').addEventListener('click', function () { tryDash(); });
  $('#rt-roll').addEventListener('click', function () { tryRoll(); });
  $('#rt-eat').addEventListener('click', doBattleEat);
  $('#rt-flee').addEventListener('click', doFlee);
  $('#rt-btn-close').addEventListener('click', closeBattle);
  // v15(F-04): 작은 무기 교체 아이콘 — 보유 시 창↔도끼 전환(없으면 안내만)
  (function () {
    var sw = $('#rt-swap');
    if (sw) sw.addEventListener('click', function () { swapWeapon(); });
  })();
  // 기존(2.5D 폴백 전용) 버튼 — 3D 에서는 숨겨져 있어 쓰이지 않는다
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
    store.remove(WEAPON_KEY);
    lastSaved = {};
    state = C.newState();
    try { C.syncClock(state, Date.now()); state.season = C.seasonForDate(C.climateOf(state), state.gameDay); } catch (e0) {}
    // v13: 부족민·첫 제작·온기 자세 초기화
    tribesman.climate = null; tribesman.x = TRIBESMAN_WAIT.x; tribesman.z = TRIBESMAN_WAIT.z; tribesman.approachT = 0;
    warmT = 0; warmPoseAmt = 0; firstCraft.t = 0; firstCraft.kind = null; firstCraft.label = '';
    applyTribeBody();
    try { applyClimateVisuals(true); } catch (e) {}
    gatherState = null; $('#gather').hidden = true; hideGatherPin();
    fireVis = 0; fireBurst = 0; burnAmt = 0;
    if (charAxe) charAxe.visible = false;
    syncCharWeapon();
    camMode = 'follow';                 // v7: 초기화 뒤 사람을 본 거점 도착 자리로
    placePlayerAtCamp('home', true);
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
      // v7: 3인칭 가까운 시점 — 카메라 뒤이거나 화면 밖으로 한참 벗어난 노드 말풍선은 숨긴다(가장자리에 몰리지 않게)
      var vx = n.anchor.x - camera.position.x, vz = n.anchor.z - camera.position.z;
      var fwd = (camCur.look.x - camCur.pos.x) * vx + (camCur.look.z - camCur.pos.z) * vz;
      // v11: 채집 아이콘은 캐릭터가 가까이 다가갔을 때만 — 평소엔 화면을 깔끔하게 비워 둔다
      var pdxN = n.pos.x - player.x, pdzN = n.pos.z - player.z;
      var proxN = (pdxN * pdxN + pdzN * pdzN) <= TAG_SHOW_R * TAG_SHOW_R;
      var farN = !proxN || (camMode === 'follow' && (fwd <= 0.05 || p.x < -10 || p.x > Wp + 10 || p.y < -60 || p.y > (stageEl.clientHeight || window.innerHeight) + 60 || (vx * vx + vz * vz) > 169));
      if (n.far !== farN) { n.far = farN; n.tag.classList.toggle('far', farN); }
      if (farN) continue;
      // v7: 아래쪽 조작 줄(조이스틱·웅크리기·상호작용 버튼)과 겹치지 않게 말풍선의 아래 한도를 비워 둔다
      var tx = Math.max(26, Math.min(Wp - 26, p.x));
      var pad = ctlShown ? (tx < 150 ? 142 : 88) : 4;
      var yMax = bandBottom - pad;
      items.push({ el: n.tag, x: tx, y: Math.max(minY, Math.min(yMax, p.y)), maxY: yMax });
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
      if (y > it.maxY) {
        y = it.y; var g2 = 0, up = true;
        while (up && g2++ < 10) {
          up = false;
          for (var q2 = 0; q2 < placed.length; q2++) {
            if (Math.abs(placed[q2].x - it.x) < 46 && Math.abs(placed[q2].y - y) < 46) { y = placed[q2].y - 46; up = true; }
          }
        }
      }
      it.y = Math.max(minY, Math.min(it.maxY, y));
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
        var campMaxY = bandBottom - (ctlShown ? 88 : 4);
        campTag.style.transform = 'translate(' + Math.max(44, Math.min(Wp - 44, pc.x)).toFixed(1) + 'px,' + Math.max(minY, Math.min(campMaxY, pc.y)).toFixed(1) + 'px) translate(-50%,-100%)';
        var ct = $('#camp-tag-text');
        if (ct) ct.textContent = atOutTag ? '본 거점으로' : '전진 거점';
        var ci = campTag.querySelector('.ci');
        if (ci) ci.textContent = atOutTag ? '🏕️' : '⛺';
      }
    }
    // v8: 실시간 전투 — 적 머리 위 예고·휘청·빈틈 표지
    var alertEl = document.getElementById('rt-alert');
    if (alertEl) {
      var aOn = battle.active && rt.phase === 'fight' && !!foe.alertText;
      if (!aOn) { if (!alertEl.classList.contains('off')) alertEl.classList.add('off'); }
      else {
        if (alertEl.classList.contains('off')) alertEl.classList.remove('off');
        var fdA = foeDef();
        var pa = projectToStage(new THREE.Vector3(foe.x, fdA.alertY, foe.z));
        var ax = Math.max(64, Math.min(Wp - 64, pa.x));
        var ay = Math.max(bandTop + 50, Math.min(bandBottom - 150, pa.y));
        alertEl.style.transform = 'translate(' + ax.toFixed(1) + 'px,' + ay.toFixed(1) + 'px) translate(-50%,-100%)';
      }
    }
    // v15: 필드 유인 큐(... 간 보기 / ! 먹으러 온다) — 짐승 머리 위
    for (var mi = 0; mi < fieldMobs.length; mi++) {
      var mm = fieldMobs[mi];
      if (!mm.cueEl) continue;
      if (!mm.g.visible || !mm.cue) { if (mm.cueEl.classList.contains('show')) mm.cueEl.className = 'mob-cue'; continue; }
      var headY = mm.kind === 'boar' ? 1.55 : 1.05;
      var pcu = projectToStage(new THREE.Vector3(mm.x, headY, mm.z));
      var cux = Math.max(24, Math.min(Wp - 24, pcu.x));
      var cuy = Math.max(bandTop + 40, Math.min(bandBottom - 30, pcu.y));
      mm.cueEl.style.transform = 'translate(' + cux.toFixed(1) + 'px,' + cuy.toFixed(1) + 'px) translate(-50%,-100%)';
    }
    // v15: 채집 진행 — 채집 중인 월드 물체 바로 위 얇은 게이지
    var gpin = document.getElementById('gather-pin');
    if (gpin) {
      if (gatherState && gatherState.node) {
        gpin.hidden = false;
        var gpv = projectToStage(new THREE.Vector3(gatherState.node.anchor.x, gatherState.node.anchor.y + 0.35, gatherState.node.anchor.z));
        var gpx = Math.max(44, Math.min(Wp - 44, gpv.x));
        var gpy = Math.max(bandTop + 24, Math.min(bandBottom - 36, gpv.y));
        gpin.style.transform = 'translate(' + gpx.toFixed(1) + 'px,' + gpy.toFixed(1) + 'px) translate(-50%,-100%)';
      } else if (!gpin.hidden) gpin.hidden = true;
    }
  }

  var lastT = performance.now(), fireUiAcc = 1, tmpV = new THREE.Vector3(), lastSeaKey = '';
  // v11: 계절이 바뀔 때 한 줄 안내(숫자 없음) → v14: 네 기후 모두 봄·여름·가을·겨울 + 기후다운 부제
  function seasonToastText() {
    var sea = C.seasonOf(state), cid = state.climate || 'meadow';
    var M = {
      meadow: { spring: '🌸 봄이 왔다 — 풀이 돋고 봄비가 온다', summer: '☀️ 여름이 왔다 — 해가 길고 풀이 무성하다', autumn: '🍂 가을이 왔다 — 풀이 마르고 불씨를 비축할 때다', winter: '❄️ 겨울이 온다 — 보관함에 장작과 육포를 채워 두자' },
      wetland: { spring: '🌱 습지의 봄이 왔다 — 물가에 새싹이 돋는다', summer: '🌧️ 장마가 시작됐다 — 물이 넘치고 모기가 몰린다', autumn: '🌤️ 건기가 시작됐다 — 물이 빠져 채집·탐험에 좋다', winter: '🌫️ 습한 겨울이 왔다 — 물은 빠지고 냉기가 스민다' },
      desert: { spring: '🌪️ 건조한 봄이 왔다 — 모래바람이 몰아친다', summer: '🔥 한여름이 길게 이어진다 — 낮은 폭염, 밤은 차다', autumn: '🌤️ 더위가 꺾인다 — 밤이 급히 차가워진다', winter: '🌤️ 선선한 건기가 왔다 — 낮은 온화하고 밤은 차갑다' },
      snow: { spring: '💧 해빙이 시작됐다 — 얼음 밑 물이 드러난다', summer: '☀️ 짧은 여름이 왔다 — 해가 길고 얼음이 녹는다', autumn: '🍂 서리가 내린다 — 첫눈이 멀지 않았다', winter: '❄️ 긴 겨울이 깊어진다 — 불씨와 체온을 챙기자' }
    };
    var g = M[cid] || M.meadow;
    return g[sea.id] || (sea.icon + ' ' + sea.name);
  }

  function tick(now) {
    if (dead3d) return;   // v5: WebGL 문맥 손실 → 2.5D 폴백으로 넘어갔으면 3D 루프를 멈춘다
    requestAnimationFrame(tick);
    var rawDt = (now - lastT) / 1000;
    var dt = Math.min(0.05, Math.max(0.001, rawDt));
    // v7: 카메라 보간만은 실제 경과 시간을 따른다 — 느린 기기(헤드리스 SwiftShader 2fps 등)에서도 카메라가 제때 자리를 잡는다
    var camDt = Math.min(0.4, Math.max(0.001, rawDt));
    lastT = now;
    var t = now / 1000;
    // v13 A3: 첫 제작 '발명' 연출 — 잠깐 1.2초만 게임 시간이 느려진다(카메라·로직은 그대로)
    if (firstCraft.t > 0) { firstCraft.t = Math.max(0, firstCraft.t - rawDt); dt *= 0.32; }
    // v8: 지도 줌 보간(부드럽게)
    zoomCur += (zoomTarget - zoomCur) * (1 - Math.exp(-camDt * 7));
    // v8: 조감 줌아웃에서는 먼 기슭 콘 실루엣을 서서히 감춘다(먼 지면·안개가 지평선을 잇는다)
    var hillOp = 1 - Math.max(0, Math.min(1, (zoomCur - 1.35) / 0.5));
    for (var hi = 0; hi < hillMeshes.length; hi++) {
      hillMeshes[hi].visible = hillOp > 0.02;
      if (hillOp > 0.02) hillMeshes[hi].material.opacity = hillOp;
    }

    // 1) 불씨는 언제나 줄어든다 (채집·전투·모달 중에도) + v2: 날씨·낮밤 순환
    if (state.opened) {
      var r = C.tickFire(state, dt);
      if (r.out) onFireOut();
    }
    var seasonBefore = state.season;
    var weatherBefore = state.weather;
    if (C.tickWeather(state, dt)) {
      saveState();
      if (state.season !== seasonBefore) toast(seasonToastText(), 2800);
      else toast(C.weatherOf(state).label + ' — ' + weatherHint(), 2200);
      // v13 A2: 비·눈보라로 바뀔 때 번짝임 → 1~2초 뒤 천둥 (소리의 속도)
      if (state.weather === 'rain' && weatherBefore !== 'rain' && (state.climate || 'meadow') !== 'desert' && state.opened) {
        flashScreen(); amb.flashCount++; amb.thunderIn = 0.9 + Math.random() * 1.0;
      }
    }
    var seaKeyNow = (state.climate || 'meadow') + ':' + (state.season || 'spring');
    if (seaKeyNow !== lastSeaKey) { lastSeaKey = seaKeyNow; applyVisualProfile(true); renderHud(); }
    fireUiAcc += dt;
    if (fireUiAcc >= 0.25) {
      fireUiAcc = 0;
      renderHud();   // 불씨 경고/다음 할 일 안내도 함께 갱신
      try { drawMinimap(); } catch (eMm) {}
    }

    // 1.5) v7: 자유 이동 · 근처 상호작용 · 따라가는 카메라
    if (playerCamp !== state.camp) placePlayerAtCamp(state.camp, camMode === 'follow');
    // 검수용 일시정지(스크린샷을 찍는 동안 실시간 전투가 흘러가 상태가 바뀌지 않도록) — 게임 조작과는 무관
    if (!rtPaused) {
      updatePlayer(dt);
      updateRtBattle(dt, now);   // v8: 실시간 전투 — 적 AI · 스킬 쿨타임 · 피격
      updateBurstPool(dustFx, dt); updateBurstPool(hitFx, dt); updateBurstPool(sparkFx, dt); updateBurstPool(critFx, dt);
      updateGhosts(dt);          // v9: 구르기 잔상 흐리기
    }
    curNear = computeNear();
    updateControlsUI();
    if (camMode === 'follow') { updateFollowGoal(); camGoal = followGoal; camRate = 7.5; }

    // 2) 카메라
    var ck = 1 - Math.exp(-camDt * camRate);
    camCur.pos.lerp(camGoal.pos, ck);
    camCur.look.lerp(camGoal.look, ck);
    camera.position.copy(camCur.pos);
    camera.lookAt(camCur.look);
    // v8: 가벼운 카메라 쉐이크(타격·피격)
    if (rt.shake > 0.002) {
      var sk = rt.shake * 0.17;
      camera.position.x += (Math.sin(now * 0.058) + Math.sin(now * 0.031 + 1.7)) * sk * 0.5;
      camera.position.y += Math.sin(now * 0.047 + 0.6) * sk * 0.6;
      camera.position.z += Math.cos(now * 0.053 + 2.1) * sk * 0.5;
    }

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
    // v6: 낮에는 모닥불 빛을 줄이고(lookFireK) 밤에만 주변을 따뜻하게 — 과노출 방지
    fireLight.intensity = (30 * k + 4 * k * flick) * burst * lookFireK;
    fireLight.position.set(Math.sin(t * 7) * 0.05, 0.85 + 0.05 * Math.sin(t * 11), 0.02 + Math.cos(t * 6) * 0.03);
    glowMat.opacity = k > 0.01 ? (0.14 + 0.46 * k) * (0.45 + 0.55 * lookFireK) : 0;
    glow.scale.setScalar((0.6 + 0.6 * k) * (1 + 0.03 * Math.sin(t * 5)));
    glow.visible = k > 0.01;
    coalsMat.color.setHex(k > 0.05 ? 0xff6a1f : 0x5a2a16);
    if (fireBurst > 0) fireBurst = Math.max(0, fireBurst - dt * 1.6);

    // v13: 젖음 — 비·눈보라에 불 온기 밖이면 젖고, 불 곁에서만 마른다. 그리고 온기 안에 3초 서 있으면 손을 모은다
    var srForWet = safeRadius();
    var dfw = Math.sqrt((player.x - FIRE_POS.x) * (player.x - FIRE_POS.x) + (player.z - FIRE_POS.z) * (player.z - FIRE_POS.z));
    if (!rtPaused) C.wetTick(state, dt, dfw <= srForWet);
    var nearWarm = state.opened && k > 0.1 && dfw <= srForWet + 0.15 && player.moveAmt < 0.05 && !battle.active && !gatherState && !state.crawling;
    warmT = nearWarm ? (warmT + dt) : Math.max(0, warmT - dt * 2);
    warmPoseAmt += ((warmT >= 3 ? 1 : 0) - warmPoseAmt) * (1 - Math.exp(-dt * 4));
    // v13 A1: 온기 반경 디스크 — safeRing 과 같은 반경으로 지면에 번지는 따뜻한 빛
    var srNow = safeRadius();
    warmDisc.visible = state.opened && k > 0.01;
    if (warmDisc.visible) {
      var wR = srNow * 1.1;
      warmDisc.scale.set(wR, wR, 1);
      warmDisc.material.opacity = (0.10 + 0.16 * k) * (0.5 + 0.5 * lookFireK) * (1 + 0.04 * Math.sin(t * 5.3));
    }
    warmInfo.radius = srNow; warmInfo.discR = srNow * 1.1; warmInfo.opacity = warmDisc.visible ? warmDisc.material.opacity : 0; warmInfo.pose = warmPoseAmt;
    // 환경광: 날씨(낮·해 질 녘·밤·비)와 불씨 세기에 따라 달라진다 (v4: 날씨별 조명 보간)
    // v8: 낮이 더 밝고 선명하게 — 불씨가 어느 정도만 유지되면 env 가 금방 1 에 닿는다(꺼지면 0.56)
    var env = state.opened ? (0.56 + 0.44 * Math.min(1, k * 1.7)) : 0.80;
    applyLook(dt, env);

    // v9: 불빛 평화 구역 경계 링 — 불이 타오를 때만 따뜻한 원으로 보이고, 약해질수록 원이 줄어든다
    safeRing.visible = state.opened && k > 0.02 && srNow > 0.3;
    if (safeRing.visible) {
      safeRing.position.set(FIRE_POS.x, 0.028, FIRE_POS.z);
      safeRing.scale.set(srNow, srNow, 1);
      safeRing.material.opacity = 0.14 + 0.28 * k;
    }
    // v9: 불이 약해지거나 꺼지면 들쉐부터 사냥터를 빠져나와 슬쓸 다가온다 (기본 전장 부대 연출)
    if (!rtPaused) updateCritters(dt, t);
    // v13: 부족민·밤 눈빛·앰비언트 소리
    if (!rtPaused) { updateTribesman(dt, t); updateNightEyes(t); updateFieldMobs(dt, t); }
    // v14: 상처 — 맞으면 곧 치명타(기운 회복·속도 둔화). 시간이 지나면 아문다
    if (!rtPaused && state.wound > 0) state.wound = Math.max(0, state.wound - dt * 0.04);
    updateAmbient(dt);

    // 불티 · 연기 (v5: 모닥불 위로 피어오르는 연기 추가)
    updateParticleSet(fireSparks, tmpV.set(FIRE_POS.x, 0.35, FIRE_POS.z), 1.7, t, dt, k, 0.55);
    updateParticleSet(fireSmoke, tmpV.set(FIRE_POS.x, 0.95, FIRE_POS.z), 3.4, t, dt, k * 0.9, 0.75);

    // 4) 타는 나무(첫 장면)
    burnAmt += (burnGoal - burnAmt) * (1 - Math.exp(-dt * 1.8));
    if (burnAmt > 0.02) {
      burnFlames.visible = true;
      for (var bi = 0; bi < burnFlameParts.length; bi++) {
        var fm = burnFlameParts[bi];
        var ph = fm.userData.ph;
        var sc = burnAmt * (1 + 0.16 * Math.sin(t * (8 + (bi % 3)) + ph) + 0.08 * Math.sin(t * 19 + ph * 2));
        var fw = fm.userData.w || 0.4, fh = fm.userData.h || 0.7;
        fm.scale.set(fw * sc * (0.92 + 0.08 * Math.sin(t * 11 + ph)), fh * sc, 1);
        fm.position.x = fm.userData.bx + Math.sin(t * 5 + ph) * 0.03;
        if (fm.material) fm.material.rotation = Math.sin(t * 2.4 + ph) * 0.16;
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
    // v7: 사람 자리는 자유 이동 좌표(player) — 거점 이동 때는 placePlayerAtCamp 가 도착 좌표로 옮긴다
    var atOutpost = state.camp === 'outpost';
    charGroup.position.x = player.x; charGroup.position.z = player.z;
    outpostGroup.visible = C.outpostBuilt(state);
    if (outpostGroup.visible) {
      var outK = state.opened ? (atOutpost ? Math.min(1, state.fire / D.fire.max) : Math.min(1, state.fire / D.fire.max) * 0.42) : 0;
      var flickO = 1 + 0.10 * Math.sin(t * 8.7) + 0.05 * Math.sin(t * 15.3 + 0.7);
      outpostFlame.visible = outK > 0.02;
      if (outpostFlame.visible) outpostFlame.scale.setScalar((0.55 + 0.7 * outK) * flickO);
    }
    if (state.crawling) {
      // v1: 탈진(기어가기) — 엎드린 낮은 자세
      charGroup.position.set(player.x, 0.18 + Math.sin(t * 3.6) * 0.025, player.z);
      charGroup.rotation.y = player.yaw;
      charGroup.rotation.x = 0;
      charGroup.rotation.z = -1.22 + Math.sin(t * 3.6) * 0.05;
      charGroup.scale.set(1.12, 1.12, 1.12);
      resetRigPose();
      charRig.armL.rotation.x = -0.95; charRig.armR.rotation.x = 0.55;
      charRig.legL.rotation.x = 0.15; charRig.legR.rotation.x = -0.15;
      charRig.kneeL.rotation.x = 0.25; charRig.kneeR.rotation.x = 0.25;
    } else {
      // v2: 다칠수록(지침→숨 참→위태로움) 자세가 굽고 내려앉는다
      // v5: 호흡 + 채집 동작(도끼질·움켜쥐기·쪼그리기) + 채집 대상을 바라보기
      // v7: 걷기(팔다리 흔들기·가벼운 바운스) / 달리기(큰 스윙·상체 숙임) / 웅크리기(낮고 느린 자세)
      // v9: 새 관절 리그(무릎·팔꿈치·몸통·머리)로 보폭·상체 비틀기·구르기·베기 궤적을 살린다
      var gn = gatherState ? gatherState.node : null;
      var gt = gn ? gn.type : '';
      var chopping = !!gn && (gt === 'tree' || gt === 'rock' || gt === 'farrock');
      var crouching = !!gn && !chopping;
      var breath = Math.sin(t * 1.9);
      var mv = gn ? 0 : player.moveAmt;          // 이동 0..1
      var rk = gn ? 0 : player.runAmt;           // 달리기 0..1
      var ckC = gn ? 0 : player.crouchAmt;       // 웅크림 0..1
      var prC = gn ? 0 : (player.proneAmt || 0);  // v15: 눕기(엎드리기) 0..1
      var swing = Math.sin(walkPhase);
      var legA = swing * (0.46 + 0.44 * rk) * mv;
      var armA = swing * (0.40 + 0.46 * rk) * mv;
      var bounce = Math.abs(Math.cos(walkPhase)) * (0.026 + 0.045 * rk) * mv;
      charGroup.position.set(player.x, breath * 0.012 - moodNow.hunch * 0.05 - (crouching ? 0.1 : 0) + bounce, player.z);
      charGroup.rotation.x = moodNow.hunch * 0.26 + (chopping ? 0.16 + Math.sin(now * 0.013) * 0.07 : 0) + (crouching ? 0.2 : 0)
        + ckC * 0.30 + rk * 0.17 * mv;
      charGroup.rotation.z = 0;
      charGroup.scale.y = 1.12 * (1 - moodNow.hunch * 0.05) * (1 + 0.014 * breath) * (crouching ? 0.93 : 1) * (1 - 0.20 * ckC);
      charGroup.scale.x = charGroup.scale.z = 1.12 * (1 + 0.01 * breath) * (1 + 0.03 * ckC);
      resetRigPose();
      // 팔다리(관절 피벗) — 걷기·달리기 스윙, 웅크리면 무릎을 굽히고 낮게 접는다
      var legLx = legA, legRx = -legA, armLx = -armA, armRx = armA;
      var kneeLx = Math.max(0, -swing) * (0.55 + 0.55 * rk) * mv + 0.06 * mv;
      var kneeRx = Math.max(0, swing) * (0.55 + 0.55 * rk) * mv + 0.06 * mv;
      var elbL = -0.18 - 0.28 * mv - 0.35 * rk * mv;
      var elbR = -0.22 - 0.30 * mv - 0.30 * rk * mv;
      if (chopping) { armLx = -0.25; armRx = 0; kneeLx = 0.15; kneeRx = 0.15; }
      if (crouching) { legLx = -0.62; legRx = -0.62; kneeLx = 1.05; kneeRx = 1.05; armLx = -0.55; armRx = -0.45; }
      if (ckC > 0.001) {
        legLx = legLx * (1 - 0.5 * ckC) - 0.62 * ckC; legRx = legRx * (1 - 0.5 * ckC) - 0.62 * ckC;
        kneeLx = kneeLx * (1 - 0.5 * ckC) + 0.95 * ckC; kneeRx = kneeRx * (1 - 0.5 * ckC) + 0.95 * ckC;
        armLx = armLx * (1 - 0.3 * ckC) - 0.25 * ckC; armRx = armRx * (1 - 0.3 * ckC) - 0.25 * ckC;
      }
      // v15(F-03): 눕기(엎드리기) — 낮게 엎드린 실루엣. 조이스틱을 밀면 팔을 번갈아 뻗으며 기어간다
      if (prC > 0.001) {
        var crawlPh = walkPhase, crawlMv = mv;
        charGroup.rotation.x = charGroup.rotation.x * (1 - prC) + (1.30 + 0.05 * Math.sin(crawlPh * 2) * crawlMv) * prC;
        charGroup.position.y += 0.17 * prC;
        charGroup.scale.y *= (1 - 0.06 * prC);
        var pLegL = -0.10 + Math.sin(crawlPh) * 0.34 * crawlMv, pLegR = -0.10 - Math.sin(crawlPh) * 0.34 * crawlMv;
        var pKneeL = 0.40 + 0.28 * crawlMv, pKneeR = 0.40 + 0.28 * crawlMv;
        var pArmL = -2.45 - Math.sin(crawlPh) * 0.55 * crawlMv, pArmR = -2.45 + Math.sin(crawlPh) * 0.55 * crawlMv;
        legLx = legLx * (1 - prC) + pLegL * prC; legRx = legRx * (1 - prC) + pLegR * prC;
        kneeLx = kneeLx * (1 - prC) + pKneeL * prC; kneeRx = kneeRx * (1 - prC) + pKneeR * prC;
        armLx = armLx * (1 - prC) + pArmL * prC; armRx = armRx * (1 - prC) + pArmR * prC;
        elbL = elbL * (1 - prC) + (-0.62) * prC; elbR = elbR * (1 - prC) + (-0.62) * prC;
      }
      charRig.legL.rotation.x = legLx; charRig.legR.rotation.x = legRx;
      charRig.kneeL.rotation.x = kneeLx; charRig.kneeR.rotation.x = kneeRx;
      charRig.armL.rotation.x = armLx; charRig.armR.rotation.x = armRx;
      charRig.elbowL.rotation.x = elbL; charRig.elbowR.rotation.x = elbR;
      charRig.torso.rotation.y = swing * 0.10 * mv;
      charRig.torso.rotation.x = 0.04 * mv + 0.05 * rk * mv;
      charRig.head.rotation.x = -0.05 * rk * mv;
      // v13 A1: 불 곁에 3초 서 있으면 손을 모으고 몸을 녹인다
      if (warmPoseAmt > 0.02 && !battle.active && !gn) {
        var wa = warmPoseAmt;
        charRig.armL.rotation.x = charRig.armL.rotation.x * (1 - wa) + (-0.72) * wa;
        charRig.armR.rotation.x = charRig.armR.rotation.x * (1 - wa) + (-0.72) * wa;
        charRig.elbowL.rotation.x = charRig.elbowL.rotation.x * (1 - wa) + (-1.45) * wa;
        charRig.elbowR.rotation.x = charRig.elbowR.rotation.x * (1 - wa) + (-1.45) * wa;
        charRig.torso.rotation.x += 0.08 * wa;
      }
      // v9: 실시간 전투 동작 — 구르기(중심축 공중제비)·공격(사선 베기/창 찌르기)·강타(내려찍기)·돌진·먹기 (v15: 필드 헛스윙·돌진도 같은 틀)
      if (battle.active || rt.action) {
        var ra = rt.action;
        if (rt.rollT > 0) {
          var rp2 = 1 - rt.rollT / (rt.rollDur || 0.42);
          var ang = rp2 * Math.PI * 2;
          var P = 0.62;
          charGroup.rotation.x = ang;
          charGroup.position.y = P * (1 - Math.cos(ang));
          charGroup.position.x -= Math.sin(player.yaw) * P * Math.sin(ang);
          charGroup.position.z -= Math.cos(player.yaw) * P * Math.sin(ang);
          charRig.legL.rotation.x = -1.25; charRig.kneeL.rotation.x = 1.75;
          charRig.legR.rotation.x = -1.05; charRig.kneeR.rotation.x = 1.85;
          charRig.armL.rotation.x = -1.35; charRig.elbowL.rotation.x = -1.55;
          charRig.armR.rotation.x = -1.15; charRig.elbowR.rotation.x = -1.45;
          charRig.torso.rotation.x = 0.36; charRig.head.rotation.x = 0.30;
          charGroup.scale.y = 1.12 * 0.93;
        } else if (ra && ra.type === 'heavy') {
          if (ra.t < RT_MOVES.heavy.windup) {
            var hp2 = Math.min(1, ra.t / RT_MOVES.heavy.windup);
            charRig.armR.rotation.x = -2.6 * hp2; charRig.armL.rotation.x = -2.3 * hp2;
            charRig.elbowR.rotation.x = -0.9 * hp2; charRig.elbowL.rotation.x = -0.8 * hp2;
            charRig.torso.rotation.x = -0.18 * hp2; charGroup.rotation.x += 0.06 * hp2;
            charRig.legR.rotation.x = 0.18 * hp2; charRig.kneeR.rotation.x = 0.22 * hp2;
          } else {
            var downK = Math.min(1, (ra.t - RT_MOVES.heavy.windup) / 0.12);
            charRig.armR.rotation.x = -2.6 + 3.9 * downK; charRig.armL.rotation.x = -2.3 + 3.2 * downK;
            charRig.elbowR.rotation.x = -0.9 + 0.8 * downK; charRig.elbowL.rotation.x = -0.8 + 0.8 * downK;
            charRig.torso.rotation.x = -0.18 + 0.62 * downK;
            charRig.legL.rotation.x = -0.35 * downK; charRig.kneeL.rotation.x = 0.55 * downK;
            charRig.legR.rotation.x = 0.25 * downK; charRig.kneeR.rotation.x = 0.35 * downK;
            charGroup.rotation.x += 0.06 + 0.30 * downK;
          }
        } else if (ra && ra.type === 'attack') {
          var ap = Math.min(1, ra.t / ra.dur);
          if (ra.spearThrust) {
            // v15(F-04): 돌창 찌르기 — 팔을 뒤로 당겼다가 곧게 내질러 창끝을 앞으로
            if (ap < 0.32) {
              var sw0 = ap / 0.32;
              charRig.armR.rotation.x = -0.55 - 0.55 * sw0; charRig.elbowR.rotation.x = -1.25 - 0.25 * sw0;
              charRig.armL.rotation.x = -0.75 - 0.35 * sw0; charRig.elbowL.rotation.x = -1.05;
              charRig.torso.rotation.y = -0.32 * sw0;
            } else {
              var sw1 = Math.min(1, (ap - 0.32) / 0.40);
              charRig.armR.rotation.x = -1.10 - 0.62 * sw1; charRig.elbowR.rotation.x = -1.50 + 1.42 * sw1;
              charRig.armL.rotation.x = -1.10 - 0.32 * sw1; charRig.elbowL.rotation.x = -1.05 + 0.55 * sw1;
              charRig.torso.rotation.y = -0.32 + 0.62 * sw1;
              charRig.torso.rotation.x = 0.14 * sw1;
            }
          } else if (ap < 0.37) {
            var w0 = ap / 0.37;
            charRig.armR.rotation.x = -1.75 - 0.5 * w0; charRig.armR.rotation.z = 0.14 + 0.55 * w0;
            charRig.elbowR.rotation.x = -0.85; charRig.torso.rotation.y = -0.38 * w0;
          } else {
            var w1 = Math.min(1, (ap - 0.37) / 0.52);
            charRig.armR.rotation.x = -2.25 + 2.75 * w1; charRig.armR.rotation.z = 0.69 - 1.05 * w1;
            charRig.elbowR.rotation.x = -0.85 + 0.75 * w1;
            charRig.torso.rotation.y = -0.38 + 0.85 * w1;
            charRig.armL.rotation.x = -0.35 * Math.sin(ap * Math.PI);
          }
        } else if (ra && ra.type === 'dash') {
          if (ra.spear) {
            // v15(F-05): 창을 앞으로 겨눈 채 돌진 — 두 팔을 앞으로 뻗어 창을 수평으로 내밀고 몸을 낮게
            charRig.armR.rotation.x = -1.38; charRig.armR.rotation.z = 0.04; charRig.elbowR.rotation.x = -0.12;
            charRig.armL.rotation.x = -1.18; charRig.elbowL.rotation.x = -0.72;
            charRig.torso.rotation.x = 0.16; charGroup.rotation.x += 0.36;
            charRig.legL.rotation.x = 0.55; charRig.legR.rotation.x = -0.62; charRig.kneeR.rotation.x = 0.95; charRig.kneeL.rotation.x = 0.35;
            charRig.head.rotation.x = -0.24;
          } else {
            charRig.armR.rotation.x = 0.95; charRig.armL.rotation.x = 0.7;
            charRig.elbowR.rotation.x = -0.5; charGroup.rotation.x += 0.42;
            charRig.legL.rotation.x = 0.5; charRig.legR.rotation.x = -0.55; charRig.kneeR.rotation.x = 0.9;
          }
        } else if (ra && ra.type === 'eat') {
          charRig.armR.rotation.x = -1.95; charRig.elbowR.rotation.x = -1.5;
          charRig.armL.rotation.x = -1.75; charRig.elbowL.rotation.x = -1.5;
          charRig.head.rotation.x = -0.22;
        }
      }
      var wantYaw = gn ? Math.atan2(gn.pos.x - player.x, gn.pos.z - player.z) : player.yaw;
      var dyaw = wantYaw - charGroup.rotation.y;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      charGroup.rotation.y += dyaw * (1 - Math.exp(-dt * (gn ? 8 : 12)));
      if (charFx.hit > 0) {
        charGroup.rotation.z = Math.sin(t * 50) * 0.08 * charFx.hit;
        charFx.hit = Math.max(0, charFx.hit - dt * 2.5);
      } else charGroup.rotation.z = Math.sin(t * 2.0) * 0.035 * moodNow.hunch + Math.sin(walkPhase) * 0.03 * mv;
      if (charAxe && charAxe.visible) {
        var sw = chopping ? (0.55 + Math.sin(now * 0.013) * 0.95) : 0;
        charAxe.rotation.z += (-0.5 + sw - charAxe.rotation.z) * (1 - Math.exp(-dt * 14));
        charAxe.rotation.x = chopping ? Math.sin(now * 0.013) * 0.25 : 0;
      }
      // v15: 돌창 자세 — 들고 있을 땐 비스듬히, 찌르기·돌진 땐 앞으로 곧게 겨눈다
      if (charSpear && charSpear.visible) {
        var tsx = 0.14, tsz = -0.06;
        if (rt.action && rt.action.type === 'dash' && rt.action.spear) { tsx = -0.34; tsz = -0.02; }
        else if (rt.action && rt.action.type === 'attack' && rt.action.spearThrust) {
          var tsp = Math.min(1, rt.action.t / rt.action.dur);
          tsx = tsp < 0.32 ? -0.55 : -1.52; tsz = 0;
        } else if (rt.rollT > 0) { tsx = 0.30; tsz = -0.25; }
        charSpear.rotation.x += (tsx - charSpear.rotation.x) * (1 - Math.exp(-dt * 16));
        charSpear.rotation.z += (tsz - charSpear.rotation.z) * (1 - Math.exp(-dt * 16));
      }
    }
    if (charDecal) {
      charDecal.position.x = player.x; charDecal.position.z = player.z;
      charDecal.material.opacity = state.crawling ? 0.28 : 0.55;
    }
    if (outpostDecal) outpostDecal.visible = outpostGroup.visible;

    updateFxVisuals(t);

    if (rabbit.visible) {
      // v8: 실시간 전투 — 적 상태(spawn·chase·windup 예고·strike·recover·stagger·dead·flee)별 몸짓
      var fdef = foeDef();
      var rbase = fdef.scale;
      if (foe.state === 'dead' || foe.state === 'flee') {
        var kd2 = Math.min(1, foe.t / 0.85);
        rabbit.scale.setScalar(rbase * Math.max(0.02, 1 - kd2));
        rabbit.position.set(foe.x, kd2 * 0.5, foe.z);
        rabbit.rotation.set(-kd2 * 1.0, foe.yaw, Math.sin(t * 14) * 0.15 * (1 - kd2));
        if (kd2 >= 1) rabbit.visible = false;
      } else {
        var st = foe.state;
        var hop = (st === 'windup' || st === 'stagger' || st === 'recover') ? 0 : Math.abs(Math.sin(t * (st === 'strike' ? 16 : 6.2) + foe.seq));
        var sy = 1, sxz = 1;
        if (st === 'spawn') { var sp2 = Math.min(1, foe.t / (foe.dur || 0.42)); sy = sxz = 0.35 + 0.65 * sp2; hop = 0; }
        if (st === 'windup') { var wp = Math.min(1, foe.t / (foe.dur || 0.6)); sy = 1 - 0.17 * wp; sxz = 1 + 0.11 * wp; }
        if (st === 'stagger') { sy = 0.9; sxz = 1.07; }
        if (st === 'recover') { sy = 0.96 + 0.04 * Math.sin(t * 18); sxz = 1.02; }
        var bounceH = hop * (st === 'strike' ? 0.24 : 0.075);
        rabbit.position.set(foe.x, bounceH, foe.z);
        var lean = (st === 'strike') ? 0.44 : (st === 'windup' ? 0.10 + 0.2 * Math.min(1, foe.t / (foe.dur || 0.6)) : 0);
        var jit = (st === 'windup') ? Math.sin(t * 48) * 0.02 * Math.min(1, foe.t / (foe.dur || 0.6)) : 0;
        var hf = foe.hitFlash;
        rabbit.rotation.set(lean + (hf > 0 ? Math.sin(t * 60) * 0.22 * hf : 0), foe.yaw, (st === 'stagger' ? Math.sin(t * 9) * 0.28 : 0) + jit);
        rabbit.scale.set(rbase * sxz * (1 + 0.04 * hf), rbase * sy * (1 - 0.04 * hop + 0.02 * Math.sin(t * 2.1)), rbase * sxz * (1 + 0.04 * hf));
        for (var ei = 0; ei < rabbitEars.length; ei++) {
          var earM = rabbitEars[ei];
          var earFlat = (st === 'windup') ? (foe.atkKind === 'charge' ? 0.95 : 0.55) * Math.min(1, foe.t / (foe.dur || 0.6)) : 0;
          earM.rotation.x = earM.userData.baseRx + Math.sin(t * 3.3 + ei * 1.7) * 0.07 + hop * 0.06 + earFlat;
        }
        // v9: 들짐승 관절 — 웅크림·도약·돌진·휘청에 따라 뒷다리·앞발·머리·귀가 따로 논다
        if (rabbitRig.legL) {
          var wkp = (st === 'windup') ? Math.min(1, foe.t / (foe.dur || 0.6)) : 0;
          var hopPh = Math.sin(t * (st === 'strike' ? 20 : 9.5) + foe.seq);
          var legSw = hop * 0.55 * hopPh;
          rabbitRig.legL.rotation.x = (st === 'windup') ? -0.42 * wkp : ((st === 'stagger') ? -0.30 : legSw);
          rabbitRig.legR.rotation.x = (st === 'windup') ? -0.42 * wkp : ((st === 'stagger') ? -0.30 : -legSw);
          rabbitRig.foreL.rotation.x = (st === 'windup') ? 0.25 * wkp : ((st === 'strike') ? -0.75 : -legSw * 0.7);
          rabbitRig.foreR.rotation.x = (st === 'windup') ? 0.25 * wkp : ((st === 'strike') ? 0.45 : legSw * 0.7);
          rabbitRig.head.rotation.x = (st === 'windup') ? 0.30 * wkp : ((st === 'strike') ? -0.22 : Math.sin(t * 2.4 + foe.seq) * 0.045);
          rabbitRig.body.position.y = (st === 'windup') ? -0.02 * wkp : hop * 0.02;
        }
      }
      // 예고 붉은 빛 · 피격 흰 번쩍임 (재질 emissive)
      var mm2 = rabbit.userData.mats;
      if (mm2) {
        var hf2 = foe.hitFlash, gl = foe.glow;
        if (hf2 > 0.02) {
          mm2.fur.emissive.setHex(0xffe8d0); mm2.light.emissive.setHex(0xffe8d0); mm2.pink.emissive.setHex(0xffc0a0);
          mm2.fur.emissiveIntensity = hf2 * 0.6; mm2.light.emissiveIntensity = hf2 * 0.6; mm2.pink.emissiveIntensity = hf2 * 0.5;
        } else if (gl > 0.02) {
          mm2.fur.emissive.setHex(0xff2a12); mm2.light.emissive.setHex(0xff3a18); mm2.pink.emissive.setHex(0xff2a12);
          mm2.fur.emissiveIntensity = gl * 0.8; mm2.light.emissiveIntensity = gl * 0.7; mm2.pink.emissiveIntensity = gl * 0.8;
        } else if (mm2.fur.emissiveIntensity !== 0) {
          mm2.fur.emissiveIntensity = 0; mm2.light.emissiveIntensity = 0; mm2.pink.emissiveIntensity = 0;
        }
      }
      // 예고 바닥 고리
      var showRing = battle.active && foe.state === 'windup';
      foeRing.visible = showRing;
      if (showRing) {
        var rp3 = Math.min(1, foe.t / (foe.dur || 0.6));
        foeRing.position.set(foe.x, 0.032, foe.z);
        var rs = (foe.kind === 'boar' ? 1.4 : 1.0) * (0.72 + 0.4 * rp3);
        foeRing.scale.set(rs, rs, 1);
        foeRing.material.opacity = 0.32 + 0.42 * Math.abs(Math.sin(t * 9));
        foeRing.material.color.setHex(foe.atkKind === 'charge' ? 0xff4a22 : 0xffa24a);
      }
    } else { foeRing.visible = false; }
    if (rabbitDecal) {
      if (rabbitDecal.visible !== rabbit.visible) rabbitDecal.visible = rabbit.visible;
      if (rabbit.visible && battle.active) {
        var rsc = foe.kind === 'boar' ? 0.95 : 0.62;
        var dk2 = (foe.state === 'dead' || foe.state === 'flee') ? Math.max(0, 1 - Math.min(1, foe.t / 0.85)) : 1;
        rabbitDecal.scale.set(rsc, rsc, 1);
        rabbitDecal.position.x = foe.x; rabbitDecal.position.z = foe.z;
        rabbitDecal.material.opacity = 0.5 * dk2;
      }
    }
    // v5: 바람에 살랑이는 풀 (약 30fps로 충분)
    if (grassInst && t - lastGrassSway > 0.03) { lastGrassSway = t; swayGrass(t); }
    // v6: 샘물 잔물결·물빛을 시간에 따라 흐르게
    if (springWaterMat) {
      if (springWaterMat.normalMap) { springWaterMat.normalMap.offset.x = (t * 0.028) % 1; springWaterMat.normalMap.offset.y = (t * 0.019) % 1; }
      if (springWaterMat.map) { springWaterMat.map.offset.x = (-t * 0.012) % 1; springWaterMat.map.offset.y = (t * 0.009) % 1; }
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
      var windK = (n.type === 'tree' || n.type === 'berrybush' || n.type === 'fiber') ? 1 : 0;
      n.group.rotation.z = shaking ? Math.sin(now * 0.045) * 0.055 : Math.sin(t * 1.15 + i * 1.7) * 0.014 * windK;
      n.group.rotation.x = shaking ? Math.sin(now * 0.036 + 1) * 0.03 : Math.sin(t * 0.93 + i * 2.3) * 0.008 * windK;
      var dcl = nodeDecals[i];
      if (dcl) {
        var dv = n.vis > 0.02;
        if (dcl.mesh.visible !== dv) dcl.mesh.visible = dv;
        if (dv) dcl.mesh.material.opacity = 0.5 * n.vis;
      }
      var avail = n.enabled && n.present;
      if (n.tagOff !== !avail) { n.tagOff = !avail; n.tag.classList.toggle('off', !avail); }
    }

    // 7) 채집 게이지 — v15: 반경 밖으로 멀어지면 자동 취소, 물체 위 얇은 게이지로 표시
    if (gatherState) {
      var gdx2 = gatherState.node.pos.x - player.x, gdz2 = gatherState.node.pos.z - player.z;
      if (Math.hypot(gdx2, gdz2) > GATHER_R + 0.35) {
        cancelGatherNote();
      } else {
        var gp = Math.min(1, (now - gatherState.t0) / gatherState.dur);
        $('#gather-fill').style.width = (gp * 100).toFixed(1) + '%';
        var gpf2 = document.getElementById('gather-pin-fill'); if (gpf2) gpf2.style.width = (gp * 100).toFixed(1) + '%';
        if (gp >= 1) completeGather();
      }
    }

    updateTagPositions();
    renderer.render(scene, camera);
  }

  // ───────────────────────── 시작 ─────────────────────────
  // v8: 3D 본선 표시 · 상단 HUD 슬림 모드(기본 접힘, ▾ 단추로 펼치기)
  app.classList.add('rt');
  var hudToggle = document.getElementById('btn-hud-toggle');
  function setHudCompact(on) {
    app.classList.toggle('hud-compact', !!on);
    if (hudToggle) {
      hudToggle.textContent = on ? '▾' : '▴';
      hudToggle.setAttribute('aria-expanded', on ? 'false' : 'true');
      hudToggle.setAttribute('aria-label', on ? '상단 정보 펼치기' : '상단 정보 접기');
    }
    try { resize(); } catch (e) {}
  }
  if (hudToggle) hudToggle.addEventListener('click', function () { setHudCompact(!app.classList.contains('hud-compact')); });
  setHudCompact(true);

  // ───────── v10: 가로모드 보조 단추(사냥·제작) · 세로 회전 안내 오버레이 ─────────
  var rotateGuardEl = document.getElementById('rotate-guard');
  var portraitOk = store.get('tp.portraitOk') === '1';
  function updateRotateGuard() {
    if (!rotateGuardEl) return;
    var w = window.innerWidth, h = window.innerHeight;
    var show = (h > w) && w <= 540 && !portraitOk && app.classList.contains('rt');   // 3D 가로모드 화면의 폰 세로에서만 — 2.5D 폴백·가로·넓은 화면은 그대로
    rotateGuardEl.classList.toggle('show', show);
    if (rotateGuardEl.hidden === show) rotateGuardEl.hidden = !show;
  }
  var rgContinue = document.getElementById('btn-portrait-continue');
  if (rgContinue) rgContinue.addEventListener('click', function () {
    portraitOk = true; store.set('tp.portraitOk', '1'); updateRotateGuard();
  });
  // v15(F-01): 왼쪽 슬라이드 드로어 핸들 — 탭 또는 왼쪽 가장자리에서 오른쪽으로 스와이프하면 열린다(조이스틱 영역과 분리)
  (function () {
    function bindOpen(el) {
      if (!el) return;
      var sx = 0, sy = 0, sw = null;
      el.addEventListener('pointerdown', function (ev) { sx = ev.clientX; sy = ev.clientY; sw = ev.pointerId; try { el.setPointerCapture(ev.pointerId); } catch (e) {} });
      el.addEventListener('pointermove', function (ev) {
        if (sw !== ev.pointerId) return;
        if (ev.clientX - sx > 26 && Math.abs(ev.clientY - sy) < 46) { sw = null; if (!battle.active) openCraft(); }
      });
      el.addEventListener('pointerup', function (ev) {
        if (sw !== ev.pointerId) return; sw = null;
        if (ev.clientX - sx <= 14 && Math.abs(ev.clientY - sy) <= 16 && !battle.active) openCraft();
      });
      el.addEventListener('pointercancel', function () { sw = null; });
    }
    bindOpen(document.getElementById('drawer-handle'));
    bindOpen(document.getElementById('drawer-edge'));
  })();
  window.addEventListener('orientationchange', function () { setTimeout(function () { try { resize(); } catch (e) {} }, 80); });
  updateRotateGuard();
  if (charAxe) charAxe.visible = state.axeEquipped;
  syncCharWeapon();
  placePlayerAtCamp(state.camp, true);   // v7: 도착 좌표·3인칭 카메라 초기 자세
  if (!state.tribe) {
    // v3: 첫 실행 — 종족을 고르면 거점이 열린다 (고르기 전까지는 첫 장면을 시작하지 않는다)
    burnTree.visible = true; burnFlames.visible = false; burnGoal = 0; burnAmt = 0;
    opening.phase = 'none'; opening.active = false;
    showTribeSelect();
  } else if (state.opened) {
    camMode = 'follow'; camRate = 4;
    camGoal = followGoal; camCur.pos.copy(followGoal.pos); camCur.look.copy(followGoal.look);
    fireVis = Math.min(1, state.fire / D.fire.max);
    burnTree.visible = true; burnFlames.visible = false; burnGoal = 0; burnAmt = 0;
    opening.phase = 'done'; opening.active = false;
    app.classList.remove('opening');
  } else {
    burnTree.visible = true;
    beginOpening();
  }
  renderHud();
  startAssetLoad();
  requestAnimationFrame(tick);

  // 테스트용 손잡이 (화면에는 보이지 않음)
  window.__TP = {
    renderer: '3d',
    info: function () { return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures }; },
    snapView: function () {
      zoomCur = zoomTarget;
      applyLook(0, 1);
      if (camMode === 'follow') { updateFollowGoal(); camGoal = followGoal; }
      camCur.pos.copy(camGoal.pos); camCur.look.copy(camGoal.look);
      camera.position.copy(camCur.pos); camera.lookAt(camCur.look);
    },
    // v6 검수용: 카메라를 지정 자세로 바로 옮긴다(근접 촬영) — 게임 로직·화면에는 영향 없음 (v7: camMode='free' 로 따라가기 카메라를 잠시 끈다)
    aim: function (px, py, pz, lx, ly, lz, fov) {
      camMode = 'free';
      camGoal = { pos: new THREE.Vector3(px, py, pz), look: new THREE.Vector3(lx, ly, lz) };
      camCur.pos.set(px, py, pz); camCur.look.set(lx, ly, lz);
      if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    },
    follow: function () { camMode = 'follow'; },
    getState: function () { return state; },
    nodes: nodes, startGather: startGather, startHunt: startHunt, act: act,
    camera: camera, scene: scene, openFireModal: openFireModal, openCraft: openCraft,
    fireHit: fireHit, burnHit: burnHit,
    openEncounter: openEncounter, doPlayDead: doPlayDead, doEncounterEat: doEncounterEat,
    doEat: doEat, doBattleEat: doBattleEat, doJerky: doJerky, doRelight: doRelight,
    doAddWood: doAddWood, renderHud: renderHud, saveState: saveState,
    showCraftTab: showCraftTab, doRepair: doRepair, doDrywood: doDrywood, doResin: doResin,
    doStashPut: doStashPut, doStashTake: doStashTake,
    setWeather: function (id) { var ok = C.setWeather(state, id); renderHud(); saveState(); return ok; },
    getMood: function () { return C.hpMood(state.hp, C.maxHpOf(state)); },
    getBattle: function () { return battle; }, getGather: function () { return gatherState; },
    cancelGather: function () { if (gatherState) { gatherState = null; var ge = document.getElementById('gather'); if (ge) ge.hidden = true; hideGatherPin(); } return true; },
    // v3
    chooseTribe: chooseTribe, showTribeSelect: showTribeSelect,
    campTravel: campTravel, doClothing: doClothing, doBigBag: doBigBag, doOutpost: doOutpost,
    outpostHit: outpostHit, outpostGroup: outpostGroup, charGroup: charGroup,
    // v5 (검수용)
    assets: function () { return { ready: assetsState.ready, done: assetsState.done, total: assetsState.total, models: assetsState.models, tex: assetsState.tex, failed: assetsState.failed.slice(), loaded: Object.keys(MODELS) }; },
    models: MODELS, pbr: PBR, nodeDecals: nodeDecals, decorProps: decorProps,
    grassInst: function () { return grassInst; },
    // v6 (검수용)
    v6: function () {
      var mats = [];
      Object.keys(_matCache).forEach(function (k) {
        var m = _matCache[k];
        mats.push({ key: k, kind: m.userData && m.userData.kind, map: !!m.map, normal: !!m.normalMap, rough: !!m.roughnessMap, flat: !!m.flatShading });
      });
      return {
        mats: mats, colormap: Object.keys(COLORMAP_MATS), water: !!springWaterMat,
        waterNormal: !!(springWaterMat && springWaterMat.normalMap), env: !!WATER_ENV,
        rim: rim.intensity, fireK: lookFireK, texsets: Object.keys(NAT_TEXSETS)
      };
    },
    // v7 (검수용 — 읽기 전용)
    playerInfo: function () {
      return {
        x: player.x, z: player.z, yaw: player.yaw, speed: player.speed, moving: player.moveAmt, running: player.runAmt,
        crouch: player.crouch, crouchAmt: player.crouchAmt, camp: playerCamp,
        charX: charGroup.position.x, charZ: charGroup.position.z, charRotY: charGroup.rotation.y, charScaleY: charGroup.scale.y,
        charRotX: charGroup.rotation.x, legL: charRig.legL.rotation.x, armR: charRig.armR.rotation.x
      };
    },
    camInfo: function () {
      var dxp = camera.position.x - player.x, dzp = camera.position.z - player.z;
      return {
        mode: camMode, yaw: camYaw, pitch: camPitch,
        pos: camera.position.toArray(), look: camCur.look.toArray(), goal: camGoal.pos.toArray(),
        distH: Math.sqrt(dxp * dxp + dzp * dzp), height: camera.position.y, aspect: camera.aspect,
        zoom: zoomCur, zoomTarget: zoomTarget
      };
    },
    near: function () { return curNear ? { kind: curNear.kind, label: curNear.label, ico: curNear.ico, node: curNear.node ? curNear.node.id : null } : null; },
    interact: doInteract, setCrouch: setCrouch,
    colliders: colliders,
    v7: function () { return { camMode: camMode, colliders: colliders.length, player: { x: player.x, z: player.z, yaw: player.yaw, crouch: player.crouch, speed: player.speed }, camYaw: camYaw, camPitch: camPitch }; },
    // v8 (검수용 — 읽기 전용 + 최소 헬퍼)
    v8: function () {
      return {
        zoomCur: zoomCur, zoomTarget: zoomTarget, zoomMin: ZOOM_MIN, zoomMax: ZOOM_MAX,
        hudCompact: app.classList.contains('hud-compact'),
        weather: state.weather,
        look: { hemiI: lookHemiI, keyI: lookKeyI, exp: lookExp, fogNear: lookFogNear, fogFar: lookFogFar },
        skills: RT_SKILLS.map(function (s) { return { id: s.id, name: s.name, ico: s.ico }; }),
        evade: { tribe: state.tribe || null, name: tribeEvade().name, tune: evadeTune() }
      };
    },
    setZoom: function (k, snap) {
      setZoom(k, snap);
      if (camMode === 'follow') { updateFollowGoal(); camGoal = followGoal; camCur.pos.copy(followGoal.pos); camCur.look.copy(followGoal.look); camera.position.copy(camCur.pos); camera.lookAt(camCur.look); }
      return { cur: zoomCur, target: zoomTarget };
    },
    setHudCompact: function (on) { setHudCompact(on); return app.classList.contains('hud-compact'); },
    setCamYaw: function (y) {
      camYaw = y;
      rt.autoHold = 6;   // v9: 검수용으로 직접 돌린 시점은 잠시 자동 정렬하지 않는다
      if (camMode === 'follow') { updateFollowGoal(); camGoal = followGoal; camCur.pos.copy(followGoal.pos); camCur.look.copy(followGoal.look); camera.position.copy(camCur.pos); camera.lookAt(camCur.look); }
      return camYaw;
    },
    rtInfo: function () {
      var toastEl = document.getElementById('rt-toast'), resEl = document.getElementById('rt-result');
      return {
        phase: rt.phase, over: rt.over, guard: rt.guard, lock: rt.lock, invuln: rt.invuln,
        atkCd: rt.atkCd, cd: { s1: rt.cdS1, s2: rt.cdS2, roll: rt.cdRoll, flee: rt.cdFlee },
        cdsMax: { s1: RT_MOVES.heavy.cd, s2: RT_MOVES.dash.cd, roll: evadeTune().cd },
        rollCharges: rt.rollCharges, rollMax: evadeTune().charges,
        action: rt.action ? rt.action.type : null, stamina: state.stamina,
        foe: { kind: foe.kind, state: foe.state, x: foe.x, z: foe.z, yaw: foe.yaw, t: foe.t, dur: foe.dur, atkKind: foe.atkKind,
               glow: foe.glow, alert: foe.alertText, hp: battle.b ? battle.b.enemy.hp : null, maxHp: battle.b ? battle.b.enemy.maxHp : null },
        player: { hp: battle.b ? battle.b.player.hp : state.hp, x: player.x, z: player.z, yaw: player.yaw },
        toast: toastEl ? toastEl.textContent : '', resultShown: !!(resEl && !resEl.hidden)
      };
    },
    rt: { attack: tryBasicAttack, heavy: tryHeavy, dash: tryDash, roll: tryRoll, guard: setGuard, flee: doFlee, eat: doBattleEat, throwSpear: tryThrow, clearCds: function () { rt.cdS1 = 0; rt.cdS2 = 0; rt.cdRoll = 0; rt.cdFlee = 0; rt.atkCd = 0; rt.lock = 0; updateRtPads(); } },
    setRtPaused: function (on) { rtPaused = !!on; return rtPaused; },
    syncFx: function () { updateFxVisuals(performance.now() / 1000); return true; },
    // v9: 검수용 — 전투 카메라를 측면 3/4 구도로 즉시 정렬(실제 게임에서는 updateRtBattle 이 서서히 맞춘다)
    alignBattleCam: function () {
      var adx = player.x - foe.x, adz = player.z - foe.z;
      if (adx * adx + adz * adz > 0.01) { camYaw = Math.atan2(adx, adz) + 0.42; rt.autoHold = 3; rt.lastDrag = rt.clock; }
      if (camMode === 'follow') { updateFollowGoal(); camGoal = followGoal; camCur.pos.copy(followGoal.pos); camCur.look.copy(followGoal.look); camera.position.copy(camCur.pos); camera.lookAt(camCur.look); }
      return camYaw;
    },
    // 검수용: 느린 헤드리스(SwiftShader ~2fps)에서도 전투 시뮬레이션을 빠르게 진행한다(고정 1/60초 스텝)
    rtStep: function (sec) {
      var step = 1 / 60, n = Math.max(1, Math.round((sec || step) / step));
      for (var i = 0; i < n; i++) {
        updatePlayer(step);
        updateRtBattle(step, performance.now() + i * 16.7);
      }
      return { phase: rt.phase, foe: foe.state, hp: battle.b ? battle.b.enemy.hp : null };
    },
    // v9 (검수용 — 읽기 전용 + 최소 헬퍼)
    v9: function () {
      return {
        rollBuf: rt.rollBuf, bufferMs: ROLL_BUFFER, hitstop: rt.hitstop,
        rollCharges: rt.rollCharges, rollT: rt.rollT, invuln: rt.invuln,
        chainT: rt.chainT, chainArmed: rt.chainArmed, shock: rt.shock,
        slash: { active: rt.slashT > 0, kind: rt.slashKind, t: rt.slashT, dur: rt.slashDur, count: rt.slashCount || 0 },
        rollCount: rt.rollCount || 0,
        ghostVisible: ghostPool.filter(function (g) { return g.visible; }).length,
        sfx: { muted: sfx.muted, ctx: !!sfx.ctx },
        look: { hemiI: lookHemiI, keyI: lookKeyI, exp: lookExp, rimI: lookRimI },
        camera: { autoHold: rt.autoHold, lastDrag: rt.lastDrag },
        critT: rt.critT, critHitT: rt.critHitT, critReady: dwarfCritReady(), lastHit: rt.lastHit,
        badge: (function () { var el = document.getElementById('rt-crit'); return el ? el.className : ''; })(),
        badgeOpacity: (function () { var el = document.getElementById('rt-crit'); return el ? parseFloat(getComputedStyle(el).opacity) : 0; })(),
        skillNames: (function () { var sk = tribeSkills(); return { heavy: sk.heavy.name, dash: sk.dash.name }; })(),
        boss: null
      };
    },
    slashInfo: function () {
      return { active: slashGroup.visible && rt.slashT > 0, opacityEdge: slashEdge.material.opacity, opacityWide: slashWide.material.opacity, kind: rt.slashKind, yaw: slashGroup.rotation.y };
    },
    fxInfo: function () {
      return { shock: shockRing.visible, aura: auraRing.visible, chain: chainRing.visible, shield: shieldMesh.visible, counter: counterRing.visible, foeLine: foeLine.visible, ring: foeRing.visible };
    },
    charInfo: function () {
      var mc = 0; charBody.traverse(function (o) { if (o.isMesh) mc++; });
      var _bb = new THREE.Box3().setFromObject(charBody);
      var _tb = charShape && charShape.yoke ? new THREE.Box3().setFromObject(charShape.yoke) : _bb;
      return {
        meshes: mc, tribe: charBodyTribe, bodyScale: charBody.scale.toArray(),
        height: Math.round((_bb.max.y - _bb.min.y) * 100) / 100,
        width: Math.round((_bb.max.x - _bb.min.x) * 100) / 100,
        depth: Math.round((_bb.max.z - _bb.min.z) * 100) / 100,
        shoulderW: Math.round((_tb.max.x - _tb.min.x) * 100) / 100,
        armScale: charRig.armR ? Math.round(charRig.armR.scale.x * 100) / 100 : 1,
        legScale: charRig.legR ? Math.round(charRig.legR.scale.x * 100) / 100 : 1,
        headScale: charShape && charShape.headG ? Math.round(charShape.headG.scale.x * 100) / 100 : 1,
        build: TRIBE_BODY_BUILD[charBodyTribe || 'human'],
        axeVisible: !!(charAxe && charAxe.visible), clubVisible: !!(charClub && charClub.visible),
        joints: Object.keys(charRig).filter(function (k) { return !!charRig[k]; }).length,
        ghostPool: ghostPool.length, ghostMat: ghostPool.length ? ('#' + ghostPool[0].userData.mat.color.getHexString()) : null
      };
    },
    foeInfo: function () {
      var mc = 0; rabbit.traverse(function (o) { if (o.isMesh) mc++; });
      return { meshes: mc, kind: foe.kind, ears: rabbitEars.length, rig: !!(rabbitRig.legL && rabbitRig.head), mats: Object.keys(rabbit.userData.mats || {}), tusks: !!(rTusks && rTusks.visible), scale: Math.round(rabbit.scale.x * 100) / 100 };
    },
    // 전투 화면 배치 — 사람과 적이 화면 중앙권에 들어오는지 (0..1 정규화 좌표)
    battleFrame: function () {
      var w = stageEl.clientWidth || window.innerWidth, h = stageEl.clientHeight || window.innerHeight;
      var p = projectToStage(new THREE.Vector3(player.x, 1.2, player.z));
      var f = projectToStage(new THREE.Vector3(foe.x, 0.5, foe.z));
      return {
        player: { x: Math.round(p.x / w * 100) / 100, y: Math.round(p.y / h * 100) / 100 },
        foe: { x: Math.round(f.x / w * 100) / 100, y: Math.round(f.y / h * 100) / 100 },
        sep: Math.round(Math.hypot(foe.x - player.x, foe.z - player.z) * 100) / 100,
        camDist: Math.round(camera.position.distanceTo(new THREE.Vector3(player.x, 1, player.z)) * 100) / 100
      };
    },
    sfx: function (muteOn) {
      if (muteOn === undefined) return { muted: sfx.muted, hasCtx: !!sfx.ctx };
      sfx.muted = !!muteOn; store.set('tp.sfxMuted', sfx.muted ? '1' : '0'); updateSoundBtn(); return sfx.muted;
    },
    // v9: 사냥터(전투 필드) · 평화 구역 · 들쉐 접근 상태
    fieldInfo: function () {
      initCritters();
      var fk = Math.max(0, Math.min(1, state.fire / D.fire.max));
      return {
        arena: { x: ARENA.x, z: ARENA.z, r: ARENA.r, distFromFire: Math.round(Math.hypot(ARENA.x - FIRE_POS.x, ARENA.z - FIRE_POS.z) * 100) / 100 },
        flag: { x: HUNT_FLAG.x, z: HUNT_FLAG.z, distEntry: Math.round(Math.hypot(HUNT_FLAG.x - HUNT_ENTRY.x, HUNT_FLAG.z - HUNT_ENTRY.z) * 100) / 100 },
        entry: { x: HUNT_ENTRY.x, z: HUNT_ENTRY.z },
        fire: Math.round(state.fire * 10) / 10, fireK: Math.round(fk * 100) / 100,
        safeR: Math.round(safeRadius() * 100) / 100, safeRingVisible: safeRing.visible, safeRingOpacity: Math.round(safeRing.material.opacity * 100) / 100,
        huntReturn: huntReturn ? { x: Math.round(huntReturn.x * 100) / 100, z: Math.round(huntReturn.z * 100) / 100 } : null,
        darkT: Math.round(critterState.darkT * 10) / 10, stage: fk < 0.02 ? 3 : (fk < 0.42 ? 2 : (fk < 0.70 ? 1 : 0)), order: CRITTER_ORDER,
        critters: critters.map(function (c) {
          return { kind: c.kind, name: c.name, icon: c.icon, vis: c.g.visible, x: Math.round(c.x * 100) / 100, z: Math.round(c.z * 100) / 100,
                   distFire: Math.round(Math.hypot(c.x - FIRE_POS.x, c.z - FIRE_POS.z) * 100) / 100, moving: c.moving };
        }),
        critterNames: (C.climateOf(state).critters || []).map(function (c) { return c.name; })
      };
    },
    // v10 (검수용): 가로모드 · 회전 안내 · 게임지 · 깃발
    v10: function () {
      var bar = function (sel) {
        var el = document.querySelector(sel); if (!el) return null;
        var r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), bg: cs.backgroundColor, bgImage: cs.backgroundImage, wPct: el.style.width, opacity: cs.opacity, display: cs.display };
      };
      var fl = huntFlagGroup ? huntFlagGroup.position : null;
      return {
        land: app.classList.contains('land'), fov: camera.fov, vw: window.innerWidth, vh: window.innerHeight,
        appW: Math.round(app.getBoundingClientRect().width), appH: Math.round(app.getBoundingClientRect().height),
        rotateShown: !!(rotateGuardEl && !rotateGuardEl.hidden && rotateGuardEl.classList.contains('show')),
        portraitOk: portraitOk,
        hudTop: bar('#hud-top'), hpBar: bar('.stats .bar.hp'), hpFill: bar('#hp-fill'), fireRow: bar('#fire-row'), fireBar: bar('#fire-row .bar.fire'), fireFill: bar('#fire-fill'),
        enemyBar: bar('#rt-enemy .bar.enemy-hp'), enemyFill: bar('#rt-enemy-fill'),
        flag: fl ? { x: fl.x, z: fl.z } : null,
        landActionsHidden: null
      };
    },
    project: function (x, y, z) {
      var w = stageEl.clientWidth || window.innerWidth, h = stageEl.clientHeight || window.innerHeight;
      var p = projectToStage(new THREE.Vector3(x, y === undefined ? 1 : y, z));
      return { x: Math.round(p.x / w * 100) / 100, y: Math.round(p.y / h * 100) / 100 };
    },
    setPortraitContinue: function (on) { portraitOk = !!on; store.set('tp.portraitOk', portraitOk ? '1' : '0'); updateRotateGuard(); return portraitOk; },
    // v11 (검수용): 4대 기후 · 계절 · 넓은 맵 구역 · 근접 채집 아이콘 · 지역 토벌
    v11: function () {
      var cl = C.climateOf(state), sea = C.seasonOf(state);
      // v14: v11 회귀 검수 호환 — 옛 2계절 id/이름을 검수 훅에서만 되돌려 보여 준다(실제 게임·화면은 공통 4계절)
      var legacy = { season: sea.id, name: sea.name, seasons: cl.seasons.slice() };
      if (cl.id === 'wetland') { var lw = (sea.id === 'spring' || sea.id === 'summer'); legacy = { season: lw ? 'rainy' : 'dry', name: lw ? '우기' : '건기', seasons: ['rainy', 'dry'] }; }
      else if (cl.id === 'desert') { var ld = (sea.id === 'spring' || sea.id === 'summer'); legacy = { season: ld ? 'heat' : 'cool', name: ld ? '혹서기' : '선선한 계절', seasons: ['heat', 'cool'] }; }
      else if (cl.id === 'snow') { var ls = sea.id !== 'winter'; legacy = { season: ls ? 'thaw' : 'winter', name: ls ? '해빙기' : '긴 겨울', seasons: ['winter', 'thaw'] }; }
      var rg = C.regionGoal(state);
      var zoneCounts = {};
      ZONES.forEach(function (z) { zoneCounts[z.id] = 0; });
      var nlist = nodes.map(function (n) {
        if (zoneCounts[n.zone] !== undefined) zoneCounts[n.zone]++;
        var pd = Math.sqrt((n.pos.x - player.x) * (n.pos.x - player.x) + (n.pos.z - player.z) * (n.pos.z - player.z));
        var df = Math.sqrt(n.pos.x * n.pos.x + (n.pos.z - 0.42) * (n.pos.z - 0.42));
        return { id: n.id, type: n.type, zone: n.zone, zoneName: n.zoneName, x: n.pos.x, z: n.pos.z,
                 distFire: Math.round(df * 100) / 100, distPlayer: Math.round(pd * 100) / 100,
                 tagFar: !!n.far, tagNear: !!n.near, tagVisible: !!(n.far === false && !n.tagOff && n.enabled && n.present),
                 model: n.model || null, present: n.present };
      });
      var dists = nlist.map(function (n) { return n.distFire; });
      var snowEl = document.getElementById('snow-layer'), rainEl = document.getElementById('rain-layer');
      var groundKind = groundMat.map === CLIMATE_GROUND_TEX.snow ? 'snow' : (groundMat.map === CLIMATE_GROUND_TEX.desert ? 'desert' : (groundMat.map === CLIMATE_GROUND_TEX.wetland ? 'wetland' : (PBR.ground && groundMat.map === PBR.ground.color ? 'pbr' : 'meadow')));
      return {
        climate: cl.id, climateName: cl.name, climateIcon: cl.icon, climateLine: cl.line,
        season: legacy.season, seasonName: legacy.name, seasonIcon: sea.icon, seasonIdx: sea.idx,
        seasonT: Math.round((state.seasonT || 0) * 10) / 10, seasonSec: sea.len, seasons: legacy.seasons,
        weather: state.weather, weatherLabel: C.weatherOf(state).label, weatherDecay: Math.round(C.weatherDecayMult(state) * 1000) / 1000,
        regionKills: state.regionKills, regionGoal: rg, currentCleared: rg.cleared,
        regionsCleared: { meadow: C.regionCleared(state, 'meadow'), wetland: C.regionCleared(state, 'wetland'), desert: C.regionCleared(state, 'desert'), snow: C.regionCleared(state, 'snow') },
        nextRegion: C.nextRegion(state),
        mapR: BOUND_R, zoneDefs: ZONES.map(function (z) { return { id: z.id, name: z.name, x: z.x, z: z.z, r: z.r }; }),
        zoneCounts: zoneCounts, nodes: nlist,
        maxNodeDist: dists.length ? Math.round(Math.max.apply(null, dists) * 100) / 100 : 0,
        nearFireCount: nlist.filter(function (n) { return n.distFire <= 4.4; }).length,
        nodeCount: nlist.length, tagShowR: TAG_SHOW_R,
        visuals: {
          ground: groundKind, groundColor: '#' + groundMat.color.getHexString(), farGround: '#' + farGround.material.color.getHexString(),
          fogColor: '#' + scene.fog.color.getHexString(), fogNear: Math.round(scene.fog.near * 10) / 10, fogFar: Math.round(scene.fog.far * 10) / 10,
          hemiI: Math.round(lookHemiI * 100) / 100, keyI: Math.round(lookKeyI * 100) / 100, exp: Math.round(lookExp * 100) / 100,
          skyKey: lookSkyIdx,
          groups: { meadow: climateGroups.meadow.visible, wetland: climateGroups.wetland.visible, desert: climateGroups.desert.visible, snow: climateGroups.snow.visible },
          snowOpacity: snowEl ? parseFloat(getComputedStyle(snowEl).opacity) : 0,
          rainOpacity: rainEl ? parseFloat(getComputedStyle(rainEl).opacity) : 0,
          rockColor: '#' + rockMat.color.getHexString(), leaf0: '#' + leafMats[0].color.getHexString(),
          waterColor: springWaterMat ? ('#' + springWaterMat.color.getHexString()) : null,
          snowIce: climateRefs.snowIce ? climateRefs.snowIce.visible : false,
          snowThaw: climateRefs.snowThaw ? climateRefs.snowThaw.visible : false,
          pondScale: climateRefs.wetlandPonds ? Math.round(climateRefs.wetlandPonds[0].mesh.scale.x * 100) / 100 : null
        },
        critterNames: (cl.critters || []).map(function (c) { return c.name; }),
        critterModels: critters.map(function (c) { return c.kind + ':' + c.name; }),
        regionModalShown: !document.getElementById('modal-region').hidden,
        regionCards: document.querySelectorAll('#region-list .region-card').length,
        regionFirstCards: document.querySelectorAll('#region-first .region-card').length,
        regionBadge: (function () { var e = document.getElementById('region-badge'); return e ? e.textContent : ''; })(),
        regionBtnLabel: (function () { var e = document.getElementById('btn-region'); return e ? e.getAttribute('aria-label') : ''; })(),
        appClasses: app.className
      };
    },
    // v12 (검수용): 불씨 유예(warmup) 상태 — 게이지·문구 확인
    v12: function () {
      var w = D.fire.warmup;
      var elT = document.getElementById('fire-time'), elN = document.getElementById('fire-text'), elF = document.getElementById('fire-fill'), elM = document.getElementById('fire-modal-time'), elS = document.getElementById('next-step-text');
      return {
        fire: Math.round(state.fire * 100) / 100, fireAge: Math.round((state.fireAge || 0) * 100) / 100,
        warmupFactor: Math.round(C.warmupFactor(state) * 1000) / 1000,
        remainingSec: Math.round(C.fireRemainingSec(state) * 10) / 10,
        decayPerSec: Math.round(D.fire.decayPerSec * 100000) / 100000, graceSec: w.graceSec, rampSec: w.rampSec, steadyAt: D.fire.steadyAt,
        fireText: elN ? elN.textContent : '', fireTime: elT ? elT.textContent : '', fireFillW: elF ? elF.style.width : '',
        fireModalTime: elM ? elM.textContent : '', nextStep: elS ? elS.textContent : ''
      };
    },
    gfxInfo: function () {
      var out = { grassMode: grassInst ? 'glb' : 'proc', grassTint: !!(grassInst && grassInst.tinted), grassMatColor: grassInst ? '#' + grassInst.meshes[0].material.color.getHexString() : null,
                  grassMapIsTint: !!(grassInst && grassInst.meshes[0].material.map && grassInst.meshes[0].material.map.isCanvasTexture && grassInst.tinted),
                  mats: {} };
      Object.keys(_matCache).forEach(function (k) { var m = _matCache[k], ud = m.userData || {}; out.mats[k] = { kind: ud.kind, tinted: !!(ud.baseMap && m.map !== ud.baseMap), color: '#' + m.color.getHexString() }; });
      return out;
    },
    // 검수용: 시간(날씨·계절 시계)을 빠르게 흘려보낸다 — 실제 tick 과 같은 core 규칙을 쓴다
    advanceTime: function (sec) {
      var left = sec, changed = 0, seasonChanges = 0, before = state.season;
      while (left > 0) {
        var st = Math.min(0.25, left); left -= st;
        if (C.tickWeather(state, st)) changed++;
        if (state.season !== before) { before = state.season; seasonChanges++; }
      }
      lastSeaKey = (state.climate || 'meadow') + ':' + (state.season || 'spring');
      applyVisualProfile(true); renderHud(); saveState();
      if (seasonChanges) toast(seasonToastText(), 2800);
      return { season: state.season, seasonT: Math.round(state.seasonT * 10) / 10, weather: state.weather, changed: changed, seasonChanges: seasonChanges };
    },
    setClimate: function (id) { return switchClimate(id); },
    setSeason: function (id) { var ok = C.setSeason(state, id); if (ok) { applyClimateVisuals(true); renderHud(); saveState(); } return ok; },
    setWeather: function (id) { var ok = C.setWeather(state, id); if (ok) { applyVisualProfile(true); renderHud(); saveState(); } return ok; },
    teleport: function (x, z, camYawOpt) {
      player.x = x; player.z = z; player.vx = 0; player.vz = 0; player.speed = 0; player.moveAmt = 0;
      if (camYawOpt !== undefined) camYaw = camYawOpt;
      charGroup.position.x = x; charGroup.position.z = z;
      if (charDecal) { charDecal.position.x = x; charDecal.position.z = z; }
      updateFollowGoal(); camGoal = followGoal; camCur.pos.copy(followGoal.pos); camCur.look.copy(followGoal.look);
      camera.position.copy(camCur.pos); camera.lookAt(camCur.look);
      return { x: player.x, z: player.z, camYaw: camYaw };
    },
    // 검수용: 들쉐/안전링을 시간 흘리며 돌린다(헤드리스 2fps에서도 빠르게)
    critterStep: function (sec) {
      var step = 1 / 30, n = Math.max(1, Math.round((sec || step) / step));
      for (var i = 0; i < n; i++) updateCritters(step, performance.now() / 1000 + i * step);
      return true;
    },
    // v13 (검수용 — 읽기 전용 + 헬퍼): 온기 반경 · 앰비언트 · 밤 눈빛 · 첫 제작 · 부족민 · 돌창 · 착지 스킬 · 젖음 · 겨울
    v13: function () {
      var fdx = player.x - FIRE_POS.x, fdz = player.z - FIRE_POS.z, fdist = Math.round(Math.sqrt(fdx * fdx + fdz * fdz) * 100) / 100;
      var tb = C.tribesmanOf(state), ts = state.tribesman || { step: 0, joined: false };
      var es = C.seasonOf(state), wetS = C.wetStage(state);
      var bannerEl = document.getElementById('title-banner');
      return {
        warm: { radius: Math.round(warmInfo.radius * 100) / 100, discR: Math.round(warmInfo.discR * 100) / 100, opacity: Math.round(warmInfo.opacity * 100) / 100, safeRing: Math.round(safeRadius() * 100) / 100, pose: Math.round(warmPoseAmt * 100) / 100, playerFireDist: fdist, discVisible: warmDisc.visible, fireLightI: Math.round(fireLight.intensity) },
        ambient: { built: amb.built, muted: sfx.muted, ctx: sfx.ctx ? sfx.ctx.state : null, gains: { wind: Math.round(amb.gains.wind * 1000) / 1000, rain: Math.round(amb.gains.rain * 1000) / 1000, thunder: Math.round(amb.gains.thunder * 1000) / 1000, fireCrackle: Math.round(amb.gains.fireCrackle * 1000) / 1000 }, tgt: amb.tgt, thunderIn: Math.round(amb.thunderIn * 100) / 100, thunderCount: amb.thunderCount, flashCount: amb.flashCount, layers: { wind: !!amb.layers.wind, rain: !!amb.layers.rain, fireCrackle: !!amb.layers.fireCrackle } },
        nightEyes: { count: nightEyes.count, visible: nightEyes.visible, pairs: nightEyes.pairs.filter(function (p) { return p.g.visible; }).length, opacities: nightEyes.pairs.map(function (p) { return Math.round(p.mats[0].opacity * 100) / 100; }) },
        look: { hemiI: Math.round(hemi.intensity * 100) / 100, keyI: Math.round(moon.intensity * 100) / 100, fogNear: Math.round(scene.fog.near * 10) / 10, fogFar: Math.round(scene.fog.far * 10) / 10, exp: Math.round(renderer.toneMappingExposure * 100) / 100, night: state.weather === 'night' },
        firstCraft: { flags: Object.keys(state.firstCraft || {}), scene: { kind: firstCraft.kind, t: Math.round(firstCraft.t * 100) / 100, label: firstCraft.label }, bannerShown: !!(bannerEl && bannerEl.classList.contains('show')), bannerWord: document.getElementById('title-banner-word').textContent, bannerSmall: bannerEl ? bannerEl.querySelector('.tb-small').textContent : '' },
        tribesman: { name: tb.name, build: tb.build, line: tb.line, climate: state.climate, step: ts.joined ? 3 : (ts.step || 0), joined: !!ts.joined, exists: !!tribesman.g, visible: !!(tribesman.g && tribesman.g.visible), x: Math.round(tribesman.x * 100) / 100, z: Math.round(tribesman.z * 100) / 100, dist: Math.round(tribesmanDist() * 100) / 100, shelter: !!tribesman.shelter, shelterVisible: !!(tribesman.shelter && tribesman.shelter.visible), near: curNear ? curNear.kind + ':' + curNear.label : null, colors: tribesman.colors || null },
        spear: { state: state.spear, word: C.spearWord(state), usable: state.spear === 'ready', throwing: !!(rt.action && rt.action.type === 'throw'), meshVisible: spearMesh.visible },
        polished: { owned: !!state.polishedAxe, axeMax: C.axeMax(state), word: C.weaponWord(state), grindstone: !!state.grindstone },
        land: { window: Math.round(rt.landT * 100) / 100, buff: rt.landBuff, tribe: state.tribe || 'human', count: rt.landCount, last: rt.landLast },
        ambush: { active: rt.ambush, fat: state.res.fat || 0 },
        wet: { value: Math.round((state.wet || 0) * 100) / 100, stage: wetS.key, word: wetS.word, staminaMul: Math.round(C.wetStaminaMul(state) * 100) / 100, badge: !document.getElementById('badge-wet').hidden },
        winter: { active: C.isWinter(state), season: es.id, seasonName: es.name, note: D.winter.note, stashable: D.stashable.slice() },
        nextStep: document.getElementById('next-step-text').textContent
      };
    },
    // v14 (검수용 — 읽기 전용 + 헬퍼): 넓은 맵 · 강 · 지구 시계(사계절·낮밤) · 필드 배회 짐승 · 미끼 · 회피 · 전체화면 · 미니맵
    v14: function () {
      var env = C.envOf(state), sea = C.seasonOf(state);
      var vis = fieldMobs.filter(function (m) { return m.g.visible; });
      var nearM = fieldMobNearest(3.2);
      var fb = document.getElementById('btn-full');
      return {
        mapR: BOUND_R, camR: CAM_BOUND_R, groundRadius: 96, wilds: WILDS.length,
        zones: ZONES.map(function (z) { return { id: z.id, name: z.name, x: z.x, z: z.z, r: z.r }; }),
        riverPts: RIVER_PTS.length,
        env: { climate: env.climate, season: env.season, seasonName: env.seasonName, phase: env.phase, rainy: env.rainy, weather: env.weather, hour: env.hour, minute: env.minute, sun: env.sun, gameDay: env.gameDay },
        clock: { scale: D.time.scale, gameDay: state.gameDay, gameMin: Math.round((state.gameMin || 0) * 10) / 10, weather: state.weather, weatherForce: state.weatherForce || null, seasonForce: state.seasonForce || null },
        seasonDecay: D.climates.list[state.climate].seasonDecay, seasonBounds: D.climates.list[state.climate].seasonBounds,
        fieldMobs: { total: fieldMobs.length, visible: vis.length, list: fieldMobs.map(function (m) { return { kind: m.kind, x: Math.round(m.x * 10) / 10, z: Math.round(m.z * 10) / 10, state: m.state, visible: m.g.visible }; }),
          nearest: nearM ? { kind: nearM.kind, x: Math.round(nearM.x * 10) / 10, z: Math.round(nearM.z * 10) / 10, state: nearM.state, dist: Math.round(Math.hypot(nearM.x - player.x, nearM.z - player.z) * 100) / 100 } : null },
        near: curNear ? { kind: curNear.kind, label: curNear.label } : null,
        minimap: { exists: !!mmCtx, drawn: MM_LAST.drawn, mobs: MM_LAST.mobs, w: mmEl ? Math.round(mmEl.getBoundingClientRect().width) : 0, h: mmEl ? Math.round(mmEl.getBoundingClientRect().height) : 0 },
        fullscreen: { btn: !!fb, hidden: !!(fb && fb.hidden), label: fb ? fb.getAttribute('aria-label') : null },
        wound: Math.round((state.wound || 0) * 100) / 100,
        evade: evadeTune(),
        player: { x: Math.round(player.x * 100) / 100, z: Math.round(player.z * 100) / 100, crouch: !!player.crouch },
        battle: { active: !!battle.active, ambush: rt.ambush, foeKind: battle.b ? battle.b.kind : null }
      };
    },
    // v14 검수용: 게임 시각 맞추기(분) · 강제 날씨/계절 해제 · 필드 짐승 앞으로 이동
    setClockMin: function (mins) { state.gameMin = ((mins % 1440) + 1440) % 1440; state.weatherForce = null; state.weatherT = 0; C.tickWeather(state, 0.0001); applyVisualProfile(true); renderHud(); saveState(); return { gameMin: state.gameMin, weather: state.weather, phase: C.phaseFor(state) }; },
    clearForces: function () { state.weatherForce = null; state.seasonForce = null; return true; },
    fieldMobStep: function (sec) {
      var step = 1 / 30, n = Math.max(1, Math.round((sec || step) / step));
      for (var i = 0; i < n; i++) updateFieldMobs(step, performance.now() / 1000 + i * step);
      return true;
    },
    fieldMobGo: function (i) {
      var m = fieldMobs[i] || fieldMobs[0]; if (!m) return null;
      return { kind: m.kind, x: m.x, z: m.z };
    },
    // v15 (검수용 — 읽기 전용 + 헬퍼): 좌상단 컴팩트 HUD · 왼쪽 드로어 · 미끼 큐 · 3단계 자세 · 무기(돌창/도끼) · 구르기 확정값 · 그 자리 전투
    v15: function () {
      var w = currentWeapon();
      var dh = document.getElementById('drawer-handle'), hc = document.getElementById('modal-craft');
      var sheet = hc ? hc.querySelector('.sheet') : null;
      var cues = fieldMobs.filter(function (m) { return m.cueEl && m.cue; }).map(function (m) { return { kind: m.kind, cue: m.cue, text: m.cueEl.firstChild ? m.cueEl.firstChild.textContent : '', cls: m.cueEl.className, x: Math.round(m.x * 10) / 10, z: Math.round(m.z * 10) / 10, elW: Math.round(m.cueEl.getBoundingClientRect().width) }; });
      var pad = {};
      ['rt-attack', 'rt-roll', 'rt-skill1', 'rt-skill2', 'rt-swap', 'rt-eat', 'rt-flee'].forEach(function (id) {
        var el = document.getElementById(id); if (!el) { pad[id] = null; return; }
        var r = el.getBoundingClientRect();
        pad[id] = { vis: r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none', x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) };
      });
      var gpinEl = document.getElementById('gather-pin');
      return {
        weapon: { current: w, label: weaponLabel(w), owned: ownedWeapons(), spear: state.spear, axeUsable: axeOwned(), btnText: document.getElementById('rt-swap-lbl') ? document.getElementById('rt-swap-lbl').textContent : '' },
        posture: player.posture || 0, crouch: !!player.crouch, proneAmt: Math.round((player.proneAmt || 0) * 100) / 100,
        crawling: !!player.crawling, postureLabel: document.getElementById('crouch-txt') ? document.getElementById('crouch-txt').textContent : '',
        padReady: app.classList.contains('pad-ready'), drawerOpen: app.classList.contains('drawer-open'),
        drawer: { handle: !!dh, handleVis: !!(dh && dh.getBoundingClientRect().width > 0 && getComputedStyle(dh).display !== 'none'),
                  sheet: (sheet && hc && !hc.hidden) ? (function () { var r = sheet.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) }; })() : null,
                  invVisible: !!(hc && !hc.hidden && document.getElementById('drawer-inv') && document.getElementById('drawer-inv').getBoundingClientRect().height > 0),
                  invChips: document.querySelectorAll('#di-res .di-chip').length,
                  invText: document.getElementById('di-res') ? document.getElementById('di-res').textContent.replace(/\s+/g, ' ').trim() : '',
                  gearText: document.getElementById('di-gear') ? document.getElementById('di-gear').textContent.replace(/\s+/g, ' ').trim() : '' },
        hud: (function () { var el = document.getElementById('hud-top'); if (!el) return null; var r = el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height), text: el.innerText.replace(/\s+/g, ' ').trim() }; })(),
        resRowHidden: (function () { var el = document.getElementById('res-row'); if (!el) return true; var r = el.getBoundingClientRect(); return r.width === 0 || r.height === 0 || getComputedStyle(el).display === 'none'; })(),
        tagsHidden: (function () { var ts = document.querySelectorAll('#tags .node-tag'); for (var i = 0; i < ts.length; i++) { var r = ts[i].getBoundingClientRect(); if (r.width > 0 && r.height > 0 && getComputedStyle(ts[i]).display !== 'none') return false; } return true; })(),
        dayNight: document.getElementById('badge-daynight') ? document.getElementById('badge-daynight').textContent : '',
        weatherBadge: document.getElementById('badge-weather') ? document.getElementById('badge-weather').textContent : '',
        gather: { active: !!gatherState, radius: GATHER_R, pinHidden: !gpinEl || gpinEl.hidden, pinRect: (gpinEl && !gpinEl.hidden) ? (function () { var r = gpinEl.getBoundingClientRect(); return { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) }; })() : null, popupHidden: !!(document.getElementById('gather') && getComputedStyle(document.getElementById('gather')).display === 'none') },
        cues: cues,
        pad: pad,
        guardBtn: !!document.getElementById('rt-defend'),
        huntBtns: { btnHunt: !!document.getElementById('btn-hunt'), landHunt: !!document.getElementById('land-hunt'), modalHunt: !!document.getElementById('modal-hunt'), huntCard: !!document.getElementById('hunt-rabbit') },
        dash: { spear: !!(rt.action && rt.action.type === 'dash' && rt.action.spear), type: rt.action ? rt.action.type : null },
        attack: { spearThrust: !!(rt.action && rt.action.type === 'attack' && rt.action.spearThrust), type: rt.action ? rt.action.type : null },
        fieldFight: !!rt.fieldFight,
        battle: { active: !!battle.active, ambush: !!rt.ambush, phase: rt.phase, foeKind: battle.b ? battle.b.kind : null, foe: { x: Math.round(foe.x * 100) / 100, z: Math.round(foe.z * 100) / 100 } },
        evade: { tribe: state.tribe || 'human', tune: evadeTune(), charges: rt.rollCharges, cdRoll: Math.round(rt.cdRoll * 100) / 100, rollT: Math.round(rt.rollT * 100) / 100, invuln: rt.invuln, combo: rt.rollCombo || 0, buf: rt.rollBuf },
        player: { x: Math.round(player.x * 100) / 100, z: Math.round(player.z * 100) / 100, yaw: Math.round(player.yaw * 100) / 100, speed: Math.round(player.speed * 100) / 100 },
        charSpearVisible: !!(charSpear && charSpear.visible), charAxeVisible: !!(charAxe && charAxe.visible), charClubVisible: !!(charClub && charClub.visible),
        pose: { armR: Math.round(charRig.armR.rotation.x * 100) / 100, armL: Math.round(charRig.armL.rotation.x * 100) / 100, legL: Math.round(charRig.legL.rotation.x * 100) / 100, rotX: Math.round(charGroup.rotation.x * 100) / 100, posY: Math.round(charGroup.position.y * 1000) / 1000, spearRotX: charSpear ? Math.round(charSpear.rotation.x * 100) / 100 : 0 },
        hp: Math.round(state.hp * 100) / 100, battleHp: battle.b ? Math.round(battle.b.player.hp * 100) / 100 : null
      };
    },
    nodesLive: function () { return nodes; },
    swapWeapon: swapWeapon,
    placeBait: placeBait,
    cyclePosture: cyclePosture,
    setPosture: function (n) { setPosture(n, true); return player.posture; },
    stepPlayer: function (sec) { var step = 1 / 30, n = Math.max(1, Math.round((sec || step) / step)); for (var i = 0; i < n; i++) updatePlayer(step); return { x: Math.round(player.x * 100) / 100, z: Math.round(player.z * 100) / 100, posture: player.posture, speed: Math.round(player.speed * 100) / 100, crawling: !!player.crawling }; },
    setKey: function (k, on) { input.keys[k] = !!on; return true; },
    setJoy: function (x, y, mag) { input.joy.active = true; input.joy.x = x; input.joy.y = y; input.joy.mag = mag || 1; return true; },
    clearJoy: function () { input.joy.active = false; input.joy.x = 0; input.joy.y = 0; input.joy.mag = 0; return true; },
    openCraft: openCraft, closeCraft: function () { closeModal('#modal-craft'); },
    foeForceStrike: function (x, z, atkKind) {
      if (!battle.active) return false;
      foe.x = x; foe.z = z; foe.atkKind = atkKind || 'basic'; foe.state = 'strike'; foe.t = 0; foe.struck = false; foe._lockDir = true; foe.dirX = 0; foe.dirZ = 0;
      foe.strikeMax = 0.2; foe.strikeD = 0.19; foe.dur = 0.2;
      return true;
    },
    foeStrikeHit: function () { resolveFoeHit(); return { hp: battle.b ? battle.b.player.hp : null, wound: Math.round((state.wound || 0) * 100) / 100 }; },
    // v13 검수용: 부족민에게 다가가 몸짓 교감을 바로 진행한다(crouch/palm/meat/nod)
    tribeAct: function (act) { return C.tribesmanGreet(state, act); },
    tribeStep: function (sec) {
      var step = 1 / 30, n = Math.max(1, Math.round((sec || step) / step));
      for (var i = 0; i < n; i++) updateTribesman(step, performance.now() / 1000 + i * step);
      return true;
    },
    doSpear: doSpear, doPolished: doPolished, doGrind: doGrind, doCraft: doCraft
  };
})();
