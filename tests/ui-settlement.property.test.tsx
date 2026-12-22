/**
 * 结算（src/ui/settlement.ts）的性质测试，三档和 ODD_PARAMS。每个生成的世界上取四种轨迹的终态：随机合法序列做到结束
 * （playShift 不限步数）；先随机走几步，再由新手接手做到结束（policyChooser(novice, takeOverAt)）；新手从第 0 步做；
 * 全知（runShift 驱动 oracle，测试可以导入 src/policies/oracle）。
 *
 * 1. 结束以后才有结算：随机轨迹的每个状态，没结束的 settle 都抛结算自己的报错；终态不抛。
 * 2. 和 score 一致（四种终态都查）：你的成绩是 score(world, 终态)；新手的是 score(world, runShift(world, 新手).final)；
 *    lead 是两者之差。两边每一类的间数乘 params.penalties 的这一类，等于 score.penalties 的这一类（ODD_PARAMS 的每间罚时
 *    和三档都不同）；每类的房号按 world.rooms 的顺序、不重复；贵宾超时的房间都有贵宾时限，催房超时的都有催房时限，
 *    没做完的房间在那一边的终态里都没做完。forced 等于 ended 为 'hardStop'；日志和终态的日志逐条相同。
 *    收工时还挂着请勿打扰的房间（hungAtQuit）按真相直接算，不经逐间探测：没做的请勿打扰房里，整班不摘牌或者摘牌时刻晚于
 *    收工时刻（强制下班是 17:00，否则是收工还车那一步的开始）的那些，按 world.rooms 的顺序；它和没做完的房间不相交，
 *    两者合起来正好是终态里没做的房间。生成的世界里请勿打扰房在 11:00 到 14:00 之间摘牌，还有能做的房间时又不能提前
 *    收工，"收工以后才摘牌"几乎碰不到，它和收工时刻两侧的边界由 tests/ui-settlement.test.ts 的受控局面查。
 * 3. 新手的那一半不取决于你怎么玩：同一个世界上四种轨迹的结算，新手那一半的 JSON 相同。
 * 4. 画得出来（UI_RUNS，即 RUNS 的五分之一）：终态经 settlementProps 画出结算页（事后看还没算好），不抛错；默认的对手
 *    是新手，HTML 里你和新手的结、叉的个数等于两边 routeOf 的个数，没有全知的记号；结论那一句是
 *    verdictText(verdictOf(lead))。
 * 5. 自检（fc.sample 配固定种子，三档）：样本里早、晚、一样都出现了（全知给早，随机序列给晚，新手从第 0 步做给一样）；
 *    罚过贵宾超时；没做完的房间里有请勿打扰房（逐间探测在随机局面上真的跑到了"按真相算"的那一条）；有还挂着的房间
 *    （第 2 条的 hungAtQuit 不总是空的）。
 *
 * 全知一班约 20 毫秒，跑全知的性质用 ORACLE_RUNS 个班次。这里的世界都没有事件（tests/helpers/events.ts 的 generateWithoutEvents 去掉了事件），结算都有成绩
 * （asScored、scoredSettle 收窄）；带事件的世界上（违规、判负）的性质在 tests/ui-settlement-events.property.test.tsx。
 */

import fc from 'fast-check';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GENERAL_POOL } from '../src/content';
import { zhUi } from '../src/content/zh/ui';
import { PARAMS, runShift, score, type Ghost, type Params, type State, type World } from '../src/engine';
import { novice } from '../src/policies/novice';
import { oracle } from '../src/policies/oracle';
import { verdictText } from '../src/ui/format';
import { routeOf } from '../src/ui/route';
import { PENALTY_KINDS, settle, verdictOf, type ScoreCard, type VerdictCode } from '../src/ui/settlement';
import { SettlementScreen } from '../src/ui/SettlementScreen';
import { settlementProps } from '../src/ui/shift';
import { errorOf } from './helpers/drive';
import { generateWithoutEvents } from './helpers/events';
import { ODD_PARAMS } from './helpers/params';
import { lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIMEOUT, TIERS } from './helpers/play';
import { asScored, NOVICE_GHOST, scoredSettle } from './helpers/settlement';

const ORACLE_RUNS = 25;
const UI_RUNS = Math.max(1, Math.floor(RUNS / 5));
const SAMPLE_RUNS = 20;
const SAMPLE_SEED = 20261128;
const takeOverArb = fc.nat({ max: 40 });
const ORACLE: Ghost = { kind: 'oracle', policy: oracle };

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;
const copyNothing = (): Promise<boolean> => Promise.resolve(false);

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
    '%s：随机轨迹的每个状态，没结束的都抛结算自己的报错；终态不抛',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, (seed, picks) => {
          const world = generateWithoutEvents(seed, params);
          const { states } = playShift(world, picks);
          for (const state of states.slice(0, -1)) {
            expect(state.ended).toBeNull();
            expect(errorOf(() => settle(world, state))).toContain('结算：');
          }
          expect(() => settle(world, lastOf(states))).not.toThrow();
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('结算：和 score 一致，新手的那一半不取决于你怎么玩', () => {
  it.each(PARAM_SETS)(
    '%s：四种终态的成绩单和 score、runShift 对得上；新手那一半的 JSON 都相同',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, takeOverArb, (seed, picks, takeOverAt) => {
          const world = generateWithoutEvents(seed, params);
          const noviceFinal = runShift(world, NOVICE_GHOST).final;
          const reference = score(world, noviceFinal);
          const halves = new Set<string>();
          for (const [name, final] of fourFinals(world, picks, takeOverAt)) {
            const label = `${seed} ${name}`;
            const result = scoredSettle(world, final);
            checkCard(world, result.you, final, `${label} 你`);
            checkCard(world, result.novice, noviceFinal, `${label} 新手`);
            expect(result.novice.score, label).toStrictEqual(reference);
            expect(result.lead, label).toBe(reference.equivalentFinish - result.you.score.equivalentFinish);
            halves.add(JSON.stringify(result.novice));
          }
          expect(halves.size).toBe(1);
        }),
        { numRuns: ORACLE_RUNS },
      );
    },
    TIMEOUT,
  );
});

function count(html: string, pattern: RegExp): number {
  return [...html.matchAll(pattern)].length;
}

describe('结算页：画得出来', () => {
  it.each(PARAM_SETS)(
    '%s：终态经 settlementProps 画出结算页；你和新手的结、叉个数等于 routeOf 的，没有全知的；结论是 verdictText(verdictOf(lead))',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, takeOverArb, (seed, picks, takeOverAt) => {
          const world = generateWithoutEvents(seed, params, GENERAL_POOL);
          for (const [name, final] of cheapFinals(world, picks, takeOverAt)) {
            const data = settlementProps({ world, state: final, selected: null, page: 'settlement', picking: false });
            const settlement = asScored(data.settlement);
            const html = renderToStaticMarkup(
              <SettlementScreen
                settlement={data.settlement}
                params={data.params}
                hindsight={null}
                record={null}
                onBack={ignore}
                onReplay={ignore}
                onNewShift={ignore}
                onHome={ignore}
                onCopyLink={copyNothing}
                onCopyChallenge={copyNothing}
              />,
            );
            for (const side of ['you', 'novice'] as const) {
              const route = routeOf(settlement[side].log, params);
              const label = `${seed} ${name} ${side}`;
              expect(count(html, new RegExp(`<g class="rm-knot is-${side}(?: is-unfinished)?"`, 'g')), label).toBe(
                route.steps.filter((step) => step.kind === 'knot').length,
              );
              expect(count(html, new RegExp(`<g class="rm-cross is-${side}"`, 'g')), label).toBe(
                route.steps.filter((step) => step.kind === 'cross').length,
              );
            }
            expect(count(html, /class="rm-(?:line|knot|cross|wait) is-oracle/g), `${seed} ${name} oracle`).toBe(0);
            const heading = /<h2 tabindex="-1">[\s\S]*?<\/svg>([^<]*)<\/h2>/.exec(html);
            expect(heading?.[1]).toBe(verdictText(verdictOf(settlement.lead), zhUi));
          }
        }),
        { numRuns: UI_RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('结算：自检', () => {
  it.each(TIERS)(
    '%s：固定种子的样本里早、晚、一样都出现了，罚过贵宾超时，没做完的房间里有请勿打扰房，有还挂着的房间',
    (tier) => {
      const verdicts = new Set<VerdictCode>();
      let vipLate = 0;
      let unfinishedDnd = 0;
      let hung = 0;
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
      }
      expect([...verdicts].sort()).toEqual(['ahead', 'behind', 'even']);
      expect(vipLate).toBeGreaterThan(0);
      expect(unfinishedDnd).toBeGreaterThan(0);
      expect(hung).toBeGreaterThan(0);
    },
    TIMEOUT,
  );
});
