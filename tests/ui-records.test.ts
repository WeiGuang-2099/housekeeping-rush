/**
 * 本机成绩（src/ui/records.ts，关口以后的第 3 批）和这一班在本机成绩里的身份（src/ui/shift.ts 的 recordKey）的单元测试。
 *
 * 1. 常数：键名、格式版本（事件进界面时改成 2，赶车时改成 3）、条数上限、留言卡记几张、规则的修订号（事件进界面、赶车时都
 *    没改）、不进版本标记的参数。
 * 2. 版本标记：fnv1a 和几个公认的值对得上、总是 8 位十六进制；recordVersion 是修订号加哈希；recordParams 去掉 OFF_RECORD
 *    那几项，别的原样；参数的顶层键正好是那几项（加了新的一项要想好进不进版本标记）。recordKey：同一班同一个标记；种子、档
 *    不同就不同；只改幽灵、星级和要赶的车的数值不变，改规则读的数值就变；指纹是不带描述目录重新生成的房间和事件加参数。
 * 3. 读（parseBook）：没有、读不出、不是 JSON、格式不对的都是空的成绩簿；以后的格式（4 起）是 null；单条记录每一种说不通的
 *    样子都丢掉（含判负、违规和没有最好的一次的几种，要赶的车和走法写得不对的），多余的键不带，同一班重复的留前面那条，超过
 *    上限的丢掉后面的；考勤卡有一处说不通就换成第一张，各班的记录不受影响；留言卡丢掉不是字符串的、多出来的。写
 *    （serializeBook）以后读回来不变。格式 1（事件进界面以前写的）、格式 2（赶车以前写的）照读，用那两版写下的原文测。
 * 4. addPlay：第一次、同一个版本接着记（更好是新的最好、一样留先玩的那次、更差不变）、别的版本当没玩过（stale）、挪到最前面、
 *    超过上限丢最久没玩的、不修改传入的成绩簿。判负、违规的一次照记，不当最好的一次（再早也不当），第一次可以是它们；
 *    一次有成绩、没违规的都没有时没有最好的一次（几种走法在 tests/ui-settlement-events.test.tsx）。
 * 5. 赶车、考勤卡和上一局（records.ts 开头第 8 条）：要赶的车记第一次的，走法记最近一次的，交回上一次的走法；第一次玩完
 *    才打卡（练习不打，旧版本的当没玩过、照打），打满了换一张新的；留言卡第一次玩完才给，给的是客人会写、最近没给过的第一张，
 *    头一回玩完不管会不会写，记着最近的 NOTE_MEMORY 张。卡什么时候算过、怎么换松紧在 tests/ui-card.test.ts。
 * 6. recordPlay：假存储里记下、读回来、接着记；没有存储、读不出、写不进、存储里是以后的格式时 saved 为 false，交回记上
 *    这一次的成绩簿（pending），交回去接着记、第几次照样对，不再写；读的时候抛错就不写（不冲掉存着的），以后的格式原样不动，
 *    不是 JSON 的旧东西换成新的。
 * 7. 首页（homeRecordOf、readHome）：这一班同一个版本的记录；只有旧版本的是 stale；没玩过是最近玩完的那一班；什么都没有、
 *    读不出、以后的格式是 null；给了 pending 就看它。首页上的考勤卡（readHomeCard）、开工以前要知道的要赶哪班车和多紧
 *    （readDuty）：同样只读不写，读不出就当没玩过。
 * 8. playResultOf：结算数据里你的等效下班时间、比新手早多少、离全知多少，和违没违规（判负、违规的班次在
 *    tests/ui-settlement-events.test.tsx）。
 * 9. 钉住：几班的版本标记，和几班固定走法（新手在这几班上的走法，和一班等到 17:00 以后才收工的）用现在的规则重放得到的
 *    等效下班时间。参数或生成一改、规则改得影响到这几班就失败，失败的说明写着该怎么办（生成和参数改了标记自动换，只要
 *    更新钉住的值；规则改了还要把 RULES_REVISION 加一）。
 */

import { describe, expect, it } from 'vitest';
import {
  apply,
  generate,
  initial,
  PARAMS,
  score,
  type Action,
  type Minute,
  type Params,
  type Tier,
  type World,
} from '../src/engine';
import { FIRST_CARD, type Card, type Punch } from '../src/ui/card';
import type { Note } from '../src/ui/notes';
import {
  addPlay,
  EMPTY_BOOK,
  findRecord,
  fnv1a,
  homeRecordOf,
  isShiftRecord,
  MAX_RECORDS,
  NOTE_MEMORY,
  OFF_RECORD,
  parseBook,
  playResultOf,
  readDuty,
  readHome,
  readHomeCard,
  recordParams,
  recordPlay,
  RECORDS_FORMAT,
  RECORDS_KEY,
  recordVersion,
  RULES_REVISION,
  serializeBook,
  type BestPlay,
  type FinishedPlay,
  type PlayResult,
  type Recorded,
  type RecordBook,
  type RecordKey,
  type ScoredPlay,
  type ShiftRecord,
} from '../src/ui/records';
import { recordKey, startShift, type ShiftModel } from '../src/ui/shift';
import type { KeyValueStore } from '../src/ui/storage';
import { brokenStore, memoryStore } from './helpers/language';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze } from './helpers/play';
import { leadGame, scoredSettle } from './helpers/settlement';

const KEY: RecordKey = { seed: 'k7m2qx', tier: 'standard', version: '1.0000abcd' };
const R1: ScoredPlay = { kind: 'scored', finish: 480, lead: 0, regret: 50, violation: false };
const R2: ScoredPlay = { kind: 'scored', finish: 455, lead: 25, regret: 25, violation: false };
const R3: ScoredPlay = { kind: 'scored', finish: 470, lead: 10, regret: 40, violation: false };
/** 记了违规的一次（比 R2 还早，也不当最好的一次）；判负的一次。 */
const V: ScoredPlay = { kind: 'scored', finish: 440, lead: 40, regret: 10, violation: true };
const FAILED: PlayResult = { kind: 'failed' };

/** result 这一次当最好的一次（第 play 次）：三个数加第几次；changes 改其中几项（造说不通的记录用）。 */
function best(result: ScoredPlay, play: number, changes: Partial<BestPlay> = {}): BestPlay {
  return { finish: result.finish, lead: result.lead, regret: result.regret, play, ...changes };
}

const STANDARD = PARAMS.standard;
/** 这里的几班要赶的车：R2（455）赶上了，R1（480）、R3（470）没赶上。 */
const LINE: Minute = 460;
/** 一次的走法（moves.ts 的写法；records.ts 只管存和交回来，不看内容）。 */
const MOVES = 's1201 f';

/** 一条说得通的记录：玩了三次，第一次 R1，最好的第二次 R2，最近一次 R3。 */
function sample(overrides: Partial<ShiftRecord> = {}): ShiftRecord {
  return { ...KEY, plays: 3, first: R1, best: best(R2, 2), last: R3, line: LINE, moves: MOVES, ...overrides };
}

/** 一本成绩簿：各班的记录是给的这些，考勤卡一格没打，留言卡没给过；changes 换掉别的几项。 */
function bookOf(shifts: readonly ShiftRecord[], changes: Partial<RecordBook> = {}): RecordBook {
  return { ...EMPTY_BOOK, shifts, ...changes };
}

/** 存着的样子：format 是现在的格式版本（或者给的），shifts 是给的这些（原样写进 JSON）；rest 是考勤卡、留言卡那几项。 */
function stored(
  shifts: readonly unknown[],
  format: unknown = RECORDS_FORMAT,
  rest: Readonly<Record<string, unknown>> = { card: FIRST_CARD, notes: [] },
): string {
  return JSON.stringify({ format, shifts, ...rest });
}

/** result 这一次打在考勤卡上的一格：判负、违规照盖那两种章，别的看赶没赶上 line 那班车。 */
function punchFor(result: PlayResult, line: Minute = LINE): Punch {
  if (result.kind === 'failed') return { line, stamp: 'failed', finish: null };
  if (result.violation) return { line, stamp: 'violation', finish: result.finish };
  return { line, stamp: result.finish <= line ? 'caught' : 'missed', finish: result.finish };
}

/** 第一张考勤卡，按顺序打了这几次。 */
function cardOf(...results: readonly PlayResult[]): Card {
  return { ...FIRST_CARD, punches: results.map((result) => punchFor(result)) };
}

/** 玩完一次要记下的：要赶的是 LINE 那班车，走法 MOVES，没有留言卡；changes 换掉其中几项。 */
function finished(result: PlayResult, changes: Partial<FinishedPlay> = {}): FinishedPlay {
  return { result, punch: punchFor(result), moves: MOVES, notes: [], ...changes };
}

/** 在成绩簿上记一次（标准档的参数）。 */
function addTo(
  book: RecordBook,
  key: RecordKey,
  result: PlayResult,
  changes: Partial<FinishedPlay> = {},
): ReturnType<typeof addPlay> {
  return addPlay(book, key, finished(result, changes), STANDARD);
}

/** 在存储上记一次（标准档的参数）。 */
function recordIn(
  store: KeyValueStore | null,
  key: RecordKey,
  result: PlayResult,
  pending: RecordBook | null = null,
  changes: Partial<FinishedPlay> = {},
): Recorded {
  return recordPlay(store, key, finished(result, changes), STANDARD, pending);
}

/** 按顺序玩完几次，返回最后的成绩簿。 */
function played(book: RecordBook, plays: readonly (readonly [RecordKey, PlayResult])[]): RecordBook {
  return plays.reduce((current, [key, result]) => addTo(current, key, result).book, book);
}

describe('常数', () => {
  it('键名带项目名；格式版本 3（事件进界面时改成 2，赶车时改成 3）；最多记 200 班、最近 12 张留言卡；规则的修订号仍是 1', () => {
    expect(RECORDS_KEY).toBe('housekeeping-rush.records');
    expect(RECORDS_FORMAT).toBe(3);
    expect(MAX_RECORDS).toBe(200);
    expect(NOTE_MEMORY).toBe(12);
    expect(RULES_REVISION).toBe(1);
  });

  it('不进版本标记的是新手、全知、手写规则、老手、星级和要赶的车的数值', () => {
    expect(OFF_RECORD).toEqual(['novice', 'oracle', 'rulebook', 'veteran', 'stars', 'bus']);
  });

  it('空的成绩簿：格式 3，一班没玩，考勤卡是一格没打的第一张（正常松紧），没给过留言卡', () => {
    expect(EMPTY_BOOK).toEqual({ format: 3, shifts: [], card: { pace: 'normal', punches: [] }, notes: [] });
  });
});

describe('版本标记', () => {
  it('fnv1a：和公认的 32 位 FNV-1a 值对得上（ASCII 的码元就是字节）', () => {
    expect(fnv1a('')).toBe('811c9dc5');
    expect(fnv1a('a')).toBe('e40c292c');
    expect(fnv1a('foobar')).toBe('bf9cf968');
  });

  it('fnv1a：不足 8 位时前面补 0', () => {
    const short = Array.from({ length: 5000 }, (_, index) => `x${index}`).find((text) => fnv1a(text).startsWith('0'));
    if (short === undefined) throw new Error('测试：五千个串里应当有哈希以 0 开头的');
    expect(fnv1a(short)).toMatch(/^0[0-9a-f]{7}$/);
  });

  it('recordVersion：修订号、一个点、原文的哈希', () => {
    expect(recordVersion('abc')).toBe(`${RULES_REVISION}.${fnv1a('abc')}`);
    expect(recordVersion('abc')).not.toBe(recordVersion('abd'));
  });

  it.each([
    ['标准档', PARAMS.standard],
    ['ODD_PARAMS', ODD_PARAMS],
  ] as const)('recordParams（%s）：去掉 OFF_RECORD 那几项，别的键按原来的顺序、值原样', (_name, params) => {
    const kept = recordParams(params);
    const off: readonly string[] = OFF_RECORD;
    expect(Object.keys(kept)).toEqual(Object.keys(params).filter((name) => !off.includes(name)));
    for (const [name, value] of Object.entries(kept)) expect(value, name).toBe(params[name as keyof Params]);
  });

  /** 同一个种子，世界的参数换成 params（recordKey 照 world.params 重新生成，指纹里的房间和事件也跟着它）。 */
  function withParams(model: ShiftModel, params: Params): ShiftModel {
    return { ...model, world: { ...model.world, params } };
  }

  it('recordKey：种子和档照抄；同一班两次一样', () => {
    const model = startShift('k7m2qx', 'tight');
    const key = recordKey(model);
    expect(key.seed).toBe('k7m2qx');
    expect(key.tier).toBe('tight');
    expect(key.version).toMatch(/^1\.[0-9a-f]{8}$/);
    expect(recordKey(startShift('k7m2qx', 'tight'))).toEqual(key);
  });

  it('recordKey：指纹是不带描述目录重新生成的房间和事件，加上去掉 OFF_RECORD 的参数；带着描述算，标记就会不同', () => {
    const model = startShift('k7m2qx', 'tight');
    const { seed, params } = model.world;
    const plain = generate(seed, params);
    const fingerprint = (world: World): string =>
      JSON.stringify({ rooms: world.rooms, events: world.events, params: recordParams(params) });
    // startShift 带通用内容包生成，房间有描述；不带描述目录生成的没有。
    expect(model.world.rooms.some((room) => room.descriptionId !== null)).toBe(true);
    expect(plain.rooms.every((room) => room.descriptionId === null)).toBe(true);
    expect(recordKey(model).version).toBe(recordVersion(fingerprint(plain)));
    // 描述进了指纹，换一版描述目录本机的旧成绩就都作废了。
    expect(recordVersion(fingerprint(model.world))).not.toBe(recordKey(model).version);
  });

  it('参数的顶层键正好是这些：加了新的一项，先想好它进不进版本标记', () => {
    const keys = [
      'tier',
      'shift',
      'layout',
      'mix',
      'rooms',
      'messMultiplier',
      'cart',
      'callMinutes',
      'knockRefusedMinutes',
      'waitStepMinutes',
      'comeBackRounding',
      'checkout',
      'stayClues',
      'departureClues',
      'guests',
      'dnd',
      'vipDeadlines',
      'events',
      'penalties',
      'stars',
      'novice',
      'oracle',
      'rulebook',
      'veteran',
      'bus',
    ];
    const message =
      '参数加了或去掉了一项。只给几个幽灵、星级或要赶的车用、规则和计分都不读的，放进 src/ui/records.ts 的 OFF_RECORD' +
      '（不然调它会让本机的旧成绩都作废）；规则、计分或生成读的不用动。想好以后更新这里的名单。';
    for (const tier of ['standard', 'tight', 'weekend'] as const) expect(Object.keys(PARAMS[tier]), message).toEqual(keys);
    for (const name of OFF_RECORD) expect(keys).toContain(name);
  });

  it('recordKey：种子不同、档不同，标记就不同', () => {
    const versions = [
      recordKey(startShift('sim-0', 'standard')).version,
      recordKey(startShift('sim-1', 'standard')).version,
      recordKey(startShift('sim-0', 'tight')).version,
      recordKey(startShift('sim-0', 'weekend')).version,
    ];
    expect(new Set(versions).size).toBe(versions.length);
  });

  it('recordKey：只改几个幽灵、星级、要赶的车的数值，标记不变；改规则读的数值（电话几分钟、罚多少），标记就变', () => {
    const model = startShift('sim-0', 'standard');
    const base = model.world.params;
    const key = recordKey(model);
    const same: readonly Params[] = [
      { ...base, novice: { breakAt: base.novice.breakAt + 30 } },
      { ...base, oracle: { beamWidth: base.oracle.beamWidth + 8 } },
      { ...base, stars: { threeStarRegret: base.stars.threeStarRegret + 5 } },
      { ...base, rulebook: { ...base.rulebook, callNews: base.rulebook.callNews + 1 } },
      { ...base, veteran: { ...base.veteran, scenarios: base.veteran.scenarios + 20 } },
      { ...base, bus: { ...base.bus, every: base.bus.every + 10, card: { rounds: 7, need: 4 } } },
    ];
    // 不进版本标记的每一项都换过了。
    expect(OFF_RECORD.filter((name) => same.every((params) => params[name] === base[name]))).toEqual([]);
    for (const params of same) expect(recordKey(withParams(model, params)).version).toBe(key.version);
    const changed: readonly Params[] = [
      { ...base, callMinutes: base.callMinutes + 1 },
      { ...base, penalties: { ...base.penalties, unfinished: base.penalties.unfinished + 1 } },
    ];
    for (const params of changed) expect(recordKey(withParams(model, params)).version).not.toBe(key.version);
  });
});

describe('parseBook：读', () => {
  it('没有、空串、不是 JSON、不是对象、数组、没有 shifts、格式版本不对（0、字符串、小数、太大的数）：都是空的成绩簿', () => {
    const raws: readonly (string | null)[] = [
      null,
      '',
      'not json',
      '{',
      '"text"',
      '42',
      'null',
      '[]',
      '{}',
      '{"format":1}',
      '{"format":1,"shifts":{}}',
      stored([], 0),
      stored([], '1'),
      stored([], 1.5),
      stored([], 1e300),
      stored([], -2),
      JSON.stringify({ shifts: [sample()] }),
    ];
    for (const raw of raws) expect(parseBook(raw), String(raw)).toEqual(EMPTY_BOOK);
  });

  it('格式版本比现在的新（以后的版本写的）：null，就当没有', () => {
    expect(parseBook(stored([sample()], 4))).toBeNull();
    expect(parseBook(stored([], 7))).toBeNull();
  });

  it('说得通的记录照读；读出来的是新建的对象，多余的键不带', () => {
    const record = sample();
    expect(parseBook(stored([record]))).toEqual(bookOf([record]));
    const noisy = { ...record, extra: 1, first: { ...R1, extra: 2 }, best: { ...best(R2, 2), extra: 3 } };
    const book = parseBook(stored([noisy], RECORDS_FORMAT, { card: FIRST_CARD, notes: [], extra: true }));
    expect(book).toEqual(bookOf([record]));
    expect(JSON.stringify(book)).toBe(JSON.stringify(bookOf([record])));
  });

  it('判负、违规、没有最好的一次：说得通的几种照读', () => {
    const records: readonly ShiftRecord[] = [
      // 只玩完一次，判负了：没有最好的一次。
      sample({ seed: 'a', plays: 1, first: FAILED, best: null, last: FAILED }),
      // 只玩完一次，记了违规：也没有最好的一次。
      sample({ seed: 'b', plays: 1, first: V, best: null, last: V }),
      // 第一次违规、最好的是第二次、最近一次判负。
      sample({ seed: 'c', first: V, best: best(R2, 2), last: FAILED }),
      // 第一次判负、最好的是最近一次。
      sample({ seed: 'd', plays: 2, first: FAILED, best: best(R3, 2), last: R3 }),
      // 三次都不算：第一次判负，最近一次违规，没有最好的一次。
      sample({ seed: 'e', first: FAILED, best: null, last: V }),
    ];
    for (const record of records) expect(isShiftRecord(record), record.seed).toBe(true);
    expect(parseBook(stored(records))).toEqual(bookOf(records));
  });

  it('每一种说不通的记录都丢掉，别的照留', () => {
    const good = sample({ seed: 'good' });
    const bad: readonly (readonly [string, unknown])[] = [
      ['不是对象', 'text'],
      ['null', null],
      ['数组', [1, 2]],
      ['种子不是字符串', { ...sample(), seed: 7 }],
      ['种子是空的', sample({ seed: '' })],
      ['种子首尾有空白', sample({ seed: ' k7m2qx' })],
      ['种子超过 64 个码位', sample({ seed: 'x'.repeat(65) })],
      ['档不认识', { ...sample(), tier: 'hard' }],
      ['档是原型上的名字', { ...sample(), tier: 'toString' }],
      ['版本标记是空的', sample({ version: '' })],
      ['版本标记不是字符串', { ...sample(), version: 1 }],
      ['plays 是 0', sample({ plays: 0, best: best(R1, 1), first: R1, last: R1 })],
      ['plays 是小数', { ...sample(), plays: 2.5 }],
      ['plays 是字符串', { ...sample(), plays: '3' }],
      ['没有 first', { ...sample(), first: undefined }],
      ['finish 是小数', sample({ first: { ...R1, finish: 480.5 } })],
      ['lead 是字符串', { ...sample(), last: { ...R3, lead: '10' } }],
      ['regret 太大', sample({ last: { ...R3, regret: 2 ** 60 } })],
      ['best 没有 play', { ...sample(), best: { finish: R2.finish, lead: R2.lead, regret: R2.regret } }],
      ['best 是 undefined（没有最好的一次要写 null）', { ...sample(), best: undefined }],
      ['一次成绩的 kind 不认识', { ...sample(), first: { ...R1, kind: 'won' } }],
      ['一次成绩没有 kind', { ...sample(), last: { finish: R3.finish, lead: R3.lead, regret: R3.regret, violation: false } }],
      ['violation 不是布尔值', { ...sample(), last: { ...R3, violation: 'no' } }],
      ['没有 violation', { ...sample(), first: { kind: 'scored', finish: R1.finish, lead: R1.lead, regret: R1.regret } }],
      ['最好的一次是违规的那一次（第 1 次）', sample({ plays: 1, first: V, best: best(V, 1), last: V })],
      ['最好的一次是违规的最近一次', sample({ best: best(V, 3), last: V })],
      ['最好的一次是判负的第一次', sample({ first: FAILED, best: best(R1, 1) })],
      ['没有最好的一次，第一次却能当', sample({ best: null, last: FAILED })],
      ['没有最好的一次，最近一次却能当', sample({ first: FAILED, best: null })],
      ['只玩完一次，第一次判负、最近一次有成绩', sample({ plays: 1, first: FAILED, best: null, last: R1 })],
      ['只玩完一次，违没违规不一样', sample({ plays: 1, first: { ...R2, violation: true }, best: best(R2, 1), last: R2 })],
      ['best.play 是 0', sample({ best: best(R2, 0) })],
      ['best.play 比 plays 大', sample({ best: best(R2, 4) })],
      // 下面每一种只违反一条（别的几条都满足），哪一条漏查都抓得到。
      ['best 比第一次晚（不比最近一次晚）', sample({ first: R3, best: best(R2, 2, { finish: 475 }), last: R1 })],
      ['best 比最近一次晚（不比第一次晚）', sample({ best: best(R2, 2, { finish: 471 }) })],
      ['best 是第 1 次却和第一次不同', sample({ best: best(R2, 1) })],
      ['best 是第 1 次，只有 finish 和第一次不同', sample({ first: R3, best: best(R3, 1, { finish: 469 }), last: R1 })],
      ['best 是第 1 次，只有 lead 和第一次不同', sample({ first: R2, best: best(R2, 1, { lead: 26 }), last: R3 })],
      ['best 是第 1 次，只有 regret 和第一次不同', sample({ first: R2, best: best(R2, 1, { regret: 26 }), last: R3 })],
      ['best 是最近一次却和最近一次不同', sample({ best: best(R2, 3) })],
      ['best 是最近一次，只有 regret 和最近一次不同', sample({ last: { ...R2, regret: 26 }, best: best(R2, 3) })],
      ['只玩完一次，第一次和最近一次不同', sample({ plays: 1, best: best(R2, 1), first: R2, last: R3 })],
      ['没有要赶的车（赶车以前记的要写 null）', { ...sample(), line: undefined }],
      ['要赶的车是小数', { ...sample(), line: 460.5 }],
      ['要赶的车是字符串', { ...sample(), line: '460' }],
      ['没有走法（赶车以前记的要写 null）', { ...sample(), moves: undefined }],
      ['走法不是字符串', { ...sample(), moves: ['s1201', 'f'] }],
    ];
    for (const [label, entry] of bad) {
      expect(parseBook(stored([entry, good])), label).toEqual(bookOf([good]));
    }
  });

  it('plays 至少是 1（开头第 1 条）：没有最好的一次时也查', () => {
    // 一直判负、违规的一班没有最好的一次，玩完的次数照样不能是 0 或者负数。
    for (const plays of [0, -1]) {
      const violated = sample({ plays, first: V, best: null, last: V });
      expect(isShiftRecord(violated), `违规，${plays} 次`).toBe(false);
      expect(parseBook(stored([violated, sample({ plays, seed: 'f', first: FAILED, best: null, last: FAILED })])), `${plays} 次`).toEqual(bookOf([]));
    }
  });

  it('要赶的车、走法是 null 的照读（赶车以前记下、以后又写回来的）', () => {
    const records = [sample({ line: null }), sample({ seed: 'b', moves: null }), sample({ seed: 'c', line: null, moves: null })];
    expect(parseBook(stored(records))).toEqual(bookOf(records));
  });

  it('只玩完一次、三份成绩相同：说得通；best 是第 1 次又是最近一次时两边都要相同', () => {
    const once = sample({ plays: 1, first: R2, best: best(R2, 1), last: R2 });
    expect(isShiftRecord(once)).toBe(true);
    // 直接调 isShiftRecord（不经 parseBook 的整数检查）：best 是第 0 次也不行，不然只玩完一次时第一次和最近一次可以不同。
    expect(isShiftRecord(sample({ plays: 1, first: R2, best: best(R2, 0), last: R3 }))).toBe(false);
    expect(parseBook(stored([once]))?.shifts).toEqual([once]);
    expect(isShiftRecord(sample({ plays: 2, first: R2, best: best(R2, 1), last: R1 }))).toBe(true);
    expect(isShiftRecord(sample({ plays: 2, first: R1, best: best(R2, 2), last: R2 }))).toBe(true);
  });

  it('同一班（种子和档都相同）重复的只留前面那条，不管版本；种子相同档不同的是两班', () => {
    const first = sample({ version: '1.aaaaaaaa' });
    const again = sample({ version: '1.bbbbbbbb', plays: 1, first: R3, best: best(R3, 1), last: R3 });
    const tight = sample({ tier: 'tight' });
    expect(parseBook(stored([first, again, tight]))?.shifts).toEqual([first, tight]);
  });

  it('超过 MAX_RECORDS 条：只留前面 MAX_RECORDS 条', () => {
    const many = Array.from({ length: MAX_RECORDS + 5 }, (_, index) => sample({ seed: `s${index}` }));
    const book = parseBook(stored(many));
    expect(book?.shifts.length).toBe(MAX_RECORDS);
    expect(book?.shifts.at(-1)?.seed).toBe(`s${MAX_RECORDS - 1}`);
  });

  it('serializeBook 写出去再读回来不变（含判负、违规和没有最好的一次，考勤卡上四种章，给过的留言卡）', () => {
    const book: RecordBook = {
      ...played(EMPTY_BOOK, [
        [KEY, R1],
        [{ ...KEY, seed: 'other' }, R2],
        [KEY, R2],
        [KEY, R3],
        [{ ...KEY, seed: 'failed' }, FAILED],
        [{ ...KEY, seed: 'violation' }, V],
        [{ ...KEY, seed: 'violation' }, FAILED],
      ]),
      notes: ['wallet.2', 'towels.1'],
    };
    // 四班第一次玩完，打了四格：没赶上、赶上、判负、违规；再玩的三次是练习，不打。
    expect(book.card).toEqual({ pace: 'normal', punches: [R1, R2, FAILED, V].map((result) => punchFor(result)) });
    expect(parseBook(serializeBook(book))).toEqual(book);
    expect(serializeBook(book)).toBe(JSON.stringify(book));
    expect(findRecord(book, { ...KEY, seed: 'violation' })?.best).toBeNull();
  });
});

describe('parseBook：考勤卡和留言卡', () => {
  const record = sample();
  const punches: readonly Punch[] = [
    { line: 460, stamp: 'caught', finish: 460 },
    { line: 460, stamp: 'missed', finish: 461 },
    { line: 440, stamp: 'violation', finish: 430 },
    { line: 440, stamp: 'violation', finish: 500 },
    { line: 480, stamp: 'failed', finish: null },
  ];

  it('说得通的考勤卡照读：四种松紧、四种章（正好踩着点算赶上，晚一分钟算没赶上，违规的早晚都行，判负的没有钟点）', () => {
    for (const pace of ['loose', 'normal', 'tight', 'hard'] as const) {
      const card: Card = { pace, punches };
      expect(parseBook(stored([record], RECORDS_FORMAT, { card, notes: [] })), pace).toEqual(bookOf([record], { card }));
    }
  });

  it('读出来的考勤卡是新建的，多余的键不带', () => {
    const noisy = { pace: 'tight', punches: [{ line: 460, stamp: 'caught', finish: 455, extra: 1 }], extra: 2 };
    const book = parseBook(stored([], RECORDS_FORMAT, { card: noisy, notes: [] }));
    expect(book?.card).toStrictEqual({ pace: 'tight', punches: [{ line: 460, stamp: 'caught', finish: 455 }] });
  });

  it('有一处说不通，整张换成第一张卡，各班的记录和留言卡不受影响', () => {
    const good: Punch = { line: 460, stamp: 'caught', finish: 455 };
    const withPunch = (punch: unknown): unknown => ({ pace: 'tight', punches: [good, punch, good] });
    const bad: readonly (readonly [string, unknown])[] = [
      ['没有考勤卡', undefined],
      ['null', null],
      ['数组', [good]],
      ['没有松紧', { punches: [good] }],
      ['松紧不认识', { pace: 'slow', punches: [good] }],
      ['松紧是原型上的名字', { pace: 'toString', punches: [good] }],
      ['没有 punches', { pace: 'tight' }],
      ['punches 不是数组', { pace: 'tight', punches: { 0: good } }],
      ['有一格是 null', withPunch(null)],
      ['有一格不是对象', withPunch('caught')],
      ['钟点是小数', withPunch({ ...good, line: 460.5 })],
      ['钟点是字符串', withPunch({ ...good, line: '460' })],
      ['章不认识', withPunch({ ...good, stamp: 'late' })],
      ['盖着赶上了，却晚一分钟', withPunch({ line: 460, stamp: 'caught', finish: 461 })],
      ['盖着没赶上，却正好赶上', withPunch({ line: 460, stamp: 'missed', finish: 460 })],
      ['赶上的没有下班时间', withPunch({ line: 460, stamp: 'caught', finish: null })],
      ['违规的没有下班时间', withPunch({ line: 460, stamp: 'violation', finish: null })],
      ['下班时间是小数', withPunch({ line: 460, stamp: 'missed', finish: 470.5 })],
      ['判负的有下班时间', withPunch({ line: 460, stamp: 'failed', finish: 455 })],
      ['判负的没写下班时间', withPunch({ line: 460, stamp: 'failed' })],
    ];
    for (const [label, card] of bad) {
      const raw = stored([record], RECORDS_FORMAT, { card, notes: ['towels.1'] });
      expect(parseBook(raw), label).toEqual(bookOf([record], { card: FIRST_CARD, notes: ['towels.1'] }));
    }
  });

  it('留言卡：不是字符串的丢掉，再留前面 NOTE_MEMORY 张；认不出的编号留着；不是数组就当没给过', () => {
    const notesOf = (notes: unknown): readonly string[] | undefined =>
      parseBook(stored([record], RECORDS_FORMAT, { card: FIRST_CARD, notes }))?.notes;
    expect(notesOf(['towels.1', 7, null, 'gone.9', ['wallet.1'], 'wallet.1'])).toEqual(['towels.1', 'gone.9', 'wallet.1']);
    const ids = Array.from({ length: NOTE_MEMORY + 3 }, (_, index) => `n${index}`);
    expect(notesOf(ids)).toEqual(ids.slice(0, NOTE_MEMORY));
    // 先丢掉不是字符串的，再数张数：前面三个坏的不占名额。
    expect(notesOf([1, 2, 3, ...ids])).toEqual(ids.slice(0, NOTE_MEMORY));
    for (const notes of [undefined, null, 'towels.1', { 0: 'towels.1' }]) expect(notesOf(notes), String(notes)).toEqual([]);
  });
});

describe('parseBook：以前的格式照读', () => {
  /** 格式 1（事件进界面以前，f4290c4 那一版）写下的原文：R1、R2、R3 三次，一次成绩只有三个数。 */
  const V1 =
    '{"format":1,"shifts":[{"seed":"k7m2qx","tier":"standard","version":"1.0000abcd","plays":3,' +
    '"first":{"finish":480,"lead":0,"regret":50},"best":{"finish":455,"lead":25,"regret":25,"play":2},' +
    '"last":{"finish":470,"lead":10,"regret":40}}]}';
  /** 格式 2（赶车以前，e52f628 那一版）写下的原文：判负过一次的一班在前面，后面还是那三次。 */
  const V2 =
    '{"format":2,"shifts":[{"seed":"sim-1","tier":"tight","version":"1.0000ffff","plays":2,' +
    '"first":{"kind":"failed"},"best":null,"last":{"kind":"scored","finish":440,"lead":40,"regret":10,"violation":true}},' +
    '{"seed":"k7m2qx","tier":"standard","version":"1.0000abcd","plays":3,' +
    '"first":{"kind":"scored","finish":480,"lead":0,"regret":50,"violation":false},' +
    '"best":{"finish":455,"lead":25,"regret":25,"play":2},' +
    '"last":{"kind":"scored","finish":470,"lead":10,"regret":40,"violation":false}}]}';
  /** 读出来的那一班：赶车以前没记要赶哪班车和走法。 */
  const old = sample({ line: null, moves: null });
  const other: ShiftRecord = {
    seed: 'sim-1',
    tier: 'tight',
    version: '1.0000ffff',
    plays: 2,
    first: FAILED,
    best: null,
    last: V,
    line: null,
    moves: null,
  };

  it('格式 1：每一次都当有成绩、没违规（那时没有事件）；要赶的车、走法是 null，考勤卡一格没打，留言卡没给过', () => {
    expect(parseBook(V1)).toEqual(bookOf([old]));
  });

  it('格式 2：判负、违规照读；要赶的车、走法是 null，考勤卡一格没打，留言卡没给过', () => {
    expect(parseBook(V2)).toEqual(bookOf([other, old]));
  });

  it('以后才有的键在旧格式里不读：有了也当没有', () => {
    const card: Card = { pace: 'hard', punches: [{ line: 460, stamp: 'caught', finish: 455 }] };
    const rest = { card, notes: ['towels.1'] };
    const v1 = { finish: R1.finish, lead: R1.lead, regret: R1.regret };
    const noisy = { ...KEY, plays: 1, first: { ...v1, kind: 'failed', violation: true }, best: best(R1, 1), last: v1, line: 460, moves: 'f' };
    expect(parseBook(stored([noisy], 1, rest))).toEqual(
      bookOf([sample({ plays: 1, first: R1, best: best(R1, 1), last: R1, line: null, moves: null })]),
    );
    // 要赶的车、走法写得不对的，在旧格式里也不看，照读。
    expect(parseBook(stored([{ ...sample(), line: 'x', moves: 7 }], 2, rest))).toEqual(bookOf([old]));
  });

  it('格式 1 里说不通的照样丢掉：一次成绩只写判负、没有最好的一次（null）、少一个数、最好的一次比第一次晚', () => {
    const v1 = (result: ScoredPlay): { finish: number; lead: number; regret: number } => ({
      finish: result.finish,
      lead: result.lead,
      regret: result.regret,
    });
    const right = { ...KEY, plays: 3, first: v1(R1), best: best(R2, 2), last: v1(R3) };
    const bad: readonly (readonly [string, unknown])[] = [
      ['一次成绩只写判负', { ...right, last: { kind: 'failed' } }],
      ['最好的一次是 null', { ...right, best: null }],
      ['少了 regret', { ...right, first: { finish: R1.finish, lead: R1.lead } }],
      ['最好的一次比第一次晚', { ...right, best: best(R2, 2, { finish: 481 }) }],
    ];
    for (const [label, entry] of bad) {
      expect(parseBook(stored([entry, { ...right, seed: 'good' }], 1, {})), label).toEqual(bookOf([{ ...old, seed: 'good' }]));
    }
  });

  it('格式 2 里说不通的照样丢掉：没有最好的一次，第一次却能当；一次成绩没有 kind（格式 1 的写法）', () => {
    const right = { ...KEY, plays: 3, first: R1, best: best(R2, 2), last: R3 };
    const bad: readonly (readonly [string, unknown])[] = [
      ['没有最好的一次，第一次却能当', { ...right, best: null }],
      ['一次成绩没有 kind', { ...right, last: { finish: R3.finish, lead: R3.lead, regret: R3.regret } }],
    ];
    for (const [label, entry] of bad) {
      expect(parseBook(stored([entry, { ...right, seed: 'good' }], 2, {})), label).toEqual(bookOf([{ ...old, seed: 'good' }]));
    }
  });

  it.each([
    ['格式 1', V1, []],
    ['格式 2', V2, [other]],
  ] as const)('%s 接着记：第 4 次是练习，要赶的车和走法从这一次记起，没有上一次的走法；写回去是格式 3', (_label, raw, others) => {
    const store = memoryStore({ [RECORDS_KEY]: raw });
    expect(recordIn(store, KEY, V)).toEqual({
      outcome: {
        play: 4,
        result: V,
        first: R1,
        previousBest: best(R2, 2),
        stale: false,
        card: FIRST_CARD,
        previousMoves: null,
        note: null,
        saved: true,
      },
      pending: null,
    });
    const written = store.items.get(RECORDS_KEY) ?? '';
    expect(JSON.parse(written)).toMatchObject({ format: 3 });
    expect(parseBook(written)).toEqual(bookOf([sample({ plays: 4, last: V }), ...others]));
  });

  it.each([
    ['格式 2（赶车以前）', V2.replace('k7m2qx', 'e89g7k').replace('1.0000abcd', '1.ec0f24ea'), null],
    [
      '格式 3（赶车那一版）',
      stored([sample({ seed: 'e89g7k', version: '1.ec0f24ea' })], RECORDS_FORMAT, { card: cardOf(R1, R2), notes: [] }),
      cardOf(R1, R2),
    ],
  ] as const)('电话还是 2 分钟的那几版记下的 e89g7k 标准档（%s）：现在打开是旧版本，不拿来比，要赶的车当场算；考勤卡接着用', (_label, raw, card) => {
    const key = recordKey(startShift('e89g7k', 'standard'));
    const store = memoryStore({ [RECORDS_KEY]: raw });
    expect(readHome(store, key)).toEqual({ kind: 'stale' });
    expect(readDuty(store, key, STANDARD)).toEqual({ line: null, pace: 'normal' });
    expect(readHomeCard(store)).toEqual(card);
    // 再玩一次算第一次，照样打在原来那张卡上；没有上一次的走法可比。
    const { outcome } = recordIn(store, key, R3);
    expect(outcome).toMatchObject({ play: 1, first: R3, previousBest: null, stale: true, previousMoves: null });
    expect(outcome.card.punches).toHaveLength((card?.punches.length ?? 0) + 1);
  });
});

describe('addPlay：玩完一次', () => {
  it('第一次：第 1 次，第一次就是这一次，以前没有最好的；记录排在最前面，三份成绩都是这一次', () => {
    const { book, outcome } = addTo(EMPTY_BOOK, KEY, R1);
    expect(outcome).toEqual({
      play: 1,
      result: R1,
      first: R1,
      previousBest: null,
      stale: false,
      card: cardOf(R1),
      previousMoves: null,
      note: null,
    });
    const record = { ...KEY, plays: 1, first: R1, best: best(R1, 1), last: R1, line: LINE, moves: MOVES };
    expect(book).toEqual(bookOf([record], { card: cardOf(R1) }));
    expect(book.shifts.every(isShiftRecord)).toBe(true);
  });

  it('同一个版本接着记：更早是新的最好（记下第几次），第一次不变，最近一次换成这一次', () => {
    const once = addTo(EMPTY_BOOK, KEY, R1).book;
    const { book, outcome } = addTo(once, KEY, R2);
    expect(outcome).toEqual({
      play: 2,
      result: R2,
      first: R1,
      previousBest: best(R1, 1),
      stale: false,
      card: cardOf(R1),
      previousMoves: MOVES,
      note: null,
    });
    expect(findRecord(book, KEY)).toEqual(sample({ plays: 2, first: R1, best: best(R2, 2), last: R2 }));
  });

  it('更晚：最好的一次不变；一样早：留先玩的那一次', () => {
    const twice = played(EMPTY_BOOK, [
      [KEY, R1],
      [KEY, R2],
    ]);
    const worse = addTo(twice, KEY, R3);
    expect(worse.outcome.previousBest).toEqual(best(R2, 2));
    expect(findRecord(worse.book, KEY)).toEqual(sample({ plays: 3, first: R1, best: best(R2, 2), last: R3 }));
    const tie: ScoredPlay = { ...R2, lead: R2.lead + 1, regret: R2.regret - 1 };
    const even = addTo(twice, KEY, tie);
    expect(findRecord(even.book, KEY)).toEqual(sample({ plays: 3, first: R1, best: best(R2, 2), last: tie }));
  });

  it('别的版本的记录：当没玩过（stale），这一次是第 1 次，替换掉旧的那一条', () => {
    const old = played(EMPTY_BOOK, [
      [{ ...KEY, version: '1.ffffffff' }, R2],
      [{ ...KEY, version: '1.ffffffff' }, R1],
    ]);
    const { book, outcome } = addTo(old, KEY, R3);
    expect(outcome).toMatchObject({ play: 1, result: R3, first: R3, previousBest: null, stale: true });
    expect(book.shifts).toEqual([sample({ plays: 1, first: R3, best: best(R3, 1), last: R3 })]);
  });

  it('玩完的这一班挪到最前面，别的班照原来的顺序；种子相同、档不同的是另一班', () => {
    const a = { ...KEY, seed: 'a' };
    const b = { ...KEY, seed: 'b' };
    const aTight = { ...a, tier: 'tight' as Tier };
    const book = played(EMPTY_BOOK, [
      [a, R1],
      [b, R1],
      [aTight, R1],
      [b, R2],
    ]);
    expect(book.shifts.map((record) => [record.seed, record.tier, record.plays])).toEqual([
      ['b', 'standard', 2],
      ['a', 'tight', 1],
      ['a', 'standard', 1],
    ]);
  });

  it('超过 MAX_RECORDS 条：丢掉最久没玩的；再玩已经记着的一班不丢', () => {
    const full = bookOf(Array.from({ length: MAX_RECORDS }, (_, index) => sample({ seed: `s${index}` })));
    const added = addTo(full, { ...KEY, seed: 'new' }, R1).book;
    expect(added.shifts.length).toBe(MAX_RECORDS);
    expect(added.shifts[0]?.seed).toBe('new');
    expect(added.shifts.some((record) => record.seed === `s${MAX_RECORDS - 1}`)).toBe(false);
    expect(added.shifts.some((record) => record.seed === `s${MAX_RECORDS - 2}`)).toBe(true);
    const again = addTo(full, { ...KEY, seed: `s${MAX_RECORDS - 1}` }, R1).book;
    expect(again.shifts.length).toBe(MAX_RECORDS);
    expect(again.shifts[0]?.seed).toBe(`s${MAX_RECORDS - 1}`);
    expect(again.shifts.at(-1)?.seed).toBe(`s${MAX_RECORDS - 2}`);
  });

  it('不修改传入的成绩簿和要记的那一次（深度冻结的照样能用；接着记、另开一班、打卡、给留言卡都试过）', () => {
    const book = deepFreeze({ ...played(EMPTY_BOOK, [[KEY, R1], [{ ...KEY, seed: 'b' }, R1]]), notes: ['wallet.1'] });
    const before = JSON.stringify(book);
    const plays: readonly (readonly [RecordKey, PlayResult])[] = [
      [KEY, R2],
      [{ ...KEY, seed: 'c' }, R3],
    ];
    for (const [key, result] of plays) {
      const play = deepFreeze(finished({ ...result }, { notes: [noteOf('towels.1', true)] }));
      expect(() => addPlay(book, key, play, STANDARD)).not.toThrow();
    }
    expect(JSON.stringify(book)).toBe(before);
  });
});

/** 一张能给的留言卡（addPlay 只看编号和写不写）：送了毛巾的那件事。 */
function noteOf(id: Note['id'], sent: boolean): Note {
  return { id, sent, deed: { kind: 'towels', floor: 12, minutes: 2 } };
}

describe('addPlay：要赶的车和走法', () => {
  /** 考勤卡后来换了松紧，这一次算出来要赶的是早 20 分钟的那班。 */
  const earlier = punchFor(R2, LINE - 20);

  it('要赶的车记第一次玩完时的那一班，再玩不换；走法记最近一次的，交回上一次的', () => {
    const first = addTo(EMPTY_BOOK, KEY, R1, { moves: 's1201 f' });
    const second = addTo(first.book, KEY, R2, { punch: earlier, moves: 's1202 f' });
    const third = addTo(second.book, KEY, R3, { punch: earlier, moves: 's1203 f' });
    const plays = [first, second, third];
    expect(plays.map(({ book }) => findRecord(book, KEY)?.line)).toEqual([LINE, LINE, LINE]);
    expect(plays.map(({ book }) => findRecord(book, KEY)?.moves)).toEqual(['s1201 f', 's1202 f', 's1203 f']);
    expect(plays.map(({ outcome }) => outcome.previousMoves)).toEqual([null, 's1201 f', 's1202 f']);
  });

  it('别的版本的记录当没玩过：要赶的车换成这一次的，不交回那时的走法（规则变了，照着走不通）', () => {
    const old = played(EMPTY_BOOK, [[{ ...KEY, version: '1.ffffffff' }, R1]]);
    const { book, outcome } = addTo(old, KEY, R2, { punch: earlier, moves: 's1202 f' });
    expect(findRecord(book, KEY)).toMatchObject({ line: LINE - 20, moves: 's1202 f' });
    expect(outcome.previousMoves).toBeNull();
  });

  it('赶车以前记下的（要赶的车和走法是 null）：要赶的车从这一次记起，没有上一次的走法', () => {
    const { book, outcome } = addTo(bookOf([sample({ line: null, moves: null })]), KEY, R2, { punch: earlier, moves: 's1202 f' });
    expect(findRecord(book, KEY)).toMatchObject({ plays: 4, line: LINE - 20, moves: 's1202 f' });
    expect(outcome.previousMoves).toBeNull();
  });
});

describe('addPlay：考勤卡', () => {
  it('第一次玩完一班打一格，写进成绩簿、交回来；练习不打，交回的是原来那张；档不同也打在同一张上', () => {
    const first = addTo(EMPTY_BOOK, KEY, R1);
    const again = addTo(first.book, KEY, R2);
    const other = addTo(again.book, { ...KEY, tier: 'weekend' }, R2);
    expect(first.outcome.card).toEqual(cardOf(R1));
    expect(again.outcome.card).toEqual(cardOf(R1));
    expect(other.outcome.card).toEqual(cardOf(R1, R2));
    for (const { book, outcome } of [first, again, other]) expect(book.card).toEqual(outcome.card);
  });

  it('旧版本的记录当没玩过：照打一格', () => {
    const old = played(EMPTY_BOOK, [[{ ...KEY, version: '1.ffffffff' }, R1]]);
    expect(addTo(old, KEY, R2).outcome.card).toEqual(cardOf(R1, R2));
  });

  it('打完了的留到下一班打卡时才换：过了的下一张紧一档，几班算过由 params 定', () => {
    const quick: Params = { ...STANDARD, bus: { ...STANDARD.bus, card: { rounds: 3, need: 2 } } };
    const results = [R2, R2, R1];
    const cards = (params: Params): Card[] => {
      let book: RecordBook = EMPTY_BOOK;
      return results.map((result, index) => {
        const added = addPlay(book, { ...KEY, seed: `s${index}` }, finished(result), params);
        book = added.book;
        return added.outcome.card;
      });
    };
    // 三班里赶上两班就过：第二格以后这张卡过了，还是它；第三班打在紧一档的新卡上。
    expect(cards(quick)).toEqual([cardOf(R2), cardOf(R2, R2), { pace: 'tight', punches: [punchFor(R1)] }]);
    // 五班里要赶上三班（标准档）：同样的三班都在第一张卡上。
    expect(cards(STANDARD)).toEqual([cardOf(R2), cardOf(R2, R2), cardOf(R2, R2, R1)]);
  });
});

describe('addPlay：留言卡', () => {
  const later = { ...KEY, seed: 'later' };
  /** 玩过别的班的成绩簿，最近给过 notes 这几张。 */
  const seen = (notes: readonly string[]): RecordBook => ({ ...played(EMPTY_BOOK, [[KEY, R1]]), notes });

  it('给的是会写的里面最近没给过的第一张，记到最前面', () => {
    const notes = [noteOf('wallet.1', false), noteOf('towels.1', true), noteOf('towels.2', true)];
    const first = addTo(seen(['rush.1']), later, R2, { notes });
    expect(first.outcome.note).toEqual(notes[1]);
    expect(first.book.notes).toEqual(['towels.1', 'rush.1']);
    const second = addTo(first.book, { ...KEY, seed: 'next' }, R2, { notes });
    expect(second.outcome.note).toEqual(notes[2]);
    expect(second.book.notes).toEqual(['towels.2', 'towels.1', 'rush.1']);
  });

  it('没有能给的、都不写、会写的最近都给过：不给，记着的不变', () => {
    for (const notes of [[], [noteOf('wallet.1', false)], [noteOf('towels.1', true), noteOf('wallet.1', false)]]) {
      const { book, outcome } = addTo(seen(['towels.1']), later, R2, { notes });
      expect(outcome.note).toBeNull();
      expect(book.notes).toEqual(['towels.1']);
    }
  });

  it('头一回玩完（成绩簿里一班都没有）：不写的也当会写，第一张就给；第二班起照写不写', () => {
    const notes = [noteOf('wallet.1', false), noteOf('towels.1', true)];
    const first = addTo(EMPTY_BOOK, KEY, R1, { notes });
    expect(first.outcome.note).toEqual(notes[0]);
    expect(first.book.notes).toEqual(['wallet.1']);
    expect(addTo(first.book, later, R1, { notes: [noteOf('wallet.2', false)] }).outcome.note).toBeNull();
    // 记录都读坏了、只剩给过哪几张：还算头一回，给过的照样让开。
    expect(addTo(bookOf([], { notes: ['wallet.1'] }), KEY, R1, { notes }).outcome.note).toEqual(notes[1]);
  });

  it('练习不给，哪怕能给；旧版本的记录当没玩过，照给', () => {
    const notes = [noteOf('towels.1', true)];
    const practice = addTo(seen([]), KEY, R2, { notes });
    expect(practice.outcome).toMatchObject({ play: 2, note: null });
    expect(practice.book.notes).toEqual([]);
    const stale = addTo(seen([]), { ...KEY, version: '1.ffffffff' }, R2, { notes });
    expect(stale.outcome).toMatchObject({ play: 1, stale: true, note: notes[0] });
  });

  it('记着最近 NOTE_MEMORY 张：里面最早的一张还让开，再给一张别的把它挤出去，又能给了', () => {
    const others = Array.from({ length: NOTE_MEMORY - 1 }, (_, index) => `n${index}`);
    const notes = [noteOf('towels.1', true)];
    expect(addTo(seen([...others, 'towels.1']), later, R2, { notes }).outcome.note).toBeNull();
    const pushed = addTo(seen([...others, 'towels.1']), later, R2, { notes: [noteOf('wallet.1', true)] }).book;
    expect(pushed.notes).toEqual(['wallet.1', ...others]);
    expect(addTo(pushed, { ...KEY, seed: 'next' }, R2, { notes }).outcome.note).toEqual(notes[0]);
  });
});

describe('recordPlay：班次结束时记一次', () => {
  it('假存储：第一次写下，第二次接着记（练习），写进去的就是 serializeBook 的样子；存进去了不交回 pending', () => {
    const store = memoryStore();
    const note = noteOf('towels.1', true);
    expect(recordIn(store, KEY, R1, null, { notes: [note] })).toEqual({
      outcome: {
        play: 1,
        result: R1,
        first: R1,
        previousBest: null,
        stale: false,
        card: cardOf(R1),
        previousMoves: null,
        note,
        saved: true,
      },
      pending: null,
    });
    expect(recordIn(store, KEY, R2)).toEqual({
      outcome: {
        play: 2,
        result: R2,
        first: R1,
        previousBest: best(R1, 1),
        stale: false,
        card: cardOf(R1),
        previousMoves: MOVES,
        note: null,
        saved: true,
      },
      pending: null,
    });
    const raw = store.items.get(RECORDS_KEY) ?? null;
    expect(raw).toBe(serializeBook({ ...played(EMPTY_BOOK, [[KEY, R1], [KEY, R2]]), notes: ['towels.1'] }));
    expect(store.items.size).toBe(1);
  });

  it('没有存储、读写都抛错：saved 为 false，交回记上这一次的成绩簿；交回去接着记，第几次照样对（练习）', () => {
    for (const store of [brokenStore, null]) {
      let pending: RecordBook | null = null;
      const plays: number[] = [];
      for (const result of [R1, R2, R3]) {
        const play = recordIn(store, KEY, result, pending);
        expect(play.outcome.saved, String(store)).toBe(false);
        plays.push(play.outcome.play);
        pending = play.pending;
      }
      expect(plays).toEqual([1, 2, 3]);
      expect(pending).toEqual(played(EMPTY_BOOK, [[KEY, R1], [KEY, R2], [KEY, R3]]));
    }
  });

  it('读的时候抛错、写得进：不写（读不出不等于没有，写了会把存着的冲掉），照空的成绩簿算这一次', () => {
    const others = played(EMPTY_BOOK, [
      [{ ...KEY, seed: 'a' }, R1],
      [{ ...KEY, seed: 'b' }, R2],
    ]);
    const items = memoryStore({ [RECORDS_KEY]: serializeBook(others) });
    const unreadable = {
      getItem: (): string | null => {
        throw new Error('测试：读不出');
      },
      setItem: items.setItem,
    };
    const play = recordIn(unreadable, KEY, R1);
    expect(play.outcome).toMatchObject({ play: 1, saved: false });
    expect(play.pending).toEqual(played(EMPTY_BOOK, [[KEY, R1]]));
    expect(items.items.get(RECORDS_KEY)).toBe(serializeBook(others));
  });

  it('只是写不进（存满了）：照读出来的算，saved 为 false；交回的 pending 带着读出来的和这一次，接着记不再试着写', () => {
    const items = memoryStore();
    recordIn(items, KEY, R1);
    const writes: string[] = [];
    const full = {
      getItem: items.getItem,
      setItem: (_key: string, value: string): void => {
        writes.push(value);
        throw new Error('测试：存满了');
      },
    };
    const second = recordIn(full, KEY, R2);
    expect(second.outcome).toMatchObject({ play: 2, saved: false });
    expect(second.pending).toEqual(played(EMPTY_BOOK, [[KEY, R1], [KEY, R2]]));
    const third = recordIn(full, KEY, R3, second.pending);
    expect(third.outcome).toMatchObject({ play: 3, result: R3, first: R1, previousBest: best(R2, 2), stale: false, saved: false });
    expect(third.pending).toEqual(played(EMPTY_BOOK, [[KEY, R1], [KEY, R2], [KEY, R3]]));
    expect(writes).toHaveLength(1);
  });

  it('给了 pending：在它上面接着记，不读也不写存储', () => {
    const touched: string[] = [];
    const watched = {
      getItem: (key: string): string | null => {
        touched.push(`get ${key}`);
        return null;
      },
      setItem: (key: string): void => {
        touched.push(`set ${key}`);
      },
    };
    const pending = played(EMPTY_BOOK, [[KEY, R1]]);
    const play = recordIn(watched, KEY, R2, pending);
    expect(play.outcome).toMatchObject({ play: 2, result: R2, first: R1, previousBest: best(R1, 1), stale: false, saved: false });
    expect(play.pending).toEqual(played(pending, [[KEY, R2]]));
    expect(touched).toEqual([]);
  });

  it('存储里是以后的格式：照空的成绩簿算这一次，不写，原样不动', () => {
    const future = stored([sample()], 4);
    const store = memoryStore({ [RECORDS_KEY]: future });
    const play = recordIn(store, KEY, R1);
    expect(play.outcome).toMatchObject({ play: 1, saved: false });
    expect(play.pending).toEqual(played(EMPTY_BOOK, [[KEY, R1]]));
    expect(store.items.get(RECORDS_KEY)).toBe(future);
  });

  it('存储里是不是 JSON 的旧东西：当空的，写进新的成绩簿', () => {
    const store = memoryStore({ [RECORDS_KEY]: 'garbage' });
    expect(recordIn(store, KEY, R1)).toMatchObject({ outcome: { play: 1, saved: true }, pending: null });
    expect(parseBook(store.items.get(RECORDS_KEY) ?? null)?.shifts.length).toBe(1);
  });
});

describe('首页的上次成绩', () => {
  it('homeRecordOf：以后的格式、空的成绩簿是 null', () => {
    expect(homeRecordOf(null, KEY)).toBeNull();
    expect(homeRecordOf(EMPTY_BOOK, KEY)).toBeNull();
  });

  it('这一班有同一个版本的记录：玩过几次、第一次、最好的一次', () => {
    const book = played(EMPTY_BOOK, [
      [KEY, R1],
      [KEY, R2],
      [{ ...KEY, seed: 'later' }, R3],
    ]);
    expect(homeRecordOf(book, KEY)).toEqual({ kind: 'shift', plays: 2, first: R1, best: best(R2, 2) });
  });

  it('这一班只有别的版本的记录：stale，不写那时的成绩，也不拿别的班当上次（不管旧的那一条排在哪）', () => {
    const older = played(EMPTY_BOOK, [
      [{ ...KEY, version: '1.ffffffff' }, R1],
      [{ ...KEY, seed: 'latest', tier: 'tight' }, R3],
    ]);
    expect(homeRecordOf(older, KEY)).toEqual({ kind: 'stale' });
    const latest = played(EMPTY_BOOK, [
      [{ ...KEY, seed: 'older', tier: 'weekend' }, R2],
      [{ ...KEY, version: '1.ffffffff' }, R1],
    ]);
    expect(homeRecordOf(latest, KEY)).toEqual({ kind: 'stale' });
  });

  it('这一班没玩过：最近玩完的那一班的档和最近一次（那一班是不是旧版本的都一样写）', () => {
    const book = played(EMPTY_BOOK, [
      [{ ...KEY, seed: 'older', tier: 'weekend' }, R2],
      [{ ...KEY, seed: 'latest', tier: 'tight', version: '1.ffffffff' }, R1],
      [{ ...KEY, seed: 'latest', tier: 'tight', version: '1.ffffffff' }, R3],
    ]);
    expect(homeRecordOf(book, KEY)).toEqual({ kind: 'last', tier: 'tight', last: R3 });
    expect(homeRecordOf(book, { ...KEY, seed: 'never' })).toEqual({ kind: 'last', tier: 'tight', last: R3 });
  });

  it('readHome：从存储里读，只读不写；没有存储、读不出、以后的格式都照上面', () => {
    const store = memoryStore();
    expect(readHome(store, KEY)).toBeNull();
    recordIn(store, KEY, R1);
    const raw = store.items.get(RECORDS_KEY);
    expect(readHome(store, KEY)).toEqual({ kind: 'shift', plays: 1, first: R1, best: best(R1, 1) });
    expect(store.items.get(RECORDS_KEY)).toBe(raw);
    expect(readHome(null, KEY)).toBeNull();
    expect(readHome(brokenStore, KEY)).toBeNull();
    expect(readHome(memoryStore({ [RECORDS_KEY]: stored([sample()], 4) }), KEY)).toBeNull();
  });

  it('readHome：给了 pending（这次打开页面里没存进去的）就看它，不看存储', () => {
    const pending = played(EMPTY_BOOK, [[KEY, R1]]);
    const store = memoryStore({ [RECORDS_KEY]: serializeBook(played(EMPTY_BOOK, [[{ ...KEY, seed: 'other' }, R2]])) });
    expect(readHome(store, KEY, pending)).toEqual({ kind: 'shift', plays: 1, first: R1, best: best(R1, 1) });
    expect(readHome(brokenStore, KEY, pending)).toEqual({ kind: 'shift', plays: 1, first: R1, best: best(R1, 1) });
    expect(readHome(null, { ...KEY, seed: 'never' }, pending)).toEqual({ kind: 'last', tier: KEY.tier, last: R1 });
  });
});

describe('首页的考勤卡（readHomeCard）', () => {
  it('一格都没打过是 null；打过就是那张卡，打完了的也还给它（下一班打卡时才换）', () => {
    expect(readHomeCard(memoryStore())).toBeNull();
    const store = memoryStore();
    recordIn(store, KEY, R1);
    expect(readHomeCard(store)).toEqual(cardOf(R1));
    const passed = cardOf(R2, R2, R2);
    expect(readHomeCard(memoryStore({ [RECORDS_KEY]: serializeBook(bookOf([sample()], { card: passed })) }))).toEqual(passed);
  });

  it('只读不写；没有存储、读不出、以后的格式、赶车以前写的都是 null；给了 pending 就看它', () => {
    const store = memoryStore({ [RECORDS_KEY]: serializeBook(bookOf([sample()], { card: cardOf(R1, R2) })) });
    const raw = store.items.get(RECORDS_KEY);
    expect(readHomeCard(store)).toEqual(cardOf(R1, R2));
    expect(store.items.get(RECORDS_KEY)).toBe(raw);
    expect(readHomeCard(null)).toBeNull();
    expect(readHomeCard(brokenStore)).toBeNull();
    const card = cardOf(R1);
    expect(readHomeCard(memoryStore({ [RECORDS_KEY]: stored([sample()], 4, { card, notes: [] }) }))).toBeNull();
    expect(readHomeCard(memoryStore({ [RECORDS_KEY]: stored([sample()], 2, { card, notes: [] }) }))).toBeNull();
    expect(readHomeCard(store, bookOf([], { card }))).toEqual(card);
    expect(readHomeCard(store, EMPTY_BOOK)).toBeNull();
    expect(readHomeCard(brokenStore, bookOf([], { card }))).toEqual(card);
  });
});

describe('开工以前要知道的（readDuty）', () => {
  const storeOf = (book: RecordBook): ReturnType<typeof memoryStore> => memoryStore({ [RECORDS_KEY]: serializeBook(book) });

  it('没玩过这一班：不知道要赶哪班（当场算），松紧照考勤卡，第一张是正常', () => {
    expect(readDuty(memoryStore(), KEY, STANDARD)).toEqual({ line: null, pace: 'normal' });
    expect(readDuty(storeOf(bookOf([sample({ seed: 'other' })])), KEY, STANDARD)).toEqual({ line: null, pace: 'normal' });
    // 同一个种子、别的档是另一班。
    expect(readDuty(storeOf(bookOf([sample({ tier: 'tight' })])), KEY, STANDARD).line).toBeNull();
  });

  it('玩过这一班：还赶第一次那班车，不管考勤卡后来换了多紧；赶车以前记的没有，为 null', () => {
    const hard: Card = { pace: 'hard', punches: [] };
    expect(readDuty(storeOf(bookOf([sample()], { card: hard })), KEY, STANDARD)).toEqual({ line: LINE, pace: 'hard' });
    expect(readDuty(storeOf(bookOf([sample({ line: null })], { card: hard })), KEY, STANDARD)).toEqual({ line: null, pace: 'hard' });
  });

  it('只有旧版本的记录：当没玩过，那时要赶的车不算数', () => {
    expect(readDuty(storeOf(bookOf([sample({ version: '1.ffffffff' })])), KEY, STANDARD).line).toBeNull();
  });

  it('松紧按下一班打在哪张卡上算：没打完的是这张，过了的紧一档，没过的松一档；几班算过由 params 定', () => {
    const paceOf = (card: Card, params: Params = STANDARD): string => readDuty(storeOf(bookOf([], { card })), KEY, params).pace;
    expect(paceOf(cardOf(R2, R2))).toBe('normal');
    expect(paceOf(cardOf(R2, R2, R2))).toBe('tight');
    expect(paceOf(cardOf(R1, R1))).toBe('normal');
    expect(paceOf(cardOf(R1, R1, R1))).toBe('loose');
    const quick: Params = { ...STANDARD, bus: { ...STANDARD.bus, card: { rounds: 3, need: 2 } } };
    expect(paceOf(cardOf(R2, R2), quick)).toBe('tight');
  });

  it('只读不写；没有存储、读不出、以后的格式都当没玩过、第一张卡；给了 pending 就看它', () => {
    const book = bookOf([sample()], { card: { pace: 'hard', punches: [] } });
    const store = storeOf(book);
    const raw = store.items.get(RECORDS_KEY);
    readDuty(store, KEY, STANDARD);
    expect(store.items.get(RECORDS_KEY)).toBe(raw);
    const none = { line: null, pace: 'normal' };
    expect(readDuty(null, KEY, STANDARD)).toEqual(none);
    expect(readDuty(brokenStore, KEY, STANDARD)).toEqual(none);
    expect(readDuty(memoryStore({ [RECORDS_KEY]: stored([sample()], 4, { card: book.card, notes: [] }) }), KEY, STANDARD)).toEqual(none);
    expect(readDuty(store, KEY, STANDARD, EMPTY_BOOK)).toEqual(none);
    expect(readDuty(brokenStore, KEY, STANDARD, book)).toEqual({ line: LINE, pace: 'hard' });
  });
});

describe('playResultOf', () => {
  it('你的等效下班时间、比新手早多少（lead）、离全知多少（regret）、违没违规，就是结算数据里的', () => {
    const game = leadGame();
    const settlement = scoredSettle(game.world, game.state);
    expect(playResultOf(settlement)).toStrictEqual({
      kind: 'scored',
      finish: settlement.you.score.equivalentFinish,
      lead: settlement.lead,
      regret: settlement.regret,
      violation: false,
    });
    expect(playResultOf(settlement)).toMatchObject({ finish: score(game.world, game.state).equivalentFinish });
  });
});

/**
 * 钉住的几班：版本标记，和一串固定的走法（短码：s 房号打扫，r 补货，c 电话，b 休息，w 分钟等待，f 收工，x 选项回应事件）
 * 和等效下班时间。前三班是新手的走法（打扫、敲门被拒、电话、补货、休息、贵宾超时）；第四班照新手走到休息，再一直等（每次
 * 5 分钟，等待的上限）到 17:00 以后只能收工，有等待、没做完的罚时和 17:00 以后只能收工。这几班都带事件：e89g7k 标准档有
 * 两次报修、失物、加送毛巾和有人请你开门（新手的走法里回应了两次），sim-0 的紧档和周末档有淋浴声（那间房去了两趟）、
 * 报修和前台催房。
 */
const PINS: readonly {
  readonly label: string;
  readonly seed: string;
  readonly tier: Tier;
  readonly version: string;
  readonly moves: string;
  readonly finish: number;
}[] = [
  {
    label: '新手的走法',
    seed: 'e89g7k',
    tier: 'standard',
    version: '1.890283cc',
    moves:
      's1202 s1203 s1204 s1206 s1202 xrefuse s1301 s1305 s1306 c s1304 r s1205 s1208 s1301 b s1302 c r s1207 xregister s1303 s1307 c f',
    finish: 501,
  },
  {
    label: '新手的走法',
    seed: 'sim-0',
    tier: 'tight',
    version: '1.5c1d4902',
    moves: 's1204 s1206 s1207 s1301 s1303 s1304 s1306 c s1302 s1304 r s1203 s1208 s1301 s1306 b r s1207 c s1205 s1202 r s1305 c f',
    finish: 466,
  },
  {
    label: '新手的走法',
    seed: 'sim-0',
    tier: 'weekend',
    version: '1.902c9f47',
    moves: 's1204 s1206 s1207 s1301 s1303 s1304 s1306 c s1302 s1304 r s1203 s1204 s1208 s1301 r s1306 b s1207 s1305 c s1202 r s1205 c f',
    finish: 505,
  },
  {
    label: '走到休息再等到 17:00 以后',
    seed: 'e89g7k',
    tier: 'standard',
    version: '1.890283cc',
    moves: `s1202 s1203 s1204 s1206 s1202 xrefuse s1301 s1305 s1306 c s1304 r s1205 s1208 s1301 b ${'w5 '.repeat(43)}w2 f`,
    finish: 725,
  },
];

/** 短码换成动作。 */
function moveOf(code: string): Action {
  const head = code.charAt(0);
  const rest = code.slice(1);
  switch (head) {
    case 's':
      return { type: 'service', room: Number(rest) };
    case 'r':
      return { type: 'restock' };
    case 'c':
      return { type: 'call' };
    case 'b':
      return { type: 'break' };
    case 'w':
      return { type: 'wait', minutes: Number(rest) };
    case 'f':
      return { type: 'finish' };
    case 'x':
      return { type: 'respond', option: rest };
    default:
      throw new Error(`测试：不认识的短码 ${code}`);
  }
}

describe('钉住：生成、参数或影响到这几班的规则一改就失败，提醒本机的旧成绩不再拿来比', () => {
  it.each(PINS)('$seed $tier（$label）：版本标记', (pin) => {
    expect(
      recordKey(startShift(pin.seed, pin.tier)).version,
      '这一班的世界或参数变了，版本标记跟着换了，本机存的这一班的旧成绩不再拿来比。是有意的改动，就把这里钉住的标记更新成新的；' +
        '改了生成或参数却不想让旧成绩作废，就是改错了地方。',
    ).toBe(pin.version);
  });

  it.each(PINS)('$seed $tier（$label）：固定的走法用现在的规则重放，等效下班时间不变', (pin) => {
    const world = startShift(pin.seed, pin.tier).world;
    const message =
      '同样的走法得到的成绩变了。只改了生成或参数的话，上面的版本标记也会失败，标记会自动换，更新这里钉住的走法和成绩就行；' +
      '只改了规则（引擎里决定动作合不合法、花多少分钟、怎么计分的代码：rules.ts、score.ts、layout.ts 的步行这些）的话，' +
      '版本标记不会自己换，要把 src/ui/records.ts 的 RULES_REVISION 加一，再更新钉住的值。';
    let state = initial(world);
    try {
      for (const code of pin.moves.split(' ')) state = apply(world, state, moveOf(code));
    } catch (error) {
      throw new Error(`${message}（重放时抛错：${String(error)}）`);
    }
    expect(score(world, state).equivalentFinish, message).toBe(pin.finish);
  });
});
