/**
 * 定成败的那扇门（docs/DESIGN.md 的"成败"第一节）：第一次开一间房的门，三种脏乱赶上今天那班车的把握，最高和最低差得够多
 * （params.bus.decides），开门那一下就放慢。这里算这扇门是不是这样，第几毫秒画成什么样；画在 DoorReveal.tsx，推着时间走的
 * 是 ShiftScreen.tsx。纯函数，只读 View 和 params。
 *
 * 1. 哪扇门（doorOf）：刚确认的这一步是去打扫，那间房确认以前没开过门、现在知道多乱了。三种脏乱的把握在确认以前的 View 上算
 *    （bus.ts 的 doorChances），"开门以前这扇门值多少"只能这样看。违规了怎样都不算赶上，班次结束了没有下一步，都不放慢。
 *    别的门照旧四分之一秒以内（motion.ts）。每开一扇新的门都要算，所以先拿一小部分场景看一眼（params.bus.glance），差得
 *    远远不够的就到此为止，免得手机上按了确认要顿一下。
 * 2. 三个钟点（marks）：到门口的时刻加这一档的打扫分钟数。做不完的停在 17:00，所以最晚写到 17:00。轴不照分钟等比：到第一档
 *    以前那一段每扇门都一样，没有悬念，压到 LEAD 那么长；第一档以后照分钟等比，差得越远，指针走得越久。
 * 3. 放的先后（doorFrame，毫秒数从确认那一刻算起）：人先走到门口（motion.ts，至多 WALK_MAX_MS），敲三下，停一下，门掀开，
 *    指针从到门口的时刻走到"整洁"，停 STOP_MS：停住就是它，不停就接着往"普通"走，再往"灾难"走。走到真的那一档，停够了
 *    才算揭晓。屋里的样子跟着指针越来越乱。揭晓以前页面上别的地方都还是到门口那一刻的样子（atDoor），不能先漏出来。
 * 4. 揭晓以后那块牌子留 HOLD_MS，最后 FADE_MS 淡掉。点一下、按个键，随时跳过。
 * 5. 响的几下（doorCues）：敲三下，门开，每到一档一下，停住一下。
 */

import {
  cleanMinutes,
  MESS_LEVELS,
  type Clue,
  type MessLevel,
  type Minute,
  type Params,
  type RoomId,
  type RoomKind,
  type View,
} from '../engine';
import { doorChances, tenthsOf } from './bus';
import { WALK_MAX_MS } from './motion';
import { arrivalOf } from './timelineModel';

/** 一档脏乱：打扫多久、几点做完、赶上今天那班车有几成把握（bus.ts 的 tenthsOf）。 */
export interface DoorMark {
  readonly mess: MessLevel;
  readonly minutes: Minute;
  readonly at: Minute;
  readonly tenths: number;
}

/** 一扇定成败的门。 */
export interface Door {
  readonly room: RoomId;
  readonly kind: RoomKind;
  readonly clue: Clue;
  /** 到门口的时刻，指针从这里走起。 */
  readonly arrive: Minute;
  /** 整洁、普通、灾难。 */
  readonly marks: readonly DoorMark[];
  /** 真的是哪一档，marks 的下标。 */
  readonly found: number;
}

/** 刚确认的这一步是不是开了一扇定成败的门（文件开头第 1 条）；before 是确认以前的 View，没有就不是。 */
export function doorOf(before: View | null, view: View, params: Params, line: Minute): Door | null {
  const entry = view.log[view.log.length - 1];
  if (before === null || entry?.action.type !== 'service' || view.ended !== null || view.violation) return null;
  const { room: id } = entry.action;
  const now = view.rooms.find((room) => room.id === id);
  const then = before.rooms.find((room) => room.id === id);
  if (now === undefined || then === undefined || now.mess === null || then.mess !== null) return null;
  const { decides, glance } = params.bus;
  const glanced = doorChances(before, params, id, line, glance.scenarios);
  if (glanced !== null && spreadOf(glanced) < decides - glance.short) return null;
  const chances = doorChances(before, params, id, line);
  if (chances === null || spreadOf(chances) < decides) return null;
  const arrive = arrivalOf(entry);
  return {
    room: id,
    kind: now.kind,
    clue: now.clue,
    arrive,
    marks: MESS_LEVELS.map((mess): DoorMark => {
      const minutes = cleanMinutes(now.kind, mess, params);
      return { mess, minutes, at: Math.min(params.shift.hardStop, arrive + minutes), tenths: tenthsOf(chances[mess], params) };
    }),
    found: MESS_LEVELS.indexOf(now.mess),
  };
}

/** 三种脏乱的把握，最高和最低差多少。 */
function spreadOf(chances: Readonly<Record<MessLevel, number>>): number {
  const values = MESS_LEVELS.map((mess) => chances[mess]);
  return Math.max(...values) - Math.min(...values);
}

/** 到了门口、门还没开的那一刻：人和钟点是到门口时的，别的都和确认以前一样。揭晓以前页面照它画（文件开头第 3 条）。 */
export function atDoor(before: View, view: View, door: Door): View {
  return { ...before, place: view.place, minute: door.arrive };
}

/** 三个钟点在轴上的位置（文件开头第 2 条）：第一档以前占多长。 */
export const LEAD = 0.24;

/** 第几毫秒敲门，三下一共多久；门从第几毫秒掀起，掀多久；指针从第几毫秒走起。 */
export const KNOCK_AT = WALK_MAX_MS;
export const KNOCK_MS = 380;
export const OPEN_AT = KNOCK_AT + 520;
export const SWING_MS = 340;
export const HAND_AT = KNOCK_AT + 680;
/** 走到第一档多久；后面每一档的底数和每分钟；每一档停多久。 */
const FIRST_MS = 700;
const NEXT_MS = 260;
const NEXT_MS_PER_MINUTE = 28;
export const STOP_MS = 360;
/** 揭晓以后留多久；牌子出来、淡掉各用多久。 */
export const HOLD_MS = 2200;
export const FADE_MS = 160;
/** 敲的时候门左右晃几像素，掀开转几度。 */
const SHAKE = 2.5;
const SWING_DEGREES = 104;

/** 指针走的一段：从第几毫秒到第几毫秒，从哪一刻走到哪一档。 */
interface Leg {
  readonly start: number;
  readonly end: number;
  readonly from: Minute;
  readonly to: Minute;
}

/** 指针走的几段，走到真的那一档为止。 */
function legsOf(door: Door): Leg[] {
  const legs: Leg[] = [];
  let start = HAND_AT;
  let from = door.arrive;
  for (const mark of door.marks.slice(0, door.found + 1)) {
    const end = start + (legs.length === 0 ? FIRST_MS : NEXT_MS + NEXT_MS_PER_MINUTE * (mark.at - from));
    legs.push({ start, end, from, to: mark.at });
    start = end + STOP_MS;
    from = mark.at;
  }
  return legs;
}

/** 第几毫秒揭晓。 */
export function revealAt(door: Door): number {
  const legs = legsOf(door);
  return (legs[legs.length - 1]?.end ?? HAND_AT) + STOP_MS;
}

/** 某一毫秒门和指针的样子。 */
export interface DoorFrame {
  /** 门左右晃几像素（敲门），掀开了几度。 */
  readonly shake: number;
  readonly swing: number;
  /** 指针走到的时刻，可以是小数。 */
  readonly minute: number;
  /** 走过去了、不是它的有几档。 */
  readonly passed: number;
  /** 揭晓了没有。 */
  readonly landed: boolean;
  /** 牌子的不透明度：出来、淡掉。 */
  readonly opacity: number;
}

/** 第 ms 毫秒的样子（文件开头第 3 条）；揭晓以后门和指针都不动了。 */
export function doorFrame(door: Door, ms: number): DoorFrame {
  const legs = legsOf(door);
  const reveal = revealAt(door);
  const swing = SWING_DEGREES * easeOut(portion(ms, OPEN_AT, OPEN_AT + SWING_MS));
  const shake = SHAKE * Math.max(0, Math.sin(portion(ms, KNOCK_AT, KNOCK_AT + KNOCK_MS) * 6 * Math.PI));
  let minute = door.arrive;
  let passed = 0;
  for (const [index, leg] of legs.entries()) {
    if (ms < leg.start) break;
    minute = leg.from + (leg.to - leg.from) * easeOut(portion(ms, leg.start, leg.end));
    // 离开上一档的那一刻，上一档就过去了。
    passed = index;
  }
  const opacity = Math.min(portion(ms, 0, FADE_MS), portion(reveal + HOLD_MS - ms, 0, FADE_MS));
  return { shake, swing, minute, passed, landed: ms >= reveal, opacity };
}

/** 一刻在轴上的位置，0 到 1（文件开头第 2 条）。 */
export function spotOf(door: Door, minute: number): number {
  const first = door.marks[0]?.at ?? door.arrive;
  const last = door.marks[door.marks.length - 1]?.at ?? first;
  if (minute <= first) return first === door.arrive ? LEAD : (LEAD * (minute - door.arrive)) / (first - door.arrive);
  return last === first ? 1 : LEAD + ((1 - LEAD) * (minute - first)) / (last - first);
}

/** 响的一下：敲门、门开、到了一档、停住了。 */
export type DoorSound = 'knock' | 'open' | 'tick' | 'land';

/** 响的几下各在第几毫秒（文件开头第 5 条），按先后。 */
export function doorCues(door: Door): readonly { readonly at: number; readonly sound: DoorSound }[] {
  return [
    ...[0, 1, 2].map((knock) => ({ at: KNOCK_AT + (knock * KNOCK_MS) / 3, sound: 'knock' as const })),
    { at: OPEN_AT, sound: 'open' as const },
    ...legsOf(door).map((leg) => ({ at: leg.end, sound: 'tick' as const })),
    { at: revealAt(door), sound: 'land' as const },
  ];
}

/** ms 在 from 到 to 之间走了几分之几。 */
function portion(ms: number, from: number, to: number): number {
  return Math.min(1, Math.max(0, (ms - from) / (to - from)));
}

/** 先快后慢。 */
function easeOut(part: number): number {
  return 1 - (1 - part) ** 2;
}
