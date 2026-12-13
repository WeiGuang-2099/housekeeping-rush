/**
 * "怎么玩"里"一班的时间"画什么（src/ui/Guide.tsx，首页和主界面共用）。只读 params，纯函数；时刻都是开工后第几分钟，
 * 组件显示时用 clock.ts 换成钟点，用 timelineModel.ts 的 percentOf 换成位置。
 *
 * 1. 轴从开工（0）画到 hardStop，每个整点一个不带字的刻度（同主界面的时间轴，timelineModel.ts 的 hourTicks），每个半点
 *    一个更短的刻度，像一把尺子。
 * 2. 两段，画在轴下面：可以休息的一段（breakEarliest 到 breakLatest），请勿打扰摘牌的时段（dnd.liftFrom 到 dnd.liftTo）。
 *    breakLatest 处另画一条线：还没休息的话，从这里起只能休息。
 * 3. 小旗，画在轴上面：接班（0）、延迟退房的客人走（checkout.lateCheckout.at）、每个贵宾时限（vipDeadlines，按时刻）、
 *    目标下班（targetFinish）、只能收工（hardStop）。分行同主界面的时间轴（timelineModel.ts 的 placeFlags）：按时刻从早到晚
 *    一面一面放，放进编号最小的、和这一行最后一面相差至少 FLAG_SPAN 分钟的那一行，都放不下就另起一行。时刻相同的按上面的顺序。
 * 4. 竖的时间表（窄的时候显示，读屏软件读的也是它）：上面每一面旗的时刻，加上可以休息的头、摘牌时段的头和尾、breakLatest，
 *    按时刻从早到晚，同一时刻的合成一条。条里的事按 ENTRY_ORDER 排，同一种只写一次（两个贵宾时限在同一时刻只写一句）。
 * 5. "三种房间"里打扫几分钟（cleaningRange）：三档脏乱各自的 cleanMinutes 里最少到最多，和预览里没开过门的房间同一个口径。
 */

import { cleanMinutes, type MessLevel, type Minute, type Params } from '../engine';
import { hourTicks } from './timelineModel';

/** 三档脏乱，打扫的分钟数从最少到最多就在这几档里（rules.ts 的 cleanMinutes）。 */
const MESS_LEVELS = ['tidy', 'normal', 'disaster'] as const satisfies readonly MessLevel[];

/** 小旗上的事。 */
export type FlagKind = 'start' | 'lateCheckout' | 'vip' | 'targetFinish' | 'hardStop';

/** 竖的时间表里的事：小旗上的几种，加上两段的头尾和 breakLatest。 */
export type EntryKind =
  | 'start'
  | 'restFrom'
  | 'liftFrom'
  | 'lateCheckout'
  | 'vip'
  | 'liftTo'
  | 'breakLatest'
  | 'targetFinish'
  | 'hardStop';

/** 同一时刻的几件事在竖的时间表里的顺序（文件开头第 4 条）。 */
export const ENTRY_ORDER: readonly EntryKind[] = [
  'start',
  'restFrom',
  'liftFrom',
  'lateCheckout',
  'vip',
  'liftTo',
  'breakLatest',
  'targetFinish',
  'hardStop',
];

/**
 * "怎么玩"（不算外框）至少这么宽（像素）才画横的时间轴，窄的时候画竖的时间表：index.css 的 @container guide (min-width: 800px)
 * 用的就是它（tests/ui-style.test.ts 查两边一致）。这是画面布局的长度，不是玩法数值。
 */
export const AXIS_MIN_WIDTH = 800;

/**
 * 同一行里两面旗至少隔这么多分钟，旗上的字才不重叠。这是画面布局的长度，不是玩法数值，所以不放 params。按显示时间轴的
 * 最窄宽度定（Guide 至少 AXIS_MIN_WIDTH 像素宽才画轴）：减去左边竖写标题那一格（38 像素）和两边的空白（各 18 加 30 像素），
 * 轴约 666 像素，510 分钟的轴 1 分钟约 1.31 像素；旗上的字最长是四个汉字，14 像素的字约 56 像素；45 分钟约 59 像素，
 * 两面旗的字之间还留约 3 像素。
 */
export const FLAG_SPAN: Minute = 45;

/** 半小时：半点的刻度在整点往后这么多分钟。钟面上的长度，不是玩法数值。 */
const HALF_HOUR: Minute = 30;

export interface OutlineFlag {
  readonly kind: FlagKind;
  readonly at: Minute;
  /** 第几行，0 离轴最近。 */
  readonly lane: number;
}

export interface OutlineSpan {
  readonly from: Minute;
  readonly to: Minute;
}

export interface OutlineEntry {
  readonly at: Minute;
  /** 这一时刻的事，按 ENTRY_ORDER 排，不重复。 */
  readonly kinds: readonly EntryKind[];
}

export interface ShiftOutline {
  /** 轴的右端：hardStop。 */
  readonly end: Minute;
  /** 0 和 end 之间（不含两端）的整点。 */
  readonly hours: readonly Minute[];
  /** 0 和 end 之间（不含两端）的半点（几点 30 分）。 */
  readonly halves: readonly Minute[];
  /** 可以休息的一段：breakEarliest 到 breakLatest。breakLatest 处的那条线就画在 rest.to。 */
  readonly rest: OutlineSpan;
  /** 请勿打扰摘牌的时段。 */
  readonly lift: OutlineSpan;
  readonly flags: readonly OutlineFlag[];
  /** 小旗一共几行。 */
  readonly lanes: number;
  /** 竖的时间表，按时刻从早到晚，时刻各不相同。 */
  readonly entries: readonly OutlineEntry[];
}

export function shiftOutline(params: Params): ShiftOutline {
  const { shift, dnd } = params;
  const moments: { readonly kind: FlagKind; readonly at: Minute }[] = [
    { kind: 'start', at: 0 },
    { kind: 'lateCheckout', at: params.checkout.lateCheckout.at },
    ...[...params.vipDeadlines].sort((a, b) => a - b).map((at) => ({ kind: 'vip' as const, at })),
    { kind: 'targetFinish', at: shift.targetFinish },
    { kind: 'hardStop', at: shift.hardStop },
  ];
  // 稳定排序：时刻相同的保持上面的顺序。
  moments.sort((a, b) => a.at - b.at);

  // 每一行最后放进去的那面旗的时刻。按时刻从早到晚放，只要和每行最后一面比。
  const laneEnds: Minute[] = [];
  const flags = moments.map((moment): OutlineFlag => {
    let lane = laneEnds.findIndex((last) => moment.at - last >= FLAG_SPAN);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = moment.at;
    return { ...moment, lane };
  });

  const points: readonly { readonly kind: EntryKind; readonly at: Minute }[] = [
    ...moments,
    { kind: 'restFrom', at: shift.breakEarliest },
    { kind: 'liftFrom', at: dnd.liftFrom },
    { kind: 'liftTo', at: dnd.liftTo },
    { kind: 'breakLatest', at: shift.breakLatest },
  ];
  const times = [...new Set(points.map((point) => point.at))].sort((a, b) => a - b);
  const entries = times.map(
    (at): OutlineEntry => ({
      at,
      kinds: ENTRY_ORDER.filter((kind) => points.some((point) => point.at === at && point.kind === kind)),
    }),
  );

  return {
    end: shift.hardStop,
    hours: hourTicks(shift.hardStop),
    // 半点再过半小时就是整点：取 (0, end + 30) 里的整点，各减半小时，去掉不大于 0 的。
    halves: hourTicks(shift.hardStop + HALF_HOUR)
      .map((minute) => minute - HALF_HOUR)
      .filter((minute) => minute > 0),
    rest: { from: shift.breakEarliest, to: shift.breakLatest },
    lift: { from: dnd.liftFrom, to: dnd.liftTo },
    flags,
    lanes: laneEnds.length,
    entries,
  };
}

/** 一种房打扫最少、最多几分钟（文件开头第 5 条）。 */
export function cleaningRange(kind: 'departure' | 'stayover', params: Params): { readonly min: Minute; readonly max: Minute } {
  const minutes = MESS_LEVELS.map((mess) => cleanMinutes(kind, mess, params));
  return { min: Math.min(...minutes), max: Math.max(...minutes) };
}
