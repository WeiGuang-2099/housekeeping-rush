/**
 * 手写规则（src/policies/rulebook.ts）的性质测试。单元测试见 rulebook.test.ts。
 *
 * 一局班次的输入：参数（三档和 RULEBOOK_PARAMS）、种子、一串下标，以及手写规则从第几步接手。每局跑两种轨迹，和
 * novice.property.test.ts 相同：随机轨迹是 playShift 默认的均匀随机挑法从开工走到结束，每个状态都是随机可达的状态，
 * 会走到 14:30 以后还没休息、17:00 以后、布草为 0、人不在服务间那一层这些局面；接手轨迹先按下标随机走几步，再交给手写规则
 * 一直做到班次结束（从第 0 步接手就是整班都由手写规则做）。交给手写规则的只有 observe 的结果（深度冻结）和 world.params
 * （tests/helpers/play.ts 的 policyChooser），和共用驱动函数 runShift（src/engine/drive.ts）约定的一样。
 * RULEBOOK_PARAMS（tests/helpers/params.ts）是 ODD_PARAMS 再换掉手写规则读的公开分布和它自己的两个数。
 *
 * 1. 契约（docs/DESIGN.md 的"策略的契约"）：两种轨迹的每个决策点，返回的动作合法；同一个 View 调两次结果相同；
 *    几个班次的决策点混在一起、打乱调用顺序，结果也相同；交给它的 View 深度冻结，改了就抛错；接手轨迹都走到了班次结束。
 *    合法按 View 判定：illegalReasonForView 返回 null，和 apply 用的是同一个判定。
 * 2. 行为不泄露（docs/DESIGN.md 的"公平性约束"第 2 道）：在世界 A 上跑完接手轨迹，用 hideDifferently 造只差 A 跑完时
 *    仍未揭晓的隐藏信息、种子也不同的世界 B，同样地重跑，动作序列和终态必须完全相同。用共用驱动函数 runShift 再跑一遍：
 *    先按下标随机走几步，再从那个状态用 runShift 交给手写规则做完，两个世界上每一步的状态和动作都相同。
 * 3. 对照规则：两种轨迹的每个决策点，手写规则的动作和按 rulebook.ts 文件开头的规则直接算出的动作相同。
 *    对照不调用手写规则，也不用"满车再判定一次"，按 docs/DESIGN.md 的规则逐条写打扫、补货、打电话、休息和收工的条件。
 *    只读玩家已知的部分：observe 给的任务单、已知的进度和日志，以及 params；最近一次打电话的时刻自己从日志找，请勿打扰房
 *    最近一次确认仍挂牌的时刻用 recall（文件开头点名的共用函数）。概率换一种算法：把公开的分布摊到每一个整数分钟上逐项加
 *    （手写规则用累积分布的式子），客人在不在的概率逐分钟数出被拒的出门时刻。期望的新消息和 callNews 相差不到 TIE 时，
 *    打和不打两种决定都认：标准档的概率常是整齐的分数，几间房加起来按实数算正好等于 callNews（比如三间各 1/3、五间各 0.2），
 *    这时两边的浮点结果落在 callNews 哪一侧，只看舍入（手写规则自己也是，5 × 0.2 算出 0.99999999999999978，不打）。
 *    这样的局面在自检的样本里约占千分之二，自检要求不到百分之一；不靠浮点的正好相等的边界由单元测试查。
 *    除了随机抽的班次，自检用的那一批固定样本（每种情形都走到了）也逐个决策点比一遍：有几种情形很少见（没房可做时休息、
 *    补货，一万五千多个决策点里各只有几个），只靠随机抽的一百局常常碰不到。
 * 4. 数值从 params 读：RULEBOOK_PARAMS 里手写规则直接读的每项数值都和三档不同（numbersUsedByRulebook），上面三条都在
 *    RULEBOOK_PARAMS 下跑。
 * 5. 自检（样本都用 fc.sample 配固定种子抽，每次运行都是同一批）：随机轨迹确实走到 14:30 以后还没休息、17:00 以后、
 *    布草为 0、人不在服务间那一层；对照规则的每一种情形都走到了；从闭包里看真实世界或种子的作弊策略，在世界 B 上会走出
 *    和 A 不同的动作，第 2 条抓得到它（用 policyChooser 和 runShift 驱动都一样），老实的手写规则一局也不会。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { runShift, type ShiftRun } from '../src/engine/drive';
import { generateWithoutEvents } from './helpers/events';
import { walkMinutes } from '../src/engine/layout';
import { observe } from '../src/engine/observe';
import { PARAMS, type Params } from '../src/engine/params';
import { recall } from '../src/engine/recall';
import { createRng } from '../src/engine/rng';
import { illegalReasonForView, legalActions, legalActionsForView } from '../src/engine/rules';
import type {
  Action,
  Clue,
  LogEntry,
  Minute,
  Policy,
  RoomId,
  RoomView,
  State,
  StayClue,
  View,
  World,
} from '../src/engine/types';
import { rulebook } from '../src/policies/rulebook';
import { hideDifferently } from './helpers/hidden';
import { numbersUsedByRulebook, RULEBOOK_PARAMS } from './helpers/params';
import {
  at,
  deepFreeze,
  lastOf,
  picksArb,
  playShift,
  policyChooser,
  RUNS,
  seedArb,
  TIERS,
  TIMEOUT,
  type Trace,
} from './helpers/play';

/** fc.sample 的固定种子。 */
const SAMPLE_SEED = 20261215;
/** 自检抽多少局。 */
const SAMPLES = 200;

/** 三档和 RULEBOOK_PARAMS。 */
const PARAM_SETS = {
  standard: PARAMS.standard,
  tight: PARAMS.tight,
  weekend: PARAMS.weekend,
  rulebook: RULEBOOK_PARAMS,
} satisfies Record<string, Params>;
type ParamSet = keyof typeof PARAM_SETS;
const SET_NAMES: readonly ParamSet[] = ['standard', 'tight', 'weekend', 'rulebook'];

/** 一局班次的输入。 */
interface ShiftInput {
  set: ParamSet;
  seed: string;
  picks: number[];
  /** 手写规则从第几步（从 0 数）接手。 */
  takeOverAt: number;
}

/** 从第几步接手：一半是整班都由手写规则做（0），一半先随机走 1 到 150 步。 */
const takeOverArb = fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 150 }));

const shiftArb: fc.Arbitrary<ShiftInput> = fc.record({
  set: fc.constantFrom(...SET_NAMES),
  seed: seedArb,
  picks: picksArb,
  takeOverAt: takeOverArb,
});

/** 构造第二个世界用的一串数，和 observe、rules、新手的不泄露性质用的相同。 */
const noiseArb = fc.array(fc.nat(), { minLength: 1, maxLength: 64 });

/** 一局的世界和两种轨迹（见文件开头）。 */
interface Shift {
  world: World;
  random: Trace;
  takeOver: Trace;
}

function shiftOf(input: ShiftInput): Shift {
  const world = generateWithoutEvents(input.seed, PARAM_SETS[input.set]);
  return {
    world,
    random: playShift(world, input.picks),
    takeOver: playShift(world, input.picks, Number.POSITIVE_INFINITY, policyChooser(rulebook, input.takeOverAt)),
  };
}

/** 用共用驱动函数跑：先按下标随机走 takeOverAt 步（班次提前结束就停），再从那个状态用 runShift 交给手写规则做完。 */
function driveRulebook(world: World, input: ShiftInput): ShiftRun {
  return runShift(world, { kind: 'view', policy: rulebook }, lastOf(playShift(world, input.picks, input.takeOverAt).states));
}

/** 几条轨迹里全部的决策点：班次还没结束的状态。 */
function decisionStates(...traces: Trace[]): State[] {
  return traces.flatMap((trace) => trace.states.filter((state) => state.ended === null));
}

/** 交给手写规则的 View：observe 的结果，深度冻结。 */
function viewOf(world: World, state: State): View {
  return deepFreeze(observe(world, state));
}

/**
 * 按 View 判定合法：illegalReasonForView 返回 null。它和 apply 用同一个判定，等待的 1 到上限之间的整数分钟都合法；
 * 不合法时失败信息里是原因的编号和数据。
 */
function expectAllowed(action: Action, view: View, params: Params, label: string): void {
  expect(illegalReasonForView(view, params, action), `${label} ${JSON.stringify(action)}`).toBeNull();
}

// ---------------------------------------------------------------------------
// 对照规则（见文件开头第 3 条）
// ---------------------------------------------------------------------------

/** 期望的新消息和 callNews 相差不到它，就当作只差浮点误差（见文件开头第 3 条）。 */
const TIE = 1e-9;

const FINISH: Action = { type: 'finish' };
const BREAK: Action = { type: 'break' };
const CALL: Action = { type: 'call' };
const RESTOCK: Action = { type: 'restock' };

/** 对照规则算出的动作，以及这一步落在哪几种情形里（报错信息和自检用）。 */
interface Expected {
  action: Action;
  /** 期望的新消息和 callNews 只差浮点误差时，不打电话的那个动作，两个都认；别的时候为 null。 */
  alternative: Action | null;
  cases: string[];
}

/** 公开分布里的一项：在 minute 这一分钟发生的概率；minute 为 null 表示整班都不发生。 */
interface Chance {
  minute: Minute | null;
  chance: number;
}

/** 把 [from, to) 里等概率的整数分钟摊开，每一分钟 share / (to - from)。 */
function spread(from: Minute, to: Minute, share: number): Chance[] {
  const items: Chance[] = [];
  for (let minute = from; minute < to; minute += 1) items.push({ minute, chance: share / (to - from) });
  return items;
}

/** 不是延迟退房的退房房的退房时刻：开工前已退、早、晚三段，按 share 的比例（延迟退房那一段去掉）。 */
function checkoutChances(params: Params): Chance[] {
  const { beforeStart, early, late } = params.checkout;
  const total = beforeStart.share + early.share + late.share;
  return [
    { minute: params.shift.beforeStart, chance: beforeStart.share / total },
    ...spread(early.from, early.to, early.share / total),
    ...spread(late.from, late.to, late.share / total),
  ];
}

/** 请勿打扰房的摘牌时刻：以 liftChance 的概率在 [liftFrom, liftTo) 里等概率，不然整班不摘。 */
function liftChances(params: Params): Chance[] {
  const { liftChance, liftFrom, liftTo } = params.dnd;
  return [...spread(liftFrom, liftTo, liftChance), { minute: null, chance: 1 - liftChance }];
}

/** 按分布，在 since 那一刻还没发生的条件下，到 until 已经发生的概率；since 为 null 不加条件。条件不可能成立时为 0。 */
function happenedBy(chances: readonly Chance[], since: Minute | null, until: Minute): number {
  let pending = 0;
  let happened = 0;
  for (const { minute, chance } of chances) {
    if (since !== null && minute !== null && minute <= since) continue;
    pending += chance;
    if (minute !== null && minute <= until) happened += chance;
  }
  return pending > 0 ? happened / pending : 0;
}

/** 最后一通电话的挂断时刻，从日志找；没打过为 null。 */
function lastCallEnd(log: readonly LogEntry[]): Minute | null {
  let end: Minute | null = null;
  for (const entry of log) if (entry.outcome.type === 'called') end = entry.end;
  return end;
}

/** 一通现在打的电话期望能问出的新消息，按间数算；cases 记下用到了哪几种算法（自检用）。 */
function expectedNews(view: View, params: Params, cases: Set<string>): number {
  const hangUp = view.minute + params.callMinutes;
  const lastCall = lastCallEnd(view.log);
  const { stillHung } = recall(view, params);
  let total = 0;
  for (const room of view.rooms) {
    if (room.doneAt !== null) continue;
    if (room.kind === 'departure' && !room.flaggedDeparted) {
      if (room.lateCheckout) {
        // 延迟退房的时刻是公开的：挂断不早于它就一定退了，不然一定没退。
        total += hangUp >= params.checkout.lateCheckout.at ? 1 : 0;
        cases.add(hangUp >= params.checkout.lateCheckout.at ? '延迟退房房挂断时已经退了' : '延迟退房房挂断时还没退');
      } else {
        total += happenedBy(checkoutChances(params), lastCall, hangUp);
        cases.add(lastCall === null ? '退房房还没打过电话，不加条件' : '退房房按上一通电话的挂断时刻加条件');
      }
    }
    if (room.kind === 'dnd' && !room.dndLifted) {
      const hung = stillHung.find((item) => item.room === room.id);
      if (hung === undefined) throw new Error(`对照规则：recall 没有列出还挂着牌的 ${room.id}`);
      if (hung.confirmedAt !== null && hung.confirmedAt >= params.dnd.liftTo - 1) {
        // 摘牌窗口的最后一分钟也确认过还挂着，今天不会摘了。
        cases.add('请勿打扰房今天不会摘牌了');
        continue;
      }
      total += happenedBy(liftChances(params), hung.confirmedAt, hangUp);
      cases.add(hung.confirmedAt === null ? '请勿打扰房还没确认过，不加条件' : '请勿打扰房按最近一次确认仍挂牌的时刻加条件');
    }
  }
  return total;
}

const STAY_CLUES: readonly StayClue[] = ['business', 'tourist', 'family', 'longStay'];

/** 续住房和请勿打扰房带的续住线索。 */
function stayClueOf(clue: Clue): StayClue {
  const found = STAY_CLUES.find((stay) => stay === clue);
  if (found === undefined) throw new Error(`对照规则：${clue} 不是续住线索`);
  return found;
}

/** 到门口（arrival）时客人还在的概率：退房房和有回来时间的房间为 0；别的按线索的公开分布逐分钟数被拒的出门时刻。 */
function guestRisk(room: RoomView, arrival: Minute, params: Params): number {
  if (room.kind === 'departure' || room.knownAvailableFrom !== null) return 0;
  const { inRoomAtStart, leaveFrom, leaveTo } = params.stayClues[stayClueOf(room.clue)];
  const { leaveDelay, inRoomBoost } = params.guests;
  const first = leaveFrom + leaveDelay;
  const end = leaveTo + leaveDelay;
  let refusing = 0;
  for (let leave = first; leave < end; leave += 1) if (arrival < leave) refusing += 1;
  // 开工时在房里，并且出门时刻晚于到达时刻，才会被拒。
  return (Math.min(1, inRoomAtStart + inRoomBoost) * refusing) / (end - first);
}

/** 这间房还没到（晚于现在）的时限：贵宾时限、催房时限里晚于现在的取早的；都没有为 null。 */
function openDeadline(room: RoomView, now: Minute): Minute | null {
  const open = [room.vipDeadline, room.rushDeadline].flatMap((deadline) =>
    deadline !== null && deadline > now ? [deadline] : [],
  );
  return open.length === 0 ? null : Math.min(...open);
}

/** 补货能少补一次：剩下的房间（没做完、没开过门，不算还不知道摘牌的请勿打扰房）要的份数，现在的车和满车各要再补几次。 */
function restockSaves(view: View, params: Params): boolean {
  let need = 0;
  for (const room of view.rooms) {
    // 开过门的房间 mess 不是 null；续做不扣布草。
    if (room.doneAt !== null || room.mess !== null) continue;
    if (room.kind === 'dnd' && !room.dndLifted) continue;
    need += room.kind === 'departure' ? params.rooms.departure.linen : params.rooms.stayover.linen;
  }
  const { capacity } = params.cart;
  return restocksFor(view.cart, need, capacity) > restocksFor(capacity, need, capacity);
}

/** 车里有 cart 份，做完要 need 份的房间，每次补满到 capacity，要再补几次货。 */
function restocksFor(cart: number, need: number, capacity: number): number {
  let restocks = 0;
  while (cart + restocks * capacity < need) restocks += 1;
  return restocks;
}

/** 一间能做的房间。 */
interface Option {
  id: RoomId;
  walk: Minute;
  linenEnough: boolean;
  risk: number;
  deadline: Minute | null;
}

/**
 * 按 rulebook.ts 文件开头的规则，直接从 world 和 state 算手写规则该做的动作。不调用手写规则，也不用"满车再判定一次"：
 * 能不能进、布草够不够、补货、打电话、休息和收工来不来得及，都照 docs/DESIGN.md 的规则逐条写出来。
 * 只读 observe 给的部分（任务单、已知的进度、日志）和 params，不读脏乱、退房时刻、出门时刻和摘牌时刻。
 */
function expectedChoice(world: World, state: State): Expected {
  const { params } = world;
  const view = observe(world, state);
  const { hardStop, breakLatest } = params.shift;
  if (view.minute >= hardStop) return { action: FINISH, alternative: null, cases: ['17:00 起收工还车'] };
  if (!view.breakTaken && view.minute >= breakLatest) {
    return { action: BREAK, alternative: null, cases: ['14:30 起还没休息，只能休息'] };
  }

  // (3) 期望的新消息。刚打过电话、或者来不及打，就不算。
  const newsCases = new Set<string>();
  const justCalled = view.log.at(-1)?.action.type === 'call';
  const canCall = view.minute + params.callMinutes <= hardStop;
  const news = canCall && !justCalled ? expectedNews(view, params, newsCases) : 0;
  const notCalling = justCalled ? '刚打过电话' : !canCall ? '来不及打电话' : news > 0 ? '期望不到 callNews' : '期望问不出新消息';
  const rest = roomsOrIdle(view, params, news, notCalling);
  const { callNews } = params.rulebook;
  if (news > 0 && Math.abs(news - callNews) <= TIE) {
    return { action: CALL, alternative: rest.action, cases: ['期望的新消息和 callNews 只差浮点误差，打不打都认', ...newsCases] };
  }
  if (news > 0 && news >= callNews) {
    return { action: CALL, alternative: null, cases: ['期望的新消息够多，先打电话', ...newsCases] };
  }
  return { ...rest, cases: [...rest.cases, ...newsCases] };
}

/** 文件开头第 2 条的 (4) 和 (5)：有能做的房间就挑一间，没有就打电话、休息、补货、收工或者等待。 */
function roomsOrIdle(view: View, params: Params, news: number, notCalling: string): Expected {
  const cases: string[] = [];
  const { hardStop, breakEarliest } = params.shift;
  const { servicePoint } = params.layout;
  const toService = walkMinutes(view.place, servicePoint, params);
  const canRestock = view.minute + toService + params.cart.restockMinutes <= hardStop;
  const atService = view.place.floor === servicePoint.floor && view.place.door === servicePoint.door;

  // 能做的房间：打扫的条件逐条写（docs/DESIGN.md 的"房间"），布草不够又来不及补货的不算。
  const options: Option[] = [];
  for (const room of view.rooms) {
    if (room.doneAt !== null) continue;
    if (room.kind === 'departure' && !room.flaggedDeparted) continue;
    if (room.kind === 'dnd' && !room.dndLifted) continue;
    const walk = walkMinutes(view.place, room.place, params);
    const arrival = view.minute + walk;
    // 到门口还来得及在 17:00 前敲一次门；有回来时间的，到达不早于它。
    if (arrival + params.knockRefusedMinutes > hardStop) continue;
    if (room.knownAvailableFrom !== null && arrival < room.knownAvailableFrom) continue;
    // 第一次开门扣布草，续做不扣。
    const linen = room.kind === 'departure' ? params.rooms.departure.linen : params.rooms.stayover.linen;
    const linenEnough = room.workDone > 0 || view.cart >= linen;
    if (!linenEnough && params.cart.capacity < linen) continue;
    if (!linenEnough && !canRestock) {
      cases.push('布草不够又来不及补货的房间不算');
      continue;
    }
    if ([room.vipDeadline, room.rushDeadline].some((deadline) => deadline !== null && deadline <= view.minute)) {
      cases.push('已经到了的时限不算');
    }
    options.push({ id: room.id, walk, linenEnough, risk: guestRisk(room, arrival, params), deadline: openDeadline(room, view.minute) });
  }

  if (options.length > 0) {
    if (news > 0) cases.push('有房可做，期望不到 callNews，不打电话');
    const chosen = chooseRoom(options, params, cases);
    if (atService && canRestock && restockSaves(view, params)) {
      return { action: RESTOCK, alternative: null, cases: [...cases, '人在服务间，补货能少补一次，先补货'] };
    }
    if (atService && canRestock) cases.push('人在服务间，补货省不下一趟');
    if (chosen.linenEnough) return { action: { type: 'service', room: chosen.id }, alternative: null, cases: [...cases, '去打扫'] };
    return { action: RESTOCK, alternative: null, cases: [...cases, '布草不够，先补货'] };
  }

  // (5) 没房可做。
  if (news > 0) return { action: CALL, alternative: null, cases: [...cases, '没房可做，打电话'] };
  cases.push(`没房可做，不打电话：${notCalling}`);
  if (!view.breakTaken && view.minute + toService >= breakEarliest) {
    return { action: BREAK, alternative: null, cases: [...cases, '没房可做，休息'] };
  }
  if (canRestock && restockSaves(view, params)) {
    return { action: RESTOCK, alternative: null, cases: [...cases, '没房可做，补货能少补一次，补货'] };
  }
  // 收工的条件：已休息；除了还不知道摘牌的请勿打扰房，房间都做完了。
  const canFinish =
    view.breakTaken && view.rooms.every((room) => room.doneAt !== null || (room.kind === 'dnd' && !room.dndLifted));
  if (canFinish) return { action: FINISH, alternative: null, cases: [...cases, '没房可做，收工'] };
  const minutes = Math.min(params.waitStepMinutes, hardStop - view.minute);
  return { action: { type: 'wait', minutes }, alternative: null, cases: [...cases, '没房可做，等待'] };
}

/** (4) 的 a、b：时限最早的；不然风险不高的里最近的，一间都没有就全部里最近的；一样时取 view.rooms 里排在前面的。 */
function chooseRoom(options: readonly Option[], params: Params, cases: string[]): Option {
  const urgent = options.flatMap((option) => (option.deadline === null ? [] : [{ option, deadline: option.deadline }]));
  if (urgent.length > 0) {
    const earliest = Math.min(...urgent.map((item) => item.deadline));
    const tied = urgent.filter((item) => item.deadline === earliest);
    if (tied.length > 1) cases.push('时限一样早的有几间，取排在前面的');
    if (urgent.length < options.length) cases.push('有时限的房间先做，不看远近和风险');
    cases.push('挑时限最早的');
    return at(tied, 0).option;
  }
  const safe = options.filter((option) => option.risk <= params.rulebook.maxRisk);
  let pool: readonly Option[];
  if (safe.length === 0) {
    cases.push('风险都高，在全部能做的房间里挑最近的');
    pool = options;
  } else {
    cases.push(safe.length < options.length ? '跳过风险高的房间，在风险不高的里挑最近的' : '风险都不高，挑最近的');
    pool = safe;
  }
  const nearest = Math.min(...pool.map((option) => option.walk));
  const tied = pool.filter((option) => option.walk === nearest);
  if (tied.length > 1) cases.push('一样近的有几间，取排在前面的');
  return at(tied, 0);
}

describe('性质：契约', () => {
  it(
    '两种轨迹（含随机可达的 14:30 以后还没休息、17:00 以后、布草为 0、人不在服务间那一层）的每个决策点：交给它深度冻结的 View，返回的动作合法，同一个 View 调两次结果相同；接手轨迹都走到了班次结束',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const { world, random, takeOver } = shiftOf(input);
          // 接手轨迹里手写规则的每个动作都由 apply 校验过（非法就抛错）；这里再按 View 核对一遍。
          expect(lastOf(takeOver.states).ended).not.toBeNull();
          for (const state of decisionStates(random, takeOver)) {
            const view = viewOf(world, state);
            const action = rulebook(view, world.params);
            expectAllowed(action, view, world.params, `${state.minute} 分钟`);
            expect(rulebook(view, world.params), `${state.minute} 分钟`).toStrictEqual(action);
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );

  it(
    '打乱调用顺序：几局（不同的世界和参数）的决策点混在一起，按顺序调一遍，再按打乱的顺序调一遍，每个 View 的动作都相同',
    () => {
      fc.assert(
        fc.property(fc.array(shiftArb, { minLength: 2, maxLength: 3 }), fc.string(), (inputs, shuffleSeed) => {
          const points = inputs.flatMap((input) => {
            const { world, random, takeOver } = shiftOf(input);
            return decisionStates(random, takeOver).map((state) => ({ view: viewOf(world, state), params: world.params }));
          });
          const inOrder = points.map(({ view, params }) => rulebook(view, params));
          const shuffled = new Array<Action>(points.length);
          for (const index of createRng(shuffleSeed).shuffle(points.map((_, i) => i))) {
            const { view, params } = at(points, index);
            shuffled[index] = rulebook(view, params);
          }
          expect(shuffled).toStrictEqual(inOrder);
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('性质：行为不泄露', () => {
  it(
    '在世界 A 上跑完接手轨迹，再在只差 A 跑完时仍未揭晓的隐藏信息、种子也不同的世界 B 上同样地重跑：动作序列和终态完全相同',
    () => {
      fc.assert(
        fc.property(shiftArb, noiseArb, (input, noise) => {
          const world = generateWithoutEvents(input.seed, PARAM_SETS[input.set]);
          const chooser = policyChooser(rulebook, input.takeOverAt);
          const a = playShift(world, input.picks, Number.POSITIVE_INFINITY, chooser);
          const other = hideDifferently(world, lastOf(a.states), noise);
          expect(other.seed).not.toBe(world.seed);
          const b = playShift(other, input.picks, Number.POSITIVE_INFINITY, chooser);
          expect(b.actions).toStrictEqual(a.actions);
          expect(lastOf(b.states)).toStrictEqual(lastOf(a.states));
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );

  it(
    '用共用驱动函数 runShift 跑：先按下标随机走几步，再从那个状态交给手写规则做完；在世界 B 上同样地重跑，每一步的状态和动作完全相同',
    () => {
      fc.assert(
        fc.property(shiftArb, noiseArb, (input, noise) => {
          const world = generateWithoutEvents(input.seed, PARAM_SETS[input.set]);
          const a = driveRulebook(world, input);
          const other = hideDifferently(world, a.final, noise);
          expect(other.seed).not.toBe(world.seed);
          const b = driveRulebook(other, input);
          expect(b.actions).toStrictEqual(a.actions);
          expect(b.states).toStrictEqual(a.states);
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

/**
 * 一局两种轨迹的每个决策点：手写规则的动作和对照规则算出的相同（只差浮点误差时两种都认）；对照算出的动作本身也在
 * legalActions 里。
 */
function expectMatchesReference(input: ShiftInput): void {
  const { world, random, takeOver } = shiftOf(input);
  for (const state of decisionStates(random, takeOver)) {
    const expected = expectedChoice(world, state);
    const label = `${input.set} ${JSON.stringify(input.seed)} ${state.minute} 分钟：${expected.cases.join('；')}`;
    const legal = legalActions(world, state);
    expect(legal, label).toContainEqual(expected.action);
    const action = rulebook(viewOf(world, state), world.params);
    if (expected.alternative === null) {
      expect(action, label).toStrictEqual(expected.action);
    } else {
      expect(legal, label).toContainEqual(expected.alternative);
      expect([expected.action, expected.alternative], label).toContainEqual(action);
    }
  }
}

describe('性质：对照规则', () => {
  it(
    '三档和 RULEBOOK_PARAMS，两种轨迹的每个决策点：手写规则的动作和按规则直接算出的相同（期望的新消息和 callNews 只差浮点误差时两种都认）；按规则算出的动作本身也在 legalActions 里',
    () => {
      fc.assert(fc.property(shiftArb, expectMatchesReference), { numRuns: RUNS });
    },
    TIMEOUT,
  );

  it(
    '自检里每种情形都走到了的那一批固定样本，也逐个决策点比一遍：少见的情形（没房可做时休息、补货，各只有几个决策点）每次运行都比到',
    () => {
      for (const input of fc.sample(shiftArb, { numRuns: SAMPLES, seed: SAMPLE_SEED })) expectMatchesReference(input);
    },
    TIMEOUT,
  );
});

describe('性质：数值从 params 读', () => {
  it('RULEBOOK_PARAMS 里手写规则直接读的每项数值都和三档不同（上面几条性质都在 RULEBOOK_PARAMS 下跑过），它自己的两个数也在约定的范围里', () => {
    const odd = numbersUsedByRulebook(RULEBOOK_PARAMS);
    // 列出的项不能是空的，否则下面的比较等于没查。
    expect(Object.keys(odd).length).toBeGreaterThan(20);
    for (const tier of TIERS) {
      const base = numbersUsedByRulebook(PARAMS[tier]);
      expect(Object.keys(base)).toEqual(Object.keys(odd));
      for (const [name, value] of Object.entries(odd)) expect(value, `${tier} 档的 ${name}`).not.toBe(base[name]);
    }
    expect(RULEBOOK_PARAMS.rulebook.callNews).toBeGreaterThan(0);
    expect(RULEBOOK_PARAMS.rulebook.maxRisk).toBeGreaterThanOrEqual(0);
    expect(RULEBOOK_PARAMS.rulebook.maxRisk).toBeLessThanOrEqual(1);
  });
});

/** 契约要求随机可达的状态里一定要有的几种局面。 */
const HARD_STATES: readonly [string, (world: World, state: State) => boolean][] = [
  [
    '14:30 以后还没休息',
    (world, state) =>
      !state.breakTaken && state.minute >= world.params.shift.breakLatest && state.minute < world.params.shift.hardStop,
  ],
  ['17:00 以后', (world, state) => state.minute >= world.params.shift.hardStop],
  ['布草为 0', (_world, state) => state.cart === 0],
  ['人不在服务间那一层', (world, state) => state.place.floor !== world.params.layout.servicePoint.floor],
];

/**
 * 对照规则的每一种情形，自检要求都走到。三档的贵宾时限各不相同、阶段 0 没有催房，"时限一样早的有几间"走不到，
 * 由单元测试查；"期望的新消息和 callNews 只差浮点误差"只是兜底，不要求走到。
 */
const ALL_CASES: readonly string[] = [
  '17:00 起收工还车',
  '14:30 起还没休息，只能休息',
  '期望的新消息够多，先打电话',
  '延迟退房房挂断时已经退了',
  '延迟退房房挂断时还没退',
  '退房房还没打过电话，不加条件',
  '退房房按上一通电话的挂断时刻加条件',
  '请勿打扰房今天不会摘牌了',
  '请勿打扰房还没确认过，不加条件',
  '请勿打扰房按最近一次确认仍挂牌的时刻加条件',
  '有房可做，期望不到 callNews，不打电话',
  '已经到了的时限不算',
  '有时限的房间先做，不看远近和风险',
  '挑时限最早的',
  '风险都高，在全部能做的房间里挑最近的',
  '跳过风险高的房间，在风险不高的里挑最近的',
  '风险都不高，挑最近的',
  '一样近的有几间，取排在前面的',
  '人在服务间，补货能少补一次，先补货',
  '人在服务间，补货省不下一趟',
  '去打扫',
  '布草不够，先补货',
  '布草不够又来不及补货的房间不算',
  '没房可做，打电话',
  '没房可做，不打电话：刚打过电话',
  '没房可做，不打电话：来不及打电话',
  '没房可做，不打电话：期望问不出新消息',
  '没房可做，休息',
  '没房可做，补货能少补一次，补货',
  '没房可做，收工',
  '没房可做，等待',
];

/**
 * 作弊的手写规则：照手写规则做，只是从闭包里拿到真实世界，去续住房和请勿打扰房之前看一眼客人真实的出门时刻，
 * 客人还在就先等。
 */
function peekingAtGuests(world: World): Policy {
  return (view, params) => {
    const action = rulebook(view, params);
    if (action.type !== 'service') return action;
    const room = world.rooms.find((candidate) => candidate.id === action.room);
    if (room === undefined || room.kind === 'departure') return action;
    if (view.minute + walkMinutes(view.place, room.place, params) >= room.availableFrom) return action;
    // 手写规则选了打扫，说明不在 17:00 以后、也不在必须休息的时候，这时总能等待。
    return legalActionsForView(view, params).find((candidate) => candidate.type === 'wait') ?? action;
  };
}

/** 作弊的手写规则：照手写规则做，只是从闭包里拿到种子，种子的长度是奇数时，开工第一步先等 1 分钟。 */
function peekingAtSeed(world: World): Policy {
  return (view, params) =>
    view.log.length === 0 && world.seed.length % 2 === 1 ? { type: 'wait', minutes: 1 } : rulebook(view, params);
}

describe('自检', () => {
  it('三档和 RULEBOOK_PARAMS 各自的随机轨迹里，都有 14:30 以后还没休息、17:00 以后（班次还没结束）、布草为 0、人不在服务间那一层的决策点', () => {
    const counts = new Map<string, number>();
    for (const input of fc.sample(shiftArb, { numRuns: SAMPLES, seed: SAMPLE_SEED })) {
      const world = generateWithoutEvents(input.seed, PARAM_SETS[input.set]);
      for (const state of decisionStates(playShift(world, input.picks))) {
        for (const [name, holds] of HARD_STATES) {
          const key = `${input.set}：${name}`;
          if (holds(world, state)) counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
    const missing = SET_NAMES.flatMap((set) => HARD_STATES.map(([name]) => `${set}：${name}`)).filter(
      (key) => (counts.get(key) ?? 0) === 0,
    );
    expect(missing, JSON.stringify(Object.fromEntries(counts))).toEqual([]);
  });

  it('对照规则的每一种情形，在两种轨迹的决策点里都走到了；打和不打两种都认的局面不到百分之一，对照没有因此变松', () => {
    const counts = new Map<string, number>();
    let points = 0;
    let ties = 0;
    for (const input of fc.sample(shiftArb, { numRuns: SAMPLES, seed: SAMPLE_SEED })) {
      const { world, random, takeOver } = shiftOf(input);
      for (const state of decisionStates(random, takeOver)) {
        const expected = expectedChoice(world, state);
        points += 1;
        if (expected.alternative !== null) ties += 1;
        for (const name of expected.cases) counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
    const missing = ALL_CASES.filter((name) => (counts.get(name) ?? 0) === 0);
    expect(missing, JSON.stringify(Object.fromEntries(counts))).toEqual([]);
    expect(ties, `${points} 个决策点`).toBeLessThan(points / 100);
  });

  it('从闭包里看客人出门时刻或种子的作弊策略，在世界 B 上走出和 A 不同的动作，不泄露性质抓得到（用 policyChooser 和 runShift 驱动都一样）；老实的手写规则一局也不会', () => {
    // 整班都由策略做（看种子的作弊策略只在开工第一步作弊），世界 B 的构造和不泄露性质相同。
    const samples = fc.sample(fc.tuple(fc.constantFrom(...SET_NAMES), seedArb, noiseArb), {
      numRuns: 50,
      seed: SAMPLE_SEED,
    });
    /** 让策略从开工起做完一班的两种驱动方式，返回动作序列和结束时的状态。 */
    const drivers: readonly [string, (world: World, policy: Policy) => { actions: readonly Action[]; final: State }][] = [
      [
        'policyChooser',
        (world, policy) => {
          const trace = playShift(world, [0], Number.POSITIVE_INFINITY, policyChooser(policy));
          return { actions: trace.actions, final: lastOf(trace.states) };
        },
      ],
      ['runShift', (world, policy) => runShift(world, { kind: 'view', policy })],
    ];
    for (const [name, drive] of drivers) {
      const diverging = (policyFor: (world: World) => Policy): number =>
        samples.filter(([set, seed, noise]) => {
          const world = generateWithoutEvents(seed, PARAM_SETS[set]);
          const a = drive(world, policyFor(world));
          const other = hideDifferently(world, a.final, noise);
          const b = drive(other, policyFor(other));
          return JSON.stringify(b.actions) !== JSON.stringify(a.actions);
        }).length;
      expect(diverging(() => rulebook), name).toBe(0);
      expect(diverging(peekingAtGuests), name).toBeGreaterThan(0);
      // B 的种子比 A 多 7 个字符，长度的奇偶一定不同：每一局都在第一步分叉。
      expect(diverging(peekingAtSeed), name).toBe(samples.length);
    }
  });
});
