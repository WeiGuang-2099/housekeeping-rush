/**
 * 动效的时间表和关键帧（src/ui/motion.ts）的性质测试。三档和 ODD_PARAMS 都跑；世界和 App 开的班一样带通用内容包生成
 * （GENERAL_POOL），每间房都有描述，开门看到那一句一定画得出来。今天要赶的车随机取一班，有早有晚，含 17:00 以后的（轴延到它）。
 *
 * 1. 什么时候放：随机合法序列里相邻两个状态，后一个的 View 和前一个的最后一条日志交给 stepAfter，给的正好是新的那一条；
 *    和自己的最后一条比是 null。
 * 2. 到 4. 时间表、强调、关键帧和选择器照最后一条日志直接核对，核对的函数在 tests/helpers/motionCheck.tsx（checkMotion，
 *    tests/ui-events.property.test.tsx 在带事件的世界上也用它）：时间表的先后和上下限，圆点沿走廊或电梯一步一步走，指针的
 *    起点、到门口和做完照日志和轴算、最后一帧就是画出来的位置，方块填色只在打扫做完时，结果句和动作栏画出来的 data-result
 *    正好一样、各在它那件事发生的时刻，强调一下只在四种事实成立时，关键帧的 offset、fill、延迟和时长，选择器在画出来的
 *    主界面里找得到；赶车的那一条只有变了的才动，从原来的位置动起；去打扫的每一步照慢慢开的门那样分两段放，合起来是整段。
 *    每个状态都查，赶车那一条的把握是编的；另外画 App 会画的整屏，把握和定成败的门都真的抽样算（checkWholeScreen），抽的场景少一些
 *    （tests/helpers/screen.tsx 的 fewScenarios）。
 * 5. 不泄露：随机前缀结束后用 tests/helpers/hidden.ts 的 hideDifferently 造第二个世界（只改玩家到那时还不知道的隐藏信息，
 *    种子也换掉），前缀的每一步两个世界算出的动画逐字相同，慢慢开的门的两段也是；最后一步连赶车的那一条一起（两个世界各自
 *    照自己的 View 抽样）。
 * 6. 自检：固定种子的样本（fc.sample）里四种强调和休息、方块填色、圆点走过电梯都出现过，赶车的那一条挪、落、淡入和一样都不动都
 *    出现过；新手和手写规则的班次里碰得到定成败的门，那一步的整屏也核对。上面的核对没有空过。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GENERAL_POOL } from '../src/content';
import { generate, observe, PARAMS, type Params } from '../src/engine';
import { novice } from '../src/policies/novice';
import { busBar } from '../src/ui/bus';
import { atDoor, doorOf } from '../src/ui/door';
import { afterDoorTracks, motionPlan, motionTracks, stepAfter, toDoorTracks } from '../src/ui/motion';
import { doorTime } from './helpers/events';
import { hideDifferently } from './helpers/hidden';
import { checkMotion, checkWholeScreen, madeUpBars, momentsOf } from './helpers/motionCheck';
import { ODD_PARAMS } from './helpers/params';
import { at, lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIMEOUT, TIERS } from './helpers/play';
import { fewScenarios, lineArb, stepAt } from './helpers/screen';

/** 每一步都要画、都要按选择器找元素，比引擎的性质测试慢得多，班次数少一些；画整屏的再少一些。 */
const UI_RUNS = Math.max(1, Math.floor(RUNS / 8));
const SCREEN_RUNS = Math.max(1, Math.floor(RUNS / 20));
const prefixArb = fc.nat({ max: 60 });
const noiseArb = fc.array(fc.nat(), { minLength: 1, maxLength: 64 });
/** 编赶车那一条用的数（tests/helpers/motionCheck.tsx 的 madeUpBars），一步取一个。 */
const barNoiseArb = fc.array(fc.nat({ max: 11 }), { minLength: 1, maxLength: 16 });
/** 自检用的固定种子（fc.sample 的 seed）和样本数。 */
const SAMPLE_SEED = 20261215;
const SAMPLE_RUNS = 40;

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
          const before = at(states, index - 1);
          const view = observe(world, at(states, index));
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
    '%s：随机合法序列的每个状态，时间表照日志核对得上，强调只在四种事实成立时，赶车的那一条只动变了的，选择器在画出来的几块里找得到',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, lineArb, barNoiseArb, (seed, picks, line, barNoise) => {
          const world = generate(seed, params, GENERAL_POOL);
          const { states } = playShift(world, picks);
          for (const [index, state] of states.entries()) {
            checkMotion(stepAt(world, states, index, line), barNoise, `${seed} ${state.minute} 分钟`);
          }
        }),
        { numRuns: UI_RUNS },
      );
    },
    TIMEOUT,
  );

  it.each(PARAM_SETS)(
    '%s：每一步画 App 会画的整屏，把握和定成败的门真的抽样算，同样核对得上',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, lineArb, (seed, picks, line) => {
          const world = generate(seed, fewScenarios(params), GENERAL_POOL);
          const { states } = playShift(world, picks);
          for (const index of states.keys()) checkWholeScreen(stepAt(world, states, index, line), `${seed} 第 ${index} 步`);
        }),
        { numRuns: SCREEN_RUNS },
      );
    },
    TIMEOUT,
  );

  it.each(PARAM_SETS)(
    '%s：自检，固定种子的样本里四种强调、休息、方块填色和走过电梯都出现过，赶车的那一条挪、落、淡入和都不动也出现过，这些步也照样核对',
    (_name, params) => {
      const seen = {
        vip: 0,
        news: 0,
        noticed: 0,
        doneAll: 0,
        rest: 0,
        filled: 0,
        lift: 0,
        quiet: 0,
        gapMoves: 0,
        numberDrops: 0,
        oddsOnly: 0,
        barStill: 0,
      };
      const samples = fc.sample(fc.tuple(seedArb, picksArb, lineArb, barNoiseArb), { numRuns: SAMPLE_RUNS, seed: SAMPLE_SEED });
      for (const [seed, picks, line, barNoise] of samples) {
        const world = generate(seed, params, GENERAL_POOL);
        const { states } = playShift(world, picks);
        const bars = madeUpBars(params, line, barNoise);
        for (const [index, state] of states.entries()) {
          if (index === 0) continue;
          const view = observe(world, state);
          const entry = view.log[view.log.length - 1];
          const plan = motionPlan(view, params, line, { from: bars(observe(world, at(states, index - 1))), to: bars(view) });
          if (plan === null || entry === undefined) continue;
          const moments = momentsOf(view, entry);
          const { gap, slack, odds } = plan.bar;
          const found = {
            vip: moments.vip !== null,
            news: moments.news.length > 0,
            noticed: moments.noticed.length > 0,
            doneAll: moments.doneAll.length > 0,
            rest: plan.rest,
            filled: plan.filled !== null,
            lift: plan.walk.some((point, step) => step > 0 && point.point.x === plan.walk[step - 1]?.point.x),
            quiet: plan.filled !== null && plan.rings.length === 0,
            gapMoves: gap !== null,
            numberDrops: slack,
            oddsOnly: odds && !slack,
            barStill: view.ended === null && gap === null && !slack && !odds,
          };
          // 少见的几样照样逐项核对，要画出来，慢；常有的几样只计数，上面随机的那一条每一步都核对过。
          if (found.vip || found.noticed || found.doneAll) checkMotion(stepAt(world, states, index, line), barNoise, `${seed} ${state.minute} 分钟`);
          for (const [name, yes] of Object.entries(found)) if (yes) seen[name as keyof typeof seen]++;
        }
      }
      // 做完最后一间在随机走法里不常有，ODD_PARAMS 的楼层大，随机走做不完，只在三档上要求。
      const required = params === ODD_PARAMS ? { ...seen, doneAll: 1 } : seen;
      for (const [name, count] of Object.entries(required)) expect(count, name).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  it(
    '自检：新手的班次里碰得到定成败的门，那一步的整屏也核对得上（动作栏最后多一句，动效不管它）',
    () => {
      let doors = 0;
      const { standard } = PARAMS;
      for (let index = 0; doors < 2; index++) {
        if (index >= 12) throw new Error('十二班里定成败的门不到两扇');
        const world = generate(`door-${index}`, standard, GENERAL_POOL);
        const { states } = playShift(world, [0], Number.POSITIVE_INFINITY, policyChooser(novice));
        for (const [step, state] of states.entries()) {
          if (step === 0 || state.ended !== null || doors >= 2) continue;
          if (doorOf(observe(world, at(states, step - 1)), observe(world, state), standard, 450) === null) continue;
          doors++;
          checkWholeScreen(stepAt(world, states, step, 450), `door-${index} 第 ${step} 步`);
        }
      }
      expect(doors).toBe(2);
    },
    TIMEOUT,
  );
});

describe('动效：不泄露', () => {
  it.each(PARAM_SETS)(
    '%s：只差还不知道的隐藏信息、种子也不同的两个世界，前缀的每一步算出的动画逐字相同，慢慢开的门分的两段也是',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, prefixArb, noiseArb, lineArb, (seed, picks, prefixLength, noise, line) => {
          const world = generate(seed, params, GENERAL_POOL);
          const { states } = playShift(world, picks, prefixLength);
          const other = hideDifferently(world, lastOf(states), noise);
          expect(other.seed).not.toBe(world.seed);
          for (const [index, state] of states.entries()) {
            const [mine, theirs] = [world, other].map((one) => {
              const view = observe(one, state);
              const entry = view.log[view.log.length - 1];
              const before = index === 0 ? null : observe(one, at(states, index - 1));
              if (before === null || entry?.action.type !== 'service') return motionTracks(view, one.params, line);
              const door = { room: entry.action.room, kind: 'departure', clue: 'oneNight', arrive: doorTime(entry), marks: [], found: 0 } as const;
              return [
                motionTracks(view, one.params, line),
                toDoorTracks(view, atDoor(before, view, door), one.params, line),
                afterDoorTracks(view, one.params, line),
              ];
            });
            expect(theirs, `${state.minute} 分钟`).toEqual(mine);
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );

  it.each(PARAM_SETS)(
    '%s：连赶车的那一条一起：两个世界各自照自己的 View 抽样，最后一步的动画还是逐字相同',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, fc.integer({ min: 1, max: 60 }), noiseArb, lineArb, (seed, picks, prefixLength, noise, line) => {
          const world = generate(seed, fewScenarios(params), GENERAL_POOL);
          const { states } = playShift(world, picks, prefixLength);
          const other = hideDifferently(world, lastOf(states), noise);
          const [mine, theirs] = [world, other].map((one) => {
            const before = observe(one, at(states, states.length - 2));
            const view = observe(one, lastOf(states));
            return motionTracks(view, one.params, line, { from: busBar(before, one.params, line), to: busBar(view, one.params, line) });
          });
          expect(theirs).toEqual(mine);
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});
