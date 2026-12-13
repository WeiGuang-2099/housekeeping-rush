/**
 * "今天不会摘牌了"（src/ui/rooms.ts 的 hungForGood、splitHung）的性质测试，三档和 ODD_PARAMS。单元测试见 ui-rooms.test.ts。
 *
 * 轨迹有两种（同 tests/ui-route.property.test.ts）：随机合法序列做到结束；先随机走几步，再交给新手做到收工。
 * 新手收工前还有不知道摘牌的请勿打扰房就先打一次电话，常在 14:00 以后，正好走到"今天不会摘牌了"。
 * 每个状态上只用 View 和 params 推出每间房的已知信息，再对照真相：
 *
 * 1. 一致：还不知道摘牌的请勿打扰房，已知信息正好是一条"还说不准"（stillHung）或者一条"今天不会摘牌了"（hungForGood），
 *    分法和 splitHung 相同，确认时刻就是 recall 的 confirmedAt。
 * 2. 说今天不会摘牌了的，真相里这间房整班不摘牌（dndLiftsAt 为 null）：界面替玩家下的结论不会错。
 * 3. 还说不准的，摘牌时段里还有晚于确认时刻的分钟（没确认过的整段都还可能）：真相可能是在那以后才摘，界面不能下结论。
 * 4. 自检（fc.sample 配固定种子）：每套参数都走到了今天不会摘牌了、确认过但还说不准、还说不准而真相后来摘了牌这三种情形。
 *
 * 内层循环先收集对不上的地方，最后一起 expect。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { generate, observe, PARAMS, recall, type Params, type State, type World } from '../src/engine';
import { novice } from '../src/policies/novice';
import { roomInfos, splitHung } from '../src/ui/rooms';
import { ODD_PARAMS } from './helpers/params';
import { picksArb, playShift, policyChooser, RUNS, seedArb, TIMEOUT, TIERS } from './helpers/play';

const takeOverArb = fc.nat({ max: 40 });
const SAMPLE_SEED = 20261213;

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

const SITUATIONS = ['今天不会摘牌了', '确认过但还说不准', '还说不准而真相后来摘了牌'] as const;
type Situation = (typeof SITUATIONS)[number];

/** 两种轨迹的每一个状态：随机合法序列做到结束；先随机走 takeOverAt 步，再交给新手。 */
function statesOf(world: World, picks: readonly number[], takeOverAt: number): State[] {
  return [
    ...playShift(world, picks).states,
    ...playShift(world, picks, Number.POSITIVE_INFINITY, policyChooser(novice, takeOverAt)).states,
  ];
}

/** 一个状态上对不上的地方（文件开头第 1 到 3 条），走到的情形记进 seen。 */
function problemsAt(world: World, state: State, seen: Set<Situation>): string[] {
  const { params } = world;
  const { liftFrom, liftTo } = params.dnd;
  const view = observe(world, state);
  const memory = recall(view, params);
  const split = splitHung(memory, params);
  const infos = roomInfos(view, params, memory);
  const problems: string[] = [];
  const label = `${world.seed} ${state.minute} 分钟`;
  for (const hung of memory.stillHung) {
    const info = infos.find((candidate) => candidate.room.id === hung.room);
    const truth = world.rooms.find((room) => room.id === hung.room);
    if (info === undefined || truth === undefined) {
      problems.push(`${label}：找不到 ${hung.room}`);
      continue;
    }
    const progress = info.facts.filter((fact) => fact.code === 'stillHung' || fact.code === 'hungForGood');
    const [fact] = progress;
    if (progress.length !== 1 || fact === undefined) {
      problems.push(`${label}：${hung.room} 的进度不是正好一条：${JSON.stringify(info.facts)}`);
      continue;
    }
    if (fact.confirmedAt !== hung.confirmedAt) problems.push(`${label}：${hung.room} 的确认时刻和 recall 不同`);
    const forGood = fact.code === 'hungForGood';
    if (forGood !== split.forGood.includes(hung.room) || forGood === split.unsure.includes(hung.room)) {
      problems.push(`${label}：${hung.room} 的分法和 splitHung 不同`);
    }
    if (forGood) {
      seen.add('今天不会摘牌了');
      if (truth.dndLiftsAt !== null) problems.push(`${label}：${hung.room} 说今天不会摘牌了，真相在 ${truth.dndLiftsAt} 摘牌`);
      continue;
    }
    // 摘牌时段 [liftFrom, liftTo) 里晚于确认时刻的分钟：没确认过的整段都还可能。
    const earliest = Math.max(liftFrom, hung.confirmedAt === null ? liftFrom : hung.confirmedAt + 1);
    if (earliest >= liftTo) problems.push(`${label}：${hung.room} 在 ${hung.confirmedAt} 确认仍挂牌，时段里已经没有能摘牌的分钟`);
    if (hung.confirmedAt !== null) seen.add('确认过但还说不准');
    if (truth.dndLiftsAt !== null) seen.add('还说不准而真相后来摘了牌');
  }
  return problems;
}

describe('今天不会摘牌了：性质', () => {
  it.each(PARAM_SETS)(
    '%s：随机序列和新手接手的每个状态，分法和 splitHung 一致；说不会摘的真相整班不摘，说不准的时段里还有能摘牌的分钟',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, takeOverArb, (seed, picks, takeOverAt) => {
          const world = generate(seed, params);
          const seen = new Set<Situation>();
          const problems = statesOf(world, picks, takeOverAt).flatMap((state) => problemsAt(world, state, seen));
          expect(problems).toEqual([]);
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('今天不会摘牌了：自检', () => {
  it.each(PARAM_SETS)(
    '%s：固定种子的样本走到了三种情形',
    (_name, params) => {
      const seen = new Set<Situation>();
      const samples = fc.sample(fc.tuple(seedArb, picksArb, takeOverArb), { numRuns: RUNS, seed: SAMPLE_SEED });
      for (const [seed, picks, takeOverAt] of samples) {
        const world = generate(seed, params);
        for (const state of statesOf(world, picks, takeOverAt)) problemsAt(world, state, seen);
      }
      expect(SITUATIONS.filter((situation) => !seen.has(situation))).toEqual([]);
    },
    TIMEOUT,
  );
});
