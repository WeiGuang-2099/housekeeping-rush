/**
 * 结算的数据（docs/DESIGN.md 屏幕清单的"结算"和设计里的"事后看"）：班次结束以后，你、老手、新手和全知这一班的成绩单，几颗星，
 * 你比老手、比新手早多少分钟，离全知还差多少分钟（遗憾值）、其中多少是不知情的代价，这一班房里比按线索估的乱多少；以及事后看
 * 亏得最多的几步（hindsight）。赶没赶上今天那班车不在这里，在 bus.ts。
 * 阶段 1 只和新手比（docs/TASKS.md 结算页那一项，2026-11-25 用户定）；关口以后的第 2 批（2026-12-14）提前加了全知和事后看；
 * 事件进界面时（docs/specs/2026-12-19-事件的界面.md 第 6 节）加了判负的班次、违规那一句和事后看里事件的说法；老手、星级和
 * 两本账是 2026-12-22 加的（docs/specs/2026-12-22-老手.md 第 5 节）。
 *
 * 1. 只在班次结束以后算，第一句就查：班次还没结束时抛错，这时不跑三个幽灵，也不计分（硬约束 10：班次进行中不泄露幽灵的
 *    位置）。这一句在 score、runShift 和 oraclePlan 之前，进行中调用时抛出的是结算自己的报错。hindsight 也一样。
 * 2. 新手和老手经共用驱动函数 runShift 从开工做一班（起始状态是默认的 initial(world)）：同一个 world 就是同一个种子的世界，
 *    隐藏信息和事件都和你的一样（硬约束 3）；它们每一步只拿到深度冻结的 View 和 world.params（硬约束 2、11，
 *    src/engine/drive.ts），这就是 drive.ts 开头说的"界面里的幽灵"。都在主线程同步跑：新手一班几毫秒，老手平均不到 50 毫秒
 *    （桌面），收工还车以后等这一下看不出来，所以不放 Web Worker。三个幽灵都按规矩回应事件（docs/DESIGN.md 的"违规和
 *    判负"），总有成绩。
 * 3. 全知：三份走法里等效下班时间最早的一份，用 apply 照做一班，成绩单和别人的一样算。三份是：从开工（initial(world)）搜的
 *    计划（oraclePlan，一次束搜索，界面上标"近似全知"；新手的走法本来就是它的候选），和老手的走法。全知是近似的，偶尔不如
 *    老手，不取最早的，"不知情的代价"就会是负数；一样早时取自己搜的计划。不用逐步重搜的全知幽灵（runShift 加 oracle）：
 *    模拟器里那样平均只早 1 分钟左右，却要多搜二十几次。这份走法只由 world 定，和你怎么走无关，同一个种子的人看到的全知一样。
 *    regret 是你的等效下班时间减它的，priceOfNotKnowing 是老手的减它的。
 *    三个幽灵按 world 对象存一份（ghostsOf 的 WeakMap），结算和事后看共用，只为省得重算：它们只由 world 定，结果不变。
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
 *      等效下班时间不变；它更早就接着用它（束搜索不是时间一致的，这样照着全知走的段不会算亏）。第一段的计划就是第 3 条
 *      里全知照做的那一份。
 *    - 值：每段开头那份计划的等效下班时间，最后再加上你的等效下班时间。倒着取最小（从前面的状态照你的路走到后面、再照后面
 *      的计划做，也是走得通的一条路），再和全知的成绩（第一段的计划，就是第 3 条那一份）取大。相邻两个值的差就是这一段
 *      亏的分钟数：都不是负数，加起来正好是遗憾值，你比全知早时都是 0。
 *    - hindsightSegments 给出全部的段，hindsight 从里面挑出列出来的：
 *      白跑的段（动作是 service、结果是敲门被拒，或者到了门口听到淋浴声，见 wastedCause）每一次都列进 refusals，亏 0 分钟
 *      的也列；别的段里亏得最多的至多 HINDSIGHT_MOMENTS 段（亏得一样多时早的优先）列进 moments，按时刻排，亏 0 分钟的
 *      不列。advice 是那一段开头那份计划里第一个不是等待的动作，at 是这一段开头的时刻加上它前面那几次等待的分钟数，next
 *      是那份计划里第一个打扫去的房间（全知的一步是"补货、休息、等、电话，再打扫"，第一个动作常是准备动作，光说"补货"
 *      看不出差在哪间）。
 *    - 段里记着这个动作的结果（日志的 outcome：做到一半停下是 17:00 还是客人回来，到了门口没进去是为什么），段开头有待回应
 *      的事件时记着它（prompt：哪件事、哪间房、每个选项是按规矩的、违规的还是判负的）。有待回应的事件时只能回应，所以
 *      这一段的动作和全知的打算都是回应它，两边的说法都从这里取。
 * 7. 判负和违规（docs/DESIGN.md 的"违规和判负"）：
 *    - 回应（responsesOf）从日志推：做完房间那一步的事件记录里的失物和冒充者，按发生的先后排队（同引擎弹出的顺序），每一条
 *      回应取队头，选项照引擎的 eventPrompt 重建（选项只在引擎里写一份）。回应和队头对不上就抛错。
 *    - 判负的班次（ended 为 'failed'）没有成绩，score 会抛错，所以不给你算成绩单：你那一边只有日志和步行的分钟数，加上
 *      判负的那一刻（failure：最后一次回应的时刻和那间房）；三个幽灵照常算。没有早晚、星级、遗憾值和房里多乱，也不算
 *      事后看（hindsight 抛错，App 不调它）。
 *    - 违规的班次照常计分、照常比，不计星（stars 为 null）。violations 列出每一次违规（选了违规、不判负的选项）：时刻、
 *      哪间房、什么事，省了几分钟（按规矩的选项要花的分钟数减选的）。0 分钟的违规选项让你显得早，结算页在结论下面写一句。
 * 8. 不从 src/sim 导入，界面不依赖批量模拟器。src/ui 里拿 World 和 State 的只有 shift.ts 和这个文件，界面里导入策略的
 *    幽灵的只有这个文件：新手、老手和全知的 oraclePlan（tests/ui-boundary.test.ts 的第 3、9 条；bus.ts 导入的 odds.ts 不是
 *    幽灵，收不到 World）。结算页和轨迹图的组件只拿 Settlement、Hindsight 和 params。
 * 9. 星级（starsOf，docs/DESIGN.md 的"计分"）：取够得着的最高一条。三星是遗憾值不超过 params.stars.threeStarRegret，二星是
 *    早于老手，一星是早于新手，都换成"最晚几点下班还够得着"的钟点来比。next 是再早几分钟能多一颗星：比现在多的那几条里
 *    钟点最晚的一条（离全知只差一点时，下一颗可能直接是三星）。
 * 10. 纯函数：没有随机数，不读系统时间；不修改 world 和 state（runShift 对只看 View 的策略，只冻结它自己新建的 View 和
 *    新手自己的日志条目；探测用的 world、state 都是展开出来的新对象；initial、apply、oraclePlan 不修改传入的参数），深度
 *    冻结的 world 和 state 也能用；同样的输入给出相同的结果。结算数据和事后看里只有数字、布尔值、房号、动作、日志条目和
 *    事件的公开内容，没有 World、State 和种子。
 */

import {
  apply,
  cleanMinutes,
  eventPrompt,
  initial,
  MESS_LEVELS,
  messDistribution,
  runShift,
  score,
  type Action,
  type EventOption,
  type EventPrompt,
  type Ghost,
  type LogEntry,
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
import { veteran } from '../policies/veteran';
import { readMoves } from './moves';

/** 罚时的三类：score 的 penalties 的三个键。 */
export type PenaltyKind = keyof Score['penalties'];
/** 三类罚时，也是成绩表里的顺序。 */
export const PENALTY_KINDS = ['vipLate', 'rushLate', 'unfinished'] as const satisfies readonly PenaltyKind[];

/** 写法同 src/content/types.ts。 */
type Exactly<A, B> = [Exclude<A, B> | Exclude<B, A>] extends [never] ? true : false;
type MustBeTrue<T extends true> = T;
/** PENALTY_KINDS 正好是 PenaltyKind 的全部：引擎的 Score.penalties 多一类或少一类，这一行就过不了类型检查。 */
export type PenaltyKindsComplete = MustBeTrue<Exactly<(typeof PENALTY_KINDS)[number], PenaltyKind>>;

/** 一个参与者（你、老手、新手或全知）一班的成绩单。只有数字、布尔值、房号和日志条目，没有 World、State 和种子。 */
export interface ScoreCard {
  readonly score: Score;
  /**
   * 各类罚时落在哪几间房，按 world.rooms 的顺序。间数乘 params.penalties 里这一类的每间分钟数，
   * 就是 score.penalties 的这一类。
   */
  readonly penaltyRooms: Readonly<Record<PenaltyKind, readonly RoomId[]>>;
  /**
   * 没做、到收工时刻还挂着请勿打扰（按真相）的房间，按 world.rooms 的顺序：它们不算没做完（见文件开头第 4 条）。
   * 结算页在表下写一句。
   */
  readonly hungAtQuit: readonly RoomId[];
  /** 17:00 起才还车（ended 为 'hardStop'）。 */
  readonly forced: boolean;
  /** 这一班的日志：数组复制一份，条目和 State 共用。轨迹图从它画。 */
  readonly log: readonly LogEntry[];
}

/** 判负的班次里你那一边（文件开头第 7 条）：没有成绩，只有日志和步行的分钟数。 */
export interface FailedCard {
  /** 全班走路的分钟数，各条日志的 walk 之和（同 score 的 walkedMinutes）。 */
  readonly walkedMinutes: Minute;
  /** 这一班的日志：数组复制一份，条目和 State 共用。最后一条是帮人开门的那次回应。 */
  readonly log: readonly LogEntry[];
}

/** 判负的那一刻：几点（那次回应开始的时刻）、在哪间房（刚做完、站在门口的那间）帮自称客人的人开了门。 */
export interface Failure {
  readonly at: Minute;
  readonly room: RoomId;
}

/** 要回应的两种事件：捡到失物、自称客人的人请你开门。 */
export type PromptEvent = EventPrompt['type'];

/** 回应时选的是哪一种：按规矩的（proper）、违规的（violation，不判负）、判负的（fails）。 */
export type Choice = 'proper' | 'violation' | 'fails';

/** 一次违规（文件开头第 7 条）：几点（那次回应开始的时刻）、哪间房、什么事、比按规矩做省了几分钟。 */
export interface Violation {
  readonly at: Minute;
  readonly room: RoomId;
  readonly event: PromptEvent;
  readonly saved: Minute;
}

/** 几颗星。 */
export type Stars = 0 | 1 | 2 | 3;

/** 星级（文件开头第 9 条）。 */
export interface StarRating {
  readonly stars: Stars;
  /** 再早几分钟（minutes，至少 1）就有几颗星；已经三星为 null。 */
  readonly next: { readonly stars: Stars; readonly minutes: Minute } | null;
}

/** 有成绩的班次（自己收工或者强制下班）的结算。 */
export interface ScoredSettlement {
  readonly kind: 'scored';
  readonly you: ScoreCard;
  readonly veteran: ScoreCard;
  readonly novice: ScoreCard;
  /** 全知：三份走法里最早的一份照做一班（文件开头第 3 条）。 */
  readonly oracle: ScoreCard;
  /** 你比新手早多少分钟：新手的等效下班时间减你的。正数是你早，负数是你晚，0 是一样。 */
  readonly lead: Minute;
  /** 你比老手早多少分钟：老手的等效下班时间减你的，正负同 lead。 */
  readonly veteranLead: Minute;
  /** 遗憾值：你的等效下班时间减全知的。正数是你晚，0 是一样，负数是你比全知还早（全知是近似的）。 */
  readonly regret: Minute;
  /** 不知情的代价：老手的等效下班时间减全知的，不会是负数。 */
  readonly priceOfNotKnowing: Minute;
  /** 几颗星；违规的班次不计星，为 null。 */
  readonly stars: StarRating | null;
  /** 这一班房里有多乱（文件开头第 5 条）。 */
  readonly mess: MessLuck;
  /** 你这一班的违规，按时刻；没违规是空数组（文件开头第 7 条）。 */
  readonly violations: readonly Violation[];
  readonly vips: readonly VipRoom[];
}

/** 一间贵宾房和它的时限，任务单上本来就写着；按 world.rooms 的顺序。回放里说它赶没赶上时限。 */
export interface VipRoom {
  readonly room: RoomId;
  readonly deadline: Minute;
}

/** 判负的班次的结算（文件开头第 7 条）：你没有成绩，三个幽灵照常算。 */
export interface FailedSettlement {
  readonly kind: 'failed';
  readonly you: FailedCard;
  readonly veteran: ScoreCard;
  readonly novice: ScoreCard;
  /** 全知：同 ScoredSettlement。 */
  readonly oracle: ScoreCard;
  readonly failure: Failure;
}

/** 结算页的全部数据（事后看另算，见 hindsight）：有成绩的班次，或者判负的班次。 */
export type Settlement = ScoredSettlement | FailedSettlement;

/** 这一班房里有多乱（文件开头第 5 条）。actual 减 expected 是正数，就是比按线索估的乱。 */
export interface MessLuck {
  /** 算进来的房间数：整班不摘牌的请勿打扰房除外。 */
  readonly rooms: number;
  /** 这些房间实际要打扫的分钟数之和。 */
  readonly actual: Minute;
  /** 按线索的脏乱分布算的期望之和，不取整。 */
  readonly expected: number;
}

/** 一个选项的编号和它是哪一种。 */
export interface OptionChoice {
  readonly option: string;
  readonly choice: Choice;
}

/**
 * 一段开头待回应的事件（文件开头第 6 条），只有弹出时就公开的内容：哪件事；哪间房（失物是捡到它的退房房，冒充者是刚做完、
 * 站在门口的那间）；失物是不是贵重物品（冒充者为 false）；每个选项是哪一种。
 */
export interface PromptFact {
  readonly event: PromptEvent;
  readonly room: RoomId;
  readonly valuable: boolean;
  readonly choices: readonly OptionChoice[];
}

/** 事后看的一段（文件开头第 6 条）：你做了什么、亏了几分钟、全知那时的打算。hindsightSegments 给出全部的段。 */
export interface Segment {
  /** 这一段开始的时刻：段里第一条日志的 start。 */
  readonly at: Minute;
  /** 这一段结束的时刻：段里最后一条日志的 end。连着等待的一段用它写"等到几点"。 */
  readonly until: Minute;
  /** 段里第一个动作（日志里记的那一份）。连着的几次等待合成的一段，是第一次等待。 */
  readonly action: Action;
  /**
   * 这个动作的结果（日志里记的那一份）：打扫做完是 cleaned，做到一半停下是 interrupted（reason 说是 17:00 还是客人回来），
   * 到了门口没进去是 knockRefused 或者 turnedBack（reason 说为什么）。
   */
  readonly outcome: Outcome;
  /** 这一段开头待回应的事件（这一段的动作和全知的打算都是回应它）；没有为 null。 */
  readonly prompt: PromptFact | null;
  /** 事后看亏了几分钟，不是负数。 */
  readonly loss: Minute;
  /** 全知在这一段开头那时的打算。 */
  readonly advice: Advice;
}

/** 列出来的一段：不是白跑，loss 大于 0。 */
export type KeyMoment = Segment;

/** 全知在一段开头那时的打算：它那份计划里第一个不是等待的动作，以及什么时候开始做。 */
export interface Advice {
  readonly action: Action;
  /** 这一段开始的时刻，加上计划里排在这个动作前面的那几次等待的分钟数。 */
  readonly at: Minute;
  /** 计划里第一个打扫去的房间（action 是打扫时就是它的房号）；计划里没有打扫（只剩收工还车）为 null。 */
  readonly next: RoomId | null;
}

/** 单列的白跑的原因：敲门被拒，或者到了门口听到淋浴声（都是碰运气，全知事先知道）。 */
export type WastedCause = 'knockRefused' | 'showerNoise';

/** 单列的一次白跑：这一段开始（出发）的时刻、哪间房、为什么没进去、事后看亏了几分钟（可以是 0）。 */
export interface Refusal {
  readonly at: Minute;
  readonly room: RoomId;
  readonly cause: WastedCause;
  readonly loss: Minute;
}

/** 事后看的全部（hindsight 给出，文件开头第 6 条）。 */
export interface Hindsight {
  /** 亏得最多的至多 HINDSIGHT_MOMENTS 段，不算单列的白跑；每段 loss 大于 0，按 at 排。 */
  readonly moments: readonly KeyMoment[];
  /** 每一次单列的白跑（敲门被拒、听到淋浴声），按 at 排。 */
  readonly refusals: readonly Refusal[];
}

/** 事后看最多列几段。只管界面上列多少，不是玩法数值。 */
export const HINDSIGHT_MOMENTS = 3;

/** 和一个对手比的结论：早、晚、一样。 */
export type VerdictCode = 'ahead' | 'behind' | 'even';

/** 和一个对手比的结论；minutes 是相差的分钟数，不是负数。 */
export interface Verdict {
  readonly code: VerdictCode;
  readonly minutes: Minute;
}

/** 新手和老手：只看 View 的策略。 */
const NOVICE: Ghost = { kind: 'view', policy: novice };
const VETERAN: Ghost = { kind: 'view', policy: veteran };

/**
 * 班次结束以后的结算，见文件开头。班次还没结束时抛错，这时不跑幽灵，也不计分。判负的班次给 FailedSettlement，不计你的分
 * （文件开头第 7 条）。score 的报错（最后一条日志不是收工还车、state 和 world 的房间对不上）原样抛出；日志里的回应和弹出的
 * 事件对不上时抛错。
 */
export function settle(world: World, state: State): Settlement {
  if (state.ended === null) throw new Error('结算：班次还没结束，收工还车以后才有结算');
  if (state.ended === 'failed') return failedSettlement(world, state);
  const you = cardOf(world, state);
  const violations = violationsOf(responsesOf(state.log, world.params));
  const ghosts = ghostsOf(world);
  const finish = you.score.equivalentFinish;
  const finishes = {
    novice: ghosts.novice.score.equivalentFinish,
    veteran: ghosts.veteran.score.equivalentFinish,
    oracle: ghosts.oracle.score.equivalentFinish,
  };
  return {
    kind: 'scored',
    you,
    veteran: ghosts.veteran,
    novice: ghosts.novice,
    oracle: ghosts.oracle,
    lead: finishes.novice - finish,
    veteranLead: finishes.veteran - finish,
    regret: finish - finishes.oracle,
    priceOfNotKnowing: finishes.veteran - finishes.oracle,
    stars: violations.length > 0 ? null : starsOf(finish, finishes, world.params),
    mess: messLuckOf(world),
    violations,
    vips: world.rooms.flatMap(({ id, vipDeadline }) => (vipDeadline === null ? [] : [{ room: id, deadline: vipDeadline }])),
  };
}

/** 几颗星，再早几分钟能多一颗（文件开头第 9 条）。finish 是你的等效下班时间，finishes 是三个幽灵的。 */
export function starsOf(
  finish: Minute,
  finishes: { readonly novice: Minute; readonly veteran: Minute; readonly oracle: Minute },
  params: Params,
): StarRating {
  // 每一条最晚几点下班还够得着，星多的排前面：一样晚时取星多的那一条。
  const bars: readonly { stars: Stars; latest: Minute }[] = [
    { stars: 3, latest: finishes.oracle + params.stars.threeStarRegret },
    { stars: 2, latest: finishes.veteran - 1 },
    { stars: 1, latest: finishes.novice - 1 },
  ];
  const stars = bars.find(({ latest }) => finish <= latest)?.stars ?? 0;
  let next: { stars: Stars; latest: Minute } | null = null;
  for (const bar of bars) {
    if (bar.stars > stars && (next === null || bar.latest > next.latest)) next = bar;
  }
  return { stars, next: next === null ? null : { stars: next.stars, minutes: finish - next.latest } };
}

/** 判负的班次的结算（文件开头第 7 条）。 */
function failedSettlement(world: World, state: State): FailedSettlement {
  const failure = failureOf(responsesOf(state.log, world.params));
  const { veteran: veteranCard, novice: noviceCard, oracle } = ghostsOf(world);
  return {
    kind: 'failed',
    you: { walkedMinutes: state.log.reduce((sum, entry) => sum + entry.walk, 0), log: [...state.log] },
    veteran: veteranCard,
    novice: noviceCard,
    oracle,
    failure,
  };
}

/**
 * 上一局的你（docs/DESIGN.md 的"成败"第二节）：照本机成绩里存的走法（moves.ts）在同一个世界里重走一遍，成绩单和别人的一样算。
 * 走法是从存储里读出来的，认不出、走不通、没走到下班，还有判负的（没有成绩可比），都给 null，当没有上一局。
 */
export function lastRunOf(world: World, moves: string): ScoreCard | null {
  const actions = readMoves(moves);
  if (actions === null) return null;
  let final: State;
  try {
    final = follow(world, actions);
  } catch {
    return null;
  }
  return final.ended === null || final.ended === 'failed' ? null : cardOf(world, final);
}

/** 三个幽灵这一班的成绩单，和全知照做的那一份走法（文件开头第 2、3 条）。 */
interface Ghosts {
  readonly veteran: ScoreCard;
  readonly novice: ScoreCard;
  readonly oracle: ScoreCard;
  readonly plan: Plan;
}

/** 按 world 对象存的那一份（文件开头第 3 条末尾）。 */
const GHOSTS = new WeakMap<World, Ghosts>();

/** 三个幽灵（文件开头第 2、3 条），只由 world 定。 */
function ghostsOf(world: World): Ghosts {
  const known = GHOSTS.get(world);
  if (known !== undefined) return known;
  const noviceCard = cardOf(world, runShift(world, NOVICE).final);
  const veteranRun = runShift(world, VETERAN);
  const veteranCard = cardOf(world, veteranRun.final);
  const searched = oraclePlan(world, initial(world));
  const plan: Plan =
    veteranCard.score.equivalentFinish < searched.equivalentFinish
      ? { actions: veteranRun.actions, equivalentFinish: veteranCard.score.equivalentFinish }
      : searched;
  const ghosts: Ghosts = {
    veteran: veteranCard,
    novice: noviceCard,
    oracle: cardOf(world, follow(world, plan.actions)),
    plan,
  };
  GHOSTS.set(world, ghosts);
  return ghosts;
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

/**
 * 成绩表里要列的罚时：有成绩单的几边（判负的班次里你没有）至少有一边罚过的那几类，按 PENALTY_KINDS 的顺序；都没有时是
 * 空数组。
 */
export function penaltyRows(settlement: Settlement): PenaltyKind[] {
  const ghosts = [settlement.veteran, settlement.novice, settlement.oracle];
  const cards = settlement.kind === 'failed' ? ghosts : [settlement.you, ...ghosts];
  return PENALTY_KINDS.filter((kind) => cards.some((card) => card.penaltyRooms[kind].length > 0));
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

/** 一次回应（文件开头第 7 条）：那条日志开始的时刻、回应的事件（弹出时的样子）和选的选项。 */
export interface EventResponse {
  readonly at: Minute;
  readonly prompt: EventPrompt;
  readonly option: EventOption;
}

/**
 * 从日志推出每一次回应，按先后（文件开头第 7 条）：做完房间那一步记下的失物、冒充者按发生的先后排队，每条回应取队头。
 * 回应的不是队头的事件、选的不是它的选项、队里没有事件时抛错。
 */
export function responsesOf(log: readonly LogEntry[], params: Params): EventResponse[] {
  const queue: EventPrompt[] = [];
  const responses: EventResponse[] = [];
  for (const [index, entry] of log.entries()) {
    const { outcome } = entry;
    if (outcome.type === 'responded') {
      const prompt = queue.shift();
      const option = prompt?.options.find((candidate) => candidate.id === outcome.option);
      if (prompt === undefined || prompt.key !== outcome.event || option === undefined) {
        throw new Error(`结算：第 ${index} 条日志的回应和弹出的事件对不上`);
      }
      responses.push({ at: entry.start, prompt, option });
    }
    for (const record of entry.events) {
      if (record.type === 'lostProperty') {
        const event = { type: 'lostProperty', room: record.room, valuable: record.valuable } as const;
        queue.push(eventPrompt(event, record.at, record.room, params));
      } else if (record.type === 'impostor') {
        queue.push(eventPrompt({ type: 'impostor', at: record.at }, record.at, record.room, params));
      }
    }
  }
  return responses;
}

/** 一个选项是哪一种：判负的、违规的（不判负）、按规矩的。 */
function choiceOf(option: EventOption): Choice {
  if (option.endsShift) return 'fails';
  return option.violation ? 'violation' : 'proper';
}

/** 弹出的事件的公开内容（PromptFact）。 */
function promptFactOf(prompt: EventPrompt): PromptFact {
  return {
    event: prompt.type,
    room: prompt.room,
    valuable: prompt.type === 'lostProperty' && prompt.valuable,
    choices: prompt.options.map((option) => ({ option: option.id, choice: choiceOf(option) })),
  };
}

/** 回应 prompt 时选 option 是哪一种。prompt 没有这个选项时抛错。 */
export function choiceIn(prompt: PromptFact, option: string): Choice {
  const found = prompt.choices.find((candidate) => candidate.option === option);
  if (found === undefined) throw new Error(`结算：回应里没有选项 ${option}`);
  return found.choice;
}

/** 判负的那一刻：最后一次回应选的是判负的选项（文件开头第 7 条）；不是就抛错。 */
function failureOf(responses: readonly EventResponse[]): Failure {
  const last = responses[responses.length - 1];
  if (last === undefined || !last.option.endsShift) throw new Error('结算：判负的班次，最后一次回应不是判负的选项');
  return { at: last.at, room: last.prompt.room };
}

/** 每一次违规（文件开头第 7 条）：选了违规、不判负的选项；省的分钟数是按规矩的选项减选的。 */
function violationsOf(responses: readonly EventResponse[]): Violation[] {
  return responses
    .filter(({ option }) => choiceOf(option) === 'violation')
    .map(({ at, prompt, option }) => {
      const proper = prompt.options.find((candidate) => choiceOf(candidate) === 'proper');
      if (proper === undefined) throw new Error('结算：事件没有按规矩的选项');
      return { at, room: prompt.room, event: prompt.type, saved: proper.minutes - option.minutes };
    });
}

/** 这一班房里有多乱，见文件开头第 5 条。 */
function messLuckOf(world: World): MessLuck {
  const { params } = world;
  let rooms = 0;
  let actual = 0;
  let expected = 0;
  for (const room of world.rooms) {
    if (room.kind === 'dnd' && room.dndLiftsAt === null) continue;
    const odds = messDistribution(room.clue, params);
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

/** 一段的结果是不是单列的白跑：敲门被拒，或者到了门口听到淋浴声（文件开头第 6 条）；不是为 null。 */
export function wastedCause(outcome: Outcome): WastedCause | null {
  if (outcome.type === 'knockRefused') return 'knockRefused';
  if (outcome.type === 'turnedBack' && outcome.reason === 'showerNoise') return 'showerNoise';
  return null;
}

/**
 * 事后看，见文件开头第 6 条：从 hindsightSegments 的全部段里挑。白跑的段（wastedCause）进 refusals；别的段里亏得最多的
 * 至多 HINDSIGHT_MOMENTS 段（一样多时早的优先，亏 0 分钟的不挑）进 moments，按时刻排。报错同 hindsightSegments。
 */
export function hindsight(world: World, state: State): Hindsight {
  const refusals: Refusal[] = [];
  const others: KeyMoment[] = [];
  for (const segment of hindsightSegments(world, state)) {
    const { action } = segment;
    const cause = wastedCause(segment.outcome);
    if (action.type === 'service' && cause !== null) {
      refusals.push({ at: segment.at, room: action.room, cause, loss: segment.loss });
    } else if (segment.loss > 0) {
      others.push(segment);
    }
  }
  const top = others.sort((a, b) => b.loss - a.loss || a.at - b.at).slice(0, HINDSIGHT_MOMENTS);
  return { moments: top.sort((a, b) => a.at - b.at), refusals };
}

/**
 * 事后看的全部段，按时刻，见文件开头第 6 条：亏 0 分钟的、白跑的都在，loss 加起来是 max(0, 遗憾值)。
 * 班次还没结束、判负（没有成绩）时抛错；state 不是从这个 world 的开工照日志走出来的（重放的结局对不上）也抛错。
 * score 的报错原样抛出。
 */
export function hindsightSegments(world: World, state: State): Segment[] {
  if (state.ended === null) throw new Error('事后看：班次还没结束，收工还车以后才有');
  if (state.ended === 'failed') throw new Error('事后看：判负的班次没有成绩，也就没有事后看');
  const final = score(world, state).equivalentFinish;
  const log = state.log;
  const before = statesBefore(world, state);
  const starts = segmentStarts(log);

  const plans: Plan[] = [];
  starts.forEach((start, index) => {
    // 第一段从开工起，用全知照做的那一份（文件开头第 3 条）。
    const searched = index === 0 ? ghostsOf(world).plan : oraclePlan(world, itemAt(before, start));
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
    const pending = itemAt(before, start).prompts[0];
    return {
      at: first.start,
      until: last.end,
      action: first.action,
      outcome: first.outcome,
      prompt: pending === undefined ? null : promptFactOf(pending),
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
