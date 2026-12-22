/**
 * 千里眼老手（src/sim/clairvoyant.ts）的性质测试。单元测试见 clairvoyant.test.ts。
 *
 * 一局班次的输入：参数（三档、ODD_PARAMS 和手写规则用的 RULEBOOK_PARAMS）、种子、一串下标、基础策略（新手或手写规则），
 * 以及千里眼老手从第几步接手。每局跑两种轨迹：随机轨迹是 playShift 默认的均匀随机挑法从开工走到结束，会走到 14:30 以后
 * 还没休息、17:00 以后、布草为 0、敲门被拒过这些基础策略自己不会走进去的局面；接手轨迹先按下标随机走几步，再交给千里眼
 * 老手一直做到班次结束（从第 0 步接手就是整班都由它做）。交给它的是深度冻结的 world 和 state，和共用驱动函数 runShift
 * 驱动全知一类时约定的一样。千里眼老手每一步都要把每个候选推演到下班，比别的幽灵慢得多，所以每局只从两种轨迹里各抽
 * 几个决策点细查，跑的局数也少。
 *
 * 1. 候选和挑法：抽到的决策点上，候选是基础策略自己的动作（拿深度冻结的 View 和 params）排第一，后面是 legalActions 里
 *    别的动作，按原来的顺序，不重复；每个候选的值等于"apply 这个动作，再用 runShift 让基础策略做完"的等效下班时间
 *    （不经 rollout，另算一遍）；千里眼老手返回的是值最小的候选里排在最前面的那个，按这一步的 View 判定合法，两次调用结果
 *    相同。rollout 和 runShift 走到同一个结束的状态。接手轨迹都走到了班次结束。
 * 2. 策略改进：接手轨迹从接手那一步起，每一步挑中的值不增，最后一步挑中的值就是整班的成绩，所以整班的成绩不差于基础策略
 *    从接手的那个状态自己做完的成绩。
 * 3. 打乱调用顺序：几局抽到的决策点混在一起、打乱顺序再算一遍，结果相同（千里眼老手不在调用之间记东西）。
 * 4. 自检（样本用 fc.sample 配固定种子抽）：抽到的决策点里，有千里眼老手不照基础策略做的，也有基础策略自己的动作和别的
 *    候选打平、照它做的；接手轨迹里有挑中的值严格下降的一步。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { runShift } from '../src/engine/drive';
import { generateWithoutEvents } from './helpers/events';
import { observe } from '../src/engine/observe';
import { PARAMS, type Params } from '../src/engine/params';
import { apply, illegalReasonForView, legalActions } from '../src/engine/rules';
import { score } from '../src/engine/score';
import type { Action, Policy, State, World } from '../src/engine/types';
import { novice } from '../src/policies/novice';
import { rulebook } from '../src/policies/rulebook';
import { clairvoyant, clairvoyantCandidates, rollout, type Candidate } from '../src/sim/clairvoyant';
import { ODD_PARAMS, RULEBOOK_PARAMS } from './helpers/params';
import { at, choose, deepFreeze, lastOf, picksArb, playShift, seedArb, TIMEOUT, type Chooser, type Trace } from './helpers/play';

/** 每条性质跑多少局：千里眼老手每一步都要推演每个候选，比别的性质测试少。 */
const CLAIRVOYANT_RUNS = 50;
/** 每条轨迹细查几个决策点。 */
const POINTS_PER_TRACE = 3;
/** fc.sample 的固定种子。 */
const SAMPLE_SEED = 20261215;

const PARAM_SETS = {
  standard: PARAMS.standard,
  tight: PARAMS.tight,
  weekend: PARAMS.weekend,
  odd: ODD_PARAMS,
  rulebookOdd: RULEBOOK_PARAMS,
} satisfies Record<string, Params>;
type ParamSet = keyof typeof PARAM_SETS;
const SET_NAMES = Object.keys(PARAM_SETS) as ParamSet[];

const BASES = { novice, rulebook } satisfies Record<string, Policy>;
type BaseName = keyof typeof BASES;

/** 一局班次的输入。 */
interface ShiftInput {
  set: ParamSet;
  seed: string;
  picks: number[];
  base: BaseName;
  /** 千里眼老手从第几步（从 0 数）接手。 */
  takeOverAt: number;
}

/** 从第几步接手：一半是整班都由千里眼老手做（0），一半先随机走 1 到 150 步。 */
const takeOverArb = fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 150 }));

const shiftArb: fc.Arbitrary<ShiftInput> = fc.record({
  set: fc.constantFrom(...SET_NAMES),
  seed: seedArb,
  picks: picksArb,
  base: fc.constantFrom<BaseName>('novice', 'rulebook'),
  takeOverAt: takeOverArb,
});

/** 交给千里眼老手的和驱动函数约定的一样：world 和 state，都深度冻结。 */
function decide(base: Policy, world: World, state: State): Action {
  return clairvoyant(base)(deepFreeze(world), deepFreeze(state));
}

/** 接手轨迹的一步：挑中的动作和这一步的候选。 */
interface Step {
  state: State;
  action: Action;
  candidates: Candidate[];
}

/** 一局的世界、两种轨迹，以及接手以后每一步的候选（见文件开头）。 */
interface Shift {
  world: World;
  base: Policy;
  random: Trace;
  takeOver: Trace;
  steps: Step[];
}

function shiftOf(input: ShiftInput): Shift {
  const world = generateWithoutEvents(input.seed, PARAM_SETS[input.set]);
  const base = BASES[input.base];
  const steps: Step[] = [];
  const chooser: Chooser = (legal, picks, step, current, state) => {
    if (step < input.takeOverAt) return choose(legal, picks, step);
    const action = decide(base, current, state);
    steps.push({ state, action, candidates: clairvoyantCandidates(deepFreeze(current), deepFreeze(state), base) });
    return action;
  };
  return {
    world,
    base,
    random: playShift(world, input.picks),
    takeOver: playShift(world, input.picks, Number.POSITIVE_INFINITY, chooser),
    steps,
  };
}

/** 一条轨迹里按下标抽的几个决策点（班次还没结束的状态），不重复。 */
function pointsOf(trace: Trace, picks: readonly number[]): State[] {
  const open = trace.states.filter((state) => state.ended === null);
  if (open.length === 0) return [];
  const indexes = new Set(Array.from({ length: POINTS_PER_TRACE }, (_, i) => at(picks, i % picks.length) % open.length));
  return [...indexes].map((index) => at(open, index));
}

/** 执行 action，再用共用驱动函数让基础策略做完：这个候选应有的值。 */
function valueByDrive(world: World, state: State, action: Action, base: Policy): number {
  const next = apply(world, state, action);
  const final = next.ended === null ? runShift(world, { kind: 'view', policy: base }, next).final : next;
  return score(world, final).equivalentFinish;
}

/** 值最小的候选里排在最前面的那个。 */
function firstBest(candidates: readonly Candidate[]): Candidate {
  const best = Math.min(...candidates.map((candidate) => candidate.value));
  return at(
    candidates.filter((candidate) => candidate.value === best),
    0,
  );
}

const key = (action: Action): string => JSON.stringify(action);

describe('性质：候选和挑法', () => {
  it(
    '抽到的决策点：候选是基础策略自己的动作排第一、后面是别的合法动作；值和 runShift 另算的相同；返回值最小的里排在最前面的那个，合法，两次调用结果相同；rollout 和 runShift 走到同一个状态；接手轨迹走到了班次结束',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const { world, base, random, takeOver } = shiftOf(input);
          expect(lastOf(takeOver.states).ended).not.toBeNull();
          for (const state of [...pointsOf(random, input.picks), ...pointsOf(takeOver, input.picks)]) {
            const label = `${input.set} ${input.base} ${JSON.stringify(input.seed)} 第 ${state.minute} 分钟`;
            const own = base(deepFreeze(observe(world, state)), world.params);
            const candidates = clairvoyantCandidates(deepFreeze(world), deepFreeze(state), base);
            const others = legalActions(world, state).filter((action) => key(action) !== key(own));
            expect(candidates.map((candidate) => candidate.action), label).toStrictEqual([own, ...others]);
            for (const candidate of candidates) {
              expect(candidate.value, `${label} ${key(candidate.action)}`).toBe(
                valueByDrive(world, state, candidate.action, base),
              );
            }
            const action = decide(base, world, state);
            expect(action, label).toStrictEqual(firstBest(candidates).action);
            expect(decide(base, world, state), label).toStrictEqual(action);
            expect(illegalReasonForView(observe(world, state), world.params, action), label).toBeNull();
            expect(rollout(world, state, base), label).toStrictEqual(
              runShift(world, { kind: 'view', policy: base }, state).final,
            );
          }
        }),
        { numRuns: CLAIRVOYANT_RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('性质：策略改进', () => {
  it(
    '接手以后每一步挑中的值不增，最后一步挑中的值就是整班的成绩，不差于基础策略从接手的状态自己做完的成绩',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const { world, base, takeOver, steps } = shiftOf(input);
          const label = `${input.set} ${input.base} ${JSON.stringify(input.seed)} 第 ${input.takeOverAt} 步接手`;
          // 随机走的几步已经走到了班次结束：千里眼老手一步也没做。
          if (steps.length === 0) {
            expect(takeOver.actions.length, label).toBeLessThanOrEqual(input.takeOverAt);
            return;
          }
          const chosen = steps.map((step) => {
            const picked = firstBest(step.candidates);
            expect(step.action, label).toStrictEqual(picked.action);
            return picked.value;
          });
          chosen.slice(1).forEach((value, i) => expect(value, `${label} 第 ${i + 1} 步`).toBeLessThanOrEqual(at(chosen, i)));
          const final = score(world, lastOf(takeOver.states)).equivalentFinish;
          expect(final, label).toBe(lastOf(chosen));
          const start = at(steps, 0).state;
          const baseFinish = score(world, rollout(world, start, base)).equivalentFinish;
          expect(final, label).toBeLessThanOrEqual(baseFinish);
          // 第一步里基础策略自己的动作的值，就是基础策略从接手的状态自己做完的成绩。
          expect(at(at(steps, 0).candidates, 0).value, label).toBe(baseFinish);
        }),
        { numRuns: CLAIRVOYANT_RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('性质：打乱调用顺序', () => {
  it(
    '几局抽到的决策点混在一起，打乱顺序再算一遍，结果相同',
    () => {
      fc.assert(
        fc.property(fc.array(shiftArb, { minLength: 2, maxLength: 3 }), fc.nat(), (inputs, shuffleSeed) => {
          const points = inputs.flatMap((input) => {
            const world = generateWithoutEvents(input.seed, PARAM_SETS[input.set]);
            const random = playShift(world, input.picks);
            return pointsOf(random, input.picks).map((state) => ({ world, state, base: BASES[input.base] }));
          });
          const inOrder = points.map((point) => decide(point.base, point.world, point.state));
          // 按 shuffleSeed 轮转再倒过来：确定的打乱。
          const order = points.map((_, i) => (i + shuffleSeed) % points.length).reverse();
          for (const index of order) {
            const point = at(points, index);
            expect(decide(point.base, point.world, point.state)).toStrictEqual(at(inOrder, index));
          }
        }),
        { numRuns: CLAIRVOYANT_RUNS / 2 },
      );
    },
    TIMEOUT,
  );
});

describe('自检', () => {
  it(
    '抽到的决策点里有千里眼老手不照基础策略做的，也有基础策略自己的动作和别的候选打平、照它做的；接手轨迹里有挑中的值严格下降的一步',
    () => {
      const samples = fc.sample(shiftArb, { numRuns: 12, seed: SAMPLE_SEED });
      let deviates = 0;
      let tiesKept = 0;
      let strictDrops = 0;
      for (const input of samples) {
        const { world, base, random, steps } = shiftOf(input);
        for (const state of pointsOf(random, input.picks)) {
          const candidates = clairvoyantCandidates(world, state, base);
          const own = at(candidates, 0);
          const best = firstBest(candidates);
          if (best !== own) deviates += 1;
          else if (candidates.slice(1).some((candidate) => candidate.value === own.value)) tiesKept += 1;
        }
        const chosen = steps.map((step) => firstBest(step.candidates).value);
        strictDrops += chosen.slice(1).filter((value, i) => value < at(chosen, i)).length;
      }
      expect(deviates).toBeGreaterThan(0);
      expect(tiesKept).toBeGreaterThan(0);
      expect(strictDrops).toBeGreaterThan(0);
    },
    TIMEOUT,
  );
});
