/*
 * 프라이멀 어스 — 2.5D 쿼터뷰(Canvas 2D) 자동 폴백 렌더러.
 *   · WebGL2/WebGL1을 켤 수 없는 환경(피클 앱 안드로이드 WebView 등)에서 app.js 대신 화면을 맡는다.
 *   · 규칙·저장·수치는 전부 core.js(TPCore) 그대로 쓰고, DOM UI 구조도 index.html/app.js와 같은 것을 쓴다.
 *   · 톤: 이른 새벽의 서늘한 안개·차가운 빛 + 모닥불 주위만 따뜻한 주황.
 *   · 외부 이미지·모델·음원 없음 — 모든 그림은 캔버스 경로로 그린다.
 */
window.TP25D = (function () {
  'use strict';
  var booted = false;
  function boot() {
    if (booted) return;
    booted = true;
    // v10: 2.5D 폴백에서도 세로 회전 안내의「세로로 계속 보기」가 닫히게
    try {
      var rg = document.getElementById('rotate-guard'), rbtn = document.getElementById('btn-portrait-continue');
      if (rg && rbtn) rbtn.addEventListener('click', function () { try { localStorage.setItem('tp.portraitOk', '1'); } catch (e) {} rg.classList.remove('show'); rg.hidden = true; });
    } catch (e) {}
    run();
  }

  function run() {
    var C = window.TPCore;
    var D = C.DATA;
    var K = D.keys;
    var app = document.getElementById('app');
    var stageEl = document.getElementById('stage');
    var tagsEl = document.getElementById('tags');
    var floatsEl = document.getElementById('floats');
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

    // ───────────────────────── 제목·모드 배지 ─────────────────────────
    document.title = C.GAME_TITLE;
    $('#game-title').textContent = C.GAME_TITLE;
    $('#game-sub').textContent = C.GAME_SUBTITLE + ' · 첫 조각';
    $('#goal').textContent = D.goal;
    var badge = $('#mode-badge');
    if (badge) { badge.textContent = '2.5D'; badge.hidden = false; badge.title = 'Canvas 2D 쿼터뷰 모드'; }
    app.setAttribute('data-renderer', '2.5d');
    var canvas = document.getElementById('scene');
    if (canvas) canvas.setAttribute('aria-label', '원시 초원 거점 2.5D 화면');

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
    function openModal(sel) { $(sel).hidden = false; }
    function closeModal(sel) { $(sel).hidden = true; }
    function anyModalOpen() {
      return !$('#modal-craft').hidden || !$('#modal-help').hidden || !$('#modal-reset').hidden || !$('#modal-fire').hidden || !$('#modal-tribe').hidden || !!($('#modal-hunt') && !$('#modal-hunt').hidden);
    }
    function closeAllModals() {
      ['#modal-craft', '#modal-help', '#modal-reset', '#modal-fire', '#modal-tribe', '#modal-hunt'].forEach(function (sel) { if ($(sel)) closeModal(sel); });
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
      if (w.id === 'dusk') return '바람이 분다 — 불씨가 조금 빨리 탄다';
      if (w.id === 'night') return '추위 — 불씨가 빨리 탄다';
      if (w.id === 'rain') return '비 — 불씨가 빨리 탄다 · 샘물 채집이 빠르다';
      return '불씨가 천천히 탄다';
    }

    function renderFire() {
      var f = state.fire;
      var pct = Math.round(f);
      var overMax = D.fire.overMax;
      // v1: 게이지 바는 0~200% (가운데 100% 선이 기본 만충, 그 너머는 장작 비축분)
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
      var hsubEl = $('#hunt-sub'); if (hsubEl) hsubEl.textContent = state.crawling ? '들토끼 · 탈진 상태' : (C.boarUnlocked(state) ? '들토끼 · 멧돼지' : ('들토끼 · ' + C.weaponWord(state)));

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

    // 상단 HUD 높이가 바뀌면 무대 영역을 다시 계산
    function hudBandChanged() {
      if (typeof layout === 'function' && canvas && W) layout();
    }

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
      // v1: 육포 말리기 (모닥불·작업대 두 곳에서 같은 규칙)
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
      var fp = proj(FIRE_X, 0.5, FIRE_Z); seedBurst(fp.x, fp.y, 18, '#ffb050', 170, true, -40, 2.6);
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
        beginOpening();
      } else {
        toast(r.same ? ('🧍 지금도 ' + r.name + '이다') : ('🧍 종족을 ' + r.name + '으로 바꿨다 — 진행은 그대로'), 2200);
      }
    }

    // ───────────────────────── v3: 사냥터 고르기 (깊은 숲길 = 야생 멧돼지) ─────────────────────────
    // v15: 3D 본선은 사냥터 모달을 없앴다 — 2.5D 폴백은 모달이 없으면 바로 들토끼와 싸운다
    function openHuntModal() {
      if (battle.active || gatherState) return;
      if (!$('#modal-hunt')) { startHunt('rabbit'); return; }
      var unlocked = C.boarUnlocked(state);
      var boar = $('#hunt-boar');
      if (boar) {
        boar.classList.toggle('locked', !unlocked);
        boar.disabled = !unlocked;
        $('#hunt-boar-tag').textContent = unlocked ? '깊은 숲길' : '호칭 필요';
        boar.querySelector('small').textContent = unlocked
          ? '큰 돌진을 예고한다 · 몸을 틀어 피한다 · 전리품이 두툼하다'
          : '「토끼 학살자」 호칭을 얻으면 깊은 숲길이 열린다';
      }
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

    // v3: 새 호칭 배너 (전투 결과 위에 뜨며 오른다)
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

    // ───────────────────────── 캔버스·레이아웃 ─────────────────────────
    var ctx = canvas ? canvas.getContext('2d') : null;
    if (!ctx) {
      var box = $('#webgl-fallback');
      if (box) { box.querySelector('p').innerHTML = '이 화면에서는 2.5D(Canvas 2D) 화면도 열지 못했습니다.<br>잠시 뒤 다시 시도해 주세요.'; box.hidden = false; }
      return;
    }
    var TAU = Math.PI * 2;
    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
    function mulberry(a) {
      return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        var t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
      };
    }
    function rr(c, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      c.beginPath();
      c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
      c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
      c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
    }

    var BG = document.createElement('canvas');
    var bgx = BG.getContext('2d');
    var W = 390, H = 844, DPR = 1;
    var U = 52, bandTop = 200, bandBottom = 660, bandMid = 430, horizonY = 180;

    var FIRE_X = 0, FIRE_Z = 0.42;
    var BURN_X = 0.6, BURN_Z = -1.6;
    var CHAR_X = 1.08, CHAR_Z = 1.55;
    var RABBIT_X = -0.78, RABBIT_Z = 1.32;
    // v3: 전진 거점 · 그곳에 섰을 때의 사람 자리
    var OUT_X = -2.8, OUT_Z = 2.28;
    var OUT_CHAR_X = -1.95, OUT_CHAR_Z = 2.55;
    // v3: 지금 있는 거점의 사람 좌표
    function charPos2d() { return state.camp === 'outpost' ? { x: OUT_CHAR_X, z: OUT_CHAR_Z } : { x: CHAR_X, z: CHAR_Z }; }

    // 카메라: (lx, ly, lz) 세계 좌표가 화면 (ax, ay)에 오도록 한다
    var cam = { lx: 0, ly: 0.55, lz: -0.25, zoom: 1, ax: 200, ay: 520 };
    var camGoalKey = 'home';
    var camRate = 4;

    function camPreset(key) {
      if (key === 'battle') return { lx: 0, ly: 0.85, lz: 1.25, zoom: 1.30, ax: W / 2 + 4, ay: bandTop + (bandBottom - bandTop) * 0.40 };
      if (key === 'openFar') return { lx: 0.35, ly: 1.15, lz: -1.2, zoom: 0.84, ax: W / 2, ay: bandMid + U * 1.35 };
      if (key === 'openTree') return { lx: 0.6, ly: 1.8, lz: -1.6, zoom: 1.3, ax: W / 2, ay: bandMid + U * 2.12 };
      return { lx: 0, ly: 0.55, lz: -0.25, zoom: 1, ax: W / 2 + 12, ay: bandMid + U * 0.95 };
    }
    function snapCam() {
      var g = camPreset(camGoalKey);
      cam.lx = g.lx; cam.ly = g.ly; cam.lz = g.lz; cam.zoom = g.zoom; cam.ax = g.ax; cam.ay = g.ay;
    }
    function proj(x, y, z) {
      var zz = U * cam.zoom;
      return {
        x: cam.ax + (x - cam.lx + (z - cam.lz) * 0.11) * zz,
        y: cam.ay + (z - cam.lz) * zz * 0.62 - (y - cam.ly) * zz * 0.90
      };
    }

    function layout() {
      W = stageEl.clientWidth || window.innerWidth;
      H = stageEl.clientHeight || window.innerHeight;
      DPR = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(W * DPR));
      canvas.height = Math.max(1, Math.round(H * DPR));
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
      var ht = $('#hud-top').getBoundingClientRect().bottom;
      var hb = $('#hud-bottom').getBoundingClientRect().top;
      if (hb > ht + 80) { bandTop = ht; bandBottom = hb; }
      bandMid = (bandTop + bandBottom) / 2;
      U = Math.max(40, Math.min(W * 0.130, H * 0.09, 70));
      horizonY = Math.max(H * 0.12, bandMid - U * 5.4);
      if (BG.width !== canvas.width || BG.height !== canvas.height) {
        BG.width = canvas.width; BG.height = canvas.height;
      }
      bakeBackground();
    }

    // ───────────────────────── 배경(정적) 굽기 ─────────────────────────
    function drawRidge(g, baseY, amp, color, alpha, seed) {
      var rnd = mulberry(seed);
      var peaks = 7;
      g.save();
      g.globalAlpha = alpha; g.fillStyle = color;
      g.beginPath();
      g.moveTo(-20, baseY + 50);
      g.lineTo(-20, baseY - amp * 0.18);
      for (var i = 0; i <= peaks; i++) {
        var px = -20 + (W + 40) * i / peaks;
        var py = baseY - (0.35 + rnd() * 0.65) * amp;
        g.lineTo(px - (W / peaks) * 0.52, baseY - amp * (0.12 + rnd() * 0.22));
        g.lineTo(px, py);
        g.lineTo(px + (W / peaks) * 0.28, baseY - amp * (0.20 + rnd() * 0.25));
      }
      g.lineTo(W + 20, baseY - amp * 0.14);
      g.lineTo(W + 20, baseY + 50);
      g.closePath(); g.fill();
      g.restore();
    }

    function bakeBackground() {
      var g = bgx;
      g.setTransform(DPR, 0, 0, DPR, 0, 0);
      g.clearRect(0, 0, W, H);
      var hy = horizonY;
      var rnd = mulberry(1337);

      // 하늘: 차가운 청회색 새벽
      var sky = g.createLinearGradient(0, 0, 0, hy + 26);
      sky.addColorStop(0, '#0b111b');
      sky.addColorStop(0.40, '#1a2634');
      sky.addColorStop(0.72, '#354658');
      sky.addColorStop(0.90, '#586771');
      sky.addColorStop(1, '#697274');
      g.fillStyle = sky; g.fillRect(0, 0, W, hy + 26);

      // 별
      for (var i = 0; i < 46; i++) {
        var sx = rnd() * W, sy = rnd() * hy * 0.70, sr = 0.4 + rnd() * 1.0;
        g.fillStyle = 'rgba(204,222,246,' + (0.10 + rnd() * 0.30).toFixed(2) + ')';
        g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.fill();
      }
      // 흐린 달
      var mx = W * 0.79, my = hy * 0.33, mr = Math.max(7, U * 0.15);
      var mg = g.createRadialGradient(mx, my, 1, mx, my, U * 1.0);
      mg.addColorStop(0, 'rgba(190,210,235,.26)'); mg.addColorStop(1, 'rgba(190,210,235,0)');
      g.fillStyle = mg; g.fillRect(mx - U, my - U, U * 2, U * 2);
      g.fillStyle = 'rgba(214,226,240,.42)'; g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.fill();
      g.fillStyle = 'rgba(190,206,225,.32)'; g.beginPath(); g.arc(mx - mr * 0.35, my - mr * 0.2, mr * 0.82, 0, TAU); g.fill();

      // 먼 산 실루엣 두 겹
      drawRidge(g, hy + 5, U * 0.98, '#2b3a49', 0.62, 21);
      drawRidge(g, hy + 13, U * 0.62, '#243240', 0.85, 37);

      // 수평 안개
      var fg = g.createLinearGradient(0, hy - U * 0.85, 0, hy + U * 0.75);
      fg.addColorStop(0, 'rgba(122,140,154,0)');
      fg.addColorStop(0.58, 'rgba(122,140,156,.36)');
      fg.addColorStop(1, 'rgba(92,108,120,0)');
      g.fillStyle = fg; g.fillRect(0, hy - U * 0.85, W, U * 1.6);

      // 땅: 이끼빛·흙빛 초원
      var grd = g.createLinearGradient(0, hy, 0, H);
      grd.addColorStop(0, '#3a4842');
      grd.addColorStop(0.16, '#3b4b38');
      grd.addColorStop(0.52, '#36452f');
      grd.addColorStop(1, '#293526');
      g.fillStyle = grd; g.fillRect(0, hy, W, H - hy);

      // 가운데 은은한 풀밭 빛
      var cx = W * 0.5, cy = bandMid + U * 0.95;
      g.save();
      g.translate(cx, cy); g.scale(1, 0.66); g.translate(-cx, -cy);
      var pool = g.createRadialGradient(cx, cy, 4, cx, cy, U * 4.4);
      pool.addColorStop(0, 'rgba(102,118,78,.52)');
      pool.addColorStop(0.55, 'rgba(84,100,64,.22)');
      pool.addColorStop(1, 'rgba(80,96,62,0)');
      g.fillStyle = pool; g.fillRect(0, hy - 60, W, (H - hy) / 0.66 + 120);
      g.restore();

      // 땅 깊이감 스트라이프
      for (var s2 = 0; s2 < 9; s2++) {
        var yy = hy + (H - hy) * (0.08 + s2 * 0.105);
        var lw = (W * (0.34 + 0.12 * s2));
        g.fillStyle = s2 % 2 ? 'rgba(18,26,18,.10)' : 'rgba(150,170,110,.05)';
        g.beginPath(); g.ellipse(W * (0.42 + 0.1 * Math.sin(s2 * 2.1)), yy, lw, (H - hy) * 0.022, -0.02, 0, TAU); g.fill();
      }

      // 마른 풀숲 질감 (정적)
      var pal = ['#5c6a46', '#4f5c3d', '#66734b', '#5a6238', '#6f7750', '#586246', '#7a7a4c'];
      var fireHome = proj(0, 0, 0.42); // 단, 현재 카메라 기준 — 대략 위치만 피한다
      var fhx = W * 0.5, fhy = bandMid + U * 1.15;
      for (var b = 0; b < 620; b++) {
        var bx = rnd() * W;
        var by = hy + 6 + rnd() * (H - hy - 6);
        var dxf = (bx - fhx) / (U * 2.0), dyf = (by - fhy) / (U * 1.25);
        if (dxf * dxf + dyf * dyf < 1) continue;
        var depth = clamp((by - hy) / (H - hy), 0, 1);
        var bl = 3 + depth * 7 + rnd() * 3;
        var lean = (rnd() - 0.5) * bl * 0.7;
        g.strokeStyle = pal[Math.floor(rnd() * pal.length)];
        g.globalAlpha = (0.30 + rnd() * 0.36) * (0.55 + depth * 0.45);
        g.lineWidth = 1 + depth * 0.9;
        g.lineCap = 'round';
        g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(bx + lean * 0.4, by - bl * 0.6, bx + lean, by - bl); g.stroke();
        if (rnd() < 0.35) {
          g.beginPath(); g.moveTo(bx + 2.2, by); g.quadraticCurveTo(bx + 2.6 + lean * 0.3, by - bl * 0.5, bx + 2.4 - lean * 0.5, by - bl * 0.78); g.stroke();
        }
      }
      g.globalAlpha = 1;

      // 먼지·풀씨 같은 점
      for (var d = 0; d < 70; d++) {
        var px2 = rnd() * W, py2 = hy + 10 + rnd() * (H - hy - 10);
        g.fillStyle = rnd() < 0.5 ? 'rgba(190,204,150,.16)' : 'rgba(20,28,20,.18)';
        g.beginPath(); g.arc(px2, py2, 1 + rnd() * 1.2, 0, TAU); g.fill();
      }

      // 땅-하늘 경계 안개 한 줄
      var hg = g.createLinearGradient(0, hy - 10, 0, hy + 26);
      hg.addColorStop(0, 'rgba(110,126,140,0)');
      hg.addColorStop(0.5, 'rgba(110,126,140,.24)');
      hg.addColorStop(1, 'rgba(110,126,140,0)');
      g.fillStyle = hg; g.fillRect(0, hy - 10, W, 36);
    }

    // ───────────────────────── 장면 상태 ─────────────────────────
    var opening = { active: false, phase: 'none', t0: 0 };
    var openingTag = null, openingTagKind = null;
    var campTag = document.getElementById('camp-tag'), campTagOff = true;
    var burnAmt = 0, burnGoal = 0;
    var fireVis = 0, fireBurst = 0;
    var flashAmt = 0, boltPts = null, boltBranch = null;
    var gatherState = null, gatherAcc = 0;
    var battle = { active: false, b: null, busy: false, fin: null };
    var rabbitVisible = false;
    var rabbitFx = { hit: 0, dissolve: 0, lunge: 0, lungeKind: 'basic', stagger: 0, flee: 0 };
    var charFx = { hit: 0, lunge: 0, guard: 0, flee: 0 };
    var sceneK = 0, sceneT = 0, sceneNow = 0;

    // 채집 노드 정의 — 3D 무대와 같은 세계 좌표
    var NODE_DEFS = [
      { id: 'tree-1', type: 'tree', x: -2.45, z: -1.05, scale: 1.0, top: 3.3, hitR: 1.05, hitY: 1.5 },
      { id: 'tree-2', type: 'tree', x: 2.35, z: -1.55, scale: 0.92, top: 3.3, hitR: 1.05, hitY: 1.5 },
      { id: 'tree-3', type: 'tree', x: -0.55, z: -2.2, scale: 0.94, top: 3.3, hitR: 1.0, hitY: 1.4 },
      { id: 'rock-1', type: 'rock', x: 2.15, z: 0.95, scale: 1.0, top: 0.95, hitR: 0.85, hitY: 0.35 },
      { id: 'rock-2', type: 'rock', x: -2.55, z: 0.9, scale: 0.85, top: 0.95, hitR: 0.8, hitY: 0.32 },
      { id: 'rock-3', type: 'rock', x: 1.45, z: -3.05, scale: 0.72, top: 0.95, hitR: 0.75, hitY: 0.28 },
      { id: 'fiber-1', type: 'fiber', x: -1.25, z: 2.35, scale: 1.0, top: 0.85, hitR: 0.7, hitY: 0.3 },
      { id: 'fiber-2', type: 'fiber', x: 2.78, z: 2.55, scale: 1.0, top: 0.85, hitR: 0.7, hitY: 0.3 },
      { id: 'farrock-1', type: 'farrock', x: -2.95, z: -2.95, scale: 1.2, top: 0.95, hitR: 0.9, hitY: 0.4 },
      // v1 생존: 거점의 샘물(물) · 열매 덤불(열매) — 회복 포션 재료
      { id: 'spring-1', type: 'spring', x: -1.2, z: -1.45, scale: 1.0, top: 0.30, hitR: 0.8, hitY: 0.1 },
      { id: 'berry-1', type: 'berrybush', x: -0.2, z: -3.45, scale: 1.0, top: 0.75, hitR: 0.75, hitY: 0.3 }
    ];
    var nodes = [];
    NODE_DEFS.forEach(function (nd, i) {
      var def = D.nodes[nd.type];
      var tag = document.createElement('button');
      tag.type = 'button';
      tag.className = 'node-tag off';
      tag.setAttribute('aria-label', def.name + ' 채집');
      tag.innerHTML = '<span class="bubble">' + def.icon + '</span>';
      tagsEl.appendChild(tag);
      var node = {
        id: nd.id, type: nd.type, def: def, x: nd.x, z: nd.z, scale: nd.scale, top: nd.top, hitR: nd.hitR,
        seed: i + 1, tag: tag, present: true, vis: 0, respawnAt: 0, enabled: false, tagOff: true
      };
      tag.addEventListener('click', function () { startGather(node); });
      nodes.push(node);
    });

    function nodeAnchor(n) { return proj(n.x, n.scale * n.top + 0.18, n.z); }

    // ───────────────────────── 입자 ─────────────────────────
    function makeSeeds(n, s0) {
      var rnd = mulberry(s0), a = [];
      for (var i = 0; i < n; i++) {
        a.push({ ph: rnd(), sp: 0.55 + rnd() * 0.75, rad: 0.1 + rnd() * 0.26, sw: rnd() * 6.28, jx: rnd() - 0.5, jz: rnd() - 0.5, k: rnd() });
      }
      return a;
    }
    var fireSparkSeeds = makeSeeds(26, 101);
    var burnSparkSeeds = makeSeeds(30, 202);
    var smokeSeeds = makeSeeds(16, 303);
    var parts = [];

    function addPart(x, y, vx, vy, life, size, color, grav, add) {
      if (parts.length > 120) parts.shift();
      parts.push({ x: x, y: y, vx: vx, vy: vy, life: life, max: life, size: size, color: color, grav: grav || 0, add: !!add });
    }
    function updateParts(dt) {
      for (var i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        p.life -= dt;
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.grav * dt;
      }
    }
    function drawParts() {
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        var a = clamp(p.life / p.max, 0, 1);
        ctx.save();
        if (p.add) ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * a), 0, TAU); ctx.fill();
        ctx.restore();
      }
    }
    function seedBurst(x, y, n, color, speed, add, grav, size) {
      for (var i = 0; i < n; i++) {
        var a = Math.random() * TAU, sp = speed * (0.35 + Math.random() * 0.8);
        addPart(x + (Math.random() - 0.5) * 8, y + (Math.random() - 0.5) * 8,
          Math.cos(a) * sp, Math.sin(a) * sp - speed * 0.35,
          0.45 + Math.random() * 0.45, (size || 2.2) * (0.6 + Math.random() * 0.7), color, grav === undefined ? 260 : grav, add);
      }
    }

    // ───────────────────────── 그리기: 땅·불빛 ─────────────────────────
    function drawDirt() {
      var p = proj(0, 0, FIRE_Z);
      var zz = U * cam.zoom;
      var rx = 4.3 * zz, ry = rx * 0.54;
      ctx.save();
      ctx.translate(p.x, p.y); ctx.scale(1, ry / rx);
      var g = ctx.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx);
      g.addColorStop(0, 'rgba(78,62,46,.92)');
      g.addColorStop(0.55, 'rgba(66,54,42,.66)');
      g.addColorStop(1, 'rgba(60,50,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill();
      ctx.restore();
    }

    function drawFogWisps(t) {
      ctx.save();
      for (var i = 0; i < 3; i++) {
        var yy = horizonY + U * (0.2 + i * 0.55);
        var xx = ((t * (6 + i * 3) + i * 260) % (W + 320)) - 160;
        var gg = ctx.createRadialGradient(xx, yy, 2, xx, yy, U * (2.2 + i * 0.5));
        gg.addColorStop(0, 'rgba(150,168,180,' + (0.075 - i * 0.015) + ')');
        gg.addColorStop(1, 'rgba(150,168,180,0)');
        ctx.fillStyle = gg;
        ctx.beginPath(); ctx.ellipse(xx, yy, U * (2.6 + i * 0.5), U * 0.42, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }

    // ───────────────────────── 그리기: 노드 ─────────────────────────
    function drawRespawnRing(n, x, y, rad, now) {
      if (!n.respawnAt) return;
      var prog = clamp(1 - (n.respawnAt - now) / n.def.respawnMs, 0, 1);
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(4,8,6,.5)'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(x, y, rad, -Math.PI / 2, Math.PI * 1.5); ctx.stroke();
      ctx.strokeStyle = 'rgba(168,212,138,.85)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, rad, -Math.PI / 2, -Math.PI / 2 + TAU * prog); ctx.stroke();
    }

    function drawStump(n, b, now) {
      var sxU = U * cam.zoom, s = n.scale;
      var w = 0.3 * sxU * s, h = 0.36 * sxU * s * 0.9;
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,12,.25)';
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 1, w * 1.6, w * 0.5, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.85;
      var g = ctx.createLinearGradient(b.x - w, 0, b.x + w, 0);
      g.addColorStop(0, '#3d2f22'); g.addColorStop(0.5, '#5a4735'); g.addColorStop(1, '#6b5641');
      ctx.fillStyle = g;
      rr(ctx, b.x - w, b.y - h, w * 2, h, 4); ctx.fill();
      ctx.fillStyle = '#8d6c4b';
      ctx.beginPath(); ctx.ellipse(b.x, b.y - h, w, w * 0.42, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(74,52,32,.65)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(b.x, b.y - h, w * 0.62, w * 0.26, 0, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(b.x, b.y - h, w * 0.28, w * 0.12, 0, 0, TAU); ctx.stroke();
      // 새순
      ctx.strokeStyle = '#7fae62'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(b.x + w * 0.2, b.y - h); ctx.quadraticCurveTo(b.x + w * 0.55, b.y - h - 9, b.x + w * 0.8, b.y - h - 7); ctx.stroke();
      ctx.fillStyle = '#9cc97b'; ctx.beginPath(); ctx.ellipse(b.x + w * 0.88, b.y - h - 8, 4.5, 2.6, -0.4, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      drawRespawnRing(n, b.x, b.y - h * 0.55, w + 9, now);
      ctx.restore();
    }

    function drawTree(n, now, t) {
      var b = proj(n.x, 0, n.z);
      var zz = U * cam.zoom, sxU = zz, syU = zz * 0.9;
      var s = n.scale;
      if (n.vis < 0.03) { drawStump(n, b, now); return; }
      var wf = 0.55 + 0.45 * n.vis, hf = 0.15 + 0.85 * n.vis;
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,12,.30)';
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 1, 0.95 * sxU * s * wf, 0.27 * sxU * s * wf, 0, 0, TAU); ctx.fill();
      if (gatherState && gatherState.node === n) {
        ctx.translate(b.x, b.y); ctx.rotate(Math.sin(now * 0.045) * 0.05); ctx.translate(-b.x, -b.y);
      }
      // 줄기
      var tw0 = 0.27 * sxU * s * wf, tw1 = 0.14 * sxU * s * wf;
      var trunkTop = b.y - 1.35 * syU * s * hf;
      var tg = ctx.createLinearGradient(b.x - tw0, 0, b.x + tw0, 0);
      tg.addColorStop(0, '#3a2d21'); tg.addColorStop(0.5, '#5a4635'); tg.addColorStop(1, '#6f5842');
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.moveTo(b.x - tw0 * 1.25, b.y);
      ctx.quadraticCurveTo(b.x - tw1 * 1.05, (b.y + trunkTop) / 2, b.x - tw1, trunkTop);
      ctx.lineTo(b.x + tw1, trunkTop);
      ctx.quadraticCurveTo(b.x + tw1 * 1.05, (b.y + trunkTop) / 2, b.x + tw0 * 1.25, b.y);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(30,22,15,.45)'; ctx.lineWidth = 1.2; ctx.stroke();

      // 소나무 잎 3단 (로우폴리 삼각)
      var tiers = [
        [1.12, 2.42, 1.02, '#223a2b', '#38573f', '#4c7150'],
        [1.92, 3.03, 0.78, '#26402e', '#3d5e44', '#527856'],
        [2.58, 3.56, 0.52, '#2b4633', '#436649', '#5a805b']
      ];
      for (var i = 0; i < tiers.length; i++) {
        var ti = tiers[i];
        var baseY = b.y - ti[0] * syU * s * hf;
        var apexY = b.y - ti[1] * syU * s * hf;
        var hw = ti[2] * sxU * s * wf;
        var hgt = baseY - apexY;
        ctx.beginPath();
        ctx.moveTo(b.x - hw, baseY);
        for (var j = 1; j < 8; j++) {
          var uu = -1 + j * 0.25;
          ctx.lineTo(b.x + uu * hw, baseY + (j % 2 ? hgt * 0.10 : 0));
        }
        ctx.lineTo(b.x + hw, baseY);
        ctx.lineTo(b.x, apexY);
        ctx.closePath();
        ctx.fillStyle = ti[3]; ctx.fill();
        ctx.save(); ctx.clip();
        ctx.fillStyle = ti[4]; ctx.fillRect(b.x + hw * 0.02, apexY - 4, hw + 4, hgt + 24);
        ctx.fillStyle = ti[5]; ctx.globalAlpha = 0.6;
        ctx.beginPath(); ctx.moveTo(b.x + hw * 0.42, baseY); ctx.lineTo(b.x, apexY + hgt * 0.08); ctx.lineTo(b.x + hw * 0.62, baseY - hgt * 0.30); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.restore();
        ctx.strokeStyle = 'rgba(10,20,14,.42)'; ctx.lineWidth = 1; ctx.stroke();
      }
      ctx.restore();
    }

    function drawBoulder(cx, baseY, rx, ry, seed, far, dark) {
      var cy = baseY - ry * 0.86;
      var n = 9, pts = [];
      for (var i = 0; i < n; i++) {
        var a = i / n * TAU + seed * 0.9;
        var r2 = 0.80 + 0.20 * Math.abs(Math.sin(i * 2.7 + seed * 1.3));
        pts.push([cx + Math.cos(a) * rx * r2, cy + Math.sin(a) * ry * r2]);
      }
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (var j = 1; j < n; j++) ctx.lineTo(pts[j][0], pts[j][1]);
      ctx.closePath();
      ctx.fillStyle = far ? '#566270' : '#666c74'; ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = far ? '#6d7a88' : '#868d95';
      ctx.beginPath(); ctx.moveTo(cx - rx, cy - ry * 0.2); ctx.lineTo(cx - rx * 0.2, cy - ry * 1.1); ctx.lineTo(cx + rx * 0.55, cy - ry * 0.62); ctx.lineTo(cx + rx * 0.1, cy - ry * 0.05); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = far ? '#7c8a97' : '#a3aab1';
      ctx.beginPath(); ctx.moveTo(cx - rx * 0.55, cy - ry * 0.55); ctx.lineTo(cx - rx * 0.15, cy - ry * 0.95); ctx.lineTo(cx + rx * 0.12, cy - ry * 0.58); ctx.lineTo(cx - rx * 0.28, cy - ry * 0.25); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(20,26,34,' + (0.42 * dark).toFixed(2) + ')';
      ctx.beginPath(); ctx.moveTo(cx + rx * 0.1, cy - ry * 0.1); ctx.lineTo(cx + rx * 1.2, cy - ry * 0.3); ctx.lineTo(cx + rx * 1.2, cy + ry * 1.2); ctx.lineTo(cx - rx * 0.4, cy + ry * 1.2); ctx.lineTo(cx + rx * 0.05, cy + ry * 0.35); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(86,116,70,.5)';
      ctx.beginPath(); ctx.ellipse(cx - rx * 0.42, cy + ry * 0.55, rx * 0.34, ry * 0.2, -0.3, 0, TAU); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(14,20,26,.45)'; ctx.lineWidth = 1.2; ctx.stroke();
    }

    function drawPebble(n, b, now) {
      var sxU = U * cam.zoom, s = n.scale, far = n.type === 'farrock';
      ctx.save();
      ctx.globalAlpha = 0.82;
      ctx.fillStyle = far ? '#4c5866' : '#565c63';
      ctx.beginPath(); ctx.ellipse(b.x, b.y - 0.02 * sxU * s, 0.36 * sxU * s, 0.16 * sxU * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = far ? '#6a7684' : '#787e86';
      ctx.beginPath(); ctx.ellipse(b.x - 0.12 * sxU * s, b.y - 0.12 * sxU * s, 0.14 * sxU * s, 0.1 * sxU * s, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      drawRespawnRing(n, b.x, b.y - 0.12 * sxU * s, 0.34 * sxU * s + 11, now);
      ctx.restore();
    }

    function drawRock(n, now) {
      var b = proj(n.x, 0, n.z);
      var zz = U * cam.zoom, sxU = zz, syU = zz * 0.9;
      if (n.vis < 0.03) { drawPebble(n, b, now); return; }
      var s = n.scale * (0.55 + 0.45 * n.vis);
      var far = n.type === 'farrock';
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,12,.30)';
      ctx.beginPath(); ctx.ellipse(b.x + 0.05 * sxU * s, b.y + 1, 0.92 * sxU * s, 0.28 * sxU * s, 0, 0, TAU); ctx.fill();
      if (gatherState && gatherState.node === n) { ctx.translate(b.x, b.y); ctx.rotate(Math.sin(now * 0.05) * 0.025); ctx.translate(-b.x, -b.y); }
      drawBoulder(b.x + 0.52 * sxU * s, b.y + 0.05 * syU * s, 0.33 * sxU * s, 0.30 * syU * s, n.seed + 5, far, 0.9);
      drawBoulder(b.x - 0.50 * sxU * s, b.y + 0.08 * syU * s, 0.26 * sxU * s, 0.22 * syU * s, n.seed + 9, far, 0.85);
      drawBoulder(b.x, b.y - 0.02 * syU * s, 0.74 * sxU * s, 0.64 * syU * s, n.seed, far, 1);
      ctx.restore();
    }

    function drawRoots(n, b, now) {
      var sxU = U * cam.zoom, s = n.scale;
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = 'rgba(70,83,58,.85)';
      ctx.beginPath(); ctx.ellipse(b.x, b.y, 0.24 * sxU * s, 0.10 * sxU * s, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#8a8754'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(b.x - 0.1 * sxU * s, b.y); ctx.lineTo(b.x - 0.22 * sxU * s, b.y - 0.2 * sxU * s);
      ctx.moveTo(b.x + 0.06 * sxU * s, b.y); ctx.lineTo(b.x + 0.2 * sxU * s, b.y - 0.16 * sxU * s); ctx.stroke();
      ctx.globalAlpha = 1;
      drawRespawnRing(n, b.x, b.y - 0.08 * sxU * s, 0.3 * sxU * s + 10, now);
      ctx.restore();
    }

    function drawFiber(n, now, t) {
      var b = proj(n.x, 0, n.z);
      var zz = U * cam.zoom, sxU = zz, syU = zz * 0.9;
      var s = n.scale;
      if (n.vis < 0.03) { drawRoots(n, b, now); return; }
      var wf = 0.55 + 0.45 * n.vis, hf = 0.15 + 0.85 * n.vis;
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,12,.26)';
      ctx.beginPath(); ctx.ellipse(b.x, b.y, 0.52 * sxU * s * wf, 0.15 * sxU * s * wf, 0, 0, TAU); ctx.fill();
      if (gatherState && gatherState.node === n) { ctx.translate(b.x, b.y); ctx.rotate(Math.sin(now * 0.055) * 0.06); ctx.translate(-b.x, -b.y); }
      ctx.fillStyle = '#47533a';
      ctx.beginPath(); ctx.ellipse(b.x, b.y - 0.02 * syU * s, 0.24 * sxU * s * wf, 0.12 * sxU * s * wf, 0, 0, TAU); ctx.fill();
      var cols = ['#b9a75e', '#a3914e', '#cbb96c', '#8f9c55', '#c2ae62'];
      for (var i = 0; i < 9; i++) {
        var a = -0.95 + (i / 8) * 1.9 + ((n.seed % 3) - 1) * 0.12;
        var len = (0.62 + 0.2 * ((i * 7 + n.seed) % 5) / 4) * syU * s * hf;
        var tipX = b.x + Math.sin(a) * 0.52 * sxU * s * wf + Math.sin(t * 1.5 + i) * 2.2;
        var tipY = b.y - len;
        var midX = b.x + Math.sin(a) * 0.20 * sxU * s * wf;
        ctx.strokeStyle = cols[(i + n.seed) % cols.length];
        ctx.lineWidth = Math.max(1.6, 0.055 * sxU * s * wf);
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(b.x + Math.sin(a) * 0.08 * sxU * s * wf, b.y); ctx.quadraticCurveTo(midX, b.y - len * 0.55, tipX, tipY); ctx.stroke();
        if (i % 3 === 0) { ctx.fillStyle = '#dccb86'; ctx.beginPath(); ctx.ellipse(tipX, tipY - 3, 3.4, 6, a * 0.4, 0, TAU); ctx.fill(); }
      }
      ctx.restore();
    }

    // v1: 샘물 — 거점 앞 작은 물웅덩이 (물 채집 노드)
    function drawSpring(n, now, t) {
      var b = proj(n.x, 0, n.z);
      var zz = U * cam.zoom, sxU = zz, syU = zz * 0.9;
      var s = n.scale;
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,12,.28)';
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 2, 0.98 * sxU * s, 0.44 * sxU * s, 0, 0, TAU); ctx.fill();
      // 젖은 흙 가장자리
      ctx.fillStyle = '#4d4334';
      ctx.beginPath(); ctx.ellipse(b.x, b.y, 0.92 * sxU * s, 0.41 * sxU * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#6b5c46';
      ctx.beginPath(); ctx.ellipse(b.x, b.y - 0.02 * syU * s, 0.80 * sxU * s, 0.35 * sxU * s, 0, 0, TAU); ctx.fill();
      if (n.vis > 0.03) {
        ctx.save();
        ctx.globalAlpha = 0.30 + 0.70 * n.vis;
        var wg = ctx.createRadialGradient(b.x - 0.16 * sxU * s, b.y - 0.13 * syU * s, 2, b.x, b.y, 0.78 * sxU * s);
        wg.addColorStop(0, '#a9dcee'); wg.addColorStop(0.45, '#4f93b4'); wg.addColorStop(1, '#274e68');
        ctx.fillStyle = wg;
        ctx.beginPath(); ctx.ellipse(b.x, b.y - 0.03 * syU * s, 0.72 * sxU * s, 0.30 * sxU * s, 0, 0, TAU); ctx.fill();
        // 잔물결
        var ph = (t * 0.35) % 1;
        ctx.strokeStyle = 'rgba(220,246,255,' + (0.5 * (1 - ph)).toFixed(3) + ')';
        ctx.lineWidth = 1.3;
        var rw = (0.18 + 0.36 * ph) * sxU * s;
        ctx.beginPath(); ctx.ellipse(b.x, b.y - 0.03 * syU * s, rw, rw * 0.42, 0, 0, TAU); ctx.stroke();
        // 반짝임
        ctx.fillStyle = 'rgba(255,255,255,' + (0.5 + 0.25 * Math.sin(t * 3.2)).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(b.x - 0.22 * sxU * s, b.y - 0.13 * syU * s, 0.13 * sxU * s, 0.034 * sxU * s, -0.25, 0, TAU); ctx.fill();
        ctx.restore();
      }
      // 둘레 돌 3개
      ctx.fillStyle = '#6c7279';
      ctx.beginPath(); ctx.ellipse(b.x + 0.62 * sxU * s, b.y + 0.14 * syU * s, 0.13 * sxU * s, 0.085 * sxU * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#7f858d';
      ctx.beginPath(); ctx.ellipse(b.x - 0.60 * sxU * s, b.y - 0.12 * syU * s, 0.10 * sxU * s, 0.07 * sxU * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#5c626a';
      ctx.beginPath(); ctx.ellipse(b.x + 0.40 * sxU * s, b.y - 0.22 * syU * s, 0.08 * sxU * s, 0.055 * sxU * s, 0, 0, TAU); ctx.fill();
      ctx.restore();
      drawRespawnRing(n, b.x, b.y - 0.05 * syU * s, 0.5 * sxU * s, now);
    }

    // v1: 열매 덤불 — 잎 둥치에 빨간 열매 (열매 채집 노드)
    function drawBerryBush(n, now, t) {
      var b = proj(n.x, 0, n.z);
      var zz = U * cam.zoom, sxU = zz, syU = zz * 0.9;
      var s = n.scale;
      if (n.vis < 0.03) {
        ctx.save();
        ctx.fillStyle = 'rgba(70,83,58,.85)';
        ctx.beginPath(); ctx.ellipse(b.x, b.y, 0.28 * sxU * s, 0.11 * sxU * s, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#6c5a3a'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(b.x - 0.08 * sxU * s, b.y); ctx.lineTo(b.x - 0.17 * sxU * s, b.y - 0.2 * sxU * s);
        ctx.moveTo(b.x + 0.08 * sxU * s, b.y); ctx.lineTo(b.x + 0.17 * sxU * s, b.y - 0.18 * sxU * s); ctx.stroke();
        ctx.restore();
        drawRespawnRing(n, b.x, b.y - 0.08 * sxU * s, 0.3 * sxU * s + 10, now);
        return;
      }
      var wf = 0.55 + 0.45 * n.vis, hf = 0.15 + 0.85 * n.vis;
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,12,.28)';
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 1, 0.62 * sxU * s * wf, 0.19 * sxU * s * wf, 0, 0, TAU); ctx.fill();
      if (gatherState && gatherState.node === n) { ctx.translate(b.x, b.y); ctx.rotate(Math.sin(now * 0.055) * 0.05); ctx.translate(-b.x, -b.y); }
      // 줄기
      ctx.strokeStyle = '#4d3d28'; ctx.lineWidth = Math.max(2, 0.05 * sxU * s); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - 0.1 * sxU * s * wf, b.y - 0.34 * syU * s * hf); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x + 0.14 * sxU * s * wf, b.y - 0.36 * syU * s * hf); ctx.stroke();
      // 잎 덩어리 3개
      var blobs = [[-0.26, -0.48, 0.32, '#35583a'], [0.26, -0.50, 0.30, '#2f4f35'], [0.0, -0.68, 0.36, '#3f6744']];
      for (var i = 0; i < blobs.length; i++) {
        var bb = blobs[i];
        var cx2 = b.x + bb[0] * sxU * s * wf, cy2 = b.y + bb[1] * syU * s * hf, r2 = bb[2] * sxU * s * wf;
        var lg = ctx.createRadialGradient(cx2 - r2 * 0.3, cy2 - r2 * 0.35, r2 * 0.15, cx2, cy2, r2);
        lg.addColorStop(0, '#5d8a5a'); lg.addColorStop(0.55, bb[3]); lg.addColorStop(1, '#223c29');
        ctx.fillStyle = lg;
        ctx.beginPath(); ctx.arc(cx2, cy2, r2, 0, TAU); ctx.fill();
      }
      // 빨간 열매
      var seeds = [[-0.36, -0.44], [-0.12, -0.62], [0.16, -0.52], [0.38, -0.44], [0.02, -0.82], [-0.22, -0.74], [0.24, -0.72], [0.1, -0.34]];
      for (var k = 0; k < seeds.length; k++) {
        var fx2 = b.x + seeds[k][0] * sxU * s * wf + (k % 2 ? 1.5 : -1.5), fy2 = b.y + seeds[k][1] * syU * s * hf;
        var fr = Math.max(2.2, 0.07 * sxU * s * wf);
        ctx.fillStyle = '#d9473f'; ctx.beginPath(); ctx.arc(fx2, fy2, fr, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,214,190,.8)'; ctx.beginPath(); ctx.arc(fx2 - fr * 0.3, fy2 - fr * 0.3, fr * 0.32, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }

    // ───────────────────────── 그리기: 작업대·모닥불·타는 나무 ─────────────────────────
    function drawBench() {
      var b = proj(-1.72, 0, 1.5);
      var zz = U * cam.zoom, sxU = zz, syU = zz * 0.9;
      var w = 0.58 * sxU, d = 0.30 * sxU * 0.62;
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,12,.3)';
      ctx.beginPath(); ctx.ellipse(b.x + 4, b.y + 2, w * 1.2, w * 0.36, 0, 0, TAU); ctx.fill();
      var topY = b.y - 0.46 * syU;
      ctx.fillStyle = '#453425';
      var legs = [[-0.45, 0], [0.45, 0], [-0.45, 1], [0.45, 1]];
      for (var i = 0; i < legs.length; i++) {
        var lx = b.x + legs[i][0] * sxU + (legs[i][1] ? 0.18 * sxU : 0);
        var ly = b.y + (legs[i][1] ? -0.10 * syU : 0);
        rr(ctx, lx - 0.055 * sxU, ly - 0.46 * syU, 0.11 * sxU, 0.46 * syU, 2); ctx.fill();
      }
      ctx.fillStyle = '#5e4832';
      ctx.beginPath();
      ctx.moveTo(b.x - w, topY); ctx.lineTo(b.x + w, topY); ctx.lineTo(b.x + w + d * 0.26, topY - d); ctx.lineTo(b.x - w + d * 0.26, topY - d); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#463424';
      rr(ctx, b.x - w, topY, w * 2, 0.09 * syU, 2); ctx.fill();
      ctx.strokeStyle = 'rgba(30,22,14,.5)'; ctx.lineWidth = 1; ctx.stroke();
      var ty = topY - d * 0.55;
      ctx.fillStyle = '#7c8087'; ctx.beginPath();
      ctx.ellipse(b.x - 0.28 * sxU, ty, 0.12 * sxU, 0.075 * sxU, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#9aa0a7'; ctx.beginPath(); ctx.ellipse(b.x - 0.31 * sxU, ty - 3, 0.05 * sxU, 0.03 * sxU, 0, 0, TAU); ctx.fill();
      ctx.save(); ctx.translate(b.x + 0.18 * sxU, ty - 3); ctx.rotate(-0.18);
      ctx.fillStyle = '#8b9096'; rr(ctx, -0.14 * sxU, -0.045 * sxU, 0.28 * sxU, 0.09 * sxU, 3); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#6a4b2f'; ctx.lineWidth = Math.max(3, 0.06 * sxU); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(b.x - 0.02 * sxU, ty - 5); ctx.lineTo(b.x + 0.3 * sxU, ty - 9); ctx.stroke();
      ctx.restore();
    }

    function flamePath(x, y, w, h, sway) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x - w * 1.05, y - h * 0.02, x - w * 0.95, y - h * 0.62, x + sway, y - h);
      ctx.bezierCurveTo(x + w * 0.95, y - h * 0.62, x + w * 1.05, y - h * 0.02, x, y);
      ctx.closePath();
    }
    function drawFlame(x, y, w, h, sway, cOut, cMid, cIn) {
      flamePath(x, y, w, h, sway); ctx.fillStyle = cOut; ctx.fill();
      flamePath(x, y - h * 0.03, w * 0.72, h * 0.76, sway * 1.2); ctx.fillStyle = cMid; ctx.fill();
      flamePath(x, y - h * 0.06, w * 0.44, h * 0.52, sway * 1.4); ctx.fillStyle = cIn; ctx.fill();
    }

    function drawCampfire(now, t, kk) {
      var k = kk === undefined ? fireVis : kk;
      var b = proj(FIRE_X, 0, FIRE_Z);
      var zz = U * cam.zoom, sxU = zz, syU = zz * 0.9;
      ctx.save();
      ctx.fillStyle = 'rgba(4,7,10,.36)';
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 2, 1.02 * sxU, 0.34 * sxU, 0, 0, TAU); ctx.fill();
      // 돌 8개 (뒤쪽부터)
      var stones = [];
      for (var i = 0; i < 8; i++) { var a = (i / 8) * TAU + 0.25; stones.push([Math.cos(a) * 0.55 * sxU, Math.sin(a) * 0.55 * sxU * 0.56 - 0.04 * syU]); }
      stones.sort(function (p, q) { return p[1] - q[1]; });
      for (var si = 0; si < stones.length; si++) {
        var st = stones[si], r = 0.135 * sxU;
        var sg = ctx.createLinearGradient(b.x + st[0] - r, b.y + st[1] - r, b.x + st[0] + r, b.y + st[1] + r);
        sg.addColorStop(0, '#868c93'); sg.addColorStop(0.55, '#5c6268'); sg.addColorStop(1, '#3f454b');
        ctx.fillStyle = sg;
        ctx.beginPath(); ctx.ellipse(b.x + st[0], b.y + st[1] - 0.05 * syU, r, r * 0.78, 0.2, 0, TAU); ctx.fill();
        if (k > 0.06) {
          ctx.fillStyle = 'rgba(255,150,60,' + (0.22 * k).toFixed(3) + ')';
          ctx.beginPath(); ctx.ellipse(b.x + st[0], b.y + st[1] - 0.05 * syU + r * 0.3, r * 0.8, r * 0.4, 0, 0, TAU); ctx.fill();
        }
      }
      // 숯/재 바닥
      ctx.fillStyle = k > 0.05 ? '#3a1c0d' : '#2c2b2a';
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 0.01 * syU, 0.34 * sxU, 0.19 * sxU, 0, 0, TAU); ctx.fill();
      if (k > 0.05) {
        var cg = ctx.createRadialGradient(b.x, b.y, 1, b.x, b.y, 0.34 * sxU);
        cg.addColorStop(0, 'rgba(255,190,90,' + (0.9 * Math.min(1, k * 1.6)).toFixed(3) + ')');
        cg.addColorStop(0.55, 'rgba(255,110,30,' + (0.75 * Math.min(1, k * 1.4)).toFixed(3) + ')');
        cg.addColorStop(1, 'rgba(120,40,10,0)');
        ctx.fillStyle = cg; ctx.beginPath(); ctx.ellipse(b.x, b.y, 0.34 * sxU, 0.19 * sxU, 0, 0, TAU); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(150,150,145,.28)';
        ctx.beginPath(); ctx.ellipse(b.x - 0.05 * sxU, b.y - 0.02 * syU, 0.22 * sxU, 0.11 * sxU, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(90,42,22,.35)';
        ctx.beginPath(); ctx.ellipse(b.x + 0.06 * sxU, b.y - 0.03 * syU, 0.1 * sxU, 0.05 * sxU, 0, 0, TAU); ctx.fill();
      }
      // 장작 3개
      var logs = [[-0.34, 0.02, 0.30, -0.20], [0.34, 0.02, -0.30, -0.20], [0.0, 0.12, 0.02, -0.36]];
      for (var li = 0; li < logs.length; li++) {
        var lg = logs[li];
        ctx.strokeStyle = li === 2 ? '#3f2c1d' : '#4a3524';
        ctx.lineWidth = 0.115 * sxU; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(b.x + lg[0] * sxU, b.y + lg[1] * syU); ctx.lineTo(b.x + lg[2] * sxU, b.y + lg[3] * syU); ctx.stroke();
        ctx.strokeStyle = 'rgba(126,94,62,.5)'; ctx.lineWidth = 0.035 * sxU;
        ctx.beginPath(); ctx.moveTo(b.x + lg[0] * sxU, b.y + lg[1] * syU - 0.02 * syU); ctx.lineTo(b.x + lg[2] * sxU, b.y + lg[3] * syU - 0.02 * syU); ctx.stroke();
      }
      // 불꽃
      if (k > 0.02) {
        var flick = 1 + 0.10 * Math.sin(t * 9.3) + 0.06 * Math.sin(t * 17.1 + 1.3) + 0.04 * Math.sin(t * 29.7);
        var burst = fireBurst > 0 ? 1 + fireBurst * 0.9 : 1;
        var fs = (0.5 + 0.62 * k) * flick * burst;
        var fx = b.x + Math.sin(t * 6.3) * 0.03 * sxU;
        var fy = b.y - 0.06 * syU;
        var fw = 0.30 * sxU * fs, fh = 0.90 * syU * fs;
        // 가까운 바닥 주황 빛
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.28 * Math.min(1, k * 1.6);
        var fgl = ctx.createRadialGradient(fx, fy - fh * 0.4, 2, fx, fy - fh * 0.4, 2.4 * sxU * (0.55 + 0.45 * fs));
        fgl.addColorStop(0, 'rgba(255,170,80,.9)'); fgl.addColorStop(0.5, 'rgba(255,120,40,.35)'); fgl.addColorStop(1, 'rgba(255,100,20,0)');
        ctx.fillStyle = fgl; ctx.beginPath(); ctx.arc(fx, fy - fh * 0.4, 2.4 * sxU * (0.55 + 0.45 * fs), 0, TAU); ctx.fill();
        ctx.restore();
        drawFlame(fx - fw * 0.46, fy, fw * 0.54, fh * 0.6, Math.sin(t * 7 + 1) * fw * 0.2, 'rgba(255,106,28,.86)', 'rgba(255,164,54,.9)', 'rgba(255,225,140,.9)');
        drawFlame(fx + fw * 0.48, fy, fw * 0.5, fh * 0.55, Math.sin(t * 6.3 + 2) * fw * 0.2, 'rgba(255,106,28,.86)', 'rgba(255,164,54,.9)', 'rgba(255,225,140,.9)');
        drawFlame(fx, fy, fw, fh, Math.sin(t * 5.8) * fw * 0.22, 'rgba(255,106,28,.92)', 'rgba(255,164,54,.95)', 'rgba(255,225,140,.97)');
        ctx.fillStyle = 'rgba(255,246,212,.85)';
        ctx.beginPath(); ctx.ellipse(fx, fy - fh * 0.22, fw * 0.2, fh * 0.2, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }

    // v3: 전진 거점 — 천막 + 작은 모닥불 (세워졌을 때만)
    function drawOutpost(now, t) {
      if (!C.outpostBuilt(state)) return;
      var zz = U * cam.zoom, sxU = zz, syU = zz * 0.9;
      var b = proj(OUT_X, 0, OUT_Z);
      ctx.save();
      ctx.fillStyle = 'rgba(4,7,10,.34)';
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 2, 1.28 * sxU, 0.42 * sxU, 0, 0, TAU); ctx.fill();
      // 장대 두 개
      ctx.strokeStyle = '#5a4735'; ctx.lineWidth = 0.07 * sxU; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(b.x - 0.42 * sxU, b.y); ctx.lineTo(b.x - 0.12 * sxU, b.y - 1.95 * syU); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(b.x + 0.42 * sxU, b.y); ctx.lineTo(b.x + 0.12 * sxU, b.y - 1.95 * syU); ctx.stroke();
      // 천막 (가죽 원뿔)
      var tg = ctx.createLinearGradient(b.x - 0.8 * sxU, b.y - 1.5 * syU, b.x + 0.8 * sxU, b.y);
      tg.addColorStop(0, '#9a7f5c'); tg.addColorStop(0.5, '#85694a'); tg.addColorStop(1, '#5e4831');
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.moveTo(b.x - 0.86 * sxU, b.y + 0.02 * syU);
      ctx.quadraticCurveTo(b.x - 0.5 * sxU, b.y - 0.86 * syU, b.x - 0.12 * sxU, b.y - 1.62 * syU);
      ctx.quadraticCurveTo(b.x + 0.5 * sxU, b.y - 0.86 * syU, b.x + 0.86 * sxU, b.y + 0.02 * syU);
      ctx.quadraticCurveTo(b.x, b.y + 0.2 * syU, b.x - 0.86 * sxU, b.y + 0.02 * syU);
      ctx.closePath(); ctx.fill();
      // 문 (어두운 입구)
      ctx.fillStyle = 'rgba(26,18,12,.86)';
      ctx.beginPath();
      ctx.moveTo(b.x - 0.26 * sxU, b.y + 0.04 * syU);
      ctx.quadraticCurveTo(b.x - 0.12 * sxU, b.y - 0.5 * syU, b.x, b.y - 0.78 * syU);
      ctx.quadraticCurveTo(b.x + 0.14 * sxU, b.y - 0.5 * syU, b.x + 0.26 * sxU, b.y + 0.04 * syU);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(60,40,26,.5)'; ctx.lineWidth = 0.05 * sxU;
      ctx.beginPath(); ctx.moveTo(b.x - 0.52 * sxU, b.y - 0.55 * syU); ctx.quadraticCurveTo(b.x, b.y - 0.4 * syU, b.x + 0.52 * sxU, b.y - 0.55 * syU); ctx.stroke();
      // 작은 모닥불
      var fb = proj(OUT_X + 0.95, 0, OUT_Z + 0.3);
      var k = state.opened ? (state.camp === 'outpost' ? Math.min(1, state.fire / D.fire.max) : Math.min(1, state.fire / D.fire.max) * 0.42) : 0;
      for (var i = 0; i < 6; i++) {
        var a = (i / 6) * TAU + 0.2;
        ctx.fillStyle = i % 2 ? '#6e747a' : '#5a6066';
        ctx.beginPath(); ctx.ellipse(fb.x + Math.cos(a) * 0.24 * sxU, fb.y + Math.sin(a) * 0.13 * sxU, 0.09 * sxU, 0.06 * sxU, 0.2, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = k > 0.05 ? '#3a1c0d' : '#2c2b2a';
      ctx.beginPath(); ctx.ellipse(fb.x, fb.y, 0.17 * sxU, 0.09 * sxU, 0, 0, TAU); ctx.fill();
      if (k > 0.02) {
        var flick = 1 + 0.10 * Math.sin(t * 8.7) + 0.05 * Math.sin(t * 15.3 + 0.7);
        var fs = (0.5 + 0.62 * k) * flick;
        var fy = fb.y - 0.03 * syU;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.24 * Math.min(1, k * 1.6);
        var gl = ctx.createRadialGradient(fb.x, fy - 0.4 * syU * fs, 2, fb.x, fy - 0.4 * syU * fs, 1.3 * sxU * fs);
        gl.addColorStop(0, 'rgba(255,170,80,.9)'); gl.addColorStop(1, 'rgba(255,100,20,0)');
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(fb.x, fy - 0.4 * syU * fs, 1.3 * sxU * fs, 0, TAU); ctx.fill();
        ctx.restore();
        drawFlame(fb.x, fy, 0.28 * sxU * fs, 0.52 * syU * fs, Math.sin(t * 5.8) * 0.05 * sxU, 'rgba(255,106,28,.92)', 'rgba(255,164,54,.95)', 'rgba(255,225,140,.97)');
      }
      ctx.restore();
    }

    var BURN_SPECS = [
      [0, 2.68, 0.44, 0.98, 0], [0.05, 3.02, 0.30, 0.76, 1], [0, 3.22, 0.18, 0.52, 2],
      [0.66, 2.3, 0.27, 0.70, 0], [-0.54, 2.42, 0.25, 0.65, 1], [0.17, 1.5, 0.25, 0.62, 2], [-0.14, 1.12, 0.20, 0.50, 0]
    ];
    var BURN_COLS = [
      ['rgba(255,106,28,.92)', 'rgba(255,162,52,.95)', 'rgba(255,224,138,.96)'],
      ['rgba(255,122,34,.92)', 'rgba(255,162,52,.95)', 'rgba(255,224,138,.96)'],
      ['rgba(255,138,40,.92)', 'rgba(255,162,52,.95)', 'rgba(255,224,138,.96)']
    ];
    function drawBurnTree(now, t) {
      var b = proj(BURN_X, 0, BURN_Z);
      var zz = U * cam.zoom, sxU = zz, syU = zz * 0.9;
      var amt = burnAmt;
      function pt(wx, wy, wz) { return [b.x + ((wx || 0) + (wz || 0) * 0.11) * sxU, b.y - wy * syU + ((wz || 0) * 0.62 * sxU)]; }
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,12,.34)';
      ctx.beginPath(); ctx.ellipse(b.x + 0.05 * sxU, b.y + 2, 1.05 * sxU, 0.36 * sxU, 0, 0, TAU); ctx.fill();
      // 탄 줄기
      var t0 = pt(0, 0), t1 = pt(0, 2.3);
      var g = ctx.createLinearGradient(b.x - 0.34 * sxU, 0, b.x + 0.34 * sxU, 0);
      g.addColorStop(0, '#221b16'); g.addColorStop(0.5, '#3a2f26'); g.addColorStop(1, '#2b231c');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(t0[0] - 0.38 * sxU, t0[1]);
      ctx.quadraticCurveTo(t1[0] - 0.22 * sxU, (t0[1] + t1[1]) / 2, t1[0] - 0.19 * sxU, t1[1]);
      ctx.lineTo(t1[0] + 0.19 * sxU, t1[1]);
      ctx.quadraticCurveTo(t1[0] + 0.22 * sxU, (t0[1] + t1[1]) / 2, t0[0] + 0.38 * sxU, t0[1]);
      ctx.closePath(); ctx.fill();
      // 가지 3개
      var branches = [[[0, 1.62], [0.58, 2.12], 0.11], [[0, 1.8], [-0.52, 2.36], 0.10], [[0.04, 2.1], [0.2, 2.82], 0.075]];
      ctx.strokeStyle = '#2f2620'; ctx.lineCap = 'round';
      for (var bi = 0; bi < branches.length; bi++) {
        var p0 = pt(branches[bi][0][0], branches[bi][0][1]), p1 = pt(branches[bi][1][0], branches[bi][1][1]);
        ctx.lineWidth = branches[bi][2] * sxU;
        ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
      }
      // 타고 있는 균열
      if (amt > 0.04) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(255,120,40,' + Math.min(1, amt * 1.6).toFixed(3) + ')';
        ctx.lineWidth = Math.max(1.5, 0.035 * sxU); ctx.shadowColor = 'rgba(255,120,30,.9)'; ctx.shadowBlur = 12;
        var cracks = [
          [[0, 0.5], [0.06, 0.9], [-0.03, 1.3], [0.04, 1.75]], [[0.14, 1.0], [0.22, 1.4]],
          [[-0.12, 1.2], [-0.18, 1.55]], [[0.05, 1.9], [0.16, 2.2]]
        ];
        for (var ci = 0; ci < cracks.length; ci++) {
          ctx.beginPath();
          for (var k2 = 0; k2 < cracks[ci].length; k2++) {
            var cp = pt(cracks[ci][k2][0], cracks[ci][k2][1]);
            if (k2 === 0) ctx.moveTo(cp[0], cp[1]); else ctx.lineTo(cp[0], cp[1]);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
      // 불꽃 덩어리 7개
      if (amt > 0.02) {
        for (var i = 0; i < BURN_SPECS.length; i++) {
          var sp = BURN_SPECS[i];
          var ph = i * 1.7;
          var sc = amt * (1 + 0.16 * Math.sin(t * (8 + (i % 3)) + ph) + 0.08 * Math.sin(t * 19 + ph * 2));
          if (sc < 0.04) continue;
          var p = pt(sp[0] + Math.sin(t * 5 + ph) * 0.03, sp[1], 0);
          var fw = sp[2] * sxU * 0.62 * sc;
          var fh = sp[3] * syU * 0.92 * sc;
          var cols = BURN_COLS[sp[4]];
          drawFlame(p[0], p[1] + fh * 0.42, fw, fh * 1.35, Math.sin(t * 6.5 + ph) * fw * 0.3, cols[0], cols[1], cols[2]);
        }
      }
      ctx.restore();
    }

    // ───────────────────────── 그리기: 사람·들토끼 ─────────────────────────
    function easeLunge(rem) { return Math.sin(Math.PI * clamp(1 - rem, 0, 1)); }

    function drawCharacter(now, t) {
      var zz = U * cam.zoom;
      var cs = zz * 1.38;
      var p = easeLunge(charFx.lunge);
      var baseX = state.camp === 'outpost' ? OUT_CHAR_X : CHAR_X;
      var baseZ = state.camp === 'outpost' ? OUT_CHAR_Z : CHAR_Z;
      var wx = baseX - p * 0.95;
      var hop = p * 0.16;
      if (charFx.flee > 0) wx += (1 - charFx.flee) * 2.2;
      var b = proj(wx, hop, baseZ);
      var gb = proj(wx, 0, baseZ);
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,12,.34)';
      ctx.beginPath(); ctx.ellipse(gb.x, gb.y + 2, 0.42 * cs * (1 - p * 0.3), 0.13 * cs, 0, 0, TAU); ctx.fill();
      ctx.translate(b.x, b.y);
      var bob = Math.sin(t * 1.9) * cs * 0.012;
      if (state.crawling) {
        // v1: 탈진(기어가기) — 엎드려 낮게 엉금엉금 기는 자세
        var crawlSwing = Math.sin(t * 3.6);
        ctx.translate(0, 0.03 * cs);
        ctx.rotate(1.24 + crawlSwing * 0.045);
        ctx.translate(crawlSwing * 0.035 * cs, 0);
        bob = 0;
      } else {
        // v2: 다칠수록(지침→숨 참→위태로움) 자세가 굽고 내려앉는다
        var moodH = C.hpMood(state.hp, C.maxHpOf(state)).hunch;
        if (moodH > 0) {
          ctx.translate(0, moodH * 0.035 * cs);
          ctx.rotate(moodH * 0.085 + Math.sin(t * 1.4) * 0.012 * moodH);
          ctx.scale(1, 1 - moodH * 0.055);
        }
      }
      if (charFx.hit > 0) ctx.rotate(Math.sin(now * 0.05) * 0.10 * charFx.hit);
      ctx.translate(0, bob);
      // 다리
      ctx.fillStyle = '#4b3c30';
      rr(ctx, -0.17 * cs, -0.34 * cs, 0.14 * cs, 0.34 * cs, 3); ctx.fill();
      rr(ctx, 0.03 * cs, -0.34 * cs, 0.14 * cs, 0.34 * cs, 3); ctx.fill();
      // v3: 종족 의복 — 거인 가죽 망토는 어깨 뒤로 두르고, 소인 털 조끼·평인 균형 의복은 몸통에 두른다
      var wornCloth = C.clothingOf(state);
      if (wornCloth && wornCloth.tribe === 'giant') {
        ctx.fillStyle = '#5a4230';
        ctx.beginPath();
        ctx.moveTo(-0.34 * cs, -0.84 * cs); ctx.quadraticCurveTo(-0.52 * cs, -0.5 * cs, -0.44 * cs, -0.2 * cs);
        ctx.lineTo(0.4 * cs, -0.22 * cs); ctx.quadraticCurveTo(0.5 * cs, -0.54 * cs, 0.34 * cs, -0.84 * cs);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#4a3526';
        ctx.beginPath(); ctx.moveTo(0.3 * cs, -0.82 * cs); ctx.quadraticCurveTo(0.56 * cs, -0.5 * cs, 0.5 * cs, -0.2 * cs);
        ctx.lineTo(0.34 * cs, -0.24 * cs); ctx.quadraticCurveTo(0.42 * cs, -0.52 * cs, 0.26 * cs, -0.8 * cs); ctx.closePath(); ctx.fill();
      }
      // 몸통 (가죽 옷)
      var bg = ctx.createLinearGradient(-0.3 * cs, 0, 0.3 * cs, 0);
      bg.addColorStop(0, '#63492f'); bg.addColorStop(0.45, '#876545'); bg.addColorStop(1, '#6b4f34');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(-0.28 * cs, -0.30 * cs); ctx.quadraticCurveTo(-0.24 * cs, -0.62 * cs, -0.16 * cs, -0.86 * cs);
      ctx.lineTo(0.16 * cs, -0.86 * cs); ctx.quadraticCurveTo(0.24 * cs, -0.62 * cs, 0.28 * cs, -0.30 * cs);
      ctx.closePath(); ctx.fill();
      // 허리띠
      ctx.strokeStyle = '#3a2a1c'; ctx.lineWidth = 0.05 * cs;
      ctx.beginPath(); ctx.moveTo(-0.25 * cs, -0.42 * cs); ctx.lineTo(0.25 * cs, -0.42 * cs); ctx.stroke();
      ctx.fillStyle = '#c9a25b'; ctx.beginPath(); ctx.arc(0.02 * cs, -0.42 * cs, 0.035 * cs, 0, TAU); ctx.fill();
      if (wornCloth && wornCloth.tribe === 'dwarf') {
        ctx.fillStyle = 'rgba(196,166,116,.92)';
        ctx.beginPath(); ctx.moveTo(-0.27 * cs, -0.42 * cs); ctx.quadraticCurveTo(-0.24 * cs, -0.7 * cs, -0.16 * cs, -0.84 * cs);
        ctx.lineTo(0.16 * cs, -0.84 * cs); ctx.quadraticCurveTo(0.24 * cs, -0.7 * cs, 0.27 * cs, -0.42 * cs); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#7a5f3a'; ctx.lineWidth = 0.02 * cs;
        for (var fl = -2; fl <= 2; fl++) { ctx.beginPath(); ctx.moveTo(fl * 0.09 * cs, -0.8 * cs); ctx.lineTo(fl * 0.1 * cs, -0.46 * cs); ctx.stroke(); }
      } else if (wornCloth && wornCloth.tribe === 'human') {
        ctx.strokeStyle = 'rgba(214,186,128,.9)'; ctx.lineWidth = 0.075 * cs; ctx.lineCap = 'butt';
        ctx.beginPath(); ctx.moveTo(-0.24 * cs, -0.78 * cs); ctx.lineTo(0.22 * cs, -0.44 * cs); ctx.stroke();
        ctx.strokeStyle = 'rgba(120,90,52,.8)'; ctx.lineWidth = 0.02 * cs;
        ctx.beginPath(); ctx.moveTo(-0.26 * cs, -0.74 * cs); ctx.lineTo(0.2 * cs, -0.4 * cs); ctx.stroke();
      }
      // 왼팔
      ctx.strokeStyle = '#6b4f34'; ctx.lineWidth = 0.115 * cs; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-0.21 * cs, -0.80 * cs); ctx.quadraticCurveTo(-0.34 * cs, -0.62 * cs, -0.30 * cs, -0.44 * cs); ctx.stroke();
      // 오른팔
      ctx.beginPath(); ctx.moveTo(0.21 * cs, -0.80 * cs); ctx.quadraticCurveTo(0.34 * cs, -0.64 * cs, 0.32 * cs, -0.48 * cs); ctx.stroke();
      // 돌도끼
      if (state.axeEquipped) {
        ctx.save();
        ctx.translate(0.33 * cs, -0.48 * cs);
        var swing = charFx.lunge > 0.05 ? Math.sin(Math.PI * clamp(1 - charFx.lunge, 0, 1)) : 0;
        ctx.rotate(-1.15 * swing);
        ctx.strokeStyle = '#6a4b2f'; ctx.lineWidth = 0.05 * cs; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0.12 * cs, -0.62 * cs); ctx.stroke();
        ctx.fillStyle = '#8b9096';
        ctx.beginPath(); ctx.moveTo(0.06 * cs, -0.62 * cs); ctx.lineTo(0.30 * cs, -0.58 * cs); ctx.lineTo(0.28 * cs, -0.42 * cs); ctx.lineTo(0.10 * cs, -0.48 * cs); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#aab0b7';
        ctx.beginPath(); ctx.moveTo(0.30 * cs, -0.58 * cs); ctx.lineTo(0.37 * cs, -0.53 * cs); ctx.lineTo(0.28 * cs, -0.42 * cs); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      // 털깃 옷깃
      ctx.fillStyle = '#b69c7d';
      ctx.beginPath(); ctx.ellipse(0, -0.855 * cs, 0.25 * cs, 0.085 * cs, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#9c8467';
      ctx.beginPath(); ctx.ellipse(0, -0.83 * cs, 0.21 * cs, 0.045 * cs, 0, 0, TAU); ctx.fill();
      // 머리
      var hg = ctx.createRadialGradient(-0.06 * cs, -1.07 * cs, 0.02 * cs, 0, -0.99 * cs, 0.24 * cs);
      hg.addColorStop(0, '#eac6a0'); hg.addColorStop(0.6, '#d9b48e'); hg.addColorStop(1, '#b8906c');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.arc(0, -0.995 * cs, 0.185 * cs, 0, TAU); ctx.fill();
      // 머리카락 덮개
      ctx.fillStyle = '#35271d';
      ctx.beginPath();
      ctx.arc(0, -1.0 * cs, 0.195 * cs, Math.PI * 1.02, Math.PI * 1.98);
      ctx.quadraticCurveTo(0.08 * cs, -1.085 * cs, 0, -1.075 * cs);
      ctx.quadraticCurveTo(-0.1 * cs, -1.085 * cs, -0.175 * cs, -0.96 * cs);
      ctx.closePath(); ctx.fill();
      // 눈
      ctx.fillStyle = '#241a12';
      ctx.beginPath(); ctx.arc(-0.065 * cs, -0.985 * cs, 0.026 * cs, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(0.065 * cs, -0.985 * cs, 0.026 * cs, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.beginPath(); ctx.arc(-0.056 * cs, -0.995 * cs, 0.009 * cs, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(0.074 * cs, -0.995 * cs, 0.009 * cs, 0, TAU); ctx.fill();
      // 입
      ctx.strokeStyle = 'rgba(90,50,35,.75)'; ctx.lineWidth = Math.max(1, 0.014 * cs); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, -0.94 * cs, 0.045 * cs, 0.25, Math.PI - 0.25); ctx.stroke();
      ctx.restore();
      // 피격 붉은 기운
      if (charFx.hit > 0.02) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        var rg = ctx.createRadialGradient(b.x, b.y - 0.6 * cs, 2, b.x, b.y - 0.6 * cs, 0.85 * cs);
        rg.addColorStop(0, 'rgba(255,90,55,' + (charFx.hit * 0.55).toFixed(3) + ')'); rg.addColorStop(1, 'rgba(255,60,30,0)');
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(b.x, b.y - 0.6 * cs, 0.85 * cs, 0, TAU); ctx.fill(); ctx.restore();
      }
    }

    function drawRabbit(now, t) {
      if (!rabbitVisible) return;
      var zz = U * cam.zoom, cs = zz * 1.34;
      var p = easeLunge(rabbitFx.lunge);
      var charge = rabbitFx.lungeKind === 'charge';
      var wx = RABBIT_X + p * (charge ? 0.95 : 0.5);
      var hopY = p * (charge ? 0.55 : 0.12);
      if (rabbitFx.flee > 0) wx -= (1 - rabbitFx.flee) * 1.9;
      var visF = rabbitFx.dissolve > 0 ? rabbitFx.dissolve : 1;
      var b = proj(wx, hopY, RABBIT_Z);
      var gb = proj(wx, 0, RABBIT_Z);
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,12,.32)';
      ctx.beginPath(); ctx.ellipse(gb.x, gb.y + 2, 0.46 * cs * (1 - hopY * 0.4), 0.14 * cs, 0, 0, TAU); ctx.fill();
      ctx.translate(b.x, b.y);
      var sc = visF * (0.96 + 0.04 * Math.sin(t * 5.2) * (1 - p));
      ctx.scale(sc, sc);
      ctx.globalAlpha = clamp(visF * 1.5, 0, 1);
      if (rabbitFx.hit > 0) ctx.rotate(Math.sin(now * 0.06) * 0.2 * rabbitFx.hit);
      else if (rabbitFx.stagger > 0) ctx.rotate(Math.sin(now * 0.022) * 0.15);
      var telegraph = battle.active && battle.b && battle.b.phase === 'choose' && C.battleIntent(battle.b).type === 'charge';
      if (telegraph) { var crouch = 1 - 0.05 - 0.03 * Math.sin(t * 14); ctx.scale(1 / crouch, crouch); }

      var fur = '#968875', furD = '#7a6e5d', light = '#c7b8a2', earIn = '#c08b83';
      // 꼬리
      ctx.fillStyle = light; ctx.beginPath(); ctx.arc(-0.30 * cs, -0.40 * cs, 0.115 * cs, 0, TAU); ctx.fill();
      // 몸통
      var bg = ctx.createRadialGradient(0.05 * cs, -0.52 * cs, 0.05 * cs, 0, -0.4 * cs, 0.42 * cs);
      bg.addColorStop(0, '#b3a48f'); bg.addColorStop(0.55, fur); bg.addColorStop(1, furD);
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.ellipse(0, -0.40 * cs, 0.34 * cs, 0.31 * cs, 0, 0, TAU); ctx.fill();
      // 배
      ctx.fillStyle = 'rgba(214,200,180,.7)';
      ctx.beginPath(); ctx.ellipse(0.12 * cs, -0.33 * cs, 0.2 * cs, 0.17 * cs, 0.1, 0, TAU); ctx.fill();
      // 발
      ctx.fillStyle = furD;
      ctx.beginPath(); ctx.ellipse(0.05 * cs, -0.06 * cs, 0.19 * cs, 0.085 * cs, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = fur;
      ctx.beginPath(); ctx.ellipse(0.24 * cs, -0.07 * cs, 0.11 * cs, 0.06 * cs, 0, 0, TAU); ctx.fill();
      // 머리
      var hx = 0.23 * cs, hy = -0.66 * cs;
      ctx.save(); ctx.translate(hx - 0.05 * cs, hy - 0.12 * cs); ctx.rotate(-0.24);
      ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(0, -0.2 * cs, 0.075 * cs, 0.24 * cs, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = earIn; ctx.beginPath(); ctx.ellipse(0.012 * cs, -0.2 * cs, 0.035 * cs, 0.16 * cs, 0, 0, TAU); ctx.fill();
      ctx.restore();
      ctx.save(); ctx.translate(hx + 0.07 * cs, hy - 0.11 * cs); ctx.rotate(0.2);
      ctx.fillStyle = furD; ctx.beginPath(); ctx.ellipse(0, -0.19 * cs, 0.07 * cs, 0.22 * cs, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = earIn; ctx.beginPath(); ctx.ellipse(0.01 * cs, -0.19 * cs, 0.032 * cs, 0.145 * cs, 0, 0, TAU); ctx.fill();
      ctx.restore();
      var hg = ctx.createRadialGradient(hx + 0.04 * cs, hy - 0.06 * cs, 0.03 * cs, hx, hy, 0.25 * cs);
      hg.addColorStop(0, '#b3a48f'); hg.addColorStop(0.6, fur); hg.addColorStop(1, furD);
      ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(hx, hy, 0.215 * cs, 0, TAU); ctx.fill();
      // 볼
      ctx.fillStyle = 'rgba(222,206,186,.75)'; ctx.beginPath(); ctx.ellipse(hx + 0.09 * cs, hy + 0.05 * cs, 0.11 * cs, 0.085 * cs, 0, 0, TAU); ctx.fill();
      // 눈
      ctx.fillStyle = '#221913'; ctx.beginPath(); ctx.arc(hx + 0.12 * cs, hy - 0.015 * cs, 0.032 * cs, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(hx + 0.128 * cs, hy - 0.026 * cs, 0.011 * cs, 0, TAU); ctx.fill();
      // 코
      ctx.fillStyle = '#c08b83'; ctx.beginPath(); ctx.ellipse(hx + 0.215 * cs, hy + 0.075 * cs, 0.03 * cs, 0.024 * cs, 0, 0, TAU); ctx.fill();
      // 수염
      ctx.strokeStyle = 'rgba(255,240,225,.4)'; ctx.lineWidth = Math.max(1, 0.008 * cs);
      ctx.beginPath(); ctx.moveTo(hx + 0.2 * cs, hy + 0.1 * cs); ctx.lineTo(hx + 0.32 * cs, hy + 0.14 * cs);
      ctx.moveTo(hx + 0.2 * cs, hy + 0.11 * cs); ctx.lineTo(hx + 0.31 * cs, hy + 0.2 * cs); ctx.stroke();
      ctx.restore();
      // 피격 번쩍임
      if (rabbitFx.hit > 0.02) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        var rg = ctx.createRadialGradient(b.x, b.y - 0.5 * cs, 2, b.x, b.y - 0.5 * cs, 0.9 * cs);
        rg.addColorStop(0, 'rgba(255,236,200,' + (rabbitFx.hit * 0.6).toFixed(3) + ')'); rg.addColorStop(1, 'rgba(255,180,100,0)');
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(b.x, b.y - 0.5 * cs, 0.9 * cs, 0, TAU); ctx.fill(); ctx.restore();
      }
    }

    // v3: 야생 멧돼지 — 들토끼 자리에서 검은 갈색의 묵직한 몸집으로 그린다
    function drawBoar(now, t) {
      if (!rabbitVisible) return;
      var zz = U * cam.zoom, cs = zz * 1.78;
      var p = easeLunge(rabbitFx.lunge);
      var charge = rabbitFx.lungeKind === 'charge';
      var wx = RABBIT_X + p * (charge ? 1.0 : 0.55);
      var hopY = p * (charge ? 0.42 : 0.1);
      if (rabbitFx.flee > 0) wx -= (1 - rabbitFx.flee) * 1.9;
      var visF = rabbitFx.dissolve > 0 ? rabbitFx.dissolve : 1;
      var b = proj(wx, hopY, RABBIT_Z);
      var gb = proj(wx, 0, RABBIT_Z);
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,12,.34)';
      ctx.beginPath(); ctx.ellipse(gb.x, gb.y + 2, 0.52 * cs * (1 - hopY * 0.4), 0.15 * cs, 0, 0, TAU); ctx.fill();
      ctx.translate(b.x, b.y);
      var sc = visF * (0.97 + 0.03 * Math.sin(t * 4.6) * (1 - p));
      ctx.scale(sc, sc);
      ctx.globalAlpha = clamp(visF * 1.5, 0, 1);
      if (rabbitFx.hit > 0) ctx.rotate(Math.sin(now * 0.06) * 0.16 * rabbitFx.hit);
      else if (rabbitFx.stagger > 0) ctx.rotate(Math.sin(now * 0.022) * 0.13);
      var telegraph = battle.active && battle.b && battle.b.phase === 'choose' && C.battleIntent(battle.b).type === 'charge';
      if (telegraph) { var crouch = 1 - 0.06 - 0.03 * Math.sin(t * 14); ctx.scale(1 / crouch, crouch); }
      var fur = '#4f3d2e', furD = '#3a2c21', furL = '#6d5844';
      // 다리 4개
      ctx.fillStyle = furD;
      [[-0.26, 0.02], [-0.1, 0.06], [0.2, 0.05], [0.34, 0.01]].forEach(function (lp) {
        rr(ctx, lp[0] * cs - 0.055 * cs, -0.24 * cs, 0.11 * cs, 0.26 * cs, 2); ctx.fill();
      });
      // 몸통
      var bg = ctx.createRadialGradient(0.02 * cs, -0.48 * cs, 0.05 * cs, 0, -0.38 * cs, 0.46 * cs);
      bg.addColorStop(0, furL); bg.addColorStop(0.55, fur); bg.addColorStop(1, furD);
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.ellipse(0, -0.4 * cs, 0.4 * cs, 0.29 * cs, -0.04, 0, TAU); ctx.fill();
      // 등털
      ctx.fillStyle = furD;
      for (var sp = 0; sp < 6; sp++) {
        var sx = (-0.3 + sp * 0.11) * cs;
        ctx.beginPath(); ctx.moveTo(sx - 0.05 * cs, -0.62 * cs); ctx.lineTo(sx, -0.74 * cs); ctx.lineTo(sx + 0.05 * cs, -0.62 * cs); ctx.closePath(); ctx.fill();
      }
      // 꼬리
      ctx.strokeStyle = furD; ctx.lineWidth = 0.035 * cs; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-0.38 * cs, -0.5 * cs); ctx.quadraticCurveTo(-0.5 * cs, -0.56 * cs, -0.46 * cs, -0.66 * cs); ctx.stroke();
      // 머리
      var hx = 0.33 * cs, hy = -0.5 * cs;
      var hg = ctx.createRadialGradient(hx + 0.04 * cs, hy - 0.05 * cs, 0.03 * cs, hx, hy, 0.24 * cs);
      hg.addColorStop(0, furL); hg.addColorStop(0.6, fur); hg.addColorStop(1, furD);
      ctx.fillStyle = hg; ctx.beginPath(); ctx.ellipse(hx, hy, 0.22 * cs, 0.2 * cs, 0.15, 0, TAU); ctx.fill();
      // 귀
      ctx.fillStyle = furD;
      ctx.beginPath(); ctx.moveTo(hx - 0.1 * cs, hy - 0.16 * cs); ctx.lineTo(hx - 0.16 * cs, hy - 0.3 * cs); ctx.lineTo(hx - 0.02 * cs, hy - 0.2 * cs); ctx.closePath(); ctx.fill();
      // 주둥이
      ctx.fillStyle = '#7a6450';
      ctx.beginPath(); ctx.ellipse(hx + 0.2 * cs, hy + 0.07 * cs, 0.11 * cs, 0.085 * cs, 0.1, 0, TAU); ctx.fill();
      ctx.fillStyle = '#3a2c21';
      ctx.beginPath(); ctx.ellipse(hx + 0.24 * cs, hy + 0.08 * cs, 0.03 * cs, 0.04 * cs, 0.1, 0, TAU); ctx.fill();
      // 엄니
      ctx.fillStyle = '#efe6d0';
      ctx.beginPath(); ctx.moveTo(hx + 0.2 * cs, hy + 0.13 * cs); ctx.quadraticCurveTo(hx + 0.3 * cs, hy + 0.14 * cs, hx + 0.3 * cs, hy - 0.02 * cs);
      ctx.quadraticCurveTo(hx + 0.25 * cs, hy + 0.08 * cs, hx + 0.18 * cs, hy + 0.1 * cs); ctx.closePath(); ctx.fill();
      // 눈
      ctx.fillStyle = '#1e1610'; ctx.beginPath(); ctx.arc(hx + 0.06 * cs, hy - 0.05 * cs, 0.032 * cs, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,190,120,.9)'; ctx.beginPath(); ctx.arc(hx + 0.07 * cs, hy - 0.06 * cs, 0.011 * cs, 0, TAU); ctx.fill();
      ctx.restore();
      if (rabbitFx.hit > 0.02) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        var rg = ctx.createRadialGradient(b.x, b.y - 0.5 * cs, 2, b.x, b.y - 0.5 * cs, 0.95 * cs);
        rg.addColorStop(0, 'rgba(255,236,200,' + (rabbitFx.hit * 0.6).toFixed(3) + ')'); rg.addColorStop(1, 'rgba(255,180,100,0)');
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(b.x, b.y - 0.5 * cs, 0.95 * cs, 0, TAU); ctx.fill(); ctx.restore();
      }
    }

    // ───────────────────────── 그리기: 전투 연출 보조 ─────────────────────────
    function drawBattleFX(now, t) {
      var zz = U * cam.zoom;
      // 공격 베기 궤적
      if (charFx.lunge > 0.02) {
        var prog = 1 - charFx.lunge;
        var a = Math.sin(Math.PI * prog);
        var rp = proj(RABBIT_X, 0.55, RABBIT_Z);
        var cs = zz * 1.34;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(255,238,200,' + (a * 0.85).toFixed(3) + ')';
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(3, 0.07 * cs * a);
        ctx.shadowColor = 'rgba(255,190,90,.9)'; ctx.shadowBlur = 14 * a;
        var sweep = -1.3 + prog * 2.4;
        ctx.beginPath(); ctx.arc(rp.x, rp.y, 0.55 * cs, sweep - 0.5, sweep + 0.75); ctx.stroke();
        ctx.restore();
      }
      // 방어 막
      if (charFx.guard > 0.02) {
        var cp = proj(charPos2d().x, 0.62, charPos2d().z);
        var cs2 = zz * 1.38;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        var ga = Math.min(1, charFx.guard * 1.4);
        ctx.strokeStyle = 'rgba(158,206,246,' + (0.85 * ga).toFixed(3) + ')';
        ctx.lineWidth = Math.max(2, 0.045 * cs2);
        ctx.shadowColor = 'rgba(140,195,240,.9)'; ctx.shadowBlur = 12;
        var gr = 0.72 * cs2 * (1.12 - charFx.guard * 0.12);
        ctx.beginPath(); ctx.arc(cp.x, cp.y, gr, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 0.22 * ga; ctx.fillStyle = 'rgba(140,195,240,1)';
        ctx.beginPath(); ctx.arc(cp.x, cp.y, gr, 0, TAU); ctx.fill();
        ctx.restore();
      }
      // 도약 박치기 예고 링 + !
      if (battle.active && battle.b && battle.b.phase === 'choose' && rabbitVisible) {
        var intent = C.battleIntent(battle.b);
        var rp2 = proj(RABBIT_X, 0.5, RABBIT_Z);
        var cs3 = zz * 1.34;
        if (intent.type === 'charge') {
          var pulse = 0.55 + 0.45 * Math.sin(t * 9);
          ctx.save();
          ctx.strokeStyle = 'rgba(255,140,60,' + (0.5 + 0.45 * pulse).toFixed(3) + ')';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([6, 5]);
          ctx.beginPath(); ctx.arc(rp2.x, rp2.y, (0.62 + 0.07 * pulse) * cs3, 0, TAU); ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(255,170,70,' + (0.7 + 0.3 * pulse).toFixed(3) + ')';
          ctx.font = '700 ' + Math.round(cs3 * 0.4) + 'px Jua, Pretendard, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('!', rp2.x, rp2.y - cs3 * 0.95 - 4 * pulse);
          ctx.restore();
        }
        // 휘청거림: 도는 별
        if (rabbitFx.stagger > 0) {
          var hp = proj(RABBIT_X + 0.23, 1.0, RABBIT_Z);
          ctx.save();
          ctx.fillStyle = 'rgba(255,228,130,' + Math.min(1, rabbitFx.stagger * 1.6).toFixed(3) + ')';
          for (var si = 0; si < 3; si++) {
            var sa = t * 4.5 + si * TAU / 3;
            var sx2 = hp.x + Math.cos(sa) * cs3 * 0.42, sy2 = hp.y + Math.sin(sa) * cs3 * 0.12;
            star(sx2, sy2, cs3 * 0.085, cs3 * 0.04, 5, sa);
          }
          ctx.restore();
        }
      }
    }
    function star(x, y, ro, ri, spikes, rot) {
      ctx.beginPath();
      for (var i = 0; i < spikes * 2; i++) {
        var r = i % 2 ? ri : ro;
        var a = rot + i * Math.PI / spikes;
        var px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
    }

    // ───────────────────────── 그리기: 불티·연기 ─────────────────────────
    var PUFF = document.createElement('canvas');
    PUFF.width = 64; PUFF.height = 64;
    (function () {
      var pg = PUFF.getContext('2d');
      var gg = pg.createRadialGradient(32, 32, 1, 32, 32, 32);
      gg.addColorStop(0, 'rgba(122,134,146,1)');
      gg.addColorStop(0.5, 'rgba(118,130,142,.55)');
      gg.addColorStop(1, 'rgba(118,130,142,0)');
      pg.fillStyle = gg; pg.fillRect(0, 0, 64, 64);
    })();
    function drawSmokeSet(seeds, ox, oy, oz, height, t, dt, rate, disperse) {
      if (rate <= 0.02) return;
      ctx.save();
      for (var i = 0; i < seeds.length; i++) {
        var s = seeds[i];
        s.ph += dt * s.sp * 0.30;
        if (s.ph >= 1) s.ph -= 1;
        var spread = (0.15 + s.ph * 1.5) * disperse;
        var wx = ox + s.jx * spread + Math.cos(s.sw + t * 0.6 + s.ph * 5) * s.rad * (0.3 + s.ph);
        var wz = oz + s.jz * spread + Math.sin(s.sw + t * 0.6 + s.ph * 5) * s.rad * (0.3 + s.ph);
        var wy = oy + s.ph * height;
        var p = proj(wx, wy, wz);
        var a = Math.sin(Math.PI * clamp(s.ph, 0.02, 1)) * Math.min(1, rate) * 0.17;
        var sz = (0.16 + s.ph * 0.75) * U * cam.zoom;
        ctx.globalAlpha = a;
        ctx.drawImage(PUFF, p.x - sz, p.y - sz, sz * 2, sz * 2);
      }
      ctx.restore();
    }

    function drawSparkSet(seeds, ox, oy, oz, height, t, dt, rate, disperse, color) {
      if (rate <= 0.02) return;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var zz = U * cam.zoom;
      for (var i = 0; i < seeds.length; i++) {
        var s = seeds[i];
        s.ph += dt * s.sp * 0.42;
        if (s.ph >= 1) s.ph -= 1;
        var spread = (0.15 + s.ph * 1.5) * disperse;
        var wx = ox + s.jx * spread + Math.cos(s.sw + t * 0.9 + s.ph * 5) * s.rad * (0.3 + s.ph);
        var wz = oz + s.jz * spread + Math.sin(s.sw + t * 0.9 + s.ph * 5) * s.rad * (0.3 + s.ph);
        var wy = oy + s.ph * height;
        var p = proj(wx, wy, wz);
        var a = Math.sin(Math.PI * clamp(s.ph, 0, 1)) * Math.min(1, rate);
        var flick = 0.62 + 0.38 * Math.sin(t * 21 + i * 2.7);
        ctx.globalAlpha = clamp(a * 0.95 * flick, 0, 1);
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(p.x, p.y, (1 - s.ph * 0.55) * Math.max(1.4, zz * 0.032), 0, TAU); ctx.fill();
      }
      ctx.restore();
    }

    // ───────────────────────── 장면 그리기 (한 프레임) ─────────────────────────
    function renderScene(now, t, dt) {
      var k = fireVis;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      if (BG.width > 0) ctx.drawImage(BG, 0, 0, W, H);
      else { ctx.fillStyle = '#131b27'; ctx.fillRect(0, 0, W, H); }
      drawFogWisps(t);
      drawDirt();

      // 깊이 정렬 (z 오름차순 = 먼 것부터)
      var ents = [];
      for (var i = 0; i < nodes.length; i++) {
        (function (n) {
          ents.push({ z: n.z, draw: function () {
            if (n.type === 'tree') drawTree(n, now, t);
            else if (n.type === 'fiber') drawFiber(n, now, t);
            else if (n.type === 'spring') drawSpring(n, now, t);
            else if (n.type === 'berrybush') drawBerryBush(n, now, t);
            else drawRock(n, now);
          } });
        })(nodes[i]);
      }
      ents.push({ z: BURN_Z + 0.01, draw: function () { drawBurnTree(now, t); } });
      ents.push({ z: 1.5, draw: drawBench });
      ents.push({ z: OUT_Z, draw: function () { drawOutpost(now, t); } });
      ents.push({ z: FIRE_Z, draw: function () { drawCampfire(now, t, state.camp === 'outpost' ? fireVis * 0.3 : fireVis); } });
      ents.push({ z: state.camp === 'outpost' ? OUT_CHAR_Z : CHAR_Z, draw: function () { drawCharacter(now, t); } });
      if (rabbitVisible) ents.push({ z: RABBIT_Z, draw: function () {
        var bk = battle.active && battle.b && battle.b.kind === 'boar';
        if (bk) drawBoar(now, t); else drawRabbit(now, t);
      } });
      ents.sort(function (a, b) { return a.z - b.z; });
      for (var e = 0; e < ents.length; e++) ents[e].draw();

      // 환경광: 불이 약할수록 어두워진다
      var env = state.opened ? (0.38 + 0.62 * Math.min(1, k * 1.25)) : 0.62;
      var dim = (1 - env) * 0.86;
      var cx0, cy0;
      if (!state.opened && opening.active && opening.phase !== 'light') {
        var bp = proj(BURN_X, 2.3, BURN_Z); cx0 = bp.x; cy0 = bp.y;
      } else {
        var fp = state.camp === 'outpost' ? proj(OUT_X + 0.95, 0.6, OUT_Z + 0.3) : proj(FIRE_X, 0.8, FIRE_Z); cx0 = fp.x; cy0 = fp.y;
      }
      if (dim > 0.01) {
        var R = Math.max(W, H) * 0.82;
        var dg = ctx.createRadialGradient(cx0, cy0, U * 0.25, cx0, cy0, R);
        dg.addColorStop(0, 'rgba(6,10,18,' + (dim * 0.18).toFixed(3) + ')');
        dg.addColorStop(0.32, 'rgba(6,10,18,' + (dim * 0.52).toFixed(3) + ')');
        dg.addColorStop(1, 'rgba(5,9,16,' + (dim * 0.88).toFixed(3) + ')');
        ctx.fillStyle = dg; ctx.fillRect(0, 0, W, H);
      }

      // 모닥불 온기 (가산광)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (k > 0.01) {
        var fz = U * cam.zoom;
        var flick = 1 + 0.05 * Math.sin(t * 8.2) + 0.03 * Math.sin(t * 15.7);
        var burst2 = fireBurst > 0 ? 1 + fireBurst * 0.5 : 1;
        var GR = (1.7 + 2.5 * k) * fz * flick * burst2;
        var gg = ctx.createRadialGradient(cx0, cy0, 2, cx0, cy0, GR);
        gg.addColorStop(0, 'rgba(255,170,80,' + (0.42 * k).toFixed(3) + ')');
        gg.addColorStop(0.42, 'rgba(255,128,44,' + (0.17 * k).toFixed(3) + ')');
        gg.addColorStop(1, 'rgba(255,110,30,0)');
        ctx.fillStyle = gg; ctx.fillRect(cx0 - GR, cy0 - GR, GR * 2, GR * 2);
      }
      if (burnAmt > 0.03) {
        var bq = proj(BURN_X, 2.3, BURN_Z);
        var BR = (1.4 + 2.4 * burnAmt) * U * cam.zoom * (0.94 + 0.06 * Math.sin(t * 12));
        var bg2 = ctx.createRadialGradient(bq.x, bq.y, 2, bq.x, bq.y, BR);
        bg2.addColorStop(0, 'rgba(255,150,64,' + (0.44 * burnAmt).toFixed(3) + ')');
        bg2.addColorStop(0.45, 'rgba(255,110,36,' + (0.16 * burnAmt).toFixed(3) + ')');
        bg2.addColorStop(1, 'rgba(255,100,30,0)');
        ctx.fillStyle = bg2; ctx.fillRect(bq.x - BR, bq.y - BR, BR * 2, BR * 2);
      }
      ctx.restore();

      // 번개 줄기
      if (flashAmt > 0.02 && boltPts) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(214,230,255,' + clamp(flashAmt * 1.15, 0, 1).toFixed(3) + ')';
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.shadowColor = 'rgba(170,200,255,.95)'; ctx.shadowBlur = 22 * flashAmt;
        ctx.lineWidth = Math.max(2, U * 0.085);
        ctx.beginPath();
        for (var bi2 = 0; bi2 < boltPts.length; bi2++) {
          if (bi2 === 0) ctx.moveTo(boltPts[bi2][0], boltPts[bi2][1]); else ctx.lineTo(boltPts[bi2][0], boltPts[bi2][1]);
        }
        ctx.stroke();
        if (boltBranch) {
          ctx.lineWidth = Math.max(1.2, U * 0.045);
          ctx.beginPath();
          for (var bj = 0; bj < boltBranch.length; bj++) {
            if (bj === 0) ctx.moveTo(boltBranch[bj][0], boltBranch[bj][1]); else ctx.lineTo(boltBranch[bj][0], boltBranch[bj][1]);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // 연기 → 불티 → 조각 입자 → 전투 연출
      drawSmokeSet(smokeSeeds, FIRE_X, 0.9, FIRE_Z, 1.8, t, dt, k * 0.45, 0.5);
      drawSmokeSet(smokeSeeds, BURN_X, 2.8, BURN_Z, 4.4, t, dt, opening.active ? (opening.phase === 'light' ? 0.25 : 0.9) : (opening.phase === 'done' ? 0.08 : 0), 1.4);
      drawSparkSet(fireSparkSeeds, FIRE_X, 0.35, FIRE_Z, 1.7, t, dt, k, 0.55, '#ffb055');
      drawSparkSet(burnSparkSeeds, BURN_X, 1.7, BURN_Z, 2.6, t, dt, burnAmt * 1.2, 0.9, '#ff9a3c');
      drawParts();
      drawBattleFX(now, t);

      // 번개 섬광 (화면 전체 옅게)
      if (flashAmt > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(150,180,240,' + (flashAmt * 0.20).toFixed(3) + ')';
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }

    // ───────────────────────── 첫 장면 ─────────────────────────
    function flashScreen() {
      var f = $('#flash');
      f.classList.remove('on');
      void f.offsetWidth;
      f.classList.add('on');
      triggerBolt();
    }
    function triggerBolt() {
      flashAmt = 1;
      var top = proj(BURN_X + 0.12, 3.75, BURN_Z);
      var startX = clamp(top.x + (Math.random() - 0.5) * W * 0.34, W * 0.12, W * 0.88);
      var pts = [[startX, -10]];
      var n = 7;
      for (var i = 1; i <= n; i++) {
        var f = i / n;
        var jx = (Math.random() - 0.5) * U * 0.9 * (1 - f * 0.3);
        pts.push([startX + (top.x - startX) * f + jx, -10 + (top.y + 10) * f + (Math.random() - 0.5) * U * 0.22]);
      }
      boltPts = pts;
      // 곁가지
      var mi = 3 + Math.floor(Math.random() * 2);
      var bp = [pts[mi]];
      var dir = Math.random() < 0.5 ? -1 : 1;
      for (var j = 1; j <= 3; j++) {
        bp.push([pts[mi][0] + dir * j * U * 0.32 + (Math.random() - 0.5) * 8, pts[mi][1] + j * U * 0.42 + (Math.random() - 0.5) * 10]);
      }
      boltBranch = bp;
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
      burnAmt = 0; burnGoal = 1;
      nodes.forEach(function (n) { n.enabled = false; });
      removeOpeningTag();
      camGoalKey = 'openFar'; camRate = 6;
      snapCam();
      renderHud();

      setTimeout(function () { flashScreen(); }, 650);
      setTimeout(function () {
        flashScreen();
        burnAmt = 0.55;
        camGoalKey = 'openTree'; camRate = 1.15;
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
      burnGoal = 0.16;
      fireBurst = 0;
      var b = proj(BURN_X, 2.4, BURN_Z);
      seedBurst(b.x, b.y, 16, '#ffcf7a', 150, true, 40, 2.4);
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
      camGoalKey = 'home'; camRate = 2.4;
      burnGoal = 0;
      fireBurst = 1;
      fireVis = 0.15;
      var fp = proj(FIRE_X, 0.5, FIRE_Z);
      seedBurst(fp.x, fp.y, 18, '#ffb050', 170, true, -40, 2.6);
      toast('🔥 모닥불에 불이 붙었다 — 거점이 열렸다!', 2400);
      saveState(); renderHud();
      var seq0 = toastSeq;   // v9: 3초 뒤 안내가 그 사이 다른 토스트(종족 변경 등)를 덮지 않게
      setTimeout(function () { if (toastSeq === seq0) toast('불씨가 타오르기 시작했다 — 한동안 든든히 타오르니 천천히 둘러보자', 2600); }, 3000);
    }

    // ───────────────────────── 채집 ─────────────────────────
    function startGather(node) {
      if (!node || !node.enabled || !node.present) return;
      if (battle.active || anyModalOpen()) return;
      if (gatherState) return;
      var def = node.def;
      var secs = C.gatherSeconds(node.type, state);
      gatherState = { node: node, t0: performance.now(), dur: secs * 1000 };
      gatherAcc = 0;
      var note = C.speedNote(state);
      $('#gather-label').textContent = def.icon + ' ' + def.name + ' 채집 중…' + (note ? ' (' + note + ')' : '');
      $('#gather-fill').style.width = '0%';
      $('#gather').hidden = false;
    }

    function floatAt(sx, sy, text) {
      var el = document.createElement('div');
      el.className = 'float-txt';
      el.textContent = text;
      el.style.left = clamp(sx + (Math.random() * 14 - 7), 52, W - 52).toFixed(1) + 'px';
      el.style.top = clamp(sy - 8, bandTop + 20, bandBottom - 10).toFixed(1) + 'px';
      floatsEl.appendChild(el);
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1250);
    }
    function floatingText(worldPos, text) {
      var p = worldPos ? worldPos : { x: 0, y: 0 };
      floatAt(p.x, p.y, text);
    }
    function spawnGatherChips(node) {
      var b = proj(node.x, 0, node.z);
      var zz = U * cam.zoom;
      var col = node.type === 'tree' ? '#c9a36b'
        : (node.type === 'fiber' ? '#d8c67e'
        : (node.type === 'berrybush' ? '#d95a52'
        : (node.type === 'spring' ? '#8fd0e8' : '#a9b0b8')));
      var top = node.type === 'spring' ? 0.05 : (node.type === 'berrybush' ? 0.45 : (node.type === 'tree' ? 1.1 : 0.35));
      seedBurst(b.x + (Math.random() - 0.5) * zz * 0.8, b.y - zz * top, 2, col, 70, false, 300, 2.2);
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
      var a = nodeAnchor(node);
      seedBurst(a.x, a.y + 10, 10, def.res === 'wood' ? '#d2ad74' : (def.res === 'stone' ? '#b8bfc6' : (def.res === 'water' ? '#8fd0e8' : (def.res === 'berry' ? '#d95a52' : '#e0cf8a'))), 130, false, 260, 2.4);
      floatingText(a, '+' + res.gained + ' ' + def.icon);
      var msg = def.icon + ' ' + D.resNames[def.res] + ' +' + res.gained + (res.capped ? ' (가방 가득)' : '');
      var msgMs = 1900;

      // v1: 불이 꺼져 있는 동안의 채집 → 새 불꽃 탐색 (2회 안에 반드시 발견)
      if (C.isDark(state)) {
        var ff = C.rollFlameFind(state);
        if (ff.found) {
          seedBurst(a.x, a.y + 6, 16, '#ffcf7a', 150, true, 30, 2.8);
          floatAt(a.x, a.y - 20, '🔥 새 불꽃 +1');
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
          seedBurst(a.x, a.y + 4, 14, '#b8e08a', 130, false, -50, 2.6);
          floatAt(a.x, a.y - 22, '기운 회복');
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
    var battleStartAt = 0;

    function showRabbit(on) {
      rabbitVisible = on;
      if (on) {
        rabbitFx.hit = 0; rabbitFx.dissolve = 0; rabbitFx.lunge = 0; rabbitFx.stagger = 0; rabbitFx.flee = 0;
        rabbitFx.lungeKind = 'basic';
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
      // v3: 「토끼 학살자」 호칭으로 깊은 숲길이 열리면 사냥터를 고른다 (v15: 모달이 없으면 바로 들토끼)
      if (!enemy && C.boarUnlocked(state) && $('#modal-hunt')) { closeAllModals(); openHuntModal(); return; }
      if (!enemy) enemy = 'rabbit';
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
      camGoalKey = 'battle'; camRate = 4.5;
      showRabbit(true);
      nodes.forEach(function (n) { n.enabled = false; });
      var E = C.enemyData(battle.b.kind);
      addLog('system', E.name + '와 마주쳤다!');
      if (battle.b.kind === 'boar') addLog('system', '묵직한 들이받기와 큰 돌진! — 돌진이 예고되면 방어로 받아쳐 휘청하게 만들자.');
      if (!state.axeEquipped) addLog('system', '맨손으로는 ' + E.name + '을(를) 쓰러뜨리기 어렵다 — 돌도끼가 있으면 훨씬 수월하다.');
      else if (!C.axeUsable(state)) addLog('system', '돌도끼가 부러진 채다 — 맨손으로 싸워야 한다.');
      if (state.fire <= D.fire.lowAt) addLog('system', state.fire <= 0 ? '모닥불이 꺼져 있다…' : '불씨가 잦아들고 있다…');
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
          var zz = U * cam.zoom;
          if (e.kind === 'player') {
            if (e.dmg) {
              rabbitFx.hit = 1;
              charFx.lunge = 1; charFx.lungeKind = 'attack';
              var rp = proj(RABBIT_X, 0.6, RABBIT_Z);
              seedBurst(rp.x, rp.y, 8, '#ffe2a8', 180, true, 160, 2.6);
              floatAt(rp.x, rp.y - zz * 0.8, e.dmg >= 3 ? '강타!' : '퍽!');
            } else if (e.defend) {
              charFx.guard = 1;
            } else if (e.eat) {
              var ep = proj(charPos2d().x, 1.0, charPos2d().z);
              floatAt(ep.x, ep.y - zz * 0.45, '기운 회복');
              seedBurst(ep.x, ep.y, 8, '#b8e08a', 120, false, -60, 2.4);
            } else if (e.text.indexOf('도망쳤다') >= 0) {
              charFx.flee = 1; rabbitFx.flee = 1;
            } else if (e.text.indexOf('도망치지') >= 0) {
              charFx.lunge = 0.72;
            }
          } else if (e.kind === 'enemy') {
            if (e.dmg) {
              charFx.hit = e.blocked ? 0.35 : 1;
              if (e.blocked) charFx.guard = 1;
              rabbitFx.lungeKind = e.text.indexOf('도약') >= 0 || e.text.indexOf('박치기') >= 0 ? 'charge' : 'basic';
              rabbitFx.lunge = 1;
              var cp = proj(charPos2d().x, 0.6, charPos2d().z);
              var col = e.blocked ? '#a9d3f5' : '#ff9a7a';
              seedBurst(cp.x, cp.y, e.blocked ? 6 : 9, col, 170, true, 180, 2.6);
              floatAt(cp.x, cp.y - zz * 0.85, e.blocked ? '막아냄!' : (e.dmg >= 3 ? '크게 맞았다!' : '맞았다!'));
              if (e.stagger || e.text.indexOf('휘청') >= 0) rabbitFx.stagger = 1;
            } else if (e.text.indexOf('휘청') >= 0) {
              rabbitFx.stagger = 1;
            }
          }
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
      if (fin.outcome === 'won') {
        rabbitFx.dissolve = 1;
        var rp = proj(RABBIT_X, 0.5, RABBIT_Z);
        seedBurst(rp.x, rp.y, 16, '#e6d9c2', 140, false, -30, 3.2);
      }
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
      camGoalKey = 'home'; camRate = 4.5;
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
      var a = proj(charPos2d().x, 1.0, charPos2d().z);
      floatAt(a.x, a.y - 22, '기운 회복');
      seedBurst(a.x, a.y, 10, '#b8e08a', 120, false, -60, 2.4);
      toast(D.resIcons[r.what] + ' ' + D.resNames[r.what] + ' — 기운이 올라온다' + (r.recovered ? ' · 탈진에서 일어났다!' : ''), 2100);
      saveState(); renderHud();
    }

    // 전투 중 먹기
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
      var a = proj(charPos2d().x, 1.0, charPos2d().z);
      floatAt(a.x, a.y - 22, '기운 회복');
      toast(D.resIcons[r.what] + ' ' + D.resNames[r.what] + '을(를) 먹었다 — 기운이 돌아온다! 다시 싸운다', 1900);
      saveState(); renderHud();
      startHunt();
    }

    // ───────────────────────── 입력 ─────────────────────────
    function hitTest(x, y) {
      var zz = U * cam.zoom;
      var best = null, bestD = 1;
      function consider(kind, obj, cx, cy, rad) {
        var dx = x - cx, dy = y - cy;
        var d = Math.sqrt(dx * dx + dy * dy) / Math.max(30, rad);
        if (d < bestD) { bestD = d; best = { kind: kind, obj: obj }; }
      }
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (!n.enabled) continue;
        var c = proj(n.x, Math.min(n.top * 0.5, 1.35) * n.scale, n.z);
        consider('node', n, c.x, c.y, Math.max(34, n.hitR * zz * 1.05));
      }
      var fp = proj(FIRE_X, 0.35, FIRE_Z);
      consider('fire', null, fp.x, fp.y, Math.max(42, 1.05 * zz));
      if (C.outpostBuilt(state)) {
        var op = proj(OUT_X, 0.5, OUT_Z);
        consider('outpost', null, op.x, op.y, Math.max(46, 1.15 * zz));
      }
      if (opening.active) {
        var bp = proj(BURN_X, 1.25, BURN_Z + 0.2);
        consider('burn', null, bp.x, bp.y, Math.max(42, 1.0 * zz));
      }
      return best;
    }

    canvas.addEventListener('pointerdown', function (ev) {
      if (battle.active || anyModalOpen()) return;
      var rect = canvas.getBoundingClientRect();
      var h = hitTest(ev.clientX - rect.left, ev.clientY - rect.top);
      if (!h) return;
      if (h.kind === 'node') {
        var n = h.obj;
        if (!n.enabled) return;
        if (n.present) startGather(n);
        else toast('🌱 아직 자라는 중이다');
      } else if (h.kind === 'fire') {
        if (opening.active) {
          if (opening.phase === 'light') lightFireAction();
          else if (opening.phase === 'ember') toast('먼저 타는 나무 곁에서 첫 불씨를 얻자');
        } else if (state.opened) {
          // v3: 전진 거점에 있을 때 본 거점 모닥불을 탭하면 본 거점으로 돌아간다
          if (C.outpostBuilt(state) && state.camp === 'outpost') campTravel();
          else openFireModal();
        }
      } else if (h.kind === 'outpost') {
        // v3: 전진 거점 — 본 거점에 있으면 그곳으로 이동, 그곳에 있으면 모닥불을 연다
        if (C.outpostBuilt(state) && !opening.active) {
          if (state.camp === 'outpost') openFireModal();
          else campTravel();
        }
      } else if (h.kind === 'burn') {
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
    // v3: 사냥터 고르기(2.5D 폴백에 모달이 남아 있을 때만) · 거점 이동 표지
    var hrEl = $('#hunt-rabbit'), hbEl = $('#hunt-boar');
    if (hrEl) hrEl.addEventListener('click', function () { closeModal('#modal-hunt'); startHunt('rabbit'); });
    if (hbEl) hbEl.addEventListener('click', function () { if (!C.boarUnlocked(state)) return; closeModal('#modal-hunt'); startHunt('boar'); });
    var campTagEl = document.getElementById('camp-tag');
    if (campTagEl) campTagEl.addEventListener('click', function () { campTravel(); });
    // v3: 종족 의복 · 확장 가방 · 전진 거점 제작
    $('#btn-clothing-now').addEventListener('click', doClothing);
    $('#btn-bigbag-now').addEventListener('click', doBigBag);
    $('#btn-outpost-now').addEventListener('click', doOutpost);
    $('#btn-craft').addEventListener('click', openCraft);
    // v15: 3D 본선에서 사냥 버튼을 없앴으므로, 2.5D 폴백은 자기 사냥 단추를 직접 만들어 단다
    var bhEl = $('#btn-hunt');
    if (!bhEl) {
      var actsEl = document.querySelector('#hud-bottom .actions');
      if (actsEl) {
        bhEl = document.createElement('button');
        bhEl.id = 'btn-hunt'; bhEl.className = 'big-btn hunt';
        bhEl.innerHTML = '⚔️ 사냥하러 가기<small id="hunt-sub">들토끼 · 맨손</small>';
        actsEl.appendChild(bhEl);
      }
    }
    if (bhEl) bhEl.addEventListener('click', function () { startHunt(); });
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
      fireVis = 0; fireBurst = 0; burnAmt = 0; flashAmt = 0;
      charFx.hit = 0; charFx.lunge = 0; charFx.guard = 0; charFx.flee = 0;
      parts.length = 0;
      showCraftTab('weapon');
      applyWeatherClass(state.weather);
      renderHud();
      // v3: 초기화 뒤에는 종족 고르기부터 다시
      opening.active = false; opening.phase = 'none'; burnGoal = 0;
      showTribeSelect();
    });

    var hiddenAt = 0;
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { saveState(); hiddenAt = Date.now(); }
      else if (hiddenAt) {
        C.applyOfflineDecay(state, (Date.now() - hiddenAt) / 1000);
        hiddenAt = 0;
        renderHud();
      }
    });

    // ───────────────────────── 태그(말풍선) 위치 ─────────────────────────
    function updateTagPositions() {
      var minY = bandTop + 52, maxY = bandBottom - 4;
      var items = [];
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (n.tagOff) continue;          // 숨겨진 말풍선은 자리를 차지하지 않는다
        var p = nodeAnchor(n);
        items.push({ el: n.tag, x: clamp(p.x, 26, W - 26), y: Math.max(minY, Math.min(maxY, p.y)) });
      }
      // v1: 말풍선 겹침 방지 — 위에서부터 내려가며 46px 이상 떨어뜨린다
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
        it.y = clamp(y, minY, maxY);
        placed.push(it);
        it.el.style.transform = 'translate(' + it.x.toFixed(1) + 'px,' + it.y.toFixed(1) + 'px) translate(-50%,-100%)';
      }
      if (openingTag) {
        var a = openingTagKind === 'ember'
          ? proj(BURN_X, 3.0, BURN_Z + 0.55)
          : proj(FIRE_X, 1.25, FIRE_Z + 0.1);
        var px2 = clamp(a.x, 44, W - 44);
        var py2 = Math.max(minY, Math.min(maxY, a.y));
        openingTag.style.transform = 'translate(' + px2.toFixed(1) + 'px,' + py2.toFixed(1) + 'px) translate(-50%,-100%)';
      }
      // v3: 거점 이동 표지 (전진 거점 ↔ 본 거점)
      if (campTag) {
        var campVis = C.outpostBuilt(state) && !battle.active && !opening.active;
        if (campTagOff !== !campVis) { campTagOff = !campVis; campTag.classList.toggle('off', !campVis); }
        if (campVis) {
          var atOutTag = state.camp === 'outpost';
          var cvp = atOutTag ? proj(FIRE_X, 1.25, FIRE_Z + 0.1) : proj(OUT_X, 0.9, OUT_Z);
          var cx2 = clamp(cvp.x, 46, W - 46);
          var cy2 = Math.max(minY, Math.min(maxY, cvp.y));
          campTag.style.transform = 'translate(' + cx2.toFixed(1) + 'px,' + cy2.toFixed(1) + 'px) translate(-50%,-100%)';
          var ct = $('#camp-tag-text');
          if (ct) ct.textContent = atOutTag ? '본 거점으로' : '전진 거점';
          var ci = campTag.querySelector('.ci');
          if (ci) ci.textContent = atOutTag ? '🏕️' : '⛺';
        }
      }
    }

    // ───────────────────────── 매 프레임 ─────────────────────────
    var lastT = performance.now(), fireUiAcc = 1;

    function tick(now) {
      requestAnimationFrame(tick);
      var dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;
      var t = now / 1000;
      sceneT = t; sceneNow = now;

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
      var goal = camPreset(camGoalKey);
      var ck = 1 - Math.exp(-dt * camRate);
      cam.lx += (goal.lx - cam.lx) * ck;
      cam.ly += (goal.ly - cam.ly) * ck;
      cam.lz += (goal.lz - cam.lz) * ck;
      cam.zoom += (goal.zoom - cam.zoom) * ck;
      cam.ax += (goal.ax - cam.ax) * ck;
      cam.ay += (goal.ay - cam.ay) * ck;

      // 3) 모닥불 불빛 (v1: 100% 이상 비축분은 불꽃 크기를 더 키우지 않는다)
      var target = state.opened ? Math.min(1, state.fire / D.fire.max) : 0;
      fireVis += (target - fireVis) * (1 - Math.exp(-dt * 2.6));
      sceneK = fireVis;
      if (fireBurst > 0) fireBurst = Math.max(0, fireBurst - dt * 1.6);

      // 4) 타는 나무
      burnAmt += (burnGoal - burnAmt) * (1 - Math.exp(-dt * 1.8));
      if (flashAmt > 0) flashAmt = Math.max(0, flashAmt - dt * 2.6);

      // 5) 연출 타이머
      if (charFx.hit > 0) charFx.hit = Math.max(0, charFx.hit - dt * 2.5);
      if (charFx.lunge > 0) charFx.lunge = Math.max(0, charFx.lunge - dt * 2.4);
      if (charFx.guard > 0) charFx.guard = Math.max(0, charFx.guard - dt * 1.4);
      if (charFx.flee > 0) charFx.flee = Math.max(0, charFx.flee - dt * 1.8);
      if (rabbitFx.hit > 0) rabbitFx.hit = Math.max(0, rabbitFx.hit - dt * 2.8);
      if (rabbitFx.lunge > 0) rabbitFx.lunge = Math.max(0, rabbitFx.lunge - dt * 2.2);
      if (rabbitFx.stagger > 0) rabbitFx.stagger = Math.max(0, rabbitFx.stagger - dt * 0.55);
      if (rabbitFx.flee > 0) rabbitFx.flee = Math.max(0, rabbitFx.flee - dt * 2.2);
      if (rabbitFx.dissolve > 0) {
        rabbitFx.dissolve = Math.max(0, rabbitFx.dissolve - dt * 2.2);
        if (rabbitFx.dissolve <= 0) rabbitVisible = false;
      }

      // 6) 노드(자라는 중 · 사라지는 중 · 흔들림)
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (!n.present && now >= n.respawnAt && n.enabled) {
          n.present = true; n.respawnAt = 0;
        }
        var tgt = (n.enabled && n.present) ? 1 : ((n.present && (opening.active || battle.active)) ? 0.85 : 0);
        n.vis += (tgt - n.vis) * (1 - Math.exp(-dt * 9));
        var avail = n.enabled && n.present;
        if (n.tagOff !== !avail) { n.tagOff = !avail; n.tag.classList.toggle('off', !avail); }
      }

      // 7) 채집 게이지 + 조각 파티클
      if (gatherState) {
        var gp = Math.min(1, (now - gatherState.t0) / gatherState.dur);
        $('#gather-fill').style.width = (gp * 100).toFixed(1) + '%';
        gatherAcc += dt;
        if (gatherAcc >= 0.14) { gatherAcc = 0; spawnGatherChips(gatherState.node); }
        if (gp >= 1) completeGather();
      }

      updateParts(dt);
      updateTagPositions();
      renderScene(now, t, dt);
    }

    // ───────────────────────── 시작 ─────────────────────────
    function onResize() {
      var oldW = W, oldH = H;
      layout();
      if (oldW !== W || oldH !== H) {
        // 새 화면 비율에 맞게 카메라 목표를 다시 잡고, 놀랄 만큼 튀지 않게 살짝 따라가게 둔다
        var g = camPreset(camGoalKey);
        cam.ax += (g.ax - cam.ax) * 0.85;
        cam.ay += (g.ay - cam.ay) * 0.85;
      }
    }
    if (window.ResizeObserver) new ResizeObserver(onResize).observe(stageEl);
    window.addEventListener('resize', onResize);

    layout();
    if (!state.tribe) {
      // v3: 첫 실행 — 종족을 고르면 거점이 열린다 (고르기 전까지는 첫 장면을 시작하지 않는다)
      burnGoal = 0; burnAmt = 0;
      opening.phase = 'none'; opening.active = false;
      nodes.forEach(function (n) { n.vis = 1; });
      showTribeSelect();
    } else if (state.opened) {
      camGoalKey = 'home'; snapCam();
      fireVis = Math.min(1, state.fire / D.fire.max);
      burnGoal = 0; burnAmt = 0;
      opening.phase = 'done'; opening.active = false;
      app.classList.remove('opening');
      nodes.forEach(function (n) { n.enabled = true; n.vis = 1; });
    } else {
      nodes.forEach(function (n) { n.vis = 1; });
      beginOpening();
    }
    renderHud();
    updateTagPositions();
    requestAnimationFrame(tick);

    // 테스트용 손잡이 (화면에는 보이지 않음)
    window.__TP = {
      renderer: '2.5d',
      getState: function () { return state; },
      nodes: nodes, startGather: startGather, startHunt: startHunt, act: act,
      project: proj, cam: cam, getCam: function () { return cam; },
      openFireModal: openFireModal, openCraft: openCraft, closeBattle: closeBattle,
      collectEmberAction: collectEmberAction, lightFireAction: lightFireAction,
      beginOpening: beginOpening, hitTest: hitTest,
      openEncounter: openEncounter, doPlayDead: doPlayDead, doEncounterEat: doEncounterEat,
      doEat: doEat, doBattleEat: doBattleEat, doJerky: doJerky, doRelight: doRelight,
      doAddWood: doAddWood, renderHud: renderHud, saveState: saveState,
      showCraftTab: showCraftTab, doRepair: doRepair, doDrywood: doDrywood, doResin: doResin,
      doStashPut: doStashPut, doStashTake: doStashTake,
      setWeather: function (id) { var ok = C.setWeather(state, id); renderHud(); saveState(); return ok; },
      getMood: function () { return C.hpMood(state.hp, C.maxHpOf(state)); },
      getBattle: function () { return battle; }, getGather: function () { return gatherState; },
      fx: function () { return { charFx: charFx, rabbitFx: rabbitFx, opening: opening, fireVis: fireVis, burnAmt: burnAmt }; },
      // v3
      chooseTribe: chooseTribe, showTribeSelect: showTribeSelect, openHuntModal: openHuntModal,
      campTravel: campTravel, doClothing: doClothing, doBigBag: doBigBag, doOutpost: doOutpost,
      shot: null
    };
  }
  return { boot: boot };
})();
