/**
 * 千里眼老手（src/sim/clairvoyant.ts）的单元测试。性质测试（候选和挑法、策略改进、推演和共用驱动函数一致）见
 * clairvoyant.property.test.ts。
 *
 * 每个用例用受控世界写明几间房，没写到的房间是整班不摘牌的请勿打扰房（tests/helpers/world.ts）。交给千里眼老手的是
 * 深度冻结的 world 和 state，和共用驱动函数 runShift 驱动全知一类时约定的一样。
 *
 * 标准档的几何：12 楼 1201 到 1208 在门位 1 到 4，13 楼 1301 到 1307 在门位 1 到 4；服务间是 12 楼门位 0。同层每个门位
 * 1 分钟，跨层先走到门位 0，乘电梯 4 分钟。打扫：退房房 30 分钟，续住房 15 分钟（普通脏乱）。打电话 2 分钟（HAND_PARAMS）。
 * 新手做完能做的房间就原地等，12:30 走回服务间休息，所以最后一间做完时站在哪里也影响成绩（走回去的分钟数）。下面的世界
 * 把两间房放在同一个门位，先做哪间，做完两间的时刻和地方都一样，候选的值只差在罚时上。
 *
 * 1. 知道真相的一步推演：贵宾房的时限紧，新手按房号先做另一间会让贵宾房超时；千里眼（新手）挑贵宾房，它的值正好比新手
 *    自己的动作少一个贵宾罚时；每个候选的值都等于"执行它，再用 runShift 让基础策略做完"的成绩。
 * 2. 候选的顺序：基础策略自己的动作排第一，后面是 legalActions 里别的动作，不重复；基础策略自己的等待分钟数不同时，
 *    两个等待都在。
 * 3. 打平时取基础策略自己的动作，不取列在前面的。
 * 4. 推演：和 runShift 走到同一个结束的状态；步数上界和 runShift 相同。
 * 5. 班次结束以后调用抛错；基础策略返回非法动作时，apply 的报错原样抛出。
 */

import { describe, expect, it } from 'vitest';
import { runShift } from '../src/engine/drive';
import { generateWithoutEvents } from './helpers/events';
import { observe } from '../src/engine/observe';
import type { Params } from '../src/engine/params';
import { apply, initial, legalActions, legalActionsForView } from '../src/engine/rules';
import { score } from '../src/engine/score';
import { walkMinutes } from '../src/engine/layout';
import type { Action, Policy, RoomId, State, World } from '../src/engine/types';
import { novice } from '../src/policies/novice';
import { rulebook } from '../src/policies/rulebook';
import { clairvoyant, clairvoyantCandidates, rollout } from '../src/sim/clairvoyant';
import { act, errorOf, play } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { at, deepFreeze } from './helpers/play';
import { controlledWorld, departure, HAND_PARAMS, stayover } from './helpers/world';

const STANDARD = HAND_PARAMS.standard;

/** 交给千里眼老手的和驱动函数约定的一样：world 和 state，都深度冻结。 */
function decide(base: Policy, world: World, state: State): Action {
  return clairvoyant(base)(deepFreeze(world), deepFreeze(state));
}

/** 执行 action，再用共用驱动函数让基础策略做完：这个候选应有的值。 */
function valueByDrive(world: World, state: State, action: Action, base: Policy): number {
  const next = apply(world, state, action);
  const final = next.ended === null ? runShift(world, { kind: 'view', policy: base }, next).final : next;
  return score(world, final).equivalentFinish;
}

/**
 * 能做的房间里挑 pick 给的那一间；没有房间可做时，能休息就休息，能收工就收工，不然原地等到走回服务间正好 10:30（每次最多
 * 等 waitStepMinutes）。这样不管前面怎么走，只要 10:30 以前做完、站在同一个门位，休息和收工的时刻都一样。
 */
function patient(pick: (rooms: readonly RoomId[]) => RoomId | undefined): Policy {
  return (view, params) => {
    const legal = legalActionsForView(view, params);
    const room = pick(legal.flatMap((action) => (action.type === 'service' ? [action.room] : [])));
    if (room !== undefined) return act.service(room);
    const settle = legal.find((action) => action.type === 'break') ?? legal.find((action) => action.type === 'finish');
    if (settle !== undefined) return settle;
    const ready = params.shift.breakEarliest - walkMinutes(view.place, params.layout.servicePoint, params);
    return act.wait(Math.min(params.waitStepMinutes, ready - view.minute));
  };
}

/**
 * 1201 是续住房，客人开工前已出门；1202 是退房房，开工前已退，贵宾时限 deadline（null 就不是贵宾房）。开工先打一通电话
 * （08:32 挂断，标记 1202 已退），人在服务间。两间一样近，新手按房号先做 1201：08:33 到门口，08:48 做完，接着做 1202，
 * 09:18 做完。先做 1202：09:03 做完，再做 1201，也是 09:18 做完。时限 09:10（40）时，只有先做 1202 赶得上。
 */
function vipWorld(deadline: number | null): { world: World; state: State } {
  const world = controlledWorld({ 1201: stayover(), 1202: departure({ vipDeadline: deadline }) });
  return { world, state: play(world, initial(world), act.call()) };
}

describe('知道真相的一步推演', () => {
  it('贵宾房时限紧：新手先做 1201，千里眼（新手）挑 1202，值正好少一个贵宾罚时；每个候选的值都和 runShift 算的相同', () => {
    const { world, state } = vipWorld(40);
    const own = novice(deepFreeze(observe(world, state)), STANDARD);
    expect(own).toEqual(act.service(1201));
    const candidates = clairvoyantCandidates(deepFreeze(world), deepFreeze(state), novice);
    expect(at(candidates, 0).action).toEqual(own);
    for (const candidate of candidates) {
      expect(candidate.value, JSON.stringify(candidate.action)).toBe(valueByDrive(world, state, candidate.action, novice));
    }
    const vip = candidates.find((candidate) => candidate.action.type === 'service' && candidate.action.room === 1202);
    if (vip === undefined) throw new Error('候选里没有 1202');
    expect(vip.value).toBe(at(candidates, 0).value - STANDARD.penalties.vipLate);
    // 别的候选（补货、打电话、等待）后面都照新手先做 1201，同样超时：1202 是唯一最小的。
    expect(candidates.filter((candidate) => candidate.value <= vip.value)).toEqual([vip]);
    expect(decide(novice, world, state)).toEqual(act.service(1202));
  });

  it('基础策略换成手写规则：它自己先做时限最早的 1202，先做 1201 的候选正好多一个贵宾罚时；每个候选的值也和 runShift 算的相同，挑的是值最小的里排在最前面的', () => {
    const { world, state } = vipWorld(40);
    expect(rulebook(deepFreeze(observe(world, state)), STANDARD)).toEqual(act.service(1202));
    const candidates = clairvoyantCandidates(deepFreeze(world), deepFreeze(state), rulebook);
    expect(at(candidates, 0).action).toEqual(act.service(1202));
    for (const candidate of candidates) {
      expect(candidate.value, JSON.stringify(candidate.action)).toBe(valueByDrive(world, state, candidate.action, rulebook));
    }
    const first = candidates.find((candidate) => candidate.action.type === 'service' && candidate.action.room === 1201);
    expect(first?.value).toBe(at(candidates, 0).value + STANDARD.penalties.vipLate);
    // 没写到的房间是整班不摘牌的请勿打扰房，手写规则做完两间以后照"期望能问出新消息"一通一通地打电话，下班的时刻随打电话的
    // 节拍错开几分钟，所以挑中的不一定是它自己的动作，只确认挑法。
    const best = Math.min(...candidates.map((candidate) => candidate.value));
    const pickedIndex = candidates.findIndex((candidate) => candidate.value === best);
    expect(decide(rulebook, world, state)).toEqual(at(candidates, pickedIndex).action);
  });
});

describe('候选的顺序和挑法', () => {
  it('基础策略自己的动作排第一，后面是 legalActions 里别的动作，按原来的顺序，不重复', () => {
    const { world, state } = vipWorld(40);
    const actions = clairvoyantCandidates(world, state, novice).map((candidate) => candidate.action);
    const legal = legalActions(world, state);
    expect(actions).toEqual([act.service(1201), ...legal.filter((action) => JSON.stringify(action) !== JSON.stringify(act.service(1201)))]);
    expect(new Set(actions.map((action) => JSON.stringify(action))).size).toBe(actions.length);
  });

  it('基础策略自己等 3 分钟：等 3 分钟排第一，列出的等 5 分钟也在后面', () => {
    const { world, state } = vipWorld(40);
    const waitThree: Policy = (view, params) =>
      view.log.length === 1 && legalActionsForView(view, params).some((action) => action.type === 'wait')
        ? act.wait(3)
        : novice(view, params);
    const actions = clairvoyantCandidates(world, state, waitThree).map((candidate) => candidate.action);
    expect(at(actions, 0)).toEqual(act.wait(3));
    expect(actions).toContainEqual(act.wait(STANDARD.waitStepMinutes));
    expect(actions.filter((action) => action.type === 'wait')).toHaveLength(2);
  });

  it('打平时取基础策略自己的动作：没有时限，10:30 以前做完两间，候选的值全都一样；基础策略挑后面的 1202 时，千里眼也挑 1202，不挑列在前面的 1201', () => {
    const { world, state } = vipWorld(null);
    const lastFirst = patient((rooms) => rooms.at(-1));
    const firstFirst = patient((rooms) => rooms[0]);
    const candidates = clairvoyantCandidates(world, state, lastFirst);
    expect(at(candidates, 0).action).toEqual(act.service(1202));
    // 先做哪间、先补货、先打电话还是先等，都是 10:30 开始休息，值全都一样。
    expect(candidates.map((candidate) => candidate.action.type)).toEqual(['service', 'service', 'restock', 'call', 'wait']);
    expect(new Set(candidates.map((candidate) => candidate.value)).size).toBe(1);
    // 列出的合法动作里 1201 在 1202 前面：照列出的顺序挑会挑 1201。
    const legal = legalActions(world, state).map((action) => JSON.stringify(action));
    expect(legal.indexOf(JSON.stringify(act.service(1201)))).toBeLessThan(legal.indexOf(JSON.stringify(act.service(1202))));
    expect(decide(lastFirst, world, state)).toEqual(act.service(1202));
    // 基础策略自己挑 1201：照它的。
    expect(decide(firstFirst, world, state)).toEqual(act.service(1201));
  });

  it('同样的输入调两次结果相同；交给它深度冻结的 world 和 state 也能用，不修改它们', () => {
    const { world, state } = vipWorld(40);
    const frozenWorld = deepFreeze(world);
    const frozenState = deepFreeze(state);
    const first = clairvoyant(novice)(frozenWorld, frozenState);
    expect(clairvoyant(novice)(frozenWorld, frozenState)).toEqual(first);
    expect(clairvoyantCandidates(frozenWorld, frozenState, novice)).toEqual(clairvoyantCandidates(frozenWorld, frozenState, novice));
  });
});

describe('推演', () => {
  it('新手和手写规则从同一个状态推演，和 runShift 走到同一个结束的状态', () => {
    const world = generateWithoutEvents('clairvoyant-rollout', STANDARD);
    const middle = play(world, initial(world), act.call(), act.wait(5), act.restock());
    for (const base of [novice, rulebook]) {
      expect(rollout(world, middle, base)).toStrictEqual(runShift(world, { kind: 'view', policy: base }, middle).final);
      expect(rollout(world, initial(world), base)).toStrictEqual(runShift(world, { kind: 'view', policy: base }).final);
    }
  });

  describe('步数上界是 hardStop + world.events.length + 1，和 runShift 相同', () => {
    // 休息只要 1 分钟。其余是 ODD_PARAMS：17:00 是 480，上界是 481 步。
    const QUICK_BREAK: Params = { ...ODD_PARAMS, shift: { ...ODD_PARAMS.shift, breakMinutes: 1 } };
    const { hardStop } = QUICK_BREAK.shift;
    /** 能等就等 1 分钟；不能等时就休息或还车。人一直在服务间。 */
    const oneMinuteAtATime: Policy = (view, params) => {
      const legal = legalActionsForView(view, params);
      if (legal.some((action) => action.type === 'wait')) return act.wait(1);
      const next = legal.find((action) => action.type === 'break' || action.type === 'finish');
      if (next === undefined) throw new Error('既不能等待，也不能休息或还车');
      return next;
    };

    it('从开工起正好走满上界，不抛错', () => {
      const world = generateWithoutEvents('clairvoyant-bound', QUICK_BREAK);
      const final = rollout(world, initial(world), oneMinuteAtATime);
      expect(final.log).toHaveLength(hardStop + 1);
      expect(final.ended).toBe('hardStop');
    });

    it('从开工前 1 分钟起（规则走不到的状态）要多走一步：抛错，报错写明步数；多一个事件就多一步，不抛错', () => {
      const world = generateWithoutEvents('clairvoyant-bound', QUICK_BREAK);
      const early: State = { ...initial(world), minute: -1 };
      expect(errorOf(() => rollout(world, early, oneMinuteAtATime))).toMatch(`推演走了 ${hardStop + 1} 步，班次还没结束`);
      const withEvent: World = { ...world, events: [{ type: 'extraTowels', at: hardStop }] };
      expect(rollout(withEvent, { ...initial(withEvent), minute: -1 }, oneMinuteAtATime).ended).toBe('hardStop');
    });
  });
});

describe('抛错', () => {
  it('班次结束以后调用抛错', () => {
    const { world, state } = vipWorld(40);
    const ended = runShift(world, { kind: 'view', policy: novice }, state).final;
    expect(errorOf(() => decide(novice, world, ended))).toMatch('班次已经结束');
    expect(errorOf(() => clairvoyantCandidates(world, ended, novice))).toMatch('班次已经结束');
  });

  it('基础策略返回非法动作（10:30 以前休息）：apply 的报错原样抛出', () => {
    const { world, state } = vipWorld(40);
    const restless: Policy = () => act.break();
    const expected = errorOf(() => apply(world, state, act.break()));
    expect(expected).toMatch('10:30');
    expect(errorOf(() => decide(restless, world, state))).toBe(expected);
  });
});
