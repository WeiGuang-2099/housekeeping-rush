/**
 * 本机成绩（docs/DESIGN.md 技术架构的"本机成绩"，关口以后的第 3 批，2026-12-14）：每一班（种子加难度档）玩完了几次、
 * 第一次、最好的一次和最近一次的成绩，存在浏览器的本机存储里。结算页的"你的记录"和首页的上次成绩都从这里来。
 * 事件进界面时（阶段 2 事件一项的第三步，docs/specs/2026-12-19-事件的界面.md 第 7 节）加了违规和判负，存的格式改成 2。
 *
 * 1. 一条记录（ShiftRecord）：种子、难度档、版本标记，玩完了几次（plays，至少 1），第一次（first，算数的那一次）、
 *    最好的一次（best，连同是第几次）和最近一次（last）的成绩。一次成绩（PlayResult）要么有成绩（ScoredPlay）：三个数
 *    （等效下班时间、比新手早多少分钟 lead 即新手减你、离全知多少分钟 regret 即你减全知，后两个是那时结算页上的数），
 *    加上这一次记没记违规；要么判负（FailedPlay），没有那三个数（playResultOf）。只记玩完（还完车或者判负）的班次。
 * 2. 违规和判负（docs/DESIGN.md 技术架构的"本机成绩"，2026-12-15 定）：违规的一次照常记，标上违规；判负的一次记成判负，
 *    算玩过（第一次就判负，这一班的第一次就是判负）。最好的一次只在有成绩、没违规的里挑（countsForBest），算上练习；
 *    一次都没有时没有最好的一次（best 为 null）。
 * 3. 成绩簿（RecordBook）：格式版本 RECORDS_FORMAT 和各班的记录，最近玩完的在最前面，最多 MAX_RECORDS 条，再多就去掉
 *    最久没玩的（排在最后的）。一班只有一条：种子和档都相同的就是同一班，不管版本。
 * 4. 版本标记（recordVersion）：规则的修订号 RULES_REVISION，加上这一班世界的指纹（fingerprint：32 位 FNV-1a 哈希，
 *    写成 8 位十六进制）。指纹的原文由 shift.ts 的 recordKey 拼（它持有 World）：不带描述目录生成的世界，加上去掉
 *    OFF_RECORD 那几项以后的参数（recordParams）。所以生成和参数改了，标记自动跟着换；描述目录、几个幽灵自己的数值、星级的界线
 *    改了不换（规则不读它们，你的成绩不受影响）。规则（引擎里决定动作合不合法、花多少分钟、怎么计分的代码：rules.ts、
 *    score.ts、layout.ts 的步行这些）改了、同样的走法得到不同的成绩时，要手动把 RULES_REVISION 加一：
 *    tests/ui-records.test.ts 钉住了几班固定走法的成绩，规则改得影响到它们时失败提醒，影响不到的规则改动要自己记得加一。
 *    标记不同的记录不拿来比：当这一班没玩过，下一次玩完替换掉它（PlayOutcome 的 stale）。
 * 5. 练习：同一班（同一个版本）第一次玩完的成绩算数（判负、违规的也是这一班的第一次），之后的都算练习（PlayOutcome 的 play
 *    大于 1）。结算页一画出来就有全知的成绩和事后看，看过它们再玩，就和每日班次"只有首次成绩算数"一个口径。
 * 6. 存法：本机存储的 RECORDS_KEY 下，JSON（serializeBook）。读（parseBook）：没有、不是 JSON、格式不对的都当空的
 *    成绩簿（下次写时换成新的）；格式版本比 RECORDS_FORMAT 新的（以后的版本写的）给 null：就当没有，也不写，免得把新的
 *    冲掉。格式 1（事件进界面以前写的）、格式 2（赶车以前写的）照读：格式 1 那时没有事件，每一次都当有成绩、没违规；两种都
 *    没有要赶的车、走法、考勤卡和留言卡，前两样读成 null，考勤卡读成第一张，留言卡当没给过。读出来就是格式 3，下次写时换成新的。
 *    单条记录不对（isShiftRecord）的丢掉，同一班重复的只留前面那条，超过 MAX_RECORDS 的丢掉后面的。读出来的记录
 *    都是新建的对象，多余的键不带。存储本身读不出（没有存储、读的时候抛错）也不写：读不出不等于没有，写了会把读不出的那些
 *    冲掉。
 * 7. 什么时候读写：班次结束时 App 调 recordPlay（读出以前的成绩簿，addPlay 算出这一次是第几次、比最好的一次早晚多少，
 *    再写回）。没存进去（读不出、以后的格式、写不进）照样返回这一次的结果，saved 为 false，另给记上这一次以后的成绩簿
 *    （Recorded 的 pending）：App 留在内存里，这次打开页面以后再玩完都在它上面接着记、不再写存储，第几次、练习和首页的
 *    上次成绩在这次打开页面里照样对。首页画的时候调 readHome（有 pending 就看它，没有就读存储）：这一班有同一个版本的
 *    记录就给它，只有旧版本的就说旧版本的不拿来比，没玩过就给最近玩完的那一班。
 * 8. 赶车、考勤卡和上一局（docs/DESIGN.md 的"成败"，格式 3 加的）：
 *    - 每一班记着第一次玩完时要赶的是哪班车（line）：重玩同一班还赶那一班，不因为考勤卡后来换了松紧就变（readDuty）。
 *    - 每一班记着最近一次的走法（moves，moves.ts 的写法）：下次重玩完，照它再走一遍就是"上一局的你"（PlayOutcome 的
 *      previousMoves）。
 *    - 考勤卡（card.ts）整个成绩簿一张，不分种子和难度档。第一次玩完一班才打一格，练习不打。旧版本的记录当没玩过，所以照样打。
 *      首页在上次成绩下面写它几比几（readHomeCard）。
 *    - 留言卡（notes.ts）同样只在第一次玩完一班时给：客人会写的几张里挑最近 NOTE_MEMORY 张没给过的第一张（PlayOutcome 的
 *      note），没有就不给；成绩簿还是空的（头一回玩完）时不管客人写不写。成绩簿只记最近给过哪几张的编号（notes），不记给过多少张。
 * 9. 纯函数：不碰浏览器的全局对象，不读系统时间，没有随机数；存储由调用方传进来（main.tsx 给 App 的是 browserStore()，
 *    测试传假的），读写经 storage.ts 的 tryReadItem、writeItem，都不抛错。不修改传入的参数。这里的常数（键名、格式版本、
 *    条数上限、修订号、哈希的常数）是界面的常数，不是玩法数值，不放进 params.ts。
 */

import type { BusPace, Minute, Params, Tier } from '../engine';
import { addPunch, FIRST_CARD, openCard, PACES, type Card, type Punch } from './card';
import { isTier, normalizeSeed } from './link';
import type { Note } from './notes';
import type { Settlement } from './settlement';
import { tryReadItem, writeItem, type KeyValueStore } from './storage';

/** 本机成绩存在这个键下。GitHub Pages 上同一个账号的项目共用一个源，所以键带项目名（同 language.ts 的 LANGUAGE_KEY）。 */
export const RECORDS_KEY = 'housekeeping-rush.records';
/**
 * 存储格式的版本。改了存法（不是规则）时加一，parseBook 要能读的旧格式转换加在那里。2 是事件进界面时加的（一次成绩分有
 * 成绩和判负，有成绩的标上违不违规，最好的一次可能没有）；3 是赶车时加的（要赶的车、最近一次的走法、考勤卡）；1、2 照读
 * （文件开头第 6 条）。
 */
export const RECORDS_FORMAT = 3;
/** 最多记几班。一条一两百字节，两百条也只有几十 KB。 */
export const MAX_RECORDS = 200;
/** 最近给过的留言卡记这么多张，记着的先不再给。 */
export const NOTE_MEMORY = 12;
/** 规则的修订号，版本标记的前一半（文件开头第 4 条）。规则改了、同样的走法得到不同的成绩时加一。 */
export const RULES_REVISION = 1;
/**
 * 不进版本标记的参数：只给新手、全知、手写规则（老手推演用的基础策略）、老手、星级和今天要赶的车用，规则和计分不读，改了
 * 不影响你的成绩（文件开头第 4 条）。
 */
export const OFF_RECORD = [
  'novice',
  'oracle',
  'rulebook',
  'veteran',
  'stars',
  'bus',
] as const satisfies readonly (keyof Params)[];

/** 有成绩的一次（文件开头第 1 条）。 */
export interface ScoredPlay {
  readonly kind: 'scored';
  /** 等效下班时间。 */
  readonly finish: Minute;
  /** 比新手早多少分钟：新手的等效下班时间减你的，负数是晚。 */
  readonly lead: Minute;
  /** 离全知多少分钟：你的等效下班时间减全知的，负数是比全知还早。 */
  readonly regret: Minute;
  /** 这一次记了违规：照常记，不参加最好的一次（文件开头第 2 条）。 */
  readonly violation: boolean;
}

/** 判负的一次：没有成绩（文件开头第 1 条）。 */
export interface FailedPlay {
  readonly kind: 'failed';
}

/** 一次玩完的成绩：有成绩，或者判负。 */
export type PlayResult = ScoredPlay | FailedPlay;

/** 最好的一次：有成绩、没违规的一次的三个数，加上是这一班的第几次。 */
export interface BestPlay {
  readonly finish: Minute;
  readonly lead: Minute;
  readonly regret: Minute;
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
  /** 第一次，算数的那一次（可能判负或者违规）。 */
  readonly first: PlayResult;
  /**
   * 最好的一次：有成绩、没违规的里面等效下班时间最早的（一样早的取先玩的那次），算上练习；一次都没有时为 null
   * （文件开头第 2 条）。
   */
  readonly best: BestPlay | null;
  /** 最近一次。 */
  readonly last: PlayResult;
  /** 第一次玩完时要赶的那班车；赶车以前记的没有，为 null（文件开头第 8 条）。 */
  readonly line: Minute | null;
  /** 最近一次的走法（moves.ts 的写法）；赶车以前记的没有，为 null。 */
  readonly moves: string | null;
}

/** 存储里的全部：格式版本、各班的记录（最近玩完的在最前面，文件开头第 3 条）、考勤卡，最近给过的留言卡（最近的在最前面）。 */
export interface RecordBook {
  readonly format: typeof RECORDS_FORMAT;
  readonly shifts: readonly ShiftRecord[];
  readonly card: Card;
  readonly notes: readonly string[];
}

/** 空的成绩簿。 */
export const EMPTY_BOOK: RecordBook = { format: RECORDS_FORMAT, shifts: [], card: FIRST_CARD, notes: [] };

/** 玩完一次，要记下的：成绩、打在考勤卡上的一格（要赶的车、章、下班时间）、走法，和能给的留言卡（先给的在前）。 */
export interface FinishedPlay {
  readonly result: PlayResult;
  readonly punch: Punch;
  readonly moves: string;
  readonly notes: readonly Note[];
}

/** 这一次玩完记下以后，结算页"你的记录"那一块要的（format.ts 的 recordLines 写成句子）。 */
export interface PlayOutcome {
  /** 这是这一班（同一个版本）第几次玩完：1 是第一次，算数；大于 1 是练习。 */
  readonly play: number;
  /** 这一次的成绩。 */
  readonly result: PlayResult;
  /** 第一次（算数的那一次）的成绩；play 为 1 时就是 result。 */
  readonly first: PlayResult;
  /** 这一次以前最好的一次；play 为 1，或者以前没有有成绩、没违规的一次时为 null。 */
  readonly previousBest: BestPlay | null;
  /** 这一班以前有别的版本的记录：那时的成绩不拿来比，这一次替换掉它。stale 为 true 时 play 一定是 1。 */
  readonly stale: boolean;
  /** 考勤卡：这一次打了卡（play 为 1）就是打了以后的，最后一格是它；练习不打卡，是原来那张。 */
  readonly card: Card;
  /** 这一班上一次的走法；没玩过、或者那时还没记走法为 null。 */
  readonly previousMoves: string | null;
  /** 这一次给的留言卡；练习、没有能给的、能给的最近都给过，为 null。 */
  readonly note: Note | null;
  /** 写进存储了没有：没有存储、读不出、写不进、存储里是以后的格式，或者这次打开页面里早先已经没存进去，都是 false。 */
  readonly saved: boolean;
}

/** 记下一次的结果（recordPlay）：结算页要的 outcome，和没存进去时留在内存里接着记的成绩簿（文件开头第 7 条）。 */
export interface Recorded {
  readonly outcome: PlayOutcome;
  /** 存进去了是 null；没存进去就是记上这一次以后的成绩簿，App 留着，下一次 recordPlay、readHome 交回来。 */
  readonly pending: RecordBook | null;
}

/**
 * 首页的上次成绩（readHome）：这一班有同一个版本的记录就是 'shift'（玩过几次、第一次、最好的一次，可能没有）；只有旧版本的
 * 记录是 'stale'（那时的成绩不拿来比，不写出来）；没玩过这一班是 'last'（最近玩完的那一班的档和最近一次的成绩）。
 */
export type HomeRecord =
  | {
      readonly kind: 'shift';
      readonly plays: number;
      readonly first: PlayResult;
      readonly best: BestPlay | null;
    }
  | { readonly kind: 'stale' }
  | {
      readonly kind: 'last';
      readonly tier: Tier;
      readonly last: PlayResult;
    };

/** 结算的数据里这一次的成绩：判负的是判负；有成绩的是你的等效下班时间、结算页上比新手早多少、离全知多少和违没违规。 */
export function playResultOf(settlement: Settlement): PlayResult {
  if (settlement.kind === 'failed') return { kind: 'failed' };
  return {
    kind: 'scored',
    finish: settlement.you.score.equivalentFinish,
    lead: settlement.lead,
    regret: settlement.regret,
    violation: settlement.you.score.violation,
  };
}

/** 这一次能不能当最好的一次：有成绩，没违规（文件开头第 2 条）。 */
export function countsForBest(result: PlayResult): result is ScoredPlay & { readonly violation: false } {
  return result.kind === 'scored' && !result.violation;
}

/** 进版本标记的参数：去掉 OFF_RECORD 那几项，别的按原来的顺序（文件开头第 4 条）。 */
export function recordParams(params: Params): Readonly<Record<string, unknown>> {
  const off: readonly string[] = OFF_RECORD;
  return Object.fromEntries(Object.entries(params).filter(([name]) => !off.includes(name)));
}

/** 版本标记：RULES_REVISION、一个点、指纹原文的哈希（文件开头第 4 条），例如 "1.0c3a9f12"。 */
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
 * 别的版本的当没玩过、替换掉；这一班挪到最前面，超过 MAX_RECORDS 条就丢掉最后的。这一次有成绩、没违规，又比以前最好的
 * 早（或者以前没有最好的），才是新的最好的一次；一样早的留先玩的。第一次玩完在考勤卡上打一格，能给的留言卡给一张（文件开头第 8 条）。
 * 不修改 book。
 */
export function addPlay(
  book: RecordBook,
  key: RecordKey,
  { result, punch, moves, notes }: FinishedPlay,
  params: Params,
): { readonly book: RecordBook; readonly outcome: Omit<PlayOutcome, 'saved'> } {
  const old = findRecord(book, key);
  const prior = old !== null && old.version === key.version ? old : null;
  const play = prior === null ? 1 : prior.plays + 1;
  const previousBest = prior === null ? null : prior.best;
  const best =
    countsForBest(result) && (previousBest === null || result.finish < previousBest.finish)
      ? { finish: result.finish, lead: result.lead, regret: result.regret, play }
      : previousBest;
  const first = prior === null ? result : prior.first;
  const record: ShiftRecord = {
    seed: key.seed,
    tier: key.tier,
    version: key.version,
    plays: play,
    first,
    best,
    last: result,
    line: prior?.line ?? punch.line,
    moves,
  };
  const rest = book.shifts.filter((entry) => !sameShift(entry, key));
  const card = play === 1 ? addPunch(book.card, punch, params) : book.card;
  const eager = book.shifts.length === 0;
  const note = play === 1 ? (notes.find(({ id, sent }) => (sent || eager) && !book.notes.includes(id)) ?? null) : null;
  return {
    book: {
      format: RECORDS_FORMAT,
      shifts: [record, ...rest].slice(0, MAX_RECORDS),
      card,
      notes: note === null ? book.notes : [note.id, ...book.notes].slice(0, NOTE_MEMORY),
    },
    outcome: {
      play,
      result,
      first,
      previousBest,
      stale: old !== null && prior === null,
      card,
      previousMoves: prior?.moves ?? null,
      note,
    },
  };
}

/** 写进存储的样子：JSON。parseBook 读回来和 book 相同（book 里的记录都满足 isShiftRecord 时）。 */
export function serializeBook(book: RecordBook): string {
  return JSON.stringify(book);
}

/** 读得懂的格式版本：1 是事件进界面以前的，2 是赶车以前的，照读（文件开头第 6 条）。 */
type KnownFormat = 1 | 2 | typeof RECORDS_FORMAT;

/** 存储里读出的字符串（没有为 null）对应的成绩簿，规则见文件开头第 6 条。不抛错。 */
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
  if ((format !== 1 && format !== 2 && format !== RECORDS_FORMAT) || !Array.isArray(value.shifts)) return EMPTY_BOOK;
  const shifts: ShiftRecord[] = [];
  for (const entry of value.shifts as unknown[]) {
    const record = readRecord(entry, format);
    if (record === null || shifts.some((kept) => sameShift(kept, record))) continue;
    shifts.push(record);
    if (shifts.length === MAX_RECORDS) break;
  }
  const known = format === RECORDS_FORMAT;
  return {
    format: RECORDS_FORMAT,
    shifts,
    card: (known ? readCard(value.card) : null) ?? FIRST_CARD,
    notes: known ? readNotes(value.notes) : [],
  };
}

/** 存着的最近给过的留言卡：编号都是字符串，多出来的、不是字符串的丢掉。认不出的编号留着也不碍事。 */
function readNotes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).filter((id): id is string => typeof id === 'string').slice(0, NOTE_MEMORY);
}

/** 存着的考勤卡：松紧认得、每一格都说得通就照它新建一张，否则为 null（换成第一张卡，各班的记录不受影响）。 */
function readCard(value: unknown): Card | null {
  if (!isObject(value) || !Array.isArray(value.punches)) return null;
  const pace = PACES.find((candidate) => candidate === value.pace);
  const punches = (value.punches as unknown[]).map(readPunch);
  if (pace === undefined) return null;
  const known = punches.filter((punch) => punch !== null);
  return known.length === punches.length ? { pace, punches: known } : null;
}

/** 存着的一格：判负的没有下班时间，别的都有；赶上的不晚于那班车，没赶上的晚于它。不对为 null。 */
function readPunch(value: unknown): Punch | null {
  if (!isObject(value)) return null;
  const { line, stamp, finish } = value;
  if (!isWhole(line)) return null;
  if (stamp === 'failed') return finish === null ? { line, stamp, finish } : null;
  if (!isWhole(finish)) return null;
  if (stamp === 'violation' || (stamp === 'caught' && finish <= line) || (stamp === 'missed' && finish > line)) {
    return { line, stamp, finish };
  }
  return null;
}

/** 一条存着的记录（format 是存它的格式版本）：满足 isShiftRecord 就照它新建一个（只带该有的键），否则为 null。 */
function readRecord(value: unknown, format: KnownFormat): ShiftRecord | null {
  if (!isObject(value)) return null;
  const read = format === 1 ? readResultV1 : readResult;
  const first = read(value.first);
  const last = read(value.last);
  const best = readBest(value.best, format);
  const { seed, tier, version, plays } = value;
  const line = format === RECORDS_FORMAT ? value.line : null;
  const moves = format === RECORDS_FORMAT ? value.moves : null;
  if (
    first === null ||
    last === null ||
    best === undefined ||
    typeof seed !== 'string' ||
    typeof tier !== 'string' ||
    !isTier(tier) ||
    typeof version !== 'string' ||
    !isWhole(plays) ||
    !(line === null || isWhole(line)) ||
    !(moves === null || typeof moves === 'string')
  ) {
    return null;
  }
  const record: ShiftRecord = { seed, tier, version, plays, first, best, last, line, moves };
  return isShiftRecord(record) ? record : null;
}

/**
 * 一条记录说得通：种子是规范的写法，版本标记不空；至少玩完了一次，只玩完一次时第一次和最近一次相同。最好的一次是第 1 到第 plays 次，
 * 不晚于第一次和最近一次里能当最好的（有成绩、没违规的）；是第 1 次就是第一次，第 plays 次就是最近一次（那一次要能当最好的，
 * 三个数相同）。没有最好的一次时，第一次和最近一次都不能当最好的。addPlay 给出的记录都满足。
 */
export function isShiftRecord(record: ShiftRecord): boolean {
  const { first, best, last, plays } = record;
  if (normalizeSeed(record.seed) !== record.seed || record.version === '') return false;
  if (plays < 1 || (plays === 1 && !samePlay(first, last))) return false;
  if (best === null) return !countsForBest(first) && !countsForBest(last);
  return (
    best.play >= 1 &&
    best.play <= plays &&
    (!countsForBest(first) || best.finish <= first.finish) &&
    (!countsForBest(last) || best.finish <= last.finish) &&
    (best.play !== 1 || isBest(best, first)) &&
    (best.play !== plays || isBest(best, last))
  );
}

/** 最好的一次就是 result 这一次：result 能当最好的，三个数相同。 */
function isBest(best: BestPlay, result: PlayResult): boolean {
  return countsForBest(result) && best.finish === result.finish && best.lead === result.lead && best.regret === result.regret;
}

/** 两次成绩相同：都判负，或者都有成绩、三个数和违没违规都相同。 */
function samePlay(a: PlayResult, b: PlayResult): boolean {
  if (a.kind === 'failed' || b.kind === 'failed') return a.kind === b.kind;
  return a.finish === b.finish && a.lead === b.lead && a.regret === b.regret && a.violation === b.violation;
}

/** 格式 2、3 存着的一次成绩：判负的只有 kind；有成绩的三个数都是安全整数、violation 是布尔值。不对为 null。 */
function readResult(value: unknown): PlayResult | null {
  if (!isObject(value)) return null;
  if (value.kind === 'failed') return { kind: 'failed' };
  const { kind, finish, lead, regret, violation } = value;
  return kind === 'scored' && isWhole(finish) && isWhole(lead) && isWhole(regret) && typeof violation === 'boolean'
    ? { kind: 'scored', finish, lead, regret, violation }
    : null;
}

/** 格式 1 存着的一次成绩：三个数都是安全整数，就当有成绩、没违规（那时没有事件）；不对为 null。 */
function readResultV1(value: unknown): PlayResult | null {
  if (!isObject(value)) return null;
  const { finish, lead, regret } = value;
  return isWhole(finish) && isWhole(lead) && isWhole(regret) ? { kind: 'scored', finish, lead, regret, violation: false } : null;
}

/**
 * 存着的最好的一次：四个数都是安全整数就照它新建一个；格式 2、3 里存的是 null 就是没有最好的一次（null）；别的都不对
 * （undefined）。格式 1 的记录一定有最好的一次。
 */
function readBest(value: unknown, format: KnownFormat): BestPlay | null | undefined {
  if (value === null && format !== 1) return null;
  if (!isObject(value)) return undefined;
  const { finish, lead, regret, play } = value;
  return isWhole(finish) && isWhole(lead) && isWhole(regret) && isWhole(play) ? { finish, lead, regret, play } : undefined;
}

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 安全整数（分钟数、次数）。次数的范围由 isShiftRecord 查。 */
function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

/**
 * 班次结束时记一次（文件开头第 7 条）：从 store 读出成绩簿，addPlay，写回。读不出（没有存储、读的时候抛错）、存储里是
 * 以后的格式时照空的成绩簿算这一次，不写；写不进的 saved 也是 false。没存进去就把记上这一次以后的成绩簿当 pending
 * 交回去。给了 pending（这次打开页面里早先没存进去）就在它上面接着记，不读也不写存储。不抛错。
 */
export function recordPlay(
  store: KeyValueStore | null,
  key: RecordKey,
  play: FinishedPlay,
  params: Params,
  pending: RecordBook | null = null,
): Recorded {
  if (pending !== null) {
    const added = addPlay(pending, key, play, params);
    return { outcome: { ...added.outcome, saved: false }, pending: added.book };
  }
  const stored = storedBook(store);
  const added = addPlay(stored ?? EMPTY_BOOK, key, play, params);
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

/** 开工以前要知道的（文件开头第 8 条）：这一班第一次玩完时要赶的车，没玩过为 null；下一格打在多紧的卡上。 */
export interface Duty {
  readonly line: Minute | null;
  readonly pace: BusPace;
}

/** 打开一班时读一次：给了 pending 就看它，不然读存储。只读，不写。 */
export function readDuty(
  store: KeyValueStore | null,
  key: RecordKey,
  params: Params,
  pending: RecordBook | null = null,
): Duty {
  const book = pending ?? storedBook(store) ?? EMPTY_BOOK;
  const own = findRecord(book, key);
  return {
    line: own !== null && own.version === key.version ? own.line : null,
    pace: openCard(book.card, params).pace,
  };
}

/** 首页上写几比几的考勤卡：给了 pending 就看它，不然读存储；一格都没打过为 null。只读，不写。 */
export function readHomeCard(store: KeyValueStore | null, pending: RecordBook | null = null): Card | null {
  const card = (pending ?? storedBook(store) ?? EMPTY_BOOK).card;
  return card.punches.length === 0 ? null : card;
}

/** 首页画的时候读一次（文件开头第 7 条）：给了 pending 就看它，不然读存储。只读，不写。 */
export function readHome(store: KeyValueStore | null, key: RecordKey, pending: RecordBook | null = null): HomeRecord | null {
  return homeRecordOf(pending ?? storedBook(store), key);
}
