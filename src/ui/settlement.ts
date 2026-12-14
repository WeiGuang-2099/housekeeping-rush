/**
 * 结算的数据（docs/DESIGN.md 屏幕清单的"结算"和设计里的"事后看"）：班次结束以后，你、新手和全知这一班的成绩单，你比新手
 * 早多少分钟，离全知还差多少分钟（遗憾值），这一班房里比按线索估的乱多少；以及事后看亏得最多的几步（hindsight）。
 * 阶段 1 只和新手比（docs/TASKS.md 结算页那一项，2026-11-25 用户定）；关口以后的第 2 批（2026-12-14）提前加了全知和事后看，
 * 星级、老手和两本账仍等阶段 2。
 *
 * 1. 只在班次结束以后算，第一句就查：班次还没结束时抛错，这时不跑新手和全知，也不计分（硬约束 10：班次进行中不泄露幽灵的
 *    位置）。这一句在 score、runShift 和 oraclePlan 之前，进行中调用时抛出的是结算自己的报错。hindsight 也一样。
 * 2. 新手经共用驱动函数 runShift 从开工做一班（起始状态是默认的 initial(world)）：同一个 world 就是同一个种子的世界，
 *    隐藏信息和事件都和你的一样（硬约束 3）；新手每一步只拿到深度冻结的 View 和 world.params（硬约束 2、11，
 *    src/engine/drive.ts），这就是 drive.ts 开头说的"界面里的幽灵"。新手在主线程同步跑，一班几毫秒，不放 Web Worker；
 *    阶段 2 的老手和全知放进 Worker 时，结算改成异步（先显示你的成绩，幽灵的算完再补）。
 * 3. 全知（oracleCard）：从开工（initial(world)）搜一份计划（oraclePlan，一次束搜索，界面上标"近似全知"），用 apply 照做
 *    一班，成绩单和你、新手的一样算。不用逐步重搜的全知幽灵（runShift 加 oracle）：模拟器里那样平均只早 1 分钟左右，却要
 *    多搜二十几次。这份计划只由 world 定，和你怎么走无关，同一个种子的人看到的全知一样。regret 是你的等效下班时间减它的。
 * 4. 罚在哪几间房，用 score 逐间探测（penaltyRoomsOf），口径就是 score，不另写一份，也不改引擎。和 src/sim/run.ts 的
 *    countRooms（每间罚 1 分钟再算一遍）是同一个思路，score 的口径改了，两处要一起看。
 *    收工时还挂着请勿打扰、不算没做完的房间（hungAtQuit）也从这个结果推：没做完、又不在没做完的罚时里的房间。score 的口径
 *    是退房房和续住房没做完一律算，请勿打扰房按真相、摘牌时刻不晚于收工时刻的才算，所以剩下的正好是整班没摘牌或者
 *    收工以后才摘牌的请勿打扰房。
 * 5. 房里有多乱（messLuckOf）：这一班能做的房间（整班不摘牌的请勿打扰房除外）实际要打扫的分钟数之和（cleanMinutes，按真相的
 *    脏乱档位），和按线索的脏乱分布算的期望之和（generate.ts 照这个分布掷脏乱档位；权重按它们的和归一）。只由 world 定，
 *    谁来做都一样，用来分清"这一局难"和"我走得不好"。
 * 6. 事后看（hindsight，docs/DESIGN.md 的"事后看"）：要搜二十几次计划（桌面上中位数约 50 毫秒），不放进 settle，App 画完
 *    结算页以后再调。做法：
 *    - 用 apply 从开工重放你的日志，得到每个动作之前的状态；重放到最后，时刻和结束的方式要和传进来的 state 一样，不一样
 *      就抛错（state 不是从这个 world 的开工走出来的）。
 *    - 切段（segmentStarts）：一个动作一段，连着的几次等待合成一段。每段开头的状态上搜一份计划（oraclePlan）。上一段的
 *      动作正好是上一份计划开头的那几个（逐个相同，等待的分钟数也相同）时，那份计划剩下的部分从这一段开头照样走得通，
 *      等效下班时间不变；它更早就接着用它（束搜索不是时间一致的，这样照着全知走的段不会算亏）。
 *    - 值：每段开头那份计划的等效下班时间，最后再加上你的等效下班时间。倒着取最小（从前面的状态照你的路走到后面、再照后面
 *      的计划做，也是走得通的一条路），再和全知的成绩（第一段的计划，就是第 3 条那一份）取大。相邻两个值的差就是这一段
 *      亏的分钟数：都不是负数，加起来正好是遗憾值，你比全知早时都是 0。
 *    - hindsightSegments 给出全部的段，hindsight 从里面挑出列出来的：
 *      敲门被拒的段（动作是 service、结果是 knockRefused）每一次都列进 refusals，亏 0 分钟的也列；别的段里亏得
 *      最多的至多 HINDSIGHT_MOMENTS 段（亏得一样多时早的优先）列进 moments，按时刻排，亏 0 分钟的不列。advice 是那一段
 *      开头那份计划里第一个不是等待的动作，at 是这一段开头的时刻加上它前面那几次等待的分钟数，next 是那份计划里第一个
 *      打扫去的房间（全知的一步是"补货、休息、等、电话，再打扫"，第一个动作常是准备动作，光说"补货"看不出差在哪间）。
 * 7. 不从 src/sim 导入，界面不依赖批量模拟器。src/ui 里拿 World 和 State 的只有 shift.ts 和这个文件，界面里导入策略的
 *    只有这个文件，导入新手和全知的 oraclePlan（tests/ui-boundary.test.ts 的第 3、9 条）。结算页和轨迹图的组件只拿
 *    Settlement、Hindsight 和 params。
 * 8. 纯函数：没有随机数，不读系统时间；不修改 world 和 state（runShift 对只看 View 的策略，只冻结它自己新建的 View 和
 *    新手自己的日志条目；探测用的 world、state 都是展开出来的新对象；initial、apply、oraclePlan 不修改传入的参数），深度
 *    冻结的 world 和 state 也能用；同样的输入给出相同的结果。结算数据和事后看里只有数字、布尔值、房号、动作和日志条目，
 *    没有 World、State 和种子。
 */

import {
  apply,
  cleanMinutes,
  initial,
  runShift,
  score,
  type Action,
  type Clue,
  type DepartureClue,
  type Ghost,
  type LogEntry,
  type MessLevel,
  type Minute,
  type Outcome,
  type Params,
  type RoomId,
  type Score,
  type State,
  type World,
} from '../engine';
import { novice } from '../policies/novice';
import { oraclePlan } from '../policies/oracle';

/** 罚时的三类：score 的 penalties 的三个键。 */
export type PenaltyKind = keyof Score['penalties'];
/** 三类罚时，也是成绩表里的顺序。 */
export const PENALTY_KINDS = ['vipLate', 'rushLate', 'unfinished'] as const satisfies readonly PenaltyKind[];

/** 写法同 src/content/types.ts。 */
type Exactly<A, B> = [Exclude<A, B> | Exclude<B, A>] extends [never] ? true : false;
type MustBeTrue<T extends true> = T;
/** PENALTY_KINDS 正好是 PenaltyKind 的全部：引擎的 Score.penalties 多一类或少一类，这一行就过不了类型检查。 */
export type PenaltyKindsComplete = MustBeTrue<Exactly<(typeof PENALTY_KINDS)[number], PenaltyKind>>;

/** 一个参与者（你或新手）一班的成绩单。只有数字、布尔值、房号和日志条目，没有 World、State 和种子。 */
export interface ScoreCard {
  readonly score: Score;
  /**
   * 各类罚时落在哪几间房，按 world.rooms 的顺序。间数乘 params.penalties 里这一类的每间分钟数，
   * 就是 score.penalties 的这一类。
   */
  readonly penaltyRooms: Readonly<Record<PenaltyKind, readonly RoomId[]>>;
  /**
   * 没做、到收工时刻还挂着请勿打扰（按真相）的房间，按 world.rooms 的顺序：它们不算没做完（见文件开头第 3 条）。
   * 结算页在表下写一句。
   */
  readonly hungAtQuit: readonly RoomId[];
  /** 17:00 起才还车（ended 为 'hardStop'）。 */
  readonly forced: boolean;
  /** 这一班的日志：数组复制一份，条目和 State 共用。轨迹图从它画。 */
  readonly log: readonly LogEntry[];
}

/** 结算页的全部数据（事后看另算，见 hindsight）。 */
export interface Settlement {
  readonly you: ScoreCard;
  readonly novice: ScoreCard;
  /** 全知：从开工搜的那一份计划照做一班（文件开头第 3 条）。 */
  readonly oracle: ScoreCard;
  /** 你比新手早多少分钟：新手的等效下班时间减你的。正数是你早，负数是你晚，0 是一样。 */
  readonly lead: Minute;
  /** 遗憾值：你的等效下班时间减全知的。正数是你晚，0 是一样，负数是你比全知还早（全知是近似的）。 */
  readonly regret: Minute;
  /** 这一班房里有多乱（文件开头第 5 条）。 */
  readonly mess: MessLuck;
}

/** 这一班房里有多乱（文件开头第 5 条）。actual 减 expected 是正数，就是比按线索估的乱。 */
export interface MessLuck {
  /** 算进来的房间数：整班不摘牌的请勿打扰房除外。 */
  readonly rooms: number;
  /** 这些房间实际要打扫的分钟数之和。 */
  readonly actual: Minute;
  /** 按线索的脏乱分布算的期望之和，不取整。 */
  readonly expected: number;
}

/** 事后看的一段（文件开头第 6 条）：你做了什么、亏了几分钟、全知那时的打算。hindsightSegments 给出全部的段。 */
export interface Segment {
  /** 这一段开始的时刻：段里第一条日志的 start。 */
  readonly at: Minute;
  /** 这一段结束的时刻：段里最后一条日志的 end。连着等待的一段用它写"等到几点"。 */
  readonly until: Minute;
  /** 段里第一个动作（日志里记的那一份）。连着的几次等待合成的一段，是第一次等待。 */
  readonly action: Action;
  /** 这个动作的结果类型（日志的 outcome.type）：打扫做完是 'cleaned'，做到 17:00 停下是 'interrupted'。 */
  readonly outcome: Outcome['type'];
  /** 事后看亏了几分钟，不是负数。 */
  readonly loss: Minute;
  /** 全知在这一段开头那时的打算。 */
  readonly advice: Advice;
}

/** 列出来的一段：不是敲门被拒，loss 大于 0。 */
export type KeyMoment = Segment;

/** 全知在一段开头那时的打算：它那份计划里第一个不是等待的动作，以及什么时候开始做。 */
export interface Advice {
  readonly action: Action;
  /** 这一段开始的时刻，加上计划里排在这个动作前面的那几次等待的分钟数。 */
  readonly at: Minute;
  /** 计划里第一个打扫去的房间（action 是打扫时就是它的房号）；计划里没有打扫（只剩收工还车）为 null。 */
  readonly next: RoomId | null;
}

/** 一次敲门被拒：这一段开始的时刻、哪间房、事后看亏了几分钟（可以是 0）。 */
export interface Refusal {
  readonly at: Minute;
  readonly room: RoomId;
  readonly loss: Minute;
}

/** 事后看的全部（hindsight 给出，文件开头第 6 条）。 */
export interface Hindsight {
  /** 亏得最多的至多 HINDSIGHT_MOMENTS 段，不算敲门被拒；每段 loss 大于 0，按 at 排。 */
  readonly moments: readonly KeyMoment[];
  /** 每一次敲门被拒，按 at 排。 */
  readonly refusals: readonly Refusal[];
}

/** 事后看最多列几段。只管界面上列多少，不是玩法数值。 */
export const HINDSIGHT_MOMENTS = 3;

/** 和新手比的结论：早、晚、一样。 */
export type VerdictCode = 'ahead' | 'behind' | 'even';

/** 和新手比的结论；minutes 是相差的分钟数，不是负数。 */
export interface Verdict {
  readonly code: VerdictCode;
  readonly minutes: Minute;
}

/** 新手幽灵：只看 View 的策略。 */
const NOVICE: Ghost = { kind: 'view', policy: novice };

/**
 * 班次结束以后的结算，见文件开头。班次还没结束时抛错，这时不跑新手，也不计分。
 * score 的报错（判负、最后一条日志不是收工还车、state 和 world 的房间对不上）原样抛出。
 */
export function settle(world: World, state: State): Settlement {
  if (state.ended === null) throw new Error('结算：班次还没结束，收工还车以后才有结算');
  const you = cardOf(world, state);
  const rival = cardOf(world, runShift(world, NOVICE).final);
  const oracle = cardOf(world, follow(world, oraclePlan(world, initial(world)).actions));
  return {
    you,
    novice: rival,
    oracle,
    lead: rival.score.equivalentFinish - you.score.equivalentFinish,
    regret: you.score.equivalentFinish - oracle.score.equivalentFinish,
    mess: messLuckOf(world),
  };
}

/** 从开工照 actions 一个个做（apply），返回最后的状态。 */
function follow(world: World, actions: readonly Action[]): State {
  let state = initial(world);
  for (const action of actions) state = apply(world, state, action);
  return state;
}

/** lead 大于 0 是早（ahead），小于 0 是晚（behind），等于 0 是一样（even）。 */
export function verdictOf(lead: Minute): Verdict {
  if (lead > 0) return { code: 'ahead', minutes: lead };
  if (lead < 0) return { code: 'behind', minutes: -lead };
  return { code: 'even', minutes: 0 };
}

/** 成绩表里要列的罚时：你、新手、全知至少有一边罚过的那几类，按 PENALTY_KINDS 的顺序；都没有时是空数组。 */
export function penaltyRows(settlement: Settlement): PenaltyKind[] {
  return PENALTY_KINDS.filter((kind) =>
    [settlement.you, settlement.novice, settlement.oracle].some((card) => card.penaltyRooms[kind].length > 0),
  );
}

/** 一个结束的班次的成绩单。score 的报错原样抛出。 */
function cardOf(world: World, final: State): ScoreCard {
  // 先照原样计分：score 的报错（见 settle）从这一次抛出，不从逐间探测里抛出。
  const result = score(world, final);
  const penaltyRooms = penaltyRoomsOf(world, final);
  return {
    score: result,
    penaltyRooms,
    hungAtQuit: final.rooms
      .filter((progress) => progress.doneAt === null && !penaltyRooms.unfinished.includes(progress.id))
      .map((progress) => progress.id),
    forced: final.ended === 'hardStop',
    log: [...final.log],
  };
}

/** 每间罚 1 分钟：用它计分，每类罚时就是这一类的间数（同 src/sim/run.ts 的 countRooms）。 */
const UNIT_PENALTIES: Score['penalties'] = { vipLate: 1, rushLate: 1, unfinished: 1 };

/**
 * 各类罚时落在哪几间房，按 world.rooms 的顺序（score 已经核对过 final.rooms 和 world.rooms 的房号、顺序相同）。
 * 逐间探测：对每一间 id，每间罚 1 分钟，除 id 以外的房间 doneAt 都改成 0（开工那一刻做完），再用 score 算一次。
 * - 时限都在开工以后，所以别的房间不晚于任何时限；做完了，也不算未完成。这时每类罚时只剩 id 这一间的，只能是 0 或 1。
 * - 收工时刻由 ended 和最后一条日志定，没有改，请勿打扰房按真相算的那一条照旧成立。
 * - 这个办法成立的前提，是 score 的逐间规则不依赖别的房间。阶段 2 改计分时要一起看。
 * - 间数就是列表的长度，不另算。代价是一边十几次 score 调用，可以忽略。
 */
function penaltyRoomsOf(world: World, final: State): Record<PenaltyKind, RoomId[]> {
  const unit: World = { ...world, params: { ...world.params, penalties: UNIT_PENALTIES } };
  const rooms: Record<PenaltyKind, RoomId[]> = { vipLate: [], rushLate: [], unfinished: [] };
  for (const { id } of final.rooms) {
    const only: State = {
      ...final,
      rooms: final.rooms.map((progress) => (progress.id === id ? progress : { ...progress, doneAt: 0 })),
    };
    const hit = score(unit, only).penalties;
    for (const kind of PENALTY_KINDS) if (hit[kind] > 0) rooms[kind].push(id);
  }
  return rooms;
}

/** 三个脏乱档位（同 generate.ts）。 */
const MESS_LEVELS = ['tidy', 'normal', 'disaster'] as const satisfies readonly MessLevel[];

/** 线索是退房房的那一种（按 params 里退房线索的表认）。 */
function isDepartureClue(clue: Clue, params: Params): clue is DepartureClue {
  return Object.hasOwn(params.departureClues, clue);
}

/** 这一班房里有多乱，见文件开头第 5 条。 */
function messLuckOf(world: World): MessLuck {
  const { params } = world;
  let rooms = 0;
  let actual = 0;
  let expected = 0;
  for (const room of world.rooms) {
    if (room.kind === 'dnd' && room.dndLiftsAt === null) continue;
    const odds = isDepartureClue(room.clue, params) ? params.departureClues[room.clue].mess : params.stayClues[room.clue].mess;
    const weight = MESS_LEVELS.reduce((sum, level) => sum + odds[level], 0);
    const mean = MESS_LEVELS.reduce((sum, level) => sum + odds[level] * cleanMinutes(room.kind, level, params), 0) / weight;
    rooms += 1;
    actual += cleanMinutes(room.kind, room.mess, params);
    expected += mean;
  }
  return { rooms, actual, expected };
}

/** 一份做到收工还车的计划：动作和照做的等效下班时间。 */
interface Plan {
  readonly actions: readonly Action[];
  readonly equivalentFinish: Minute;
}

/**
 * 事后看，见文件开头第 6 条：从 hindsightSegments 的全部段里挑。敲门被拒的段进 refusals；别的段里亏得最多的至多
 * HINDSIGHT_MOMENTS 段（一样多时早的优先，亏 0 分钟的不挑）进 moments，按时刻排。报错同 hindsightSegments。
 */
export function hindsight(world: World, state: State): Hindsight {
  const refusals: Refusal[] = [];
  const others: KeyMoment[] = [];
  for (const segment of hindsightSegments(world, state)) {
    const { action } = segment;
    if (action.type === 'service' && segment.outcome === 'knockRefused') {
      refusals.push({ at: segment.at, room: action.room, loss: segment.loss });
    } else if (segment.loss > 0) {
      others.push(segment);
    }
  }
  const top = others.sort((a, b) => b.loss - a.loss || a.at - b.at).slice(0, HINDSIGHT_MOMENTS);
  return { moments: top.sort((a, b) => a.at - b.at), refusals };
}

/**
 * 事后看的全部段，按时刻，见文件开头第 6 条：亏 0 分钟的、敲门被拒的都在，loss 加起来是 max(0, 遗憾值)。
 * 班次还没结束时抛错；state 不是从这个 world 的开工照日志走出来的（重放的结局对不上）也抛错。score 的报错原样抛出。
 */
export function hindsightSegments(world: World, state: State): Segment[] {
  if (state.ended === null) throw new Error('事后看：班次还没结束，收工还车以后才有');
  const final = score(world, state).equivalentFinish;
  const log = state.log;
  const before = statesBefore(world, state);
  const starts = segmentStarts(log);

  const plans: Plan[] = [];
  starts.forEach((start, index) => {
    const searched = oraclePlan(world, itemAt(before, start));
    const previous = plans[index - 1];
    const from = starts[index - 1];
    if (previous !== undefined && from !== undefined) {
      const done = log.slice(from, start).map((entry) => entry.action);
      if (startsWith(previous.actions, done) && previous.equivalentFinish < searched.equivalentFinish) {
        plans.push({ actions: previous.actions.slice(done.length), equivalentFinish: previous.equivalentFinish });
        return;
      }
    }
    plans.push({ actions: searched.actions, equivalentFinish: searched.equivalentFinish });
  });

  // 值：每段开头的计划，最后是你的成绩；倒着取最小，再和全知的成绩（第一段的计划）取大。
  const values = [...plans.map((plan) => plan.equivalentFinish), final];
  for (let index = values.length - 2; index >= 0; index--) {
    values[index] = Math.min(itemAt(values, index), itemAt(values, index + 1));
  }
  const floor = itemAt(plans, 0).equivalentFinish;
  const level = values.map((value) => Math.max(value, floor));

  return starts.map((start, index) => {
    const first = itemAt(log, start);
    // 最后一段到日志的末尾。
    const last = itemAt(log, (starts[index + 1] ?? log.length) - 1);
    return {
      at: first.start,
      until: last.end,
      action: first.action,
      outcome: first.outcome.type,
      loss: itemAt(level, index + 1) - itemAt(level, index),
      advice: adviceOf(itemAt(plans, index), itemAt(before, start).minute),
    };
  });
}

/**
 * 从开工照 state 的日志重放：第 k 项是第 k 个动作之前的状态，最后一项是做完的状态。最后一项的时刻和结束的方式要和
 * state 一样，否则抛错。
 */
function statesBefore(world: World, state: State): State[] {
  let current = initial(world);
  const states = [current];
  for (const entry of state.log) {
    current = apply(world, current, entry.action);
    states.push(current);
  }
  if (current.minute !== state.minute || current.ended !== state.ended || current.log.length !== state.log.length) {
    throw new Error('事后看：照日志从开工重放，结局和传进来的状态对不上');
  }
  return states;
}

/** 段的开头在日志里的下标：一个动作一段，连着的几次等待合成一段（文件开头第 6 条）。 */
export function segmentStarts(log: readonly LogEntry[]): number[] {
  const starts: number[] = [];
  log.forEach((entry, index) => {
    if (entry.action.type === 'wait' && log[index - 1]?.action.type === 'wait') return;
    starts.push(index);
  });
  return starts;
}

/** plan 是不是以 done 这几个动作开头（逐个相同，见 sameAction）。 */
function startsWith(plan: readonly Action[], done: readonly Action[]): boolean {
  return done.length <= plan.length && done.every((action, index) => {
    const planned = plan[index];
    return planned !== undefined && sameAction(planned, action);
  });
}

/** 两个动作相同：类型相同，带的房号、分钟数、选项也相同。 */
export function sameAction(a: Action, b: Action): boolean {
  switch (a.type) {
    case 'service':
      return b.type === 'service' && b.room === a.room;
    case 'wait':
      return b.type === 'wait' && b.minutes === a.minutes;
    case 'respond':
      return b.type === 'respond' && b.option === a.option;
    case 'restock':
    case 'call':
    case 'break':
    case 'finish':
      return b.type === a.type;
  }
}

/** array[index]，越界时抛错：下标都是这里自己算的，越界就是算错了，不悄悄给一个默认值。 */
function itemAt<T>(array: readonly T[], index: number): T {
  const item = array[index];
  if (item === undefined) throw new Error(`事后看：下标 ${index} 越界（长度 ${array.length}）`);
  return item;
}

/** 全知的打算：计划里第一个不是等待的动作，at 是 minute 加上它前面那几次等待，next 是第一个打扫去的房间（文件开头第 6 条）。 */
function adviceOf(plan: Plan, minute: Minute): Advice {
  let at = minute;
  for (const action of plan.actions) {
    if (action.type !== 'wait') return { action, at, next: firstRoom(plan.actions) };
    at += action.minutes;
  }
  throw new Error('事后看：全知的计划没有收工还车');
}

/** 计划里第一个打扫去的房间；没有打扫为 null。 */
function firstRoom(actions: readonly Action[]): RoomId | null {
  for (const action of actions) {
    if (action.type === 'service') return action.room;
  }
  return null;
}
