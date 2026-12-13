/**
 * "怎么玩"里"一班的时间"画什么（src/ui/outline.ts）：三档和 ODD_PARAMS 钉住，任意参数的性质（小旗分行、竖的时间表、
 * 半点的刻度），以及打扫的分钟数。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PARAMS, SHIFT_START_OF_DAY, type Minute, type Params } from '../src/engine';
import { cleaningRange, ENTRY_ORDER, FLAG_SPAN, shiftOutline, type EntryKind, type OutlineFlag } from '../src/ui/outline';
import { hourTicks } from '../src/ui/timelineModel';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze } from './helpers/play';

describe('shiftOutline：三档和 ODD_PARAMS 钉住', () => {
  const standardEntries = [
    { at: 0, kinds: ['start'] },
    { at: 120, kinds: ['restFrom'] },
    { at: 150, kinds: ['liftFrom'] },
    { at: 210, kinds: ['lateCheckout'] },
    { at: 270, kinds: ['vip'] },
    { at: 330, kinds: ['vip', 'liftTo'] },
    { at: 360, kinds: ['breakLatest'] },
    { at: 450, kinds: ['targetFinish'] },
    { at: 510, kinds: ['hardStop'] },
  ];

  it('标准档：轴到 17:00，整点 09:00 到 16:00，半点 09:30 到 16:30；休息 10:30 到 14:30，摘牌 11:00 到 14:00；六面旗都在一行；14:00 那一条是贵宾时限加摘牌结束', () => {
    const outline = shiftOutline(PARAMS.standard);
    expect(outline.end).toBe(510);
    expect(outline.hours).toEqual([30, 90, 150, 210, 270, 330, 390, 450]);
    expect(outline.halves).toEqual([60, 120, 180, 240, 300, 360, 420, 480]);
    expect(outline.rest).toEqual({ from: 120, to: 360 });
    expect(outline.lift).toEqual({ from: 150, to: 330 });
    expect(outline.flags).toEqual([
      { kind: 'start', at: 0, lane: 0 },
      { kind: 'lateCheckout', at: 210, lane: 0 },
      { kind: 'vip', at: 270, lane: 0 },
      { kind: 'vip', at: 330, lane: 0 },
      { kind: 'targetFinish', at: 450, lane: 0 },
      { kind: 'hardStop', at: 510, lane: 0 },
    ]);
    expect(outline.lanes).toBe(1);
    expect(outline.entries).toEqual(standardEntries);
  });

  it('紧档和标准档画得一样（两档只差布草车）', () => {
    expect(shiftOutline(PARAMS.tight)).toEqual(shiftOutline(PARAMS.standard));
  });

  it('周末档：三个贵宾 13:00、13:30、14:00；13:30 离 13:00 不到 FLAG_SPAN，放到第二行，14:00 回到第一行', () => {
    const outline = shiftOutline(PARAMS.weekend);
    expect(outline.flags.filter((flag) => flag.kind === 'vip')).toEqual([
      { kind: 'vip', at: 270, lane: 0 },
      { kind: 'vip', at: 300, lane: 1 },
      { kind: 'vip', at: 330, lane: 0 },
    ]);
    expect(outline.lanes).toBe(2);
    expect(outline.entries.find((entry) => entry.at === 300)).toEqual({ at: 300, kinds: ['vip'] });
  });

  it('ODD_PARAMS：时刻都从参数读（轴到 16:30，右端不画半点；休息 10:10 到 13:30，贵宾 12:40 和 12:00 的延迟退房隔 40 分钟，分到两行）', () => {
    const outline = shiftOutline(ODD_PARAMS);
    expect(outline.end).toBe(480);
    expect(outline.hours).toEqual(hourTicks(480));
    expect(outline.halves).toEqual([60, 120, 180, 240, 300, 360, 420]);
    expect(outline.rest).toEqual({ from: 100, to: 300 });
    expect(outline.lift).toEqual({ from: ODD_PARAMS.dnd.liftFrom, to: ODD_PARAMS.dnd.liftTo });
    expect(outline.flags).toEqual([
      { kind: 'start', at: 0, lane: 0 },
      { kind: 'lateCheckout', at: 210, lane: 0 },
      { kind: 'vip', at: 250, lane: 1 },
      { kind: 'targetFinish', at: 400, lane: 0 },
      { kind: 'hardStop', at: 480, lane: 0 },
    ]);
    expect(outline.lanes).toBe(2);
    expect(outline.entries.map((entry) => entry.at)).toEqual([0, 100, 150, 210, 250, 300, 330, 400, 480]);
  });

  it('正好隔 FLAG_SPAN 的两面旗放在同一行，差一分钟就分到两行', () => {
    const at = (gap: Minute): Params =>
      deepFreeze({ ...PARAMS.standard, vipDeadlines: [PARAMS.standard.checkout.lateCheckout.at + gap] });
    expect(shiftOutline(at(FLAG_SPAN)).flags.map((flag) => flag.lane)).toEqual([0, 0, 0, 0, 0]);
    expect(shiftOutline(at(FLAG_SPAN)).lanes).toBe(1);
    expect(shiftOutline(at(FLAG_SPAN - 1)).flags.map((flag) => flag.lane)).toEqual([0, 0, 1, 0, 0]);
  });

  it('FLAG_SPAN 是 45 分钟；同一时刻的事按 ENTRY_ORDER 排', () => {
    expect(FLAG_SPAN).toBe(45);
    expect(ENTRY_ORDER).toEqual([
      'start',
      'restFrom',
      'liftFrom',
      'lateCheckout',
      'vip',
      'liftTo',
      'breakLatest',
      'targetFinish',
      'hardStop',
    ]);
  });
});

describe('cleaningRange：三档脏乱里最少到最多', () => {
  it('标准档：退房 24 到 48 分钟，续住 12 到 24 分钟', () => {
    expect(cleaningRange('departure', PARAMS.standard)).toEqual({ min: 24, max: 48 });
    expect(cleaningRange('stayover', PARAMS.standard)).toEqual({ min: 12, max: 24 });
  });

  it('ODD_PARAMS：退房 30 到 60 分钟，续住 15 到 30 分钟（基础分钟数和系数都从参数读）', () => {
    expect(cleaningRange('departure', ODD_PARAMS)).toEqual({ min: 30, max: 60 });
    expect(cleaningRange('stayover', ODD_PARAMS)).toEqual({ min: 15, max: 30 });
  });
});

/** 随机改动和"一班的时间"有关的参数：贵宾时限、延迟退房、休息、摘牌、目标下班、强制下班。 */
const paramsArb = fc
  .record({
    hardStop: fc.integer({ min: 120, max: 600 }),
    vips: fc.array(fc.integer({ min: 0, max: 600 }), { maxLength: 5 }),
    late: fc.integer({ min: 0, max: 600 }),
    target: fc.integer({ min: 0, max: 600 }),
    restFrom: fc.integer({ min: 0, max: 600 }),
    restLength: fc.integer({ min: 1, max: 300 }),
    liftFrom: fc.integer({ min: 0, max: 600 }),
    liftLength: fc.integer({ min: 1, max: 300 }),
  })
  .map(({ hardStop, vips, late, target, restFrom, restLength, liftFrom, liftLength }): Params => {
    const clamp = (minute: Minute): Minute => Math.min(minute, hardStop);
    const base = PARAMS.standard;
    return deepFreeze({
      ...base,
      shift: {
        ...base.shift,
        hardStop,
        targetFinish: clamp(target),
        breakEarliest: clamp(restFrom),
        breakLatest: clamp(restFrom + restLength),
      },
      checkout: { ...base.checkout, lateCheckout: { ...base.checkout.lateCheckout, at: clamp(late) } },
      dnd: { ...base.dnd, liftFrom: clamp(liftFrom), liftTo: clamp(liftFrom + liftLength) },
      vipDeadlines: vips.map(clamp),
    });
  });

/** 同一行里按顺序排的旗。 */
function lanesOf(flags: readonly OutlineFlag[]): OutlineFlag[][] {
  const lanes: OutlineFlag[][] = [];
  for (const flag of flags) (lanes[flag.lane] ??= []).push(flag);
  return lanes;
}

describe('shiftOutline：任意参数的性质', () => {
  it('小旗：正好是接班、延迟退房、每个贵宾时限、目标下班、只能收工；按时刻排；同一行相邻两面至少隔 FLAG_SPAN；每面都放在能放的最低一行；行数是最高一行加一', () => {
    fc.assert(
      fc.property(paramsArb, (params) => {
        const outline = shiftOutline(params);
        const expected = [
          0,
          params.checkout.lateCheckout.at,
          ...params.vipDeadlines,
          params.shift.targetFinish,
          params.shift.hardStop,
        ].sort((a, b) => a - b);
        expect(outline.flags.map((flag) => flag.at)).toEqual(expected);
        expect(outline.flags.filter((flag) => flag.kind === 'vip')).toHaveLength(params.vipDeadlines.length);
        for (const lane of lanesOf(outline.flags)) {
          expect(lane.length).toBeGreaterThan(0);
          for (let index = 1; index < lane.length; index++) {
            const [previous, current] = [lane[index - 1], lane[index]];
            if (previous === undefined || current === undefined) throw new Error('没有旗');
            expect(current.at - previous.at).toBeGreaterThanOrEqual(FLAG_SPAN);
          }
        }
        // 放在第 L 行，说明比它低的每一行里，它前面最后一面旗离它都不到 FLAG_SPAN。
        for (const [index, flag] of outline.flags.entries()) {
          const before = outline.flags.slice(0, index);
          for (let lower = 0; lower < flag.lane; lower++) {
            const last = before.filter((other) => other.lane === lower).at(-1);
            if (last === undefined) throw new Error(`第 ${lower} 行是空的，旗却放到了第 ${flag.lane} 行`);
            expect(flag.at - last.at).toBeLessThan(FLAG_SPAN);
          }
        }
        expect(outline.lanes).toBe(Math.max(...outline.flags.map((flag) => flag.lane)) + 1);
      }),
      { numRuns: 300 },
    );
  });

  it('竖的时间表：时刻严格递增；每条里的事按 ENTRY_ORDER 排、不重复；全部 (时刻, 事) 正好是旗、两段的头尾和 breakLatest', () => {
    fc.assert(
      fc.property(paramsArb, (params) => {
        const outline = shiftOutline(params);
        const ats = outline.entries.map((entry) => entry.at);
        for (let index = 1; index < ats.length; index++) expect(ats[index]).toBeGreaterThan(ats[index - 1] ?? -1);
        for (const entry of outline.entries) {
          expect(entry.kinds.length).toBeGreaterThan(0);
          expect(entry.kinds).toEqual(ENTRY_ORDER.filter((kind) => entry.kinds.includes(kind)));
        }
        const pairs = (list: readonly { readonly at: Minute; readonly kind: EntryKind }[]): string[] =>
          [...new Set(list.map(({ at, kind }) => `${at}:${kind}`))].sort();
        const listed = outline.entries.flatMap((entry) => entry.kinds.map((kind) => ({ at: entry.at, kind })));
        const expected = [
          ...outline.flags.map(({ at, kind }) => ({ at, kind })),
          { at: params.shift.breakEarliest, kind: 'restFrom' as const },
          { at: params.dnd.liftFrom, kind: 'liftFrom' as const },
          { at: params.dnd.liftTo, kind: 'liftTo' as const },
          { at: params.shift.breakLatest, kind: 'breakLatest' as const },
        ];
        expect(pairs(listed)).toEqual(pairs(expected));
        expect(listed).toHaveLength(pairs(expected).length);
      }),
      { numRuns: 300 },
    );
  });

  it('两段、轴的右端和整点照抄参数；不修改传入的参数（参数深度冻结）', () => {
    fc.assert(
      fc.property(paramsArb, (params) => {
        const outline = shiftOutline(params);
        expect(outline.end).toBe(params.shift.hardStop);
        expect(outline.hours).toEqual(hourTicks(params.shift.hardStop));
        expect(outline.rest).toEqual({ from: params.shift.breakEarliest, to: params.shift.breakLatest });
        expect(outline.lift).toEqual({ from: params.dnd.liftFrom, to: params.dnd.liftTo });
      }),
      { numRuns: 100 },
    );
  });

  it('半点：都在 0 和 end 之间（不含两端），钟面上是 30 分；和整点合起来每 30 分钟一个，第一个不晚于 30，最后一个离 end 不超过 30', () => {
    fc.assert(
      fc.property(paramsArb, (params) => {
        const outline = shiftOutline(params);
        for (const minute of outline.halves) {
          expect(minute).toBeGreaterThan(0);
          expect(minute).toBeLessThan(outline.end);
          expect((SHIFT_START_OF_DAY + minute) % 60).toBe(30);
        }
        const ticks = [...outline.hours, ...outline.halves].sort((a, b) => a - b);
        expect(ticks.length).toBeGreaterThan(0);
        for (let index = 1; index < ticks.length; index++) expect((ticks[index] ?? 0) - (ticks[index - 1] ?? 0)).toBe(30);
        expect(ticks[0]).toBeLessThanOrEqual(30);
        expect(outline.end - (ticks.at(-1) ?? 0)).toBeLessThanOrEqual(30);
      }),
      { numRuns: 100 },
    );
  });

  it('自检：随机参数里有分到两行以上的，有同一时刻好几件事的', () => {
    let multiLane = 0;
    let shared = 0;
    fc.assert(
      fc.property(paramsArb, (params) => {
        const outline = shiftOutline(params);
        if (outline.lanes > 1) multiLane++;
        if (outline.entries.some((entry) => entry.kinds.length > 1)) shared++;
      }),
      { numRuns: 300, seed: 20261213 },
    );
    expect(multiLane).toBeGreaterThan(0);
    expect(shared).toBeGreaterThan(0);
  });
});
