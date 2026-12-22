/**
 * 本机成绩（src/ui/records.ts）的性质测试：随机的一串"某一班玩完一次"（几个种子、档和版本，成绩随机），和一个照定义直接算的
 * 模型对照。
 *
 * 1. 对照模型：每一班（种子加档）记着它当前的版本和这个版本下的成绩列表；版本换了就清空重来，被挤出成绩簿（不在最近玩完的
 *    MAX_RECORDS 班里）就删掉。一次成绩有三种：有成绩没违规、有成绩记了违规、判负。addPlay 给出的第几次、第一次、以前最好的
 *    一次（有成绩、没违规的里最早的那一次里先玩的，一次都没有是 null）、stale，成绩簿里每一班的记录（plays、first、best、
 *    last），都和模型一致；成绩簿里的班按最近玩完的顺序排，正好是模型里的那几班。
 * 2. 成绩簿里的记录都说得通（isShiftRecord），写出去再读回来不变（serializeBook、parseBook）。
 * 3. parseBook 不管给什么字符串（任意串、任意 JSON、格式 1 和格式 2 加随便的记录）都不抛错，读出来的成绩簿是格式 2，
 *    里面的记录都说得通、没有重复的班、不超过上限。格式 1 存的说得通的成绩簿读出来就是每一次都当没违规的那一本。
 * 4. recordPlay 在假存储上连着记，和直接用 addPlay 一样；首页（readHome）读到的和 homeRecordOf 一样。没有存储时把交回的
 *    pending 一路交回去，也和直接用 addPlay 一样（saved 为 false），首页看 pending。
 * 5. fnv1a 总是 8 位十六进制。
 * 6. 自检：随机的序列确实走到了几种情形（练习、新的最好、一样早、stale、挤掉最久没玩的、判负、违规、没有最好的一次）。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Tier } from '../src/engine';
import {
  addPlay,
  countsForBest,
  EMPTY_BOOK,
  fnv1a,
  homeRecordOf,
  isShiftRecord,
  MAX_RECORDS,
  parseBook,
  readHome,
  recordPlay,
  RECORDS_KEY,
  serializeBook,
  type BestPlay,
  type PlayOutcome,
  type PlayResult,
  type RecordBook,
  type RecordKey,
  type ScoredPlay,
} from '../src/ui/records';
import { memoryStore } from './helpers/language';
import { RUNS, TIERS } from './helpers/play';

/** 一次玩完：哪一班（种子编号、档）、哪个版本（编号）、成绩。 */
interface Play {
  readonly seed: number;
  readonly tier: Tier;
  readonly version: number;
  readonly result: PlayResult;
}

/** 有成绩的一次：大多没违规。 */
const scoredArb = fc.record({
  kind: fc.constant('scored' as const),
  finish: fc.integer({ min: 0, max: 1500 }),
  lead: fc.integer({ min: -800, max: 300 }),
  regret: fc.integer({ min: -30, max: 900 }),
  violation: fc.oneof({ arbitrary: fc.constant(false), weight: 3 }, { arbitrary: fc.constant(true), weight: 1 }),
});

/** 一次成绩：有成绩（大多数），或者判负。 */
const resultArb: fc.Arbitrary<PlayResult> = fc.oneof(
  { arbitrary: scoredArb, weight: 5 },
  { arbitrary: fc.constant({ kind: 'failed' as const }), weight: 1 },
);

/**
 * 种子取得少、版本多半是同一个，同一班才会常常重复；一半的成绩等效下班时间取得窄，一样早的才会出现。
 * 数组用 medium 的长度，不然大多只有几次，练习都很少。
 */
function playArb(seeds: number): fc.Arbitrary<Play> {
  return fc.record({
    seed: fc.integer({ min: 0, max: seeds - 1 }),
    tier: fc.constantFrom(...TIERS),
    version: fc.oneof({ arbitrary: fc.constant(0), weight: 4 }, { arbitrary: fc.constant(1), weight: 1 }),
    result: fc.oneof(
      resultArb,
      fc.record({
        kind: fc.constant('scored' as const),
        finish: fc.integer({ min: 450, max: 455 }),
        lead: fc.integer(),
        regret: fc.integer(),
        violation: fc.boolean(),
      }),
    ),
  });
}

/** 一串玩完，长度用 medium。 */
function playsArb(seeds: number, minLength: number, maxLength: number): fc.Arbitrary<Play[]> {
  return fc.array(playArb(seeds), { minLength, maxLength, size: 'medium' });
}

function keyOf(play: Play): RecordKey {
  return { seed: `s${play.seed}`, tier: play.tier, version: `1.${play.version}` };
}

/** 对照模型里的一班：当前版本，和这个版本下按顺序玩完的成绩。 */
interface Model {
  version: string;
  results: PlayResult[];
}

/**
 * 最好的一次：有成绩、没违规的里最早的那一次，一样早的取先玩的（这里另写一遍，不用 records.ts 的 countsForBest）；
 * 返回它的三个数和它是第几次（从 1 数），一次都没有为 null。
 */
function bestOf(results: readonly PlayResult[]): BestPlay | null {
  let best: BestPlay | null = null;
  results.forEach((result, index) => {
    if (result.kind !== 'scored' || result.violation) return;
    if (best === null || result.finish < best.finish) {
      best = { finish: result.finish, lead: result.lead, regret: result.regret, play: index + 1 };
    }
  });
  return best;
}

/**
 * 照定义算的：每一班的模型和最近玩完的顺序（最近的在前）。成绩簿只留最近玩完的 MAX_RECORDS 班：挤掉的班从模型里删掉，
 * 以后再玩从头数，也不算 stale（成绩簿里已经没有它了）。
 */
function simulate(plays: readonly Play[]): { readonly shifts: Map<string, Model>; readonly order: string[] } {
  const shifts = new Map<string, Model>();
  const order: string[] = [];
  for (const play of plays) {
    const key = keyOf(play);
    const id = `${key.seed}|${key.tier}`;
    const model = shifts.get(id);
    if (model === undefined || model.version !== key.version) shifts.set(id, { version: key.version, results: [play.result] });
    else model.results.push(play.result);
    const at = order.indexOf(id);
    if (at >= 0) order.splice(at, 1);
    order.unshift(id);
    for (const gone of order.splice(MAX_RECORDS)) shifts.delete(gone);
  }
  return { shifts, order };
}

/** 照定义算的：这一次玩完时 addPlay 应当给出的结果（before 是这一次以前的模型）。 */
function expectedOutcome(before: Map<string, Model>, play: Play): Omit<PlayOutcome, 'saved'> {
  const key = keyOf(play);
  const id = `${key.seed}|${key.tier}`;
  const model = before.get(id);
  if (model === undefined || model.version !== key.version) {
    return { play: 1, result: play.result, first: play.result, previousBest: null, stale: model !== undefined };
  }
  return {
    play: model.results.length + 1,
    result: play.result,
    first: model.results[0] ?? play.result,
    previousBest: bestOf(model.results),
    stale: false,
  };
}

describe('addPlay 和照定义算的模型一致', () => {
  it.each([
    ['几班常常重复', 4, 60],
    ['班多到挤掉最久没玩的', MAX_RECORDS + 40, MAX_RECORDS + 120],
  ] as const)('%s：每一次的结果、每一班的记录、成绩簿的顺序和条数', (_label, seeds, maxLength) => {
    fc.assert(
      fc.property(playsArb(seeds, 1, maxLength), (plays) => {
        let book: RecordBook = EMPTY_BOOK;
        const history: Play[] = [];
        for (const play of plays) {
          const added = addPlay(book, keyOf(play), play.result);
          expect(added.outcome).toEqual(expectedOutcome(simulate(history).shifts, play));
          book = added.book;
          history.push(play);
        }
        // 成绩簿里的班正好是最近玩完的那几班，按顺序；每一班的记录和模型一致（被挤掉过的从挤掉以后重新数）。
        const { shifts, order } = simulate(history);
        expect(book.shifts.map((record) => `${record.seed}|${record.tier}`)).toEqual(order);
        for (const record of book.shifts) {
          expect(isShiftRecord(record)).toBe(true);
          const model = shifts.get(`${record.seed}|${record.tier}`);
          expect(record.plays).toBe(model?.results.length);
          expect(record.first).toEqual(model?.results[0]);
          expect(record.last).toEqual(model?.results.at(-1));
          expect(record.best).toEqual(bestOf(model?.results ?? []));
        }
        expect(parseBook(serializeBook(book))).toEqual(book);
      }),
      { numRuns: RUNS },
    );
  });

  it('没被挤掉过的班：plays、first、best、last 就是模型里这个版本的成绩算出来的', () => {
    fc.assert(
      fc.property(playsArb(5, 1, 80), (plays) => {
        const book = plays.reduce((current, play) => addPlay(current, keyOf(play), play.result).book, EMPTY_BOOK);
        const { shifts } = simulate(plays);
        for (const record of book.shifts) {
          const model = shifts.get(`${record.seed}|${record.tier}`);
          if (model === undefined) throw new Error('成绩簿里有模型里没有的班');
          expect(record.version).toBe(model.version);
          expect(record.plays).toBe(model.results.length);
          expect(record.first).toEqual(model.results[0]);
          expect(record.last).toEqual(model.results.at(-1));
          expect(record.best).toEqual(bestOf(model.results));
        }
      }),
      { numRuns: RUNS },
    );
  });
});

describe('parseBook 不管给什么都不抛错，读出来的都说得通', () => {
  /** 存着的一次成绩：格式 2 的（有成绩、判负），格式 1 的（只有三个数），或者说不通的。 */
  const looseResult = fc.oneof(
    resultArb,
    fc.record({ finish: fc.integer({ min: 0, max: 1500 }), lead: fc.integer(), regret: fc.integer() }),
    fc.constantFrom({ kind: 'won' }, null, 'text', { kind: 'scored', finish: 1.5, lead: 0, regret: 0, violation: false }),
  );
  /** 成绩簿里的一条，键齐全但值随便取，好让一部分说得通、一部分说不通。 */
  const looseRecord = fc.record({
    seed: fc.oneof(fc.constantFrom('a', 'b', ' a', ''), fc.string({ maxLength: 4 })),
    tier: fc.constantFrom('standard', 'tight', 'weekend', 'hard'),
    version: fc.constantFrom('1.x', '', '2.y'),
    plays: fc.oneof(fc.integer({ min: -1, max: 4 }), fc.constant(1.5)),
    first: looseResult,
    best: fc.oneof(
      fc.constant(null),
      fc.record({ finish: fc.integer({ min: 0, max: 1500 }), lead: fc.integer(), regret: fc.integer(), play: fc.integer({ min: 0, max: 5 }) }),
    ),
    last: looseResult,
  });

  it('任意字符串、任意 JSON、格式 1 和格式 2 加随便的记录：不抛错；不是 null 时是格式 2，记录都说得通、没有重复的班、不超过上限', () => {
    const raw = fc.oneof(
      fc.string(),
      fc.json(),
      fc.tuple(fc.constantFrom(1, 2), fc.array(looseRecord, { maxLength: 12 })).map(([format, shifts]) => JSON.stringify({ format, shifts })),
    );
    fc.assert(
      fc.property(raw, (text) => {
        const book = parseBook(text);
        if (book === null) return;
        expect(book.format).toBe(2);
        expect(book.shifts.length).toBeLessThanOrEqual(MAX_RECORDS);
        const ids = book.shifts.map((record) => `${record.seed}|${record.tier}`);
        expect(new Set(ids).size).toBe(ids.length);
        for (const record of book.shifts) expect(isShiftRecord(record)).toBe(true);
        expect(parseBook(serializeBook(book))).toEqual(book);
      }),
      { numRuns: RUNS * 5 },
    );
  });

  it('只有格式版本是比 2 大的安全整数时才是 null', () => {
    fc.assert(
      fc.property(fc.oneof(fc.integer(), fc.double(), fc.string(), fc.constant(null)), (format) => {
        const book = parseBook(JSON.stringify({ format, shifts: [] }));
        const future = typeof format === 'number' && Number.isSafeInteger(format) && format > 2;
        expect(book === null).toBe(future);
      }),
      { numRuns: RUNS * 3 },
    );
  });

  it('格式 1 存的成绩簿（只有有成绩的几次，三个数）：读出来就是每一次都当没违规的那一本', () => {
    /** 格式 1 写下的样子：每一次成绩只有三个数，不写 kind、violation。 */
    const v1 = (result: PlayResult): unknown =>
      result.kind === 'scored' ? { finish: result.finish, lead: result.lead, regret: result.regret } : result;
    const cleanPlays = playsArb(4, 1, 40).map((plays) => plays.map((play) => ({ ...play, result: cleanOf(play.result) })));
    fc.assert(
      fc.property(cleanPlays, (plays) => {
        const book = plays.reduce((current, play) => addPlay(current, keyOf(play), play.result).book, EMPTY_BOOK);
        const old = {
          format: 1,
          shifts: book.shifts.map((record) => ({ ...record, first: v1(record.first), last: v1(record.last) })),
        };
        expect(parseBook(JSON.stringify(old))).toEqual(book);
      }),
      { numRuns: RUNS },
    );
  });
});

/** 格式 1 的时候只有有成绩、没违规的一次（那时没有事件）：违规的去掉违规，判负的换成一次 470。 */
function cleanOf(result: PlayResult): ScoredPlay {
  return result.kind === 'scored'
    ? { ...result, violation: false }
    : { kind: 'scored', finish: 470, lead: 0, regret: 0, violation: false };
}

describe('recordPlay、readHome 在假存储上', () => {
  it('连着记和直接用 addPlay 一样；每次都写进去了；首页读到的和 homeRecordOf 一样', () => {
    fc.assert(
      fc.property(playsArb(4, 1, 30), fc.integer({ min: 0, max: 3 }), (plays, probe) => {
        const store = memoryStore();
        let book: RecordBook = EMPTY_BOOK;
        for (const play of plays) {
          const added = addPlay(book, keyOf(play), play.result);
          expect(recordPlay(store, keyOf(play), play.result)).toEqual({ outcome: { ...added.outcome, saved: true }, pending: null });
          book = added.book;
          expect(store.items.get(RECORDS_KEY)).toBe(serializeBook(book));
        }
        for (const tier of TIERS) {
          for (const version of [0, 1]) {
            const key = keyOf({ seed: probe, tier, version, result: { kind: 'failed' } });
            expect(readHome(store, key)).toEqual(homeRecordOf(book, key));
          }
        }
      }),
      { numRuns: RUNS },
    );
  });
});

describe('recordPlay 在没有存储时', () => {
  it('交回的 pending 一路交回去：每一次都和直接用 addPlay 一样（只是 saved 为 false），首页看 pending', () => {
    fc.assert(
      fc.property(playsArb(4, 1, 30), (plays) => {
        let book: RecordBook = EMPTY_BOOK;
        let pending: RecordBook | null = null;
        for (const play of plays) {
          const added = addPlay(book, keyOf(play), play.result);
          const recorded = recordPlay(null, keyOf(play), play.result, pending);
          expect(recorded).toEqual({ outcome: { ...added.outcome, saved: false }, pending: added.book });
          book = added.book;
          pending = recorded.pending;
          expect(readHome(null, keyOf(play), pending)).toEqual(homeRecordOf(book, keyOf(play)));
        }
      }),
      { numRuns: RUNS },
    );
  });
});

describe('fnv1a', () => {
  it('任意字符串（含代理项）：8 位十六进制，同一个串两次一样', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (text) => {
        expect(fnv1a(text)).toMatch(/^[0-9a-f]{8}$/);
        expect(fnv1a(text)).toBe(fnv1a(text));
      }),
      { numRuns: RUNS * 3 },
    );
  });
});

describe('自检', () => {
  it('随机的序列走到了练习、新的最好、一样早、stale、挤掉最久没玩的、判负、违规和没有最好的一次', () => {
    const seen = { practice: 0, newBest: 0, tie: 0, stale: 0, evicted: 0, failed: 0, violation: 0, noBest: 0, violationFaster: 0 };
    fc.assert(
      fc.property(playsArb(4, 1, 60), (plays) => {
        let book: RecordBook = EMPTY_BOOK;
        for (const play of plays) {
          const { book: next, outcome } = addPlay(book, keyOf(play), play.result);
          const { result } = play;
          if (outcome.play > 1) seen.practice++;
          if (countsForBest(result) && outcome.previousBest !== null && result.finish < outcome.previousBest.finish) seen.newBest++;
          if (countsForBest(result) && outcome.previousBest !== null && result.finish === outcome.previousBest.finish) seen.tie++;
          if (outcome.stale) seen.stale++;
          if (result.kind === 'failed') seen.failed++;
          if (result.kind === 'scored' && result.violation) seen.violation++;
          // 违规的一次比以前最好的还早：最好的一次照样不换（模型对照查的就是这一条）。
          if (result.kind === 'scored' && result.violation && outcome.previousBest !== null && result.finish < outcome.previousBest.finish) {
            seen.violationFaster++;
          }
          if (next.shifts[0]?.best === null) seen.noBest++;
          book = next;
        }
      }),
      { numRuns: RUNS, seed: 20261214 },
    );
    fc.assert(
      fc.property(playsArb(MAX_RECORDS + 40, MAX_RECORDS + 1, MAX_RECORDS + 120), (plays) => {
        const book = plays.reduce((current, play) => addPlay(current, keyOf(play), play.result).book, EMPTY_BOOK);
        // 玩过的班比上限多，成绩簿正好满：有班被挤掉了。
        const distinct = new Set(plays.map((play) => `${keyOf(play).seed}|${play.tier}`)).size;
        if (distinct > MAX_RECORDS && book.shifts.length === MAX_RECORDS) seen.evicted++;
      }),
      { numRuns: 20, seed: 20261214 },
    );
    expect(seen.practice).toBeGreaterThan(100);
    expect(seen.newBest).toBeGreaterThan(20);
    expect(seen.tie).toBeGreaterThan(5);
    expect(seen.stale).toBeGreaterThan(20);
    expect(seen.evicted).toBeGreaterThan(5);
    expect(seen.failed).toBeGreaterThan(20);
    expect(seen.violation).toBeGreaterThan(20);
    expect(seen.noBest).toBeGreaterThan(20);
    expect(seen.violationFaster).toBeGreaterThan(5);
  });
});
