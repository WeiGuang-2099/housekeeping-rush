/**
 * 事后看（src/ui/settlement.ts 的 hindsight、hindsightSegments）和结算里三个幽灵、遗憾值、星级和房里多乱那一部分的
 * 性质测试，三档和 ODD_PARAMS。单元测试见 tests/ui-hindsight.test.ts 和 tests/ui-settlement.test.ts。
 *
 * 局面：一个种子、一串下标、接手的步数和一种做法，做到收工。做法有六种：随机合法序列（playShift）；新手、老手从开工做
 * （runShift）；先随机走几步再由新手接手（policyChooser）；全知逐步重搜从开工做（runShift 驱动 oracle）；先随机走几步再由全知
 * 接手。后两种是为了有你比全知早的局（逐步重搜常常比开工那一份计划早）和照着全知那时的打算做的段。老手一班、事后看一次都要几十
 * 毫秒，所以每局算一次，几条性质共用（play、check 开头的函数），只跑 HINDSIGHT_RUNS 局，TIMEOUT 照用。
 *
 * 全知那一份走法这里另算（bestPlan）：从开工搜的计划，老手的走法更早时用老手的，一样早时用计划。
 *
 * 1. 段和日志：段的开头正好是"一个动作一段，连着的等待合成一段"（这里另写一遍，segmentStarts 也要是它）；段接着段，第一段
 *    从 0 开始，最后一段到收工还车的结束；at、until、action、outcome（整个结果对象）取自段里第一条和最后一条日志；这里的
 *    世界没有事件（tests/helpers/events.ts 的 generateWithoutEvents 去掉了事件），prompt 都是 null。带事件的世界上的性质在
 *    tests/ui-settlement-events.property.test.tsx。
 *    亏损：每段是不是负数的整数，不超过 max(0, 遗憾值)，加起来正好是 max(0, 遗憾值)。遗憾值另算：你的 score 减 bestPlan 的。
 * 2. 挑出来的：refusals 正好是白跑的段（敲门被拒、听到淋浴声，带原因），按时刻，亏 0 分钟的也在；moments 是其余亏损
 *    大于 0 的段里挑的，间数是 min(HINDSIGHT_MOMENTS, 能挑的段数)，没挑上的不比挑上的亏得多，一样多时没挑上的更晚；按时刻排。
 * 3. advice：不是等待，不早于段的开头。从段开头的状态原地等到 advice.at（每次等 min(waitStepMinutes, 剩下的分钟数)），
 *    再做 advice 的动作，apply 不抛错。照着打算做的段不亏：这一段是一个不是等待的动作，正好是 advice 的动作，advice.at 就是
 *    段的开头，这一段亏 0（照着那时的计划走，计划剩下的部分接着用，见 docs/DESIGN.md 的"事后看"）。
 *    值的上界：第 k 段开头的水位（全知的成绩加上前面各段亏的分钟数）不晚于从第 k 段起任何一段开头从头搜的计划，也不晚于你的
 *    成绩（都先和全知的成绩取大）：从前面照你的路走到后面、再照后面的计划做，也是走得通的一条路。
 * 4. 纯函数：深度冻结的副本照算，结果和原件的相同；不修改传入的 world 和 state。
 * 5. 结算：全知的成绩单是 bestPlan 照做一班的成绩单（和你照这份走法做时你的那一份相同）；全知不晚于新手，也不晚于老手，
 *    不知情的代价不是负数；几个差都对得上；星级照三条线另算，下一颗差的分钟数正好够、少一分钟就不够；房里多乱照这里另写的
 *    算法算（整班不摘牌的请勿打扰房不算，期望按线索的分布、权重按和归一）。
 * 6. 自检（fc.sample 配固定种子）：每一档（含 ODD_PARAMS）的样本里有敲门被拒（亏 0 和亏大于 0 的都有）、连着的等待、
 *    亏损大于 0 的段、照着打算做的段、开头要等一会儿的 advice、能挑的段多于 HINDSIGHT_MOMENTS 的局、后面一段的计划比
 *    前面一段的早并且都晚于全知的成绩（倒着取最小真的用上了）；四套参数合起来有你比全知早的局、全知用老手那一份的局，
 *    四种星级都有。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  apply,
  cleanMinutes,
  initial,
  PARAMS,
  runShift,
  score,
  type Action,
  type Ghost,
  type LogEntry,
  type MessDistribution,
  type Minute,
  type Params,
  type RoomTruth,
  type State,
  type World,
} from '../src/engine';
import { novice } from '../src/policies/novice';
import { oraclePlan } from '../src/policies/oracle';
import { rulebook } from '../src/policies/rulebook';
import {
  hindsight,
  hindsightSegments,
  HINDSIGHT_MOMENTS,
  segmentStarts,
  starsOf,
  type MessLuck,
  type ScoredSettlement,
  type Segment,
} from '../src/ui/settlement';
import { play } from './helpers/drive';
import { generateWithoutEvents } from './helpers/events';
import { ODD_PARAMS } from './helpers/params';
import { at, deepFreeze, lastOf, picksArb, playShift, policyChooser, seedArb, TIERS, TIMEOUT } from './helpers/play';
import { NOVICE_GHOST, ORACLE_GHOST, scoredSettle, statesAlong, VETERAN_GHOST } from './helpers/settlement';

/** 跑多少局。 */
const HINDSIGHT_RUNS = 16;
/** 纯函数那一条每局要在副本上从头算一遍，少跑几局。 */
const PURITY_RUNS = 4;
/** 自检：每套参数抽几组输入，每组六种做法都做一遍。 */
const SAMPLE_RUNS = 4;
/** 自检里"你比全知早"：每套参数做几局全知逐步重搜的。 */
const AHEAD_RUNS = 8;
const SAMPLE_SEED = 20261214;

/** 手写规则：多半比新手早、比老手晚，自检里一星的局靠它。 */
const RULEBOOK_GHOST: Ghost = { kind: 'view', policy: rulebook };

/** 三档和 ODD_PARAMS。 */
const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

/** 六种做法（文件开头）。 */
const KINDS = ['随机序列', '新手', '新手接手', '老手', '全知', '全知接手'] as const;
type Kind = (typeof KINDS)[number];

/** 一局的输入。 */
interface GameInput {
  readonly seed: string;
  readonly picks: readonly number[];
  /** 接手以前随机走几步。 */
  readonly takeOverAt: number;
  readonly kind: Kind;
}

const takeOverArb = fc.nat({ max: 40 });
const gameArb: fc.Arbitrary<GameInput> = fc.record({
  seed: seedArb,
  picks: picksArb,
  takeOverAt: takeOverArb,
  kind: fc.constantFrom(...KINDS),
});

/** 照这种做法做到收工的终态。 */
function finalOf(world: World, input: GameInput): State {
  switch (input.kind) {
    case '随机序列':
      return lastOf(playShift(world, input.picks).states);
    case '新手':
      return runShift(world, NOVICE_GHOST).final;
    case '老手':
      return runShift(world, VETERAN_GHOST).final;
    case '新手接手':
      return lastOf(playShift(world, input.picks, Number.POSITIVE_INFINITY, policyChooser(novice, input.takeOverAt)).states);
    case '全知':
      return runShift(world, ORACLE_GHOST).final;
    case '全知接手': {
      const head = lastOf(playShift(world, input.picks, input.takeOverAt).states);
      return head.ended === null ? runShift(world, ORACLE_GHOST, head).final : head;
    }
  }
}

/** 段的开头，这里另写一遍：一个动作一段，等待接在等待后面就并进前一段。 */
function mergedStarts(log: readonly LogEntry[]): number[] {
  const starts: number[] = [];
  log.forEach((entry, index) => {
    const previous = log[index - 1];
    if (entry.action.type === 'wait' && previous !== undefined && previous.action.type === 'wait') return;
    starts.push(index);
  });
  return starts;
}

/** 动作的写法，和被测的 sameAction 无关：类型加上它带的房号、分钟数或选项。 */
function actionKey(action: Action): string {
  switch (action.type) {
    case 'service':
      return `service:${action.room}`;
    case 'wait':
      return `wait:${action.minutes}`;
    case 'respond':
      return `respond:${action.option}`;
    default:
      return action.type;
  }
}

/** 白跑的原因：敲门被拒、听到淋浴声；别的段是 null（这里另写一遍，不用 settlement.ts 的 wastedCause）。 */
function wasted(segment: Segment): 'knockRefused' | 'showerNoise' | null {
  if (segment.action.type !== 'service') return null;
  const { outcome } = segment;
  if (outcome.type === 'knockRefused') return 'knockRefused';
  if (outcome.type === 'turnedBack' && outcome.reason === 'showerNoise') return 'showerNoise';
  return null;
}

/** 单列的段：敲门被拒、听到淋浴声。 */
function isRefusal(segment: Segment): boolean {
  return wasted(segment) !== null;
}

/** 全知照做的那一份走法和它的等效下班时间，这里另算（文件开头）。 */
interface BestPlan {
  readonly actions: readonly Action[];
  readonly finish: Minute;
  /** 用的是老手的走法。 */
  readonly veteran: boolean;
}

function bestPlan(world: World): BestPlan {
  const searched = oraclePlan(world, initial(world));
  const run = runShift(world, VETERAN_GHOST);
  const finish = score(world, run.final).equivalentFinish;
  return finish < searched.equivalentFinish
    ? { actions: run.actions, finish, veteran: true }
    : { actions: searched.actions, finish: searched.equivalentFinish, veteran: false };
}

/** 做完的一局，和几条性质共用的几样（文件开头）。 */
interface Played {
  readonly world: World;
  readonly final: State;
  /** 哪个种子、哪种做法，断言失败时写出来。 */
  readonly label: string;
  readonly segments: readonly Segment[];
  readonly best: BestPlan;
  /** 每一段开头从头搜的计划的等效下班时间，第一段是全知照做的那一份。 */
  readonly fresh: readonly Minute[];
  readonly states: readonly State[];
}

function playGame(params: Params, input: GameInput): Played {
  const world = generateWithoutEvents(input.seed, params);
  const final = finalOf(world, input);
  const best = bestPlan(world);
  const states = statesAlong(world, final);
  const fresh = mergedStarts(final.log).map((start, k) =>
    k === 0 ? best.finish : oraclePlan(world, at(states, start)).equivalentFinish,
  );
  return { world, final, label: `${input.seed} ${input.kind}`, segments: hindsightSegments(world, final), best, fresh, states };
}

/** 深度冻结的副本，原件不动。 */
function frozenCopy<T>(value: T): T {
  return deepFreeze(structuredClone(value));
}

/** 第 1 条：段和日志，亏损。 */
function checkSegments({ world, final, label, segments, best }: Played): void {
  const { log } = final;
  const starts = mergedStarts(log);
  expect(segmentStarts(log), label).toEqual(starts);
  expect(segments.length, label).toBe(starts.length);
  segments.forEach((segment, k) => {
    const first = at(log, at(starts, k));
    const lastEntry = at(log, (starts[k + 1] ?? log.length) - 1);
    expect(segment.at, label).toBe(first.start);
    expect(segment.until, label).toBe(lastEntry.end);
    expect(segment.action, label).toStrictEqual(first.action);
    expect(segment.outcome, label).toStrictEqual(first.outcome);
    expect(segment.prompt, label).toBeNull();
    expect(segment.until, label).toBe(segments[k + 1]?.at ?? final.minute);
  });
  expect(at(segments, 0).at, label).toBe(0);

  const cap = Math.max(0, score(world, final).equivalentFinish - best.finish);
  let total = 0;
  for (const segment of segments) {
    expect(Number.isInteger(segment.loss), label).toBe(true);
    expect(segment.loss, label).toBeGreaterThanOrEqual(0);
    expect(segment.loss, label).toBeLessThanOrEqual(cap);
    total += segment.loss;
  }
  expect(total, label).toBe(cap);
}

/** 第 2 条：挑出来的。 */
function checkPicked({ world, final, label, segments }: Played): void {
  const { moments, refusals } = hindsight(world, final);
  expect(refusals, label).toStrictEqual(
    segments.flatMap((segment) => {
      const cause = wasted(segment);
      return segment.action.type === 'service' && cause !== null
        ? [{ at: segment.at, room: segment.action.room, cause, loss: segment.loss }]
        : [];
    }),
  );
  const eligible = segments.filter((segment) => !isRefusal(segment) && segment.loss > 0);
  expect(moments.length, label).toBe(Math.min(HINDSIGHT_MOMENTS, eligible.length));
  for (const moment of moments) expect(eligible, label).toContainEqual(moment);
  moments.forEach((moment, index) => {
    if (index > 0) expect(moment.at, label).toBeGreaterThan(at(moments, index - 1).at);
  });
  const picked = new Set(moments.map((moment) => moment.at));
  for (const segment of eligible) {
    if (picked.has(segment.at)) continue;
    for (const moment of moments) {
      expect(segment.loss, label).toBeLessThanOrEqual(moment.loss);
      if (segment.loss === moment.loss) expect(segment.at, label).toBeGreaterThan(moment.at);
    }
  }
}

/** 第 3 条：打算和值。 */
function checkAdvice({ world, final, label, segments, best, fresh, states }: Played): void {
  const starts = mergedStarts(final.log);
  const step = world.params.waitStepMinutes;
  segments.forEach((segment, k) => {
    const { advice } = segment;
    const where = `${label} 第 ${k} 段`;
    expect(advice.action.type, where).not.toBe('wait');
    expect(advice.at, where).toBeGreaterThanOrEqual(segment.at);
    let state = at(states, at(starts, k));
    expect(state.minute, where).toBe(segment.at);
    while (state.minute < advice.at) {
      state = apply(world, state, { type: 'wait', minutes: Math.min(step, advice.at - state.minute) });
    }
    expect(() => apply(world, state, advice.action), where).not.toThrow();
    // next 是计划里第一个打扫去的房间：那时还没做完；打算本身是打扫时就是那一间；打算是收工还车时后面没有打扫。
    if (advice.action.type === 'service') expect(advice.next, where).toBe(advice.action.room);
    if (advice.action.type === 'finish') expect(advice.next, where).toBeNull();
    if (advice.next !== null) {
      const room = state.rooms.find((each) => each.id === advice.next);
      expect(room, where).toBeDefined();
      expect(room?.doneAt ?? null, where).toBeNull();
    }
    if (follows(segment)) expect(segment.loss, where).toBe(0);
  });

  const you = score(world, final).equivalentFinish;
  let level = best.finish;
  segments.forEach((segment, k) => {
    const bound = Math.max(best.finish, Math.min(...fresh.slice(k), you));
    expect(level, `${label} 第 ${k} 段`).toBeLessThanOrEqual(bound);
    level += segment.loss;
  });
  expect(level, label).toBe(Math.max(best.finish, you));
}

/** 这一段正好照着全知那时的打算做：不是等待，动作相同，马上就做。 */
function follows({ action, advice, at: start }: Segment): boolean {
  return action.type !== 'wait' && advice.at === start && actionKey(action) === actionKey(advice.action);
}

/** 一间房按线索的脏乱分布：退房房查退房线索的表，续住房和请勿打扰房查续住线索的表。 */
function oddsOf(room: RoomTruth, params: Params): MessDistribution {
  const { clue } = room;
  switch (clue) {
    case 'oneNight':
    case 'threeNightsPlus':
    case 'partyOrFamily':
      return params.departureClues[clue].mess;
    case 'business':
    case 'tourist':
    case 'family':
    case 'longStay':
      return params.stayClues[clue].mess;
  }
}

/** 房里多乱，这里另写一遍（文件开头第 5 条）。 */
function messOf(world: World): MessLuck {
  const { params } = world;
  const levels = ['tidy', 'normal', 'disaster'] as const;
  const counted = world.rooms.filter((room) => room.kind !== 'dnd' || room.dndLiftsAt !== null);
  let expected = 0;
  for (const room of counted) {
    const odds = oddsOf(room, params);
    const weight = odds.tidy + odds.normal + odds.disaster;
    expected += levels.reduce((sum, level) => sum + (odds[level] / weight) * cleanMinutes(room.kind, level, params), 0);
  }
  return {
    rooms: counted.length,
    actual: counted.reduce((sum, room) => sum + cleanMinutes(room.kind, room.mess, params), 0),
    expected,
  };
}

/** 第 5 条：结算。 */
function checkSettlement({ world, final, label, best }: Played): ScoredSettlement {
  const result = scoredSettle(world, final);
  const { you, veteran, novice, oracle } = result;
  const followed = play(world, initial(world), ...best.actions);
  expect(oracle, label).toStrictEqual(scoredSettle(world, followed).you);
  expect(oracle.score.equivalentFinish, label).toBe(best.finish);
  const mine = you.score.equivalentFinish;
  const theirs = veteran.score.equivalentFinish;
  const plain = novice.score.equivalentFinish;
  expect(best.finish, label).toBeLessThanOrEqual(Math.min(theirs, plain));
  expect(
    { regret: result.regret, veteranLead: result.veteranLead, lead: result.lead, price: result.priceOfNotKnowing },
    label,
  ).toEqual({ regret: mine - best.finish, veteranLead: theirs - mine, lead: plain - mine, price: theirs - best.finish });

  // 星级：离全知不超过几分钟三星，早于老手二星，早于新手一星，取最高的；下一颗差的分钟数正好够，少一分钟就不够。
  const { threeStarRegret } = world.params.stars;
  const starsAt = (finish: Minute): number =>
    finish - best.finish <= threeStarRegret ? 3 : finish < theirs ? 2 : finish < plain ? 1 : 0;
  const { stars } = result;
  if (stars === null) throw new Error(`${label}：没有违规，应当有星级`);
  expect(stars.stars, label).toBe(starsAt(mine));
  expect(stars.next === null, label).toBe(stars.stars === 3);
  if (stars.next !== null) {
    expect(stars.next.minutes, label).toBeGreaterThan(0);
    expect(starsAt(mine - stars.next.minutes), label).toBe(stars.next.stars);
    expect(stars.next.stars, label).toBeGreaterThan(stars.stars);
    for (let earlier = 1; earlier < stars.next.minutes; earlier++) {
      expect(starsAt(mine - earlier), label).toBeLessThanOrEqual(stars.stars);
    }
  }
  expect(stars, label).toStrictEqual(starsOf(mine, { novice: plain, veteran: theirs, oracle: best.finish }, world.params));

  const mess = messOf(world);
  expect(result.mess.rooms, label).toBe(mess.rooms);
  expect(result.mess.actual, label).toBe(mess.actual);
  expect(result.mess.expected, label).toBeCloseTo(mess.expected, 9);
  return result;
}

describe('事后看和结算：性质', () => {
  it.each(PARAM_SETS)(
    '%s：段正好覆盖日志，亏的加起来是遗憾值；挑出来的是亏得最多的；全知那时的打算走得通，照着做不亏；三个幽灵、星级和房里多乱都对得上',
    (_name, params) => {
      fc.assert(
        fc.property(gameArb, (input) => {
          const played = playGame(params, input);
          checkSegments(played);
          checkPicked(played);
          checkAdvice(played);
          checkSettlement(played);
        }),
        { numRuns: HINDSIGHT_RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('事后看和结算：纯函数', () => {
  it.each(PARAM_SETS)(
    '%s：深度冻结的副本照算，结果和原件的相同；不修改传入的 world 和 state',
    (_name, params) => {
      fc.assert(
        fc.property(gameArb, (input) => {
          const world = generateWithoutEvents(input.seed, params);
          const final = finalOf(world, input);
          const before = JSON.stringify({ world, final });
          const plain = { segments: hindsightSegments(world, final), hindsight: hindsight(world, final), settlement: scoredSettle(world, final) };
          expect(JSON.stringify({ world, final })).toBe(before);
          const [copy, end] = [frozenCopy(world), frozenCopy(final)];
          expect({
            segments: hindsightSegments(copy, end),
            hindsight: hindsight(copy, end),
            settlement: scoredSettle(copy, end),
          }).toStrictEqual(plain);
        }),
        { numRuns: PURITY_RUNS },
      );
    },
    TIMEOUT,
  );
});

/** 自检里数的东西（文件开头第 6 条）。 */
interface Coverage {
  zeroRefusals: number;
  lossyRefusals: number;
  waitRuns: number;
  lossySegments: number;
  followed: number;
  waitingAdvice: number;
  truncated: number;
  laterPlanEarlier: number;
}

describe('事后看：自检', () => {
  it.each(PARAM_SETS)(
    '%s：样本里有亏 0 和亏大于 0 的敲门被拒、连着的等待、亏损大于 0 的段、照着打算做的段、开头要等的 advice、挑不完的局、后面的计划更早',
    (_name, params) => {
      const coverage: Coverage = {
        zeroRefusals: 0,
        lossyRefusals: 0,
        waitRuns: 0,
        lossySegments: 0,
        followed: 0,
        waitingAdvice: 0,
        truncated: 0,
        laterPlanEarlier: 0,
      };
      const samples = fc.sample(fc.tuple(seedArb, picksArb, takeOverArb), { numRuns: SAMPLE_RUNS, seed: SAMPLE_SEED });
      for (const [seed, picks, takeOverAt] of samples) {
        for (const kind of KINDS) {
          const { final, segments, fresh, best } = playGame(params, { seed, picks, takeOverAt, kind });
          const starts = mergedStarts(final.log);
          segments.forEach((segment, k) => {
            if (isRefusal(segment)) {
              if (segment.loss === 0) coverage.zeroRefusals++;
              else coverage.lossyRefusals++;
            }
            if ((starts[k + 1] ?? final.log.length) - at(starts, k) > 1) coverage.waitRuns++;
            if (segment.loss > 0) coverage.lossySegments++;
            if (segment.advice.at > segment.at) coverage.waitingAdvice++;
            if (follows(segment)) coverage.followed++;
            const next = fresh[k + 1];
            if (next !== undefined && next < at(fresh, k) && next > best.finish) coverage.laterPlanEarlier++;
          });
          if (segments.filter((segment) => !isRefusal(segment) && segment.loss > 0).length > HINDSIGHT_MOMENTS) coverage.truncated++;
        }
      }
      for (const [name, count] of Object.entries(coverage)) expect(count, name).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  it(
    '四套参数合起来：全知逐步重搜做的局里有你比全知早的（遗憾值是负数，事后看每段都亏 0），有全知用老手那一份的，四种星级都有',
    () => {
      let ahead = 0;
      let borrowed = 0;
      const stars = new Set<number>();
      for (const [, params] of PARAM_SETS) {
        const seeds = fc.sample(seedArb, { numRuns: AHEAD_RUNS, seed: SAMPLE_SEED });
        for (const seed of seeds) {
          const world = generateWithoutEvents(seed, params);
          const best = bestPlan(world);
          if (best.veteran) borrowed++;
          for (const ghost of [ORACLE_GHOST, NOVICE_GHOST, RULEBOOK_GHOST]) {
            const { final } = runShift(world, ghost);
            const settlement = scoredSettle(world, final);
            // 用老手那一份的局随机抽时难得碰上，这里的样本里一定有：全知的成绩就是那一份的。
            expect(settlement.oracle.score.equivalentFinish).toBe(best.finish);
            stars.add(settlement.stars?.stars ?? NaN);
            if (settlement.regret >= 0) continue;
            ahead++;
            expect(hindsightSegments(world, final).every((segment) => segment.loss === 0)).toBe(true);
            expect(hindsight(world, final).moments).toEqual([]);
          }
        }
      }
      expect(ahead).toBeGreaterThan(0);
      expect(borrowed).toBeGreaterThan(0);
      expect([...stars].sort()).toEqual([0, 1, 2, 3]);
    },
    TIMEOUT,
  );
});
