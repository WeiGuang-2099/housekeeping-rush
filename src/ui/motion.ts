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
 *    电话、补货、休息、等待），workMs；做完 end = arrive + workMs。两段都按游戏里的分钟折算，夹在上下限之间：走路按
 *    WALK_MS_PER_MINUTE，夹在 [WALK_MIN_MS, WALK_MAX_MS]，不走路是 0；自己的事按 WORK_MS_PER_MINUTE，夹在
 *    [WORK_MIN_MS, WORK_MAX_MS]，没有自己的分钟的是 0（阶段 0、1 的规则里每个动作都至少有 1 分钟：敲门被拒 1 分钟，到门口
 *    不晚于 17:00 前 1 分钟，还车 5 分钟）。一步最长 WALK_MAX_MS + WORK_MAX_MS。收工还车那一步算得出来，但不放：确认收工
 *    就换到结算页（shift.ts），主界面已经卸掉了；从结算页回到班次也不放（ShiftScreen.tsx）。
 * 3. 圆点（.fp-you）沿 walkPath 逐个门位走（和轨迹图 route.ts 一个走法，跨层经过两层的电梯厅），到每个门位的时刻按它的
 *    分钟比例摊在 walkMs 里，匀速；关键帧是相对终点（View 的 place，画出来的位置）的位移，SVG 里 1px 就是一个用户单位。
 * 4. 时间轴的指针（.tl-now 的竖线和 .tl-now-dot 的圆点）从这一步开始的时刻滑到做完的时刻，到门口的时刻落在 arrive，
 *    和圆点同步，匀速；位置是轴上的百分比，和 Timeline.tsx 画的一样（timelineModel 的轴的右端，percentOf）。"现在几点"的
 *    标签（.tl-now-label）不跟着滑：它写的是做完的钟点，靠左、居中还是靠右也按做完的位置定（Timeline.tsx），跟着滑就是
 *    带着结束的钟点走，过了靠边的界线还会一下挪半个标签宽；所以滑的时候藏着，滑到头再淡入（LINE_MS）。这一步是休息时，
 *    休息那一段（.tl-break）从 arrive 起跟着指针从左往右画出来。
 * 5. 方块填色：这一步打扫做完的那一间（结果是 cleaned；做到 17:00 停下的没做完，不填），方块的底色从 arrive 填到 end
 *    （fill-opacity 从 0 到 1），状态图标在 end 出现。
 * 6. 动作栏里上一个动作的结果（rooms.ts 的 resultKinds，动作栏画成 data-result），每一句在它那件事发生的时刻出现：
 *    - 开门看到在 arrive，从左往右露出来，像门打开（开门揭晓，REVEAL_MS）；
 *    - 在门口看到的摘牌，在圆点走到最后一个看到的门口时（sightings：路过的门口按圆点经过它的时刻；停在终点那个门口的，
 *      和不走路的一样按 end，停留的那一段里什么时候摘的，View 不知道）；
 *    - 别的（敲门被拒、电话、补货、休息、贵宾、做完最后一间）在 end；这几种都是淡入（LINE_MS）。
 *    开门的房间没有描述时动作栏不写开门看到，那一段找不到元素，不放（animate.ts）。
 * 7. 强调一下（docs/DESIGN.md 的"爽感"）：只在决定本身做对了的那一刻，按这一步的事实判断，不按次数：
 *    - 贵宾房赶在时限前做完（justVipInTime）：那一间的方块、时间轴上那面贵宾旗和那一句，在 end；
 *    - 打电话问出了新消息（justCalled 报了房间）：报了的那几间和那一句，在 end；什么都没报的不算；
 *    - 在门口看到摘牌（justNoticed）：每一间在圆点走到它的门口时（同第 6 条），那一句和它出现的时刻一样；
 *    - 做完最后一间能做的房间（justDoneAll）：做完的方块从最后一间起由近到远各闪一下（按方块中心的距离摊开，最远的
 *      晚 RIPPLE_MS），和那一句，在 end。
 *    方块是描边换成强调色、加粗，旗和那一句垫一层浅的强调色，都在 MARK_MS 里退回画出来的样子。同一间房该闪两下的
 *    （贵宾房正好是最后一间）只闪先到的那一下。
 * 8. 不抛错：动画只是画面，算不出来也不能拖垮班次。日志和 walkPath 对不上（阶段 0、1 的规则里总是对得上，route.ts 开头
 *    第 4 条）时按 walkPath 的分钟摊；看到摘牌的房间的门口不在路上时按 end。别的意外（比如 View 的位置不在平面图上，
 *    placePoint 抛错）由 motionTracks 接住，这一步不放；motionPlan 照样抛出来，测试看得见。
 * 9. 下面的毫秒数和描边的宽度是画面的节奏和样子，不是玩法数值，所以不放 params（同 floorGeometry.ts 开头第 5 条）。
 */

import { recall, walkPath, type LogEntry, type Params, type Place, type RoomId, type View, type WalkStep } from '../engine';
import { floorGeometry, placePoint, type FloorGeometry, type Point } from './floorGeometry';
import { justCalled, justDoneAll, justNoticed, justVipInTime, resultKinds, type ResultKind } from './rooms';
import { percentOf, timelineModel } from './timelineModel';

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
  /** 这一步是不是休息：休息那一段跟着指针画出来。 */
  readonly rest: boolean;
  /** 这一步打扫做完的那一间（方块填色）；没有为 null。 */
  readonly filled: RoomId | null;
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

/** 这一步的时间表（文件开头第 2 到 7 条）；还没有日志时为 null。 */
export function motionPlan(view: View, params: Params): MotionPlan | null {
  const entry = view.log[view.log.length - 1];
  if (entry === undefined) return null;
  const geometry = floorGeometry(params);
  const path = walkPath(entry.from, entry.to, params);
  const pathMinutes = path[path.length - 1]?.offset ?? 0;
  const arrive = pathMinutes === 0 ? 0 : clamp(pathMinutes * WALK_MS_PER_MINUTE, WALK_MIN_MS, WALK_MAX_MS);
  const arrival = entry.start + entry.walk;
  const own = entry.end - arrival;
  const end = arrive + (own <= 0 ? 0 : clamp(own * WORK_MS_PER_MINUTE, WORK_MIN_MS, WORK_MAX_MS));
  const here = placePoint(geometry, view.place);
  const walk =
    pathMinutes === 0
      ? []
      : path.map((step): WalkPoint => ({ point: placePoint(geometry, step.place), at: (arrive * step.offset) / pathMinutes }));
  const axisEnd = timelineModel(view, params, null).end;
  const memory = recall(view, params);
  const seen = sightings(view, entry, { path, minutes: pathMinutes }, arrive, end);
  const noticedAt = Math.max(0, ...seen.map((moment) => moment.at));
  const called = justCalled(view);
  const news = called === null ? [] : [...called.departed, ...called.lifted];
  const vip = justVipInTime(view);
  const all = justDoneAll(view, params, memory);
  const filled = entry.outcome.type === 'cleaned' ? entry.outcome.room : null;

  const lines = resultKinds(view, params, memory).map(
    (kind): LineMoment => ({
      kind,
      at: kind === 'opened' ? arrive : kind === 'noticed' ? noticedAt : end,
      mark: kind === 'vipInTime' || kind === 'doneAll' || kind === 'noticed' || (kind === 'called' && news.length > 0),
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
    rest: entry.outcome.type === 'breakTaken',
    filled,
    lines,
    rings: earliestPerRoom(rings, view),
    flags: vip === null ? [] : [{ room: vip.room, at: end }],
  };
}

/**
 * 这一步的全部动画（文件开头）；还没有日志时是空的。算的时候出了意外也是空的（文件开头第 8 条）：主界面在 layout effect 里
 * 调它，抛出去会把整个主界面卸掉。
 */
export function motionTracks(view: View, params: Params): Track[] {
  try {
    const plan = motionPlan(view, params);
    return plan === null ? [] : tracksOf(plan);
  } catch {
    return [];
  }
}

/** 时间表画成一段一段的动画，按圆点、指针、休息那一段、方块填色、结果句、强调一下的先后。 */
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
      track(NOW_LABEL, APPEAR, plan.end, LINE_MS, 'ease-out', 'backwards'),
    );
  }
  const work = plan.end - plan.arrive;
  if (plan.rest && work > 0) tracks.push(track(REST, WIPE, plan.arrive, work, 'linear', 'backwards'));
  if (plan.filled !== null && work > 0) {
    tracks.push(
      track(roomRect(plan.filled), FILL, plan.arrive, work, 'ease-in', 'backwards'),
      track(`${roomTarget(plan.filled)} > .fp-room-icon`, APPEAR, plan.end, LINE_MS, 'ease-out', 'backwards'),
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
  for (const ring of plan.rings) tracks.push(mark(roomRect(ring.room), RING, ring.at));
  for (const flag of plan.flags) tracks.push(mark(`.tl-flag[data-kind="vip"][data-room="${flag.room}"]`, FLAG, flag.at));
  return tracks;
}

/** 圆点（FloorPlan.tsx 的 g.fp-you）、时间轴的指针（Timeline.tsx 的竖线和圆点）、"现在几点"的标签和休息那一段。 */
const YOU = '.fp-you';
const NOW = '.tl-now, .tl-now-dot';
const NOW_LABEL = '.tl-now-label';
const REST = '.tl-break';

/** 从左往右露出来：开门看到那一句、休息那一段。 */
const WIPE: readonly Frame[] = [{ clipPath: 'inset(0% 100% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)' }];
/** 淡入：别的结果句、做完的方块的状态图标。 */
const APPEAR: readonly Frame[] = [{ opacity: 0 }, { opacity: 1 }];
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

/** 圆点这一步走的路：walkPath 的门位，到每个门位的分钟，和走完一共几分钟。 */
interface Walked {
  readonly path: readonly WalkStep[];
  readonly minutes: number;
}

/**
 * 这一步在门口看到摘牌的房间，各在什么时刻（文件开头第 6 条）：门口在路上、又不是终点的，按圆点经过它的时刻；
 * 是终点的（含不走路的）和不在路上的，按 end。按 justNoticed 的顺序。
 */
function sightings(view: View, entry: LogEntry, walked: Walked, arrive: number, end: number): RoomMoment[] {
  return justNoticed(view).map((room): RoomMoment => {
    const door = view.rooms.find((candidate) => candidate.id === room)?.place;
    if (door === undefined || samePlace(door, entry.to) || walked.minutes === 0) return { room, at: end };
    const step = walked.path.find((candidate) => samePlace(candidate.place, door));
    return { room, at: step === undefined ? end : (arrive * step.offset) / walked.minutes };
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
