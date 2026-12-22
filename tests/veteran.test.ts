/**
 * 老手（src/policies/veteran.ts）的单元测试。契约、不泄露和平均成绩见 veteran.property.test.ts，推演算得对不对见
 * rollout.property.test.ts。
 *
 * 1. bestChoice：手写几个候选逐个世界早几分钟，查门槛（deviateErrors 个标准误）、谁最早和打平。
 * 2. veteranChoices：候选是手写规则的动作加上别的合法动作，各推演 scenarios 个世界；只有一个合法动作时不推演。
 * 3. veteran：等着回应的事件按规矩回应，班次结束抛错，两个数都从传入的 params 读。
 * 4. 受控世界：三个手写规则走亏了、老手走对了的局面，房间都只有两三间，几点做完可以照注释手算。
 */

import { describe, expect, it } from 'vitest';
import { runShift } from '../src/engine/drive';
import { observe } from '../src/engine/observe';
import { PARAMS, type Params } from '../src/engine/params';
import { initial, legalActionsForView } from '../src/engine/rules';
import { score } from '../src/engine/score';
import type { Action, Policy, State, World } from '../src/engine/types';
import { rulebook } from '../src/policies/rulebook';
import { bestChoice, veteran, veteranChoices, type Choice } from '../src/policies/veteran';
import { act, play, waitUntil } from './helpers/drive';
import { generateWithoutEvents } from './helpers/events';
import { at } from './helpers/play';
import { controlledWorld, departure, dnd, hotel, stayover } from './helpers/world';

const { standard } = PARAMS;

/** 标准档，只换老手的两个数。 */
function withVeteran(veteranParams: Partial<Params['veteran']>): Params {
  return { ...standard, veteran: { ...standard.veteran, ...veteranParams } };
}

/** 休息完的状态：第 120 分钟开始休息，150 分钟在服务间休息完。 */
function rested(world: World): State {
  return play(world, waitUntil(world, initial(world), 120), act.break());
}

describe('bestChoice：早得够稳才偏离手写规则', () => {
  /** 手写规则自己的动作在两个世界里几点下班。差得远，只有逐个世界相减才看得出稳定的一分钟。 */
  const OWN = [400, 460];

  /** gains 是别的候选在两个世界里各比手写规则早几分钟。返回挑中的是第几个，0 是手写规则自己的。 */
  function chosen(deviateErrors: number, gains: readonly number[][]): number {
    const finishes = [OWN, ...gains.map((gain) => OWN.map((finish, world) => finish - at(gain, world)))];
    const choices = finishes.map((list, index): Choice => ({ action: act.service(index), finishes: list }));
    return choices.indexOf(bestChoice(choices, withVeteran({ deviateErrors })));
  }

  // 早 [a, b] 分钟的平均是 (a + b) / 2，标准误（样本方差，除以 n - 1）是 |a - b| / 2。
  it.each<[string, deviateErrors: number, gains: number[][], expected: number]>([
    ['没有更早的：照手写规则', 1, [[0, 0], [-1, -1], [-3, 2]], 0],
    ['平均早 1 分钟，正好一个标准误：不够', 1, [[0, 2]], 0],
    ['平均早 4 分钟，标准误是 3 分钟：换', 1, [[1, 7]], 1],
    ['平均早 2 分钟，正好两个标准误，门槛也是两个：不够', 2, [[1, 3]], 0],
    ['每个世界都早 1 分钟，没有误差：门槛再高也换', 1e9, [[1, 1]], 1],
    ['有误差的，门槛很高就不换', 1e9, [[99, 101]], 0],
    ['门槛是 0：平均早一点就换', 0, [[-10, 12]], 1],
    ['门槛是 0：平均不早就不换', 0, [[-1, 1]], 0],
    ['几个都够格：取平均最早的', 1, [[1, 1], [2, 4], [1, 3]], 2],
    ['平均最早的忽早忽晚，不够格：取够格的', 1, [[0, 10], [1, 1]], 2],
    ['够格的一样早：取排在前面的', 1, [[1, 3], [3, 1], [2, 2]], 1],
  ])('%s', (_name, deviateErrors, gains, expected) => {
    expect(chosen(deviateErrors, gains)).toBe(expected);
  });
});

describe('veteranChoices：候选', () => {
  it('整班的每个决策点：第一个是手写规则的动作，别的合法动作按 legalActionsForView 的顺序，不重不漏，各推演 scenarios 个世界', () => {
    const params = withVeteran({ scenarios: 3 });
    const world = generateWithoutEvents('候选', params);
    const { states } = runShift(world, { kind: 'view', policy: rulebook });
    for (const state of states.filter(({ ended }) => ended === null)) {
      const view = observe(world, state);
      const legal = legalActionsForView(view, params);
      const own = rulebook(view, params);
      const choices = veteranChoices(view, params);
      const actions = choices.map(({ action }) => action);
      expect(actions).toHaveLength(legal.length);
      expect(actions).toEqual([own, ...legal.filter((action) => JSON.stringify(action) !== JSON.stringify(own))]);
      expect(new Set(choices.map(({ finishes }) => finishes.length))).toEqual(new Set([legal.length === 1 ? 0 : 3]));
    }
  });

  it('只有一个合法动作：14:30 还没休息只能休息，17:00 只能还车，都不推演', () => {
    const world = controlledWorld({ 1201: departure() });
    const { breakLatest, hardStop } = world.params.shift;
    const late = waitUntil(world, initial(world), breakLatest);
    const end = waitUntil(world, rested(world), hardStop);
    expect(veteranChoices(observe(world, late), world.params)).toEqual([{ action: act.break(), finishes: [] }]);
    expect(veteranChoices(observe(world, end), world.params)).toEqual([{ action: act.finish(), finishes: [] }]);
  });
});

describe('veteran：回应、结束和两个数', () => {
  it('做完时先后弹出失物和冒充者：依次登记、拒绝；班次结束以后抛错', () => {
    const world = controlledWorld(
      { 1201: departure() },
      { events: [{ type: 'lostProperty', room: 1201, valuable: true }, { type: 'impostor', at: 0 }] },
    );
    const asked = play(world, rested(world), act.call(), act.service(1201));
    const { final, actions } = runShift(world, { kind: 'view', policy: veteran }, asked);
    expect(actions.slice(0, 2)).toEqual([act.respond('register'), act.respond('refuse')]);
    expect(final.violation).toBe(false);
    expect(() => veteran(observe(world, final), world.params)).toThrow('老手：班次已经结束');
  });

  it('抽几个世界从 params 读：多抽几个，前面的不变，各个世界不一样', () => {
    const world = controlledWorld({ 1201: departure(), 1202: stayover() });
    const view = observe(world, initial(world));
    const few = veteranChoices(view, withVeteran({ scenarios: 5 }));
    const more = veteranChoices(view, withVeteran({ scenarios: 9 }));
    expect(more.map(({ finishes }) => finishes.length)).toEqual(few.map(() => 9));
    expect(more.map(({ action, finishes }) => ({ action, finishes: finishes.slice(0, 5) }))).toEqual(few);
    expect(new Set(at(more, 0).finishes).size).toBeGreaterThan(1);
  });
});

describe('受控世界：老手走对、手写规则走亏的局面', () => {
  /** 两个策略在 state 这一步各做什么，从这里一直做到下班各是几分（等效下班时间）。 */
  function compare(world: World, state: State): Record<'rulebook' | 'veteran', [Action, number]> {
    const run = (policy: Policy): [Action, number] => {
      const { actions, final } = runShift(world, { kind: 'view', policy }, state);
      return [at(actions, 0), score(world, final).equivalentFinish];
    };
    return { rulebook: run(rulebook), veteran: run(veteran) };
  }

  it('两间贵宾房，早的那个时限已经赶不上：手写规则照样先去，两间都晚；老手先做还赶得上的。门槛调得很高，老手就照手写规则', () => {
    const params = hotel([1201, 1202]);
    const world = controlledWorld({ 1201: departure({ vipDeadline: 170 }), 1202: departure({ vipDeadline: 190 }) }, { params });
    const state = play(world, rested(world), act.call());
    // 现在是 152，走到门位 1 要 1 分钟。退房房最快也要做 24 分钟，1201 赶不上 170 了；普通脏乱做 30 分钟，先做的那间 183 做完，
    // 是 1202 就赶得上 190，后做的 213 做完。还完车是 213 + 1 + 5 = 219，晚一间罚 30。
    expect(compare(world, state)).toEqual({ rulebook: [act.service(1201), 219 + 60], veteran: [act.service(1202), 219 + 30] });
    const stubborn = { ...params, veteran: { ...params.veteran, deviateErrors: 1000 } };
    expect(veteran(observe(world, state), stubborn)).toEqual(act.service(1201));
  });

  it('车里只剩一份，隔壁的退房房要两份：手写规则回去补货，前后要补两次；老手先用这一份做远一点的续住房，只补一次', () => {
    // 1203 在门位 2，前两间在门位 1。
    const params = hotel([1201, 1202, 1203], { cart: { ...standard.cart, capacity: 2 } });
    const world = controlledWorld({ 1201: stayover(), 1202: departure(), 1203: stayover() }, { params });
    const state = play(world, rested(world), act.call(), act.service(1201));
    // 现在是 168，在门位 1。手写规则：补货 174，1202 做完 205，补货 211，1203 做完 228，还完车 235。
    // 老手：1203 做完 184，补货 191，1202 做完 222，还完车 228。
    expect(compare(world, state)).toEqual({ rulebook: [act.restock(), 235], veteran: [act.service(1203), 228] });
  });

  it('只剩一间请勿打扰房，刚在门口看到还挂着牌：手写规则收工前先打个电话；老手马上收工，牌还挂着就不罚', () => {
    const world = controlledWorld({ 1201: stayover(), 1202: dnd() }, { params: hotel([1201, 1202]) });
    const state = play(world, rested(world), act.service(1201));
    // 现在是 166，在门位 1，走回去 1 分钟，还车 5 分钟；电话 2 分钟。
    expect(compare(world, state)).toEqual({ rulebook: [act.call(), 174], veteran: [act.finish(), 172] });
  });
});
