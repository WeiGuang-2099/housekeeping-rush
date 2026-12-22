/**
 * 老手（src/policies/veteran.ts）的性质测试。单元测试见 veteran.test.ts；推演和规则对不对得上见 rollout.property.test.ts，
 * 抽出来的世界和 View 对不对得上见 sampling.property.test.ts。
 *
 * 一局的输入：参数（三档和 RULEBOOK_PARAMS）、种子、一串下标，以及老手从第几步接手：先按下标随机挑合法动作走几步，再交给老手做到
 * 下班（从第 0 步接手就是整班都由老手做）。事件照真实的概率掷，不用撒密的：抽样器照公开的分布抽，撒的事件会落在公开的时段以外。
 * 老手一步要一两毫秒，一班几十毫秒，所以局数比别的性质测试少，随机轨迹也只挑几个决策点细查。
 *
 * 1. 契约（docs/DESIGN.md 的"策略的契约"）：随机轨迹和接手轨迹里挑出来的决策点，动作按 illegalReasonForView 判定合法，同一个 View
 *    调两次结果相同，几局的决策点混在一起打乱顺序再调也相同；View 深度冻结，改了就抛错；接手轨迹的每一步都合法（apply 校验），
 *    一直做到班次结束。
 * 2. 行为不泄露（docs/DESIGN.md 的"公平性约束"第 2 道）：在世界 A 上做完，用 hideDifferently 造只差 A 做完时仍未揭晓的隐藏信息、
 *    种子也不同的世界 B，同样地重做，动作序列和终态完全相同；经 policyChooser 和经 runShift 都查。世界带不带描述编号，走法也相同
 *    （界面开班带描述目录，模拟器不带）。
 * 3. 数值从 params 读：RULEBOOK_PARAMS 里推演和老手读的每项数值都和三档不同（numbersUsedByVeteran）。
 * 4. 平均成绩：三档各一批固定种子，整班都由老手做，平均比手写规则、比新手早下班，比全知晚。
 * 5. 自检：细查的决策点里少见的几种局面都有，老手在里面有时照手写规则做，有时不照。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { runShift } from '../src/engine/drive';
import { observe } from '../src/engine/observe';
import { PARAMS, type Params } from '../src/engine/params';
import { createRng } from '../src/engine/rng';
import { illegalReasonForView, initial } from '../src/engine/rules';
import { score } from '../src/engine/score';
import type { Action, Policy, State, View, World } from '../src/engine/types';
import { novice } from '../src/policies/novice';
import { oraclePlan } from '../src/policies/oracle';
import { rulebook } from '../src/policies/rulebook';
import { veteran } from '../src/policies/veteran';
import { generateWithEvents } from './helpers/events';
import { hideDifferently } from './helpers/hidden';
import { numbersUsedByVeteran, RULEBOOK_PARAMS } from './helpers/params';
import { at, deepFreeze, lastOf, picksArb, playShift, policyChooser, seedArb, TIERS, TIMEOUT, type Trace } from './helpers/play';
import { withDescriptions } from './helpers/view';

/** 每条性质跑多少局（见文件开头，比别的性质测试少）。 */
const VETERAN_RUNS = 30;
/** 平均成绩每档跑几班。取这么多，三个差距在每一档都有四个标准误以上，不是碰巧。 */
const BATCH = 40;

/** 三档和 RULEBOOK_PARAMS。 */
const PARAM_SETS = {
  standard: PARAMS.standard,
  tight: PARAMS.tight,
  weekend: PARAMS.weekend,
  rulebook: RULEBOOK_PARAMS,
} satisfies Record<string, Params>;
type ParamSet = keyof typeof PARAM_SETS;

/** 一局的输入。 */
interface ShiftInput {
  set: ParamSet;
  seed: string;
  picks: number[];
  /** 老手从第几步（从 0 数）接手。 */
  takeOverAt: number;
  /** 每条轨迹挑哪几个决策点细查。 */
  moments: number[];
}

const shiftArb: fc.Arbitrary<ShiftInput> = fc.record({
  set: fc.constantFrom<ParamSet>('standard', 'tight', 'weekend', 'rulebook'),
  seed: seedArb,
  picks: picksArb,
  takeOverAt: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 100 })),
  moments: fc.array(fc.nat({ max: 9999 }), { minLength: 4, maxLength: 4 }),
});

/** 构造第二个世界用的一串数，和别的不泄露性质用的相同。 */
const noiseArb = fc.array(fc.nat(), { minLength: 1, maxLength: 64 });

function worldOf({ set, seed }: ShiftInput): World {
  return generateWithEvents(seed, PARAM_SETS[set]);
}

/** 接手轨迹：先随机走 takeOverAt 步，再交给老手做到下班。 */
function takeOver(world: World, { picks, takeOverAt }: ShiftInput): Trace {
  return playShift(world, picks, Number.POSITIVE_INFINITY, policyChooser(veteran, takeOverAt));
}

/** 一条轨迹里按 moments 挑出来的决策点（班次还没结束），交给老手的 View 深度冻结。 */
function viewsOf({ world, states }: Trace, moments: readonly number[]): View[] {
  const running = states.filter((state) => state.ended === null);
  return moments.map((moment) => deepFreeze(observe(world, at(running, moment % running.length))));
}

describe('性质：契约', () => {
  it(
    '随机轨迹和接手轨迹里的决策点：动作合法，同一个 View 调两次结果相同；接手轨迹都做到了班次结束',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const world = worldOf(input);
          const taken = takeOver(world, input);
          expect(lastOf(taken.states).ended).not.toBeNull();
          for (const view of [playShift(world, input.picks), taken].flatMap((trace) => viewsOf(trace, input.moments))) {
            const action = veteran(view, world.params);
            expect(illegalReasonForView(view, world.params, action), `${view.minute} 分钟 ${JSON.stringify(action)}`).toBeNull();
            expect(veteran(view, world.params), `${view.minute} 分钟`).toStrictEqual(action);
          }
        }),
        { numRuns: VETERAN_RUNS },
      );
    },
    TIMEOUT,
  );

  it(
    '打乱调用顺序：几局（不同的世界和参数）的决策点混在一起，按顺序调一遍，再打乱顺序调一遍，每个 View 的动作都相同',
    () => {
      fc.assert(
        fc.property(fc.array(shiftArb, { minLength: 2, maxLength: 3 }), fc.string(), (inputs, shuffleSeed) => {
          const points = inputs.flatMap((input) => {
            const world = worldOf(input);
            return viewsOf(playShift(world, input.picks), input.moments).map((view) => ({ view, params: world.params }));
          });
          const inOrder = points.map((point, index) => ({ ...point, index, action: veteran(point.view, point.params) }));
          for (const { view, params, index, action } of createRng(shuffleSeed).shuffle(inOrder)) {
            expect(veteran(view, params), `第 ${index} 个决策点`).toStrictEqual(action);
          }
        }),
        { numRuns: VETERAN_RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('性质：行为不泄露', () => {
  /** 两种驱动方式，都是先随机走几步，再交给老手做到下班。 */
  const DRIVERS: readonly [string, (world: World, input: ShiftInput) => { actions: readonly Action[]; final: State }][] = [
    [
      'policyChooser',
      (world, input) => {
        const { actions, states } = takeOver(world, input);
        return { actions, final: lastOf(states) };
      },
    ],
    [
      'runShift',
      (world, { picks, takeOverAt }) =>
        runShift(world, { kind: 'view', policy: veteran }, lastOf(playShift(world, picks, takeOverAt).states)),
    ],
  ];

  it.each(DRIVERS)(
    '经 %s：在世界 A 上做完，再在只差 A 做完时仍未揭晓的隐藏信息、种子也不同的世界 B 上同样地重做，动作序列和终态完全相同',
    (_name, drive) => {
      fc.assert(
        fc.property(shiftArb, noiseArb, (input, noise) => {
          const world = worldOf(input);
          const a = drive(world, input);
          const other = hideDifferently(world, a.final, noise);
          expect(other.seed).not.toBe(world.seed);
          const b = drive(other, input);
          expect(b.actions).toStrictEqual(a.actions);
          expect(b.final).toStrictEqual(a.final);
        }),
        { numRuns: VETERAN_RUNS },
      );
    },
    TIMEOUT,
  );

  it(
    '世界带描述编号（界面开的班）和不带（模拟器跑的班），老手的走法完全相同',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const world = worldOf(input);
          expect(takeOver(withDescriptions(world), input).actions).toStrictEqual(takeOver(world, input).actions);
        }),
        { numRuns: VETERAN_RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('性质：数值从 params 读', () => {
  it('RULEBOOK_PARAMS 里推演和老手读的每项数值都和三档不同（上面几条和推演的对照都在 RULEBOOK_PARAMS 下跑过）', () => {
    const odd = numbersUsedByVeteran(RULEBOOK_PARAMS);
    for (const tier of TIERS) {
      const base = numbersUsedByVeteran(PARAMS[tier]);
      expect(Object.keys(odd).filter((name) => odd[name] === base[name]), tier).toEqual([]);
    }
  });
});

describe('性质：平均成绩', () => {
  it.each(TIERS)(
    '%s 档的一批固定种子，整班都由老手做：平均比手写规则和新手早下班，比全知晚',
    (tier) => {
      const gaps = { rulebook: 0, novice: 0, oracle: 0 };
      for (let index = 0; index < BATCH; index++) {
        const world = generateWithEvents(`veteran-batch-${index}`, PARAMS[tier]);
        const finish = (policy: Policy): number =>
          score(world, runShift(world, { kind: 'view', policy }).final).equivalentFinish;
        const own = finish(veteran);
        gaps.rulebook += (finish(rulebook) - own) / BATCH;
        gaps.novice += (finish(novice) - own) / BATCH;
        gaps.oracle += (own - oraclePlan(world, initial(world)).equivalentFinish) / BATCH;
      }
      expect(gaps.rulebook, '比手写规则早几分钟').toBeGreaterThan(0);
      expect(gaps.novice, '比新手早几分钟').toBeGreaterThan(0);
      expect(gaps.oracle, '比全知晚几分钟').toBeGreaterThan(0);
    },
    TIMEOUT,
  );
});

describe('自检', () => {
  it('细查的决策点里有等着回应的、只能休息的、只能还车的、房间做到一半的、已经违规的；老手有时照手写规则做，有时不照', () => {
    const seen = new Set<string>();
    for (const input of fc.sample(shiftArb, { numRuns: 150, seed: 20261222 })) {
      const world = worldOf(input);
      const { breakLatest, hardStop } = world.params.shift;
      for (const view of viewsOf(playShift(world, input.picks), input.moments)) {
        if (view.prompts.length > 0) seen.add('等着回应');
        else if (view.minute >= hardStop) seen.add('只能还车');
        else if (view.minute >= breakLatest && !view.breakTaken) seen.add('只能休息');
        if (view.rooms.some((room) => room.workDone > 0 && room.doneAt === null)) seen.add('做到一半');
        if (view.violation) seen.add('已经违规');
        const same = JSON.stringify(veteran(view, world.params)) === JSON.stringify(rulebook(view, world.params));
        seen.add(same ? '照手写规则' : '不照手写规则');
      }
    }
    expect(seen).toEqual(new Set(['等着回应', '只能还车', '只能休息', '做到一半', '已经违规', '照手写规则', '不照手写规则']));
  }, TIMEOUT);
});
