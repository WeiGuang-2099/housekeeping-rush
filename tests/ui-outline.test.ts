/**
 * "怎么玩"里"一班的时间"画什么（src/ui/outline.ts）：三档和 ODD_PARAMS 钉住，今天要赶的车早、晚、正好在只能收工的时刻各什么样
 * （更晚时轴画到它），任意参数和任意一班车的性质（小旗分行、竖的时间表、半点的刻度），以及打扫的分钟数。
 * 客人类型那几行的数（clueHints）：三档和 ODD_PARAMS 钉住；百分数和乱不乱的界线两侧；任意参数的性质；和 generate 掷出来的
 * 世界对得上（出门时刻落在说的时段里，说都在的都在，在房里的比例接近说的百分数）。
 */

import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  generate,
  PARAMS,
  SHIFT_START_OF_DAY,
  type MessDistribution,
  type Minute,
  type Params,
  type RoomTruth,
} from '../src/engine';
import {
  chancePercent,
  cleaningRange,
  clueHints,
  DEPARTURE_CLUES,
  ENTRY_ORDER,
  FLAG_SPAN,
  MESS_HEAVY,
  MESS_SLACK,
  messLean,
  messPermille,
  shiftOutline,
  STAY_CLUES,
  type ClueHints,
  type EntryKind,
  type MessLean,
  type OutlineFlag,
} from '../src/ui/outline';
import { hourTicks } from '../src/ui/timelineModel';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze, TIERS } from './helpers/play';

describe('shiftOutline：三档和 ODD_PARAMS 钉住', () => {
  const standardEntries = [
    { at: 0, kinds: ['start'] },
    { at: 120, kinds: ['restFrom'] },
    { at: 150, kinds: ['liftFrom'] },
    { at: 210, kinds: ['lateCheckout'] },
    { at: 270, kinds: ['vip'] },
    { at: 330, kinds: ['vip', 'liftTo'] },
    { at: 360, kinds: ['breakLatest'] },
    { at: 450, kinds: ['bus'] },
    { at: 510, kinds: ['hardStop'] },
  ];

  it('标准档，赶 16:00 的车：轴到 17:00，整点 09:00 到 16:00，半点 09:30 到 16:30；休息 10:30 到 14:30，摘牌 11:00 到 14:00；六面旗都在一行；14:00 那一条是贵宾时限加摘牌结束', () => {
    const outline = shiftOutline(PARAMS.standard, 450);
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
      { kind: 'bus', at: 450, lane: 0 },
      { kind: 'hardStop', at: 510, lane: 0 },
    ]);
    expect(outline.lanes).toBe(1);
    expect(outline.entries).toEqual(standardEntries);
  });

  it('要赶的车是哪一班就画在哪儿，别的不变：15:40 的在同一行；16:40 的离 17:00 不到 FLAG_SPAN，只能收工那面旗换到第二行', () => {
    const early = shiftOutline(PARAMS.standard, 430);
    expect(early.end).toBe(510);
    expect(early.flags.slice(-2)).toEqual([
      { kind: 'bus', at: 430, lane: 0 },
      { kind: 'hardStop', at: 510, lane: 0 },
    ]);
    expect(early.entries.slice(0, -2)).toEqual(standardEntries.slice(0, -2));
    const close = shiftOutline(PARAMS.standard, 490);
    expect(close.end).toBe(510);
    expect(close.flags.slice(-2)).toEqual([
      { kind: 'bus', at: 490, lane: 0 },
      { kind: 'hardStop', at: 510, lane: 1 },
    ]);
    expect(close.lanes).toBe(2);
  });

  it('要赶的车正好 17:00：和只能收工同一时刻，车在前，合成一条；轴还是到 17:00', () => {
    const outline = shiftOutline(PARAMS.standard, 510);
    expect(outline.end).toBe(510);
    expect(outline.flags.slice(-2)).toEqual([
      { kind: 'bus', at: 510, lane: 0 },
      { kind: 'hardStop', at: 510, lane: 1 },
    ]);
    expect(outline.entries.at(-1)).toEqual({ at: 510, kinds: ['bus', 'hardStop'] });
  });

  it('要赶的车晚于 17:00：轴画到它，17:00 成了一个整点，只能收工在前、车在后', () => {
    const outline = shiftOutline(PARAMS.standard, 530);
    expect(outline.end).toBe(530);
    expect(outline.hours).toEqual([30, 90, 150, 210, 270, 330, 390, 450, 510]);
    expect(outline.halves).toEqual([60, 120, 180, 240, 300, 360, 420, 480]);
    expect(outline.flags.slice(-2)).toEqual([
      { kind: 'hardStop', at: 510, lane: 0 },
      { kind: 'bus', at: 530, lane: 1 },
    ]);
    expect(outline.entries.slice(-2)).toEqual([
      { at: 510, kinds: ['hardStop'] },
      { at: 530, kinds: ['bus'] },
    ]);
  });

  it('紧档和标准档画得一样（两档只差布草车）', () => {
    expect(shiftOutline(PARAMS.tight, 450)).toEqual(shiftOutline(PARAMS.standard, 450));
  });

  it('周末档：三个贵宾 13:00、13:30、14:00；13:30 离 13:00 不到 FLAG_SPAN，放到第二行，14:00 回到第一行', () => {
    const outline = shiftOutline(PARAMS.weekend, 450);
    expect(outline.flags.filter((flag) => flag.kind === 'vip')).toEqual([
      { kind: 'vip', at: 270, lane: 0 },
      { kind: 'vip', at: 300, lane: 1 },
      { kind: 'vip', at: 330, lane: 0 },
    ]);
    expect(outline.lanes).toBe(2);
    expect(outline.entries.find((entry) => entry.at === 300)).toEqual({ at: 300, kinds: ['vip'] });
  });

  it('ODD_PARAMS：时刻都从参数读（轴到 16:30，右端不画半点；休息 10:10 到 13:30，贵宾 12:40 和 12:00 的延迟退房隔 40 分钟，分到两行）', () => {
    const outline = shiftOutline(ODD_PARAMS, 400);
    expect(outline.end).toBe(480);
    expect(outline.hours).toEqual(hourTicks(480));
    expect(outline.halves).toEqual([60, 120, 180, 240, 300, 360, 420]);
    expect(outline.rest).toEqual({ from: 100, to: 300 });
    expect(outline.lift).toEqual({ from: ODD_PARAMS.dnd.liftFrom, to: ODD_PARAMS.dnd.liftTo });
    expect(outline.flags).toEqual([
      { kind: 'start', at: 0, lane: 0 },
      { kind: 'lateCheckout', at: 210, lane: 0 },
      { kind: 'vip', at: 250, lane: 1 },
      { kind: 'bus', at: 400, lane: 0 },
      { kind: 'hardStop', at: 480, lane: 0 },
    ]);
    expect(outline.lanes).toBe(2);
    expect(outline.entries.map((entry) => entry.at)).toEqual([0, 100, 150, 210, 250, 300, 330, 400, 480]);
  });

  it('正好隔 FLAG_SPAN 的两面旗放在同一行，差一分钟就分到两行', () => {
    const at = (gap: Minute): Params =>
      deepFreeze({ ...PARAMS.standard, vipDeadlines: [PARAMS.standard.checkout.lateCheckout.at + gap] });
    expect(shiftOutline(at(FLAG_SPAN), 450).flags.map((flag) => flag.lane)).toEqual([0, 0, 0, 0, 0]);
    expect(shiftOutline(at(FLAG_SPAN), 450).lanes).toBe(1);
    expect(shiftOutline(at(FLAG_SPAN - 1), 450).flags.map((flag) => flag.lane)).toEqual([0, 0, 1, 0, 0]);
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
      'bus',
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

/** 随机改动和"一班的时间"有关的参数（贵宾时限、延迟退房、休息、摘牌、强制下班），和今天要赶的车（可以晚于强制下班）。 */
const outlineArb = fc
  .record({
    hardStop: fc.integer({ min: 120, max: 600 }),
    vips: fc.array(fc.integer({ min: 0, max: 600 }), { maxLength: 5 }),
    late: fc.integer({ min: 0, max: 600 }),
    line: fc.integer({ min: 0, max: 700 }),
    restFrom: fc.integer({ min: 0, max: 600 }),
    restLength: fc.integer({ min: 1, max: 300 }),
    liftFrom: fc.integer({ min: 0, max: 600 }),
    liftLength: fc.integer({ min: 1, max: 300 }),
  })
  .map(({ hardStop, vips, late, line, restFrom, restLength, liftFrom, liftLength }): { readonly params: Params; readonly line: Minute } => {
    const clamp = (minute: Minute): Minute => Math.min(minute, hardStop);
    const base = PARAMS.standard;
    const params: Params = deepFreeze({
      ...base,
      shift: {
        ...base.shift,
        hardStop,
        breakEarliest: clamp(restFrom),
        breakLatest: clamp(restFrom + restLength),
      },
      checkout: { ...base.checkout, lateCheckout: { ...base.checkout.lateCheckout, at: clamp(late) } },
      dnd: { ...base.dnd, liftFrom: clamp(liftFrom), liftTo: clamp(liftFrom + liftLength) },
      vipDeadlines: vips.map(clamp),
    });
    return { params, line };
  });

/** 同一行里按顺序排的旗。 */
function lanesOf(flags: readonly OutlineFlag[]): OutlineFlag[][] {
  const lanes: OutlineFlag[][] = [];
  for (const flag of flags) (lanes[flag.lane] ??= []).push(flag);
  return lanes;
}

describe('shiftOutline：任意参数的性质', () => {
  it('小旗：正好是接班、延迟退房、每个贵宾时限、要赶的车、只能收工；按时刻排；同一行相邻两面至少隔 FLAG_SPAN；每面都放在能放的最低一行；行数是最高一行加一', () => {
    fc.assert(
      fc.property(outlineArb, ({ params, line }) => {
        const outline = shiftOutline(params, line);
        const expected = [
          0,
          params.checkout.lateCheckout.at,
          ...params.vipDeadlines,
          line,
          params.shift.hardStop,
        ].sort((a, b) => a - b);
        expect(outline.flags.map((flag) => flag.at)).toEqual(expected);
        expect(outline.flags.filter((flag) => flag.kind === 'vip')).toHaveLength(params.vipDeadlines.length);
        expect(outline.flags.filter((flag) => flag.kind === 'bus').map((flag) => flag.at)).toEqual([line]);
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
      fc.property(outlineArb, ({ params, line }) => {
        const outline = shiftOutline(params, line);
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

  it('两段照抄参数，轴的右端是只能收工和要赶的车里晚的那个，整点画到右端；不修改传入的参数（参数深度冻结）', () => {
    fc.assert(
      fc.property(outlineArb, ({ params, line }) => {
        const outline = shiftOutline(params, line);
        const end = line > params.shift.hardStop ? line : params.shift.hardStop;
        expect(outline.end).toBe(end);
        expect(outline.hours).toEqual(hourTicks(end));
        expect(outline.rest).toEqual({ from: params.shift.breakEarliest, to: params.shift.breakLatest });
        expect(outline.lift).toEqual({ from: params.dnd.liftFrom, to: params.dnd.liftTo });
      }),
      { numRuns: 100 },
    );
  });

  it('半点：都在 0 和 end 之间（不含两端），钟面上是 30 分；和整点合起来每 30 分钟一个，第一个不晚于 30，最后一个离 end 不超过 30', () => {
    fc.assert(
      fc.property(outlineArb, ({ params, line }) => {
        const outline = shiftOutline(params, line);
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

  it('自检：随机参数里有分到两行以上的，有同一时刻好几件事的，有要赶的车晚于只能收工的', () => {
    let multiLane = 0;
    let shared = 0;
    let late = 0;
    fc.assert(
      fc.property(outlineArb, ({ params, line }) => {
        const outline = shiftOutline(params, line);
        if (outline.lanes > 1) multiLane++;
        if (outline.entries.some((entry) => entry.kinds.length > 1)) shared++;
        if (line > params.shift.hardStop) late++;
      }),
      { numRuns: 300, seed: 20261213 },
    );
    expect(multiLane).toBeGreaterThan(0);
    expect(shared).toBeGreaterThan(0);
    expect(late).toBeGreaterThan(20);
    expect(late).toBeLessThan(280);
  });
});

/** 标准档的客人类型（紧档相同）：退房房的线索只管乱不乱。 */
const STANDARD_HINTS: ClueHints = {
  stay: [
    { clue: 'business', inRoom: 30, leave: { from: 0, to: 60 }, mess: 'tidier' },
    { clue: 'tourist', inRoom: 70, leave: { from: 15, to: 150 }, mess: 'messier' },
    { clue: 'family', inRoom: 85, leave: { from: 45, to: 180 }, mess: 'messy' },
    { clue: 'longStay', inRoom: 90, leave: { from: 150, to: 270 }, mess: 'usual' },
  ],
  departure: [
    { clue: 'oneNight', mess: 'usual' },
    { clue: 'threeNightsPlus', mess: 'messier' },
    { clue: 'partyOrFamily', mess: 'messy' },
  ],
};

describe('clueHints：三档和 ODD_PARAMS 钉住', () => {
  it('标准档：开工时在房里三成、七成、八成五、九成，出门的时段照抄线索表；乱不乱四档都有', () => {
    expect(clueHints(PARAMS.standard)).toEqual(STANDARD_HINTS);
  });

  it('紧档和标准档一样（两档只差布草车）', () => {
    expect(clueHints(PARAMS.tight)).toEqual(STANDARD_HINTS);
  });

  it('周末档：在房里的机会都加 inRoomBoost（家庭和长住到顶，都在），出门的时段整体推迟 leaveDelay；乱不乱和标准档相同', () => {
    expect(PARAMS.weekend.guests).toEqual({ leaveDelay: 30, inRoomBoost: 0.15 });
    expect(clueHints(PARAMS.weekend)).toEqual({
      stay: [
        { clue: 'business', inRoom: 45, leave: { from: 30, to: 90 }, mess: 'tidier' },
        { clue: 'tourist', inRoom: 85, leave: { from: 45, to: 180 }, mess: 'messier' },
        { clue: 'family', inRoom: 100, leave: { from: 75, to: 210 }, mess: 'messy' },
        { clue: 'longStay', inRoom: 100, leave: { from: 180, to: 300 }, mess: 'usual' },
      ],
      departure: STANDARD_HINTS.departure,
    });
  });

  it('ODD_PARAMS：线索表同标准档，脏乱系数换了（0.75、1.25、1.5），乱不乱跟着系数变', () => {
    expect(ODD_PARAMS.stayClues).toBe(PARAMS.standard.stayClues);
    expect(clueHints(ODD_PARAMS)).toEqual({
      stay: [
        { clue: 'business', inRoom: 30, leave: { from: 0, to: 60 }, mess: 'tidier' },
        { clue: 'tourist', inRoom: 70, leave: { from: 15, to: 150 }, mess: 'tidier' },
        { clue: 'family', inRoom: 85, leave: { from: 45, to: 180 }, mess: 'messier' },
        { clue: 'longStay', inRoom: 90, leave: { from: 150, to: 270 }, mess: 'tidier' },
      ],
      departure: [
        { clue: 'oneNight', mess: 'tidier' },
        { clue: 'threeNightsPlus', mess: 'usual' },
        { clue: 'partyOrFamily', mess: 'messier' },
      ],
    });
  });

  it('打扫时间的期望比普通多或少千分之几：标准档和 ODD_PARAMS 的七条线索', () => {
    const permilles = (params: Params): number[] => [
      ...STAY_CLUES.map((clue) => messPermille(params.stayClues[clue].mess, params)),
      ...DEPARTURE_CLUES.map((clue) => messPermille(params.departureClues[clue].mess, params)),
    ];
    // 商务、游客、家庭、长住；住一晚、住三晚以上、聚会或家庭。
    expect(permilles(PARAMS.standard)).toEqual([-40, 100, 280, 0, -20, 180, 350]);
    expect(permilles(ODD_PARAMS)).toEqual([-180, -50, 60, -100, -140, 10, 100]);
  });

  it('两张线索的列表正好是线索表的键，各不重复（少写一种，"三种房间"里就少一行）', () => {
    for (const params of [PARAMS.standard, PARAMS.tight, PARAMS.weekend, ODD_PARAMS]) {
      expect([...STAY_CLUES].sort()).toEqual(Object.keys(params.stayClues).sort());
      expect([...DEPARTURE_CLUES].sort()).toEqual(Object.keys(params.departureClues).sort());
    }
    expect(new Set(STAY_CLUES).size).toBe(STAY_CLUES.length);
    expect(new Set(DEPARTURE_CLUES).size).toBe(DEPARTURE_CLUES.length);
  });
});

describe('乱不乱和百分数的界线', () => {
  /** 标准档的系数下，一条线索的脏乱分布。 */
  const dist = (tidy: number, normal: number, disaster: number): MessDistribution => ({ tidy, normal, disaster });

  it('界线是千分之 30 和 250；正好在界线上的算进去，差千分之一就不算（标准档的系数，0.8、1.0、1.6）', () => {
    expect([MESS_SLACK, MESS_HEAVY]).toEqual([30, 250]);
    const cases: readonly (readonly [MessDistribution, number, MessLean])[] = [
      [dist(0.15, 0.85, 0), -30, 'tidier'],
      [dist(0.145, 0.855, 0), -29, 'usual'],
      [dist(0, 1, 0), 0, 'usual'],
      [dist(0.005, 0.945, 0.05), 29, 'usual'],
      [dist(0, 0.95, 0.05), 30, 'messier'],
      [dist(0.255, 0.245, 0.5), 249, 'messier'],
      [dist(0.25, 0.25, 0.5), 250, 'messy'],
      [dist(1, 0, 0), -200, 'tidier'],
      [dist(0, 0, 1), 600, 'messy'],
    ];
    for (const [mess, permille, lean] of cases) {
      expect(messPermille(mess, PARAMS.standard), JSON.stringify(mess)).toBe(permille);
      expect(messLean(mess, PARAMS.standard), JSON.stringify(mess)).toBe(lean);
    }
  });

  it('比的是普通那一档的系数：同一个分布，系数换了，千分之几跟着变', () => {
    // 七成普通、三成灾难：标准档多 180，系数换成 0.5、1、1.2 只多 60，换成 0.75、1.25、1.5 只多 60。
    const mess = dist(0, 0.7, 0.3);
    expect(messPermille(mess, PARAMS.standard)).toBe(180);
    const flat: Params = { ...PARAMS.standard, messMultiplier: { tidy: 0.5, normal: 1, disaster: 1.2 } };
    expect(messPermille(mess, flat)).toBe(60);
    expect(messLean(mess, flat)).toBe('messier');
    expect(messPermille(mess, ODD_PARAMS)).toBe(60);
  });

  it('chancePercent：夹到 0 到 1 再四舍五入成整数；夹完不是 0 和 1 的不舍成 0 和 100', () => {
    const cases: readonly (readonly [number, number])[] = [
      [-0.2, 0],
      [0, 0],
      [Number.MIN_VALUE, 1],
      [0.004, 1],
      [0.016, 2],
      [0.3, 30],
      [0.3 + 0.15, 45],
      [0.85, 85],
      [0.994, 99],
      [0.996, 99],
      [0.9999, 99],
      [0.85 + 0.15, 100],
      [1, 100],
      [0.9 + 0.15, 100],
    ];
    for (const [chance, percent] of cases) expect(chancePercent(chance), String(chance)).toBe(percent);
    // 浮点数加出来的 0.44999999999999996 也是 45；0.996 四舍五入是 100，可它不是都在。
    expect(0.3 + 0.15).not.toBe(0.45);
    expect(Math.round(0.996 * 100)).toBe(100);
  });
});

/** 一种脏乱分布：三个非负整数按比例换成概率，和为 1（差一点浮点误差）。 */
const distributionArb: fc.Arbitrary<MessDistribution> = fc
  .tuple(fc.nat({ max: 100 }), fc.nat({ max: 100 }), fc.nat({ max: 100 }))
  .filter(([tidy, normal, disaster]) => tidy + normal + disaster > 0)
  .map(([tidy, normal, disaster]) => {
    const sum = tidy + normal + disaster;
    return { tidy: tidy / sum, normal: normal / sum, disaster: disaster / sum };
  });

/** 开工时在房里的机会：常见的整数成、0 和 1，或者 0 到 1 之间任意一个数。 */
const chanceArb = fc.oneof(fc.constantFrom(0, 0.05, 0.3, 0.85, 1), fc.double({ min: 0, max: 1, noNaN: true }));

/** 续住的一种线索：在房里的机会、出门的时段（至少 1 分钟）、脏乱分布。share 不影响这几行，随便填。 */
const stayClueArb = fc
  .record({
    inRoomAtStart: chanceArb,
    leaveFrom: fc.integer({ min: 0, max: 300 }),
    length: fc.integer({ min: 1, max: 200 }),
    mess: distributionArb,
  })
  .map(({ inRoomAtStart, leaveFrom, length, mess }) => ({ share: 0.25, inRoomAtStart, leaveFrom, leaveTo: leaveFrom + length, mess }));

const departureClueArb = distributionArb.map((mess) => ({ share: 1 / 3, mess }));

/** 随机改动线索表、客人的推迟和加成、脏乱系数（整洁不大于普通，普通不大于灾难）。 */
const clueParamsArb = fc
  .record({
    stay: fc.record({ business: stayClueArb, tourist: stayClueArb, family: stayClueArb, longStay: stayClueArb }),
    departure: fc.record({ oneNight: departureClueArb, threeNightsPlus: departureClueArb, partyOrFamily: departureClueArb }),
    leaveDelay: fc.integer({ min: 0, max: 120 }),
    inRoomBoost: fc.oneof(fc.constant(0), fc.double({ min: -0.3, max: 0.6, noNaN: true })),
    tidy: fc.integer({ min: 1, max: 100 }),
    normal: fc.integer({ min: 0, max: 100 }),
    disaster: fc.integer({ min: 0, max: 100 }),
  })
  .map(
    ({ stay, departure, leaveDelay, inRoomBoost, tidy, normal, disaster }): Params =>
      deepFreeze({
        ...PARAMS.standard,
        stayClues: stay,
        departureClues: departure,
        guests: { leaveDelay, inRoomBoost },
        messMultiplier: { tidy: tidy / 100, normal: (tidy + normal) / 100, disaster: (tidy + normal + disaster) / 100 },
      }),
  );

describe('clueHints：任意参数的性质', () => {
  it('顺序是 STAY_CLUES、DEPARTURE_CLUES；出门的时段是线索表的时段整体推迟 leaveDelay；不修改传入的参数（深度冻结）', () => {
    fc.assert(
      fc.property(clueParamsArb, (params) => {
        const hints = clueHints(params);
        expect(hints.stay.map((hint) => hint.clue)).toEqual(STAY_CLUES);
        expect(hints.departure.map((hint) => hint.clue)).toEqual(DEPARTURE_CLUES);
        for (const hint of hints.stay) {
          const { leaveFrom, leaveTo } = params.stayClues[hint.clue];
          expect(hint.leave).toEqual({ from: leaveFrom + params.guests.leaveDelay, to: leaveTo + params.guests.leaveDelay });
        }
      }),
      { numRuns: 200 },
    );
  });

  it('百分数：0 到 100 的整数；100 正好是加成以后不小于 1，0 正好是不大于 0；其余离真的机会不超过一个百分点', () => {
    fc.assert(
      fc.property(clueParamsArb, (params) => {
        for (const hint of clueHints(params).stay) {
          const chance = params.stayClues[hint.clue].inRoomAtStart + params.guests.inRoomBoost;
          expect(Number.isInteger(hint.inRoom)).toBe(true);
          expect(hint.inRoom === 100).toBe(chance >= 1);
          expect(hint.inRoom === 0).toBe(chance <= 0);
          // 最小的正数（Number.MIN_VALUE）是 1，差出来的正好是一个百分点。
          if (chance > 0 && chance < 1) expect(Math.abs(hint.inRoom - chance * 100)).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('乱不乱：千分之几是期望比普通的系数多出的千分比，四舍五入；四档按两条界线分；退房、续住同一个算法', () => {
    fc.assert(
      fc.property(clueParamsArb, (params) => {
        const { messMultiplier } = params;
        const hints = clueHints(params);
        const pairs = [
          ...hints.stay.map((hint) => [params.stayClues[hint.clue].mess, hint.mess] as const),
          ...hints.departure.map((hint) => [params.departureClues[hint.clue].mess, hint.mess] as const),
        ];
        for (const [mess, lean] of pairs) {
          const expected = mess.tidy * messMultiplier.tidy + mess.normal * messMultiplier.normal + mess.disaster * messMultiplier.disaster;
          const permille = messPermille(mess, params);
          expect(Math.abs(permille - (expected / messMultiplier.normal - 1) * 1000)).toBeLessThanOrEqual(0.5 + 1e-6);
          const band: MessLean =
            permille >= MESS_HEAVY ? 'messy' : permille >= MESS_SLACK ? 'messier' : permille <= -MESS_SLACK ? 'tidier' : 'usual';
          expect(lean).toBe(band);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('把一份整洁挪成灾难，不会变得更整洁（系数整洁不大于普通、普通不大于灾难时）', () => {
    const order: readonly MessLean[] = ['tidier', 'usual', 'messier', 'messy'];
    fc.assert(
      fc.property(clueParamsArb, fc.integer({ min: 1, max: 100 }), (params, part) => {
        for (const clue of DEPARTURE_CLUES) {
          const mess = params.departureClues[clue].mess;
          const moved = Math.min(mess.tidy, part / 100);
          const messier = { tidy: mess.tidy - moved, normal: mess.normal, disaster: mess.disaster + moved };
          expect(messPermille(messier, params)).toBeGreaterThanOrEqual(messPermille(mess, params));
          expect(order.indexOf(messLean(messier, params))).toBeGreaterThanOrEqual(order.indexOf(messLean(mess, params)));
        }
      }),
      { numRuns: 200 },
    );
  });

  it('自检：随机参数里四档乱不乱都有，也有都在、都不在和不到一成的', () => {
    const leans = new Set<MessLean>();
    let all = 0;
    let none = 0;
    let under = 0;
    fc.assert(
      fc.property(clueParamsArb, (params) => {
        const hints = clueHints(params);
        for (const hint of [...hints.stay, ...hints.departure]) leans.add(hint.mess);
        for (const hint of hints.stay) {
          if (hint.inRoom === 100) all++;
          if (hint.inRoom === 0) none++;
          if (hint.inRoom > 0 && hint.inRoom < 10) under++;
        }
      }),
      { numRuns: 300, seed: 20261214 },
    );
    expect([...leans].sort()).toEqual(['messier', 'messy', 'tidier', 'usual']);
    expect(all).toBeGreaterThan(0);
    expect(none).toBeGreaterThan(0);
    expect(under).toBeGreaterThan(0);
  });
});

/** 4 个标准差：每一档几千间房，偶然超出的机会可以不计。 */
const SIGMAS = 4;

describe.each(TIERS)('clueHints 和 generate 掷出来的世界对得上：%s 档，400 个固定种子', (tier) => {
  const params = PARAMS[tier];
  const hints = clueHints(params);
  // 续住房和请勿打扰房：都带续住的线索，出门时刻的掷法相同。
  let guestRooms: RoomTruth[] = [];

  beforeAll(() => {
    guestRooms = Array.from({ length: 400 }, (_, index) => generate(`hints-${tier}-${index}`, params).rooms)
      .flat()
      .filter((room) => room.kind !== 'departure');
  });

  it('每间房的客人要么开工前出门，要么在这种线索说的 [from, to) 里出门；说都在的，一间都没有开工前出门', () => {
    for (const hint of hints.stay) {
      const rooms = guestRooms.filter((room) => room.clue === hint.clue);
      expect(rooms.length, hint.clue).toBeGreaterThan(100);
      for (const room of rooms) {
        const left = room.availableFrom === params.shift.beforeStart;
        const inWindow = room.availableFrom >= hint.leave.from && room.availableFrom < hint.leave.to;
        expect(left || inWindow, `${hint.clue} ${room.availableFrom}`).toBe(true);
        if (hint.inRoom === 100) expect(left, `${hint.clue} 说都在`).toBe(false);
      }
    }
  });

  it('开工时在房里的比例接近说的百分数', () => {
    for (const hint of hints.stay) {
      const rooms = guestRooms.filter((room) => room.clue === hint.clue);
      const inRoom = rooms.filter((room) => room.availableFrom >= 0).length;
      const p = hint.inRoom / 100;
      const tolerance = SIGMAS * Math.sqrt((p * (1 - p)) / rooms.length);
      expect(Math.abs(inRoom / rooms.length - p), `${hint.clue}：${inRoom}/${rooms.length}`).toBeLessThanOrEqual(tolerance);
    }
  });
});
