/**
 * 性质测试共用的辅助：fast-check 的生成器、每条性质的规模和时限，按下标跑随机合法序列的 playShift，
 * 把只看 View 的策略当挑法的 policyChooser，以及取下标、深度冻结、收集对象的小工具。
 * rules、observe、score 和新手的性质测试都从这里导入。
 *
 * fast-check 生成种子字符串、难度档和一串下标；默认的挑法是第 k 步取 legalActions[下标 % 长度]，下标循环使用。
 * 这里只调用引擎和普通的数组操作，不调用 expect。
 */

import fc from 'fast-check';
import { observe } from '../../src/engine/observe';
import type { Tier } from '../../src/engine/params';
import { apply, initial, legalActions } from '../../src/engine/rules';
import type { Action, Policy, State, World } from '../../src/engine/types';

/** 三个难度档。 */
export const TIERS = ['standard', 'tight', 'weekend'] as const satisfies readonly Tier[];

/** 种子字符串。 */
export const seedArb = fc.string({ maxLength: 16 });
/** 难度档。 */
export const tierArb = fc.constantFrom(...TIERS);
/** 选动作用的一串下标，循环使用。 */
export const picksArb = fc.array(fc.nat({ max: 9999 }), { minLength: 1, maxLength: 64 });

/** 每条性质跑多少个班次。 */
export const RUNS = 100;
/**
 * 单个性质测试的时限（毫秒），只为拦住停不下来的。多数只要一两秒，画整屏的、搜全知计划的平时要几秒到十几秒；全部一起跑、机器又忙的
 * 时候会慢十几倍，60 秒误报过，所以留到三分钟。
 */
export const TIMEOUT = 180_000;

/** exampleWhere 的固定种子（fc.sample 的 seed）和样本数。 */
const EXAMPLE_SEED = 20261224;
const EXAMPLE_SAMPLES = 200;

/**
 * 固定种子的样本里第一个合乎 wanted 的，交给 fc.assert 的 examples（算在 numRuns 里，所以 numRuns 加一）。有的性质跑完要自检某种
 * 情形出现过；情形少见、班次又少时，随机的那几班偶尔一次都碰不上。另带这样一班，每次都有，随机的照旧。
 */
export function exampleWhere<T>(arb: fc.Arbitrary<T>, wanted: (value: T) => boolean): T {
  const found = fc.sample(arb, { seed: EXAMPLE_SEED, numRuns: EXAMPLE_SAMPLES }).find(wanted);
  if (found === undefined) throw new Error(`固定种子的 ${EXAMPLE_SAMPLES} 个样本里没有要找的情形`);
  return found;
}

/**
 * 按下标挑动作的挑法：从第 step 步的合法动作 legal 里挑一个。world 和 state 是这一步的世界和状态，
 * 挑法只该读玩家已知的部分（任务单上的房型、状态里已知的进度）。playShift 默认用 choose，它只看合法动作和下标。
 */
export type Chooser = (
  legal: readonly Action[],
  picks: readonly number[],
  step: number,
  world: World,
  state: State,
) => Action;

/** 第 step 步取 legal[下标 % 长度]。 */
export function choose(legal: readonly Action[], picks: readonly number[], step: number): Action {
  const pick = picks[step % picks.length] ?? 0;
  const action = legal[pick % legal.length];
  if (action === undefined) throw new Error(`第 ${step} 步没有合法动作`);
  return action;
}

/**
 * 把只看 View 的策略当挑法。第 step 步（从 0 数）在 takeOverAt 之前按下标挑（choose），从 takeOverAt 起交给策略，
 * 一直到班次结束。takeOverAt 为 0 就是整班都由策略来做；大于 0 时像棋钟超时以后，新手从玩家的局面接着做。
 * 交给策略的只有 observe(world, state) 的结果（先深度冻结）和 world.params，和共用驱动函数 runShift
 * （src/engine/drive.ts，模拟器和界面里的幽灵用它）约定的一样：策略拿不到 world、state、合法动作和下标。
 * 策略返回非法动作时，playShift 里的 apply 会抛错。tests/drive.test.ts 核对两者走出的轨迹相同。
 */
export function policyChooser(policy: Policy, takeOverAt = 0): Chooser {
  return (legal, picks, step, world, state) =>
    step < takeOverAt ? choose(legal, picks, step) : policy(deepFreeze(observe(world, state)), world.params);
}

/** playShift 的结果：世界，以及每一步的状态和动作。 */
export interface Trace {
  world: World;
  /** states[0] 是开工时的状态，states[i + 1] 是执行 actions[i] 之后的状态。 */
  states: State[];
  actions: Action[];
}

/**
 * 从开工起按下标选动作，跑到班次结束，或跑满 maxSteps 步。挑法默认是 choose，可以换成别的 Chooser。
 * 只调用引擎和普通的数组操作，不调用 expect，所以也能放进替换了 Math.random 的那段代码里。
 */
export function playShift(
  world: World,
  picks: readonly number[],
  maxSteps = Number.POSITIVE_INFINITY,
  chooser: Chooser = choose,
): Trace {
  // 每个动作至少推进 1 分钟，班次一定在 hardStop + 事件数 + 1 步之内结束。
  const limit = world.params.shift.hardStop + world.events.length + 1;
  let state = initial(world);
  const states = [state];
  const actions: Action[] = [];
  while (state.ended === null && actions.length < maxSteps) {
    if (actions.length >= limit) throw new Error(`走了 ${limit} 步，班次还没结束`);
    const action = chooser(legalActions(world, state), picks, actions.length, world, state);
    state = apply(world, state, action);
    states.push(state);
    actions.push(action);
  }
  return { world, states, actions };
}

/** list[index]，越界就抛错。 */
export function at<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`下标 ${index} 越界`);
  return item;
}

/** 最后一项，空数组就抛错。 */
export function lastOf<T>(list: readonly T[]): T {
  return at(list, list.length - 1);
}

/** 把 value 和从它能走到的全部对象、数组冻结，返回 value 本身。 */
export function deepFreeze<T>(value: T): T {
  const seen = new Set<object>();
  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null || seen.has(node)) return;
    seen.add(node);
    Object.freeze(node);
    for (const child of Object.values(node)) visit(child);
  };
  visit(value);
  return value;
}

/** 一个值里能走到的全部对象和数组。 */
export function objectsIn(value: unknown, into: Set<object> = new Set()): Set<object> {
  if (typeof value === 'object' && value !== null && !into.has(value)) {
    into.add(value);
    for (const child of Object.values(value)) objectsIn(child, into);
  }
  return into;
}
