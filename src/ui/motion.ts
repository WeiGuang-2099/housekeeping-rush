/**
 * 动效的时间表和关键帧（docs/DESIGN.md 美术方向的"动效"，关口以后的第 4 批，2026-12-15）：确认一个动作以后，主界面把
 * 这一步从开始补画到结束的几段动画。这里只排时间、算关键帧，纯函数；放动画的是 animate.ts（浏览器这一侧的胶水），
 * 什么时候放由 ShiftScreen.tsx 定（stepAfter：日志正好多了一条，也就是刚确认了一个动作）。
 *
 * 1. 只读 View 和 params，只看最后一条日志（rooms.ts 开头第 6、7 条的口径），不读 World、State 和语言包：放哪几段、
 *    什么时刻都由 View 推出，和界面的别处一样不多知道什么。画出来的界面已经是这一步结束时的样子（班次的状态在确认那一刻
 *    就变了），动画只是从开始补画到结束：关键帧的最后一帧就是画出来的样子，或者只给开头一帧（offset 为 0），由浏览器接到
 *    画出来的样子（Web Animations 的隐含关键帧）。所以动画随时可以跳到结束，跳过去就是画出来的样子。
 * 2. 时间表（毫秒，从确认那一刻算起）：先走路，walkMs；到门口的时刻 arrive 就是 walkMs；再做这个动作自己的事（打扫、敲门、
 *    电话、补货、休息、等待、回应），workMs；做完 end = arrive + workMs。两段都按游戏里的分钟折算，夹在上下限之间：走路按
 *    WALK_MS_PER_MINUTE，夹在 [WALK_MIN_MS, WALK_MAX_MS]，不走路是 0；自己的事按 WORK_MS_PER_MINUTE，夹在
 *    [WORK_MIN_MS, WORK_MAX_MS]，没有自己的分钟的是 0（到了门口没进去的布草不够、来不及敲门，0 分钟的回应）。
 *    路上被叫住加送毛巾（事件，第 8 条）停下的分钟数算在走路那一段里（日志的 walk 不含它，从这一步的事件记录里取），
 *    按走路的比例折算。这一步里的一个游戏时刻在时间表里是第几毫秒（msAt）：走路那一段按走路的比例，自己的事那一段按
 *    自己的比例。一步最长 WALK_MAX_MS + WORK_MAX_MS。收工还车那一步算得出来，但不放：确认收工就换到结算页（shift.ts），
 *    主界面已经卸掉了；从结算页回到班次也不放（ShiftScreen.tsx）。
 * 3. 圆点（.fp-you）沿 walkPath 逐个门位走（和轨迹图 route.ts 一个走法，跨层经过两层的电梯厅），到每个门位的时刻按它的
 *    分钟比例摊在 walkMs 里，匀速；加送毛巾的那个门位圆点停下，停的长短照走路的比例算（这个门位在时间表里出现两次，到达和
 *    离开），后面的门位都晚这么多。关键帧是相对终点（View 的 place，画出来的位置）的位移，SVG 里 1px 就是一个用户单位。
 *    路一步也没走的（就在那个门口）没有这一段，被叫住时圆点本来就不动。
 * 4. 时间轴的指针（.tl-now 的竖线和 .tl-now-dot 的圆点）从这一步开始的时刻滑到做完的时刻，到门口的时刻落在 arrive，
 *    和圆点同步，匀速；位置是轴上的百分比，和 Timeline.tsx 画的一样（timelineModel 的轴的右端，percentOf）。加送毛巾时圆点
 *    停在门口，指针照样按同一个比例走：停下的那几分钟也是班次里的时间，指针停住的话，后面就得一下跳过这几分钟，和圆点、
 *    钟点都对不上；圆点不动、指针在走，看着就是在门口耽误了。大字的钟点（.bb-now）写的是做完的时刻，指针滑的时候藏着，滑到
 *    头再淡入（LINE_MS）。余量变了的（bar，ShiftScreen.tsx 把这一步以前和以后的 busBar 都交进来）：时间轴上那一段从原来的
 *    位置，在 end 起 GAP_MS 里挪到新的位置；大字和刚才变了几分钟在 end 由大到小落下来（POP）；把握变了的，小字在 end 淡入。
 *    没变的不动。这一步是休息时，休息那一段（.tl-break）从 arrive 起跟着指针从左往右画出来（起点是到达服务间的时刻，含加送
 *    毛巾停下的分钟，同 timelineModel 的 arrivalOf）。
 * 5. 方块填色：这一步打扫做完的那一间（结果是 cleaned；做到一半停下的没做完，不填：17:00 截断的，客人回来请你稍后再来的），
 *    方块的底色从 arrive 填到打扫做完的那一刻 done（fill-opacity 从 0 到 1），状态图标在 done 出现。做完以后报修（第 8 条）
 *    的，done 早于 end，指针接着滑报修的分钟；没报修的 done 就是 end。
 * 6. 动作栏里上一个动作的结果（rooms.ts 的 resultKinds，动作栏画成 data-result），每一句在它那件事发生的时刻出现：
 *    - 开门看到在 arrive，从左往右露出来，像门打开（开门揭晓，REVEAL_MS）；回来接着做的那一步没有开门看到，不重放；
 *    - 到了门口没进去（听到淋浴声、布草不够、来不及敲门）在 arrive，圆点走到门口时；
 *    - 在门口看到的摘牌，在圆点走到最后一个看到的门口时（sightings：路过的门口按圆点经过它的时刻；停在终点那个门口的，
 *      和不走路的一样按 end，停留的那一段里什么时候摘的，View 不知道）；
 *    - 加送毛巾在圆点停下时，客人回来说请继续在他回来的那一分钟（msAt）；
 *    - 别的（敲门被拒、电话、补货、休息、回应以后的那一句、接着做、客人回来请你稍后再来（指针滑到他回来的那一分钟，就是
 *      这一步的结束）、报修、前台催房、贵宾、做完最后一间）在 end；
 *    开门看到以外都是淡入（LINE_MS）。开门的房间没有描述时动作栏不写开门看到，那一段找不到元素，不放（animate.ts）。
 * 7. 强调一下（docs/DESIGN.md 的"爽感"）：只在决定本身做对了的那一刻，按这一步的事实判断，不按次数：
 *    - 贵宾房赶在时限前做完（justVipInTime）：那一间的方块、时间轴上那面贵宾旗和那一句，在 end；
 *    - 打电话问出了新消息（justCalled 报了房间）：报了的那几间和那一句，在 end；什么都没报的不算；
 *    - 在门口看到摘牌（justNoticed）：每一间在圆点走到它的门口时（同第 6 条），那一句和它出现的时刻一样；
 *    - 做完最后一间能做的房间（justDoneAll）：做完的方块从最后一间起由近到远各闪一下（按方块中心的距离摊开，最远的
 *      晚 RIPPLE_MS），和那一句，在 end。
 *    方块是描边换成强调色、加粗，旗和那一句垫一层浅的强调色，都在 MARK_MS 里退回画出来的样子。同一间房该闪两下的
 *    （贵宾房正好是最后一间）只闪先到的那一下。事件（第 8 条）都不强调：它们是发生在你身上的，不是你做对的。
 * 8. 事件（docs/DESIGN.md 的"事件"，2026-12-19 事件的界面第 4 条），时刻都从这一步的事件记录和 View 推，不多知道什么：
 *    加送毛巾停下（第 2、3 条）；客人回来请你稍后再来，指针滑到他回来的那一分钟（这一步就结束在那一分钟），方块不填；
 *    报修，方块填到打扫做完，指针接着滑报修的分钟；催房那一句在这一步做完时（玩家这时才看到）；回应不走路，指针滑过回应的
 *    分钟，0 分钟的不动。这一步弹出了要回应的事件（View 的 prompts 不空、班次没结束），动作栏里那一块（.ab-prompt）在 end
 *    淡入：这一步放完了才轮到它。减少动态效果时什么都不放，它马上就在。
 * 9. 不抛错：动画只是画面，算不出来也不能拖垮班次。日志和 walkPath 对不上（规则里总是对得上，route.ts 开头第 4 条）时按
 *    walkPath 的分钟摊；加送毛巾的门位不在路上时当没停；看到摘牌的房间的门口不在路上时按 end。别的意外（比如 View 的位置
 *    不在平面图上，placePoint 抛错）由 motionTracks 接住，这一步不放；motionPlan 照样抛出来，测试看得见。
 * 10. 下面的毫秒数和描边的宽度是画面的节奏和样子，不是玩法数值，所以不放 params（同 floorGeometry.ts 开头第 5 条）。
 */

import {
  recall,
  walkPath,
  type LogEntry,
  type Minute,
  type Params,
  type Place,
  type RoomId,
  type View,
  type WalkStep,
} from '../engine';
import type { BusBar } from './bus';
import { floorGeometry, placePoint, type FloorGeometry, type Point } from './floorGeometry';
import { justCalled, justDoneAll, justEvent, justNoticed, justVipInTime, resultKinds, type ResultKind } from './rooms';
import { arrivalOf, gapOf, percentOf, timelineModel, type Gap } from './timelineModel';

/** 走路：一分钟折多少毫秒，一步走路至少、至多多少毫秒（文件开头第 2 条）。 */
export const WALK_MS_PER_MINUTE = 40;
export const WALK_MIN_MS = 120;
export const WALK_MAX_MS = 360;
/** 动作自己的事：一分钟折多少毫秒，至少、至多多少毫秒。 */
export const WORK_MS_PER_MINUTE = 6;
export const WORK_MIN_MS = 120;
export const WORK_MAX_MS = 240;
/** 开门看到那一句从左往右露出来要多久。 */
export const REVEAL_MS = 200;
/** 别的结果句淡入、做完的方块的状态图标出现要多久。 */
export const LINE_MS = 120;
/** 余量那一段挪到新的位置、大字落下来要多久。 */
export const GAP_MS = 320;
export const POP_MS = 180;
/** 强调一下退回画出来的样子要多久。 */
export const MARK_MS = 520;
/** 做完最后一间时，离最后一间最远的方块比它晚多久闪。 */
export const RIPPLE_MS = 360;
/** 强调一下时方块描边的宽度（SVG 用户单位）。 */
export const RING_WIDTH = 4;

/** 一间房在某个时刻（毫秒）的事：方块闪一下、贵宾旗闪一下。 */
export interface RoomMoment {
  readonly room: RoomId;
  readonly at: number;
}

/** 动作栏里的一句结果在什么时刻出现，要不要强调一下。 */
export interface LineMoment {
  readonly kind: ResultKind;
  readonly at: number;
  readonly mark: boolean;
}

/** 赶车的那一条在这一步以前和以后的样子（bus.ts 的 busBar）；没有的为 null。 */
export interface BarMove {
  readonly from: BusBar | null;
  readonly to: BusBar | null;
}

/** 赶车的那一条在这一步里变了什么：余量那一段原来的位置（没挪、违规了为 null），大字、小字变没变。 */
export interface BarMoment {
  readonly gap: Gap | null;
  readonly slack: boolean;
  readonly odds: boolean;
}

/** 圆点经过的一个点（平面图的坐标）和到那里的时刻。 */
export interface WalkPoint {
  readonly point: Point;
  readonly at: number;
}

/** 这一步的动画排成的时间表，含义见文件开头。时刻都是毫秒，从确认那一刻算起。 */
export interface MotionPlan {
  /** 到门口的时刻：走完路，开门、敲门、打扫从这里开始。不走路是 0。 */
  readonly arrive: number;
  /** 这一步做完的时刻：指针滑到头，方块填满。 */
  readonly end: number;
  /** 圆点经过的点，从起点到终点，最后一个就是 here；不走路为空。 */
  readonly walk: readonly WalkPoint[];
  /** 终点：View 的 place，画出来的圆点在这里。 */
  readonly here: Point;
  /** 指针在轴上的百分比：开始、到门口、做完（就是画出来的位置）。 */
  readonly clock: { readonly from: number; readonly arrive: number; readonly to: number };
  /** 赶车的那一条变了什么，在 end 换成新的。 */
  readonly bar: BarMoment;
  /** 这一步是不是休息：休息那一段跟着指针画出来。 */
  readonly rest: boolean;
  /** 这一步打扫做完的那一间（方块填色）；没有为 null。 */
  readonly filled: RoomId | null;
  /** 打扫做完的时刻：方块填到这里，状态图标在这里出现（第 5 条）；没有打扫做完时同 end。 */
  readonly done: number;
  /** 这一步弹出了要回应的事件：动作栏里那一块在 end 淡入（第 8 条）。 */
  readonly prompt: boolean;
  /** 动作栏的结果，按 resultKinds 的先后。 */
  readonly lines: readonly LineMoment[];
  /** 强调一下的方块，每间至多一次，按时刻的先后（一样早的按 view.rooms 的顺序）。 */
  readonly rings: readonly RoomMoment[];
  /** 强调一下的贵宾旗。 */
  readonly flags: readonly RoomMoment[];
}

/** 一帧关键帧：Web Animations 的写法，属性名用驼峰，offset 是 0 到 1。 */
export type Frame = Readonly<Record<string, string | number>>;

/** 一段动画：落在哪些元素上（主界面里的 CSS 选择器）、关键帧和时间。 */
export interface Track {
  readonly target: string;
  readonly keyframes: readonly Frame[];
  readonly delay: number;
  readonly duration: number;
  readonly easing: string;
  /** 'backwards'：延迟的那一段就停在第一帧（还没发生的事先藏着）；'none'：延迟的时候照画出来的样子。不用 'forwards'。 */
  readonly fill: 'none' | 'backwards';
}

/**
 * 上次看到的最后一条日志是 seen（没有日志为 null）时，这一刻的 View 是不是正好多了一条：是就给那一条，不是给 null。
 * 日志条目和 State 共用对象（observe 只复制数组），apply 只在后面追加一条，所以按对象比：确认一个动作以后，倒数第二条就是
 * seen。选预览、取消、回到班次再看都不添日志；前进后退换到另一班时日志从头来，倒数第二条对不上，也不放。
 */
export function stepAfter(view: View, seen: LogEntry | null): LogEntry | null {
  const count = view.log.length;
  const entry = view.log[count - 1];
  if (entry === undefined || entry === seen) return null;
  return (view.log[count - 2] ?? null) === seen ? entry : null;
}

/** 什么都没变。 */
const STILL: BarMoment = { gap: null, slack: false, odds: false };

/** 赶车的那一条变了什么（文件开头第 4 条）。axisEnd 是轴的右端。 */
function barMoment({ from, to }: BarMove, axisEnd: Minute): BarMoment {
  if (from === null || to === null) return STILL;
  const drawn = from.today !== 'void' && to.today !== 'void';
  const moved = from.earliest.at !== to.earliest.at || from.bus !== to.bus;
  return {
    gap: drawn && moved ? gapOf(from.earliest.at, from.bus, axisEnd) : null,
    slack: moved,
    odds: from.tenths !== to.tenths || from.bus !== to.bus || from.today !== to.today,
  };
}

/** 这一步的时间表（文件开头第 2 到 8 条）；还没有日志时为 null。 */
export function motionPlan(view: View, params: Params, line: Minute, move: BarMove = NOTHING): MotionPlan | null {
  const entry = view.log[view.log.length - 1];
  if (entry === undefined) return null;
  const geometry = floorGeometry(params);
  const path = walkPath(entry.from, entry.to, params);
  const pathMinutes = path[path.length - 1]?.offset ?? 0;
  const stop = towelStop(entry, path);
  // 走路那一段：走路的分钟加上加送毛巾停下的分钟（文件开头第 2 条）。
  const walkingMinutes = pathMinutes + (stop?.minutes ?? 0);
  const arrive = walkingMinutes === 0 ? 0 : clamp(walkingMinutes * WALK_MS_PER_MINUTE, WALK_MIN_MS, WALK_MAX_MS);
  // 走路那一段里第几分钟是第几毫秒（先乘后除：走到头正好是 arrive）。
  const walkMs = (minutes: number): number => (walkingMinutes === 0 ? 0 : (arrive * minutes) / walkingMinutes);
  const arrival = arrivalOf(entry);
  const own = entry.end - arrival;
  const end = arrive + (own <= 0 ? 0 : clamp(own * WORK_MS_PER_MINUTE, WORK_MIN_MS, WORK_MAX_MS));
  const msAt = (minute: Minute): number => {
    if (minute <= arrival) return clamp(walkMs(minute - entry.start), 0, arrive);
    return own <= 0 ? end : clamp(arrive + ((minute - arrival) * (end - arrive)) / own, arrive, end);
  };
  // 到每个门位的时刻：停下的那个门位以后的都晚停下的分钟（文件开头第 3 条）。
  const reached = path.map((step, index) => walkMs(step.offset + (stop !== null && index > stop.index ? stop.minutes : 0)));
  const here = placePoint(geometry, view.place);
  const walk =
    pathMinutes === 0
      ? []
      : path.flatMap((step, index): WalkPoint[] => {
          const point = placePoint(geometry, step.place);
          const at = reached[index] ?? 0;
          return stop?.index === index ? [{ point, at }, { point, at: walkMs(step.offset + stop.minutes) }] : [{ point, at }];
        });
  const axisEnd = timelineModel(view, params, line).end;
  const memory = recall(view, params);
  const seen = sightings(view, entry, { path, minutes: pathMinutes, reached }, end);
  const noticedAt = Math.max(0, ...seen.map((moment) => moment.at));
  const called = justCalled(view);
  const news = called === null ? [] : [...called.departed, ...called.lifted];
  const vip = justVipInTime(view);
  const all = justDoneAll(view, params, memory);
  const filled = entry.outcome.type === 'cleaned' ? entry.outcome.room : null;
  const doneAt = filled === null ? null : (view.rooms.find((room) => room.id === filled)?.doneAt ?? null);
  const stays = justEvent(view, 'guestReturns');
  const towels = justEvent(view, 'extraTowels');

  const lineAt = (kind: ResultKind): number => {
    switch (kind) {
      case 'opened':
      case 'shower':
      case 'linenShort':
      case 'tooLate':
        return arrive;
      case 'noticed':
        return noticedAt;
      case 'towels':
        return towels === undefined ? end : msAt(towels.at);
      case 'guestStays':
        return stays === undefined ? end : msAt(stays.at);
      default:
        return end;
    }
  };
  const lines = resultKinds(view, params, memory).map(
    (kind): LineMoment => ({
      kind,
      at: lineAt(kind),
      // 回应完以后再写的"都做完了"不闪：做完最后一间的那一步已经闪过（rooms.ts 的 justDoneAll）。
      mark: kind === 'vipInTime' || (kind === 'doneAll' && filled !== null) || kind === 'noticed' || (kind === 'called' && news.length > 0),
    }),
  );
  const rings: RoomMoment[] = [
    ...(vip === null ? [] : [{ room: vip.room, at: end }]),
    ...news.map((room) => ({ room, at: end })),
    ...seen,
    ...(all === null || filled === null ? [] : ripple(view, geometry, filled, end)),
  ];
  return {
    arrive,
    end,
    walk,
    here,
    clock: {
      from: percentOf(entry.start, axisEnd),
      arrive: percentOf(arrival, axisEnd),
      to: percentOf(view.minute, axisEnd),
    },
    bar: barMoment(move, axisEnd),
    rest: entry.outcome.type === 'breakTaken',
    filled,
    done: doneAt === null ? end : msAt(doneAt),
    prompt: view.ended === null && view.prompts.length > 0,
    lines,
    rings: earliestPerRoom(rings, view),
    flags: vip === null ? [] : [{ room: vip.room, at: end }],
  };
}

/** 加送毛巾在路上哪个门位停下：walkPath 里的下标和停了几分钟。这一步没被叫住、或者那个门位不在路上时为 null。 */
interface TowelStop {
  readonly index: number;
  readonly minutes: Minute;
}

/** 这一步在路上被叫住加送毛巾的那一站（文件开头第 3 条）：记录里的门位和到达的时刻都对得上的那一步，对不上就按门位找。 */
function towelStop(entry: LogEntry, path: readonly WalkStep[]): TowelStop | null {
  const record = entry.events.find((candidate) => candidate.type === 'extraTowels');
  if (record?.type !== 'extraTowels') return null;
  const onPlace = (step: WalkStep): boolean => samePlace(step.place, record.place);
  const exact = path.findIndex((step) => onPlace(step) && entry.start + step.offset === record.at);
  const index = exact >= 0 ? exact : path.findIndex(onPlace);
  return index < 0 ? null : { index, minutes: record.minutes };
}

/**
 * 这一步的全部动画（文件开头）；还没有日志时是空的。算的时候出了意外也是空的（文件开头第 9 条）：主界面在 layout effect 里
 * 调它，抛出去会把整个主界面卸掉。
 */
export function motionTracks(view: View, params: Params, line: Minute, move: BarMove = NOTHING): Track[] {
  return tracksFor(view, params, line, move, (plan) => plan);
}

/**
 * 定成败的那扇门慢慢开时（door.ts），这一步的动效分成两段放。前一段：圆点和指针走到门口，别的都不动。page 是到了门口那一刻
 * 的 View（door.ts 的 atDoor），画出来的就是它，指针的位置按它的轴算。
 */
export function toDoorTracks(view: View, page: View, params: Params, line: Minute): Track[] {
  return tracksFor(view, params, line, NOTHING, (plan) => {
    const axisEnd = timelineModel(page, params, line).end;
    const here = percentOf(page.minute, axisEnd);
    const from = percentOf(view.log[view.log.length - 1]?.start ?? page.minute, axisEnd);
    return {
      ...plan,
      end: plan.arrive,
      done: plan.arrive,
      clock: { from, arrive: here, to: here },
      rest: false,
      filled: null,
      prompt: false,
      lines: [],
      rings: [],
      flags: [],
    };
  });
}

/** 后一段：门开完以后，指针从到门口的时刻接着滑，方块填色，结果一句句出来。走路那一段已经放过，时刻都从到门口算起。 */
export function afterDoorTracks(view: View, params: Params, line: Minute, move: BarMove = NOTHING): Track[] {
  return tracksFor(view, params, line, move, (plan) => {
    const since = <T extends { readonly at: number }>(moment: T): T => ({ ...moment, at: Math.max(0, moment.at - plan.arrive) });
    return {
      ...plan,
      arrive: 0,
      end: plan.end - plan.arrive,
      done: plan.done - plan.arrive,
      walk: [],
      clock: { ...plan.clock, from: plan.clock.arrive },
      lines: plan.lines.map(since),
      rings: plan.rings.map(since),
      flags: plan.flags.map(since),
    };
  });
}

/** 时间表照 part 改过以后画成动画；没有日志、算的时候出了意外都是空的。 */
function tracksFor(
  view: View,
  params: Params,
  line: Minute,
  move: BarMove,
  part: (plan: MotionPlan) => MotionPlan,
): Track[] {
  try {
    const plan = motionPlan(view, params, line, move);
    return plan === null ? [] : tracksOf(part(plan));
  } catch {
    return [];
  }
}

/** 时间表画成一段一段的动画，按圆点、指针、赶车的那一条、休息那一段、方块填色、结果句、要回应的事件、强调一下的先后。 */
export function tracksOf(plan: MotionPlan): Track[] {
  const tracks: Track[] = [];
  if (plan.walk.length > 1 && plan.arrive > 0) {
    const steps = plan.walk.map(({ point, at }) => ({
      offset: at / plan.arrive,
      transform: `translate(${point.x - plan.here.x}px, ${point.y - plan.here.y}px)`,
    }));
    tracks.push(track(YOU, steps, 0, plan.arrive, 'linear', 'none'));
  }
  if (plan.end > 0) {
    const frames: Frame[] = [{ offset: 0, left: `${plan.clock.from}%` }];
    if (plan.arrive > 0 && plan.arrive < plan.end) {
      frames.push({ offset: plan.arrive / plan.end, left: `${plan.clock.arrive}%` });
    }
    frames.push({ offset: 1, left: `${plan.clock.to}%` });
    tracks.push(
      track(NOW, frames, 0, plan.end, 'linear', 'none'),
      track(CLOCK, APPEAR, plan.end, LINE_MS, 'ease-out', 'backwards'),
    );
  }
  if (plan.bar.gap !== null) {
    const { left, width, early } = plan.bar.gap;
    tracks.push(
      track(GAP, [{ offset: 0, left: `${left}%`, width: `${width}%` }], plan.end, GAP_MS, 'ease-in-out', 'backwards'),
      track(EARLY, [{ offset: 0, left: `${early}%` }], plan.end, GAP_MS, 'ease-in-out', 'backwards'),
    );
  }
  if (plan.bar.slack) tracks.push(track(SLACK, POP, plan.end, POP_MS, 'ease-in', 'backwards'));
  if (plan.bar.odds) tracks.push(track(ODDS, APPEAR, plan.end, LINE_MS, 'ease-out', 'backwards'));
  const work = plan.end - plan.arrive;
  if (plan.rest && work > 0) tracks.push(track(REST, WIPE, plan.arrive, work, 'linear', 'backwards'));
  // 方块填到打扫做完（文件开头第 5 条）：做完以后报修的，指针接着走，方块已经填满。
  const cleaning = plan.done - plan.arrive;
  if (plan.filled !== null && cleaning > 0) {
    tracks.push(
      track(roomRect(plan.filled), FILL, plan.arrive, cleaning, 'ease-in', 'backwards'),
      track(`${roomTarget(plan.filled)} > .fp-room-icon`, APPEAR, plan.done, LINE_MS, 'ease-out', 'backwards'),
    );
  }
  for (const line of plan.lines) {
    const target = lineTarget(line.kind);
    tracks.push(
      line.kind === 'opened'
        ? track(target, WIPE, line.at, REVEAL_MS, 'ease-out', 'backwards')
        : track(target, APPEAR, line.at, LINE_MS, 'ease-out', 'backwards'),
    );
    if (line.mark) tracks.push(mark(target, HIGHLIGHT, line.at));
  }
  if (plan.prompt) tracks.push(track(PROMPT, APPEAR, plan.end, LINE_MS, 'ease-out', 'backwards'));
  for (const ring of plan.rings) tracks.push(mark(roomRect(ring.room), RING, ring.at));
  for (const flag of plan.flags) tracks.push(mark(`.tl-flag[data-kind="vip"][data-room="${flag.room}"]`, FLAG, flag.at));
  return tracks;
}

/** 没有交进来赶车的那一条。 */
const NOTHING: BarMove = { from: null, to: null };

/**
 * 圆点（FloorPlan.tsx 的 g.fp-you）、时间轴的指针（Timeline.tsx 的竖线和圆点），赶车那一条的钟点、大字和刚才变了几分钟、
 * 小字（BusBar.tsx），时间轴上余量那一段和"最早"那根线，休息那一段，动作栏里要回应的事件那一块（ActionBar.tsx 的
 * div.ab-prompt）。
 */
const YOU = '.fp-you';
const NOW = '.tl-now, .tl-now-dot';
const CLOCK = '.bb-now';
const SLACK = '.bb-big > b, .bb-change';
const ODDS = '.bb-odds';
const GAP = '.tl-gap';
const EARLY = '.tl-early';
const REST = '.tl-break';
const PROMPT = '.ab-prompt';

/** 从左往右露出来：开门看到那一句、休息那一段。 */
const WIPE: readonly Frame[] = [{ clipPath: 'inset(0% 100% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)' }];
/** 淡入：别的结果句、做完的方块的状态图标。 */
const APPEAR: readonly Frame[] = [{ opacity: 0 }, { opacity: 1 }];
/** 由大到小落下来：余量的大字。 */
const POP: readonly Frame[] = [
  { opacity: 0, transform: 'scale(1.7)' },
  { opacity: 1, transform: 'scale(1)' },
];
/** 方块填色：底色从无到有。 */
const FILL: readonly Frame[] = [{ fillOpacity: 0 }, { fillOpacity: 1 }];
/** 强调一下：只给开头一帧，浏览器接到画出来的样子（文件开头第 1 条）。 */
const RING: readonly Frame[] = [{ offset: 0, stroke: 'var(--accent)', strokeWidth: `${RING_WIDTH}px` }];
const HIGHLIGHT: readonly Frame[] = [
  { offset: 0, backgroundColor: 'var(--accent-soft)', boxShadow: '0 0 0 4px var(--accent-soft)' },
];
const FLAG: readonly Frame[] = [{ offset: 0, color: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }];

function track(
  target: string,
  keyframes: readonly Frame[],
  delay: number,
  duration: number,
  easing: string,
  fill: Track['fill'],
): Track {
  return { target, keyframes, delay, duration, easing, fill };
}

/** 强调一下：在 at 起，MARK_MS 里退回画出来的样子；延迟的时候照画出来的样子（还没到那一刻）。 */
function mark(target: string, keyframes: readonly Frame[], at: number): Track {
  return track(target, keyframes, at, MARK_MS, 'ease-out', 'none');
}

/** 平面图上一间房的方块（FloorPlan.tsx 的 g.fp-room，带 data-room）。 */
function roomTarget(room: RoomId): string {
  return `.fp-room[data-room="${room}"]`;
}

/** 方块的底和描边：g.fp-room 下面的 rect（只有一个）。 */
function roomRect(room: RoomId): string {
  return `${roomTarget(room)} > rect`;
}

/** 动作栏里的一句结果（ActionBar.tsx 的 p.ab-result，带 data-result）。 */
function lineTarget(kind: ResultKind): string {
  return `.ab-result[data-result="${kind}"]`;
}

/** 圆点这一步走的路：walkPath 的门位，走完一共几分钟（不含加送毛巾停下的），和到每个门位的时刻（毫秒，含停下的）。 */
interface Walked {
  readonly path: readonly WalkStep[];
  readonly minutes: number;
  readonly reached: readonly number[];
}

/**
 * 这一步在门口看到摘牌的房间，各在什么时刻（文件开头第 6 条）：门口在路上、又不是终点的，按圆点到它的时刻（加送毛巾停下的
 * 那个门位，是到达的时刻：先看到，再被叫住）；是终点的（含不走路的）和不在路上的，按 end。按 justNoticed 的顺序。
 */
function sightings(view: View, entry: LogEntry, walked: Walked, end: number): RoomMoment[] {
  return justNoticed(view).map((room): RoomMoment => {
    const door = view.rooms.find((candidate) => candidate.id === room)?.place;
    if (door === undefined || samePlace(door, entry.to) || walked.minutes === 0) return { room, at: end };
    const index = walked.path.findIndex((candidate) => samePlace(candidate.place, door));
    return { room, at: walked.reached[index] ?? end };
  });
}

/**
 * 做完最后一间时，做完的方块各在什么时刻闪一下（文件开头第 7 条）：按方块中心离最后一间的距离摊开，最后一间在 end，
 * 最远的在 end + RIPPLE_MS。
 */
function ripple(view: View, geometry: FloorGeometry, last: RoomId, end: number): RoomMoment[] {
  const centers = new Map(geometry.rooms.map((box) => [box.id, { x: box.x + box.width / 2, y: box.y + box.height / 2 }]));
  const origin = centers.get(last);
  if (origin === undefined) return [];
  const done = view.rooms.filter((room) => room.doneAt !== null).map((room) => room.id);
  const distance = (room: RoomId): number => {
    const center = centers.get(room);
    return center === undefined ? 0 : Math.hypot(center.x - origin.x, center.y - origin.y);
  };
  const farthest = Math.max(0, ...done.map(distance));
  return done.map((room) => ({ room, at: farthest === 0 ? end : end + (RIPPLE_MS * distance(room)) / farthest }));
}

/** 每间房只留最早的那一下，按时刻的先后，一样早的按 view.rooms 的顺序。 */
function earliestPerRoom(moments: readonly RoomMoment[], view: View): RoomMoment[] {
  const order = new Map(view.rooms.map((room, index) => [room.id, index]));
  const earliest = new Map<RoomId, number>();
  for (const { room, at } of moments) earliest.set(room, Math.min(at, earliest.get(room) ?? Infinity));
  return [...earliest]
    .map(([room, at]) => ({ room, at }))
    .sort((a, b) => a.at - b.at || (order.get(a.room) ?? 0) - (order.get(b.room) ?? 0));
}

function samePlace(a: Place, b: Place): boolean {
  return a.floor === b.floor && a.door === b.door;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
