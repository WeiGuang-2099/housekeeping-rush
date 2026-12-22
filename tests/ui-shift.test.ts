/**
 * 班次 reducer（src/ui/shift.ts）的单元测试：开一班（带通用内容包，每间房都挑了描述）；选一个动作预览、换一个、
 * 取消都不改动班次的状态；确认才执行（apply），之后清掉预览；没有预览时确认、确认非法动作都抛错；不修改传入的 model；
 * 浏览器前进后退的 open：同一班原样不动，另一班同 start；screenProps 只把 View、params 和正在预览的动作交给界面；
 * shiftLink 给出这一班的种子和档（只给 App）。
 * 结算页那一项加的：现在显示哪一屏（page）：开一班是主界面，选和取消不改，确认让班次结束时自动进结算页，show 在班次结束
 * 以后切换、进行中抛错，从结算页 start 回到主界面；settlementProps 只在班次结束以后给出结算数据和 params，没有种子。
 * 赶车那一项加的：刚确认的那一步以前的状态（before）什么时候记、什么时候清；同一个 world、同一个 state 的 View 是同一个对象，
 * 这一步的 view 到了下一步就是 before，换一班不串（bus.ts 的 busBar 按 View 对象记着算过的把握，靠的就是这一条）；
 * openingView 总是开工那一刻的 View，lastRun 照记着的走法在这一班上重走。
 */

import { describe, expect, it } from 'vitest';
import { GENERAL_POOL } from '../src/content';
import { apply, generate, initial, observe, PARAMS, type Action } from '../src/engine';
import { writeMoves } from '../src/ui/moves';
import { settle } from '../src/ui/settlement';
import {
  boardProps,
  homeProps,
  lastRun,
  openHome,
  openingView,
  screenProps,
  settlementProps,
  shiftLink,
  shiftReducer,
  startShift,
  type ShiftMessage,
  type ShiftModel,
} from '../src/ui/shift';
import { act, errorOf } from './helpers/drive';
import { deepFreeze, TIERS } from './helpers/play';
import { endingMessages } from './helpers/settlement';
import { controlledWorld, patchWorld, stayover } from './helpers/world';

/** 一个不会碰巧出现在 View 或参数里的种子，用来查种子有没有漏给界面。 */
const SEED = 'ui-shift-seed-7f3a';

/** 依次交给 reducer。 */
function run(model: ShiftModel, ...messages: ShiftMessage[]): ShiftModel {
  return messages.reduce(shiftReducer, model);
}

/** 选一个动作再确认。 */
function confirmed(action: Action): ShiftMessage[] {
  return [{ type: 'select', action }, { type: 'confirm' }];
}

describe('startShift', () => {
  it.each(TIERS)('%s：按种子、这一档的参数和通用内容包生成世界，状态是开工时的状态，没有预览，显示主界面', (tier) => {
    const model = startShift(SEED, tier);
    expect(model.world).toStrictEqual(generate(SEED, PARAMS[tier], GENERAL_POOL));
    expect(model.world.params).toBe(PARAMS[tier]);
    expect(model.state).toStrictEqual(initial(model.world));
    expect(model.before).toBeNull();
    expect(model.selected).toBeNull();
    expect(model.page).toBe('shift');
    expect(model.picking).toBe(false);
    expect(Object.keys(model)).toEqual(['world', 'state', 'before', 'selected', 'page', 'picking']);
  });

  it.each(TIERS)('%s：每间房都挑到了描述；开工时 View 里的描述都是 null（开门以后才揭晓）', (tier) => {
    const model = startShift(SEED, tier);
    expect(model.world.rooms.filter((room) => room.descriptionId === null)).toEqual([]);
    expect(screenProps(model).view.rooms.map((room) => room.descriptionId)).toEqual(model.world.rooms.map(() => null));
  });
});

describe('shiftReducer', () => {
  it('start 丢掉之前的班次和预览，按新的种子和难度档开一班', () => {
    const before = run(startShift(SEED, 'standard'), ...confirmed(act.call()), { type: 'select', action: act.wait(2) });
    const after = shiftReducer(before, { type: 'start', seed: 'ui-shift-other', tier: 'weekend' });
    expect(after).toStrictEqual(startShift('ui-shift-other', 'weekend'));
  });

  it('select 只记下动作，班次的状态不变（同一个对象）；再选一个就换成新的；cancel 清掉预览', () => {
    const model = deepFreeze(startShift(SEED, 'tight'));
    const selected = shiftReducer(model, { type: 'select', action: act.call() });
    expect(selected.selected).toEqual(act.call());
    expect(selected.state).toBe(model.state);
    expect(selected.world).toBe(model.world);
    const changed = shiftReducer(selected, { type: 'select', action: act.wait(3) });
    expect(changed.selected).toEqual(act.wait(3));
    expect(changed.state).toBe(model.state);
    const cancelled = shiftReducer(changed, { type: 'cancel' });
    expect(cancelled.selected).toBeNull();
    expect(cancelled.state).toBe(model.state);
  });

  it('不合法的动作也能选（预览里写原因），班次的状态不变', () => {
    const model = startShift(SEED, 'standard');
    const selected = shiftReducer(model, { type: 'select', action: act.finish() });
    expect(selected.selected).toEqual(act.finish());
    expect(selected.state).toBe(model.state);
  });

  it('confirm 用 apply 执行正在预览的动作，然后清掉预览；返回新对象，不修改传入的 model', () => {
    const model = deepFreeze(shiftReducer(startShift(SEED, 'tight'), { type: 'select', action: act.call() }));
    const next = shiftReducer(model, { type: 'confirm' });
    expect(next).not.toBe(model);
    expect(next.world).toBe(model.world);
    expect(next.state).toStrictEqual(apply(model.world, model.state, act.call()));
    expect(next.selected).toBeNull();
    expect(model.state.minute).toBe(0);
    expect(model.selected).toEqual(act.call());
  });

  it('同样的种子和消息序列得到同样的状态', () => {
    const messages = [...confirmed(act.call()), { type: 'select', action: act.wait(5) } as const, ...confirmed(act.wait(3))];
    expect(run(startShift(SEED, 'standard'), ...messages)).toStrictEqual(run(startShift(SEED, 'standard'), ...messages));
  });

  it('没有正在预览的动作时确认抛错', () => {
    const model = startShift(SEED, 'standard');
    expect(errorOf(() => shiftReducer(model, { type: 'confirm' }))).toContain('没有正在预览的动作');
    const cancelled = run(model, { type: 'select', action: act.call() }, { type: 'cancel' });
    expect(errorOf(() => shiftReducer(cancelled, { type: 'confirm' }))).toContain('没有正在预览的动作');
  });

  it('open：种子和档都和现在相同时返回同一个对象，进度和预览都在', () => {
    const model = deepFreeze(run(startShift(SEED, 'tight'), ...confirmed(act.call()), { type: 'select', action: act.wait(3) }));
    const opened = shiftReducer(model, { type: 'open', seed: SEED, tier: 'tight' });
    expect(opened).toBe(model);
    expect(opened.state.minute).toBeGreaterThan(0);
    expect(opened.selected).toEqual(act.wait(3));
  });

  it('open：种子不同时等于 startShift，从 08:30 开始，没有预览', () => {
    const model = run(startShift(SEED, 'tight'), ...confirmed(act.call()), { type: 'select', action: act.wait(3) });
    expect(shiftReducer(model, { type: 'open', seed: 'ui-shift-other', tier: 'tight' })).toStrictEqual(
      startShift('ui-shift-other', 'tight'),
    );
  });

  it('open：种子相同、只有档不同时也等于 startShift（档也比了）', () => {
    const model = run(startShift(SEED, 'tight'), ...confirmed(act.call()));
    for (const tier of TIERS.filter((other) => other !== 'tight')) {
      expect(shiftReducer(model, { type: 'open', seed: SEED, tier }), tier).toStrictEqual(startShift(SEED, tier));
    }
  });

  it('确认非法的动作抛出 apply 的报错，原样不改', () => {
    // 开工时还没打过电话，没有哪间退房房被标记已退，打扫退房房不合法。
    const model = startShift(SEED, 'standard');
    const departure = model.world.rooms.find((room) => room.kind === 'departure');
    if (departure === undefined) throw new Error('世界里没有退房房');
    const action = act.service(departure.id);
    const expected = errorOf(() => apply(model.world, model.state, action));
    expect(errorOf(() => run(model, ...confirmed(action)))).toBe(expected);
  });
});

describe('切屏：主界面和结算页', () => {
  /** 刚开的一班经消息做完（等到 10:30、休息、等到 17:00、收工），每条消息之后的 model。 */
  function playedThrough(tier: 'standard' | 'tight' | 'weekend'): ShiftModel[] {
    const models = [startShift(SEED, tier)];
    for (const message of endingMessages(PARAMS[tier])) {
      const previous = models[models.length - 1];
      if (previous === undefined) throw new Error('没有 model');
      models.push(shiftReducer(previous, message));
    }
    return models;
  }

  it('select、cancel 不改 page；确认不让班次结束的动作，page 仍是 shift', () => {
    const model = startShift(SEED, 'standard');
    expect(shiftReducer(model, { type: 'select', action: act.call() }).page).toBe('shift');
    expect(run(model, { type: 'select', action: act.call() }, { type: 'cancel' }).page).toBe('shift');
    expect(run(model, ...confirmed(act.call())).page).toBe('shift');
  });

  it.each(TIERS)('%s：经消息走完一班，最后一次确认（收工还车，强制下班）以后才进结算页，之前一直是主界面', (tier) => {
    const models = playedThrough(tier);
    const last = models[models.length - 1];
    if (last === undefined) throw new Error('没有 model');
    expect(last.state.ended).toBe('hardStop');
    expect(last.page).toBe('settlement');
    expect(last.selected).toBeNull();
    expect(models.slice(0, -1).every((model) => model.state.ended === null && model.page === 'shift')).toBe(true);
  });

  it('17:00 前自己收工还车（returned）也自动进结算页', () => {
    // 受控世界里没写到的房间都是整班不摘牌的请勿打扰房，不挡收工：等到 10:30，休息，就能收工。
    const world = controlledWorld({});
    const { breakEarliest } = world.params.shift;
    const step = world.params.waitStepMinutes;
    const waits = Array.from({ length: breakEarliest / step }, () => confirmed(act.wait(step))).flat();
    const rested = run(
      { world, state: initial(world), before: null, selected: null, page: 'shift', picking: false },
      ...waits,
      ...confirmed(act.break()),
    );
    expect(rested.page).toBe('shift');
    const finished = run(rested, ...confirmed(act.finish()));
    expect(finished.state.ended).toBe('returned');
    expect(finished.page).toBe('settlement');
  });

  it('show 在班次进行中抛错（两种 page 都是）；结束以后在两屏之间来回切，world、state 和预览不变', () => {
    const progressing = run(startShift(SEED, 'tight'), ...confirmed(act.call()));
    for (const page of ['shift', 'settlement'] as const) {
      expect(errorOf(() => shiftReducer(progressing, { type: 'show', page }))).toContain('还没结束');
    }
    const ended = deepFreeze(run(startShift(SEED, 'tight'), ...endingMessages(PARAMS.tight)));
    const back = shiftReducer(ended, { type: 'show', page: 'shift' });
    expect(back.page).toBe('shift');
    expect(back).not.toBe(ended);
    expect(back.world).toBe(ended.world);
    expect(back.state).toBe(ended.state);
    expect(back.selected).toBe(ended.selected);
    const again = shiftReducer(back, { type: 'show', page: 'settlement' });
    expect(again.page).toBe('settlement');
    expect(again.state).toBe(ended.state);
    expect(ended.page).toBe('settlement');
  });

  it('从结算页 start 一局，回到主界面；open 落在同一班上原样不动（还在结算页），换一班回到主界面', () => {
    const ended = run(startShift(SEED, 'weekend'), ...endingMessages(PARAMS.weekend));
    expect(ended.page).toBe('settlement');
    expect(shiftReducer(ended, { type: 'start', seed: SEED, tier: 'weekend' })).toStrictEqual(startShift(SEED, 'weekend'));
    expect(shiftReducer(ended, { type: 'start', seed: SEED, tier: 'weekend' }).page).toBe('shift');
    expect(shiftReducer(ended, { type: 'open', seed: SEED, tier: 'weekend' })).toBe(ended);
    expect(shiftReducer(ended, { type: 'open', seed: 'ui-shift-other', tier: 'weekend' }).page).toBe('shift');
  });
});

describe('settlementProps', () => {
  it('班次进行中抛结算的报错（不跑新手）', () => {
    const progressing = run(startShift(SEED, 'standard'), ...confirmed(act.call()));
    expect(errorOf(() => settlementProps(progressing))).toContain('结算：');
  });

  it('结束以后：键是 settlement、params；settlement 和 settle(world, state) 完全相同，params 就是 world.params', () => {
    const ended = run(startShift(SEED, 'standard'), ...endingMessages(PARAMS.standard));
    const props = settlementProps(ended);
    expect(Object.keys(props)).toEqual(['settlement', 'params']);
    expect(props.settlement).toStrictEqual(settle(ended.world, ended.state));
    expect(props.params).toBe(ended.world.params);
  });

  it('交给结算页的东西里没有种子', () => {
    const ended = run(startShift(SEED, 'standard'), ...endingMessages(PARAMS.standard));
    expect(JSON.stringify(settlementProps(ended))).not.toContain(SEED);
  });
});

describe('首页：openHome、pick、begin、home', () => {
  it.each(TIERS)('%s：openHome 生成的班次和 startShift 的完全相同，只是停在首页，picking 照传进来的', (tier) => {
    for (const picking of [true, false]) {
      const model = openHome(SEED, tier, picking);
      expect(model.world).toStrictEqual(startShift(SEED, tier).world);
      expect(model.state).toStrictEqual(initial(model.world));
      expect(model.before).toBeNull();
      expect(model.selected).toBeNull();
      expect(model.page).toBe('home');
      expect(model.picking).toBe(picking);
      expect(Object.keys(model)).toEqual(['world', 'state', 'before', 'selected', 'page', 'picking']);
    }
  });

  it('begin：从首页到主界面，这一班不变（同一个 world、state 对象），不修改传入的 model', () => {
    for (const picking of [true, false]) {
      const home = deepFreeze(openHome(SEED, 'tight', picking));
      const begun = shiftReducer(home, { type: 'begin' });
      expect(begun.page).toBe('shift');
      expect(begun.world).toBe(home.world);
      expect(begun.state).toBe(home.state);
      expect(begun.selected).toBeNull();
      expect(home.page).toBe('home');
      // 开工以后和直接 startShift 的那一班一样往下走。
      const action = act.call();
      expect(run(begun, ...confirmed(action)).state).toStrictEqual(apply(begun.world, begun.state, action));
    }
  });

  it('begin：不在首页时抛错（主界面、结算页都是）', () => {
    const shift = startShift(SEED, 'standard');
    expect(errorOf(() => shiftReducer(shift, { type: 'begin' }))).toBe('班次：不在首页，没有开工这一步');
    const ended = run(shift, ...endingMessages(PARAMS.standard));
    expect(ended.page).toBe('settlement');
    expect(errorOf(() => shiftReducer(ended, { type: 'begin' }))).toBe('班次：不在首页，没有开工这一步');
  });

  it.each(TIERS)('pick %s：同一个种子按这一档重新生成，还在首页，还能选；不修改传入的 model', (tier) => {
    const home = deepFreeze(openHome(SEED, 'standard', true));
    const picked = shiftReducer(home, { type: 'pick', tier });
    expect(picked).toStrictEqual(openHome(SEED, tier, true));
    expect(picked.world.params).toBe(PARAMS[tier]);
    expect(home.world.params).toBe(PARAMS.standard);
  });

  it('pick：不能选难度的首页（网址带了种子）、主界面、结算页都抛错', () => {
    const message: ShiftMessage = { type: 'pick', tier: 'weekend' };
    const error = '班次：只有能选难度的首页才能选难度';
    expect(errorOf(() => shiftReducer(openHome(SEED, 'standard', false), message))).toBe(error);
    expect(errorOf(() => shiftReducer(startShift(SEED, 'standard'), message))).toBe(error);
    const ended = run(startShift(SEED, 'standard'), ...endingMessages(PARAMS.standard));
    expect(errorOf(() => shiftReducer(ended, message))).toBe(error);
  });

  it('home：从结算页（或者任何一屏）回到首页，按消息里的种子和档生成，能选难度', () => {
    const ended = run(startShift(SEED, 'weekend'), ...endingMessages(PARAMS.weekend));
    expect(ended.page).toBe('settlement');
    const home = shiftReducer(ended, { type: 'home', seed: 'other-seed', tier: 'weekend' });
    expect(home).toStrictEqual(openHome('other-seed', 'weekend', true));
    const fromShift = shiftReducer(startShift(SEED, 'standard'), { type: 'home', seed: SEED, tier: 'tight' });
    expect(fromShift).toStrictEqual(openHome(SEED, 'tight', true));
  });

  it('首页上 page 为 home 时班次一定还在开工那一刻：确认任何动作都离开首页，show 不能切到首页', () => {
    const home = openHome(SEED, 'standard', false);
    expect(run(home, ...confirmed(act.call())).page).toBe('shift');
    expect(run(home, { type: 'select', action: act.call() }).state).toBe(home.state);
    // show 的 page 只能是主界面或结算页（类型），首页上交来 show 照样因为班次没结束而抛错。
    expect(errorOf(() => shiftReducer(home, { type: 'show', page: 'settlement' }))).toBe('班次：还没结束，没有结算页');
  });

  it('start 从首页直接开工（再玩这一局、换一局走这里）：picking 为 false', () => {
    const started = shiftReducer(openHome(SEED, 'standard', true), { type: 'start', seed: SEED, tier: 'tight' });
    expect(started).toStrictEqual(startShift(SEED, 'tight'));
    expect(started.picking).toBe(false);
  });

  it('open：首页上网址指向同一班时原样不动（还在首页），换一班就直接开工', () => {
    const home = openHome(SEED, 'standard', true);
    expect(shiftReducer(home, { type: 'open', seed: SEED, tier: 'standard' })).toBe(home);
    expect(shiftReducer(home, { type: 'open', seed: 'another', tier: 'standard' })).toStrictEqual(startShift('another', 'standard'));
  });
});

describe('homeProps', () => {
  it('只有 params 和 picking：params 就是 world.params', () => {
    for (const picking of [true, false]) {
      const model = openHome(SEED, 'weekend', picking);
      const props = homeProps(model);
      expect(Object.keys(props)).toEqual(['params', 'picking']);
      expect(props.params).toBe(model.world.params);
      expect(props.picking).toBe(picking);
    }
  });

  it('交给首页的东西里没有种子', () => {
    expect(JSON.stringify(homeProps(openHome(SEED, 'standard', true)))).not.toContain(SEED);
  });
});

describe('screenProps', () => {
  it('只有 view、上一步的 View、params 和正在预览的动作：两个 View 都等于 observe 的结果，params 就是 world.params', () => {
    const opened = startShift(SEED, 'weekend');
    const model = run(opened, ...confirmed(act.call()), { type: 'select', action: act.wait(4) });
    const props = screenProps(model);
    expect(Object.keys(props)).toEqual(['view', 'before', 'params', 'selected']);
    expect(props.view).toStrictEqual(observe(model.world, model.state));
    expect(props.before).toStrictEqual(observe(model.world, opened.state));
    expect(props.params).toBe(model.world.params);
    expect(props.selected).toEqual(act.wait(4));
  });

  it('boardProps 只有不随预览变的三样，和 screenProps 里的相同；before 的 View 在开工时是 null', () => {
    const model = run(startShift(SEED, 'weekend'), ...confirmed(act.call()));
    const board = boardProps(model);
    expect(Object.keys(board)).toEqual(['view', 'before', 'params']);
    const { selected, ...rest } = screenProps(model);
    expect(selected).toBeNull();
    expect(rest).toStrictEqual(board);
    expect(boardProps(startShift(SEED, 'weekend')).before).toBeNull();
  });

  it('交给界面的东西里没有种子，走过一步、带上了上一步的 View 也没有', () => {
    const opened = startShift(SEED, 'standard');
    for (const model of [opened, run(opened, ...confirmed(act.call()))]) {
      expect(JSON.stringify(screenProps(model))).not.toContain(SEED);
    }
  });
});

describe('before：刚确认的那一步以前的状态', () => {
  it('确认时记下执行之前的 state（同一个对象），下一次确认换成下一步的；选动作、取消都不动它', () => {
    const opened = startShift(SEED, 'tight');
    expect(opened.before).toBeNull();
    const first = run(opened, ...confirmed(act.call()));
    expect(first.before).toBe(opened.state);
    const picked = run(first, { type: 'select', action: act.wait(2) });
    expect(picked.before).toBe(opened.state);
    expect(run(picked, { type: 'cancel' }).before).toBe(opened.state);
    const second = shiftReducer(picked, { type: 'confirm' });
    expect(second.before).toBe(first.state);
    expect(second.state).not.toBe(first.state);
  });

  it('让班次结束的那一步也记（结算页看它在，知道是刚下班，先放回放）；show 切过屏就清掉，切回来也不再有', () => {
    const ended = run(startShift(SEED, 'tight'), ...endingMessages(PARAMS.tight));
    expect(ended.page).toBe('settlement');
    expect(ended.before?.ended).toBeNull();
    expect(ended.before?.log).toHaveLength(ended.state.log.length - 1);
    const back = shiftReducer(ended, { type: 'show', page: 'shift' });
    expect(back.before).toBeNull();
    expect(shiftReducer(back, { type: 'show', page: 'settlement' }).before).toBeNull();
    // 不经过主界面，在结算页上直接交来 show 也清掉。
    expect(shiftReducer(ended, { type: 'show', page: 'settlement' }).before).toBeNull();
  });

  it('开新的一班（start、换一班的 open、home）、开工（begin）都是 null；落在同一班上的 open 原样留着', () => {
    const played = run(startShift(SEED, 'tight'), ...confirmed(act.call()));
    expect(played.before).not.toBeNull();
    const starts: readonly ShiftMessage[] = [
      { type: 'start', seed: SEED, tier: 'tight' },
      { type: 'open', seed: 'ui-shift-other', tier: 'tight' },
      { type: 'home', seed: SEED, tier: 'tight' },
    ];
    for (const message of starts) expect(shiftReducer(played, message).before, message.type).toBeNull();
    expect(run(openHome(SEED, 'tight', true), { type: 'begin' }).before).toBeNull();
    // 首页上本来就没有上一步和预览；就算带着，开工也清掉。
    const left = shiftReducer({ ...played, page: 'home', selected: act.call() }, { type: 'begin' });
    expect([left.before, left.selected]).toEqual([null, null]);
    expect(shiftReducer(played, { type: 'open', seed: SEED, tier: 'tight' }).before).toBe(played.before);
  });
});

describe('同一个 world、同一个 state 的 View 是同一个对象', () => {
  it('这一步的 view 到了下一步就是 before（同一个引用），一步一步都是；选动作、取消时 view 和 before 都还是原来的对象', () => {
    let model = startShift(SEED, 'standard');
    const actions = [act.call(), act.wait(3), act.wait(5), act.call()];
    for (const action of actions) {
      const { view } = boardProps(model);
      const picked = shiftReducer(model, { type: 'select', action });
      expect(screenProps(picked).view).toBe(view);
      expect(screenProps(shiftReducer(picked, { type: 'cancel' })).view).toBe(view);
      const next = shiftReducer(picked, { type: 'confirm' });
      const board = boardProps(next);
      expect(board.before).toBe(view);
      expect(board.view).not.toBe(view);
      expect(board.view.minute).toBeGreaterThan(view.minute);
      const again = screenProps(shiftReducer(next, { type: 'select', action: act.wait(1) }));
      expect([again.view === board.view, again.before === board.before]).toEqual([true, true]);
      model = next;
    }
  });

  it('换一班不串：同一个种子再开一局，内容相同，不是同一个对象；state 相同、world 不同时各照各的 world 算', () => {
    const first = startShift(SEED, 'standard');
    const second = startShift(SEED, 'standard');
    expect(boardProps(second).view).toStrictEqual(boardProps(first).view);
    expect(boardProps(second).view).not.toBe(boardProps(first).view);

    // 两个世界只差 1201 的客人类型（任务单上看得见），用同一个 state 对象：照 state 一样记着的话，后问的会拿到前一个世界的 View。
    const world = controlledWorld({ 1201: stayover({ clue: 'business' }) });
    const other = patchWorld(world, { 1201: { clue: 'family' } });
    const state = initial(world);
    const clueIn = (where: typeof world): unknown =>
      boardProps({ world: where, state, before: null }).view.rooms.find((room) => room.id === 1201)?.clue;
    expect([clueIn(world), clueIn(other), clueIn(world)]).toEqual(['business', 'family', 'business']);
  });
});

describe('openingView 和 lastRun', () => {
  it('openingView：做到哪一步都是开工那一刻的 View（今天赶哪班车照它定，中途重算也不变）', () => {
    const opened = startShift(SEED, 'weekend');
    const played = run(opened, ...confirmed(act.call()), ...confirmed(act.wait(5)));
    expect(openingView(played)).toStrictEqual(observe(opened.world, initial(opened.world)));
    expect(openingView(played).log).toEqual([]);
    expect(JSON.stringify(openingView(played))).not.toContain(SEED);
  });

  it('lastRun：照记着的走法在这一班的世界里重走一遍，成绩单和 settle 里你的那一份相同，现在做到哪一步不影响；走不通的为 null', () => {
    const opened = startShift(SEED, 'standard');
    const ended = run(opened, ...endingMessages(PARAMS.standard));
    const settled = settle(ended.world, ended.state);
    if (settled.kind !== 'scored') throw new Error('这一班应当有成绩');
    const moves = writeMoves(ended.state.log);
    expect(lastRun(opened, moves)).toStrictEqual(settled.you);
    expect(lastRun(ended, moves)).toStrictEqual(settled.you);
    // 开工第一步就收工：还没休息，不合法。
    expect(lastRun(opened, 'f')).toBeNull();
  });
});

describe('shiftLink', () => {
  it.each(TIERS)('%s：键依次是 seed、tier，值是 world.seed 和 world.params.tier', (tier) => {
    const model = startShift(SEED, tier);
    const link = shiftLink(model);
    expect(Object.keys(link)).toEqual(['seed', 'tier']);
    expect(link).toEqual({ seed: model.world.seed, tier: model.world.params.tier });
    expect(link).toEqual({ seed: SEED, tier });
  });

  it('做过动作、正在预览时不变', () => {
    const model = run(startShift(SEED, 'weekend'), ...confirmed(act.call()), { type: 'select', action: act.wait(4) });
    expect(shiftLink(model)).toEqual({ seed: SEED, tier: 'weekend' });
  });
});
