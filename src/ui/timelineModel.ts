/**
 * 时间轴上画什么：刻度、休息、时限的小旗、今天要赶的车、回来时间的小点和指针（docs/DESIGN.md 的"主界面的四个部件"）。
 *
 * 1. 只读 View、params 和今天要赶的那班车（line，bus.ts 从开工的 View 算好的），纯函数。时刻都是开工后第几分钟；组件显示时
 *    用 clock.ts 换成钟点，用 percentOf 换成位置。
 * 2. 轴从开工（0）画到 17:00（hardStop）。要赶的车在 17:00 以后时，轴的右端从开工起就延到它；17:00 以后才还完车时，现在的
 *    时刻晚于 17:00，就延到现在，指针不出界；正在预览的动作 17:00 以后才做完（收工还车）时，也延到它，虚影不出界。
 * 3. 带字的刻度：开工、10:30（breakEarliest）、14:30（breakLatest）、17:00（hardStop），都从 params 读；另有每个整点一个
 *    不带字的小刻度（整点按 clock.ts 的开工时刻推）。
 * 4. 休息。还没休息时，浅色带从 10:30 画到轴的右端，表示从这时起可以开始休息（按到达服务间的时刻算，没有上界）；
 *    14:30 处画一条线：还没休息的话，从这里起只能休息。休息过了就不画这两样，改画实际休息的那一段：
 *    从到达服务间的时刻（休息那条日志的开始加步行，再加路上被叫住加送毛巾停下的分钟数）到它结束。
 * 5. 小旗：每间房的贵宾时限、催房时限各一面，标着房号；记下做没做完，和是否已经赶不上（口径同 rooms.ts 的 isOverdue）。
 *    旗上的字可能挤在一起，所以分行（lane，0 是离轴最近的一行）：贵宾的旗在下面几行，催房的旗在它们上面另起的几行，
 *    两种各自按时刻从早到晚一面一面放，放进编号最小的、和这一行已有的旗相差至少 LABEL_SPAN 分钟的那一行，都放不下就
 *    另起一行。贵宾时限开工就印在任务单上，下面几行整班不变；催房是事件，班次中途才有，这一档掷得出催房（params 里催房的
 *    chancePerShift 大于 0，公开的规则，不泄露什么）就从开工起给它留一行（2026-12-19 事件的界面第 3 条）：旗出来时
 *    时间轴不变高、页面不跳，贵宾的旗也不挪行。今天要赶的车也是一面旗（写钟点，不写房号），和贵宾的旗一起分行：都是
 *    开工就定的。过了它的钟点就是开走了（gone）。
 * 6. 小点：有回来时间、还没做完的房间，在回来时间处各一个，按 view.rooms 的顺序，带上回来时间的原因（rooms.ts 的
 *    comeBackCause：敲门被拒、听到淋浴声、客人回来），提示文字按原因写。
 * 7. 余量（gapOf）：从"最早几点还完车"到主界面那一条说的那班车之间的一段（bus.ts 的 busBar），够的时候在车的左边，晚了在右边；
 *    伸出轴的右端的停在右端。只说位置，画成什么样在 Timeline.tsx。
 * 8. 刻度下面的说明（字由 Timeline.tsx 从语言包取）：还没休息时 10:30、14:30 各一句；17:00 一句（窄屏上不写，index.css）；
 *    休息过了，在实际休息那一段的中点写一句。
 */

import { SHIFT_START_OF_DAY, type LogEntry, type Minute, type Params, type RoomId, type View } from '../engine';
import { comeBackCause, isOverdue, type ComeBackCause } from './rooms';

/**
 * 同一行里两面旗至少隔这么多分钟，旗上的字才不重叠。这是画面布局的长度，不是玩法数值，所以不放 params。
 * 按最窄的屏幕定：320 像素宽的手机上，轴约 240 像素，100 分钟约 47 像素，放得下小旗加四位房号（窄屏上旗字只留房号，
 * 见 index.css）；宽屏上连"贵宾"两个字一起也远远放得下，只是相隔不到 100 分钟的两面旗会分在两行。
 */
export const LABEL_SPAN: Minute = 100;

/** 一小时的分钟数，用来找整点。这是单位换算，不是玩法数值。 */
const MINUTES_PER_HOUR = 60;

/** 带字的刻度是哪一个时刻。 */
export type TickRole = 'start' | 'breakEarliest' | 'breakLatest' | 'hardStop';

export interface TimelineTick {
  readonly role: TickRole;
  readonly at: Minute;
}

/** 一面小旗。 */
export interface TimelineFlag {
  readonly room: RoomId;
  readonly kind: 'vip' | 'rush';
  readonly at: Minute;
  readonly done: boolean;
  readonly overdue: boolean;
  /** 旗上的字放在第几行，0 是离轴最近的一行。 */
  readonly lane: number;
}

/** 今天要赶的那班车（见文件开头第 5 条）。 */
export interface TimelineBus {
  readonly at: Minute;
  readonly lane: number;
  /** 过了它的钟点，车开走了。 */
  readonly gone: boolean;
}

/** 一段时间，from 到 to。 */
export interface Span {
  readonly from: Minute;
  readonly to: Minute;
}

/** 时间轴上的全部内容。 */
export interface TimelineModel {
  /** 轴的右端，见文件开头第 2 条。左端是开工（0）。 */
  readonly end: Minute;
  readonly now: Minute;
  readonly ticks: readonly TimelineTick[];
  /** 不带字的整点刻度。 */
  readonly hours: readonly Minute[];
  /** 可以开始休息的浅色带；休息过了为 null。 */
  readonly breakWindow: Span | null;
  /** 14:30 那条线；休息过了为 null。 */
  readonly breakLatest: Minute | null;
  /** 实际休息的那一段；还没休息为 null。 */
  readonly breakTaken: Span | null;
  readonly bus: TimelineBus;
  readonly flags: readonly TimelineFlag[];
  /** 旗字一共占几行，要赶的车和给催房留的那一行都算（文件开头第 5 条）。 */
  readonly lanes: number;
  readonly comeBacks: readonly TimelineComeBack[];
}

/** 一个回来时间的小点：哪间房、几点以后才能进、为什么（见文件开头第 6 条）。 */
export interface TimelineComeBack {
  readonly room: RoomId;
  readonly at: Minute;
  readonly cause: ComeBackCause;
}

/**
 * 时间轴的内容，规则见文件开头。line 是今天要赶的那班车；until 是正在预览的动作最晚做完的时刻（指针前方的虚影画到这里），
 * 它晚于 17:00 时（17:00 以后才还完车），轴的右端也延到它。
 */
export function timelineModel(view: View, params: Params, line: Minute, until: Minute | null = null): TimelineModel {
  const { shift } = params;
  const end = Math.max(shift.hardStop, line, view.minute, until ?? view.minute);
  const breakEntry = view.log.find((entry) => entry.outcome.type === 'breakTaken');
  const breakTaken = breakEntry === undefined ? null : { from: arrivalOf(breakEntry), to: breakEntry.end };
  const { flags, bus, lanes } = placeFlags(view, line, params.events.rushRequest.chancePerShift > 0);
  return {
    end,
    now: view.minute,
    ticks: [
      { role: 'start', at: 0 },
      { role: 'breakEarliest', at: shift.breakEarliest },
      { role: 'breakLatest', at: shift.breakLatest },
      { role: 'hardStop', at: shift.hardStop },
    ],
    hours: hourTicks(end),
    breakWindow: view.breakTaken ? null : { from: shift.breakEarliest, to: end },
    breakLatest: view.breakTaken ? null : shift.breakLatest,
    breakTaken,
    bus,
    flags,
    lanes,
    comeBacks: view.rooms.flatMap((room): TimelineComeBack[] =>
      room.doneAt === null && room.knownAvailableFrom !== null
        ? [{ room: room.id, at: room.knownAvailableFrom, cause: comeBackCause(view, room.id) }]
        : [],
    ),
  };
}

/** 余量那一段在轴上的位置，百分比（文件开头第 7 条）：左端、多宽，"最早"在哪儿，照预想是不是要晚。 */
export interface Gap {
  readonly left: number;
  readonly width: number;
  readonly early: number;
  readonly short: boolean;
}

/** 余量那一段（文件开头第 7 条）。early 是最早几点还完车，bus 是那班车的钟点，end 是轴的右端。 */
export function gapOf(early: Minute, bus: Minute, end: Minute): Gap {
  const at = (minute: Minute): number => percentOf(Math.min(Math.max(minute, 0), end), end);
  const left = Math.min(at(early), at(bus));
  return { left, width: Math.max(at(early), at(bus)) - left, early: at(early), short: early > bus };
}

/** 一条走路的日志到达终点的时刻：开始加步行，再加路上被叫住加送毛巾停下的分钟数（日志的 walk 不含它）。 */
export function arrivalOf(entry: LogEntry): Minute {
  const towels = entry.events.find((record) => record.type === 'extraTowels');
  return entry.start + entry.walk + (towels?.type === 'extraTowels' ? towels.minutes : 0);
}

/** 一段时间的中点：休息那一段的说明写在这里。 */
export function middleOf(span: Span): Minute {
  return (span.from + span.to) / 2;
}

/** minute 在轴上的位置，0 到 100 的百分比；轴从 0 到 end。 */
export function percentOf(minute: Minute, end: Minute): number {
  return (minute / end) * 100;
}

/** 0 和 end 之间（不含两端）的整点，开工后第几分钟。 */
export function hourTicks(end: Minute): Minute[] {
  const offset = SHIFT_START_OF_DAY % MINUTES_PER_HOUR;
  const first = offset === 0 ? MINUTES_PER_HOUR : MINUTES_PER_HOUR - offset;
  const hours: Minute[] = [];
  for (let minute = first; minute < end; minute += MINUTES_PER_HOUR) hours.push(minute);
  return hours;
}

/**
 * 每面小旗和它的行，见文件开头第 5 条：贵宾的旗和要赶的车从第 0 行排起，催房的旗排在它们那几行上面；reserveRush 为真时催房
 * 至少占一行（这一档掷得出催房，从开工起留着）。旗按时刻排，时刻相同的按 view.rooms 的顺序，车排在同一时刻的贵宾后面。
 */
function placeFlags(view: View, line: Minute, reserveRush: boolean): { flags: TimelineFlag[]; bus: TimelineBus; lanes: number } {
  const vips = unplacedFlags(view, 'vip');
  const ahead = vips.filter((flag) => flag.at <= line).length;
  const fixed = stackFlags([...vips.slice(0, ahead), { at: line }, ...vips.slice(ahead)], 0);
  const rush = stackFlags(unplacedFlags(view, 'rush'), fixed.lanes);
  const rushLanes = Math.max(rush.lanes, reserveRush ? 1 : 0);
  return {
    flags: [...fixed.flags.flatMap((flag) => ('room' in flag ? [flag] : [])), ...rush.flags],
    bus: { at: line, lane: fixed.flags[ahead]?.lane ?? 0, gone: view.minute > line },
    lanes: fixed.lanes + rushLanes,
  };
}

/** 一种时限的旗，还没分行，按时刻排（时刻相同的按 view.rooms 的顺序）。 */
function unplacedFlags(view: View, kind: 'vip' | 'rush'): Omit<TimelineFlag, 'lane'>[] {
  const flags = view.rooms.flatMap((room) => {
    const at = kind === 'vip' ? room.vipDeadline : room.rushDeadline;
    return at === null ? [] : [{ room: room.id, kind, at, done: room.doneAt !== null, overdue: isOverdue(room, at, view.minute) }];
  });
  // 稳定排序：时刻相同的保持上面的顺序。
  return flags.sort((a, b) => a.at - b.at);
}

/** 把按时刻排好的一组旗分行（见文件开头第 5 条），行号从 first 起；返回分好行的旗和用了几行。 */
function stackFlags<T extends { readonly at: Minute }>(
  unplaced: readonly T[],
  first: number,
): { flags: (T & { readonly lane: number })[]; lanes: number } {
  // 每一行最后放进去的那面旗的时刻。按时刻从早到晚放，只要和每行最后一面比。
  const laneEnds: Minute[] = [];
  const flags = unplaced.map((flag) => {
    let lane = laneEnds.findIndex((last) => flag.at - last >= LABEL_SPAN);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = flag.at;
    return { ...flag, lane: first + lane };
  });
  return { flags, lanes: laneEnds.length };
}
