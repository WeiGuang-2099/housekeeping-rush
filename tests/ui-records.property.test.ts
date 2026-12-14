/**
 * 本机成绩（src/ui/records.ts）的性质测试：随机的一串"某一班玩完一次"（几个种子、档和版本，成绩随机），和一个照定义直接算的
 * 模型对照。
 *
 * 1. 对照模型：每一班（种子加档）记着它当前的版本和这个版本下的成绩列表；版本换了就清空重来，被挤出成绩簿（不在最近玩完的
 *    MAX_RECORDS 班里）就删掉。addPlay 给出的第几次、第一次、以前最好的一次（最早的那一次里先玩的）、stale，成绩簿里每一班
 *    的记录（plays、first、best、last），都和模型一致；成绩簿里的班按最近玩完的顺序排，正好是模型里的那几班。
 * 2. 成绩簿里的记录都说得通（isShiftRecord），写出去再读回来不变（serializeBook、parseBook）。
 * 3. parseBook 不管给什么字符串（任意串、任意 JSON）都不抛错，读出来的成绩簿里的记录都说得通、没有重复的班、不超过上限。
 * 4. recordPlay 在假存储上连着记，和直接用 addPlay 一样；首页（readHome）读到的和 homeRecordOf 一样。没有存储时把交回的
 *    pending 一路交回去，也和直接用 addPlay 一样（saved 为 false），首页看 pending。
 * 5. fnv1a 总是 8 位十六进制。
 * 6. 自检：随机的序列确实走到了几种情形（练习、新的最好、stale、挤掉最久没玩的）。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Tier } from '../src/engine';
import {
  addPlay,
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
  type PlayOutcome,
  type PlayResult,
  type RecordBook,
  type RecordKey,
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

const resultArb = fc.record({
  finish: fc.integer({ min: 0, max: 1500 }),
  lead: fc.integer({ min: -800, max: 300 }),
  regret: fc.integer({ min: -30, max: 900 }),
});

/**
 * 种子取得少、版本多半是同一个，同一班才会常常重复；一半的成绩等效下班时间取得窄，一样早的才会出现。
 * 数组用 medium 的长度，不然大多只有几次，练习都很少。
 */
function playArb(seeds: number): fc.Arbitrary<Play> {
  return fc.record({
    seed: fc.integer({ min: 0, max: seeds - 1 }),
    tier: fc.constantFrom(...TIERS),
    version: fc.oneof({ arbitrary: fc.constant(0), weight: 4 }, { arbitrary: fc.constant(1), weight: 1 }),
    result: fc.oneof(resultArb, fc.record({ finish: fc.integer({ min: 450, max: 455 }), lead: fc.integer(), regret: fc.integer() })),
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

/** 最早的那一次，一样早的取先玩的；返回它和它是第几次（从 1 数）。 */
function bestOf(results: readonly PlayResult[]): { readonly result: PlayResult; readonly play: number } | null {
  let best: { result: PlayResult; play: number } | null = null;
  results.forEach((result, index) => {
    if (best === null || result.finish < best.result.finish) best = { result, play: index + 1 };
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
  const best = bestOf(model.results);
  return {
    play: model.results.length + 1,
    result: play.result,
    first: model.results[0] ?? play.result,
    previousBest: best === null ? null : { ...best.result, play: best.play },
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
          const best = bestOf(model?.results ?? []);
          expect(record.plays).toBe(model?.results.length);
          expect(record.first).toEqual(model?.results[0]);
          expect(record.last).toEqual(model?.results.at(-1));
          expect(record.best).toEqual(best === null ? null : { ...best.result, play: best.play });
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
          const best = bestOf(model.results);
          expect(record.version).toBe(model.version);
          expect(record.plays).toBe(model.results.length);
          expect(record.first).toEqual(model.results[0]);
          expect(record.last).toEqual(model.results.at(-1));
          expect(record.best).toEqual(best === null ? null : { ...best.result, play: best.play });
        }
      }),
      { numRuns: RUNS },
    );
  });
});

describe('parseBook 不管给什么都不抛错，读出来的都说得通', () => {
  /** 成绩簿里的一条，键齐全但值随便取，好让一部分说得通、一部分说不通。 */
  const looseRecord = fc.record({
    seed: fc.oneof(fc.constantFrom('a', 'b', ' a', ''), fc.string({ maxLength: 4 })),
    tier: fc.constantFrom('standard', 'tight', 'weekend', 'hard'),
    version: fc.constantFrom('1.x', '', '2.y'),
    plays: fc.oneof(fc.integer({ min: -1, max: 4 }), fc.constant(1.5)),
    first: resultArb,
    best: fc.record({ finish: fc.integer({ min: 0, max: 1500 }), lead: fc.integer(), regret: fc.integer(), play: fc.integer({ min: 0, max: 5 }) }),
    last: resultArb,
  });

  it('任意字符串、任意 JSON、格式 1 加随便的记录：不抛错；不是 null 时记录都说得通、没有重复的班、不超过上限', () => {
    const raw = fc.oneof(
      fc.string(),
      fc.json(),
      fc.array(looseRecord, { maxLength: 12 }).map((shifts) => JSON.stringify({ format: 1, shifts })),
    );
    fc.assert(
      fc.property(raw, (text) => {
        const book = parseBook(text);
        if (book === null) return;
        expect(book.format).toBe(1);
        expect(book.shifts.length).toBeLessThanOrEqual(MAX_RECORDS);
        const ids = book.shifts.map((record) => `${record.seed}|${record.tier}`);
        expect(new Set(ids).size).toBe(ids.length);
        for (const record of book.shifts) expect(isShiftRecord(record)).toBe(true);
        expect(parseBook(serializeBook(book))).toEqual(book);
      }),
      { numRuns: RUNS * 5 },
    );
  });

  it('只有格式版本是比 1 大的安全整数时才是 null', () => {
    fc.assert(
      fc.property(fc.oneof(fc.integer(), fc.double(), fc.string(), fc.constant(null)), (format) => {
        const book = parseBook(JSON.stringify({ format, shifts: [] }));
        const future = typeof format === 'number' && Number.isSafeInteger(format) && format > 1;
        expect(book === null).toBe(future);
      }),
      { numRuns: RUNS * 3 },
    );
  });
});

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
            const key = keyOf({ seed: probe, tier, version, result: { finish: 0, lead: 0, regret: 0 } });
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
  it('随机的序列走到了练习、新的最好、一样早、stale 和挤掉最久没玩的', () => {
    const seen = { practice: 0, newBest: 0, tie: 0, stale: 0, evicted: 0 };
    fc.assert(
      fc.property(playsArb(4, 1, 60), (plays) => {
        let book: RecordBook = EMPTY_BOOK;
        for (const play of plays) {
          const { book: next, outcome } = addPlay(book, keyOf(play), play.result);
          if (outcome.play > 1) seen.practice++;
          if (outcome.previousBest !== null && play.result.finish < outcome.previousBest.finish) seen.newBest++;
          if (outcome.previousBest !== null && play.result.finish === outcome.previousBest.finish) seen.tie++;
          if (outcome.stale) seen.stale++;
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
  });
});
