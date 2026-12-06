/**
 * 班次 reducer（src/ui/shift.ts）的单元测试：开一班（带通用内容包，每间房都挑了描述）；选一个动作预览、换一个、
 * 取消都不改动班次的状态；确认才执行（apply），之后清掉预览；没有预览时确认、确认非法动作都抛错；不修改传入的 model；
 * 浏览器前进后退的 open：同一班原样不动，另一班同 start；screenProps 只把 View、params 和正在预览的动作交给界面；
 * shiftLink 给出这一班的种子和档（只给 App 和结算页）。
 */

import { describe, expect, it } from 'vitest';
import { GENERAL_POOL } from '../src/content';
import { apply, generate, initial, observe, PARAMS, type Action } from '../src/engine';
import { screenProps, shiftLink, shiftReducer, startShift, type ShiftMessage, type ShiftModel } from '../src/ui/shift';
import { act, errorOf } from './helpers/drive';
import { deepFreeze, TIERS } from './helpers/play';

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
  it.each(TIERS)('%s：按种子、这一档的参数和通用内容包生成世界，状态是开工时的状态，没有预览', (tier) => {
    const model = startShift(SEED, tier);
    expect(model.world).toStrictEqual(generate(SEED, PARAMS[tier], GENERAL_POOL));
    expect(model.world.params).toBe(PARAMS[tier]);
    expect(model.state).toStrictEqual(initial(model.world));
    expect(model.selected).toBeNull();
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

describe('screenProps', () => {
  it('只有 view、params 和正在预览的动作：view 等于 observe 的结果，params 就是 world.params', () => {
    const model = run(startShift(SEED, 'weekend'), ...confirmed(act.call()), { type: 'select', action: act.wait(4) });
    const props = screenProps(model);
    expect(Object.keys(props)).toEqual(['view', 'params', 'selected']);
    expect(props.view).toStrictEqual(observe(model.world, model.state));
    expect(props.params).toBe(model.world.params);
    expect(props.selected).toEqual(act.wait(4));
  });

  it('交给界面的东西里没有种子', () => {
    const props = screenProps(startShift(SEED, 'standard'));
    expect(JSON.stringify(props)).not.toContain(SEED);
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
