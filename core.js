/*
 * 프라이멀 어스 — 순수 게임 규칙 (v0 → v3: 종족 · 분산 거점 · 호칭).
 * DOM·Three.js를 전혀 쓰지 않는다. app.js(화면)·canvas2d.js(2.5D 화면)·Node 테스트(test-core.js)가 함께 쓴다.
 * 수치는 모두 projects/game/primitive-earth/GDD-v1.md 초안에서 가져왔고, GDD에 없는 값은
 * "v0 초안"으로 표시했다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TPCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 게임 제목 — 2026-12-25 마스터 확정. 화면·문서의 제목은 전부 이 한 곳에서만 읽는다.
  var GAME_TITLE = '프라이멀 어스';          // Primordial Earth
  var GAME_SUBTITLE = '원시의 불씨';

  var DATA = {
    title: GAME_TITLE,
    subtitle: GAME_SUBTITLE,
    goal: '불을 지키며 돌도끼를 만들고 첫 사냥에 성공하자',
    goalDone: '전진 거점까지 마련했다! 불씨를 지키며 다음 조각을 기다리자',

    // GDD §11.1: 플레이어 기본 HP 30 · 공격 1(맨손) · 방어 0 · 스태미나 3
    // (v3: 종족을 고르면 「거인=체력, 평인=균형, 소인=민첩」 패시브가 이 기본값에 곱해진다 — tribes 참고)
    player: { maxHp: 30, baseAtk: 1, baseDef: 0, maxStamina: 3 },

    // ───────────────────────── v3: 종족 (GDD §4.5 · 2026-12-25 브리프) ─────────────────────────
    // 고유 패시브만 다르고 직업은 자유. 수치는 화면에 절대 쓰지 않는다(「돈 외 무수치」) — 말로만 보여 준다.
    //   거인족: 체력·가방 한계가 크고 발이 느리다 · 추위에 강하고 땡볕(낮) 더위에 약하다
    //   소인족: 가방 한계는 작지만 발이 빠르다 · 땡볕에 강하고 밤 추위에 약하다
    //   평인족: 균형 기본값 · 확장 가방(전용 제작)으로 한계를 넘는다
    tribes: {
      order: ['giant', 'dwarf', 'human'],
      list: {
        // v8(2026-12-27): 세 종족 모두 사람(체구만 다름 — 큰 사람/작은 사람/보통 사람). 동물 아이콘·표현 없음.
        //   · 채집·이동 시간은 전 종족 같은 시간(timeMult 1.0) — 종족별 '느림' 페널티 없음.
        //   · 종족 차이는 체구(체력·가방 한계·추위/더위 체질)와 회피(구르기 3종 — 빠르게·단단하게·두 번)에만 둔다.
        giant: {
          id: 'giant', name: '거인족', build: '큰 사람', icon: '🧍',
          line: '큰 사람 — 큰 힘·큰 체구, 무거운 짐도 거뜬 (원정 유리)',
          hpMult: 1.25, carryMult: 1.4, timeMult: 1.0,
          coldExtraMult: 0.5,   // 추위에 강함 — 밤 추위 추가 감소 ×0.5
          dayHeat: 0.12         // 더위에 약함 — 땡볕(낮) 불씨 감소 +0.12 (망토를 입으면 사라진다)
        },
        dwarf: {
          id: 'dwarf', name: '소인족', build: '작은 사람', icon: '🧍',
          line: '작은 사람 — 작고 가벼운 몸 (분산 거점에 유리)',
          hpMult: 1.0, carryMult: 0.78, timeMult: 1.0,
          coldExtraMult: 1.2,   // 추위에 약함 — 밤 추위 추가 감소 ×1.2 (조끼를 입으면 절반으로)
          dayHeat: -0.08        // 더위에 강함 — 땡볕(낮) 불씨 감소 −0.08
        },
        human: {
          id: 'human', name: '평인족', build: '보통 사람', icon: '🧍',
          line: '보통 사람 — 균형 잡힌 생존·큰 가방 제작 가능',
          hpMult: 1.0, carryMult: 1.0, timeMult: 1.0,
          coldExtraMult: 1.0, dayHeat: 0
        }
      }
    },

    // v3: 종족 의복 (방어구·의복 제작 갈래) — 각자 약점을 보완한다. 자기 종족의 옷만 효과가 있다.
    //   거인 가죽 망토 = 속도 보정 · 더위 저항 · 예고된 큰 기술을 한 번 흘려 넘김(회피, 전투당 한 번 — 무적이 아니다)
    //   소인 털 조끼 = 체력 완충 · 추위 저항 · 채집을 조금 더 챙김(추가 수확 확률)
    //   평인 균형 의복 = 거인·소인의 장점을 절반씩 · 재빠른 상대를 잘 맞힘(회피 확률 감소)
    clothing: {
      giant: {
        id: 'giant_cloak', tribe: 'giant', name: '거인 가죽 망토', icon: '🧥',
        cost: { hide: 3, fiber: 2 },
        timeMult: 0.88, heatResist: true, dodge: true,
        effect: '느린 발을 보완한다 · 땡볕 더위를 견딘다 · 예고된 큰 기술을 한 번 흘려 넘긴다'
      },
      dwarf: {
        id: 'dwarf_vest', tribe: 'dwarf', name: '소인 털 조끼', icon: '🦺',
        cost: { hide: 2, fiber: 3 },
        coldResist: 'full', hpBonus: 4, gatherBonusChance: 0.25,
        effect: '체력을 완충한다 · 밤 추위를 견딘다 · 채집을 조금 더 챙긴다'
      },
      human: {
        id: 'human_garb', tribe: 'human', name: '평인 균형 의복', icon: '🥋',
        cost: { hide: 2, fiber: 2 },
        timeMult: 0.94, coldResist: 'half', hpBonus: 2, gatherBonusChance: 0.125, accuracy: true,
        effect: '거인·소인의 장점을 절반씩 · 재빠른 상대를 잘 맞힌다'
      }
    },
    // v3: 평인족 전용 「확장 가방」 — 가방 한계(묵직함·과적)를 크게 넓힌다
    bigBag: { id: 'big_bag', tribe: 'human', name: '확장 가방', icon: '🎒', cost: { hide: 2, fiber: 4 }, carryMult: 1.5,
      effect: '가방 한계를 크게 넓힌다 (묵직함·과적이 훨씬 늦게 온다)' },

    // v3: 분산 거점 — 전진 거점 (거점·보관 제작 갈래). 거점 사이 이동에는 시간(불씨 소모)이 든다.
    outpost: { name: '전진 거점', icon: '⛺', cost: { wood: 8, stone: 6, fiber: 4 }, line: '깊은 숲길 입구에 불씨와 보관함을 마련한다' },
    travel: { baseSec: 12 },

    // ── v13: 투창(돌창) · 간석기 도끼 · 지방 · 젖음 · 겨울 저장 · 부족민 ──
    // 돌창: 한 자루만 소지, 던지면 부러진다(회수 없음) → 손질해 다시 만든다(제작 탭).
    spear: { id: 'stone_spear', name: '돌창', icon: '🗡️', cost: { wood: 2, stone: 2 }, repair: { stone: 1, wood: 1 }, throwAdd: 3, throwKb: 1.9,
      effect: '길게 눌러 던진다 — 명중하면 크게 휘청 · 던지면 부러진다(회수 없음)' },
    // 간석기 도끼: 뗀석기(돌도끼)를 갈아 다듬는다 — 더 단단해 오래가고 채집이 조금 더 빠르다.
    polishedAxe: { id: 'polished_axe', name: '간석기 도끼', icon: '🪓', cost: { stone: 3, fiber: 1 }, durMax: 20, gatherSpeed: 2.6,
      effect: '돌도끼를 갈아 다듬는다 — 더 매끈하고 단단해 오래간다' },
    // 지방: 육포를 말릴 때 나오는 자투리 — 유인 미끼 1조각.
    fat: { name: '지방', icon: '🧈', bait: '유인 미끼 1조각' },
    // 갈돌(신석기 거점 도구): 육포를 말릴 때 기름기를 짜내 지방이 두 조각 나온다 → 미끼가 넉넉해진다.
    grindstone: { name: '갈돌', icon: '🪨', cost: { stone: 3, wood: 2 }, effect: '육포를 말릴 때 지방이 두 조각 나온다' },
    // v13: 젖음(비·눈보라에 불 온기 밖 → 젖는다, 불 곁에서만 마른다). 숫자 없이 말 한 줄로만.
    wet: { riseSec: 22, drySec: 9, words: { wet: '젖었다', heavy: '몸이 무겁다', shiver: '젖어 떨린다' } },
    // v13: 겨울 저장 — 겨울에는 채집 수확과 리스폰이 줄어든다. 보관함은 겨울 창고.
    winter: { respawnMult: 1.6, yieldMult: 0.5, note: '겨울이 온다 — 보관함에 장작과 육포를 채워 두자' },
    // v13: 부족민 비언어 교감 합류 — 4대 기후별 부족(이름·체형·복식 색).
    tribesman: {
      nearR: 2.6, approachSec: 0.7, steps: ['경계', '눈맞춤', '손 내밀기', '합류'],
      tribes: {
        meadow:  { id: 'florin', name: '플로인족', build: 'dwarf',  scale: 0.86, tunic: 0x8a7a4a, pants: 0x5f543a, accent: 0x6f8a3c, shelter: 'grass',  line: '작은 체구의 초원 부족 — 풀밭에 돔막을 엮어 산다' },
        wetland: { id: 'nevas',  name: '네바스족', build: 'giant',  scale: 1.14, tunic: 0x3e5a46, pants: 0x32453a, accent: 0x5f8f6a, shelter: 'reed',   line: '큰 체구의 습지 부족 — 갈대막을 드리워 산다' },
        desert:  { id: 'arid',   name: '아리드족', build: 'human',  scale: 1.0,  tunic: 0xb69a72, pants: 0x7d6548, accent: 0xd8c49a, shelter: 'hide',   line: '사막의 유랑 부족 — 가죽 천막을 친다' },
        snow:    { id: 'klobi',  name: '클로비족', build: 'human',  scale: 1.0,  tunic: 0x8e97a4, pants: 0x4a5361, accent: 0xdde6f0, shelter: 'snow',   line: '설원의 부족 — 털가죽을 두른다' }
      }
    },

    // v3: 호칭 구간 (GDD §4.14 — 숫자 대신 말로만) — 처치 수는 저장소 키에만 있고 화면에는 호칭 단어만 보인다
    titles: {
      levels: [
        { key: 'rabbit', kills: 2, id: 'rabbit_tracker', word: '들토끼 추적자' },
        { key: 'rabbit', kills: 4, id: 'rabbit_slayer', word: '토끼 학살자', unlock: 'boar', unlockNote: '깊은 숲길이 열렸습니다!' },
        { key: 'boar', kills: 3, id: 'boar_hunter', word: '멧돼지 사냥꾼' }
      ]
    },
    boarUnlockRabbit: 4,

    // GDD §11.1: 채집 자원 초기 상한 각 50 (나무·돌·섬유)
    // v1 생존: 열매·물·육포 추가 (2026-12-25 마스터 — 육포·과일·물 = 회복 포션)
    // v2 (2026-12-25 마스터): 나무 → 잔가지, 마른 장작·송진 장작 추가 (현실 명칭 3단계 장작)
    caps: { wood: 50, stone: 50, fiber: 50, meat: 50, hide: 50, berry: 50, water: 50, jerky: 50, drywood: 30, resinwood: 30, fat: 50 },
    resNames: { wood: '잔가지', stone: '돌', fiber: '섬유', meat: '고기', hide: '가죽', berry: '열매', water: '물', jerky: '육포', drywood: '마른 장작', resinwood: '송진 장작', fat: '지방' },
    resIcons: { wood: '🪵', stone: '🪨', fiber: '🌾', meat: '🥩', hide: '🟫', berry: '🍓', water: '💧', jerky: '🍖', drywood: '🪵', resinwood: '🔥', fat: '🧈' },

    // 채집 전용 품목만 나온다(맹수 가죽·고기 같은 전투 전리품은 채집에서 절대 나오지 않는다 — GDD §4.1)
    // 노드별 수확량·리스폰은 v0 초안(브리프: 탭 → 1.5~2.5초 게이지 → 획득, GDD: 30~60초 후 리스폰, +1~3).
    nodes: {
      tree:  { key: 'tree',  name: '나무', res: 'wood',  icon: '🪵', yield: 2, seconds: 2.2, respawnMs: 30000 },
      rock:  { key: 'rock',  name: '바위', res: 'stone', icon: '🪨', yield: 2, seconds: 2.5, respawnMs: 30000 },
      fiber: { key: 'fiber', name: '풀섶', res: 'fiber', icon: '🌾', yield: 2, seconds: 1.5, respawnMs: 30000 },
      // 불빛 밖 조금 먼 곳의 자원 하나 (v0 초안): 수확은 많지만 리스폰이 더디다
      farrock: { key: 'farrock', name: '먼 바위', res: 'stone', icon: '🪨', yield: 3, seconds: 2.5, respawnMs: 45000 },
      // v1 생존: 거점의 샘물(물) · 열매 덤불(과일) — 전투·탈진 회복 포션을 캐는 채집 노드
      spring:    { key: 'spring',    name: '샘물',      res: 'water', icon: '💧', yield: 2, seconds: 1.6, respawnMs: 30000 },
      berrybush: { key: 'berrybush', name: '열매 덤불', res: 'berry', icon: '🍓', yield: 2, seconds: 1.8, respawnMs: 35000 }
    },

    // 불 지키기 (2026-12-25 마스터 지시, v0 초안): 불씨 게이지 100 → 서서히 감소.
    // 장작(나무 1개) = +40%. 채집·전투 중에도 계속 탄다. 꺼지면 HP 회복이 멈추고 어두워진다.
    // v1 (2026-12-25 마스터 "시간이 금"): 장작을 비축해 최대 200%(20분)까지 오래 태운다.
    // 꺼진 불은 장작만으로는 다시 피울 수 없고, 채집으로 찾은 '새 불꽃'으로만 다시 피운다.
    // v12 (2026-12-28 마스터 "불씨가 너무 빨리 꺼진다 · 현실 방향 · 불을 유지하는 재미"):
    //   · 기본 연소를 현실 감각으로 늘렸다 — 100% → 0% 600초(10분), 잔가지 1개(40%) ≈ 4분, 최대 200% = 20분.
    //   · 불을 (다시) 피우면 처음 graceSec(30초) 동안은 거의 줄지 않고, 이어서 rampSec(90초) 동안
    //     감소 속도가 0→1로 선형으로 빨라진다(유예 후 가속). 그 뒤에는 기존과 같은 속도로 탄다.
    //     → 100%를 새로 피우면 유예 포함 약 675초(11분 15초) 버틴다. (유예가 끝난 뒤 100% = 600초)
    fire: {
      max: 100,
      overMax: 200,           // v1: 장작 비축 상한 — 200% = 20분(1200초)
      decayPerSec: 100 / 600, // v12: 100% → 0% 까지 600초(10분) → 잔가지 한 개(40%)로 약 4분
      warmup: { graceSec: 30, rampSec: 90 },  // v12: 피운 뒤 30초 유예 + 90초 선형 가속
      woodRestore: 40,
      relight: 50,            // v1: 꺼진 불은 '새 불꽃'(불꽃석 1)로만 다시 피운다 → 50%
      lowAt: 30,
      steadyAt: 60,           // v12: 표시용 — 불씨가 넉넉하다고 말해 주는 선(60%). 규칙·페널티와 무관
      offlineFloor: 15,       // 앱을 닫아 둔 동안의 감소는 이 밑으로 내려가지 않는다(손실 최소)
      darkGatherSlow: 1.8     // v1: 불이 꺼진 동안 채집 소요 시간 1.8배
    },

    // v2: 현실 명칭 3단계 장작 — 잔가지 → 마른 장작 → 송진 장작
    //   마른 장작: 불 켜진 동안 잔가지 2 → 불씨 +75%, 비·바람 저항 조금 (guard 40%, 45초)
    //   송진 장작: 마른 장작 2 (또는 잔가지 3 + 불씨 −3%) → 불씨 +120%, 비·바람에 훨씬 오래 버팀 (guard 78%, 90초)
    firewood: {
      order: ['resinwood', 'drywood', 'wood'],   // 좋은 것부터 (자동으로 고를 때 이 순서)
      items: {
        wood:      { id: 'wood',      name: '잔가지',    restore: 40,  guard: 0,    guardSec: 0,  craft: null },
        drywood:   { id: 'drywood',   name: '마른 장작', restore: 75,  guard: 0.40, guardSec: 45, craft: { wood: 2 },  needsFire: true },
        resinwood: { id: 'resinwood', name: '송진 장작', restore: 120, guard: 0.78, guardSec: 90, craft: { drywood: 2 }, altCraft: { wood: 3, fireCost: 3 }, needsFire: true }
      }
    },

    // v2: 날씨·낮밤 주기 — 낮·맑음 → 해 질 녘·바람 → 밤·추위 → 비·흐림 (각 60초)
    //   밤·추위: 불씨 감소 ×1.35 / 비: ×1.6 (단, 마른·송진 장작의 저항 버프가 있으면 바람·비 몫만 줄어든다)
    //   비: 샘물 채집 ×0.65 (빠름)
    weather: {
      phaseSec: 60,
      order: ['day', 'dusk', 'night', 'rain'],
      states: {
        day:   { id: 'day',   name: '낮',      icon: '☀️', label: '☀️ 낮',              decay: 1.0,  wind: false },
        dusk:  { id: 'dusk',  name: '해 질 녘', icon: '🌆', label: '🌆 해 질 녘 · 바람', decay: 1.1,  wind: true },
        night: { id: 'night', name: '밤',      icon: '🌙', label: '🌙 밤 · 추위',       decay: 1.35, wind: false },
        rain:  { id: 'rain',  name: '비',      icon: '🌧️', label: '🌧️ 비 · 흐림',       decay: 1.6,  wind: true, springFactor: 0.65 },
        // v14: 여명 — 해가 뜨기 직전/직후(일출 −60분 ~ +30분). 하루 4단계 순환 대신 실제 시각·위도·계절의 태양 계산으로 판정
        dawn:  { id: 'dawn',  name: '여명',    icon: '🌅', label: '🌅 여명 · 안개',      decay: 1.06, wind: false }
      }
    },

    // ───────────────────────── v14: 지구 시계 — 실제 시각·날짜 + 배속 ×6 + 태양 계산 ─────────────────────────
    //   진입 시 기기 실제 시각·날짜(KST)에서 시작 → 플레이 중 게임 시간이 ×6으로 흐른다(게임 하루 = 실제 4시간).
    //   낮/여명/해 질 녘/밤은 게임 시각 + 기후 위도 + 게임 날짜로 실제 일출·일몰을 계산해 정한다(외부 라이브러리 0).
    //   비·눈보라·모래바람은 하루 단계와 분리된 날씨 겹(weather layer)으로 계절·기후 확률에 따라 내린다.
    time: {
      scale: 6,            // 배속: 게임 1초 = 실제 1/6초 (하루 24게임시간 = 실제 4시간)
      solarNoon: 12.5,     // 태양 정오(게임 시각, 분 단위 아님·시 단위)
      lat: { meadow: 40, wetland: 30, desert: 25, snow: 64 },
      dawnBefore: 60, dawnAfter: 30, duskBefore: 60, duskAfter: 30,   // 분
      rain: {              // 시간대별 비·눈·모래바람 확률(계절·기후) — 낮·여명·해 질 녘에만(밤은 밤으로 둔다)
        meadow:  { spring: 0.22, summer: 0.24, autumn: 0.15, winter: 0.12 },
        wetland: { spring: 0.25, summer: 0.50, autumn: 0.20, winter: 0.15 },
        desert:  { spring: 0.10, summer: 0.06, autumn: 0.07, winter: 0.05 },
        snow:    { spring: 0.15, summer: 0.22, autumn: 0.20, winter: 0.30 }
      }
    },

    // ───────────────────────── v11: 4대 기후(지역) · 계절 · 지역 토벌 ─────────────────────────
    // 시작 지역을 초원·습지·사막·설원 중에 고르고, 지역마다 자기 계절 순환과 날씨 결을 겪는다.
    // 숫자는 화면에 쓰지 않는다(지역 카드·안내는 말로만). 초원(meadow)은 v10의 날씨·수치를 그대로 둔다.
    climates: {
      order: ['meadow', 'wetland', 'desert', 'snow'],
      list: {
        meadow: {
          id: 'meadow', name: '초원', icon: '🌾',
          line: '넓은 잔디·숲·시냇물 — 뚜렷한 사계절',
          seasons: ['spring', 'summer', 'autumn', 'winter'], seasonSec: 120,
          // v14: 실제 달력 경계(월·일) — 40°N 온대 초원: 봄 3/1 · 여름 6/1 · 가을 9/1 · 겨울 12/1
          seasonBounds: [{ id: 'spring', md: 301 }, { id: 'summer', md: 601 }, { id: 'autumn', md: 901 }, { id: 'winter', md: 1201 }],
          seasonInfo: { spring: { name: '봄', icon: '🌸' }, summer: { name: '여름', icon: '☀️' }, autumn: { name: '가을', icon: '🍂' }, winter: { name: '겨울', icon: '❄️' } },
          seasonDecay: { spring: 1, summer: 1.03, autumn: 1, winter: 1.12 },
          weather: {},
          critters: [{ kind: 'mouse', name: '들쥐', icon: '🐭' }, { kind: 'rabbit', name: '들토끼', icon: '🐇' }],
          goalNeed: 2, goalText: '초원 사냥터에서 들짐승을 사냥해 초원을 지켜내자'
        },
        wetland: {
          id: 'wetland', name: '습지', icon: '🌿',
          line: '덥고 습함 — 여름 장마·우기, 가을~겨울 건기',
          seasons: ['spring', 'summer', 'autumn', 'winter'], seasonSec: 90,
          // v14: 30°N 열대·아열대 습지 — 봄 3/1 · 여름(장마·우기) 5/16 · 가을(건기 시작) 10/1 · 겨울 12/1
          seasonBounds: [{ id: 'spring', md: 301 }, { id: 'summer', md: 516 }, { id: 'autumn', md: 1001 }, { id: 'winter', md: 1201 }],
          seasonInfo: { spring: { name: '봄', icon: '🌱' }, summer: { name: '여름 · 장마', icon: '🌧️' }, autumn: { name: '가을 · 건기', icon: '🍂' }, winter: { name: '겨울 · 습한 냉기', icon: '🌫️' } },
          seasonDecay: { spring: 1, summer: 1.12, autumn: 0.95, winter: 1.08 },
          weather: {
            day:   { label: '🌤️ 무더위 · 습함', decay: 1.10 },
            dusk:  { label: '🌫️ 해 질 녘 · 옅은 안개', decay: 1.12, wind: true },
            night: { label: '🌙 밤 · 습한 냉기', decay: 1.22 },
            rain:  { label: '🌧️ 폭우 · 물 불어남', decay: 1.75, wind: true, springFactor: 0.60 }
          },
          critters: [{ kind: 'mouse', name: '물쥐', icon: '🐭' }, { kind: 'rabbit', name: '개구리', icon: '🐸' }],
          goalNeed: 2, goalText: '습지 사냥터에서 들짐승을 사냥해 습지를 지켜내자'
        },
        desert: {
          id: 'desert', name: '사막', icon: '🏜️',
          line: '낮엔 폭염·밤엔 한파 — 극심한 일교차, 오아시스',
          seasons: ['spring', 'summer', 'autumn', 'winter'], seasonSec: 90,
          // v14: 25°N 사하라형 사막 — 봄(건조·모래바람) 3/1 · 긴 여름(혹서) 5/1 · 가을 10/1 · 겨울(선선한 건기) 12/1
          seasonBounds: [{ id: 'spring', md: 301 }, { id: 'summer', md: 501 }, { id: 'autumn', md: 1001 }, { id: 'winter', md: 1201 }],
          seasonInfo: { spring: { name: '봄 · 모래바람', icon: '🌪️' }, summer: { name: '여름 · 혹서', icon: '🔥' }, autumn: { name: '가을 · 선선', icon: '🌤️' }, winter: { name: '겨울 · 선선한 건기', icon: '🌤️' } },
          seasonDecay: { spring: 1.02, summer: 1.10, autumn: 0.94, winter: 1.0 },
          weather: {
            day:   { label: '🔥 낮 · 폭염', decay: 1.45, hot: true },
            dusk:  { label: '🌇 해 질 녘 · 모래바람', decay: 1.15, wind: true },
            night: { label: '🥶 밤 · 한파', decay: 1.55 },
            rain:  { label: '🌪️ 모래바람', decay: 1.30, wind: true, springFactor: 0.80 }
          },
          critters: [{ kind: 'mouse', name: '모래쥐', icon: '🐭' }, { kind: 'rabbit', name: '사막토끼', icon: '🐇' }],
          goalNeed: 2, goalText: '사막 사냥터에서 들짐승을 사냥해 사막을 지켜내자'
        },
        snow: {
          id: 'snow', name: '설원', icon: '❄️',
          line: '긴 겨울, 짧은 해빙 봄·여름 — 불씨·체온 관리',
          seasons: ['spring', 'summer', 'autumn', 'winter'], seasonSec: 120,
          // v14: 64°N 아한대 설원 — 봄(해빙 시작) 5/1 · 짧은 여름(해빙기) 6/1 · 가을(첫 서리) 8/16 · 긴 겨울 10/1~4/30
          seasonBounds: [{ id: 'spring', md: 501 }, { id: 'summer', md: 601 }, { id: 'autumn', md: 816 }, { id: 'winter', md: 1001 }],
          seasonInfo: { spring: { name: '봄 · 해빙', icon: '💧' }, summer: { name: '여름 · 해빙기', icon: '☀️' }, autumn: { name: '가을 · 첫 서리', icon: '🍂' }, winter: { name: '긴 겨울', icon: '❄️' } },
          seasonDecay: { spring: 0.98, summer: 0.90, autumn: 0.95, winter: 1.15 },
          weather: {
            day:   { label: '❄️ 낮 · 눈부심', decay: 1.25 },
            dusk:  { label: '🌆 해 질 녘 · 칼바람', decay: 1.30, wind: true },
            night: { label: '🥶 밤 · 혹한', decay: 1.60 },
            rain:  { label: '🌨️ 눈보라', decay: 1.85, wind: true, springFactor: 0.75 }
          },
          critters: [{ kind: 'mouse', name: '흰들쥐', icon: '🐭' }, { kind: 'rabbit', name: '눈토끼', icon: '🐇' }],
          goalNeed: 2, goalText: '설원 사냥터에서 들짐승을 사냥해 설원을 지켜내자'
        }
      }
    },

    // v2: 무기 내구도 — 돌도끼는 채집(잔가지·돌)·사냥 공격마다 닳는다. 0 = 부러짐(맨손 수준)
    durability: { max: 12, toughAt: 0.67, wornAt: 0.34, worry: '튼튼함', worn: '닳음', cracked: '금 감', broken: '부러짐' },
    repair: { cost: { stone: 1, wood: 1 } },

    // v2: 가방 무게 — 가벼움 / 묵직함(채집 ×1.25) / 과적(채집 ×1.6)
    weight: { wood: 1, stone: 2, fiber: 1, meat: 2, hide: 1, berry: 1, water: 1, jerky: 1, drywood: 2, resinwood: 2, fat: 1 },
    bag: { heavyAt: 20, overAt: 45, heavySlow: 1.25, overSlow: 1.6 },
    // v2: 거점 보관함에 내려놓을 수 있는 재료 · v13: 겨울 양식(육포·열매·물)도 보관함에 넣는다 — 보관함이 겨울 창고
    stashable: ['wood', 'stone', 'fiber', 'meat', 'hide', 'drywood', 'resinwood', 'jerky', 'berry', 'water'],

    // v1: 꺼진 동안 채집하면 '새 불꽃'(불꽃석)을 찾는다 — 2회째 채집에는 반드시 발견
    flame: { name: '새 불꽃', icon: '🔥', chance: 0.5, guarantee: 2, max: 2 },

    // v1: 불이 켜져 있을 때만 고기로 육포를 말린다 (불씨 소량 소모)
    jerky: { id: 'jerky', name: '육포', cost: { meat: 1 }, fireCost: 2, effect: '기운을 크게 북돋운다' },

    // v2 「돈 외 무수치」 — 화면에는 숫자 대신 상태 말 한 줄 + 몸짓·화면 반응
    //   거뜬함(80~100%) → 지침(55~79%) → 숨 참(30~54%) → 위태로움(1~29%) → 탈진 · 기어가기(0%)
    hpWords: {
      fine:     { key: 'fine',     word: '거뜬함',          hunch: 0,    vignette: 0 },
      tired:    { key: 'tired',    word: '지침',            hunch: 0.35, vignette: 0 },
      hurt:     { key: 'hurt',     word: '숨 참',           hunch: 0.75, vignette: 0.42 },
      critical: { key: 'critical', word: '위태로움',         hunch: 1,    vignette: 0.78 },
      down:     { key: 'down',     word: '탈진 · 기어가기',  hunch: 1,    vignette: 0.5 }
    },
    enemyWords: {
      fine:     { key: 'fine',     word: '멀쩡함' },
      tired:    { key: 'tired',    word: '지침' },
      critical: { key: 'critical', word: '위태로움' },
      down:     { key: 'down',     word: '쓰러짐' }
    },

    // v1: 회복 포션 — 육포 > 열매 > 물 순으로 강하다 (물·과일·육포 = 포션)
    heals: { water: 8, berry: 10, jerky: 18 },
    foodOrder: ['jerky', 'berry', 'water'],

    // v1: HP 0 = 게임 오버 대신 탈진(기어가기). 탈진 중 몬스터를 만나면 '죽은 척'(시간 소모).
    crawl: { name: '탈진', gatherSlow: 2.0, ambushChance: 0.22, playDeadSec: 25 },

    // GDD §4.2 Phase 1 제작 1번: 돌도끼 — 설계도 기본 지급, 제작 재료 잔가지 3 · 돌 2, 채집 2배 속도, 공격 +2
    axe: {
      id: 'stone_axe', name: '돌도끼', slot: '도구',
      cost: { wood: 3, stone: 2 },
      atkBonus: 2, gatherSpeed: 2,
      effect: '채집이 훨씬 빠르다 · 사냥이 수월하다 · 쓰면 닳는다'
    },

    // 작은 짐승 '들토끼' — GDD §4.6은 보스 수치만 있으므로 전투 규칙(방어 60% 감소·도망 50%·예고→경직)만
    // GDD에서 가져오고, 소형 짐승 수치는 v0 초안이다.
    rabbit: {
      id: 'rabbit',
      name: '들토끼', grade: '들집승', maxHp: 12,
      basic:  { king: 'basic',  name: '앞발 후려치기', dmg: 2, telegraph: false, line: '들토끼가 앞발을 번쩍 든다!' },
      charge: { king: 'charge', name: '도약 박치기',   dmg: 4, telegraph: true,  line: '들토끼가 뛰어들 준비를 한다!' },
      defendFactor: 0.4, // GDD §4.6: 방어 시 다음 피해 60% 감소
      fleeChance: 0.5,   // GDD §4.6: 도망 50% 성공
      // GDD §4.1: 소형 짐승 → 맹수 가죽 · 고기
      loot: [{ res: 'meat', min: 1, max: 2 }, { res: 'hide', min: 1, max: 1 }]
    },

    // v3: 「토끼 학살자」 호칭을 얻으면 열리는 다음 사냥터 — 야생 멧돼지
    //   v0 초안 수치: 묵직한 들이받기(4) / 짝수 턴 큰 돌진(7, 예고 — 방어하면 경직) + 몸을 틀어 피하기(25%)
    //   거인 가죽 망토(큰 기술 한 번 회피) · 평인 균형 의복(명중) · 소인 빠른 발/전진 거점 순환이 살아나는 상대
    boar: {
      id: 'boar',
      name: '야생 멧돼지', grade: '깊은 숲길', maxHp: 22,
      basic:  { king: 'basic',  name: '들이받기', dmg: 4, telegraph: false, line: '야생 멧돼지가 앞발로 땅을 긁는다!' },
      charge: { king: 'charge', name: '돌진',     dmg: 7, telegraph: true,  line: '야생 멧돼지가 몸을 낮추고 돌진을 준비한다!' },
      defendFactor: 0.4, fleeChance: 0.4, evadeChance: 0.25,
      loot: [{ res: 'meat', min: 2, max: 3 }, { res: 'hide', min: 1, max: 2 }]
    },

    // 저장은 localStorage에 항목마다 키 하나씩
    keys: {
      wood: 'tp.res.wood', stone: 'tp.res.stone', fiber: 'tp.res.fiber',
      meat: 'tp.res.meat', hide: 'tp.res.hide',
      berry: 'tp.res.berry', water: 'tp.res.water', jerky: 'tp.res.jerky',
      drywood: 'tp.res.drywood', resinwood: 'tp.res.resinwood',
      axe: 'tp.gear.axe', axeDura: 'tp.gear.axeDura', killsRabbit: 'tp.kills.rabbit',
      hp: 'tp.hp', stamina: 'tp.stamina', firstHunt: 'tp.flag.firstHunt',
      fire: 'tp.fire', fireAge: 'tp.fireAge', ember: 'tp.flag.ember', opened: 'tp.flag.opened',
      flame: 'tp.flame', flameTries: 'tp.flameTries', crawling: 'tp.crawling',
      stash: 'tp.stash', weather: 'tp.weather', weatherT: 'tp.weatherT',
      fuelGuard: 'tp.fuelGuard', fuelGuardSec: 'tp.fuelGuardSec', savedAt: 'tp.savedAt',
      // v3: 종족 · 종족 의복 · 확장 가방 · 전진 거점 · 지금 있는 거점 · 멧돼지 처치 수
      tribe: 'tp.tribe', clothing: 'tp.clothing', bigBag: 'tp.gear.bigBag',
      killsBoar: 'tp.kills.boar', outpost: 'tp.outpost', camp: 'tp.camp',
      // v11: 시작 지역(기후) · 계절 · 계절 시계 · 지역별 토벌 수
      climate: 'tp.climate', season: 'tp.season', seasonT: 'tp.seasonT', regionKills: 'tp.regionKills',
      // v13: 지방 · 돌창 · 간석기 도끼 · 젖음 · 첫 제작 연출 · 부족민
      fat: 'tp.res.fat', spear: 'tp.gear.spear', polishedAxe: 'tp.gear.polishedAxe', grindstone: 'tp.gear.grindstone', wet: 'tp.wet',
      firstCraft: 'tp.firstCraft', tribesman: 'tp.tribesman',
      // v14: 게임 날짜(일 수)·시각(분)·강제 계절/날씨(검수 훅) · 상처
      gameDay: 'tp.gameDay', gameMin: 'tp.gameMin', seasonForce: 'tp.seasonForce', weatherForce: 'tp.weatherForce', wound: 'tp.wound'
    }
  };

  function emptyStash() {
    return { wood: 0, stone: 0, fiber: 0, meat: 0, hide: 0, drywood: 0, resinwood: 0, jerky: 0, berry: 0, water: 0 };
  }

  function newState() {
    return {
      res: { wood: 0, stone: 0, fiber: 0, meat: 0, hide: 0, berry: 0, water: 0, jerky: 0, drywood: 0, resinwood: 0, fat: 0 },
      spear: 'none',        // v13: 'none' | 'ready' | 'broken' — 돌창은 한 자루만
      polishedAxe: false,   // v13: 간석기 도끼(돌도끼를 갈아 다듬음)
      grindstone: false,    // v13: 갈돌(육포 말릴 때 지방 2조각)
      wet: 0,               // v13: 젖음 0~1
      firstCraft: {},       // v13: 첫 제작 '발명' 연출을 한 번만 보이기 위한 기록
      tribesman: { step: 0, joined: false },   // v13: 부족민 합류 여부 · 교감 단계(0경계→1눈맞춤→2손내밀기→3합류)
      stash: emptyStash(),
      axeEquipped: false,
      axeDura: DATA.durability.max,
      kills: { rabbit: 0, boar: 0 },
      tribe: null,          // v3: 'giant' | 'dwarf' | 'human' (null = 아직 고르지 않음)
      clothing: null,      // v3: 입고 있는 종족 의복 id
      bigBag: false,        // v3: 평인족 「확장 가방」 보유
      outpost: { built: false, stash: emptyStash() },   // v3: 전진 거점 + 그곳의 보관함
      camp: 'home',         // v3: 지금 있는 거점 'home' | 'outpost'
      hp: DATA.player.maxHp,
      stamina: DATA.player.maxStamina,
      firstHuntDone: false,
      opened: false,   // 모닥불에 불이 붙어 거점이 열렸는가 (첫 장면 완료)
      ember: 0,        // 타는 나무에서 얻은 첫 불씨 (0 또는 1)
      fire: 0,         // 불씨 게이지 0~200 (v1: 100 초과는 장작 비축분)
      fireAge: 0,      // v12: 불을 (다시) 피운 뒤 지난 초 — 유예(warmup) 계산용
      flame: 0,        // v1: 새 불꽃(불꽃석) 보유 수 — 꺼진 불을 다시 피우는 데 쓴다
      flameTries: 0,   // v1: 불 꺼짐 후 새 불꽃 탐색 횟수 (guarantee 회째 확정)
      crawling: false, // v1: HP 0 → 탈진(기어가기)
      weather: 'day',  // v2: 날씨·낮밤
      weatherT: 0,     // v2: 지금 날씨가 이어진 초
      fuelGuard: 0,    // v2: 좋은 장작으로 보강한 저항 (0~1)
      fuelGuardSec: 0, // v2: 저항이 남은 초
      // v11: 4대 기후(지역) · 계절
      climate: 'meadow',
      season: 'spring',
      seasonT: 0,
      // v14: 지구 시계 — 게임 날짜(1970-01-01부터 일 수)·시각(0~1440분) · 강제 계절/날씨(검수·세이브 훅)
      gameDay: null, gameMin: 720, seasonForce: null, weatherForce: null,
      wound: 0,        // v14: 피격 상처 — 맞으면 곧 치명타(기운 회복·속도 둔화, 시간이 지나면 아문다)
      regionKills: { meadow: 0, wetland: 0, desert: 0, snow: 0 }
    };
  }

  // ---------- v3: 종족 · 종족 의복 · 확장 가방 ----------
  function tribeOf(state) { return state && state.tribe ? (DATA.tribes.list[state.tribe] || null) : null; }
  function clothingItemOf(tribeId) { return tribeId ? (DATA.clothing[tribeId] || null) : null; }
  // 효과는 "지금 종족의 옷"만 낸다. 다른 종족의 옷은 몸에 걸쳐져 있어도 효과가 없다.
  function clothingOf(state) {
    var item = clothingItemOf(state && state.tribe);
    if (!item) return null;
    return state.clothing === item.id ? item : null;
  }
  function maxHpOf(state) {
    var t = tribeOf(state);
    var hp = DATA.player.maxHp;
    if (t) hp = Math.round(hp * t.hpMult);
    var c = clothingOf(state);
    if (c && c.hpBonus) hp += c.hpBonus;
    return hp;
  }
  // 종족 고르기 / 바꾸기 — 진행은 그대로 둔다. 체력 상한이 줄면 HP를 그 상한에 맞춘다.
  function setTribe(state, id) {
    if (!DATA.tribes.list[id]) return { ok: false, reason: 'tribe' };
    var same = state.tribe === id;
    state.tribe = id;
    var max = maxHpOf(state);
    if (state.hp > max) state.hp = max;
    return { ok: true, same: same, tribe: id, name: DATA.tribes.list[id].name };
  }
  function clothingReason(state) {
    var item = clothingItemOf(state.tribe);
    if (!item) return 'no-tribe';
    if (state.clothing === item.id) return 'owned';
    if (!canAfford(state, item.cost)) return 'lack';
    return null;
  }
  function canCraftClothing(state) { return clothingReason(state) === null; }
  function craftClothing(state) {
    var why = clothingReason(state);
    if (why) return { ok: false, reason: why };
    var item = clothingItemOf(state.tribe);
    payCost(state, item.cost);
    state.clothing = item.id;
    return { ok: true, id: item.id, name: item.name };
  }
  function bigBagReason(state) {
    if (state.tribe !== 'human') return 'tribe';
    if (state.bigBag) return 'owned';
    if (!canAfford(state, DATA.bigBag.cost)) return 'lack';
    return null;
  }
  function canCraftBigBag(state) { return bigBagReason(state) === null; }
  function craftBigBag(state) {
    var why = bigBagReason(state);
    if (why) return { ok: false, reason: why };
    payCost(state, DATA.bigBag.cost);
    state.bigBag = true;
    return { ok: true, name: DATA.bigBag.name };
  }

  // ---------- v3: 호칭 구간 · 다음 사냥터 해금 ----------
  // 처치 수(state.kills)는 저장소에만 있고 화면에는 호칭 단어 하나만 보여 준다.
  function titleOf(state) {
    var L = DATA.titles.levels, best = null;
    for (var i = 0; i < L.length; i++) {
      var k = (state.kills && state.kills[L[i].key]) || 0;
      if (k >= L[i].kills) best = L[i];
    }
    return best ? { id: best.id, word: best.word, key: best.key, unlock: best.unlock || null, unlockNote: best.unlockNote || '' }
      : { id: null, word: null, key: null, unlock: null, unlockNote: '' };
  }
  function boarUnlocked(state) { return ((state.kills && state.kills.rabbit) || 0) >= DATA.boarUnlockRabbit; }
  function enemyData(kind) { return kind === 'boar' ? DATA.boar : DATA.rabbit; }
  function huntTargets(state) {
    return boarUnlocked(state) ? ['rabbit', 'boar'] : ['rabbit'];
  }

  // ---------- v3: 분산 거점 — 전진 거점 세우기 · 거점 이동 ----------
  function outpostBuilt(state) { return !!(state.outpost && state.outpost.built); }
  function outpostReason(state) {
    if (outpostBuilt(state)) return 'built';
    if (!state.opened) return 'not-lit';
    if (!canAfford(state, DATA.outpost.cost)) return 'lack';
    return null;
  }
  function canBuildOutpost(state) { return outpostReason(state) === null; }
  function buildOutpost(state) {
    var why = outpostReason(state);
    if (why) return { ok: false, reason: why };
    payCost(state, DATA.outpost.cost);
    state.outpost.built = true;
    if (!state.outpost.stash) state.outpost.stash = emptyStash();
    return { ok: true, name: DATA.outpost.name };
  }
  // 거점 사이를 오가는 시간: 기본 12초 × 종족·의복 시간 배율 × (과적이면 더 무겁게 — 단 거인족, 확장 가방을 멘 평인족은 무게를 무시)
  function travelWeightFree(state) {
    var t = tribeOf(state);
    if (!t) return false;
    return t.id === 'giant' || (t.id === 'human' && !!state.bigBag);
  }
  function travelSeconds(state) {
    if (!outpostBuilt(state)) return 0;
    var sec = DATA.travel.baseSec * tribeTimeMult(state);
    if (!travelWeightFree(state)) {
      var bm = bagMood(state);
      if (bm.key === 'heavy') sec *= DATA.bag.heavySlow;
      else if (bm.key === 'over') sec *= DATA.bag.overSlow;
    }
    return Math.round(sec * 10) / 10;
  }
  function travelTo(state, target) {
    if (!outpostBuilt(state)) return { ok: false, reason: 'unbuilt' };
    if (target !== 'home' && target !== 'outpost') return { ok: false, reason: 'target' };
    if ((state.camp || 'home') === target) return { ok: false, reason: 'already' };
    if (state.crawling) return { ok: false, reason: 'crawl' };
    var sec = travelSeconds(state);
    var before = state.fire;
    var out = false;
    if (state.opened && state.fire > 0) out = tickFire(state, sec).out;
    tickWeather(state, sec);
    state.camp = target;
    var lost = Math.max(0, before - state.fire);
    return { ok: true, sec: sec, fireLost: Math.round(lost * 10) / 10, fireOut: out || (before > 0 && state.fire <= 0), camp: target };
  }

  // ---------- v2: 가방(가방 속 + 거점 보관함) — 제작·장작 넣기 때는 보관함 재료도 쓴다 ----------
  // v3: 보관함은 "지금 있는 거점"의 것 — 본 거점은 state.stash, 전진 거점은 state.outpost.stash
  function stashOf(state) {
    if ((state.camp || 'home') === 'outpost') {
      if (!state.outpost) state.outpost = { built: false, stash: emptyStash() };
      if (!state.outpost.stash) state.outpost.stash = emptyStash();
      return state.outpost.stash;
    }
    return state.stash || (state.stash = emptyStash());
  }
  function available(state, res) { return (state.res[res] || 0) + (stashOf(state)[res] || 0); }
  function canAfford(state, cost) {
    return Object.keys(cost).every(function (r) { return available(state, r) >= cost[r]; });
  }
  function consume(state, res, n) {
    var fromBag = Math.min(state.res[res] || 0, n);
    if (fromBag > 0) state.res[res] -= fromBag;
    var left = n - fromBag;
    if (left > 0) {
      var st = stashOf(state);
      var fromStash = Math.min(st[res] || 0, left);
      st[res] = (st[res] || 0) - fromStash;
      left -= fromStash;
    }
    return n - left;
  }
  function payCost(state, cost) {
    if (!canAfford(state, cost)) return false;
    Object.keys(cost).forEach(function (r) { consume(state, r, cost[r]); });
    return true;
  }
  // 거점 보관함: 한 번에 절반(올림) 내려놓기 / 꺼내기
  function stashPut(state, res) {
    if (DATA.stashable.indexOf(res) < 0) return { ok: false, reason: 'item', moved: 0 };
    var have = state.res[res] || 0;
    if (have < 1) return { ok: false, reason: 'none', moved: 0 };
    var n = Math.ceil(have / 2);
    state.res[res] = have - n;
    var st = stashOf(state);
    st[res] = (st[res] || 0) + n;
    return { ok: true, moved: n, res: res, bag: state.res[res], stash: st[res] };
  }
  function stashTake(state, res) {
    if (DATA.stashable.indexOf(res) < 0) return { ok: false, reason: 'item', moved: 0 };
    var st = stashOf(state);
    var have = st[res] || 0;
    if (have < 1) return { ok: false, reason: 'none', moved: 0 };
    var room = DATA.caps[res] - (state.res[res] || 0);
    if (room <= 0) return { ok: false, reason: 'full', moved: 0 };
    var n = Math.min(room, Math.ceil(have / 2));
    st[res] = have - n;
    state.res[res] = (state.res[res] || 0) + n;
    return { ok: true, moved: n, res: res, bag: state.res[res], stash: st[res] };
  }

  // ---------- v2: 가방 무게 (v3: 종족·확장 가방으로 한계가 달라진다) ----------
  function bagWeight(state) {
    var total = 0;
    Object.keys(DATA.weight).forEach(function (r) { total += (state.res[r] || 0) * DATA.weight[r]; });
    return total;
  }
  function bagLimits(state) {
    var t = tribeOf(state);
    var m = t ? t.carryMult : 1;
    if (t && t.id === 'human' && state.bigBag) m *= DATA.bigBag.carryMult;
    return { heavyAt: Math.round(DATA.bag.heavyAt * m), overAt: Math.round(DATA.bag.overAt * m) };
  }
  function bagMood(state) {
    var w = bagWeight(state);
    var lim = bagLimits(state);
    if (w >= lim.overAt) return { key: 'over', word: '과적', weight: w, slow: DATA.bag.overSlow };
    if (w >= lim.heavyAt) return { key: 'heavy', word: '묵직함', weight: w, slow: DATA.bag.heavySlow };
    return { key: 'light', word: '가벼움', weight: w, slow: 1 };
  }
  // v3: 종족·의복의 시간 배율 — v8: 종족 기본 배율은 전 종족 1.0(채집·이동 시간 같음), 의복의 시간 보정만 남긴다 (거인 망토 ×0.88 · 평인 의복 ×0.94)
  function tribeTimeMult(state) {
    var t = tribeOf(state);
    var m = t ? t.timeMult : 1;
    var c = clothingOf(state);
    if (c && c.timeMult) m *= c.timeMult;
    return m;
  }

  // ---------- v11: 4대 기후(지역) · 계절 ----------
  function climateOf(state) {
    return DATA.climates.list[(state && state.climate) || 'meadow'] || DATA.climates.list.meadow;
  }
  function climateWeather(state) {
    var cl = climateOf(state);
    var w = DATA.weather.states[state.weather] || DATA.weather.states.day;
    var o = cl.weather && cl.weather[w.id];
    if (!o) return w;
    var m = {};
    Object.keys(w).forEach(function (k) { m[k] = w[k]; });
    Object.keys(o).forEach(function (k) { m[k] = o[k]; });
    return m;
  }
  // v14: 예전 계절 id 호환(다른 기후의 옛 2계절 이름 → 공통 4계절)
  var SEASON_ALIAS = { rainy: 'summer', dry: 'autumn', heat: 'summer', cool: 'autumn', thaw: 'spring' };
  function canonicalSeason(id) { return SEASON_ALIAS[id] || id; }
  function seasonOf(state) {
    var cl = climateOf(state);
    var id = canonicalSeason((state && state.season) || cl.seasons[0]);
    if (cl.seasons.indexOf(id) < 0) id = cl.seasons[0];
    var info = cl.seasonInfo[id] || { name: id, icon: '' };
    return { id: id, name: info.name, icon: info.icon, idx: cl.seasons.indexOf(id), len: cl.seasonSec, list: cl.seasons };
  }
  function setClimate(state, id) {
    var cl = DATA.climates.list[id];
    if (!cl) return { ok: false, reason: 'climate' };
    var same = state.climate === id;
    state.climate = id; state.seasonT = 0;
    // v14: 실제 달력이 있으면 그 날짜의 계절로, 없으면 봄부터
    state.seasonForce = null;
    state.season = state.gameDay != null ? seasonForDate(cl, state.gameDay) : cl.seasons[0];
    return { ok: true, same: same, climate: id, name: cl.name, season: state.season };
  }
  function setSeason(state, id) {
    var cl = climateOf(state);
    var cid = canonicalSeason(id);
    if (cl.seasons.indexOf(cid) < 0) return false;
    state.season = cid; state.seasonForce = cid; state.seasonT = 0;
    return true;
  }
  function regionKillsOf(state, id) {
    return (state && state.regionKills && state.regionKills[id]) || 0;
  }
  function regionGoal(state) {
    var cl = climateOf(state);
    var k = regionKillsOf(state, cl.id);
    return { climate: cl.id, name: cl.name, icon: cl.icon, kills: k, need: cl.goalNeed, cleared: k >= cl.goalNeed, text: cl.goalText };
  }
  function regionCleared(state, id) {
    var cl = DATA.climates.list[id];
    if (!cl) return false;
    return regionKillsOf(state, id) >= cl.goalNeed;
  }
  function nextRegion(state) {
    var order = DATA.climates.order, cur = climateOf(state).id, at = order.indexOf(cur);
    for (var k = 1; k <= order.length; k++) {
      var id = order[(at + k) % order.length];
      if (!regionCleared(state, id)) return id;
    }
    return null;
  }

  // ---------- v2: 날씨·낮밤 → v14: 실제 시각·태양 계산 ----------
  //  게임 날짜(gameDay: 1970-01-01부터의 일 수, KST) · 시각(gameMin: 0~1440분, KST)
  var KST_MS = 9 * 3600 * 1000;
  function syncClock(state, ms) {
    var t = (ms == null ? Date.now() : ms) + KST_MS;
    state.gameDay = Math.floor(t / 86400000);
    state.gameMin = (t % 86400000) / 60000;
    return { gameDay: state.gameDay, gameMin: state.gameMin };
  }
  function dateOfDay(day) {
    var d = new Date(day * 86400000);
    return { month: d.getUTCMonth() + 1, date: d.getUTCDate(), doy: Math.floor((day * 86400000 - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000) };
  }
  function seasonForDate(cl, gameDay) {
    var p = dateOfDay(gameDay), md = p.month * 100 + p.date;
    var b = cl.seasonBounds || [];
    var out = 'winter';
    for (var i = 0; i < b.length; i++) { if (md >= b[i].md) out = b[i].id; }
    // 경계 앞(예: 1~2월)은 마지막 계절(겨울)로
    if (md < b[0].md) out = b[b.length - 1].id;
    return out;
  }
  // 태양 적위·시각각(대기 굴절 −0.833° 포함) — 일출·일몰 시각(게임 시각, 시 단위). 외부 라이브러리 0
  function solarHours(latDeg, doy) {
    var g = 2 * Math.PI / 365 * (doy - 1);
    var decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    var lat = latDeg * Math.PI / 180;
    var cosH = (Math.sin(-0.833 * Math.PI / 180) - Math.sin(lat) * Math.sin(decl)) / (Math.cos(lat) * Math.cos(decl));
    cosH = Math.max(-1, Math.min(1, cosH));
    var H = Math.acos(cosH) * 180 / Math.PI / 15;
    var noon = DATA.time.solarNoon;
    return { rise: noon - H, set: noon + H, dayLen: H * 2, noon: noon };
  }
  function sunOf(state) {
    var cl = climateOf(state);
    var lat = DATA.time.lat[cl.id] || 40;
    var doy = state.gameDay != null ? dateOfDay(state.gameDay).doy : 1;
    return solarHours(lat, doy);
  }
  // 위상: 여명 · 낮 · 해 질 녘 · 밤 (해 질 녘/여명 길이는 위도가 높을수록 조금 길게)
  function phaseFor(state) {
    var T = DATA.time, s = sunOf(state);
    var h = (state.gameMin != null ? state.gameMin : 720) / 60;
    var cl = climateOf(state), lat = T.lat[cl.id] || 40;
    var wide = lat >= 55 ? 1.35 : 1;
    var db = T.dawnBefore * wide / 60, da = T.dawnAfter * wide / 60, kb = T.duskBefore * wide / 60, ka = T.duskAfter * wide / 60;
    if (h >= s.rise - db && h < s.rise + da) return 'dawn';
    if (h >= s.rise + da && h < s.set - kb) return 'day';
    if (h >= s.set - kb && h < s.set + ka) return 'dusk';
    return 'night';
  }
  // 날씨 겹 — 하루 4단계와 분리. 계절·기후 확률로 낮·여명·해 질 녘에만 비(모래바람·눈보라 포함)
  function rainyAt(state) {
    var cl = climateOf(state), sea = seasonOf(state), T = DATA.time;
    var ph = phaseFor(state);
    if (ph === 'night') return false;
    var p = ((T.rain[cl.id] || T.rain.meadow)[sea.id]) || 0;
    if (!(p > 0)) return false;
    var h = (state.gameMin || 0) / 60;
    var slot = (state.gameDay || 0) * 4 + Math.floor(h / 6);
    var x = Math.sin(slot * 127.1 + cl.id.length * 311.7) * 43758.5453;
    x = x - Math.floor(x);
    return x < p;
  }
  // v14 단일 진입점 — 기후 계산을 한곳에서: envOf(state) → 계절·위상·날씨·해
  function envOf(state) {
    var cl = climateOf(state), sea = seasonOf(state);
    var ph = phaseFor(state), rain = rainyAt(state);
    var sun = sunOf(state);
    return {
      climate: cl.id, climateName: cl.name, season: sea.id, seasonName: sea.name, seasonIcon: sea.icon,
      phase: ph, rainy: rain, weather: state.weather,
      sun: { rise: sun.rise, set: sun.set, dayLen: sun.dayLen },
      hour: Math.floor((state.gameMin || 0) / 60), minute: Math.floor((state.gameMin || 0) % 60),
      gameDay: state.gameDay, severity: (sea.id === 'winter' ? 1 : 0)
    };
  }
  function weatherOf(state) { return climateWeather(state); }
  function weatherDecayMult(state) {
    var w = climateWeather(state);
    var cl = climateOf(state);
    var sea = seasonOf(state);
    var extra = w.decay - 1;
    var t = tribeOf(state), c = clothingOf(state);
    if (w.id === 'night' && extra > 0) {
      // 밤 추위: 거인은 강하고(×0.5) 소인은 약하다(×1.2). 털 조끼 = 절반으로 · 균형 의복 = 0.75
      var m = 1;
      if (t) m *= t.coldExtraMult;
      if (c && c.coldResist === 'full') m = Math.min(m, 0.5);
      else if (c && c.coldResist === 'half') m = Math.min(m, 0.75);
      extra *= m;
    } else if (w.id === 'day' && t && t.dayHeat) {
      // 땡볕(낮): 거인은 더위에 약하고(＋0.12) 소인은 강하다(−0.08). 가죽 망토를 입으면 더위를 견딘다(0)
      // v11: 초원(기본 날씨)은 그대로, 사막처럼 hot 인 날씨는 기본 폭염 위에 종족 더위 성분을 더한다
      if (w.hot) extra = extra + ((c && c.heatResist) ? 0 : t.dayHeat);
      else if (!cl.weather || !cl.weather.day) extra = (c && c.heatResist) ? 0 : t.dayHeat;
    }
    // v11: 기후별 계절 배율 (초원은 1이라 v10 수치 그대로)
    var sm = (cl.seasonDecay && cl.seasonDecay[sea.id]) || 1;
    if (sm !== 1) extra = (1 + extra) * sm - 1;
    if (extra > 0 && w.wind && state.fuelGuard > 0 && state.fuelGuardSec > 0) extra *= (1 - state.fuelGuard);
    return Math.max(0.5, 1 + extra);
  }
  function fireDecayPerSec(state) { return DATA.fire.decayPerSec * weatherDecayMult(state); }
  // v12: 불씨 유예(warmup) — 방금 피운 불은 처음엔 거의 줄지 않고, 시간이 지나며 점점 빨리 탄다.
  //   fireAge < graceSec → 0 · graceSec ~ graceSec+rampSec → 0→1 선형 · 그 뒤 → 1
  function warmupFactor(state) {
    var w = DATA.fire.warmup;
    var age = state.fireAge || 0;
    if (age < w.graceSec) return 0;
    if (age < w.graceSec + w.rampSec) return (age - w.graceSec) / w.rampSec;
    return 1;
  }
  // warmupFactor 를 0부터 age 까지 적분한 값(초). 큰 dt 한 번에도 유예 구간의 감소량을 정확히 계산한다.
  function warmupIntegral(age) {
    var w = DATA.fire.warmup;
    if (!(age > w.graceSec)) return 0;
    if (age < w.graceSec + w.rampSec) {
      var x = age - w.graceSec;
      return x * x / (2 * w.rampSec);
    }
    return w.rampSec / 2 + (age - (w.graceSec + w.rampSec));
  }
  // v14: 시계 — 게임 시각이 배속(×6)으로 흐르고, 실제 달력으로 계절이 정해진다.
  //   검수·세이브 훅: setSeason(state, id) 은 강제 계절(seasonForce), setWeather(state, id) 는 강제 날씨(weatherForce).
  //   강제 계절이 있는 동안에는 옛 계절 시계(seasonT)로 4계절이 순환하고, 없으면 실제 달력(seasonBounds)을 따른다.
  function tickWeather(state, dtSec) {
    if (!(dtSec > 0)) return false;
    if (state.gameDay == null) syncClock(state, Date.now());
    var changed = false;
    var T = DATA.time, cl = climateOf(state);
    state.weatherT = (state.weatherT || 0) + dtSec;
    // 게임 시각 진행 (배속 ×6 → 실제 1초에 게임 6초)
    state.gameMin = (state.gameMin == null ? 720 : state.gameMin) + dtSec * T.scale / 60;
    while (state.gameMin >= 1440) { state.gameMin -= 1440; state.gameDay = (state.gameDay || 0) + 1; }
    if (state.seasonForce) {
      var si = cl.seasons.indexOf(canonicalSeason(state.season));
      if (si < 0) si = 0;
      state.seasonT = (state.seasonT || 0) + dtSec;
      while (state.seasonT >= cl.seasonSec) {
        state.seasonT -= cl.seasonSec;
        si = (si + 1) % cl.seasons.length;
        state.season = cl.seasons[si]; state.seasonForce = state.season;
        changed = true;
      }
    } else {
      var ns = seasonForDate(cl, state.gameDay);
      if (ns !== state.season) { state.season = ns; changed = true; }
    }
    // 하루 위상 · 날씨 겹 (강제 날씨가 있으면 그대로 둔다)
    if (!state.weatherForce) {
      var ph = phaseFor(state);
      var w = rainyAt(state) ? 'rain' : ph;
      if (w !== state.weather) { state.weather = w; changed = true; }
    }
    return changed;
  }
  function setWeather(state, id) {
    if (id == null) { state.weatherForce = null; return true; }
    if (!DATA.weather.states[id]) return false;
    state.weather = id; state.weatherT = 0; state.weatherForce = id;
    return true;
  }

  // ---------- v2: 무기 내구도 ----------
  function axeUsable(state) { return !!state.axeEquipped && (state.axeDura === undefined ? true : state.axeDura > 0); }
  function durabilityWord(dura, maxDur) {
    var d = DATA.durability;
    var max = maxDur || d.max;
    if (dura === undefined) return d.worry;
    if (dura <= 0) return d.broken;
    var ratio = dura / max;
    if (ratio >= d.toughAt) return d.worry;
    if (ratio >= d.wornAt) return d.worn;
    return d.cracked;
  }
  function axeMax(state) { return state.polishedAxe ? DATA.polishedAxe.durMax : DATA.durability.max; }
  function axeWord(state) { return state.axeEquipped ? durabilityWord(state.axeDura, axeMax(state)) : '없음'; }
  function wearAxe(state, n) {
    if (!state.axeEquipped) return { worn: 0, broke: false, word: '없음' };
    if (state.axeDura === undefined) state.axeDura = axeMax(state);
    var before = state.axeDura;
    state.axeDura = Math.max(0, state.axeDura - n);
    return { worn: before - state.axeDura, broke: before > 0 && state.axeDura === 0, word: durabilityWord(state.axeDura, axeMax(state)) };
  }
  function repairReason(state) {
    if (!state.axeEquipped) return 'no-axe';
    if (state.axeDura >= axeMax(state)) return 'fine';
    if (available(state, 'stone') < DATA.repair.cost.stone || available(state, 'wood') < DATA.repair.cost.wood) return 'lack';
    return null;
  }
  function canRepairAxe(state) { return repairReason(state) === null; }
  function repairAxe(state) {
    var why = repairReason(state);
    if (why) return { ok: false, reason: why };
    payCost(state, DATA.repair.cost);
    state.axeDura = axeMax(state);
    return { ok: true, word: durabilityWord(state.axeDura, axeMax(state)) };
  }

  // ---------- v13: 돌창(투창) · 간석기 도끼 · 지방 ----------
  function firstCraftMark(state, key) {
    if (!state.firstCraft) state.firstCraft = {};
    if (state.firstCraft[key]) return false;
    state.firstCraft[key] = 1;
    return true;
  }
  // 돌창은 한 자루만 — 없거나 부러졌을 때만 만든다/손질한다. 던지면 부러지고 회수는 없다.
  function spearReason(state) {
    if (state.spear === 'ready') return 'owned';
    var cost = state.spear === 'broken' ? DATA.spear.repair : DATA.spear.cost;
    if (!canAfford(state, cost)) return 'lack';
    return null;
  }
  function canCraftSpear(state) { return spearReason(state) === null; }
  function craftSpear(state) {
    var why = spearReason(state);
    if (why) return { ok: false, reason: why };
    var wasBroken = state.spear === 'broken';
    payCost(state, wasBroken ? DATA.spear.repair : DATA.spear.cost);
    state.spear = 'ready';
    var first = !wasBroken && firstCraftMark(state, 'spear');
    return { ok: true, repaired: wasBroken, first: first, name: DATA.spear.name };
  }
  function breakSpear(state) {
    if (state.spear !== 'ready') return { ok: false, reason: 'no-spear' };
    state.spear = 'broken';
    return { ok: true, name: DATA.spear.name };
  }
  function spearWord(state) { return state.spear === 'ready' ? DATA.spear.name : (state.spear === 'broken' ? '부러진 돌창' : '없음'); }
  function polishedReason(state) {
    if (!state.axeEquipped) return 'no-axe';
    if (state.polishedAxe) return 'owned';
    if (!canAfford(state, DATA.polishedAxe.cost)) return 'lack';
    return null;
  }
  function canCraftPolished(state) { return polishedReason(state) === null; }
  function craftPolished(state) {
    var why = polishedReason(state);
    if (why) return { ok: false, reason: why };
    payCost(state, DATA.polishedAxe.cost);
    state.polishedAxe = true;
    state.axeDura = axeMax(state);
    var first = firstCraftMark(state, 'polished');
    return { ok: true, first: first, name: DATA.polishedAxe.name };
  }
  function grindReason(state) {
    if (state.grindstone) return 'owned';
    if (!canAfford(state, DATA.grindstone.cost)) return 'lack';
    return null;
  }
  function canCraftGrind(state) { return grindReason(state) === null; }
  function craftGrind(state) {
    var why = grindReason(state);
    if (why) return { ok: false, reason: why };
    payCost(state, DATA.grindstone.cost);
    state.grindstone = true;
    return { ok: true, name: DATA.grindstone.name };
  }
  // 유인 미끼 — 지방 1조각. 사냥에서 짐승을 유인해 기습(첫 일격이 확실한 급소·휘청)한다.
  function useBait(state) {
    if ((state.res.fat || 0) < 1) return { ok: false, reason: 'none' };
    state.res.fat -= 1;
    return { ok: true, ambush: true };
  }

  // ---------- v13: 젖음·겨울 저장 ----------
  // 불 온기 안(inWarm)에서는 마른다. 비·눈보라에 온기 밖이면 젖는다. 그 외에는 아주 천천히 마른다.
  function wetTick(state, dtSec, inWarm) {
    if (!(dtSec > 0)) return 0;
    var prev = state.wet || 0;
    var warm = !!(inWarm && state.opened && state.fire > 0);
    if (warm) {
      var dry = state.fuelGuard && state.fuelGuardSec > 0 ? 1.5 : 1;
      state.wet = Math.max(0, prev - dtSec / DATA.wet.drySec * dry);
    } else if (state.weather === 'rain') {
      state.wet = Math.min(1, prev + dtSec / DATA.wet.riseSec);
    } else {
      state.wet = Math.max(0, prev - dtSec / (DATA.wet.riseSec * 2));
    }
    return state.wet - prev;
  }
  function wetStage(state) {
    var w = state.wet || 0, W = DATA.wet.words;
    if (w < 0.25) return { key: 'dry', word: '' };
    if (w < 0.6) return { key: 'wet', word: W.wet };
    if (w < 0.85) return { key: 'heavy', word: W.heavy };
    return { key: 'shiver', word: W.shiver };
  }
  // 젖은 채 밤·해 질 녘·비를 맞으면 기운 회복이 더디다 (불씨에는 이중 페널티 없음)
  function wetStaminaMul(state) {
    var w = state.wet || 0;
    if (w < 0.35) return 1;
    var harsh = state.weather === 'night' || state.weather === 'dusk' || state.weather === 'rain';
    return harsh ? 1 - 0.5 * Math.min(1, w) : 1 - 0.2 * Math.min(1, w);
  }
  function isWinter(state) { return seasonOf(state).id === 'winter'; }
  function winterYield(y) { return Math.max(1, Math.round(y * DATA.winter.yieldMult)); }

  // ---------- v13: 부족민 비언어 교감 합류 ----------
  function tribesmanOf(state) {
    var cid = (state && state.climate) || 'meadow';
    return DATA.tribesman.tribes[cid] || DATA.tribesman.tribes.meadow;
  }
  // act: 'crouch'(웅크려 다가가기) → 'palm'(빈손 손바닥) → 'meat'(고기 건네기) → 합류
  function tribesmanGreet(state, act) {
    if (!state.tribesman) state.tribesman = { step: 0, joined: false };
    var st = state.tribesman;
    if (st.joined) return { ok: true, step: 3, joined: true, act: 'nod', text: '부족민이 고개를 끄덕이며 불을 가리킨다' };
    if (act === 'crouch' && st.step === 0) {
      st.step = 1;
      return { ok: true, step: 1, joined: false, act: 'crouch', text: '…경계가 조금 풀렸다. 빈손을 보이며 손바닥을 펴 보이자' };
    }
    if (act === 'palm' && st.step === 1) {
      st.step = 2;
      return { ok: true, step: 2, joined: false, act: 'palm', text: '…조심스레 다가온다. 고기 냄새를 맡는다 — 고기를 건네자' };
    }
    if (act === 'meat' && st.step === 2) {
      if ((state.res.meat || 0) < 1) return { ok: false, reason: 'no-meat', step: 2, joined: false };
      state.res.meat -= 1;
      st.step = 3; st.joined = true;
      return { ok: true, step: 3, joined: true, act: 'meat', text: '고기를 받아 든다 — 부족민이 따라와 모닥불 곁에 앉았다' };
    }
    return { ok: false, reason: 'step', step: st.step, joined: false };
  }

  // ---------- v2: 「돈 외 무수치」 상태 말 ----------
  function hpMood(hp, maxHp) {
    maxHp = maxHp || DATA.player.maxHp;
    var p = maxHp > 0 ? hp / maxHp : 0;
    var W = DATA.hpWords;
    if (hp <= 0) return W.down;
    if (p >= 0.8) return W.fine;
    if (p >= 0.55) return W.tired;
    if (p >= 0.30) return W.hurt;
    return W.critical;
  }
  function enemyMood(hp, maxHp) {
    if (hp <= 0) return DATA.enemyWords.down;
    var p = maxHp > 0 ? hp / maxHp : 0;
    if (p >= 0.70) return DATA.enemyWords.fine;
    if (p >= 0.35) return DATA.enemyWords.tired;
    return DATA.enemyWords.critical;
  }

  function attackPower(state) {
    return DATA.player.baseAtk + (axeUsable(state) ? DATA.axe.atkBonus : 0);
  }
  function weaponWord(state) {
    if (!axeUsable(state)) return '맨손';
    return state.polishedAxe ? DATA.polishedAxe.name : DATA.axe.name;
  }

  // v1: 불이 꺼졌는지(어둠) · 탈진(기어가기) 상태인지
  function isDark(state) { return !!(state.opened && state.fire <= 0); }
  function isCrawling(state) { return !!state.crawling; }

  // 채집 소요 시간: 돌도끼 = 2배 빠름 / 어둠 = 1.8배 느림 / 탈진 = 2배 느림 / 가방 무게 / 비 오면 샘물 빠름 / v8: 종족 기본 배율 1.0(전 종족 같음), 의복 보정만 곱한다
  function gatherSeconds(nodeKey, state) {
    var n = DATA.nodes[nodeKey];
    var sec = n.seconds;
    if (axeUsable(state)) sec /= (state.polishedAxe ? DATA.polishedAxe.gatherSpeed : DATA.axe.gatherSpeed);
    if (isDark(state)) sec *= DATA.fire.darkGatherSlow;
    if (state.crawling) sec *= DATA.crawl.gatherSlow;
    var bm = bagMood(state);
    if (bm.slow > 1) sec *= bm.slow;
    if (nodeKey === 'spring' && state.weather === 'rain') sec *= DATA.weather.states.rain.springFactor;
    sec *= tribeTimeMult(state);
    return sec;
  }

  // 지금 걸려 있는 속도 안내 (화면 표시용 — 숫자 없이 말로)
  // v11: 채집 바 문구를 한 줄로 정리 — '묵직해서 느림'은 채집 시간을 바꾸지 않으므로 뺀다(실제 과적일 때만),
  //      상태 뱃지와 겹치는 '어둠에 느림'도 반복해 넣지 않는다. 가장 중요한 한 가지만 보인다.
  function speedNote(state) {
    if (state.crawling) return '탈진이라 느림';
    if (bagMood(state).key === 'over') return '과적이라 느림';
    if (axeUsable(state)) return (state.polishedAxe ? '간석기 도끼로 빠르게' : '돌도끼로 빠르게');
    return '';
  }

  function addRes(state, res, n) {
    var cap = DATA.caps[res];
    if (cap === undefined) return 0;
    var cur = state.res[res] || 0;
    var add = Math.max(0, Math.min(n, cap - cur));
    state.res[res] = cur + add;
    return add;
  }

  // 노드 하나 채집 완료 → 결과 { ok, res, gained, capped, bonus, reason }
  function gatherNode(state, nodeKey, rng) {
    var n = DATA.nodes[nodeKey];
    if (!n) return { ok: false, reason: 'node', res: null, gained: 0, capped: false, bonus: false };
    var room = DATA.caps[n.res] - state.res[n.res];
    if (room <= 0) return { ok: false, reason: 'full', res: n.res, gained: 0, capped: true, bonus: false };
    // v13: 겨울에는 수확이 줄어든다 — 겨울은 '밖에서 못 버는 계절'
    var want = isWinter(state) ? winterYield(n.yield) : n.yield;
    var gained = addRes(state, n.res, want);
    var capped = gained < want;
    // v3: 소인 털 조끼 · 평인 균형 의복 — 채집을 조금 더 챙긴다 (확률 추가 수확 +1)
    var bonus = false;
    var c = clothingOf(state);
    if (c && c.gatherBonusChance > 0 && (state.res[n.res] || 0) < DATA.caps[n.res]) {
      rng = rng || Math.random;
      if (rng() < c.gatherBonusChance) {
        var extra = addRes(state, n.res, 1);
        if (extra > 0) { gained += extra; bonus = true; }
      }
    }
    // v2: 돌도끼로 잔가지(나무)·돌을 캐면 조금씩 닳는다
    var wear = null;
    if (axeUsable(state) && (n.res === 'wood' || n.res === 'stone')) wear = wearAxe(state, 1);
    return { ok: true, reason: null, res: n.res, gained: gained, capped: capped, bonus: bonus, wear: wear };
  }

  function axeMissing(state) {
    var missing = [];
    ['wood', 'stone'].forEach(function (r) {
      var need = DATA.axe.cost[r] - available(state, r);
      if (need > 0) missing.push({ res: r, need: need });
    });
    return missing;
  }

  function canCraftAxe(state) {
    return !state.axeEquipped && axeMissing(state).length === 0;
  }

  function craftAxe(state) {
    if (state.axeEquipped) return { ok: false, reason: 'already' };
    if (!canCraftAxe(state)) return { ok: false, reason: 'lack', missing: axeMissing(state) };
    payCost(state, DATA.axe.cost);
    state.axeEquipped = true;
    state.axeDura = axeMax(state);
    var first = firstCraftMark(state, 'axe');
    return { ok: true, first: first };
  }

  // ---------- v1: 불 위에서 육포 말리기 (불이 켜져 있을 때만) ----------

  function jerkyReason(state) {
    if (!state.opened || state.fire <= 0) return 'no-fire';
    if (state.fire <= DATA.jerky.fireCost) return 'low-fire';
    if (available(state, 'meat') < DATA.jerky.cost.meat) return 'lack';
    if ((state.res.jerky || 0) >= DATA.caps.jerky) return 'full';
    return null;
  }
  function canCraftJerky(state) { return jerkyReason(state) === null; }
  function craftJerky(state) {
    var why = jerkyReason(state);
    if (why) return { ok: false, reason: why };
    consume(state, 'meat', DATA.jerky.cost.meat);
    state.fire = Math.max(0, state.fire - DATA.jerky.fireCost);
    var gained = addRes(state, 'jerky', 1);
    if (gained < 1) {
      return { ok: false, reason: 'full' };
    }
    // v13: 육포를 말리면 자투리 지방이 함께 떨어진다 — 유인 미끼 1조각
    var fat = addRes(state, 'fat', state.grindstone ? 2 : 1);
    return { ok: true, gained: gained, fat: fat, fire: state.fire };
  }

  // ---------- v2: 마른 장작 · 송진 장작 만들기 (불이 켜져 있을 때만) ----------
  function drywoodReason(state) {
    var it = DATA.firewood.items.drywood;
    if (!state.opened || state.fire <= 0) return 'no-fire';
    if (available(state, 'wood') < it.craft.wood) return 'lack';
    if ((state.res.drywood || 0) >= DATA.caps.drywood) return 'full';
    return null;
  }
  function craftDrywood(state) {
    var why = drywoodReason(state);
    if (why) return { ok: false, reason: why };
    consume(state, 'wood', DATA.firewood.items.drywood.craft.wood);
    var gained = addRes(state, 'drywood', 1);
    if (gained < 1) return { ok: false, reason: 'full' };
    return { ok: true, gained: gained, res: 'drywood' };
  }
  function resinwoodReason(state) {
    var it = DATA.firewood.items.resinwood;
    if (!state.opened || state.fire <= 0) return 'no-fire';
    if ((state.res.resinwood || 0) >= DATA.caps.resinwood) return 'full';
    if (available(state, 'drywood') >= it.craft.drywood) return null;
    if (available(state, 'wood') >= it.altCraft.wood) {
      if (state.fire <= it.altCraft.fireCost) return 'low-fire';
      return null;
    }
    return 'lack';
  }
  function craftResinwood(state) {
    var why = resinwoodReason(state);
    if (why) return { ok: false, reason: why };
    var it = DATA.firewood.items.resinwood;
    var via;
    if (available(state, 'drywood') >= it.craft.drywood) { consume(state, 'drywood', it.craft.drywood); via = 'drywood'; }
    else { consume(state, 'wood', it.altCraft.wood); state.fire = Math.max(0, state.fire - it.altCraft.fireCost); via = 'wood'; }
    var gained = addRes(state, 'resinwood', 1);
    if (gained < 1) return { ok: false, reason: 'full' };
    return { ok: true, gained: gained, via: via, fire: state.fire };
  }

  // ---------- v1: 회복 포션 (물·열매·육포 먹기 / 마시기) ----------

  function bestFood(state) {
    for (var i = 0; i < DATA.foodOrder.length; i++) {
      var f = DATA.foodOrder[i];
      if ((state.res[f] || 0) > 0) return f;
    }
    return null;
  }
  function hasAnyFood(state) {
    for (var i = 0; i < DATA.foodOrder.length; i++) {
      if ((state.res[DATA.foodOrder[i]] || 0) > 0) return true;
    }
    return false;
  }

  // 밖에서(탈진 복구·전투 전) 먹기: 보유분 1개 → HP 회복, HP>0이 되면 탈진 해제
  function eatFood(state, what) {
    if (!what) what = bestFood(state);
    if (!what) return { ok: false, reason: 'none' };
    var heal = DATA.heals[what];
    if (heal === undefined) return { ok: false, reason: 'item' };
    if ((state.res[what] || 0) < 1) return { ok: false, reason: 'none', what: what };
    var maxHp = maxHpOf(state);
    if (state.hp >= maxHp) return { ok: false, reason: 'full', what: what };
    state.res[what] -= 1;
    var before = state.hp;
    state.hp = Math.min(maxHp, state.hp + heal);
    var wasCrawl = !!state.crawling;
    if (state.crawling && state.hp > 0) state.crawling = false;
    return { ok: true, what: what, heal: state.hp - before, hp: state.hp, recovered: wasCrawl && !state.crawling };
  }

  // ---------- 첫 장면: 타는 나무 → 첫 불씨 → 모닥불 피우기 ----------

  // 번개로 타오르는 나무 곁에서 첫 불씨(불꽃석 1)를 얻는다.
  function collectEmber(state) {
    if (state.opened) return { ok: false, reason: 'already' };
    if (state.ember > 0) return { ok: false, reason: 'already' };
    state.ember = 1;
    return { ok: true };
  }

  // 첫 불씨를 모닥불에 넣어 불을 피운다 → 거점 탄생, 불씨 100%.
  function lightCampfire(state) {
    if (state.opened) return { ok: false, reason: 'already' };
    if (state.ember < 1) return { ok: false, reason: 'no-ember' };
    state.ember = 0;
    state.opened = true;
    state.fire = DATA.fire.max;
    state.fireAge = 0;   // v12: 첫 불 피우기 → 유예 시작
    return { ok: true };
  }

  // 시간이 지난 만큼 불씨 감소 (v2: 날씨 배율 + 좋은 장작의 비·바람 저항). 꺼지는 순간 out:true 를 한 번 돌려준다.
  // v12: fireAge 를 먼저 옮기고, 그 구간의 유예 배율(warmupFactor 0~1)을 곱해 줄인다 — 큰 dt 도 면적을 정확히 적분.
  function tickFire(state, dtSec) {
    if (!state.opened || state.fire <= 0 || !(dtSec > 0)) return { out: false };
    var was = state.fire;
    var age0 = state.fireAge || 0;
    var age1 = age0 + dtSec;
    state.fireAge = age1;
    var warmSec = warmupIntegral(age1) - warmupIntegral(age0);
    state.fire = Math.max(0, state.fire - fireDecayPerSec(state) * warmSec);
    if (state.fuelGuardSec > 0) {
      state.fuelGuardSec = Math.max(0, state.fuelGuardSec - dtSec);
      if (state.fuelGuardSec === 0) state.fuelGuard = 0;
    }
    return { out: was > 0 && state.fire <= 0 };
  }

  // 앱을 닫아 둔 동안 지난 시간의 감소(최소 offlineFloor 까지만).
  function applyOfflineDecay(state, elapsedSec) {
    if (!state.opened || state.fire <= 0 || !(elapsedSec > 0)) return;
    state.fire = Math.max(DATA.fire.offlineFloor, state.fire - DATA.fire.decayPerSec * elapsedSec);
  }

  // v12: 예상 잔여 시간(초) — 지금 날씨 배율과 유예 곡선이 그대로 이어진다고 보고 계산한다.
  //   유예(30초)+가속(90초) 구간이 남아 있으면 그만큼 더 오래 간다 → '약 N분 남음' 표시가 어긋나지 않는다.
  function fireRemainingSec(state) {
    if (!state.opened || state.fire <= 0) return 0;
    var d = fireDecayPerSec(state);
    if (!(d > 0)) return 0;
    var w = DATA.fire.warmup, g = w.graceSec, r = w.rampSec;
    var age = state.fireAge || 0;
    var need = warmupIntegral(age) + state.fire / d;   // 0에서 목표 시각까지의 유예 적분값
    var until = need <= r / 2 ? g + Math.sqrt(2 * r * need) : g + r + (need - r / 2);
    return Math.max(0, until - age);
  }

  function fireIsOut(state) {
    return state.opened && state.fire <= 0;
  }

  // 가장 좋은 장작 고르기 (송진 장작 → 마른 장작 → 잔가지), 없으면 null
  function bestFirewood(state) {
    for (var i = 0; i < DATA.firewood.order.length; i++) {
      if (available(state, DATA.firewood.order[i]) > 0) return DATA.firewood.order[i];
    }
    return null;
  }
  function firewoodOf(kind) { return DATA.firewood.items[kind] || null; }

  // 장작 넣기 (v2): kind 를 고르지 않으면 가진 것 중 가장 좋은 장작. 불이 살아 있을 때만, 최대 200%(20분)까지 비축.
  // 마른/송진 장작은 불씨를 더 크게 올리고 비·바람 저항 버프를 건다.
  // v12: 장작 추가로는 fireAge 를 초기화하지 않는다 — 유예는 불을 (다시) 피울 때 한 번뿐.
  function addWoodToFire(state, kind) {
    if (!state.opened) return { ok: false, reason: 'not-lit' };
    if (state.fire <= 0) return { ok: false, reason: 'out' };
    if (!kind) kind = bestFirewood(state);
    if (!kind) return { ok: false, reason: 'no-wood' };
    var item = firewoodOf(kind);
    if (!item) return { ok: false, reason: 'item', kind: kind };
    if (available(state, kind) < 1) return { ok: false, reason: 'no-wood', kind: kind };
    if (state.fire >= DATA.fire.overMax) return { ok: false, reason: 'full', kind: kind };
    var before = state.fire;
    consume(state, kind, 1);
    state.fire = Math.min(DATA.fire.overMax, before + item.restore);
    if (item.guard > 0) {
      state.fuelGuard = Math.max(state.fuelGuard || 0, item.guard);
      state.fuelGuardSec = Math.max(state.fuelGuardSec || 0, item.guardSec);
    }
    return { ok: true, relit: false, kind: kind, name: item.name, over: state.fire > DATA.fire.max, fire: state.fire, gained: Math.round(state.fire - before), guard: item.guard };
  }

  // 새 불꽃(불꽃석 1)으로 꺼진 모닥불 다시 피우기
  function relightFire(state) {
    if (!state.opened) return { ok: false, reason: 'not-lit' };
    if (state.fire > 0) return { ok: false, reason: 'lit' };
    if (state.flame < 1) return { ok: false, reason: 'no-flame' };
    state.flame -= 1;
    state.fire = DATA.fire.relight;
    state.fireAge = 0;   // v12: 꺼진 불을 다시 피우면 유예를 새로 받는다
    state.flameTries = 0;
    return { ok: true, fire: state.fire };
  }

  // 불이 꺼져 있는 동안 채집 → 새 불꽃 탐색 (확률 chance, guarantee 회째에는 확정)
  function rollFlameFind(state, rng) {
    rng = rng || Math.random;
    if (!isDark(state)) return { found: false, reason: 'lit' };
    if (state.flame >= DATA.flame.max) return { found: false, reason: 'full' };
    state.flameTries = (state.flameTries || 0) + 1;
    var found = state.flameTries >= DATA.flame.guarantee || rng() < DATA.flame.chance;
    if (found) {
      state.flame += 1;
      state.flameTries = 0;
      return { found: true, flame: state.flame, tries: 0 };
    }
    return { found: false, flame: state.flame, tries: state.flameTries };
  }

  // 탈진 중 채집을 마쳤을 때 야생 들토끼가 기습할 확률
  function rollAmbush(state, rng) {
    rng = rng || Math.random;
    if (!state.crawling) return false;
    return rng() < DATA.crawl.ambushChance;
  }

  // 탈진 중 몬스터와 마주쳐 '죽은 척' — 위기는 넘기지만 그만큼 시간이 흐르고 불씨도 준다
  function playDead(state) {
    var sec = DATA.crawl.playDeadSec;
    var before = state.fire;
    var r = tickFire(state, sec);
    var lost = Math.max(0, before - state.fire);
    return { ok: true, sec: sec, fireLost: Math.round(lost * 10) / 10, fireOut: r.out || (before > 0 && state.fire <= 0), fire: state.fire };
  }

  function restAtCampfire(state) {
    if (!state.opened || state.fire <= 0) return { ok: false, reason: 'no-fire', healed: 0 };
    var wasHp = state.hp, wasSt = state.stamina, wasWet = state.wet || 0;
    var maxHp = maxHpOf(state);
    // v13: 젖은 몸은 불 곁에서 마르며 — 젖은 채 쉬면 회복이 더디다(70%까지만)
    var goal = wasWet > 0.5 ? Math.max(wasHp, Math.round(maxHp * 0.7)) : maxHp;
    state.hp = Math.min(maxHp, goal);
    state.stamina = DATA.player.maxStamina;
    state.wet = 0;
    state.crawling = false;   // v1: 불 곁에서 쉬면 탈진도 풀린다
    return { ok: wasHp < maxHp || wasSt < DATA.player.maxStamina || wasWet > 0, healed: state.hp - wasHp, slowed: wasWet > 0.5 };
  }

  // ---------- 턴제 사냥 (GDD §4.6 Phase 1 전투 규칙) — v3: 들토끼 · 야생 멧돼지 ----------

  function createBattle(state, opts) {
    opts = opts || {};
    var kind = opts.enemy === 'boar' ? 'boar' : 'rabbit';
    var E = enemyData(kind);
    return {
      kind: kind,
      enemy: { name: E.name, hp: E.maxHp, maxHp: E.maxHp },
      owner: state,          // v2: 전투 중 돌도끼 마모·의복 효과를 위해 원본 상태를 붙여 둔다(저장하지 않음)
      player: {
        hp: state.hp, maxHp: maxHpOf(state),
        stamina: state.stamina, maxStamina: DATA.player.maxStamina,
        atk: attackPower(state), def: DATA.player.baseDef
      },
      turn: 1,
      phase: 'choose',       // 'choose' → 'won' | 'down' | 'fled'
      stunnedNext: false,    // 경직: 다음 턴 행동 불가
      defending: false,
      dodged: false,         // v3: 거인 가죽 망토 — 전투당 한 번 예고된 큰 기술을 흘려 넘긴다
      log: [],
      rng: opts.rng || Math.random
    };
  }

  // 이번 턴에 보여 줄 예고. 홀수 턴 = 기본 공격, 짝수 턴 = 예고형 큰 기술(방어하면 경직).
  function battleIntent(b) {
    var E = enemyData(b.kind);
    if (b.stunnedNext) {
      return { type: 'stunned', name: '행동 불가', dmg: 0, telegraph: false, line: E.name + '가 휘청거리며 아직 정신을 못 차렸다.' };
    }
    var charge = (b.turn % 2 === 0);
    var p = charge ? E.charge : E.basic;
    return { type: charge ? 'charge' : 'basic', name: p.name, dmg: p.dmg, telegraph: p.telegraph, line: p.line };
  }

  // v3: 멧돼지처럼 재빠른 상대를 피할 확률 — 평인 균형 의복(accuracy)이면 크게 줄어든다
  function evadeChanceFor(b) {
    var E = enemyData(b.kind);
    if (!E.evadeChance) return 0;
    var c = b.owner ? clothingOf(b.owner) : null;
    return E.evadeChance * (c && c.accuracy ? 0.4 : 1);
  }
  // v3: 거인 가죽 망토의 회피 반응 — 예고된 큰 기술(telegraph)을 전투당 한 번, 방어하지 않았을 때만 흘려 넘긴다
  function cloakDodge(b, intent) {
    if (!intent.telegraph || b.dodged) return false;
    var c = b.owner ? clothingOf(b.owner) : null;
    return !!(c && c.dodge);
  }

  // 플레이어 행동 1회 → 이번 턴 전체 해결. events 배열로 무슨 일이 있었는지 돌려준다.
  function battleAct(b, action) {
    if (b.phase !== 'choose') return { ok: false, reason: 'over', events: [], phase: b.phase };
    if (action !== 'attack' && action !== 'defend' && action !== 'flee') {
      return { ok: false, reason: 'action', events: [], phase: b.phase };
    }
    var events = [];
    var intent = battleIntent(b);
    var rng = b.rng;
    var E = enemyData(b.kind);

    if (action === 'attack') {
      // GDD §4.6 피해 공식: max(1, 공격력 × 속성배율 − 보스 방어). 속성배율 없음.
      // v2: 돌도끼는 휘두를 때마다 닳고, 부러지면 그 순간부터 맨손 수준이 된다. 문장에는 숫자를 쓰지 않는다.
      // v3: 재빠른 상대(멧돼지)는 확률로 몸을 틀어 피한다 — 평인 균형 의복을 입으면 잘 맞힌다.
      if (b.owner) b.player.atk = attackPower(b.owner);
      var evChance = evadeChanceFor(b);
      if (evChance > 0 && rng() < evChance) {
        events.push({ kind: 'player', text: E.name + '가 몸을 비틀어 슬쩍 피했다!', miss: true, dmg: 0 });
      } else {
        var withAxe = b.owner ? axeUsable(b.owner) : b.player.atk > DATA.player.baseAtk;
        var dmg = Math.max(1, b.player.atk - 0);
        b.enemy.hp = Math.max(0, b.enemy.hp - dmg);
        events.push({ kind: 'player', text: withAxe ? '돌도끼를 내리쳤다! ' + b.enemy.name + '가 비틀거린다.' : '주먹을 날렸다! ' + b.enemy.name + '에게 한 방 들어갔다.', dmg: dmg });
        if (b.owner && axeUsable(b.owner)) {
          var wear = wearAxe(b.owner, 1);
          if (wear.broke) {
            b.player.atk = attackPower(b.owner);
            events.push({ kind: 'system', text: '돌도끼가 부러졌다! 이제 맨손으로 싸워야 한다.' });
          }
        }
        if (b.enemy.hp === 0) {
          b.phase = 'won';
          events.push({ kind: 'system', text: b.enemy.name + '가 쓰러졌다!' });
          return { ok: true, events: events, phase: b.phase };
        }
      }
    } else if (action === 'defend') {
      b.defending = true;
      b.player.stamina = Math.min(b.player.maxStamina, b.player.stamina + 1);
      events.push({ kind: 'player', text: '방어 자세! 다음 공격을 막아내고 숨을 고른다.', defend: true });
    } else {
      if (rng() < E.fleeChance) {
        b.phase = 'fled';
        events.push({ kind: 'player', text: '도망쳤다! 모닥불로 돌아왔다.' });
        return { ok: true, events: events, phase: b.phase };
      }
      events.push({ kind: 'player', text: '도망치지 못했다!' });
    }

    // 몬스터 차례
    if (b.stunnedNext) {
      b.stunnedNext = false;
      events.push({ kind: 'enemy', text: b.enemy.name + '가 휘청거리며 한 턴을 놓쳤다.' });
    } else {
      var out;
      if (b.defending) {
        out = Math.max(1, Math.round(intent.dmg * E.defendFactor));
        b.player.hp = Math.max(0, b.player.hp - out);
        if (intent.telegraph) {
          b.stunnedNext = true; // 예고를 읽고 맞는 대응 → 경직(다음 턴 스킵)
          events.push({ kind: 'enemy', text: intent.name + '을 막아냈다! ' + b.enemy.name + '가 휘청거린다 — 다음 턴 행동 불가!', dmg: out, blocked: true, stagger: true });
        } else {
          events.push({ kind: 'enemy', text: intent.name + '을 방어했다.', dmg: out, blocked: true });
        }
      } else if (cloakDodge(b, intent)) {
        // v3: 거인 가죽 망토 — 큰 기술을 한 번 흘려 넘긴다 (전투당 한 번, 무적이 아니다)
        b.dodged = true;
        events.push({ kind: 'enemy', text: intent.name + '! — 가죽 망토를 휘날리며 훌쩍 흘려 넘겼다!', dmg: 0, dodged: true });
      } else {
        out = intent.dmg;
        b.player.hp = Math.max(0, b.player.hp - out);
        events.push({ kind: 'enemy', text: b.enemy.name + '의 ' + intent.name + '! — 한 대 맞았다.', dmg: out });
      }
      if (b.player.hp === 0) {
        b.phase = 'down';   // v1: 게임 오버 없음 — 탈진(기어가기)
        events.push({ kind: 'system', text: '눈앞이 깜깜해졌다… 기어서라도 살아남아야 한다!' });
        return { ok: true, events: events, phase: b.phase };
      }
    }

    b.defending = false;
    b.turn += 1;
    return { ok: true, events: events, phase: b.phase };
  }

  // 전투 중 회복 포션 먹기 (v1): 턴을 소모하지 않는다 — 먹고 바로 다음 행동.
  function battleEat(state, b, what) {
    if (b.phase !== 'choose') return { ok: false, reason: 'over', events: [] };
    if (!what) what = bestFood(state);
    if (!what) return { ok: false, reason: 'none', events: [] };
    var heal = DATA.heals[what];
    if (heal === undefined) return { ok: false, reason: 'item', events: [] };
    if ((state.res[what] || 0) < 1) return { ok: false, reason: 'none', events: [] };
    if (b.player.hp >= b.player.maxHp) return { ok: false, reason: 'full', events: [] };
    state.res[what] -= 1;
    var before = b.player.hp;
    b.player.hp = Math.min(b.player.maxHp, b.player.hp + heal);
    var got = b.player.hp - before;
    var verb = what === 'water' ? '마셨다' : '먹었다';
    return {
      ok: true, what: what, heal: got, hp: b.player.hp,
      events: [{ kind: 'player', text: DATA.resIcons[what] + ' ' + DATA.resNames[what] + '을(를) ' + verb + '! 기운이 올라온다.', eat: what, heal: got }]
    };
  }

  // 전투 결과를 저장 상태에 반영. 패배해도 잃는 것은 없다(GDD: 장비 파괴 없음, 손실 최소).
  // v1: HP 0 = 패배가 아니라 탈진(기어가기) — state.hp 0, state.crawling = true.
  // v3: 호칭이 오르면 titleUp, 「토끼 학살자」를 이번에 넘었으면 unlockedBoar=true.
  function finishBattle(state, b) {
    var kind = b.kind === 'boar' ? 'boar' : 'rabbit';
    var E = enemyData(kind);
    var out = { outcome: b.phase, loot: null, firstWin: false, kind: kind, titleUp: null, unlockedBoar: false };
    if (b.phase === 'won') {
      var beforeTitle = titleOf(state).word;
      var wasUnlocked = boarUnlocked(state);
      var loot = {};
      E.loot.forEach(function (l) {
        var n = l.min + Math.floor(b.rng() * (l.max - l.min + 1));
        loot[l.res] = addRes(state, l.res, n);
      });
      state.kills[kind] = (state.kills[kind] || 0) + 1;
      out.loot = loot;
      out.firstWin = !state.firstHuntDone;
      state.firstHuntDone = true;
      var after = titleOf(state);
      if (after.word && after.word !== beforeTitle) out.titleUp = after;
      if (boarUnlocked(state) && !wasUnlocked) out.unlockedBoar = true;
      state.hp = Math.max(1, b.player.hp);
      // v11: 지역 토벌 진칟 — 이번 처치로 지역 목표를 넘기면 다음 기후가 열린다
      var rcl = climateOf(state);
      if (!state.regionKills) state.regionKills = { meadow: 0, wetland: 0, desert: 0, snow: 0 };
      var wasCleared = regionKillsOf(state, rcl.id) >= rcl.goalNeed;
      state.regionKills[rcl.id] = regionKillsOf(state, rcl.id) + 1;
      var nowCleared = state.regionKills[rcl.id] >= rcl.goalNeed;
      out.region = { climate: rcl.id, name: rcl.name, kills: state.regionKills[rcl.id], need: rcl.goalNeed,
                     cleared: nowCleared, justCleared: !wasCleared && nowCleared,
                     next: nowCleared ? nextRegion(state) : null };
    } else if (b.phase === 'fled') {
      state.hp = Math.max(1, b.player.hp);
    } else if (b.phase === 'down' || b.phase === 'lost') {
      state.hp = 0;
      state.crawling = true;
      out.outcome = 'down';
    }
    state.stamina = b.player.stamina;
    return out;
  }

  // 지금 화면에 띄울 "다음 할 일" 한 줄 — 탈진/꺼진 불/잦아드는 불이 언제나 먼저다.
  // v12: 불을 다그치기보다 돌보는 어조 — 불씨가 넉넉하면(steadyAt 이상) 그렇다고 말해 준다.
  function nextStep(state) {
    if (!state.opened) {
      if (state.ember < 1) return { key: 'ember', text: '👆 번개로 타오르는 나무 곁에서 첫 불씨를 얻자' };
      return { key: 'light', text: '👆 모닥불 자리를 탭해 첫 불씨로 불을 피우자' };
    }
    if (state.crawling) return { key: 'crawl', text: '😮‍💨 탈진 — 물·열매·육포를 먹거나 샘물·열매를 채집해 일어나자' };
    if (state.fire <= 0) {
      if (state.flame > 0) return { key: 'fire', text: '🔥 새 불꽃이 있다! 모닥불을 탭해 다시 피우자' };
      return { key: 'fire', text: '💨 불이 꺼졌다 — 채집으로 새 불꽃을 찾아오자 (속도 1.8배 느림)' };
    }
    if (state.fire < DATA.fire.lowAt) return { key: 'fire', text: '🔥 불씨가 잦아들고 있다 — 모닥불을 탭해 장작을 넣어 주자' };
    if (!state.axeEquipped) {
      if (canCraftAxe(state)) return { key: 'craft', text: '재료가 모였다! 🔨 제작을 눌러 돌도끼를 만들자' };
      return { key: 'gather', text: '나무·바위·풀섶을 탭해 채집하자 — ' + (state.fire >= DATA.fire.steadyAt ? '불씨는 넉넉히 타고 있다' : '불씨도 틈틈이 돌봐 주자') };
    }
    if (!state.firstHuntDone) return { key: 'hunt', text: '돌도끼 완성! ⚔️ 사냥하러 가서 들토끼를 잡자' };
    // v3: 호칭 구간 → 깊은 숲길(야생 멧돼지) → 전진 거점
    if (!boarUnlocked(state)) {
      if ((state.kills.rabbit || 0) < 2) return { key: 'huntmore', text: '⚔️ 들토끼를 한 번 더 잡으면 새 호칭이 열린다' };
      return { key: 'huntmore', text: '⚔️ 들토끼를 더 잡아 호칭을 올리자 — 깊은 숲길이 열린다' };
    }
    if ((state.kills.boar || 0) < 1) return { key: 'boar', text: '🐗 깊은 숲길이 열렸다 — 사냥하러 가서 야생 멧돼지를 잡아보자' };
    if (!outpostBuilt(state)) return { key: 'outpost', text: '🏕️ 거점·보관에서 「전진 거점 세우기」로 먼 곳에 캠프를 마련하자' };
    return { key: 'done', text: DATA.goalDone };
  }

  // ---------- 저장 ----------
  var K = DATA.keys;
  function toStorage(s) {
    var o = {};
    o[K.wood] = String(s.res.wood);
    o[K.stone] = String(s.res.stone);
    o[K.fiber] = String(s.res.fiber);
    o[K.meat] = String(s.res.meat);
    o[K.hide] = String(s.res.hide);
    o[K.berry] = String(s.res.berry || 0);
    o[K.water] = String(s.res.water || 0);
    o[K.jerky] = String(s.res.jerky || 0);
    o[K.drywood] = String(s.res.drywood || 0);
    o[K.resinwood] = String(s.res.resinwood || 0);
    o[K.axe] = s.axeEquipped ? '1' : '0';
    o[K.axeDura] = String(s.axeDura === undefined ? DATA.durability.max : s.axeDura);
    o[K.killsRabbit] = String(s.kills.rabbit);
    o[K.hp] = String(s.hp);
    o[K.stamina] = String(s.stamina);
    o[K.firstHunt] = s.firstHuntDone ? '1' : '0';
    o[K.opened] = s.opened ? '1' : '0';
    o[K.ember] = String(s.ember || 0);
    o[K.fire] = String(Math.round((s.fire || 0) * 10) / 10);
    o[K.fireAge] = String(Math.round((s.fireAge || 0) * 10) / 10);
    o[K.flame] = String(s.flame || 0);
    o[K.flameTries] = String(s.flameTries || 0);
    o[K.crawling] = s.crawling ? '1' : '0';
    o[K.stash] = JSON.stringify(s.stash || emptyStash());
    o[K.weather] = s.weather || 'day';
    o[K.weatherT] = String(Math.round((s.weatherT || 0) * 10) / 10);
    o[K.fuelGuard] = String(s.fuelGuard || 0);
    o[K.fuelGuardSec] = String(Math.round((s.fuelGuardSec || 0) * 10) / 10);
    // v3: 종족·의복·확장 가방·전진 거점·지금 있는 거점·멧돼지 처치 수
    o[K.tribe] = s.tribe || '';
    o[K.clothing] = s.clothing || '';
    o[K.bigBag] = s.bigBag ? '1' : '0';
    o[K.killsBoar] = String((s.kills && s.kills.boar) || 0);
    o[K.outpost] = JSON.stringify({ built: (s.outpost && s.outpost.built) ? 1 : 0, stash: (s.outpost && s.outpost.stash) || emptyStash() });
    o[K.camp] = s.camp || 'home';
    // v11: 기후(지역) · 계절 · 지역별 토벌 수
    o[K.climate] = s.climate || 'meadow';
    o[K.season] = s.season || 'spring';
    o[K.seasonT] = String(Math.round((s.seasonT || 0) * 10) / 10);
    o[K.regionKills] = JSON.stringify(s.regionKills || { meadow: 0, wetland: 0, desert: 0, snow: 0 });
    // v13: 지방 · 돌창 · 간석기 도끼 · 젖음 · 첫 제작 연출 · 부족민
    o[K.fat] = String(s.res.fat || 0);
    o[K.spear] = (s.spear === 'ready' || s.spear === 'broken') ? s.spear : 'none';
    o[K.polishedAxe] = s.polishedAxe ? '1' : '0';
    o[K.grindstone] = s.grindstone ? '1' : '0';
    o[K.wet] = String(Math.round((s.wet || 0) * 100) / 100);
    o[K.firstCraft] = JSON.stringify(s.firstCraft || {});
    o[K.tribesman] = JSON.stringify({ step: (s.tribesman && s.tribesman.step) || 0, joined: !!(s.tribesman && s.tribesman.joined) });
    // v14: 지구 시계 — 게임 날짜·시각·강제 계절/날씨·상처
    if (s.gameDay != null) o[K.gameDay] = String(s.gameDay);
    if (s.gameMin != null) o[K.gameMin] = String(Math.round(s.gameMin * 10) / 10);
    if (s.seasonForce) o[K.seasonForce] = s.seasonForce;
    if (s.weatherForce) o[K.weatherForce] = s.weatherForce;
    o[K.wound] = String(Math.round((s.wound || 0) * 100) / 100);
    return o;
  }

  function fromStorage(get) {
    var s = newState();
    function num(k, d) {
      var v = get(k);
      if (v === null || v === undefined || v === '') return d;
      var n = parseInt(v, 10);
      return isFinite(n) && n >= 0 ? n : d;
    }
    s.res.wood = Math.min(DATA.caps.wood, num(K.wood, 0));
    s.res.stone = Math.min(DATA.caps.stone, num(K.stone, 0));
    s.res.fiber = Math.min(DATA.caps.fiber, num(K.fiber, 0));
    s.res.meat = Math.min(DATA.caps.meat, num(K.meat, 0));
    s.res.hide = Math.min(DATA.caps.hide, num(K.hide, 0));
    s.res.berry = Math.min(DATA.caps.berry, num(K.berry, 0));
    s.res.water = Math.min(DATA.caps.water, num(K.water, 0));
    s.res.jerky = Math.min(DATA.caps.jerky, num(K.jerky, 0));
    s.res.drywood = Math.min(DATA.caps.drywood, num(K.drywood, 0));
    s.res.resinwood = Math.min(DATA.caps.resinwood, num(K.resinwood, 0));
    s.res.fat = Math.min(DATA.caps.fat, num(K.fat, 0));
    var sp0 = get(K.spear); s.spear = (sp0 === 'ready' || sp0 === 'broken') ? sp0 : 'none';
    s.polishedAxe = get(K.polishedAxe) === '1';
    s.grindstone = get(K.grindstone) === '1';
    var wp0 = parseFloat(get(K.wet)); s.wet = isFinite(wp0) && wp0 > 0 ? Math.min(1, wp0) : 0;
    s.firstCraft = {};
    try {
      var fc0 = JSON.parse(get(K.firstCraft) || 'null');
      if (fc0 && typeof fc0 === 'object') Object.keys(fc0).forEach(function (k) { if (fc0[k]) s.firstCraft[k] = 1; });
    } catch (e) {}
    s.tribesman = { step: 0, joined: false };
    try {
      var tm0 = JSON.parse(get(K.tribesman) || 'null');
      if (tm0 && typeof tm0 === 'object') {
        var tj0 = !!tm0.joined, ts0 = parseInt(tm0.step, 10);
        s.tribesman = { step: tj0 ? 3 : (isFinite(ts0) ? Math.max(0, Math.min(2, ts0)) : 0), joined: tj0 };
      }
    } catch (e) {}
    s.axeEquipped = get(K.axe) === '1';
    // v2: 내구도 키가 없는 예전 저장은 가득 찬 돌도끼로 읽는다
    var ad = get(K.axeDura);
    var adN = (ad === null || ad === undefined || ad === '') ? axeMax(s) : parseInt(ad, 10);
    s.axeDura = isFinite(adN) ? Math.min(axeMax(s), Math.max(0, adN)) : axeMax(s);
    s.kills.rabbit = num(K.killsRabbit, 0);
    // v3: 종족·의복·확장 가방은 체력 상한보다 먼저 읽는다
    var tr = get(K.tribe);
    s.tribe = DATA.tribes.list[tr] ? tr : null;
    var cl = get(K.clothing);
    s.clothing = null;
    if (cl) {
      for (var ci = 0; ci < DATA.tribes.order.length; ci++) {
        var it = DATA.clothing[DATA.tribes.order[ci]];
        if (it && it.id === cl) { s.clothing = cl; break; }
      }
    }
    s.bigBag = get(K.bigBag) === '1';
    var maxHp = maxHpOf(s);
    s.hp = Math.min(maxHp, Math.max(0, num(K.hp, maxHp)));
    s.stamina = Math.min(DATA.player.maxStamina, num(K.stamina, DATA.player.maxStamina));
    s.firstHuntDone = get(K.firstHunt) === '1';
    s.opened = get(K.opened) === '1';
    s.ember = s.opened ? 0 : (num(K.ember, 0) > 0 ? 1 : 0);
    var f = parseFloat(get(K.fire));
    s.fire = s.opened && isFinite(f) ? Math.min(DATA.fire.overMax, Math.max(0, f)) : 0;
    // v12: 불을 피운 뒤 지난 초 — 예전 저장에는 이 키가 없다.
    //   이미 불이 켜져 있던(opened=1) 예전 저장은 유예를 새로 받지 않도록 '유예 끝'으로 읽는다.
    //   opened=0 이면 0(불을 피울 때부터 유예).
    if (!s.opened) s.fireAge = 0;
    else {
      var fa = parseFloat(get(K.fireAge));
      s.fireAge = isFinite(fa) && fa >= 0 ? fa : 999999;
    }
    s.flame = Math.min(DATA.flame.max, num(K.flame, 0));
    s.flameTries = num(K.flameTries, 0);
    s.crawling = get(K.crawling) === '1' || s.hp <= 0;
    // v2: 거점 보관함
    try {
      var st = JSON.parse(get(K.stash) || 'null');
      if (st && typeof st === 'object') {
        DATA.stashable.forEach(function (r) {
          var v = parseInt(st[r], 10);
          s.stash[r] = isFinite(v) && v > 0 ? v : 0;
        });
      }
    } catch (e) {}
    // v2: 날씨·낮밤 · 좋은 장작 저항
    var w = get(K.weather);
    s.weather = DATA.weather.states[w] ? w : 'day';
    var wt = parseFloat(get(K.weatherT));
    s.weatherT = isFinite(wt) && wt >= 0 ? Math.min(DATA.weather.phaseSec, wt) : 0;
    var fg = parseFloat(get(K.fuelGuard));
    s.fuelGuard = isFinite(fg) && fg >= 0 && fg <= 1 ? fg : 0;
    var fgs = parseFloat(get(K.fuelGuardSec));
    s.fuelGuardSec = isFinite(fgs) && fgs >= 0 ? fgs : 0;
    if (s.fuelGuardSec === 0) s.fuelGuard = 0;
    // v3: 멧돼지 처치 수 · 전진 거점(세워짐 + 그곳의 보관함) · 지금 있는 거점
    s.kills.boar = num(K.killsBoar, 0);
    try {
      var op = JSON.parse(get(K.outpost) || 'null');
      if (op && typeof op === 'object') {
        s.outpost.built = op.built === 1 || op.built === '1' || op.built === true;
        if (op.stash && typeof op.stash === 'object') {
          DATA.stashable.forEach(function (r) {
            var v = parseInt(op.stash[r], 10);
            s.outpost.stash[r] = isFinite(v) && v > 0 ? v : 0;
          });
        }
      }
    } catch (e) {}
    s.camp = (get(K.camp) === 'outpost' && s.outpost.built) ? 'outpost' : 'home';
    // v11: 기후(지역) · 계절 · 지역별 토벌 수
    var clm = get(K.climate);
    s.climate = DATA.climates.list[clm] ? clm : 'meadow';
    s.season = DATA.climates.list[s.climate].seasons[0];
    var sea = get(K.season);
    if (sea && DATA.climates.list[s.climate].seasons.indexOf(sea) >= 0) s.season = sea;
    var st2 = parseFloat(get(K.seasonT));
    s.seasonT = isFinite(st2) && st2 >= 0 ? Math.min(DATA.climates.list[s.climate].seasonSec, st2) : 0;
    // v14: 지구 시계 — 게임 날짜·시각·강제 계절/날씨·상처 (예전 저장에는 없다 → null 로 두고 첫 tick 에 실제 시각으로 맞춘다)
    var gd = parseInt(get(K.gameDay), 10);
    s.gameDay = isFinite(gd) ? gd : null;
    var gm = parseFloat(get(K.gameMin));
    s.gameMin = isFinite(gm) && gm >= 0 && gm < 1440 ? gm : 720;
    var sf = get(K.seasonForce), wf = get(K.weatherForce);
    s.seasonForce = (sf && DATA.climates.list[s.climate].seasons.indexOf(canonicalSeason(sf)) >= 0) ? canonicalSeason(sf) : null;
    if (s.seasonForce) s.season = s.seasonForce;
    s.weatherForce = (wf && DATA.weather.states[wf]) ? wf : null;
    if (s.weatherForce) s.weather = s.weatherForce;
    var wd = parseFloat(get(K.wound));
    s.wound = isFinite(wd) && wd >= 0 && wd <= 1 ? wd : 0;
    s.regionKills = { meadow: 0, wetland: 0, desert: 0, snow: 0 };
    try {
      var rk = JSON.parse(get(K.regionKills) || 'null');
      if (rk && typeof rk === 'object') {
        DATA.climates.order.forEach(function (id) {
          var n = parseInt(rk[id], 10);
          s.regionKills[id] = isFinite(n) && n > 0 ? n : 0;
        });
      }
    } catch (e) {}
    return s;
  }

  function storageKeyList() {
    return Object.keys(K).map(function (k) { return K[k]; });
  }

  return {
    GAME_TITLE: GAME_TITLE,
    GAME_SUBTITLE: GAME_SUBTITLE,
    DATA: DATA,
    newState: newState,
    attackPower: attackPower,
    weaponWord: weaponWord,
    isDark: isDark,
    isCrawling: isCrawling,
    gatherSeconds: gatherSeconds,
    speedNote: speedNote,
    addRes: addRes,
    gatherNode: gatherNode,
    axeMissing: axeMissing,
    canCraftAxe: canCraftAxe,
    craftAxe: craftAxe,
    jerkyReason: jerkyReason,
    canCraftJerky: canCraftJerky,
    craftJerky: craftJerky,
    drywoodReason: drywoodReason,
    craftDrywood: craftDrywood,
    resinwoodReason: resinwoodReason,
    craftResinwood: craftResinwood,
    firewoodOf: firewoodOf,
    bestFirewood: bestFirewood,
    available: available,
    canAfford: canAfford,
    consume: consume,
    payCost: payCost,
    stashPut: stashPut,
    stashTake: stashTake,
    bagWeight: bagWeight,
    bagMood: bagMood,
    weatherOf: weatherOf,
    weatherDecayMult: weatherDecayMult,
    // v11: 4대 기후(지역) · 계절 · 지역 토벌
    climateOf: climateOf,
    climateWeather: climateWeather,
    seasonOf: seasonOf,
    setClimate: setClimate,
    setSeason: setSeason,
    regionGoal: regionGoal,
    regionCleared: regionCleared,
    nextRegion: nextRegion,
    fireDecayPerSec: fireDecayPerSec,
    warmupFactor: warmupFactor,
    tickWeather: tickWeather,
    setWeather: setWeather,
    // v14: 지구 시계 — 실제 시각·날짜 + 배속 ×6 + 태양 계산 · 단일 진입점 envOf
    syncClock: syncClock,
    envOf: envOf,
    dateOfDay: dateOfDay,
    seasonForDate: seasonForDate,
    solarHours: solarHours,
    sunOf: sunOf,
    phaseFor: phaseFor,
    rainyAt: rainyAt,
    canonicalSeason: canonicalSeason,
    axeUsable: axeUsable,
    durabilityWord: durabilityWord,
    axeWord: axeWord,
    wearAxe: wearAxe,
    repairReason: repairReason,
    canRepairAxe: canRepairAxe,
    repairAxe: repairAxe,
    // v13: 돌창 · 간석기 도끼 · 지방 미끼 · 젖음 · 겨울 · 부족민
    axeMax: axeMax,
    spearReason: spearReason,
    canCraftSpear: canCraftSpear,
    craftSpear: craftSpear,
    breakSpear: breakSpear,
    spearWord: spearWord,
    polishedReason: polishedReason,
    canCraftPolished: canCraftPolished,
    craftPolished: craftPolished,
    grindReason: grindReason,
    canCraftGrind: canCraftGrind,
    craftGrind: craftGrind,
    useBait: useBait,
    wetTick: wetTick,
    wetStage: wetStage,
    wetStaminaMul: wetStaminaMul,
    isWinter: isWinter,
    winterYield: winterYield,
    tribesmanOf: tribesmanOf,
    tribesmanGreet: tribesmanGreet,
    hpMood: hpMood,
    enemyMood: enemyMood,
    // v3: 종족 · 의복 · 확장 가방 · 호칭 · 전진 거점 · 사냥터
    tribeOf: tribeOf,
    clothingItemOf: clothingItemOf,
    clothingOf: clothingOf,
    maxHpOf: maxHpOf,
    setTribe: setTribe,
    clothingReason: clothingReason,
    canCraftClothing: canCraftClothing,
    craftClothing: craftClothing,
    bigBagReason: bigBagReason,
    canCraftBigBag: canCraftBigBag,
    craftBigBag: craftBigBag,
    bagLimits: bagLimits,
    tribeTimeMult: tribeTimeMult,
    titleOf: titleOf,
    boarUnlocked: boarUnlocked,
    enemyData: enemyData,
    huntTargets: huntTargets,
    evadeChanceFor: evadeChanceFor,
    outpostBuilt: outpostBuilt,
    outpostReason: outpostReason,
    canBuildOutpost: canBuildOutpost,
    buildOutpost: buildOutpost,
    travelWeightFree: travelWeightFree,
    travelSeconds: travelSeconds,
    travelTo: travelTo,
    bestFood: bestFood,
    hasAnyFood: hasAnyFood,
    eatFood: eatFood,
    collectEmber: collectEmber,
    lightCampfire: lightCampfire,
    tickFire: tickFire,
    applyOfflineDecay: applyOfflineDecay,
    fireRemainingSec: fireRemainingSec,
    fireIsOut: fireIsOut,
    addWoodToFire: addWoodToFire,
    relightFire: relightFire,
    rollFlameFind: rollFlameFind,
    rollAmbush: rollAmbush,
    playDead: playDead,
    restAtCampfire: restAtCampfire,
    createBattle: createBattle,
    battleIntent: battleIntent,
    battleAct: battleAct,
    battleEat: battleEat,
    finishBattle: finishBattle,
    nextStep: nextStep,
    toStorage: toStorage,
    fromStorage: fromStorage,
    storageKeyList: storageKeyList
  };
});
