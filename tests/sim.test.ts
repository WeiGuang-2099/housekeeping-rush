/**
 * 批量模拟器（src/sim）的测试。命令行 scripts/sim.mjs 只读参数、计时和打印，不在这里测。千里眼老手本身的测试在
 * tests/clairvoyant.test.ts 和 tests/clairvoyant.property.test.ts。
 *
 * 1. 冒烟：三档各跑几个种子，六个幽灵都跑。每一局另外不经驱动函数、直接用 apply 逐步做一遍（新手、手写规则和老手每一步拿
 *    深度冻结的 observe 结果和 world.params，全知和千里眼老手拿深度冻结的 world 和 state），score 和模拟器给的完全相同；
 *    错过时限的贵宾房、未完成的房间和强制下班另按定义数一遍，老手的决定也另数一遍；今天要赶的车和界面开工时定的是同一班。
 *    报告的统计等于按口径从逐局成绩直接算出的数，报告文本里写的也是这些数；千里眼老手不比自己的基础策略差。进度回调按局数调用。
 * 2. 不选幽灵时只跑新手和全知；选的幽灵按 SIM_GHOSTS 的顺序排，每一局只有选了的幽灵；没跑老手就不定要赶的车。同样的选项
 *    跑两次，结果和报告文本完全相同；种子是 sim-0 起的一串，各档相同。
 * 3. 口径的边界（手工写的逐局成绩）：恰好在 16:00 算不晚于，恰好在车开的钟点算赶上，每一局比自己的那班；标准差是总体标准差；差距恰好是关口算过，差一点不算；
 *    全知比新手晚的局数；平均落后全知那一行；千里眼老手比基础策略晚的局数；四个指标恰好在目标的边上算达到，缺了幽灵就不写。
 * 4. 关口的总结论（手工写的逐局成绩）：三档各 1000 个种子、三档都过才算过关；有一档没过就没过关；少跑一档、种子数
 *    不是 1000、或者没跑新手或全知时不下结论，写明缺什么。
 * 5. 选项不合法时抛错。
 * 用到的数值从 params 读：16:00 是 params.shift.targetFinish，每间的罚时是 params.penalties。
 */

import { describe, expect, it } from 'vitest';
import { toClock } from '../src/engine/clock';
import { generate } from '../src/engine/generate';
import { allRooms } from '../src/engine/layout';
import { observe } from '../src/engine/observe';
import { PARAMS, type Tier } from '../src/engine/params';
import { apply, initial } from '../src/engine/rules';
import { score } from '../src/engine/score';
import type { Action, MessLevel, Score, State, World } from '../src/engine/types';
import { novice } from '../src/policies/novice';
import { oracle } from '../src/policies/oracle';
import { rulebook } from '../src/policies/rulebook';
import { veteran, veteranChoices } from '../src/policies/veteran';
import {
  BUS_PACE,
  CLAIRVOYANT_BASES,
  clairvoyant,
  DEFAULT_GHOSTS,
  formatReport,
  GATE,
  GHOST_NAMES,
  judgeGate,
  runGhost,
  runSim,
  SIM_GHOSTS,
  SIM_TIERS,
  simSeeds,
  summarize,
  TARGETS,
  TELLING_MINUTES,
  type GhostShift,
  type ShiftResult,
  type SimGhost,
  type TierResult,
} from '../src/sim';
import { todaysBus } from '../src/ui/bus';
import { FIRST_CARD } from '../src/ui/card';
import { at, deepFreeze, TIMEOUT } from './helpers/play';
import { controlledWorld, departure, hotel, stayover } from './helpers/world';

/** 冒烟测试每档跑几个种子。 */
const SEEDS = 3;

/** 不经驱动函数，直接用 apply 逐步做完一班，返回结束时的状态。 */
function playByHand(world: World, decide: (world: World, state: State) => Action): State {
  let state = initial(world);
  while (state.ended === null) state = apply(world, state, decide(world, state));
  return state;
}

/**
 * 每个幽灵各自直接做一班：新手、手写规则和老手拿深度冻结的 observe 结果和 world.params，全知和千里眼老手拿深度冻结的
 * world 和 state。
 */
const BY_HAND: Readonly<Record<SimGhost, (world: World, state: State) => Action>> = {
  novice: (world, state) => novice(deepFreeze(observe(world, state)), world.params),
  rulebook: (world, state) => rulebook(deepFreeze(observe(world, state)), world.params),
  veteran: (world, state) => veteran(deepFreeze(observe(world, state)), world.params),
  clairvoyantNovice: (world, state) => clairvoyant(novice)(deepFreeze(world), deepFreeze(state)),
  clairvoyantRulebook: (world, state) => clairvoyant(rulebook)(deepFreeze(world), deepFreeze(state)),
  oracle: (world, state) => oracle(deepFreeze(world), deepFreeze(state)),
};

/** 一局里一个幽灵的结果，没有就抛错。 */
function ghostOf(shift: ShiftResult, ghost: SimGhost): GhostShift {
  const result = shift.ghosts[ghost];
  if (result === undefined) throw new Error(`${shift.seed} 没有 ${ghost}`);
  return result;
}

/** 错过时限的贵宾房间数，按定义直接数：有贵宾时限，没做完或者晚于时限做完。 */
function lateVipsOf(world: World, final: State): number {
  return world.rooms.filter((room, index) => {
    const { doneAt } = at(final.rooms, index);
    return room.vipDeadline !== null && (doneAt === null || doneAt > room.vipDeadline);
  }).length;
}

/** 超时的催房房间数，按定义直接数：前台催过（有催房时限），没做完或者晚于时限做完。 */
function lateRushesOf(final: State): number {
  return final.rooms.filter(
    ({ rushDeadline, doneAt }) => rushDeadline !== null && (doneAt === null || doneAt > rushDeadline),
  ).length;
}

/** 老手一班的决定，按定义直接数：有两个以上候选的步数，和其中最好的比第二好的平均早 TELLING_MINUTES 分钟以上的步数。 */
function decisionsOf(world: World): GhostShift['decisions'] {
  let [total, telling] = [0, 0];
  playByHand(world, (_, state) => {
    const view = observe(world, state);
    if (view.prompts.length === 0) {
      const means = veteranChoices(view, world.params)
        .filter(({ finishes }) => finishes.length > 0)
        .map(({ finishes }) => mean(finishes));
      if (means.length > 1) {
        total += 1;
        const best = Math.min(...means);
        if (means.filter((value) => value < best + TELLING_MINUTES).length === 1) telling += 1;
      }
    }
    return veteran(view, world.params);
  });
  return { total, telling };
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** 总体标准差（除以个数）。 */
function populationSd(values: readonly number[]): number {
  const average = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
}

describe('冒烟：三档各跑几个种子，六个幽灵都跑', () => {
  // 跑一次，几个用例共用。
  const progress: [number, number][] = [];
  const results = runSim({
    tiers: SIM_TIERS,
    seeds: SEEDS,
    ghosts: SIM_GHOSTS,
    onProgress: (done, total) => progress.push([done, total]),
  });

  it('结构：按选的档排，参数就是 PARAMS 里那一档，种子是 sim-0 起的一串、各档相同；每局六个幽灵都有；每做完一局报一次进度', () => {
    expect(results.map((result) => result.tier)).toEqual([...SIM_TIERS]);
    for (const result of results) {
      expect(result.params).toBe(PARAMS[result.tier]);
      expect(result.ghosts).toEqual([...SIM_GHOSTS]);
      expect(result.shifts.map((shift) => shift.seed)).toEqual(simSeeds(SEEDS));
      for (const shift of result.shifts) expect(Object.keys(shift.ghosts)).toEqual([...SIM_GHOSTS]);
    }
    expect(simSeeds(SEEDS)).toEqual(['sim-0', 'sim-1', 'sim-2']);
    const total = SIM_TIERS.length * SEEDS;
    expect(progress).toEqual(Array.from({ length: total }, (_, index) => [index + 1, total]));
  });

  it(
    '每一局：要赶的车和界面开工时定的是同一班；直接用 apply 逐步做一遍，score 完全相同；错过时限的贵宾房、未完成的房间和强制下班按定义另数一遍，也相同',
    () => {
      for (const result of results) {
        for (const shift of result.shifts) {
          const world = generate(shift.seed, result.params);
          expect(shift.line, `${result.tier} ${shift.seed}`).toBe(
            todaysBus(observe(world, initial(world)), result.params, FIRST_CARD.pace),
          );
          for (const ghost of SIM_GHOSTS) {
            const label = `${result.tier} ${shift.seed} ${ghost}`;
            const final = playByHand(world, BY_HAND[ghost]);
            const expected = score(world, final);
            const got = ghostOf(shift, ghost);
            expect(got.score, label).toStrictEqual(expected);
            expect(got.lateVips, label).toBe(lateVipsOf(world, final));
            expect(got.lateRushes, label).toBe(lateRushesOf(final));
            expect(got.unfinishedRooms, label).toBe(expected.penalties.unfinished / world.params.penalties.unfinished);
            expect(got.events, label).toBe(final.fired.length);
            // 收工还车那一步是 17:00 以后才开始的。
            expect(got.forced, label).toBe((final.log.at(-1)?.start ?? 0) >= world.params.shift.hardStop);
            expect(got.decisions, label).toEqual(ghost === 'veteran' ? decisionsOf(world) : null);
          }
        }
      }
    },
    TIMEOUT,
  );

  it('报告的统计等于按口径从逐局成绩直接算出的数，报告文本里写的也是这些数；千里眼老手一局也不比自己的基础策略差', () => {
    const summaries = summarize(results);
    const text = formatReport(results);
    expect(summaries.map((summary) => summary.tier)).toEqual([...SIM_TIERS]);
    // 每档只跑了几个种子：不下总结论。
    expect(judgeGate(summaries)).toMatchObject({ complete: false, passed: false, missingTiers: [], unjudgedTiers: [] });
    expect(text).toContain('结论：这次不下结论');
    expect(text).toContain(`${SIM_GHOSTS.map((ghost) => GHOST_NAMES[ghost]).join('、')}各做一班`);
    results.forEach((result, index) => {
      const summary = at(summaries, index);
      const { targetFinish, hardStop } = result.params.shift;
      expect(summary.shifts).toBe(SEEDS);
      expect(summary.targetFinish).toBe(targetFinish);
      expect(summary.hardStop).toBe(hardStop);
      expect(summary.ran).toEqual([...SIM_GHOSTS]);
      const finishesOf = (ghost: SimGhost): number[] =>
        result.shifts.map((shift) => ghostOf(shift, ghost).score.equivalentFinish);
      const cells = new Map<SimGhost, string[]>();
      for (const ghost of SIM_GHOSTS) {
        const runs = result.shifts.map((shift) => ghostOf(shift, ghost));
        const finishes = finishesOf(ghost);
        const stats = summary.ghosts[ghost];
        if (stats === undefined) throw new Error(`${result.tier} 没有 ${ghost} 的统计`);
        const expected = {
          meanFinish: mean(finishes),
          sdFinish: populationSd(finishes),
          caughtShare: finishes.filter((finish, i) => finish <= (at(result.shifts, i).line ?? Number.NaN)).length / finishes.length,
          onTargetShare: finishes.filter((finish) => finish <= targetFinish).length / finishes.length,
          forcedShare: runs.filter((run) => run.forced).length / runs.length,
          lateVips: mean(runs.map((run) => run.lateVips)),
          lateRushes: mean(runs.map((run) => run.lateRushes)),
          unfinishedRooms: mean(runs.map((run) => run.unfinishedRooms)),
          walkedMinutes: mean(runs.map((run) => run.score.walkedMinutes)),
          events: mean(runs.map((run) => run.events)),
        };
        for (const [key, value] of Object.entries(expected)) {
          expect(stats[key as keyof typeof expected], `${result.tier} ${ghost} ${key}`).toBeCloseTo(value, 9);
        }
        const behind = ghost === 'oracle' ? null : mean(finishes.map((finish, i) => finish - at(finishesOf('oracle'), i)));
        if (behind === null) expect(summary.behindOracle[ghost]).toBeUndefined();
        else expect(summary.behindOracle[ghost], `${result.tier} ${ghost} 落后全知`).toBeCloseTo(behind, 9);
        cells.set(ghost, [
          `${toClock(expected.meanFinish)}（${expected.meanFinish.toFixed(1)} 分钟）`,
          `${(expected.caughtShare * 100).toFixed(1)}%`,
          `${(expected.onTargetShare * 100).toFixed(1)}%`,
          `${(expected.forcedShare * 100).toFixed(1)}%`,
          `${expected.sdFinish.toFixed(1)} 分钟`,
          `${expected.lateVips.toFixed(2)} 个`,
          `${expected.lateRushes.toFixed(2)} 间`,
          `${expected.unfinishedRooms.toFixed(2)} 间`,
          `${expected.walkedMinutes.toFixed(1)} 分钟`,
          `${expected.events.toFixed(2)} 个`,
          behind === null ? '-' : `${behind.toFixed(1)} 分钟`,
        ]);
      }
      const gaps = finishesOf('novice').map((finish, i) => finish - at(finishesOf('oracle'), i));
      expect(summary.gap).toBeCloseTo(mean(gaps), 9);
      expect(summary.passesGate).toBe(mean(gaps) >= GATE.gapMinutes);
      expect(summary.oracleWorse).toBe(gaps.filter((gap) => gap < 0).length);
      // 千里眼老手照策略改进的道理不比自己的基础策略差：一局也没有。
      expect(summary.clairvoyantWorse).toEqual({ clairvoyantNovice: 0, clairvoyantRulebook: 0 });
      for (const [ghost, base] of Object.entries(CLAIRVOYANT_BASES)) {
        const own = finishesOf(ghost as SimGhost);
        finishesOf(base).forEach((finish, i) => expect(at(own, i), `${result.tier} ${ghost}`).toBeLessThanOrEqual(finish));
      }

      // 老手的指标：基础深度，和全部局的决定合起来算的含金量。
      expect(summary.depth).toBeCloseTo(mean(finishesOf('novice').map((finish, i) => finish - at(finishesOf('veteran'), i))), 9);
      const decided = result.shifts.map((shift) => ghostOf(shift, 'veteran').decisions ?? { total: 0, telling: 0 });
      const [total, telling] = [mean(decided.map((d) => d.total)), mean(decided.map((d) => d.telling))];
      expect(summary.tellingShare).toBeCloseTo(telling / total, 9);
      expect(total).toBeGreaterThan(10);

      // 这一档的表格：每一行的六格，按 SIM_GHOSTS 的顺序。
      const labels = [
        '平均等效下班时间',
        '赶上今天那班车的比例',
        `不晚于 ${toClock(targetFinish)} 的比例`,
        `被 ${toClock(hardStop)} 强制下班的比例`,
        '标准差（运气幅度）',
        '每班错过的贵宾时限',
        '每班超时的催房',
        '每班未完成的房间',
        '每班步行',
        '每班发生的事件',
        '平均落后全知',
      ];
      labels.forEach((label, row) => {
        const line = `| ${label} | ${SIM_GHOSTS.map((ghost) => at(cells.get(ghost) ?? [], row)).join(' | ')} |`;
        expect(text, `${result.tier} ${label}`).toContain(line);
      });
      expect(text).toContain(`新手平均落后全知 ${mean(gaps).toFixed(1)} 分钟，关口 ${GATE.gapMinutes} 分钟`);
    });
    expect(text).toContain('千里眼老手不如自己的基础策略的局数：千里眼（新手）0 局，千里眼（手写规则）0 局。');
  });

  it(
    '错过时限的贵宾房和未完成的房间（冒烟的几局里没有未完成的房间，所以另用受控世界）：15 间都是灾难档的退房房，' +
      '两间贵宾房的时限早到谁也赶不上，每个幽灵都既有错过的时限、又有做不完的房间，都是 17:00 强制下班；runGhost 数出来的和按定义数的相同',
    () => {
      const params = PARAMS.standard;
      // 打扫一间要 30 × 1.6 = 48 分钟，打电话标记已退至少 3 分钟：时限 41 谁也赶不上；15 间要 720 分钟，17:00 前做不完。
      const deadline = params.callMinutes + params.rooms.departure.baseMinutes * params.messMultiplier.disaster - 10;
      const ids = allRooms(params);
      const vips = new Set(ids.slice(0, 2));
      const world = controlledWorld(
        Object.fromEntries(
          ids.map((id) => [id, departure({ mess: 'disaster', vipDeadline: vips.has(id) ? deadline : null })]),
        ),
        { params },
      );
      for (const ghost of SIM_GHOSTS) {
        const result = runGhost(world, ghost);
        const final = playByHand(world, BY_HAND[ghost]);
        expect(result.score, ghost).toStrictEqual(score(world, final));
        expect(result.lateVips, ghost).toBe(lateVipsOf(world, final));
        expect(result.lateRushes, ghost).toBe(0);
        expect(result.events, ghost).toBe(0);
        // 都是退房房：没做完就算未完成。
        expect(result.unfinishedRooms, ghost).toBe(final.rooms.filter((room) => room.doneAt === null).length);
        expect(result.lateVips, ghost).toBe(vips.size);
        expect(result.unfinishedRooms, ghost).toBeGreaterThan(0);
        expect(result.forced, ghost).toBe(true);
      }
    },
    TIMEOUT,
  );

  it('强制下班看的是几点动身去还车：16:54 动身、正好 17:00 还完的不算，17:00 整才动身的算', () => {
    /** 只有 1201 一间续住房（门位 1，走 1 分钟），客人 leaves 才出门：全知掐着那一刻到门口，做完走回去还车（5 分钟）。 */
    const run = (leaves: number, mess: MessLevel): { finishMinute: number; forced: boolean } => {
      const setup = stayover({ clue: 'longStay', mess, availableFrom: leaves });
      const { score: result, forced } = runGhost(controlledWorld({ 1201: setup }, { params: hotel([1201]) }), 'oracle');
      return { finishMinute: result.finishMinute, forced };
    };
    // 16:30（480）进门，灾难 24 分钟，16:54（504）做完就动身。
    expect(run(480, 'disaster')).toEqual({ finishMinute: 510, forced: false });
    // 16:45（495）进门，普通 15 分钟，17:00（510）整做完再动身。
    expect(run(495, 'normal')).toEqual({ finishMinute: 516, forced: true });
  });

  it(
    '同样的选项跑两次，结果和报告文本完全相同',
    () => {
      const again = runSim({ tiers: SIM_TIERS, seeds: SEEDS, ghosts: SIM_GHOSTS });
      expect(again).toStrictEqual(results);
      expect(formatReport(again)).toBe(formatReport(results));
    },
    TIMEOUT,
  );
});

describe('选哪几个幽灵', () => {
  it('不选时只跑新手和全知；结果、每一局和报告的列都只有这两个；没跑老手，不定要赶的车，报告里也没有那一行和它的口径', () => {
    expect(DEFAULT_GHOSTS).toEqual(['novice', 'oracle']);
    const results = runSim({ tiers: ['standard'], seeds: 2 });
    for (const result of results) {
      expect(result.ghosts).toEqual(['novice', 'oracle']);
      for (const shift of result.shifts) {
        expect(Object.keys(shift.ghosts)).toEqual(['novice', 'oracle']);
        expect(shift.line).toBeNull();
      }
    }
    const text = formatReport(results);
    expect(text).toContain('| 指标 | 新手 | 全知 |');
    expect(text).toContain('新手、全知各做一班');
    expect(text).toContain('| 平均落后全知 | ');
    expect(text).toContain('- 新手落后全知：');
    expect(text).toContain('- 全知不如新手的局数：');
    expect(text).not.toContain('千里眼');
    expect(text).not.toContain('手写规则');
    expect(text).not.toContain('那班车');
    expect(text).toContain('| 不晚于 16:00 的比例 | ');
    expect(text).toContain('| 被 17:00 强制下班的比例 | ');
  });

  it('定要赶的车用的松紧，就是玩家第一张考勤卡的（src/ui/card.ts）', () => {
    expect(BUS_PACE).toBe(FIRST_CARD.pace);
  });

  it('选的幽灵按 SIM_GHOSTS 的顺序排，和写的顺序无关；结果和按顺序选的完全相同', () => {
    const shuffled = runSim({ tiers: ['tight'], seeds: 1, ghosts: ['oracle', 'rulebook', 'novice'] });
    const ordered = runSim({ tiers: ['tight'], seeds: 1, ghosts: ['novice', 'rulebook', 'oracle'] });
    expect(shuffled.map((result) => result.ghosts)).toEqual([['novice', 'rulebook', 'oracle']]);
    expect(shuffled).toStrictEqual(ordered);
    expect(formatReport(shuffled)).toContain('| 指标 | 新手 | 手写规则 | 全知 |');
  });

  it('只跑一个幽灵、没有全知：没有平均落后全知那一行，这一档不判关口，总结论写没跑新手或全知', () => {
    const results = runSim({ tiers: SIM_TIERS, seeds: 1, ghosts: ['rulebook'] });
    const summaries = summarize(results);
    for (const summary of summaries) {
      expect(summary.behindOracle).toEqual({});
      expect([summary.gap, summary.passesGate, summary.oracleWorse]).toEqual([null, false, null]);
      expect(summary.clairvoyantWorse).toEqual({});
    }
    expect(judgeGate(summaries)).toEqual({
      complete: false,
      passed: false,
      failedTiers: [],
      missingTiers: [],
      unjudgedTiers: [...SIM_TIERS],
    });
    const text = formatReport(results);
    expect(text).toContain('| 指标 | 手写规则 |');
    expect(text).not.toContain('平均落后全知 |');
    // 口径一节只写印出来了的：没有新手落后全知、平均落后全知和全知不如新手的局数。
    expect(text).not.toContain('- 新手落后全知');
    expect(text).not.toContain('- 平均落后全知');
    expect(text).not.toContain('全知不如新手的局数');
    expect(text).toContain('没跑新手或全知，这一档不判关口。');
    expect(text).toContain('各档：标准档没判；紧档没判；周末档没判。');
    expect(text).toContain('结论：这次不下结论。关口要三档各跑 1000 个种子、比新手和全知，这次每档跑了 1 个种子，没跑新手或全知。');
    expect(text).not.toContain('只作参考');
  });
});

/** 手工写的成绩：只有等效下班时间和步行分钟有意义，没有罚时。 */
function fakeScore(equivalentFinish: number, walkedMinutes = 0): Score {
  return {
    finishMinute: equivalentFinish,
    penalties: { vipLate: 0, rushLate: 0, unfinished: 0 },
    equivalentFinish,
    roomsDone: 0,
    walkedMinutes,
    violation: false,
    failed: false,
  };
}

function fakeGhost(equivalentFinish: number, lateVips = 0, unfinishedRooms = 0): GhostShift {
  return {
    score: fakeScore(equivalentFinish),
    lateVips,
    lateRushes: 0,
    unfinishedRooms,
    events: 0,
    forced: false,
    decisions: null,
  };
}

/** 手工写的一档：每一项是 [新手的等效下班时间, 全知的等效下班时间]。 */
function fakeTier(tier: Tier, finishes: readonly (readonly [number, number])[]): TierResult {
  const shifts = finishes.map(
    ([noviceFinish, oracleFinish], index): ShiftResult => ({
      seed: `sim-${index}`,
      line: null,
      ghosts: { novice: fakeGhost(noviceFinish), oracle: fakeGhost(oracleFinish) },
    }),
  );
  return { tier, params: PARAMS[tier], ghosts: ['novice', 'oracle'], shifts };
}

/** 手工写的一档，幽灵随意：每一局是各个幽灵的等效下班时间。 */
function fakeTierOf(tier: Tier, ghosts: readonly SimGhost[], finishes: readonly (readonly number[])[]): TierResult {
  const shifts = finishes.map(
    (row, index): ShiftResult => ({
      seed: `sim-${index}`,
      line: null,
      ghosts: Object.fromEntries(ghosts.map((ghost, i) => [ghost, fakeGhost(at(row, i))])),
    }),
  );
  return { tier, params: PARAMS[tier], ghosts, shifts };
}

describe('口径的边界', () => {
  const target = PARAMS.standard.shift.targetFinish;

  it('恰好在 16:00 算不晚于，晚 1 分钟不算；标准差除以局数（总体标准差）', () => {
    // 新手：target - 10、target + 10，平均 target，总体标准差 10（除以局数减 1 会是 14.1）。
    // 全知：target、target + 1，恰好 target 的那一局算。
    const [summary] = summarize([
      fakeTier('standard', [
        [target - 10, target],
        [target + 10, target + 1],
      ]),
    ]);
    if (summary === undefined) throw new Error('没有统计');
    expect(summary.ghosts.novice?.meanFinish).toBe(target);
    expect(summary.ghosts.novice?.sdFinish).toBe(10);
    expect(summary.ghosts.novice?.onTargetShare).toBe(0.5);
    expect(summary.ghosts.oracle?.onTargetShare).toBe(0.5);
  });

  it('赶上今天那班车：每一局比自己的那班，恰好那个钟点算，晚 1 分钟不算；强制下班的另数一行；有一局没定车就不写赶上的比例', () => {
    /** 三局，各赶各的车，都不是 16:00：老手三局的下班时间，和强制下班了的是哪几局。 */
    const tierWith = (lines: readonly (number | null)[], finishes: readonly number[], forced: readonly number[]): TierResult => ({
      tier: 'standard',
      params: PARAMS.standard,
      ghosts: ['veteran'],
      shifts: finishes.map(
        (finish, index): ShiftResult => ({
          seed: `sim-${index}`,
          line: at(lines, index),
          ghosts: { veteran: { ...fakeGhost(finish), forced: forced.includes(index) } },
        }),
      ),
    });
    // 赶 430 的恰好 430，赶 470 的 471（晚 1 分钟），赶 490 的 485：赶上两局。三局里只有第一局不晚于 16:00（450）。
    const result = tierWith([430, 470, 490], [430, 471, 485], [2]);
    const [summary] = summarize([result]);
    expect(summary?.ghosts.veteran?.caughtShare).toBe(2 / 3);
    expect(summary?.ghosts.veteran?.onTargetShare).toBe(1 / 3);
    expect(summary?.ghosts.veteran?.forcedShare).toBe(1 / 3);
    const text = formatReport([result]);
    expect(text).toContain('| 赶上今天那班车的比例 | 66.7% |\n| 不晚于 16:00 的比例 | 33.3% |\n| 被 17:00 强制下班的比例 | 33.3% |');
    expect(text).toContain('照手写规则各做到下班，至少 40% 赶得上的最早一班');
    const partly = tierWith([430, null, 490], [430, 471, 485], []);
    expect(summarize([partly])[0]?.ghosts.veteran).toMatchObject({ caughtShare: null, onTargetShare: 1 / 3, forcedShare: 0 });
    expect(formatReport([partly])).not.toContain('赶上今天那班车的比例 |');
  });

  it('差距恰好是关口算过，差半分钟不算；全知比新手晚的局数单独列出，一样的不算', () => {
    // 三局的差距是 3 × 关口 + 5、-5（这一局全知比新手晚）和 0（一样），平均恰好是关口。
    const exact = summarize([
      fakeTier('tight', [
        [target + 3 * GATE.gapMinutes + 5, target],
        [target, target + 5],
        [target, target],
      ]),
    ]);
    expect(exact.map((summary) => [summary.gap, summary.passesGate, summary.oracleWorse])).toEqual([[GATE.gapMinutes, true, 1]]);
    const short = [fakeTier('tight', [[target + GATE.gapMinutes - 0.5, target]])];
    expect(summarize(short).map((summary) => [summary.gap, summary.passesGate, summary.oracleWorse])).toEqual([
      [GATE.gapMinutes - 0.5, false, 0],
    ]);
    const text = formatReport(short);
    expect(text).toContain(`关口 ${GATE.gapMinutes} 分钟：没过`);
    expect(text).toContain('没过的档：紧档');
  });

  it('平均落后全知：每一局减全知再平均，可以是负数；全知那一格写 -', () => {
    // 手写规则两局：比全知晚 12、早 4，平均 4；千里眼（手写规则）两局：晚 2、一样，平均 1。
    const tier = fakeTierOf(
      'standard',
      ['rulebook', 'clairvoyantRulebook', 'oracle'],
      [
        [target + 12, target + 2, target],
        [target + 6, target + 10, target + 10],
      ],
    );
    const [summary] = summarize([tier]);
    if (summary === undefined) throw new Error('没有统计');
    expect(summary.behindOracle).toEqual({ rulebook: 4, clairvoyantRulebook: 1 });
    const text = formatReport([tier]);
    expect(text).toContain('| 平均落后全知 | 4.0 分钟 | 1.0 分钟 | - |');
    // 没跑新手：口径写的是平均落后全知，不写新手落后全知和全知不如新手的局数。
    expect(text).toContain('- 平均落后全知：每一局这个幽灵减全知的等效下班时间，取平均。');
    expect(text).not.toContain('- 新手落后全知');
    expect(text).not.toContain('全知不如新手的局数');
  });

  it('跑了更多幽灵时，全知不如新手的局数只数新手：千里眼老手比全知早的那一局不算', () => {
    // 第一局千里眼（手写规则）比全知早 5 分钟；新手两局都比全知晚。
    const tier = fakeTierOf(
      'standard',
      ['novice', 'clairvoyantRulebook', 'oracle'],
      [
        [target + 10, target - 5, target],
        [target + 3, target + 1, target],
      ],
    );
    const [summary] = summarize([tier]);
    expect(summary?.oracleWorse).toBe(0);
    expect(summary?.behindOracle).toEqual({ novice: 6.5, clairvoyantRulebook: -2 });
    expect(formatReport([tier])).toContain('全知不如新手的局数：0。');
  });

  it('千里眼老手比自己的基础策略晚的局数：两个都跑了才数，一样的不算；报告里列出来', () => {
    // 第一局千里眼（新手）比新手晚 1 分钟，第二局一样，第三局早。
    const both = fakeTierOf(
      'weekend',
      ['novice', 'clairvoyantNovice', 'oracle'],
      [
        [target, target + 1, target],
        [target + 5, target + 5, target],
        [target + 9, target + 3, target],
      ],
    );
    const [summary] = summarize([both]);
    expect(summary?.clairvoyantWorse).toEqual({ clairvoyantNovice: 1 });
    expect(formatReport([both])).toContain('千里眼老手不如自己的基础策略的局数：千里眼（新手）1 局。');
    expect(formatReport([both])).toContain('不如自己的基础策略的局数照道理应该是 0。');
    // 没跑基础策略：不数，也不写那一行，口径里也不写那一句。
    const alone = fakeTierOf('weekend', ['clairvoyantRulebook', 'oracle'], [[target + 1, target]]);
    expect(summarize([alone])[0]?.clairvoyantWorse).toEqual({});
    expect(formatReport([alone])).not.toContain('不如自己的基础策略的局数');
    expect(formatReport([alone])).toContain('约等于算力的价格。');
  });

  it('四个指标：恰好在目标的边上算达到，差一点就没达到；没跑老手一项也不写，缺了新手或全知就不写用到它的那一项', () => {
    /** 十局都赶 16:20 的车（比 16:00 晚一班）。 */
    const bus = target + 20;
    /** 有 onTime 局老手恰好赶上，别的晚 1 分钟；新手比老手晚 depth 分钟，全知早 behind 分钟；决定共 30 个，有含金量的 telling 个。 */
    const tierWith = (onTime: number, depth: number, behind: number, telling: number, ran: readonly SimGhost[]): TierResult => ({
      tier: 'standard',
      params: PARAMS.standard,
      ghosts: ran,
      shifts: Array.from({ length: 10 }, (_, index): ShiftResult => {
        const finish = index < onTime ? bus : bus + 1;
        const all: Partial<Record<SimGhost, GhostShift>> = {
          novice: fakeGhost(finish + depth),
          veteran: { ...fakeGhost(finish), decisions: index === 0 ? { total: 21, telling } : { total: 1, telling: 0 } },
          oracle: fakeGhost(finish - behind),
        };
        return { seed: `sim-${index}`, line: bus, ghosts: Object.fromEntries(ran.map((ghost) => [ghost, all[ghost]])) };
      }),
    });
    const everyone: readonly SimGhost[] = ['novice', 'veteran', 'oracle'];
    const goals = (result: TierResult): string[] =>
      formatReport([result])
        .split('\n')
        .filter((line) => /^- (完成度|基础深度|不知情的代价|决策含金量)：/.test(line));
    expect([TARGETS.caught, TARGETS.depth.from, TARGETS.notKnowing, TARGETS.telling.from]).toEqual([
      { from: 0.7, to: 0.9 },
      25,
      { from: 8, to: 20 },
      1 / 3,
    ]);
    expect(goals(tierWith(7, 25, 8, 10, everyone))).toEqual([
      '- 完成度：70.0%，目标 70.0% 到 90.0%，达到。',
      '- 基础深度：25.0 分钟，目标至少 25.0 分钟，达到。',
      '- 不知情的代价：8.0 分钟，目标 8.0 到 20.0 分钟，达到。',
      '- 决策含金量：33.3%，目标至少 33.3%，达到。',
    ]);
    expect(goals(tierWith(9, 25, 20, 10, everyone)).filter((line) => line.endsWith('，达到。'))).toHaveLength(4);
    expect(goals(tierWith(10, 24, 21, 9, everyone)).filter((line) => line.endsWith('没达到。'))).toHaveLength(4);
    expect(goals(tierWith(6, 24, 7, 9, everyone)).filter((line) => line.endsWith('没达到。'))).toHaveLength(4);
    expect(goals(tierWith(7, 25, 8, 10, ['novice', 'oracle']))).toEqual([]);
    expect(goals(tierWith(7, 25, 8, 10, ['veteran'])).map((line) => line.slice(2, 5))).toEqual(['完成度', '决策含']);
  });

  it('有一档一局都没有时抛错；有一局缺了跑了的幽灵的结果时抛错', () => {
    expect(() => summarize([fakeTier('standard', [])])).toThrow('一局都没有');
    const broken: TierResult = { ...fakeTier('standard', [[target, target]]), ghosts: ['novice', 'rulebook', 'oracle'] };
    expect(() => summarize([broken])).toThrow('sim-0 没有 rulebook 的结果');
  });
});

describe(`关口的总结论：三档各跑 ${GATE.seeds} 个种子，每一档都过才算过关`, () => {
  const target = PARAMS.standard.shift.targetFinish;
  /** 手工写的一档：count 局，每局新手比全知晚 gap 分钟。 */
  const tierOf = (tier: Tier, count: number, gap: number): TierResult =>
    fakeTier(
      tier,
      Array.from({ length: count }, () => [target + gap, target] as const),
    );
  const passing = GATE.gapMinutes + 30;
  const failing = GATE.gapMinutes - 1;
  const UNDECIDED = '结论：这次不下结论';

  it(`三档都是 ${GATE.seeds} 个种子、都过：过关，不注明只作参考`, () => {
    const results = GATE.tiers.map((tier) => tierOf(tier, GATE.seeds, passing));
    expect(GATE.tiers).toEqual(['standard', 'tight', 'weekend']);
    expect(judgeGate(summarize(results))).toEqual({
      complete: true,
      passed: true,
      failedTiers: [],
      missingTiers: [],
      unjudgedTiers: [],
    });
    const text = formatReport(results);
    expect(text).toContain('结论：过关，三档都过了。');
    expect(text).toContain(`每档 ${GATE.seeds} 个种子（sim-0 到 sim-${GATE.seeds - 1}`);
    expect(text).not.toContain('只作参考');
  });

  it(`三档都是 ${GATE.seeds} 个种子、有一档差 1 分钟：没过关，列出没过的档`, () => {
    const results = GATE.tiers.map((tier) => tierOf(tier, GATE.seeds, tier === 'weekend' ? failing : passing));
    expect(judgeGate(summarize(results))).toEqual({
      complete: true,
      passed: false,
      failedTiers: ['weekend'],
      missingTiers: [],
      unjudgedTiers: [],
    });
    const text = formatReport(results);
    expect(text).toContain('结论：没过关，没过的档：周末档。');
    expect(text).not.toContain('只作参考');
  });

  it(`只跑了两档（各 ${GATE.seeds} 个种子、都过）：不下结论，写明没跑哪一档，只作参考`, () => {
    const results = [tierOf('standard', GATE.seeds, passing), tierOf('tight', GATE.seeds, passing)];
    expect(judgeGate(summarize(results))).toEqual({
      complete: false,
      passed: false,
      failedTiers: [],
      missingTiers: ['weekend'],
      unjudgedTiers: [],
    });
    const text = formatReport(results);
    expect(text).toContain(UNDECIDED);
    expect(text).toContain('这次没跑周末档。按这次的数，判了的档都过了，只作参考。');
  });

  it(`三档都跑了、种子不是 ${GATE.seeds} 个：不下结论，写明种子数；有一档没过时按这次的数列出它`, () => {
    const results = GATE.tiers.map((tier) => tierOf(tier, 2, tier === 'tight' ? failing : passing));
    expect(judgeGate(summarize(results))).toEqual({
      complete: false,
      passed: false,
      failedTiers: ['tight'],
      missingTiers: [],
      unjudgedTiers: [],
    });
    const text = formatReport(results);
    expect(text).toContain(UNDECIDED);
    expect(text).toContain('这次每档跑了 2 个种子。按这次的数，没过的档：紧档，只作参考。');
  });

  it(`三档各 ${GATE.seeds} 个种子、都过，可是有一档没跑全知：不下结论，写明没跑新手或全知，按判了的档说一句`, () => {
    const results = GATE.tiers.map((tier) =>
      tier === 'tight'
        ? fakeTierOf(tier, ['novice', 'rulebook'], Array.from({ length: GATE.seeds }, () => [target, target]))
        : tierOf(tier, GATE.seeds, passing),
    );
    expect(judgeGate(summarize(results))).toEqual({
      complete: false,
      passed: false,
      failedTiers: [],
      missingTiers: [],
      unjudgedTiers: ['tight'],
    });
    const text = formatReport(results);
    expect(text).toContain('各档：标准档 60.0 分钟，过；紧档没判；周末档 60.0 分钟，过。');
    expect(text).toContain('这次没跑新手或全知。按这次的数，判了的档都过了，只作参考。');
  });
});

describe('选项不合法时抛错', () => {
  it('种子数不是正整数', () => {
    for (const seeds of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => runSim({ tiers: ['standard'], seeds }), String(seeds)).toThrow('种子数要是正整数');
    }
  });

  it('没有选档、档不认识、档重复', () => {
    expect(() => runSim({ tiers: [], seeds: 1 })).toThrow('至少要选一档');
    expect(() => runSim({ tiers: ['monday' as Tier], seeds: 1 })).toThrow('没有 monday 这一档');
    expect(() => runSim({ tiers: ['tight', 'tight'], seeds: 1 })).toThrow('档重复了');
  });

  it('幽灵是空的、不认识、重复', () => {
    expect(() => runSim({ tiers: ['standard'], seeds: 1, ghosts: [] })).toThrow('至少要选一个幽灵');
    expect(() => runSim({ tiers: ['standard'], seeds: 1, ghosts: ['butler' as SimGhost] })).toThrow(
      '没有 butler 这个幽灵',
    );
    expect(() => runSim({ tiers: ['standard'], seeds: 1, ghosts: ['novice', 'oracle', 'novice'] })).toThrow(
      '幽灵重复了',
    );
  });
});
