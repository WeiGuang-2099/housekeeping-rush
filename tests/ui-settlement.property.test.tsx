/**
 * 结算（src/ui/settlement.ts）和结算页（src/ui/SettlementScreen.tsx）的性质测试，三档和 ODD_PARAMS。每个生成的世界上取四种轨迹的
 * 终态：随机合法序列做到结束（playShift 不限步数）；先随机走几步，再由新手接手做到结束（policyChooser(novice, takeOverAt)）；
 * 新手从第 0 步做；全知逐步重搜（runShift 驱动 oracle，测试可以导入 src/policies/oracle）。
 *
 * 1. 结束以后才有结算：随机轨迹的每个状态，没结束的 settle 都抛结算自己的报错。
 * 2. 和 score 一致（四种终态都查）：你的成绩是 score(world, 终态)；新手、老手的是各自 runShift 一班的终态的；全知的是它那份日志
 *    从开工重走出来的终态的（它走哪一份、遗憾值、星级、房里多乱在 tests/ui-hindsight.property.test.ts）。四边每一类的间数乘
 *    params.penalties 的这一类，等于 score.penalties 的这一类（ODD_PARAMS 的每间罚时和三档都不同）；每类的房号按 world.rooms 的
 *    顺序、不重复；贵宾超时的房间都有贵宾时限，催房超时的都有催房时限，没做完的房间在那一边的终态里都没做完。forced 等于
 *    ended 为 'hardStop'；日志和终态的日志逐条相同。
 *    收工时还挂着请勿打扰的房间（hungAtQuit）按真相直接算，不经逐间探测：没做的请勿打扰房里，整班不摘牌或者摘牌时刻晚于
 *    收工时刻（强制下班是 17:00，否则是收工还车那一步的开始）的那些，按 world.rooms 的顺序；它和没做完的房间不相交，
 *    两者合起来正好是终态里没做的房间。生成的世界里请勿打扰房在 11:00 到 14:00 之间摘牌，还有能做的房间时又不能提前
 *    收工，"收工以后才摘牌"几乎碰不到，它和收工时刻两侧的边界由 tests/ui-settlement.test.ts 的受控局面查。
 * 3. 三个幽灵的那几份不取决于你怎么玩：同一个世界上四种轨迹的结算，老手、新手、全知的 JSON 各自相同。其中一种轨迹在另生成的
 *    一份世界上结算：幽灵按 world 对象存一份，换个对象才真的重算。
 * 4. 画得出来（UI_RUNS，即 RUNS 的五分之一）：终态经 settlementProps 画出结算页（事后看还没算好），不抛错。要赶的车取在你下班的
 *    前后（同一分钟、差一分钟、差一班的两侧），章和那一块的类名跟着；头一句是 busText。成绩表四列的钟点和步行取自各自的成绩单。
 *    默认的对手没有上一局时是老手，有就是上一局：图上你和对手的结、叉的个数等于两边 routeOf 的个数。
 * 5. 刚下班不提前说：同一个世界上第一步相同的两班（随机序列；第一步照它、后面由新手接手），放的开头画出来逐字相同，不管结局、
 *    记下的成绩、留言卡差多少；给了结论的页面各写各的钟点。
 * 6. 自检（fc.sample 配固定种子，三档）：样本里比新手早、晚、一样都出现了（全知给早，随机序列给晚，新手从第 0 步做给一样）；
 *    罚过贵宾超时；没做完的房间里有请勿打扰房（逐间探测在随机局面上真的跑到了"按真相算"的那一条）；有还挂着的房间
 *    （第 2 条的 hungAtQuit 不总是空的）；第 5 条的两班下班时间不同的占多数。
 *
 * 老手一班要几十毫秒，三个幽灵按 world 对象只算一次（settlement.ts），所以每个世界的四种终态一起查；要跑幽灵的性质只跑 GHOST_RUNS
 * 个班次。这里的世界都没有事件（tests/helpers/events.ts 的 generateWithoutEvents 去掉了事件），结算都有成绩（asScored、
 * scoredSettle 收窄）；带事件的世界上（违规、判负）的性质在 tests/ui-settlement-events.property.test.tsx。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GENERAL_POOL } from '../src/content';
import { zhUi } from '../src/content/zh/ui';
import { initial, PARAMS, runShift, score, toClock, type Ghost, type Minute, type Params, type State, type World } from '../src/engine';
import { novice } from '../src/policies/novice';
import { oracle } from '../src/policies/oracle';
import { busResult } from '../src/ui/bus';
import { busText } from '../src/ui/format';
import type { Note } from '../src/ui/notes';
import { routeOf, SIDES } from '../src/ui/route';
import { PENALTY_KINDS, settle, verdictOf, type ScoreCard, type VerdictCode } from '../src/ui/settlement';
import { settlementProps } from '../src/ui/shift';
import { errorOf, play } from './helpers/drive';
import { generateWithoutEvents } from './helpers/events';
import { ODD_PARAMS } from './helpers/params';
import { lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIMEOUT, TIERS } from './helpers/play';
import { cardOf } from './helpers/race';
import { asScored, NOVICE_GHOST, scoredSettle, VETERAN_GHOST } from './helpers/settlement';
import { blockIn, blocksIn, cellOf, crossesIn, knotsIn, pageHtml, paragraphsIn, playedOutcome, wordsIn } from './helpers/settlementPage';

const GHOST_RUNS = 25;
const UI_RUNS = Math.max(1, Math.floor(RUNS / 5));
const SAMPLE_RUNS = 20;
const SAMPLE_SEED = 20261128;
const takeOverArb = fc.nat({ max: 40 });
/** 要赶的车比你下班晚多少分钟：踩着点、差一分钟、每 20 分钟一班的两侧。 */
const marginArb: fc.Arbitrary<Minute> = fc.constantFrom(-45, -1, 0, 1, 19, 20, 21, 60);
const ORACLE: Ghost = { kind: 'oracle', policy: oracle };

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

/** 一种轨迹：名字和终态。 */
type Final = readonly [string, State];

/** 随机序列和新手接手的终态。 */
function cheapFinals(world: World, picks: readonly number[], takeOverAt: number): Final[] {
  return [
    ['随机序列', lastOf(playShift(world, picks).states)],
    ['新手接手', lastOf(playShift(world, picks, Number.POSITIVE_INFINITY, policyChooser(novice, takeOverAt)).states)],
  ];
}

/** 四种轨迹的终态（文件开头）。 */
function fourFinals(world: World, picks: readonly number[], takeOverAt: number): Final[] {
  return [
    ...cheapFinals(world, picks, takeOverAt),
    ['新手从第 0 步', runShift(world, NOVICE_GHOST).final],
    ['全知', runShift(world, ORACLE).final],
  ];
}

/** 一边的成绩单和它的终态对得上（文件开头第 2 条）。 */
function checkCard(world: World, card: ScoreCard, final: State, label: string): void {
  expect(card.score, label).toStrictEqual(score(world, final));
  const order = new Map(world.rooms.map((room, index) => [room.id, index]));
  for (const kind of PENALTY_KINDS) {
    const rooms = card.penaltyRooms[kind];
    expect(rooms.length * world.params.penalties[kind], `${label} ${kind}`).toBe(card.score.penalties[kind]);
    const indices = rooms.map((id) => order.get(id) ?? -1);
    expect(indices.every((index, at) => index >= 0 && (at === 0 || index > (indices[at - 1] ?? -1))), `${label} ${kind}`).toBe(true);
  }
  for (const id of card.penaltyRooms.vipLate) {
    expect(world.rooms.find((room) => room.id === id)?.vipDeadline, `${label} ${id}`).not.toBeNull();
  }
  for (const id of card.penaltyRooms.rushLate) {
    expect(final.rooms.find((room) => room.id === id)?.rushDeadline, `${label} ${id}`).not.toBeNull();
  }
  for (const id of card.penaltyRooms.unfinished) {
    expect(final.rooms.find((room) => room.id === id)?.doneAt, `${label} ${id}`).toBeNull();
  }
  expect(card.forced, label).toBe(final.ended === 'hardStop');
  expect(card.log, label).toStrictEqual(final.log);
  const quitAt = final.ended === 'hardStop' ? world.params.shift.hardStop : final.log[final.log.length - 1]?.start;
  expect(quitAt, label).toBeDefined();
  const hung = world.rooms
    .filter((room, index) => {
      const notDone = final.rooms[index]?.doneAt === null;
      return room.kind === 'dnd' && notDone && (room.dndLiftsAt === null || room.dndLiftsAt > (quitAt ?? 0));
    })
    .map((room) => room.id);
  expect(card.hungAtQuit, `${label} 还挂着`).toEqual(hung);
  const undone = final.rooms.filter((room) => room.doneAt === null).map((room) => room.id);
  const byId = (a: number, b: number): number => a - b;
  expect([...card.hungAtQuit, ...card.penaltyRooms.unfinished].sort(byId), `${label} 没做的`).toEqual(undone.sort(byId));
}

describe('结算：班次结束以后才有', () => {
  it.each(PARAM_SETS)(
    '%s：随机轨迹的每个状态，没结束的都抛结算自己的报错',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, (seed, picks) => {
          const world = generateWithoutEvents(seed, params);
          const { states } = playShift(world, picks);
          expect(lastOf(states).ended).not.toBeNull();
          for (const state of states.slice(0, -1)) {
            expect(state.ended).toBeNull();
            expect(errorOf(() => settle(world, state))).toContain('结算：');
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('结算：和 score 一致，三个幽灵的那几份不取决于你怎么玩', () => {
  it.each(PARAM_SETS)(
    '%s：四种终态的成绩单和 score、runShift 对得上；老手、新手、全知的 JSON 各自相同',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, takeOverArb, (seed, picks, takeOverAt) => {
          const world = generateWithoutEvents(seed, params);
          const noviceFinal = runShift(world, NOVICE_GHOST).final;
          const veteranFinal = runShift(world, VETERAN_GHOST).final;
          const twin = generateWithoutEvents(seed, params);
          const ghosts = new Set<string>();
          for (const [name, final] of fourFinals(world, picks, takeOverAt)) {
            const label = `${seed} ${name}`;
            const result = scoredSettle(name === '新手接手' ? twin : world, final);
            checkCard(world, result.you, final, `${label} 你`);
            const finish = score(world, final).equivalentFinish;
            expect(result.lead, label).toBe(score(world, noviceFinal).equivalentFinish - finish);
            expect(result.veteranLead, label).toBe(score(world, veteranFinal).equivalentFinish - finish);
            ghosts.add(JSON.stringify([result.veteran, result.novice, result.oracle]));
          }
          expect(ghosts.size, seed).toBe(1);
          const result = scoredSettle(world, noviceFinal);
          checkCard(world, result.novice, noviceFinal, `${seed} 新手的那一份`);
          checkCard(world, result.veteran, veteranFinal, `${seed} 老手的那一份`);
          const oracleFinal = play(world, initial(world), ...result.oracle.log.map((entry) => entry.action));
          checkCard(world, result.oracle, oracleFinal, `${seed} 全知的那一份`);
        }),
        { numRuns: GHOST_RUNS },
      );
    },
    TIMEOUT,
  );
});

/** 结算数据：和 App 一样经 settlementProps。 */
function dataOf(world: World, state: State) {
  const data = settlementProps({ world, state, before: null, selected: null, page: 'settlement', picking: false });
  return { settlement: asScored(data.settlement), params: data.params };
}

/** 图上一边的结和叉的个数。 */
function marksOf(html: string, side: string): readonly [number, number] {
  return [knotsIn(html).filter((knot) => knot.side === side).length, crossesIn(html).filter((cross) => cross.side === side).length];
}

/** 一份日志的轨迹里结和叉的个数。 */
function stepsOf(card: ScoreCard, params: Params): readonly [number, number] {
  const { steps } = routeOf(card.log, params);
  return [steps.filter((step) => step.kind === 'knot').length, steps.filter((step) => step.kind === 'cross').length];
}

const NOTE: Note = { id: 'towels.1', deed: { kind: 'towels', floor: 12, minutes: 2 }, sent: true };

describe('结算页：画得出来；刚下班不提前说结果', () => {
  it.each(PARAM_SETS)(
    '%s：章、头一句、成绩表和图都对得上各自的成绩单；第一步相同的两班，放的开头逐字相同',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, takeOverArb, marginArb, (seed, picks, takeOverAt, margin) => {
          const world = generateWithoutEvents(seed, params, GENERAL_POOL);
          const finals = cheapFinals(world, picks, takeOverAt);
          for (const [name, final] of finals) {
            const label = `${seed} ${name}`;
            const { settlement } = dataOf(world, final);
            const finish = settlement.you.score.equivalentFinish;
            const line = finish + margin;
            const html = pageHtml(settlement, params, { line });
            const result = blockIn(html, 'st-result');
            const stamp = margin >= 0 ? 'caught' : 'missed';
            expect(result.startsWith(`<section class="st-result is-${stamp}">`), label).toBe(true);
            expect(wordsIn(blockIn(result, 'st-finish')), label).toBe(toClock(finish));
            expect(wordsIn(blockIn(result, 'st-stamp')), label).toBe(zhUi.bus.stamp[stamp]);
            expect(paragraphsIn(result)[0], label).toBe(busText(busResult(settlement, line, params), zhUi));
            for (const side of SIDES) {
              const { score: own } = settlement[side];
              expect(cellOf(html, 'returned', side).startsWith(toClock(own.finishMinute)), `${label} ${side}`).toBe(true);
              expect(cellOf(html, 'equivalentFinish', side), `${label} ${side}`).toBe(toClock(own.equivalentFinish));
              expect(cellOf(html, 'walked', side), `${label} ${side}`).toBe(zhUi.settlement.minutes(own.walkedMinutes));
            }
            expect(marksOf(html, 'you'), label).toEqual(stepsOf(settlement.you, params));
            expect(marksOf(html, 'veteran'), label).toEqual(stepsOf(settlement.veteran, params));
            for (const other of finals) {
              const last = cardOf(world, other[1]);
              const withLast = pageHtml(settlement, params, { line, last });
              expect(marksOf(withLast, 'last'), `${label} 上一局是${other[0]}`).toEqual(stepsOf(last, params));
              expect(marksOf(withLast, 'veteran'), label).toEqual([0, 0]);
            }
          }
          // 第一步相同的两班：随机序列；第一步照它，后面由新手接手。
          const pair = [
            lastOf(playShift(world, picks).states),
            lastOf(playShift(world, picks, Number.POSITIVE_INFINITY, policyChooser(novice, 1)).states),
          ];
          expect(pair[0]?.log[0]?.action).toEqual(pair[1]?.log[0]?.action);
          const line = params.shift.targetFinish;
          const pages = pair.map((final, index) => {
            const { settlement } = dataOf(world, final);
            // 留言卡只有第二班有。
            const { outcome } = playedOutcome(settlement, params, { line, notes: index === 0 ? [] : [NOTE] });
            const page = (fresh: boolean): string => pageHtml(settlement, params, { line, record: outcome, next: line + 20, fresh });
            const told = page(false);
            expect(wordsIn(blockIn(told, 'st-finish'))).toBe(toClock(settlement.you.score.equivalentFinish));
            expect(blocksIn(told, 'gn')).toHaveLength(index);
            return page(true);
          });
          expect(blocksIn(pages[0] ?? '', 'st-result')).toEqual([]);
          expect(pages[0], seed).toBe(pages[1]);
        }),
        { numRuns: UI_RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('结算：自检', () => {
  it.each(TIERS)(
    '%s：固定种子的样本里比新手早、晚、一样都出现了，罚过贵宾超时，没做完的房间里有请勿打扰房，有还挂着的房间，第一步相同的两班多半下班时间不同',
    (tier) => {
      const verdicts = new Set<VerdictCode>();
      let vipLate = 0;
      let unfinishedDnd = 0;
      let hung = 0;
      let apart = 0;
      const samples = fc.sample(fc.tuple(seedArb, picksArb, takeOverArb), { numRuns: SAMPLE_RUNS, seed: SAMPLE_SEED });
      for (const [seed, picks, takeOverAt] of samples) {
        const world = generateWithoutEvents(seed, PARAMS[tier]);
        for (const [, final] of fourFinals(world, picks, takeOverAt)) {
          const result = scoredSettle(world, final);
          verdicts.add(verdictOf(result.lead).code);
          for (const card of [result.you, result.novice]) {
            if (card.penaltyRooms.vipLate.length > 0) vipLate++;
            const dnd = card.penaltyRooms.unfinished.filter((id) => world.rooms.find((room) => room.id === id)?.kind === 'dnd');
            if (dnd.length > 0) unfinishedDnd++;
            if (card.hungAtQuit.length > 0) hung++;
          }
        }
        const [first, second] = [Number.POSITIVE_INFINITY, 1].map((from) =>
          score(world, lastOf(playShift(world, picks, Number.POSITIVE_INFINITY, policyChooser(novice, from)).states)).equivalentFinish,
        );
        if (first !== second) apart++;
      }
      expect([...verdicts].sort()).toEqual(['ahead', 'behind', 'even']);
      expect(vipLate).toBeGreaterThan(0);
      expect(unfinishedDnd).toBeGreaterThan(0);
      expect(hung).toBeGreaterThan(0);
      expect(apart).toBeGreaterThan(SAMPLE_RUNS / 2);
    },
    TIMEOUT,
  );
});
