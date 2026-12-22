/**
 * 动效的时间表和关键帧（src/ui/motion.ts）的性质测试。三档和 ODD_PARAMS 都跑；世界和 App 开的班一样带通用内容包生成
 * （GENERAL_POOL），每间房都有描述，开门看到那一句一定画得出来。
 *
 * 1. 什么时候放：随机合法序列里相邻两个状态，后一个的 View 和前一个的最后一条日志交给 stepAfter，给的正好是新的那一条；
 *    和自己的最后一条比是 null。
 * 2. 到 4. 时间表、强调、关键帧和选择器照最后一条日志直接核对，核对的函数在 tests/helpers/motionCheck.tsx（checkMotion，
 *    tests/ui-events.property.test.tsx 在带事件的世界上也用它）：时间表的先后和上下限，圆点沿走廊或电梯一步一步走，指针的
 *    起点、到门口和做完照日志和轴算、最后一帧就是画出来的位置，方块填色只在打扫做完时，结果句和动作栏画出来的 data-result
 *    正好一样、各在它那件事发生的时刻，强调一下只在四种事实成立时，关键帧的 offset、fill、延迟和时长，选择器在画出来的
 *    主界面里找得到。
 * 5. 不泄露：随机前缀结束后用 tests/helpers/hidden.ts 的 hideDifferently 造第二个世界（只改玩家到那时还不知道的隐藏信息，
 *    种子也换掉），前缀的每一步两个世界算出的动画逐字相同。
 * 6. 自检：固定种子的样本（fc.sample）里四种强调和休息、方块填色、圆点走过电梯都出现过，上面的核对没有空过。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GENERAL_POOL } from '../src/content';
import { generate, observe, PARAMS, type Params } from '../src/engine';
import { motionPlan, motionTracks, stepAfter } from '../src/ui/motion';
import { hideDifferently } from './helpers/hidden';
import { checkMotion, momentsOf } from './helpers/motionCheck';
import { ODD_PARAMS } from './helpers/params';
import { lastOf, picksArb, playShift, RUNS, seedArb, TIMEOUT, TIERS } from './helpers/play';

const UI_RUNS = Math.max(1, Math.floor(RUNS / 5));
const prefixArb = fc.nat({ max: 60 });
const noiseArb = fc.array(fc.nat(), { minLength: 1, maxLength: 64 });
/** 自检用的固定种子（fc.sample 的 seed）和样本数。 */
const SAMPLE_SEED = 20261215;
const SAMPLE_RUNS = UI_RUNS * 2;

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

describe('动效：什么时候放', () => {
  it.each(PARAM_SETS)('%s：相邻两个状态，stepAfter 给的正好是新的那一条；和自己的最后一条比是 null', (_name, params) => {
    fc.assert(
      fc.property(seedArb, picksArb, (seed, picks) => {
        const world = generate(seed, params, GENERAL_POOL);
        const { states } = playShift(world, picks);
        for (let index = 1; index < states.length; index++) {
          const before = states[index - 1];
          const after = states[index];
          if (before === undefined || after === undefined) throw new Error('越界');
          const view = observe(world, after);
          const newest = view.log[view.log.length - 1] ?? null;
          expect(stepAfter(view, before.log[before.log.length - 1] ?? null)).toBe(newest);
          expect(stepAfter(view, newest)).toBeNull();
        }
      }),
      { numRuns: RUNS },
    );
  });
});

describe('动效：时间表、关键帧和选择器', () => {
  it.each(PARAM_SETS)(
    '%s：随机合法序列的每个状态，时间表照日志核对得上，强调只在四种事实成立时，选择器在画出来的主界面里找得到',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, (seed, picks) => {
          const world = generate(seed, params, GENERAL_POOL);
          for (const state of playShift(world, picks).states) checkMotion(world, state, `${seed} ${state.minute} 分钟`);
        }),
        { numRuns: UI_RUNS },
      );
    },
    TIMEOUT,
  );

  it.each(PARAM_SETS)('%s：自检，固定种子的样本里四种强调、休息、方块填色和走过电梯都出现过，这些步也照样核对', (_name, params) => {
    const seen = { vip: 0, news: 0, noticed: 0, doneAll: 0, rest: 0, filled: 0, lift: 0, quiet: 0 };
    const samples = fc.sample(fc.tuple(seedArb, picksArb), { numRuns: SAMPLE_RUNS, seed: SAMPLE_SEED });
    for (const [seed, picks] of samples) {
      const world = generate(seed, params, GENERAL_POOL);
      for (const state of playShift(world, picks).states) {
        const entry = state.log[state.log.length - 1];
        const view = observe(world, state);
        const plan = motionPlan(view, params);
        if (plan === null || entry === undefined) continue;
        const moments = momentsOf(view, entry);
        const found = {
          vip: moments.vip !== null,
          news: moments.news.length > 0,
          noticed: moments.noticed.length > 0,
          doneAll: moments.doneAll.length > 0,
          rest: plan.rest,
          filled: plan.filled !== null,
          lift: plan.walk.some((point, index) => index > 0 && point.point.x === plan.walk[index - 1]?.point.x),
          quiet: plan.filled !== null && plan.rings.length === 0,
        };
        // 少见的几样（四种强调、休息、走过电梯）照样逐项核对，要画整屏，慢；常有的方块填色和不强调的打扫只计数，
        // 上面随机的那一条每一步都核对过。
        const rare = found.vip || found.news || found.noticed || found.doneAll || found.rest || found.lift;
        if (rare) checkMotion(world, state, `${seed} ${state.minute} 分钟`);
        for (const [name, yes] of Object.entries(found)) if (yes) seen[name as keyof typeof seen]++;
      }
    }
    // 做完最后一间在随机走法里不常有，ODD_PARAMS 的楼层大，随机走做不完，只在三档上要求。
    const required = params === ODD_PARAMS ? { ...seen, doneAll: 1 } : seen;
    for (const [name, count] of Object.entries(required)) expect(count, name).toBeGreaterThan(0);
  }, TIMEOUT);
});

describe('动效：不泄露', () => {
  it.each(PARAM_SETS)(
    '%s：只差还不知道的隐藏信息、种子也不同的两个世界，前缀的每一步算出的动画逐字相同',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, prefixArb, noiseArb, (seed, picks, prefixLength, noise) => {
          const world = generate(seed, params, GENERAL_POOL);
          const { states } = playShift(world, picks, prefixLength);
          const other = hideDifferently(world, lastOf(states), noise);
          expect(other.seed).not.toBe(world.seed);
          for (const state of states) {
            const tracks = motionTracks(observe(world, state), params);
            expect(motionTracks(observe(other, state), other.params), `${state.minute} 分钟`).toEqual(tracks);
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});
