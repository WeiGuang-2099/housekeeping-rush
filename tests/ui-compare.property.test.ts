/**
 * 和上一局比（src/ui/compare.ts）的性质测试，三档和 ODD_PARAMS，带生成规则掷的事件。同一个世界里的几班（tests/helpers/race.ts 的
 * runsIn：新手、手写规则、半路交给新手的、整班随机的）两两相比：
 *
 * 1. 十项各是多少，另照一条路推：步行是 score 的 walkedMinutes，罚时是等效下班时间减还完车的时刻；打扫照世界的真相算（做完的
 *    房间是它的打扫总时长，做到一半的是累计做到的分钟数）；等待是要等的分钟数；电话、补货、休息、还车、白跑、送毛巾、报修是次数乘
 *    每次的分钟数；回应照选的选项。加起来正好是等效下班时间。
 * 2. 差几分钟是两边等效下班时间的差，差在哪几项加起来正好是它；差 0 分钟的不列，差得多的在前。
 * 3. 换个方向：差的分钟数、每一项都换个符号，从哪一步起不一样还是那一步，两边做的事对调。
 * 4. 和自己比：差 0 分钟，一项都不列，一步都没变。
 * 5. 从哪一步起不一样：那一步以前两边每一步都相同，那一步的动作不同，开始的时刻相同。
 * 6. 自检（固定种子）：十项都差过，早的晚的都有，有一样早但走法不同的，岔开的那一步有打扫、等待和回应。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cleanMinutes, eventPrompt, PARAMS, type LogEntry, type Minute, type Params, type World } from '../src/engine';
import { COMPARE_PARTS, compareRuns, partsOf, type ComparePart } from '../src/ui/compare';
import type { ScoreCard } from '../src/ui/settlement';
import { denseEvents, generateWithEvents } from './helpers/events';
import { ODD_PARAMS } from './helpers/params';
import { picksArb, RUNS, seedArb, TIERS, TIMEOUT } from './helpers/play';
import { pairsOf, runsIn } from './helpers/race';

/** 事件掷得密一些（时段照旧），几种意外都碰得上。 */
const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, denseEvents(PARAMS[tier])] as const),
  ['ODD_PARAMS', denseEvents(ODD_PARAMS)],
];
const takeOverArb = fc.nat({ max: 40 });
const SAMPLE_SEED = 20261222;

/** 十项另照一条路推，见文件开头第 1 条。 */
function expectedParts(world: World, card: ScoreCard): Record<ComparePart, Minute> {
  const { params } = world;
  const { log } = card;
  const count = (test: (entry: LogEntry) => boolean): number => log.filter(test).length;
  const records = log.flatMap(({ events }) => events);
  // 打扫：做完的房间是打扫总时长，做到一半的是最后一次停下时累计做到的。
  const cleaned = world.rooms.reduce((sum, room) => {
    if (log.some(({ outcome }) => outcome.type === 'cleaned' && outcome.room === room.id)) {
      return sum + cleanMinutes(room.kind, room.mess, params);
    }
    const half = log.flatMap(({ outcome }) => (outcome.type === 'interrupted' && outcome.room === room.id ? [outcome.workDone] : []));
    return sum + (half.at(-1) ?? 0);
  }, 0);
  // 回应：照弹出的事件找到选的那一项。失物贵不贵重看世界里掷的。
  const responded = log.reduce((sum, { outcome }) => {
    if (outcome.type !== 'responded') return sum;
    const event = world.events.find((candidate) =>
      candidate.type === 'lostProperty' ? outcome.event === `lostProperty:${candidate.room}` : outcome.event === candidate.type,
    );
    if (event === undefined || (event.type !== 'lostProperty' && event.type !== 'impostor')) throw new Error('没有这件事');
    const room = event.type === 'lostProperty' ? event.room : 0;
    const option = eventPrompt(event, 0, room, params).options.find(({ id }) => id === outcome.option);
    if (option === undefined) throw new Error('没有这个选项');
    return sum + option.minutes;
  }, 0);
  return {
    walk: card.score.walkedMinutes,
    clean: cleaned,
    wait: log.reduce((sum, { action }) => sum + (action.type === 'wait' ? action.minutes : 0), 0),
    call: count(({ action }) => action.type === 'call') * params.callMinutes,
    restock: count(({ action }) => action.type === 'restock') * params.cart.restockMinutes,
    break: count(({ action }) => action.type === 'break') * params.shift.breakMinutes,
    wasted:
      count(({ outcome }) => outcome.type === 'knockRefused') * params.knockRefusedMinutes +
      count(({ outcome }) => outcome.type === 'turnedBack' && outcome.reason === 'showerNoise') * params.events.showerNoise.minutes,
    events:
      records.filter(({ type }) => type === 'extraTowels').length * params.events.extraTowels.minutes +
      records.filter(({ type }) => type === 'maintenance').length * params.events.maintenance.minutes +
      responded,
    finish: count(({ action }) => action.type === 'finish') * params.shift.returnCartMinutes,
    penalties: card.score.equivalentFinish - card.score.finishMinute,
  };
}

/** 两边第一个不同的动作的下标；一步都没变为 null。 */
function firstDifference(a: readonly LogEntry[], b: readonly LogEntry[]): number | null {
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    if (JSON.stringify(a[index]?.action) !== JSON.stringify(b[index]?.action)) return index;
  }
  return null;
}

function checkPair(now: ScoreCard, last: ScoreCard, params: Params): void {
  const result = compareRuns(now, last, params);
  // 2. 差几分钟，差在哪。
  expect(result.diff).toBe(now.score.equivalentFinish - last.score.equivalentFinish);
  expect(result.parts.reduce((sum, { minutes }) => sum + minutes, 0)).toBe(result.diff);
  expect(result.parts.every(({ minutes }) => minutes !== 0)).toBe(true);
  const sizes = result.parts.map(({ minutes }) => Math.abs(minutes));
  expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
  expect(new Set(result.parts.map(({ part }) => part)).size).toBe(result.parts.length);
  // 3. 换个方向。
  const back = compareRuns(last, now, params);
  expect(back.diff).toBe(0 - result.diff);
  expect(new Map(back.parts.map(({ part, minutes }) => [part, minutes]))).toEqual(
    new Map(result.parts.map(({ part, minutes }) => [part, -minutes])),
  );
  if (result.split === null) expect(back.split).toBeNull();
  else expect(back.split).toEqual({ ...result.split, now: result.split.last, last: result.split.now });
  // 5. 从哪一步起不一样。
  const index = firstDifference(now.log, last.log);
  expect(result.split?.step ?? null).toBe(index === null ? null : index + 1);
  if (index !== null) {
    expect(result.split?.at).toBe(now.log[index]?.start);
    expect(result.split?.at).toBe(last.log[index]?.start);
    expect(result.split?.now.type).toBe(now.log[index]?.action.type);
    expect(result.split?.last.type).toBe(last.log[index]?.action.type);
  }
}

describe('和上一局比：性质', () => {
  it.each(PARAM_SETS)(
    '%s：十项和另照一条路推的相同，加起来正好；两两相比，差的几项加起来正好，换个方向符号相反，和自己比全是 0',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, takeOverArb, (seed, picks, takeOverAt) => {
          const world = generateWithEvents(seed, params);
          const cards = runsIn(world, picks, takeOverAt);
          for (const card of cards) {
            const parts = partsOf(card);
            expect(parts).toEqual(expectedParts(world, card));
            expect(COMPARE_PARTS.reduce((sum, part) => sum + parts[part], 0)).toBe(card.score.equivalentFinish);
            expect(compareRuns(card, card, params)).toEqual({ diff: 0, parts: [], split: null });
          }
          for (const [now, last] of pairsOf(cards)) checkPair(now, last, params);
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('和上一局比：自检', () => {
  it.each(PARAM_SETS)(
    '%s：固定种子的样本里十项都差过，早的晚的都有，岔开的那一步有打扫、等待和回应',
    (_name, params) => {
      const seen = new Set<string>();
      const samples = fc.sample(fc.tuple(seedArb, picksArb, takeOverArb), { numRuns: RUNS, seed: SAMPLE_SEED });
      for (const [seed, picks, takeOverAt] of samples) {
        for (const [now, last] of pairsOf(runsIn(generateWithEvents(seed, params), picks, takeOverAt))) {
          const { diff, parts, split } = compareRuns(now, last, params);
          for (const { part } of parts) seen.add(part);
          if (split !== null) for (const deed of [split.now, split.last]) seen.add(`岔开：${deed.type}`);
          if (split?.now.type === 'respond') seen.add(split.now.proper ? '岔开：按规矩' : '岔开：没按规矩');
          seen.add(diff < 0 ? '早了' : diff > 0 ? '晚了' : split === null ? '一步没变' : '一样早');
        }
      }
      // 休息每班正好一次、还车每班正好一次，这两项从来不差。
      const expected = [
        ...COMPARE_PARTS.filter((part) => part !== 'break' && part !== 'finish'),
        ...['岔开：service', '岔开：wait', '岔开：respond', '岔开：按规矩', '岔开：没按规矩', '早了', '晚了', '一样早', '一步没变'],
      ];
      expect(expected.filter((each) => !seen.has(each))).toEqual([]);
      expect(seen.has('break') || seen.has('finish')).toBe(false);
    },
    TIMEOUT,
  );
});
