/**
 * 本机成绩（src/ui/records.ts）的性质测试：随机的一串"某一班玩完一次"（几个种子、档和版本，成绩、要赶的车、走法、能给的留言卡
 * 都随机），和一个照定义直接算的模型对照。
 *
 * 1. 对照模型：每一班（种子加档）记着它当前的版本和这个版本下的成绩列表；版本换了就清空重来，被挤出成绩簿（不在最近玩完的
 *    MAX_RECORDS 班里）就删掉。一次成绩有三种：有成绩没违规、有成绩记了违规、判负。addPlay 给出的第几次、第一次、以前最好的
 *    一次（有成绩、没违规的里最早的那一次里先玩的，一次都没有是 null）、stale、上一次的走法，成绩簿里每一班的记录（plays、
 *    first、best、last，第一次要赶的车，最近一次的走法），都和模型一致；成绩簿里的班按最近玩完的顺序排，正好是模型里的那几班。
 *    考勤卡：每一次"第一次玩完"按顺序打一格，赶上三班或者漏掉三班就换一张，松紧跟着换。留言卡：每一次"第一次玩完"给一张会写的、
 *    最近 12 张没给过的里的第一张，头一回不管写不写。
 * 2. 成绩簿里的记录都说得通（isShiftRecord），写出去再读回来不变（serializeBook、parseBook）。
 * 3. parseBook 不管给什么字符串（任意串、任意 JSON、格式 1 到 3 加随便的记录、考勤卡和留言卡）都不抛错，读出来的成绩簿是
 *    格式 3，里面的记录都说得通、没有重复的班、不超过上限，考勤卡每一格都说得通，留言卡都是字符串、不超过上限。说得通的成绩簿
 *    里坏了一处，只丢那一处：一条记录坏了丢那一条，考勤卡坏了整张换成第一张，别的照读。格式 1、2 存的说得通的成绩簿读出来，
 *    就是各班的记录去掉赶车以后才记的那些。
 * 4. recordPlay 在假存储上连着记，和直接用 addPlay 一样；首页（readHome、readHomeCard）和开工以前（readDuty）读到的和照模型
 *    算的一样。没存进去的四种（没有存储、读不出、存着以后的格式、写不进）把交回的 pending 一路交回去，也和直接用 addPlay 一样
 *    （saved 为 false），首页和开工以前都看 pending，不看存着的旧的；存着的不动，写不进的只试一次。
 * 5. fnv1a 总是 8 位十六进制。
 * 6. 自检：随机的序列确实走到了几种情形（练习、新的最好、一样早、stale、挤掉最久没玩的、判负、违规、没有最好的一次、一张卡过了
 *    和没过、四种松紧、给了留言卡、因为最近给过而让开）。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NOTE_IDS } from '../src/content';
import { PARAMS, type BusPace, type Minute, type Tier } from '../src/engine';
import { FIRST_CARD, PACES, type Card, type Punch } from '../src/ui/card';
import type { Note } from '../src/ui/notes';
import {
  addPlay,
  countsForBest,
  EMPTY_BOOK,
  fnv1a,
  isShiftRecord,
  MAX_RECORDS,
  NOTE_MEMORY,
  parseBook,
  readDuty,
  readHome,
  readHomeCard,
  recordPlay,
  RECORDS_KEY,
  serializeBook,
  type BestPlay,
  type FinishedPlay,
  type HomeRecord,
  type PlayOutcome,
  type PlayResult,
  type RecordBook,
  type RecordKey,
  type ScoredPlay,
  type ShiftRecord,
} from '../src/ui/records';
import type { KeyValueStore } from '../src/ui/storage';
import { memoryStore } from './helpers/language';
import { RUNS, TIERS } from './helpers/play';

/** 五班里赶上三班就过（三档相同，模型里照它写死 3 和 3）。 */
const PARAMS_HERE = PARAMS.standard;

/** 一次玩完：哪一班（种子编号、档）、哪个版本（编号）、成绩、那时要赶的车、走法、能给的留言卡。 */
interface Play {
  readonly seed: number;
  readonly tier: Tier;
  readonly version: number;
  readonly result: PlayResult;
  readonly line: Minute;
  readonly moves: string;
  readonly notes: readonly Note[];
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

/** 能给的留言卡：目录里前面十几张里挑几张（比记着的 NOTE_MEMORY 张多一点，让开和又能给都碰得到），写不写随机。 */
const notesArb: fc.Arbitrary<Note[]> = fc
  .tuple(fc.shuffledSubarray(NOTE_IDS.slice(0, NOTE_MEMORY + 4), { maxLength: 3 }), fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }))
  .map(([ids, sent]) =>
    ids.map((id, index) => ({ id, sent: sent[index] ?? false, deed: { kind: 'towels', floor: 12, minutes: 2 } as const })),
  );

/**
 * 种子取得少、版本多半是同一个，同一班才会常常重复；一半的成绩等效下班时间取得窄，一样早的才会出现，要赶的车也在那附近，
 * 踩着点赶上和差一分钟没赶上才碰得到。数组用 medium 的长度，不然大多只有几次，练习都很少。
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
        violation: fc.oneof({ arbitrary: fc.constant(false), weight: 3 }, { arbitrary: fc.constant(true), weight: 1 }),
      }),
    ),
    line: fc.integer({ min: 448, max: 457 }),
    moves: fc.string({ maxLength: 8 }),
    notes: notesArb,
  });
}

/** 一串玩完，长度用 medium。 */
function playsArb(seeds: number, minLength: number, maxLength: number): fc.Arbitrary<Play[]> {
  return fc.array(playArb(seeds), { minLength, maxLength, size: 'medium' });
}

function keyOf(play: Pick<Play, 'seed' | 'tier' | 'version'>): RecordKey {
  return { seed: `s${play.seed}`, tier: play.tier, version: `1.${play.version}` };
}

/** 这一次打在考勤卡上的一格，照定义写：判负没有钟点，违规不算赶上，别的不晚于那班车就赶上。 */
function punchFrom({ result, line }: Play): Punch {
  if (result.kind === 'failed') return { line, stamp: 'failed', finish: null };
  if (result.violation) return { line, stamp: 'violation', finish: result.finish };
  return { line, stamp: result.finish <= line ? 'caught' : 'missed', finish: result.finish };
}

function finishedOf(play: Play): FinishedPlay {
  return { result: play.result, punch: punchFrom(play), moves: play.moves, notes: play.notes };
}

/** 依次玩完，返回最后的成绩簿。 */
function bookAfter(plays: readonly Play[]): RecordBook {
  return plays.reduce((book, play) => addPlay(book, keyOf(play), finishedOf(play), PARAMS_HERE).book, EMPTY_BOOK);
}

/** 对照模型里的一班：当前版本，这个版本下按顺序玩完的成绩，第一次要赶的车，最近一次的走法。 */
interface Model {
  readonly version: string;
  readonly results: PlayResult[];
  readonly line: Minute;
  moves: string;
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

/** 四种松紧，从松到紧（照设计文档写一遍）。 */
const PACE_ORDER: readonly BusPace[] = ['loose', 'normal', 'tight', 'hard'];

/**
 * 照设计直接算的考勤卡：每一格按顺序打，一张卡上赶上三班或者漏掉三班就打完了，下一格打在新的一张上，赶上三班的紧一档、
 * 漏掉三班的松一档，到头照旧。next 是下一格要打在多紧的卡上。
 */
function cardFrom(punches: readonly Punch[]): { readonly card: Card; readonly next: BusPace } {
  let pace = 1;
  let current: Punch[] = [];
  const settled = (): number => {
    const caught = current.filter((punch) => punch.stamp === 'caught').length;
    return caught === 3 ? 1 : current.length - caught === 3 ? -1 : 0;
  };
  const paceAt = (index: number): number => Math.min(PACE_ORDER.length - 1, Math.max(0, index));
  for (const punch of punches) {
    const step = settled();
    if (step !== 0) {
      pace = paceAt(pace + step);
      current = [];
    }
    current.push(punch);
  }
  const nameOf = (index: number): BusPace => {
    const name = PACE_ORDER[index];
    if (name === undefined) throw new Error(`没有第 ${index} 种松紧`);
    return name;
  };
  return { card: { pace: nameOf(pace), punches: current }, next: nameOf(paceAt(pace + settled())) };
}

/** 照定义算出来的：每一次玩完时 addPlay 应当给出的结果，和全部玩完以后的样子。 */
interface Expected {
  readonly outcomes: readonly Omit<PlayOutcome, 'saved'>[];
  /** 每一班的模型，和最近玩完的顺序（最近的在前）。 */
  readonly shifts: ReadonlyMap<string, Model>;
  readonly order: readonly string[];
  readonly card: Card;
  readonly next: BusPace;
  /** 给过的留言卡，最近的在前，只留 12 张。 */
  readonly notes: readonly string[];
}

/**
 * 成绩簿只留最近玩完的 MAX_RECORDS 班：挤掉的班从模型里删掉，以后再玩从头数，也不算 stale（成绩簿里已经没有它了），
 * 卡照打、留言卡照给。
 */
function simulate(plays: readonly Play[]): Expected {
  const outcomes: Omit<PlayOutcome, 'saved'>[] = [];
  const shifts = new Map<string, Model>();
  const order: string[] = [];
  const punches: Punch[] = [];
  let notes: string[] = [];
  for (const play of plays) {
    const key = keyOf(play);
    const id = `${key.seed}|${key.tier}`;
    const old = shifts.get(id);
    const same = old !== undefined && old.version === key.version ? old : undefined;
    let note: Note | null = null;
    if (same === undefined) {
      // 第一次玩完：打一格；会写的（头一回玩完时都算会写）、最近 12 张里没给过的，给第一张。
      note = play.notes.find((each) => (each.sent || order.length === 0) && !notes.includes(each.id)) ?? null;
      punches.push(punchFrom(play));
      if (note !== null) notes = [note.id, ...notes].slice(0, 12);
    }
    outcomes.push({
      play: (same?.results.length ?? 0) + 1,
      result: play.result,
      first: same?.results[0] ?? play.result,
      previousBest: bestOf(same?.results ?? []),
      stale: old !== undefined && same === undefined,
      card: cardFrom(punches).card,
      previousMoves: same?.moves ?? null,
      note,
    });
    if (same === undefined) {
      shifts.set(id, { version: key.version, results: [play.result], line: play.line, moves: play.moves });
    } else {
      same.results.push(play.result);
      same.moves = play.moves;
    }
    const at = order.indexOf(id);
    if (at >= 0) order.splice(at, 1);
    order.unshift(id);
    for (const gone of order.splice(MAX_RECORDS)) shifts.delete(gone);
  }
  return { outcomes, shifts, order, notes, ...cardFrom(punches) };
}

/** 模型里的一班写成一条记录。 */
function recordFrom(id: string, model: Model): ShiftRecord {
  const [seed = '', tier] = id.split('|');
  const [first] = model.results;
  const last = model.results.at(-1);
  if (first === undefined || last === undefined) throw new Error('模型里有一班一次都没玩过');
  return {
    seed,
    tier: tierOf(tier),
    version: model.version,
    plays: model.results.length,
    first,
    best: bestOf(model.results),
    last,
    line: model.line,
    moves: model.moves,
  };
}

function tierOf(name: string | undefined): Tier {
  const tier = TIERS.find((each) => each === name);
  if (tier === undefined) throw new Error(`没有这一档 ${name ?? ''}`);
  return tier;
}

/** 模型写成一本成绩簿。 */
function bookFrom({ shifts, order, card, notes }: Expected): RecordBook {
  const records = order.map((id) => {
    const model = shifts.get(id);
    if (model === undefined) throw new Error(`模型里没有 ${id}`);
    return recordFrom(id, model);
  });
  return { format: 3, shifts: records, card, notes };
}

describe('addPlay 和照定义算的模型一致', () => {
  it.each([
    ['几班常常重复', 4, 60],
    ['班多到挤掉最久没玩的', MAX_RECORDS + 40, MAX_RECORDS + 120],
  ] as const)('%s：每一次的结果，最后的每一班、顺序、条数、考勤卡和留言卡', (_label, seeds, maxLength) => {
    fc.assert(
      fc.property(playsArb(seeds, 1, maxLength), (plays) => {
        const expected = simulate(plays);
        let book: RecordBook = EMPTY_BOOK;
        plays.forEach((play, index) => {
          const added = addPlay(book, keyOf(play), finishedOf(play), PARAMS_HERE);
          expect(added.outcome, `第 ${index + 1} 次`).toEqual(expected.outcomes[index]);
          book = added.book;
        });
        expect(book).toEqual(bookFrom(expected));
        for (const record of book.shifts) expect(isShiftRecord(record)).toBe(true);
        expect(parseBook(serializeBook(book))).toEqual(book);
      }),
      { numRuns: RUNS },
    );
  });
});

describe('parseBook 不管给什么都不抛错，读出来的都说得通', () => {
  /** 存着的一次成绩：格式 2、3 的（有成绩、判负），格式 1 的（只有三个数），或者说不通的。 */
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
    line: fc.constantFrom<unknown>(null, 460, 470, 460.5, '460'),
    moves: fc.constantFrom<unknown>(null, 's1201 f', '', 7),
  });
  /** 各班的记录：说得通的几条（真的玩出来的）和随便取的几条混在一起，顺序打乱。 */
  const looseShifts = fc
    .tuple(playsArb(4, 0, 8), fc.array(looseRecord, { maxLength: 6 }))
    .chain(([plays, loose]) => {
      const all: readonly unknown[] = [...bookAfter(plays).shifts, ...loose];
      return fc.shuffledSubarray([...all], { minLength: all.length });
    });
  /** 考勤卡上的一格：大多说得通，也有盖错了章的、不是对象的。 */
  const loosePunch = fc.oneof(
    { arbitrary: playArb(4).map(punchFrom), weight: 14 },
    {
      arbitrary: fc.record({
        line: fc.constantFrom<unknown>(450, 455, 450.5, null),
        stamp: fc.constantFrom<unknown>('caught', 'missed', 'violation', 'failed', 'late'),
        finish: fc.constantFrom<unknown>(450, 455, null, '455'),
      }),
      weight: 1,
    },
    { arbitrary: fc.constantFrom<unknown>(null, 'caught', []), weight: 1 },
  );
  const looseCard = fc.oneof(
    { arbitrary: fc.record({ pace: fc.constantFrom('loose', 'normal', 'tight', 'hard', 'slow'), punches: fc.array(loosePunch, { maxLength: 5 }) }), weight: 4 },
    { arbitrary: fc.json().map((text): unknown => JSON.parse(text)), weight: 1 },
  );
  const looseNotes = fc.oneof(
    fc.array(fc.oneof({ arbitrary: fc.string({ maxLength: 8 }), weight: 6 }, { arbitrary: fc.integer(), weight: 1 }), { maxLength: 20, size: 'medium' }),
    fc.constantFrom<unknown>(null, 'towels.1', {}),
  );

  it('任意字符串、任意 JSON、格式 1 到 3 加随便的东西：不抛错；不是 null 时是格式 3，里面每一样都说得通', () => {
    const loose = fc
      .record({ format: fc.constantFrom(1, 2, 3, 3), shifts: looseShifts, card: looseCard, notes: looseNotes })
      .map((book) => JSON.stringify(book));
    const raw = fc.oneof(
      { arbitrary: fc.string(), weight: 1 },
      { arbitrary: fc.json(), weight: 1 },
      { arbitrary: loose, weight: 6 },
    );
    const seen = { records: 0, cards: 0, notes: 0 };
    fc.assert(
      fc.property(raw, (text) => {
        const book = parseBook(text);
        if (book === null) return;
        expect(book.format).toBe(3);
        expect(book.shifts.length).toBeLessThanOrEqual(MAX_RECORDS);
        const ids = book.shifts.map((record) => `${record.seed}|${record.tier}`);
        expect(new Set(ids).size).toBe(ids.length);
        for (const record of book.shifts) {
          expect(isShiftRecord(record)).toBe(true);
          expect(record.line === null || Number.isSafeInteger(record.line)).toBe(true);
          expect(record.moves === null || typeof record.moves === 'string').toBe(true);
        }
        expect(PACES).toContain(book.card.pace);
        for (const punch of book.card.punches) expect(sound(punch), JSON.stringify(punch)).toBe(true);
        expect(book.notes.length).toBeLessThanOrEqual(NOTE_MEMORY);
        for (const id of book.notes) expect(typeof id).toBe('string');
        expect(parseBook(serializeBook(book))).toEqual(book);
        if (book.shifts.length > 0) seen.records++;
        if (book.card.punches.length > 0) seen.cards++;
        if (book.notes.length > 0) seen.notes++;
      }),
      { numRuns: RUNS * 5 },
    );
    // 自检：三样都真的读出过东西，不是全都丢掉了。
    expect(seen.records).toBeGreaterThan(20);
    expect(seen.cards).toBeGreaterThan(20);
    expect(seen.notes).toBeGreaterThan(20);
  });

  it('格式 3 里有一条记录坏了一处：只丢掉那一条，别的记录、考勤卡和留言卡照读', () => {
    /** 坏的一处：不管改在哪条记录上都说不通。 */
    const broken = fc.constantFrom<Readonly<Record<string, unknown>>>(
      { seed: ' s0' },
      { seed: 7 },
      { tier: 'hard' },
      { version: '' },
      { version: 1 },
      { plays: 1.5 },
      { plays: '2' },
      { first: null },
      { last: 'text' },
      { best: 'text' },
      { line: 460.5 },
      { line: '460' },
      { moves: 7 },
      // 键没有了：赶车以前记的要写 null。
      { line: undefined },
      { moves: undefined },
    );
    fc.assert(
      fc.property(playsArb(4, 1, 12), broken, fc.nat(), (plays, change, pick) => {
        const book = bookAfter(plays);
        const at = pick % book.shifts.length;
        const shifts = book.shifts.map((record, index) => (index === at ? { ...record, ...change } : record));
        const rest = book.shifts.filter((_, index) => index !== at);
        expect(parseBook(JSON.stringify({ ...book, shifts })), JSON.stringify(change)).toEqual({ ...book, shifts: rest });
      }),
      { numRuns: RUNS * 4 },
    );
  });

  it('格式 3 的考勤卡：每一格都说得通就照读；松紧不认识，或者有一格说不通，整张换成第一张，各班的记录和留言卡照读', () => {
    /** 说不通的一格，每一种只坏一处：章和钟点对不上、不是整数、不认识的章、少了一样、不是对象。 */
    const brokenPunch = fc.constantFrom<unknown>(
      { line: 450, stamp: 'caught', finish: 451 },
      { line: 450, stamp: 'missed', finish: 450 },
      { line: 450, stamp: 'failed', finish: 450 },
      { line: 450, stamp: 'violation', finish: null },
      { line: 450, stamp: 'caught', finish: '440' },
      { line: 450, stamp: 'late', finish: 440 },
      { line: 450.5, stamp: 'caught', finish: 440 },
      { line: null, stamp: 'failed', finish: null },
      { stamp: 'caught', finish: 440 },
      null,
      'caught',
      [],
    );
    const cardArb = fc.record({
      pace: fc.constantFrom(...PACE_ORDER),
      punches: fc.array(playArb(4).map(punchFrom), { maxLength: 4, size: 'medium' }),
    });
    fc.assert(
      fc.property(playsArb(4, 0, 6), cardArb, brokenPunch, fc.nat(), (plays, card, bad, pick) => {
        const book: RecordBook = { ...bookAfter(plays), card };
        const fresh = { ...book, card: { pace: 'normal', punches: [] } };
        const at = pick % (card.punches.length + 1);
        const withBad = [...card.punches.slice(0, at), bad, ...card.punches.slice(at)];
        expect(parseBook(JSON.stringify(book))).toEqual(book);
        expect(parseBook(JSON.stringify({ ...book, card: { ...card, pace: 'slow' } }))).toEqual(fresh);
        expect(parseBook(JSON.stringify({ ...book, card: { ...card, punches: withBad } })), JSON.stringify(bad)).toEqual(fresh);
      }),
      { numRuns: RUNS * 2 },
    );
  });

  it('格式版本是比 3 大的安全整数时才是 null；3 照读，2 去掉后来才记的，不认识的当空的', () => {
    const formatArb = fc.oneof(fc.integer(), fc.integer({ min: 0, max: 6 }), fc.double(), fc.string(), fc.constant(null));
    fc.assert(
      fc.property(formatArb, playsArb(4, 1, 6), (format, plays) => {
        const written = bookAfter(plays);
        const book = parseBook(JSON.stringify({ ...written, format }));
        const future = typeof format === 'number' && Number.isSafeInteger(format) && format > 3;
        expect(book === null).toBe(future);
        if (future) return;
        // 格式 1 的一次成绩是另一种写法，读成什么在下面单独查。
        if (format === 3) expect(book).toEqual(written);
        else if (format === 2) expect(book).toEqual(beforeTheBus(written));
        else if (format !== 1) expect(book).toEqual({ format: 3, shifts: [], card: { pace: 'normal', punches: [] }, notes: [] });
      }),
      { numRuns: RUNS * 3 },
    );
  });

  /** 去掉赶车以后才记的那些：读旧格式读出来的样子。 */
  function beforeTheBus(book: RecordBook): RecordBook {
    return { ...EMPTY_BOOK, shifts: book.shifts.map((record) => ({ ...record, line: null, moves: null })) };
  }

  /** 一条记录写成格式 2 那时的样子：没有要赶的车和走法两个键。 */
  function v2({ seed, tier, version, plays, first, best, last }: ShiftRecord): Omit<ShiftRecord, 'line' | 'moves'> {
    return { seed, tier, version, plays, first, best, last };
  }

  it('格式 2 存的成绩簿：读出来就是各班的记录，没有要赶的车和走法，考勤卡一格没打，留言卡没给过', () => {
    fc.assert(
      fc.property(playsArb(4, 1, 40), (plays) => {
        const book = bookAfter(plays);
        expect(parseBook(JSON.stringify({ format: 2, shifts: book.shifts.map(v2) }))).toEqual(beforeTheBus(book));
        // 格式 2 里就算有后来的那些键也不读。
        expect(parseBook(JSON.stringify({ ...book, format: 2 }))).toEqual(beforeTheBus(book));
      }),
      { numRuns: RUNS },
    );
  });

  it('格式 1 存的成绩簿（只有有成绩的几次，三个数）：读出来就是每一次都当没违规的那一本', () => {
    /** 格式 1 写下的样子：每一次成绩只有三个数，不写 kind、violation。 */
    const v1 = (result: PlayResult): unknown =>
      result.kind === 'scored' ? { finish: result.finish, lead: result.lead, regret: result.regret } : result;
    const cleanPlays = playsArb(4, 1, 40).map((plays) => plays.map((play) => ({ ...play, result: cleanOf(play.result) })));
    fc.assert(
      fc.property(cleanPlays, (plays) => {
        const book = bookAfter(plays);
        const shifts = book.shifts.map((record) => ({ ...v2(record), first: v1(record.first), last: v1(record.last) }));
        expect(parseBook(JSON.stringify({ format: 1, shifts }))).toEqual(beforeTheBus(book));
      }),
      { numRuns: RUNS },
    );
  });
});

/** 考勤卡上的一格说得通：钟点是整数；判负的没有下班时间，赶上的不晚于那班车，没赶上的晚于它，违规的早晚都行。 */
function sound({ line, stamp, finish }: Punch): boolean {
  if (!Number.isSafeInteger(line)) return false;
  if (stamp === 'failed') return finish === null;
  if (finish === null || !Number.isSafeInteger(finish)) return false;
  return stamp === 'violation' || (stamp === 'caught') === finish <= line;
}

/** 格式 1 的时候只有有成绩、没违规的一次（那时没有事件）：违规的去掉违规，判负的换成一次 470。 */
function cleanOf(result: PlayResult): ScoredPlay {
  return result.kind === 'scored'
    ? { ...result, violation: false }
    : { kind: 'scored', finish: 470, lead: 0, regret: 0, violation: false };
}

/** 照模型算的首页上次成绩：这一班同一个版本玩过就是它（几次、第一次、最好的一次）；只有别的版本是 stale；没玩过是最近玩完的那一班。 */
function homeFrom({ shifts, order }: Expected, key: RecordKey): HomeRecord | null {
  const own = shifts.get(`${key.seed}|${key.tier}`);
  if (own !== undefined) {
    const [first] = own.results;
    if (own.version !== key.version || first === undefined) return { kind: 'stale' };
    return { kind: 'shift', plays: own.results.length, first, best: bestOf(own.results) };
  }
  const [id] = order;
  const latest = id === undefined ? undefined : shifts.get(id);
  if (id === undefined || latest === undefined) return null;
  const { tier, last } = recordFrom(id, latest);
  return { kind: 'last', tier, last };
}

/**
 * 读到的和照模型算的一样：首页的上次成绩；开工以前要知道的这一班要赶的车（同一个版本玩过才有）和下一格的松紧；首页上的考勤卡
 * （一格没打是 null）。
 */
function expectRead(expected: Expected, store: KeyValueStore | null, pending: RecordBook | null, seed: number): void {
  for (const tier of TIERS) {
    for (const version of [0, 1]) {
      const key = keyOf({ seed, tier, version });
      const model = expected.shifts.get(`${key.seed}|${key.tier}`);
      expect(readHome(store, key, pending)).toEqual(homeFrom(expected, key));
      expect(readDuty(store, key, PARAMS_HERE, pending)).toEqual({
        line: model !== undefined && model.version === key.version ? model.line : null,
        pace: expected.next,
      });
    }
  }
  expect(readHomeCard(store, pending)).toEqual(expected.card.punches.length === 0 ? null : expected.card);
}

describe('recordPlay、readHome、readHomeCard、readDuty 在假存储上', () => {
  it('连着记和直接用 addPlay 一样；每次都写进去了；首页和开工以前读到的和照模型算的一样，读的时候不写', () => {
    fc.assert(
      fc.property(playsArb(4, 1, 30), fc.integer({ min: 0, max: 3 }), (plays, probe) => {
        const store = memoryStore();
        let book: RecordBook = EMPTY_BOOK;
        for (const play of plays) {
          const added = addPlay(book, keyOf(play), finishedOf(play), PARAMS_HERE);
          expect(recordPlay(store, keyOf(play), finishedOf(play), PARAMS_HERE)).toEqual({
            outcome: { ...added.outcome, saved: true },
            pending: null,
          });
          book = added.book;
          expect(store.items.get(RECORDS_KEY)).toBe(serializeBook(book));
        }
        expectRead(simulate(plays), store, null, probe);
        expect(store.items.get(RECORDS_KEY)).toBe(serializeBook(book));
      }),
      { numRuns: RUNS },
    );
  });
});

describe('recordPlay 没存进去时', () => {
  /** 四种没存进去的情形：存储里有 disk 那些，试着写了几次记在 tries 里。 */
  function brokenStore(kind: '没有存储' | '读不出' | '以后的格式' | '写不进', disk: string | null, tries: { count: number }): KeyValueStore | null {
    if (kind === '没有存储') return null;
    return {
      getItem: () => {
        if (kind === '读不出') throw new Error('不让读');
        return kind === '以后的格式' ? '{"format":4,"shifts":[]}' : disk;
      },
      setItem: () => {
        tries.count += 1;
        throw new Error('存储满了');
      },
    };
  }

  it.each(['没有存储', '读不出', '以后的格式', '写不进'] as const)(
    '%s：交回的 pending 一路交回去，每一次都和直接用 addPlay 一样（只是 saved 为 false），首页和开工以前都看 pending，不看存着的',
    (kind) => {
      fc.assert(
        fc.property(playsArb(4, 0, 10), playsArb(4, 1, 20), fc.integer({ min: 0, max: 3 }), (before, plays, probe) => {
          const tries = { count: 0 };
          const store = brokenStore(kind, before.length === 0 ? null : serializeBook(bookAfter(before)), tries);
          // 只有写不进的那种读得出以前存着的，在它上面接着记；别的三种都从空的开始。
          const kept = kind === '写不进' ? before : [];
          let book = bookAfter(kept);
          let pending: RecordBook | null = null;
          for (const play of plays) {
            const added = addPlay(book, keyOf(play), finishedOf(play), PARAMS_HERE);
            const recorded = recordPlay(store, keyOf(play), finishedOf(play), PARAMS_HERE, pending);
            expect(recorded).toEqual({ outcome: { ...added.outcome, saved: false }, pending: added.book });
            book = added.book;
            pending = recorded.pending;
          }
          // 读不出、以后的格式一次都不写；写不进的试一次，以后都在内存里接着记。
          expect(tries.count).toBe(kind === '写不进' ? 1 : 0);
          expectRead(simulate([...kept, ...plays]), store, pending, probe);
        }),
        { numRuns: RUNS / 2 },
      );
    },
  );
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
          const { book: next, outcome } = addPlay(book, keyOf(play), finishedOf(play), PARAMS_HERE);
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
        const book = bookAfter(plays);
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

  it('随机的序列走到了一张卡过了和没过、四种松紧、踩着点赶上、给了留言卡、因为最近给过而让开、又能给的', () => {
    const seen = { passed: 0, lost: 0, onTheDot: 0, given: 0, skipped: 0, again: 0, practiceNote: 0 };
    const paces = new Set<BusPace>();
    fc.assert(
      fc.property(playsArb(MAX_RECORDS + 40, 30, 120), (plays) => {
        let book: RecordBook = EMPTY_BOOK;
        const given = new Set<string>();
        for (const play of plays) {
          const { book: next, outcome } = addPlay(book, keyOf(play), finishedOf(play), PARAMS_HERE);
          const [punch] = next.card.punches;
          // 换了新的一张：旧的那张过了还是没过，看松紧往哪边走（到头了的不数）。
          if (outcome.play === 1 && next.card.punches.length === 1 && punch !== undefined && book.card.punches.length > 1) {
            const step = PACE_ORDER.indexOf(next.card.pace) - PACE_ORDER.indexOf(book.card.pace);
            if (step > 0) seen.passed++;
            if (step < 0) seen.lost++;
          }
          paces.add(next.card.pace);
          if (play.result.kind === 'scored' && !play.result.violation && play.result.finish === play.line) seen.onTheDot++;
          if (outcome.note !== null) {
            seen.given++;
            if (given.has(outcome.note.id)) seen.again++;
            given.add(outcome.note.id);
          }
          if (outcome.play === 1 && play.notes.some(({ id, sent }) => sent && book.notes.includes(id))) seen.skipped++;
          if (outcome.play > 1 && play.notes.some(({ id, sent }) => sent && !book.notes.includes(id))) seen.practiceNote++;
          book = next;
        }
      }),
      { numRuns: RUNS, seed: 20261222 },
    );
    expect(seen.passed).toBeGreaterThan(20);
    expect(seen.lost).toBeGreaterThan(20);
    expect([...paces].sort()).toEqual([...PACE_ORDER].sort());
    expect(seen.onTheDot).toBeGreaterThan(20);
    expect(seen.given).toBeGreaterThan(100);
    expect(seen.skipped).toBeGreaterThan(100);
    expect(seen.again).toBeGreaterThan(20);
    expect(seen.practiceNote).toBeGreaterThan(20);
    expect(FIRST_CARD.pace).toBe(PACE_ORDER[1]);
  });
});
