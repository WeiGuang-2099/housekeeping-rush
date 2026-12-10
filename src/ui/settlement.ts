/**
 * 结算的数据（docs/DESIGN.md 屏幕清单的"结算"）：班次结束以后，你和新手这一班的成绩单，以及你比新手早多少分钟。
 * 阶段 1 只和新手比（docs/TASKS.md 结算页那一项，2026-11-25 用户定）；星级、遗憾值、老手和全知等阶段 2 有了老手再加。
 *
 * 1. 只在班次结束以后算，第一句就查：班次还没结束时抛错，这时不跑新手，也不计分（硬约束 10：班次进行中不泄露幽灵的位置）。
 *    这一句在 score 和 runShift 之前，进行中调用时抛出的是结算自己的报错。
 * 2. 新手经共用驱动函数 runShift 从开工做一班（起始状态是默认的 initial(world)）：同一个 world 就是同一个种子的世界，
 *    隐藏信息和事件都和你的一样（硬约束 3）；新手每一步只拿到深度冻结的 View 和 world.params（硬约束 2、11，
 *    src/engine/drive.ts），这就是 drive.ts 开头说的"界面里的幽灵"。新手在主线程同步跑，一班几毫秒，不放 Web Worker；
 *    阶段 2 的老手和全知放进 Worker 时，结算改成异步（先显示你的成绩，幽灵的算完再补）。
 * 3. 罚在哪几间房，用 score 逐间探测（penaltyRoomsOf），口径就是 score，不另写一份，也不改引擎。和 src/sim/run.ts 的
 *    countRooms（每间罚 1 分钟再算一遍）是同一个思路，score 的口径改了，两处要一起看。
 *    收工时还挂着请勿打扰、不算没做完的房间（hungAtQuit）也从这个结果推：没做完、又不在没做完的罚时里的房间。score 的口径
 *    是退房房和续住房没做完一律算，请勿打扰房按真相、摘牌时刻不晚于收工时刻的才算，所以剩下的正好是整班没摘牌或者
 *    收工以后才摘牌的请勿打扰房。
 * 4. 不从 src/sim 导入，界面不依赖批量模拟器。src/ui 里拿 World 和 State 的只有 shift.ts 和这个文件，界面里导入策略的
 *    只有这个文件，只导入新手（tests/ui-boundary.test.ts 的第 3、9 条）。结算页和轨迹图的组件只拿 Settlement 和 params。
 * 5. 纯函数：没有随机数，不读系统时间；不修改 world 和 state（runShift 对只看 View 的策略，只冻结它自己新建的 View 和
 *    新手自己的日志条目；探测用的 world、state 都是展开出来的新对象），深度冻结的 world 和 state 也能用；同样的输入给出
 *    相同的结果。结算数据里只有数字、布尔值、房号和日志条目，没有 World、State 和种子。
 */

import { runShift, score, type Ghost, type LogEntry, type Minute, type RoomId, type Score, type State, type World } from '../engine';
import { novice } from '../policies/novice';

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

/** 结算页的全部数据。 */
export interface Settlement {
  readonly you: ScoreCard;
  readonly novice: ScoreCard;
  /** 你比新手早多少分钟：新手的等效下班时间减你的。正数是你早，负数是你晚，0 是一样。 */
  readonly lead: Minute;
}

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
  return { you, novice: rival, lead: rival.score.equivalentFinish - you.score.equivalentFinish };
}

/** lead 大于 0 是早（ahead），小于 0 是晚（behind），等于 0 是一样（even）。 */
export function verdictOf(lead: Minute): Verdict {
  if (lead > 0) return { code: 'ahead', minutes: lead };
  if (lead < 0) return { code: 'behind', minutes: -lead };
  return { code: 'even', minutes: 0 };
}

/** 成绩表里要列的罚时：两边至少有一边罚过的那几类，按 PENALTY_KINDS 的顺序；都没有时是空数组。 */
export function penaltyRows(settlement: Settlement): PenaltyKind[] {
  return PENALTY_KINDS.filter(
    (kind) => settlement.you.penaltyRooms[kind].length > 0 || settlement.novice.penaltyRooms[kind].length > 0,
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
