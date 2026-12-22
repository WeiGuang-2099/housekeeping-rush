/**
 * 手写规则（src/policies/rulebook.ts）的单元测试。性质测试（契约、行为不泄露、对照规则、数值从 params 读）见
 * rulebook.property.test.ts。
 *
 * 每个用例用受控世界写明几间房，起始状态由 initial 加一串合法动作推出来；只有催房时限阶段 0 走不到，用 withRush
 * （tests/helpers/drive.ts）直接写进状态，当作阶段 2 前台催房以后的样子。交给手写规则的和驱动函数约定的一样：
 * observe 的结果（深度冻结）和 world.params。
 *
 * 没写到的房间是整班不摘牌的请勿打扰房（tests/helpers/world.ts）。手写规则不知道它们摘牌，按公开的分布算它们能问出的
 * 新消息：标准档的摘牌在 [150, 330) 里，挂断早于 150（现在早于 148）时每间都是 0；RULEBOOK_PARAMS 是 [140, 300)，
 * 挂断早于 140（现在早于 137）时是 0。要看这以后的电话、休息和收工的用例，用四间房都写明的小楼层（SMALL 和它的变体）。
 *
 * 标准档的几何和耗时同 novice.test.ts：12 楼 1201 到 1208 在门位 1 到 4，13 楼 1301 到 1307 在门位 1 到 4，服务间是
 * 12 楼门位 0；同层每个门位 1 分钟，跨层先走到门位 0，乘电梯 4 分钟。打扫（普通脏乱）退房房 30 分钟、2 份布草，
 * 续住房和请勿打扰房 15 分钟、1 份。敲门被拒 1 分钟，回来时间按 15 分钟向上取整；打电话 2 分钟（HAND_PARAMS），补货是走回服务间再加
 * 5 分钟，休息再加 30 分钟，每次最多等 5 分钟。时刻从 08:30 起算：120 是 10:30，210 是 12:00，360 是 14:30，510 是 17:00。
 *
 * 标准档公开的分布：不是延迟退房的退房房，开工前已退、[0, 120)、[120, 150) 三段按 0.2、0.5、0.2 的比例（延迟退房的
 * 210 退）；续住客人开工时在房里的概率和出门的时间窗，商务 0.3、[0, 60)，游客 0.7、[15, 150)，长住 0.9、[150, 270)；
 * 周末档出门推迟 30 分钟，在房里的概率加 0.15（不超过 1）；请勿打扰房以 0.5 的概率在 [150, 330) 里摘牌。
 * 手写规则自己的两个数：callNews 1，maxRisk 0.5。RULEBOOK_PARAMS 的数见 tests/helpers/params.ts，用到的写在用例里。
 */

import { describe, expect, it } from 'vitest';
import { observe } from '../src/engine/observe';
import type { Params } from '../src/engine/params';
import { recall } from '../src/engine/recall';
import { initial, legalActions } from '../src/engine/rules';
import type { Action, Recall, RoomId, State, World } from '../src/engine/types';
import { rulebook } from '../src/policies/rulebook';
import { act, errorOf, last, play, progress, waitUntil, withRush } from './helpers/drive';
import { RULEBOOK_PARAMS } from './helpers/params';
import { at, deepFreeze } from './helpers/play';
import { controlledWorld, departure, dnd, HAND_PARAMS, stayover, type RoomSetup } from './helpers/world';

/** 中文字符，用来确认报错消息是中文。 */
const CHINESE = /[一-鿿]/;

/** 交给手写规则的和驱动函数约定的一样：observe(world, state) 的结果（深度冻结）和 world.params。 */
function decide(world: World, state: State): Action {
  return rulebook(deepFreeze(observe(world, state)), world.params);
}

/** 手写规则在这个局面能从日志推出的关键事实（它自己也调 recall）：最近一次打电话的挂断时刻，请勿打扰房最近一次确认仍挂牌的时刻。 */
function recallOf(world: World, state: State): Recall {
  return recall(observe(world, state), world.params);
}

/** 换掉手写规则自己的数，别的不变。 */
function withRulebook(params: Params, own: Partial<Params['rulebook']>): Params {
  return { ...params, rulebook: { ...params.rulebook, ...own } };
}

/**
 * 标准档只留 12 楼门位 1、2 的四间房：1201、1202 在门位 1，1203、1204 在门位 2。没有贵宾时限。
 * 四间房都由用例写明，没有整班不摘牌、手写规则又不知道的请勿打扰房，打电话能问出什么只看写明的房间。
 */
const SMALL: Params = {
  ...HAND_PARAMS.standard,
  layout: { ...HAND_PARAMS.standard.layout, floors: [{ floor: 12, rooms: [1201, 1202, 1203, 1204] }] },
  mix: { departures: 2, stayovers: 2, dnd: 0 },
  vipDeadlines: [],
};

/** 周末档的同样四间房。 */
const SMALL_WEEKEND: Params = { ...HAND_PARAMS.weekend, layout: SMALL.layout, mix: SMALL.mix, vipDeadlines: [] };

/** SMALL，布草车只装 3 份。 */
const SMALL_CART3: Params = { ...SMALL, cart: { ...SMALL.cart, capacity: 3 } };

/** 标准档，布草车只装 3 份：做两间续住房就只剩 1 份，不够一间退房房。 */
const CART3: Params = { ...HAND_PARAMS.standard, cart: { ...HAND_PARAMS.standard.cart, capacity: 3 } };

/**
 * RULEBOOK_PARAMS 只留服务间那一层（5 楼）门位 1、2 的四间房：501、502 在门位 1，503、504 在门位 2。没有贵宾时限。
 * 这套参数每个门位走 2 分钟，打扫（普通脏乱，系数 1.25）退房房 50 分钟、3 份布草，续住房 25 分钟、2 份；
 * 打电话 4 分钟，每次最多等 4 分钟，10:10（100）起能休息，休息 20 分钟，13:30（300）起只能休息，16:30（480）强制下班。
 */
const RULEBOOK_SMALL: Params = {
  ...RULEBOOK_PARAMS,
  layout: { ...RULEBOOK_PARAMS.layout, floors: [{ floor: 5, rooms: [501, 502, 503, 504] }] },
  mix: { departures: 2, stayovers: 2, dnd: 0 },
  vipDeadlines: [],
};

/**
 * 标准档，只把 12 楼同在门位 2 的 1203、1204 在楼层平面里对调：几何不变，view.rooms 里 1204 排在 1203 前面。
 * 用来区分"按 view.rooms 的顺序"和"按房号大小"。
 */
const SWAPPED_12: Params = {
  ...HAND_PARAMS.standard,
  layout: {
    ...HAND_PARAMS.standard.layout,
    floors: [
      { floor: 12, rooms: [1201, 1202, 1204, 1203, 1205, 1206, 1207, 1208] },
      at(HAND_PARAMS.standard.layout.floors, 1),
    ],
  },
};

/** SMALL 的四间续住房（商务客人，开工前已出门）：没有退房房和请勿打扰房，打电话永远问不出新消息。 */
const FOUR_STAYOVERS: Record<RoomId, RoomSetup> = {
  1201: stayover(),
  1202: stayover(),
  1203: stayover(),
  1204: stayover(),
};

describe('手写规则：17:00 和 14:30', () => {
  it('17:00 起只能还车：收工还车，房间没做完也一样', () => {
    const world = controlledWorld({ 1201: stayover() });
    // 一直等到 17:00：14:30 起只能休息，先在 14:30 休息（到 390），再等。
    let state = waitUntil(world, initial(world), 360);
    state = waitUntil(world, play(world, state, act.break()), 510);
    expect(progress(state, 1201).doneAt).toBeNull();
    expect(decide(world, state)).toStrictEqual(act.finish());
  });

  it('打扫被 17:00 截断以后：只能还车，收工还车', () => {
    // 1201 是灾难档的退房房，要 48 分钟：470 出发，471 进门，做到 17:00 截断。
    const world = controlledWorld({ 1201: departure({ mess: 'disaster' }) });
    let state = waitUntil(world, initial(world), 120);
    state = play(world, state, act.break(), act.call());
    state = play(world, waitUntil(world, state, 470), act.service(1201));
    expect(last(state).outcome).toStrictEqual({ type: 'interrupted', room: 1201, workDone: 39, reason: 'hardStop' });
    expect(decide(world, state)).toStrictEqual(act.finish());
  });

  it('17:00 起没休息也只能还车：自定义参数把"只能休息"推到正好 17:00（三档不会这样），(1)、(2) 都成立时先看 (1)，收工还车，不去休息', () => {
    // 三档里 17:00 时一定休息过了（14:30 起只能休息，最晚 16:07 休息完），两条不会同时成立。
    const lateBreak: Params = { ...HAND_PARAMS.standard, shift: { ...HAND_PARAMS.standard.shift, breakLatest: 510 } };
    const world = controlledWorld({ 1201: stayover() }, { params: lateBreak });
    const state = waitUntil(world, initial(world), 510);
    expect(state.breakTaken).toBe(false);
    expect(state.minute).toBeGreaterThanOrEqual(lateBreak.shift.breakLatest);
    expect(legalActions(world, state)).toStrictEqual([act.finish()]);
    expect(decide(world, state)).toStrictEqual(act.finish());
  });

  it('14:30（360）起还没休息：只能休息，就去休息，一个动作跨过 14:30 也一样；14:29（359）还不强制，有房可做先去做', () => {
    const world = controlledWorld(FOUR_STAYOVERS, { params: SMALL });
    const before = waitUntil(world, initial(world), 359);
    // 359 也能休息，但有房可做时不休息：去最近的 1201。
    expect(legalActions(world, before)).toContainEqual(act.break());
    expect(decide(world, before)).toStrictEqual(act.service(1201));
    const at360 = waitUntil(world, before, 360);
    expect(legalActions(world, at360)).toStrictEqual([act.break()]);
    expect(decide(world, at360)).toStrictEqual(act.break());
    // 355 出发去 1201，356 进门，371 做完，跨过了 14:30。
    const crossed = play(world, waitUntil(world, initial(world), 355), act.service(1201));
    expect(crossed.minute).toBe(371);
    expect(decide(world, crossed)).toStrictEqual(act.break());
  });

  it('RULEBOOK_PARAMS：只能休息的时刻从 params 读，是 300：299 还去做房间，300 去休息', () => {
    const world = controlledWorld(
      { 501: stayover(), 502: stayover(), 503: stayover(), 504: stayover() },
      { params: RULEBOOK_SMALL },
    );
    const before = waitUntil(world, initial(world), 299);
    expect(legalActions(world, before)).toContainEqual(act.break());
    expect(decide(world, before)).toStrictEqual(act.service(501));
    expect(decide(world, waitUntil(world, before, 300))).toStrictEqual(act.break());
  });
});

/**
 * 延迟退房的 1201（210 退），开工前已退的 1202，两间续住房。开工打一通电话（2 挂断）标记 1202，1201 要到挂断不早于
 * 210 的电话才问得出，那时它一间就是 1 份期望。
 */
const LATE_ROOMS: Record<RoomId, RoomSetup> = {
  1201: departure({ lateCheckout: true, availableFrom: 210 }),
  1202: departure(),
  1203: stayover(),
  1204: stayover(),
};

describe('手写规则：期望能问出的新消息够多，有房可做也先打电话', () => {
  it('三间没被标记的退房房：按"最近一次挂断时还没退"的条件算，81 打不到 1 间，有房可做就不打；82 打到了 1 间，先打电话', () => {
    // 1301 到 1303 在 100 才退（手写规则看不到）：0 打、2 挂断，40 打、42 挂断，都没标记上。
    const world = controlledWorld({
      1201: stayover(),
      1301: departure({ availableFrom: 100 }),
      1302: departure({ availableFrom: 100 }),
      1303: departure({ availableFrom: 100 }),
    });
    // 开工：还没打过电话，不加条件。到 2 已经退了的概率每间 (0.2 + 0.5 × 3 / 120) / 0.9 ≈ 0.236，三间 0.71，
    // 大于 0 但不到 1：有房可做，去 1201。
    expect(decide(world, initial(world))).toStrictEqual(act.service(1201));
    const called = play(world, waitUntil(world, play(world, initial(world), act.call()), 40), act.call());
    expect(recallOf(world, called).lastCallAt).toBe(42);
    // 记 F(m) = (0.2 + 0.5 × (m + 1) / 120) / 0.9（0 ≤ m < 120）为到 m 已经退了的概率。60 打、62 挂断：
    // 每间 (F(62) - F(42)) / (1 - F(42)) = 0.16，三间 0.48。按第一通电话的挂断时刻 2 算是 1.09，不加条件是 1.54，都会打。
    expect(decide(world, waitUntil(world, called, 60))).toStrictEqual(act.service(1201));
    // 81 打、83 挂断：三间 0.984；82 打、84 挂断：三间 1.008。
    expect(decide(world, waitUntil(world, called, 81))).toStrictEqual(act.service(1201));
    expect(decide(world, waitUntil(world, called, 82))).toStrictEqual(act.call());
  });

  it('RULEBOOK_PARAMS：callNews（0.8）、打电话的分钟数（4）和退房的分布都从 params 读：两间退房房，82 打不够，83 打就够了', () => {
    // ODD 的楼层：服务间在 5 楼门位 0，501 在 5 楼门位 1（走 2 分钟）。301、302 在 120 才退。
    const world = controlledWorld(
      { 501: stayover(), 301: departure({ availableFrom: 120 }), 302: departure({ availableFrom: 120 }) },
      { params: RULEBOOK_PARAMS },
    );
    // 开工：到 4 已经退了的概率每间 0.15 / 0.85 ≈ 0.18（早的那段从 10 开始），两间 0.35，不到 0.8。
    expect(decide(world, initial(world))).toStrictEqual(act.service(501));
    const called = play(world, waitUntil(world, play(world, initial(world), act.call()), 41), act.call());
    expect(recallOf(world, called).lastCallAt).toBe(45);
    // F(m) = (0.15 + 0.45 × (m - 9) / 90) / 0.85（10 ≤ m < 100）。82 打、86 挂断：每间 (F(86) - F(45)) / (1 - F(45)) ≈ 0.394，
    // 两间 0.788，不到 0.8；83 打、87 挂断：两间 0.808。按三档的 callNews 1、3 分钟的电话或者标准档的退房分布算，83 都不打。
    expect(decide(world, waitUntil(world, called, 82))).toStrictEqual(act.service(501));
    expect(decide(world, waitUntil(world, called, 83))).toStrictEqual(act.call());
  });

  it('延迟退房房：挂断早于 12:00（210）问不出，207 打、209 挂断不够，有房可做就去做；208 打、正好 210 挂断，期望正好 1 间，打', () => {
    const world = controlledWorld(LATE_ROOMS, { params: SMALL });
    const called = play(world, initial(world), act.call());
    expect(progress(called, 1202).flaggedDeparted).toBe(true);
    expect(progress(called, 1201).flaggedDeparted).toBe(false);
    expect(decide(world, waitUntil(world, called, 207))).toStrictEqual(act.service(1202));
    expect(decide(world, waitUntil(world, called, 208))).toStrictEqual(act.call());
  });

  it('期望正好等于 callNews 就打，比 callNews 少一点就不打；callNews 设成 0 时，期望是 0 也不打（"大于 0"那一条）', () => {
    /** 换了 callNews 的世界里，开工打一通电话、再等到 minute 时的决定。 */
    const decideWith = (callNews: number, minute: number): Action => {
      const world = controlledWorld(LATE_ROOMS, { params: withRulebook(SMALL, { callNews }) });
      return decide(world, waitUntil(world, play(world, initial(world), act.call()), minute));
    };
    // 208 打，期望正好 1 间。
    expect(decideWith(1, 208)).toStrictEqual(act.call());
    expect(decideWith(1 - 1e-6, 208)).toStrictEqual(act.call());
    expect(decideWith(1 + 1e-6, 208)).toStrictEqual(act.service(1202));
    // callNews 要大于 0（params.ts 的约定），这里设成 0 只为单独查"期望大于 0"那一条：207 期望是 0，不打。
    expect(decideWith(0, 207)).toStrictEqual(act.service(1202));
  });

  it('RULEBOOK_PARAMS：延迟退房的时刻（190）从 params 读：185 打、189 挂断问不出，去做房间；186 打、正好 190 挂断就打', () => {
    const world = controlledWorld(
      { 501: departure({ lateCheckout: true, availableFrom: 190 }), 502: departure(), 503: stayover(), 504: stayover() },
      { params: RULEBOOK_SMALL },
    );
    const called = play(world, initial(world), act.call());
    expect(progress(called, 502).flaggedDeparted).toBe(true);
    expect(decide(world, waitUntil(world, called, 185))).toStrictEqual(act.service(502));
    expect(decide(world, waitUntil(world, called, 186))).toStrictEqual(act.call());
  });

  it('刚打过电话不再打：206 打、208 挂断，延迟退房房的期望已经是 1 间，也先去做房间；再等 1 分钟就打', () => {
    const world = controlledWorld(LATE_ROOMS, { params: SMALL });
    const again = play(world, waitUntil(world, play(world, initial(world), act.call()), 206), act.call());
    expect(again.minute).toBe(208);
    expect(progress(again, 1201).flaggedDeparted).toBe(false);
    expect(decide(world, again)).toStrictEqual(act.service(1202));
    expect(decide(world, waitUntil(world, again, 209))).toStrictEqual(act.call());
  });
});

/** SMALL：三间续住房，门位 2 的 1204 是整班不摘牌的请勿打扰房。 */
const HUNG_AT_DOOR2: Record<RoomId, RoomSetup> = {
  1201: stayover(),
  1202: stayover(),
  1203: stayover(),
  1204: dnd(),
};

describe('手写规则：请勿打扰房按最近一次确认仍挂牌的时刻算', () => {
  it('在门口停留时确认：328 还看到挂着牌，没房可做就打电话；329（摘牌窗口 [150, 330) 的最后一分钟）还挂着，今天不会摘了，收工', () => {
    const world = controlledWorld(HUNG_AT_DOOR2, { params: SMALL });
    let state = play(world, initial(world), act.service(1201), act.service(1202));
    state = play(world, waitUntil(world, state, 119), act.break());
    expect(state.minute).toBe(150);
    // 300 从服务间去 1203：302 进门，317 做完，之后在门位 2 原地等。从没打过电话。
    state = play(world, waitUntil(world, state, 300), act.service(1203));
    expect(state.minute).toBe(317);
    const at328 = waitUntil(world, state, 328);
    expect(recallOf(world, at328)).toStrictEqual({ lastCallAt: null, stillHung: [{ room: 1204, confirmedAt: 328 }] });
    // 328 还挂着：只可能在 329 摘，(0.5 - 0.5 × 179 / 180) / (1 - 0.5 × 179 / 180) ≈ 0.0055，大于 0，打电话。
    // 不加条件就是 0.5，下面 329 也会打。
    expect(decide(world, at328)).toStrictEqual(act.call());
    const at329 = waitUntil(world, at328, 329);
    expect(recallOf(world, at329).stillHung).toStrictEqual([{ room: 1204, confirmedAt: 329 }]);
    // 休息过，别的房间都做完了，不知道摘牌的 1204 不挡收工。
    expect(legalActions(world, at329)).toContainEqual(act.finish());
    expect(decide(world, at329)).toStrictEqual(act.finish());
  });

  it('打电话确认：326 打、328 挂断，再等 1 分钟，还可能摘，接着打；327 打、329 挂断，再等 1 分钟，不会摘了，收工', () => {
    const world = controlledWorld(HUNG_AT_DOOR2, { params: SMALL });
    let state = play(world, initial(world), act.service(1201), act.service(1202), act.service(1203));
    // 在门位 2 等到 118（看了 1204 的门位），走回服务间 120 休息，150 休息完。
    state = play(world, waitUntil(world, state, 118), act.break());
    expect(state.minute).toBe(150);
    const early = waitUntil(world, play(world, waitUntil(world, state, 326), act.call()), 329);
    expect(recallOf(world, early)).toStrictEqual({ lastCallAt: 328, stillHung: [{ room: 1204, confirmedAt: 328 }] });
    expect(decide(world, early)).toStrictEqual(act.call());
    const late = waitUntil(world, play(world, waitUntil(world, state, 327), act.call()), 330);
    expect(recallOf(world, late)).toStrictEqual({ lastCallAt: 329, stillHung: [{ room: 1204, confirmedAt: 329 }] });
    expect(decide(world, late)).toStrictEqual(act.finish());
  });

  it('路过门口确认：327 从服务间去 1203，328 路过门位 1 看到挂牌，做完两间以后还打电话；328 出发、329 路过，就收工', () => {
    // 1201、1202 是门位 1 的请勿打扰房，只在去门位 2 的路上路过时看到。
    const world = controlledWorld({ 1201: dnd(), 1202: dnd(), 1203: stayover(), 1204: stayover() }, { params: SMALL });
    const rested = play(world, waitUntil(world, initial(world), 120), act.break());
    const servedFrom = (start: number): State =>
      play(world, waitUntil(world, rested, start), act.service(1203), act.service(1204));
    const early = servedFrom(327);
    expect(early.minute).toBe(359);
    expect(recallOf(world, early)).toStrictEqual({
      lastCallAt: null,
      stillHung: [
        { room: 1201, confirmedAt: 328 },
        { room: 1202, confirmedAt: 328 },
      ],
    });
    expect(decide(world, early)).toStrictEqual(act.call());
    const late = servedFrom(328);
    expect(recallOf(world, late).stillHung).toStrictEqual([
      { room: 1201, confirmedAt: 329 },
      { room: 1202, confirmedAt: 329 },
    ]);
    expect(decide(world, late)).toStrictEqual(act.finish());
  });

  it('还没确认过就不加条件：挂断早于 150（摘牌窗口的开头）问不出，147 没房可做就去休息；148 打、正好 150 挂断，打电话', () => {
    // 1203、1204 是门位 2 的请勿打扰房，只在门位 1 做房间、等待，从没看过它们的门位，也没打过电话。
    const world = controlledWorld({ 1201: stayover(), 1202: stayover(), 1203: dnd(), 1204: dnd() }, { params: SMALL });
    const done = play(world, initial(world), act.service(1201), act.service(1202));
    const at147 = waitUntil(world, done, 147);
    expect(recallOf(world, at147)).toStrictEqual({
      lastCallAt: null,
      stillHung: [
        { room: 1203, confirmedAt: null },
        { room: 1204, confirmedAt: null },
      ],
    });
    // 147 打、149 挂断，摘牌最早在 150，期望 0；走 1 分钟到服务间，148 不早于 10:30，能休息。
    expect(decide(world, at147)).toStrictEqual(act.break());
    // 148 打、150 挂断：每间 0.5 × 1 / 180，大于 0。
    expect(decide(world, waitUntil(world, done, 148))).toStrictEqual(act.call());
  });

  it('还没确认过的两间请勿打扰房，各以 0.5 的概率摘牌：326 打、328 挂断加起来约 0.994，有房可做就不打；327 打、329 挂断正好 1 间，打', () => {
    // 一直在服务间等，没看过门位 2，也没打过电话。到 h 已经摘了的概率每间 0.5 × (h - 149) / 180，h 不早于 329 时是 0.5。
    // 不乘摘牌的概率 0.5，326 就到了 1.99。
    const world = controlledWorld({ 1201: stayover(), 1202: stayover(), 1203: dnd(), 1204: dnd() }, { params: SMALL });
    expect(decide(world, waitUntil(world, initial(world), 326))).toStrictEqual(act.service(1201));
    expect(decide(world, waitUntil(world, initial(world), 327))).toStrictEqual(act.call());
  });

  it('RULEBOOK_PARAMS：还没确认过的两间请勿打扰房，按 0.6 的概率在 [140, 300) 里摘牌、打电话 4 分钟算：241 打不够 0.8，242 打就够了', () => {
    // 241 打、245 挂断：每间 0.6 × 106 / 160，两间 0.795；242 打、246 挂断：两间 0.8025。按标准档的摘牌概率和窗口、
    // 或者 3 分钟的电话算，242 都不够。
    const world = controlledWorld({ 501: stayover(), 502: stayover(), 503: dnd(), 504: dnd() }, { params: RULEBOOK_SMALL });
    expect(decide(world, waitUntil(world, initial(world), 241))).toStrictEqual(act.service(501));
    expect(decide(world, waitUntil(world, initial(world), 242))).toStrictEqual(act.call());
  });

  it('RULEBOOK_PARAMS：摘牌的概率和窗口（0.6，[140, 300)）从 params 读：135 休息、136 打电话；298 确认的还打，299 确认的收工', () => {
    const world = controlledWorld({ 501: stayover(), 502: stayover(), 503: dnd(), 504: dnd() }, { params: RULEBOOK_SMALL });
    const done = play(world, initial(world), act.service(501), act.service(502));
    expect(done.minute).toBe(52);
    // 135 打、139 挂断，早于 140，问不出：去休息（走 2 分钟，137 到服务间，不早于 100）。136 打、正好 140 挂断，打电话。
    expect(decide(world, waitUntil(world, done, 135))).toStrictEqual(act.break());
    expect(decide(world, waitUntil(world, done, 136))).toStrictEqual(act.call());
    // 98 出发去休息，100 到服务间，120 休息完。294 打、298 挂断，再等 1 分钟：还可能在 299 摘，接着打。
    // 295 打、299 挂断（窗口的最后一分钟），再等 1 分钟：不会摘了，收工。按标准档的窗口 [150, 330) 算还可能摘，会打电话。
    const rested = play(world, waitUntil(world, done, 98), act.break());
    expect(rested.minute).toBe(120);
    const early = waitUntil(world, play(world, waitUntil(world, rested, 294), act.call()), 299);
    expect(recallOf(world, early).stillHung).toStrictEqual([
      { room: 503, confirmedAt: 298 },
      { room: 504, confirmedAt: 298 },
    ]);
    expect(decide(world, early)).toStrictEqual(act.call());
    const late = waitUntil(world, play(world, waitUntil(world, rested, 295), act.call()), 300);
    expect(recallOf(world, late).stillHung).toStrictEqual([
      { room: 503, confirmedAt: 299 },
      { room: 504, confirmedAt: 299 },
    ]);
    expect(decide(world, late)).toStrictEqual(act.finish());
  });
});

describe('手写规则：有能做的房间，先看时限', () => {
  it('有还没到的时限：挑时限最早的 1307（200），近处的普通房 1201 和时限晚一些的 1302（270）都不先去', () => {
    const world = controlledWorld({
      1201: stayover(),
      1302: departure({ vipDeadline: 270 }),
      1307: departure({ vipDeadline: 200 }),
    });
    const called = play(world, initial(world), act.call());
    expect(called.rooms.filter((room) => room.flaggedDeparted).map((room) => room.id)).toEqual([1302, 1307]);
    expect(decide(world, called)).toStrictEqual(act.service(1307));
  });

  it('时限一样早：取 view.rooms 里排在前面的 1205，哪怕它比 1302 远', () => {
    const world = controlledWorld({
      1301: stayover(),
      1205: departure({ vipDeadline: 270 }),
      1302: departure({ vipDeadline: 270 }),
    });
    const state = play(world, initial(world), act.call(), act.service(1301));
    // 从 13 楼门位 1：1302 走 1 分钟，1205 走 1 + 4 + 3 = 8 分钟。
    expect(state.place).toStrictEqual({ floor: 13, door: 1 });
    expect(decide(world, state)).toStrictEqual(act.service(1205));
  });

  it('时限要晚于现在才算：贵宾时限 100，99 还先去远处的 1307；100 就不算了，去最近的 1201', () => {
    const world = controlledWorld({ 1201: stayover(), 1307: departure({ vipDeadline: 100 }) });
    const called = play(world, initial(world), act.call());
    expect(decide(world, waitUntil(world, called, 99))).toStrictEqual(act.service(1307));
    expect(decide(world, waitUntil(world, called, 100))).toStrictEqual(act.service(1201));
  });

  it('催房时限和贵宾时限一样算，取早的：催房时限等于现在不算，晚一分钟就算；一间房两个时限都还没到时取早的那个', () => {
    const world = controlledWorld({ 1201: stayover(), 1302: departure({ vipDeadline: 270 }), 1307: departure() });
    const called = play(world, initial(world), act.call());
    expect(called.minute).toBe(2);
    expect(decide(world, called)).toStrictEqual(act.service(1302));
    expect(decide(world, withRush(called, { 1307: 100 }))).toStrictEqual(act.service(1307));
    expect(decide(world, withRush(called, { 1307: 2 }))).toStrictEqual(act.service(1302));
    expect(decide(world, withRush(called, { 1307: 3 }))).toStrictEqual(act.service(1307));
    // 1302 的贵宾时限 300、催房时限 120，取 120，早于 1307 的贵宾时限 200。只看贵宾时限、或者两个里取晚的，就会去 1307。
    const both = controlledWorld({
      1201: stayover(),
      1302: departure({ vipDeadline: 300 }),
      1307: departure({ vipDeadline: 200 }),
    });
    const bothCalled = play(both, initial(both), act.call());
    expect(decide(both, bothCalled)).toStrictEqual(act.service(1307));
    expect(decide(both, withRush(bothCalled, { 1302: 120 }))).toStrictEqual(act.service(1302));
  });

  it('一间房的贵宾时限已经过了、催房时限还没到：先去掉过了的再取早的，催房时限照样算，去 1302；先取早的再看过没过，就会去最近的 1201', () => {
    const world = controlledWorld({ 1201: stayover(), 1302: departure({ vipDeadline: 50 }), 1307: departure() });
    // 60 时贵宾时限 50 已经过了。商务客人的出门时间窗是 [0, 60)，到 1201 门口时客人一定出门了，它最近、也安全。
    const later = waitUntil(world, play(world, initial(world), act.call()), 60);
    expect(decide(world, later)).toStrictEqual(act.service(1201));
    expect(decide(world, withRush(later, { 1302: 150 }))).toStrictEqual(act.service(1302));
  });
});

/** 长住客人的 1201、1202 在门位 1，商务客人的 1203、1204 在门位 2。客人其实都在开工前出门了，手写规则看不到。 */
const LONG_STAY_NEAR: Record<RoomId, RoomSetup> = {
  1201: stayover({ clue: 'longStay' }),
  1202: stayover({ clue: 'longStay' }),
  1203: stayover(),
  1204: stayover(),
};

describe('手写规则：再看到门口时客人还在不在', () => {
  it('客人多半还在的续住房先不去：1201 的游客 3 到门口还在的概率是 0.7，高于 0.5；退房房的风险是 0，远一些也先去', () => {
    const world = controlledWorld({ 1201: stayover({ clue: 'tourist' }), 1302: departure() });
    const called = play(world, initial(world), act.call());
    expect(decide(world, called)).toStrictEqual(act.service(1302));
  });

  it('被拒过、有回来时间的房间风险是 0：到达不早于回来时间才算能做，这时比更近的长住房先去', () => {
    // 1203 的长住客人在 50 出门：开工去敲门被拒，回来时间 60。1201 的长住客人开工前就出门了，手写规则不知道。
    const world = controlledWorld({
      1201: stayover({ clue: 'longStay' }),
      1203: stayover({ clue: 'longStay', availableFrom: 50 }),
    });
    const refused = play(world, initial(world), act.service(1203), act.restock());
    expect(progress(refused, 1203).knownAvailableFrom).toBe(60);
    expect(refused.place).toStrictEqual({ floor: 12, door: 0 });
    // 57 出发、59 到 1203，早于回来时间，不算能做；只剩 1201，长住客人还在的概率 0.9，风险都高，挑最近的。
    expect(decide(world, waitUntil(world, refused, 57))).toStrictEqual(act.service(1201));
    // 58 出发、正好 60 到：1203 能做了，风险是 0。按长住的分布算 1203 也是 0.9，就会去更近的 1201。
    expect(decide(world, waitUntil(world, refused, 58))).toStrictEqual(act.service(1203));
  });

  it('风险正好等于 maxRisk 不算高，高一点就跳过：周末档长住客人 239 到门口正好 0.5，去最近的 1201；238 到是 0.508，去 1203', () => {
    // 周末档长住：开工时在房里的概率 min(1, 0.9 + 0.15) = 1，出门在 [150 + 30, 270 + 30) = [180, 300) 里等概率。
    // 239 到门口：出门在 240 到 299 这 60 分钟里才被拒，60 / 120 = 0.5；238 到是 61 / 120。
    const world = controlledWorld(LONG_STAY_NEAR, { params: SMALL_WEEKEND });
    expect(decide(world, waitUntil(world, initial(world), 238))).toStrictEqual(act.service(1201));
    expect(decide(world, waitUntil(world, initial(world), 237))).toStrictEqual(act.service(1203));
  });

  it('周末档的推迟和加成各自都算数：标准档的同一个局面、周末档不推迟、周末档不加成，237 出发到 1201 的风险都不高于 0.5', () => {
    // 标准档：0.9 × 31 / 120 ≈ 0.23；不推迟：1 × 31 / 120 ≈ 0.26；不加成：0.9 × 61 / 120 ≈ 0.46。
    const variants: readonly [string, Params][] = [
      ['标准档', SMALL],
      ['周末档不推迟', { ...SMALL_WEEKEND, guests: { ...SMALL_WEEKEND.guests, leaveDelay: 0 } }],
      ['周末档不加成', { ...SMALL_WEEKEND, guests: { ...SMALL_WEEKEND.guests, inRoomBoost: 0 } }],
    ];
    for (const [name, params] of variants) {
      const world = controlledWorld(LONG_STAY_NEAR, { params });
      expect(decide(world, waitUntil(world, initial(world), 237)), name).toStrictEqual(act.service(1201));
    }
  });

  it('风险都高：在全部能做的房间里挑最近的 1201（长住，0.9），不挑风险低一些的 1203（游客，0.7）', () => {
    const world = controlledWorld({ 1201: stayover({ clue: 'longStay' }), 1203: stayover({ clue: 'tourist' }) });
    expect(decide(world, initial(world))).toStrictEqual(act.service(1201));
  });

  it('一样近、风险都不高时取 view.rooms 里排在前面的那间：楼层平面里 1204 列在 1203 前面时取 1204', () => {
    const world = controlledWorld({ 1203: stayover(), 1204: stayover() }, { params: SWAPPED_12 });
    const view = observe(world, initial(world));
    expect(view.rooms.map((room) => room.id).slice(0, 4)).toEqual([1201, 1202, 1204, 1203]);
    expect(decide(world, initial(world))).toStrictEqual(act.service(1204));
  });

  it('RULEBOOK_PARAMS：maxRisk（0.4）和游客的分布、客人的推迟和加成从 params 读：73 出发、75 到 501 风险约 0.401，去远处的 505；74 出发约 0.395，去 501', () => {
    // 游客：开工时在房里 min(1, 0.6 + 0.05) = 0.65，出门在 [20 + 10, 140 + 10) = [30, 150) 里。75 到门口要出门在 76 到 149
    // 才被拒，0.65 × 74 / 120 ≈ 0.401；76 到是 0.65 × 73 / 120 ≈ 0.395。505 在门位 3（走 6 分钟），商务客人在 [15, 80)
    // 里出门，79 到就一定走了。按标准档的 maxRisk 0.5、标准档的游客分布、不推迟或者不加成算，73 都会去 501。
    const world = controlledWorld({ 501: stayover({ clue: 'tourist' }), 505: stayover() }, { params: RULEBOOK_PARAMS });
    expect(decide(world, waitUntil(world, initial(world), 73))).toStrictEqual(act.service(505));
    expect(decide(world, waitUntil(world, initial(world), 74))).toStrictEqual(act.service(501));
  });
});

/**
 * 补货的局面：开工打电话标记退房房，做完 1201 到 1203 三间续住房（车里剩 5 份），人在门位 2（49）；
 * 再在门位 2 等到 118，走回服务间休息，150 休息完，人在服务间，车里还是 5 份。
 */
function restockScene(rooms: Record<RoomId, RoomSetup>): { world: World; atDoor: State; rested: State } {
  const world = controlledWorld({ 1201: stayover(), 1202: stayover(), 1203: stayover(), ...rooms });
  const atDoor = play(world, initial(world), act.call(), act.service(1201), act.service(1202), act.service(1203));
  expect(atDoor.minute).toBe(49);
  expect(atDoor.cart).toBe(5);
  const rested = play(world, waitUntil(world, atDoor, 118), act.break());
  expect(rested.minute).toBe(150);
  expect(rested.place).toStrictEqual({ floor: 12, door: 0 });
  return { world, atDoor, rested };
}

describe('手写规则：布草和补货', () => {
  it('人在服务间、补货能少补一次：先补货，哪怕车里的 5 份够挑中的 1204；补满以后去 1204。不在服务间就直接去', () => {
    // 剩下六间退房房和两间续住房，要 6 × 2 + 2 = 14 份：车里 5 份要再补 2 次（ceil(9 / 8)），补满 8 份再做只要 1 次。
    const { world, atDoor, rested } = restockScene({
      1204: departure(),
      1205: departure(),
      1206: departure(),
      1207: departure(),
      1208: departure(),
      1301: departure(),
      1302: stayover(),
      1303: stayover(),
    });
    // 在门位 2，不在服务间：最近的是同一门位的 1204，布草够，直接去。
    expect(decide(world, atDoor)).toStrictEqual(act.service(1204));
    expect(decide(world, rested)).toStrictEqual(act.restock());
    const restocked = play(world, rested, act.restock());
    expect(restocked.cart).toBe(8);
    expect(decide(world, restocked)).toStrictEqual(act.service(1204));
  });

  it('补货省不下一趟就不先补：剩下 13 份（车里 5 份和补满都要再补 1 次），或者剩下的 5 份车里正好够', () => {
    const thirteen = restockScene({
      1204: departure(),
      1205: departure(),
      1206: departure(),
      1207: departure(),
      1208: departure(),
      1301: departure(),
      1302: stayover(),
    });
    expect(decide(thirteen.world, thirteen.rested)).toStrictEqual(act.service(1204));
    const five = restockScene({ 1204: departure(), 1205: departure(), 1302: stayover() });
    expect(decide(five.world, five.rested)).toStrictEqual(act.service(1204));
  });

  it('布草不够挑中的这一间：先回服务间补货，哪怕更远的那间布草够；补完货从服务间重新挑', () => {
    const world = controlledWorld(
      { 1201: stayover(), 1202: stayover(), 1203: departure(), 1207: stayover() },
      { params: CART3 },
    );
    // 做完 1201、1202（各 1 份）只剩 1 份，人在门位 1；打电话得知 1203 已退。
    const state = play(world, initial(world), act.service(1201), act.service(1202), act.call());
    expect(state.cart).toBe(1);
    expect(progress(state, 1203).flaggedDeparted).toBe(true);
    // 最近的是 1203（走 1 分钟），风险 0，要 2 份，不够；更远的 1207（走 3 分钟）只要 1 份，够，也先补货。
    expect(decide(world, state)).toStrictEqual(act.restock());
    // 补完货在服务间，车满：1203 走 2 分钟，1207 走 4 分钟，去 1203。
    const restocked = play(world, state, act.restock());
    expect(restocked.cart).toBe(3);
    expect(decide(world, restocked)).toStrictEqual(act.service(1203));
  });

  describe('布草不够、补货又来不及在 17:00 前做完的房间，这班做不成', () => {
    /**
     * 车装 3 份。10:30 休息，做完 1201（门位 1）和 1208（门位 4）只剩 1 份，人在门位 4；327 打电话（329 挂断）得知 1207
     * （门位 4）已退，没写的请勿打扰房这时都确认到 329，今天不会摘了，电话问不出新消息。然后原地等到 minute。
     * 从门位 4 补货要走 4 分钟再加 5 分钟：501 开始正好 510 做完，502 开始就来不及了。
     */
    function nearHardStop(rooms: Record<RoomId, RoomSetup>, minute: number): [World, State] {
      const world = controlledWorld(rooms, { params: CART3 });
      let state = waitUntil(world, initial(world), 120);
      state = play(world, state, act.break(), act.service(1201), act.service(1208));
      expect(state.cart).toBe(1);
      expect(state.place).toStrictEqual({ floor: 12, door: 4 });
      state = play(world, waitUntil(world, state, 327), act.call());
      expect(progress(state, 1207).flaggedDeparted).toBe(true);
      return [world, waitUntil(world, state, minute)];
    }

    const rooms = { 1201: stayover(), 1208: stayover(), 1207: departure(), 1205: stayover() };

    it('16:51（501）补货还来得及：1207 就在门口但布草不够，先补货', () => {
      const [world, state] = nearHardStop(rooms, 501);
      expect(legalActions(world, state)).toContainEqual(act.restock());
      expect(decide(world, state)).toStrictEqual(act.restock());
    });

    it('16:52（502）补货来不及：1207 不算能做的房间，去布草够的 1205（门位 3）', () => {
      const [world, state] = nearHardStop(rooms, 502);
      const legal = legalActions(world, state);
      expect(legal).not.toContainEqual(act.restock());
      expect(legal).not.toContainEqual(act.service(1207));
      expect(decide(world, state)).toStrictEqual(act.service(1205));
    });

    it('16:52（502），没有布草够的房间：没房可做，电话问不出新消息，休息过了，补不了货也不能收工，原地等', () => {
      // 1205 没写，是整班不摘牌的请勿打扰房。新手这时会打电话，手写规则算出期望是 0，不打。
      const [world, state] = nearHardStop({ 1201: stayover(), 1208: stayover(), 1207: departure() }, 502);
      expect(legalActions(world, state)).toContainEqual(act.call());
      expect(decide(world, state)).toStrictEqual(act.wait(5));
    });
  });

  it('RULEBOOK_PARAMS：布草车 7 份、退房房 3 份、续住房 2 份、服务间在 5 楼都从 params 读', () => {
    // 开工打电话标记退房房，做完 501、502（各 2 份）剩 3 份，98 从门位 1 去休息，120 休息完，人在服务间（5 楼门位 0）。
    /** 剩下的房间按 rooms 写，休息完时的世界和状态。 */
    const scene = (rooms: Record<RoomId, RoomSetup>): [World, State] => {
      const world = controlledWorld({ 501: stayover(), 502: stayover(), ...rooms }, { params: RULEBOOK_PARAMS });
      let state = play(world, initial(world), act.call(), act.service(501), act.service(502));
      state = play(world, waitUntil(world, state, 98), act.break());
      expect(state.minute).toBe(120);
      expect(state.cart).toBe(3);
      return [world, state];
    };
    // 三间退房房和一间续住房，要 3 × 3 + 2 = 11 份：车里 3 份要再补 ceil(8 / 7) = 2 次，补满只要 1 次，先补货。
    const [eleven, elevenState] = scene({ 503: departure(), 504: departure(), 505: departure(), 506: stayover() });
    expect(decide(eleven, elevenState)).toStrictEqual(act.restock());
    // 两间退房房和两间续住房，要 10 份：3 份和补满都要再补 1 次，直接去最近的 503（门位 2，3 份正好够）。
    // 按标准档的布草（2 份、1 份）算只要 6 份，3 份要补 1 次、满车不用补，会先补货。
    const [ten, tenState] = scene({ 503: departure(), 504: departure(), 505: stayover(), 506: stayover() });
    expect(decide(ten, tenState)).toStrictEqual(act.service(503));
  });
});

describe('手写规则：没房可做', () => {
  it('期望问得出新消息（哪怕不到 callNews）就打电话；刚打过就先等一次，等完再打', () => {
    // 1201 在 60 才退。开工期望 (0.2 + 0.5 × 3 / 120) / 0.9 ≈ 0.24，不到 1，但没房可做，打电话。
    const world = controlledWorld({ 1201: departure({ availableFrom: 60 }) });
    expect(decide(world, initial(world))).toStrictEqual(act.call());
    const called = play(world, initial(world), act.call());
    expect(last(called).outcome).toStrictEqual({ type: 'called', newlyDeparted: [], newlyLifted: [] });
    // 不连着打：去服务间 2 就到，早于 10:30，不能休息；车满，补货省不下；还没休息，不能收工；等列出的那一档，5 分钟。
    expect(decide(world, called)).toStrictEqual(act.wait(5));
    expect(decide(world, play(world, called, act.wait(5)))).toStrictEqual(act.call());
  });

  it('问不出新消息：能休息就休息，去服务间到不了 10:30 就等；休息过、房间都做完就收工', () => {
    const world = controlledWorld(FOUR_STAYOVERS, { params: SMALL });
    const done = play(world, initial(world), act.service(1201), act.service(1202), act.service(1203), act.service(1204));
    expect(done.minute).toBe(62);
    expect(decide(world, done)).toStrictEqual(act.wait(5));
    // 人在门位 2，走 2 分钟到服务间：117 出发 119 到，还早；118 出发正好 120 到，去休息。
    expect(decide(world, waitUntil(world, done, 117))).toStrictEqual(act.wait(5));
    const at118 = waitUntil(world, done, 118);
    expect(decide(world, at118)).toStrictEqual(act.break());
    expect(decide(world, play(world, at118, act.break()))).toStrictEqual(act.finish());
  });

  describe('补货：能少补一次才补，排在休息后面', () => {
    /**
     * 车装 3 份。1201 的长住客人 250 才出门：开工去敲门被拒，回来时间 255。做完另外三间续住房，车空了，人在门位 2（48）。
     * 1201 还要 1 份：空车要补 1 次，满车不用补。
     */
    function emptyCart(): [World, State] {
      const world = controlledWorld(
        {
          1201: stayover({ clue: 'longStay', availableFrom: 250 }),
          1202: stayover(),
          1203: stayover(),
          1204: stayover(),
        },
        { params: SMALL_CART3 },
      );
      const state = play(
        world,
        initial(world),
        act.service(1201),
        act.service(1202),
        act.service(1203),
        act.service(1204),
      );
      expect(progress(state, 1201).knownAvailableFrom).toBe(255);
      expect(state.minute).toBe(48);
      expect(state.cart).toBe(0);
      return [world, state];
    }

    it('不能休息时，补货能少补一次就补；补满以后车满了，不再补，原地等', () => {
      const [world, state] = emptyCart();
      expect(decide(world, state)).toStrictEqual(act.restock());
      const restocked = play(world, state, act.restock());
      expect(restocked.minute).toBe(55);
      expect(decide(world, restocked)).toStrictEqual(act.wait(5));
    });

    it('能休息又能少补一次货时，先休息；休息完再补货', () => {
      const [world, state] = emptyCart();
      const at118 = waitUntil(world, state, 118);
      expect(legalActions(world, at118)).toContainEqual(act.restock());
      expect(decide(world, at118)).toStrictEqual(act.break());
      const rested = play(world, at118, act.break());
      expect(rested.cart).toBe(0);
      expect(decide(world, rested)).toStrictEqual(act.restock());
    });
  });

  it('等待取列出的那一档 min(5, 17:00 减现在)：507 只能等 3 分钟', () => {
    // 1201 的客人 500 才出门：开工去敲门被拒，回来时间 510，这班做不成了，但还挡着收工。
    const world = controlledWorld(
      { 1201: stayover({ availableFrom: 500 }), 1202: stayover(), 1203: stayover(), 1204: stayover() },
      { params: SMALL },
    );
    let state = play(world, initial(world), act.service(1201), act.service(1202), act.service(1203), act.service(1204));
    state = play(world, waitUntil(world, state, 118), act.break());
    expect(progress(state, 1201).knownAvailableFrom).toBe(510);
    expect(decide(world, waitUntil(world, state, 505))).toStrictEqual(act.wait(5));
    expect(decide(world, waitUntil(world, state, 507))).toStrictEqual(act.wait(3));
  });

  it('收工以前还有可能摘牌的请勿打扰房：先打一次电话，问不出再收工', () => {
    // 没写的十四间是不知道摘牌的请勿打扰房，166 时期望加起来约 0.69，不到 1，但大于 0。
    const world = controlledWorld({ 1201: stayover() });
    const state = play(world, waitUntil(world, initial(world), 120), act.break(), act.service(1201));
    expect(state.minute).toBe(166);
    expect(legalActions(world, state)).toContainEqual(act.finish());
    expect(decide(world, state)).toStrictEqual(act.call());
    expect(decide(world, play(world, state, act.call()))).toStrictEqual(act.finish());
  });
});

describe('手写规则：班次结束以后', () => {
  it('没有合法动作，调用手写规则抛出中文报错，说明班次已经结束', () => {
    const world = controlledWorld({});
    let state = waitUntil(world, initial(world), 360);
    state = waitUntil(world, play(world, state, act.break()), 510);
    const ended = play(world, state, act.finish());
    expect(ended.ended).toBe('hardStop');
    const message = errorOf(() => decide(world, ended));
    expect(message).toMatch(CHINESE);
    expect(message).toMatch('班次已经结束');
  });
});
