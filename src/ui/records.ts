/**
 * 本机成绩（docs/DESIGN.md 技术架构的"本机成绩"，关口以后的第 3 批，2026-12-14）：每一班（种子加难度档）玩完了几次、
 * 第一次、最好的一次和最近一次的成绩，存在浏览器的本机存储里。结算页的"你的记录"和首页的上次成绩都从这里来。
 *
 * 1. 一条记录（ShiftRecord）：种子、难度档、版本标记，玩完了几次（plays，至少 1），第一次（first，算数的那一次）、
 *    最好的一次（best，连同是第几次）和最近一次（last）的成绩。一次成绩（PlayResult）是三个数：等效下班时间、比新手早
 *    多少分钟（lead，新手减你）、离全知多少分钟（regret，你减全知），后两个是那时结算页上的数（playResultOf）。
 *    只记玩完（还完车）的班次。
 * 2. 成绩簿（RecordBook）：格式版本 RECORDS_FORMAT 和各班的记录，最近玩完的在最前面，最多 MAX_RECORDS 条，再多就去掉
 *    最久没玩的（排在最后的）。一班只有一条：种子和档都相同的就是同一班，不管版本。
 * 3. 版本标记（recordVersion）：规则的修订号 RULES_REVISION，加上这一班世界的指纹（fingerprint：32 位 FNV-1a 哈希，
 *    写成 8 位十六进制）。指纹的原文由 shift.ts 的 recordKey 拼（它持有 World）：不带描述目录生成的世界，加上去掉
 *    OFF_RECORD 那几项以后的参数（recordParams）。所以生成和参数改了，标记自动跟着换；描述目录、新手、全知和手写规则的数值、星级的
 *    界线改了不换（规则不读它们，你的成绩不受影响）。规则（引擎里决定动作合不合法、花多少分钟、怎么计分的代码：rules.ts、
 *    score.ts、layout.ts 的步行这些）改了、同样的走法得到不同的成绩时，要手动把 RULES_REVISION 加一：
 *    tests/ui-records.test.ts 钉住了几班固定走法的成绩，规则改得影响到它们时失败提醒，影响不到的规则改动要自己记得加一。
 *    标记不同的记录不拿来比：当这一班没玩过，下一次玩完替换掉它（PlayOutcome 的 stale）。
 * 4. 练习：同一班（同一个版本）第一次玩完的成绩算数，之后的都算练习（PlayOutcome 的 play 大于 1）。结算页一画出来就有
 *    全知的成绩和事后看，看过它们再玩，就和每日班次"只有首次成绩算数"一个口径。最好的一次算上练习。
 * 5. 存法：本机存储的 RECORDS_KEY 下，JSON（serializeBook）。读（parseBook）：没有、不是 JSON、格式不对的都当空的
 *    成绩簿（下次写时换成新的）；格式版本比 RECORDS_FORMAT 新的（以后的版本写的）给 null：就当没有，也不写，免得把新的
 *    冲掉。单条记录不对（isShiftRecord）的丢掉，同一班重复的只留前面那条，超过 MAX_RECORDS 的丢掉后面的。读出来的记录
 *    都是新建的对象，多余的键不带。存储本身读不出（没有存储、读的时候抛错）也不写：读不出不等于没有，写了会把读不出的那些
 *    冲掉。
 * 6. 什么时候读写：班次结束时 App 调 recordPlay（读出以前的成绩簿，addPlay 算出这一次是第几次、比最好的一次早晚多少，
 *    再写回）。没存进去（读不出、以后的格式、写不进）照样返回这一次的结果，saved 为 false，另给记上这一次以后的成绩簿
 *    （Recorded 的 pending）：App 留在内存里，这次打开页面以后再玩完都在它上面接着记、不再写存储，第几次、练习和首页的
 *    上次成绩在这次打开页面里照样对。首页画的时候调 readHome（有 pending 就看它，没有就读存储）：这一班有同一个版本的
 *    记录就给它，只有旧版本的就说旧版本的不拿来比，没玩过就给最近玩完的那一班。
 * 7. 纯函数：不碰浏览器的全局对象，不读系统时间，没有随机数；存储由调用方传进来（main.tsx 给 App 的是 browserStore()，
 *    测试传假的），读写经 storage.ts 的 tryReadItem、writeItem，都不抛错。不修改传入的参数。这里的常数（键名、格式版本、
 *    条数上限、修订号、哈希的常数）是界面的常数，不是玩法数值，不放进 params.ts。
 */

import type { Minute, Params, Tier } from '../engine';
import { isTier, normalizeSeed } from './link';
import type { Settlement } from './settlement';
import { tryReadItem, writeItem, type KeyValueStore } from './storage';

/** 本机成绩存在这个键下。GitHub Pages 上同一个账号的项目共用一个源，所以键带项目名（同 language.ts 的 LANGUAGE_KEY）。 */
export const RECORDS_KEY = 'housekeeping-rush.records';
/** 存储格式的版本。改了存法（不是规则）时加一；parseBook 把别的旧格式当空的，到时候要转换就加在那里。 */
export const RECORDS_FORMAT = 1;
/** 最多记几班。一条一两百字节，两百条也只有几十 KB。 */
export const MAX_RECORDS = 200;
/** 规则的修订号，版本标记的前一半（文件开头第 3 条）。规则改了、同样的走法得到不同的成绩时加一。 */
export const RULES_REVISION = 1;
/**
 * 不进版本标记的参数：只给新手、全知、手写规则（老手推演用的基础策略）和星级用，规则和计分不读，改了不影响你的成绩
 * （文件开头第 3 条）。
 */
export const OFF_RECORD = ['novice', 'oracle', 'rulebook', 'stars'] as const satisfies readonly (keyof Params)[];

/** 一次玩完的成绩（文件开头第 1 条）。 */
export interface PlayResult {
  /** 等效下班时间。 */
  readonly finish: Minute;
  /** 比新手早多少分钟：新手的等效下班时间减你的，负数是晚。 */
  readonly lead: Minute;
  /** 离全知多少分钟：你的等效下班时间减全知的，负数是比全知还早。 */
  readonly regret: Minute;
}

/** 最好的一次：成绩，加上是这一班的第几次。 */
export interface BestPlay extends PlayResult {
  readonly play: number;
}

/** 一班在本机成绩里的身份：种子、难度档和版本标记（shift.ts 的 recordKey 给出）。 */
export interface RecordKey {
  readonly seed: string;
  readonly tier: Tier;
  readonly version: string;
}

/** 一班的记录（文件开头第 1 条）。 */
export interface ShiftRecord extends RecordKey {
  /** 玩完了几次，至少 1。 */
  readonly plays: number;
  /** 第一次，算数的那一次。 */
  readonly first: PlayResult;
  /** 最好的一次（等效下班时间最早；一样早的取先玩的那次），算上练习。 */
  readonly best: BestPlay;
  /** 最近一次。 */
  readonly last: PlayResult;
}

/** 存储里的全部：格式版本和各班的记录，最近玩完的在最前面（文件开头第 2 条）。 */
export interface RecordBook {
  readonly format: typeof RECORDS_FORMAT;
  readonly shifts: readonly ShiftRecord[];
}

/** 空的成绩簿。 */
export const EMPTY_BOOK: RecordBook = { format: RECORDS_FORMAT, shifts: [] };

/** 这一次玩完记下以后，结算页"你的记录"那一块要的（format.ts 的 recordLines 写成句子）。 */
export interface PlayOutcome {
  /** 这是这一班（同一个版本）第几次玩完：1 是第一次，算数；大于 1 是练习。 */
  readonly play: number;
  /** 这一次的成绩。 */
  readonly result: PlayResult;
  /** 第一次（算数的那一次）的成绩；play 为 1 时就是 result。 */
  readonly first: PlayResult;
  /** 这一次以前最好的一次；play 为 1 时为 null。 */
  readonly previousBest: BestPlay | null;
  /** 这一班以前有别的版本的记录：那时的成绩不拿来比，这一次替换掉它。stale 为 true 时 play 一定是 1。 */
  readonly stale: boolean;
  /** 写进存储了没有：没有存储、读不出、写不进、存储里是以后的格式，或者这次打开页面里早先已经没存进去，都是 false。 */
  readonly saved: boolean;
}

/** 记下一次的结果（recordPlay）：结算页要的 outcome，和没存进去时留在内存里接着记的成绩簿（文件开头第 6 条）。 */
export interface Recorded {
  readonly outcome: PlayOutcome;
  /** 存进去了是 null；没存进去就是记上这一次以后的成绩簿，App 留着，下一次 recordPlay、readHome 交回来。 */
  readonly pending: RecordBook | null;
}

/**
 * 首页的上次成绩（readHome）：这一班有同一个版本的记录就是 'shift'（玩过几次、第一次、最好的一次）；只有旧版本的记录是
 * 'stale'（那时的成绩不拿来比，不写出来）；没玩过这一班是 'last'（最近玩完的那一班的档和最近一次的成绩）。
 */
export type HomeRecord =
  | {
      readonly kind: 'shift';
      readonly plays: number;
      readonly first: PlayResult;
      readonly best: BestPlay;
    }
  | { readonly kind: 'stale' }
  | {
      readonly kind: 'last';
      readonly tier: Tier;
      readonly last: PlayResult;
    };

/** 结算的数据里这一次的成绩：你的等效下班时间，和结算页上比新手早多少、离全知多少。 */
export function playResultOf(settlement: Settlement): PlayResult {
  return { finish: settlement.you.score.equivalentFinish, lead: settlement.lead, regret: settlement.regret };
}

/** 进版本标记的参数：去掉 OFF_RECORD 那几项，别的按原来的顺序（文件开头第 3 条）。 */
export function recordParams(params: Params): Readonly<Record<string, unknown>> {
  const off: readonly string[] = OFF_RECORD;
  return Object.fromEntries(Object.entries(params).filter(([name]) => !off.includes(name)));
}

/** 版本标记：RULES_REVISION、一个点、指纹原文的哈希（文件开头第 3 条），例如 "1.0c3a9f12"。 */
export function recordVersion(fingerprint: string): string {
  return `${RULES_REVISION}.${fnv1a(fingerprint)}`;
}

/**
 * 32 位 FNV-1a 哈希，写成 8 位十六进制（不足补 0）。按 UTF-16 码元逐个算（标准的 FNV-1a 按字节，这里只用来认出
 * 原文变没变，不和别处的哈希比）。
 */
export function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** 种子和档都相同：同一班（不管版本）。 */
function sameShift(record: RecordKey, key: RecordKey): boolean {
  return record.seed === key.seed && record.tier === key.tier;
}

/** 成绩簿里这一班（种子和档都相同，不管版本）的记录；没有为 null。 */
export function findRecord(book: RecordBook, key: RecordKey): ShiftRecord | null {
  return book.shifts.find((record) => sameShift(record, key)) ?? null;
}

/**
 * 这一班玩完了一次：返回新的成绩簿和这一次的结果（不含 saved）。同一个版本的旧记录接着记（第几次、第一次、最好的一次），
 * 别的版本的当没玩过、替换掉；这一班挪到最前面，超过 MAX_RECORDS 条就丢掉最后的。不修改 book。
 */
export function addPlay(
  book: RecordBook,
  key: RecordKey,
  result: PlayResult,
): { readonly book: RecordBook; readonly outcome: Omit<PlayOutcome, 'saved'> } {
  const old = findRecord(book, key);
  const prior = old !== null && old.version === key.version ? old : null;
  const play = prior === null ? 1 : prior.plays + 1;
  const previousBest = prior === null ? null : prior.best;
  const best: BestPlay =
    previousBest !== null && previousBest.finish <= result.finish ? previousBest : { ...result, play };
  const first = prior === null ? result : prior.first;
  const record: ShiftRecord = {
    seed: key.seed,
    tier: key.tier,
    version: key.version,
    plays: play,
    first,
    best,
    last: result,
  };
  const rest = book.shifts.filter((entry) => !sameShift(entry, key));
  return {
    book: { format: RECORDS_FORMAT, shifts: [record, ...rest].slice(0, MAX_RECORDS) },
    outcome: { play, result, first, previousBest, stale: old !== null && prior === null },
  };
}

/** 写进存储的样子：JSON。parseBook 读回来和 book 相同（book 里的记录都满足 isShiftRecord 时）。 */
export function serializeBook(book: RecordBook): string {
  return JSON.stringify(book);
}

/** 存储里读出的字符串（没有为 null）对应的成绩簿，规则见文件开头第 5 条。不抛错。 */
export function parseBook(raw: string | null): RecordBook | null {
  if (raw === null) return EMPTY_BOOK;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return EMPTY_BOOK;
  }
  if (!isObject(value)) return EMPTY_BOOK;
  const format = value.format;
  if (typeof format === 'number' && Number.isSafeInteger(format) && format > RECORDS_FORMAT) return null;
  if (format !== RECORDS_FORMAT || !Array.isArray(value.shifts)) return EMPTY_BOOK;
  const shifts: ShiftRecord[] = [];
  for (const entry of value.shifts as unknown[]) {
    const record = readRecord(entry);
    if (record === null || shifts.some((kept) => sameShift(kept, record))) continue;
    shifts.push(record);
    if (shifts.length === MAX_RECORDS) break;
  }
  return { format: RECORDS_FORMAT, shifts };
}

/** 一条存着的记录：满足 isShiftRecord 就照它新建一个（只带该有的键），否则为 null。 */
function readRecord(value: unknown): ShiftRecord | null {
  if (!isObject(value)) return null;
  const first = readResult(value.first);
  const last = readResult(value.last);
  const bestResult = readResult(value.best);
  const bestPlay = isObject(value.best) ? value.best.play : undefined;
  const { seed, tier, version, plays } = value;
  if (
    first === null ||
    last === null ||
    bestResult === null ||
    !isWhole(bestPlay) ||
    typeof seed !== 'string' ||
    typeof tier !== 'string' ||
    !isTier(tier) ||
    typeof version !== 'string' ||
    !isWhole(plays)
  ) {
    return null;
  }
  const record: ShiftRecord = { seed, tier, version, plays, first, best: { ...bestResult, play: bestPlay }, last };
  return isShiftRecord(record) ? record : null;
}

/**
 * 一条记录说得通：种子是规范的写法，版本标记不空；最好的一次是第 1 到第 plays 次；它不晚于第一次和最近一次，
 * 是第 1 次就和第一次相同，是第 plays 次就和最近一次相同（所以只玩完一次时三份成绩相同）。addPlay 给出的记录都满足。
 */
export function isShiftRecord(record: ShiftRecord): boolean {
  const { first, best, last, plays } = record;
  return (
    normalizeSeed(record.seed) === record.seed &&
    record.version !== '' &&
    best.play >= 1 &&
    best.play <= plays &&
    best.finish <= first.finish &&
    best.finish <= last.finish &&
    (best.play !== 1 || sameResult(best, first)) &&
    (best.play !== plays || sameResult(best, last))
  );
}

/** 两份成绩的三个数都相同。 */
function sameResult(a: PlayResult, b: PlayResult): boolean {
  return a.finish === b.finish && a.lead === b.lead && a.regret === b.regret;
}

/** 一份存着的成绩：三个数都是安全整数，就照它新建一个，否则为 null。 */
function readResult(value: unknown): PlayResult | null {
  if (!isObject(value)) return null;
  const { finish, lead, regret } = value;
  return isWhole(finish) && isWhole(lead) && isWhole(regret) ? { finish, lead, regret } : null;
}

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 安全整数（分钟数、次数）。次数的范围由 isShiftRecord 查。 */
function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

/**
 * 班次结束时记一次（文件开头第 6 条）：从 store 读出成绩簿，addPlay，写回。读不出（没有存储、读的时候抛错）、存储里是
 * 以后的格式时照空的成绩簿算这一次，不写；写不进的 saved 也是 false。没存进去就把记上这一次以后的成绩簿当 pending
 * 交回去。给了 pending（这次打开页面里早先没存进去）就在它上面接着记，不读也不写存储。不抛错。
 */
export function recordPlay(
  store: KeyValueStore | null,
  key: RecordKey,
  result: PlayResult,
  pending: RecordBook | null = null,
): Recorded {
  if (pending !== null) {
    const added = addPlay(pending, key, result);
    return { outcome: { ...added.outcome, saved: false }, pending: added.book };
  }
  const stored = storedBook(store);
  const added = addPlay(stored ?? EMPTY_BOOK, key, result);
  const saved = stored !== null && writeItem(store, RECORDS_KEY, serializeBook(added.book));
  return { outcome: { ...added.outcome, saved }, pending: saved ? null : added.book };
}

/** 存储里的成绩簿：读不出（没有存储、读的时候抛错）、以后的格式都是 null，没有这个键是空的成绩簿。 */
function storedBook(store: KeyValueStore | null): RecordBook | null {
  const raw = tryReadItem(store, RECORDS_KEY);
  return raw === undefined ? null : parseBook(raw);
}

/**
 * 首页的上次成绩（HomeRecord）：book 为 null（读不出、以后的格式）、一条记录都没有时是 null。这一班只有旧版本的记录时
 * 是 'stale'，不拿别的班的成绩当上次。
 */
export function homeRecordOf(book: RecordBook | null, key: RecordKey): HomeRecord | null {
  if (book === null) return null;
  const own = findRecord(book, key);
  if (own !== null) {
    return own.version === key.version
      ? { kind: 'shift', plays: own.plays, first: own.first, best: own.best }
      : { kind: 'stale' };
  }
  const [latest] = book.shifts;
  return latest === undefined ? null : { kind: 'last', tier: latest.tier, last: latest.last };
}

/** 首页画的时候读一次（文件开头第 6 条）：给了 pending 就看它，不然读存储。只读，不写。 */
export function readHome(store: KeyValueStore | null, key: RecordKey, pending: RecordBook | null = null): HomeRecord | null {
  return homeRecordOf(pending ?? storedBook(store), key);
}
