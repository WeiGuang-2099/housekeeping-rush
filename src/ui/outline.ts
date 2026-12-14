/**
 * "怎么玩"（src/ui/Guide.tsx，首页和主界面共用）里从 params 算出来的东西："一班的时间"画什么，"三种房间"里打扫几分钟和
 * 客人类型那几行。只读 params，纯函数，只给编号和数，不给文字（format.ts 写成文字）；时刻都是开工后第几分钟，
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
 * 6. "三种房间"里客人类型的那几行（clueHints，2026-12-14，试玩反馈说线索的指导太模糊）：按 generate.ts 掷世界的做法，从这一档
 *    的 params 算，调了参数跟着变。线索在任务单上公开，这几行说的是公开的概率表（docs/DESIGN.md 的"隐藏信息与线索"），
 *    不碰这一班的隐藏信息。
 *    - 续住房的线索（请勿打扰房也用它，generate.ts 的 drawGuestLeaves）：开工时客人在房里的机会是
 *      min(1, inRoomAtStart + guests.inRoomBoost)，写成 0 到 100 的整数百分数（chancePercent）：四舍五入，但不是 0 和 1 的
 *      不舍成 0 和 100，"都在""都不在"只说真的都在、都不在。在房里的客人在 [leaveFrom + leaveDelay, leaveTo + leaveDelay)
 *      里的某一分钟出门。
 *    - 退房房的线索只管脏乱：退房时刻按 params.checkout 抽，和线索无关。
 *    - 乱不乱（MessLean）看打扫时间的期望，因为成绩算的是时间：三档脏乱的系数按这条线索的概率加权，比普通那一档的系数多或
 *      少千分之几（messPermille，四舍五入到整数）。少 MESS_SLACK 以上（含）偏整洁，多 MESS_SLACK 以上（含）偏乱，多
 *      MESS_HEAVY 以上（含）常常很乱，其余不太乱。不按最可能的那一档：现在的系数下灾难比普通多花的时间是整洁省下的三倍，
 *      只看最可能的那一档，住一晚和住三晚以上都是"多半普通"，看不出后者三成多是灾难。
 */

import {
  cleanMinutes,
  type DepartureClue,
  type MessDistribution,
  type MessLevel,
  type Minute,
  type Params,
  type StayClue,
} from '../engine';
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

/** 续住房的线索，"三种房间"里按这个顺序一种一行（同 docs/DESIGN.md 的线索表）。 */
export const STAY_CLUES = ['business', 'tourist', 'family', 'longStay'] as const satisfies readonly StayClue[];
/** 退房房的线索，按这个顺序一种一行。 */
export const DEPARTURE_CLUES = ['oneNight', 'threeNightsPlus', 'partyOrFamily'] as const satisfies readonly DepartureClue[];

/** 房里乱不乱，从整洁到乱四档：偏整洁、不太乱、偏乱、常常很乱（文件开头第 6 条）。 */
export type MessLean = 'tidier' | 'usual' | 'messier' | 'messy';

/**
 * 乱不乱的两条界线，千分之几（文件开头第 6 条）：打扫时间的期望比普通那一档少这么多以上算偏整洁、多这么多以上算偏乱；
 * 多 MESS_HEAVY 以上算常常很乱。这是画面上措辞的界线，不是玩法数值，所以不放 params。
 */
export const MESS_SLACK = 30;
export const MESS_HEAVY = 250;

/** 续住房的一种线索：开工时客人在房里的百分数，在房里的客人几点出门，房里乱不乱（文件开头第 6 条）。 */
export interface StayClueHint {
  readonly clue: StayClue;
  /** 0 到 100 的整数（chancePercent）。 */
  readonly inRoom: number;
  /** 在房里的客人在 [from, to) 里的某一分钟出门，开工后第几分钟，算上了 guests.leaveDelay。 */
  readonly leave: { readonly from: Minute; readonly to: Minute };
  readonly mess: MessLean;
}

/** 退房房的一种线索：只管乱不乱。 */
export interface DepartureClueHint {
  readonly clue: DepartureClue;
  readonly mess: MessLean;
}

export interface ClueHints {
  /** 按 STAY_CLUES 的顺序。 */
  readonly stay: readonly StayClueHint[];
  /** 按 DEPARTURE_CLUES 的顺序。 */
  readonly departure: readonly DepartureClueHint[];
}

/** "三种房间"里客人类型那几行的数（文件开头第 6 条）。 */
export function clueHints(params: Params): ClueHints {
  const { inRoomBoost, leaveDelay } = params.guests;
  return {
    stay: STAY_CLUES.map((clue): StayClueHint => {
      const { inRoomAtStart, leaveFrom, leaveTo, mess } = params.stayClues[clue];
      return {
        clue,
        inRoom: chancePercent(inRoomAtStart + inRoomBoost),
        leave: { from: leaveFrom + leaveDelay, to: leaveTo + leaveDelay },
        mess: messLean(mess, params),
      };
    }),
    departure: DEPARTURE_CLUES.map((clue): DepartureClueHint => ({
      clue,
      mess: messLean(params.departureClues[clue].mess, params),
    })),
  };
}

/**
 * 机会写成 0 到 100 的整数百分数：先夹到 0 到 1（generate.ts 掷的是 next() < chance，不到 0 的从来不中，到了 1 的回回都中），
 * 再四舍五入；夹完不是 0 和 1 的，不舍成 0 和 100。
 */
export function chancePercent(chance: number): number {
  const clamped = Math.min(1, Math.max(0, chance));
  if (clamped === 0 || clamped === 1) return clamped * 100;
  return Math.min(99, Math.max(1, Math.round(clamped * 100)));
}

/** 打扫时间的期望比普通那一档多（正）或少（负）千分之几，四舍五入到整数（文件开头第 6 条）。 */
export function messPermille(mess: MessDistribution, params: Params): number {
  const { messMultiplier } = params;
  const expected = MESS_LEVELS.reduce((sum, level) => sum + mess[level] * messMultiplier[level], 0);
  return Math.round((expected / messMultiplier.normal) * 1000) - 1000;
}

/** 一种线索的脏乱分布算成乱不乱的四档之一（文件开头第 6 条）。 */
export function messLean(mess: MessDistribution, params: Params): MessLean {
  const permille = messPermille(mess, params);
  if (permille >= MESS_HEAVY) return 'messy';
  if (permille >= MESS_SLACK) return 'messier';
  if (permille <= -MESS_SLACK) return 'tidier';
  return 'usual';
}
