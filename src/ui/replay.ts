/**
 * 下班那一刻的回放（docs/DESIGN.md 的"成败"第二节）：你和一个对手同时开工，照同一个钟走完一天，看谁先还完车。这里是纯函数：
 * 两边的日志推成任意一分钟的样子（人在哪儿、每间房做了多少、做完几间）、走到哪儿说哪句话、游戏里的分钟怎么折算成毫秒。
 * 画在 RaceMap.tsx 和 RaceStage.tsx，按时间推进在 ticker.ts，结算页（SettlementScreen.tsx）把它们接起来。
 *
 * 1. 只在班次结束以后用，只读成绩单（settlement.ts 的 ScoreCard：日志、成绩、罚在哪几间）、时限和 params，拿不到 World。
 *    路线和坐标照轨迹图的 routeOf、lanePoint 来，两边错开的画法也一样，所以放完换成轨迹图时线不会跳。
 * 2. 一边（ReplaySide）：
 *    - keys 是位置的关键点，按时刻，两个关键点之间匀速走。走动照 routeOf 的每一段；开了门就走进房间，做完再出来，进出各用
 *      DOORWAY 分钟（房间做得短就少用）；其余的时候（等待、打电话、休息、回应）停在原地。
 *    - visits 是每一趟打扫，房间的填色从 from 走到 to。分几趟做的（客人回来过）接着上一趟的填；到下班也没做完的最多填到
 *      UNFINISHED_FILL，一眼看得出没做完。
 *    - doneAt 是每间做完的时刻，crosses 是白跑，back 是还完车的时刻，finish 是等效下班时间。
 * 3. 说的话（replayLines）：从两边的日志推，不写死。先收下全部候选，再按要紧的先后挑：开工那一句总在；两句在回放里至少隔
 *    LINE_GAP 毫秒，隔不开就留要紧的那一句，看得完才写。快到今天那班车的时候说还剩几间、车开走了没有；时限只说一小时以内做完的
 *    和误了的，早早做完的贵宾房不说。谁反超、追平那种话只在还是那样的时候留着（until），上面就写着现在谁多做完几间，过时的话会和它打架，
 *    所以也不写多几间；一样要紧的，先留早的。到下班也没做完的房间也算还剩的，有这种房间的那一边不说做完了最后一间。
 *    从哪里起不一样，要等到两边真的去做不同的事，只差等了几分钟、怎么回应一件事不算。
 * 4. 快慢（replayTable）：一分钟折算成 1000 / FAST 毫秒；离先下班的那一边还有 SLOW_LEAD 分钟起慢下来，SLOW_EASE 分钟里
 *    平滑地降到每秒 SLOW 分钟，悬念在最后。整段约 12 秒。这些都是画面的快慢，不是玩法数值，不放 params。
 * 5. raceOf 把上面几样合成一场（Race）；底下桌面的颜色（lightAt）从早上的灰白慢慢变成傍晚的暖黄，只是气氛。
 */

import type { Action, LogEntry, Minute, Params, RoomId } from '../engine';
import type { FloorGeometry, Point } from './floorGeometry';
import { lanePoint, routeOf, type Rival, type RouteSide } from './route';
import { wastedCause, type ScoreCard, type VipRoom, type WastedCause } from './settlement';

/** 位置的一个关键点：几点在哪儿。 */
export interface ReplayKey {
  readonly at: Minute;
  readonly point: Point;
}

/** 一趟打扫：房间的填色从 before 走到 after（0 到 1）。 */
export interface ReplayVisit {
  readonly room: RoomId;
  readonly from: Minute;
  readonly to: Minute;
  readonly before: number;
  readonly after: number;
  /** 这一趟做完了这间房。 */
  readonly done: boolean;
}

/** 一次白跑：几点在哪儿。 */
export interface ReplayCross {
  readonly at: Minute;
  readonly point: Point;
}

/** 回放里的一边（文件开头第 2 条）。 */
export interface ReplaySide {
  readonly keys: readonly ReplayKey[];
  readonly visits: readonly ReplayVisit[];
  readonly crosses: readonly ReplayCross[];
  readonly doneAt: readonly Minute[];
  readonly back: Minute;
  readonly finish: Minute;
}

/** 进房间、出房间各用几分钟。只管画面。 */
const DOORWAY = 1;
/** 到下班也没做完的房间最多填到这么多。 */
const UNFINISHED_FILL = 0.6;

/** 一边的回放，从它的成绩单推。日志首尾对不上时 routeOf 抛错。 */
export function replaySide(card: ScoreCard, params: Params, geometry: FloorGeometry, side: RouteSide): ReplaySide {
  const route = routeOf(card.log, params);
  const keys: ReplayKey[] = [{ at: 0, point: lanePoint(geometry, route.start, side) }];
  const crosses: ReplayCross[] = [];
  const doneAt: Minute[] = [];
  const cleaned = new Map<RoomId, { minutes: number; done: boolean }>();
  for (const step of route.steps) {
    if (step.kind !== 'knot') continue;
    const sum = cleaned.get(step.room) ?? { minutes: 0, done: false };
    cleaned.set(step.room, { minutes: sum.minutes + step.end - step.start, done: sum.done || step.ending === 'done' });
  }
  const filled = new Map<RoomId, number>();
  const visits: ReplayVisit[] = [];
  for (const step of route.steps) {
    switch (step.kind) {
      case 'walk':
        keys.push({ at: step.start, point: lanePoint(geometry, step.from, side) });
        keys.push({ at: step.end, point: lanePoint(geometry, step.to, side) });
        break;
      case 'cross':
        crosses.push({ at: step.at, point: lanePoint(geometry, step.place, side) });
        break;
      case 'knot': {
        const door = lanePoint(geometry, step.place, side);
        const inside = { x: door.x, y: roomMiddle(geometry, step.room) };
        const step1 = Math.min(DOORWAY, (step.end - step.start) / 3);
        keys.push(
          { at: step.start, point: door },
          { at: step.start + step1, point: inside },
          { at: step.end - step1, point: inside },
          { at: step.end, point: door },
        );
        const { minutes, done } = cleaned.get(step.room) ?? { minutes: step.end - step.start, done: true };
        const before = filled.get(step.room) ?? 0;
        const after = before + ((step.end - step.start) / Math.max(1, minutes)) * (done ? 1 : UNFINISHED_FILL);
        visits.push({ room: step.room, from: step.start, to: step.end, before, after, done: step.ending === 'done' });
        filled.set(step.room, after);
        if (step.ending === 'done') doneAt.push(step.end);
        break;
      }
    }
  }
  return { keys, visits, crosses, doneAt, back: card.score.finishMinute, finish: card.score.equivalentFinish };
}

function roomMiddle(geometry: FloorGeometry, room: RoomId): number {
  const box = geometry.rooms.find((candidate) => candidate.id === room);
  if (box === undefined) throw new Error(`回放：平面图里没有房间 ${room}`);
  return box.y + box.height / 2;
}

/** minute 那一刻人在哪儿：两个关键点之间匀速走，第一个以前、最后一个以后停在那儿。 */
export function pointAt(side: ReplaySide, minute: number): Point {
  const { keys } = side;
  const index = lastKeyBy(keys, minute);
  const from = keys[index];
  const to = keys[index + 1];
  if (from === undefined) throw new Error('回放：没有位置');
  if (to === undefined || to.at <= from.at || minute <= from.at) return from.point;
  const share = Math.min(1, (minute - from.at) / (to.at - from.at));
  return {
    x: from.point.x + (to.point.x - from.point.x) * share,
    y: from.point.y + (to.point.y - from.point.y) * share,
  };
}

/** minute 以前走过的折线，最后一点就是人在的地方。 */
export function trailAt(side: ReplaySide, minute: number): Point[] {
  return [...side.keys.slice(0, lastKeyBy(side.keys, minute) + 1).map((key) => key.point), pointAt(side, minute)];
}

/** 最后一个不晚于 minute 的关键点；都比它晚时给第一个。 */
function lastKeyBy(keys: readonly ReplayKey[], minute: number): number {
  let index = 0;
  keys.forEach((key, position) => {
    if (key.at <= minute) index = position;
  });
  return index;
}

/** minute 那一刻，这间房做了多少（0 到 1）。 */
export function fillAt(side: ReplaySide, room: RoomId, minute: number): number {
  let share = 0;
  for (const visit of side.visits) {
    if (visit.room !== room || visit.from > minute) continue;
    const passed = visit.to <= visit.from ? 1 : Math.min(1, (minute - visit.from) / (visit.to - visit.from));
    share = visit.before + (visit.after - visit.before) * passed;
  }
  return share;
}

/** minute 以前做完了几间。 */
export function doneBy(side: ReplaySide, minute: number): number {
  return side.doneAt.filter((at) => at <= minute).length;
}

/** 两边都还完车的时刻，回放放到这里为止。 */
export function replayEnd(you: ReplaySide, rival: ReplaySide): Minute {
  return Math.max(you.back, rival.back);
}

/** 你和一个对手的一场：两边、说的话、第几分钟在第几毫秒。 */
export interface Race {
  readonly you: ReplaySide;
  readonly rival: ReplaySide;
  readonly lines: readonly ReplayLine[];
  readonly table: readonly number[];
  readonly end: Minute;
}

/** line 是今天要赶的那班车。 */
export function raceOf(
  you: ScoreCard,
  rival: ScoreCard,
  rivalSide: Rival,
  vips: readonly VipRoom[],
  line: Minute,
  params: Params,
  geometry: FloorGeometry,
): Race {
  const mine = replaySide(you, params, geometry, 'you');
  const theirs = replaySide(rival, params, geometry, rivalSide);
  const table = replayTable(mine, theirs);
  const lines = replayLines(you, rival, vips, line, params, table);
  return { you: mine, rival: theirs, lines, table, end: replayEnd(mine, theirs) };
}

/** 桌面的颜色：几点是什么颜色（红绿蓝），中间匀着变。早上灰白，下午发黄，傍晚最暖。 */
const LIGHT: readonly { readonly at: Minute; readonly rgb: readonly [number, number, number] }[] = [
  { at: 0, rgb: [230, 227, 218] },
  { at: 210, rgb: [235, 228, 211] },
  { at: 400, rgb: [233, 219, 190] },
  { at: 450, rgb: [230, 208, 172] },
  { at: 500, rgb: [222, 190, 152] },
];

/** minute 那一刻桌面的颜色，CSS 的写法。 */
export function lightAt(minute: number): string {
  const after = LIGHT.findIndex(({ at }) => at > minute);
  const to = LIGHT[after === -1 ? LIGHT.length - 1 : after];
  const from = LIGHT[after === -1 ? LIGHT.length - 1 : after - 1] ?? to;
  if (from === undefined || to === undefined) throw new Error('回放：没有桌面的颜色');
  const share = to.at > from.at ? (minute - from.at) / (to.at - from.at) : 0;
  const mix = (index: 0 | 1 | 2): number => Math.round(from.rgb[index] + (to.rgb[index] - from.rgb[index]) * share);
  return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
}

// ---------------------------------------------------------------------------
// 说的话（文件开头第 3 条）
// ---------------------------------------------------------------------------

/** 一句话说的是谁：你、对手，或者两边都是。 */
export type ReplayWho = 'you' | 'rival' | 'both';

/** 开工、岔开的那一刻，一边做的是什么。 */
export type ReplayDeed = Exclude<Action, { readonly type: 'respond' }>;

/** 回放里说的一句话，at 是说它的那一分钟。 */
export type ReplayLine =
  /** 开工：两边先做什么；一样时 rival 为 null。 */
  | { readonly kind: 'start'; readonly at: Minute; readonly you: ReplayDeed; readonly rival: ReplayDeed | null }
  /** 从这里起不一样。 */
  | { readonly kind: 'split'; readonly at: Minute; readonly you: ReplayDeed; readonly rival: ReplayDeed }
  /** 有时限的房间赶在时限前做完，离时限还有 spare 分钟；时限到了还没做完，罚 minutes 分钟。 */
  | { readonly kind: 'onTime'; readonly at: Minute; readonly who: ReplayWho; readonly room: RoomId; readonly deadline: DeadlineKind; readonly spare: Minute }
  | { readonly kind: 'late'; readonly at: Minute; readonly who: ReplayWho; readonly room: RoomId; readonly deadline: DeadlineKind; readonly minutes: Minute }
  /** 反超；追平，who 是追上来的那一边。到 until 那一分钟就不是这样了，一直到最后都是的为 null。 */
  | { readonly kind: 'ahead'; readonly at: Minute; readonly who: Exclude<ReplayWho, 'both'>; readonly until: Minute | null }
  | { readonly kind: 'level'; readonly at: Minute; readonly who: Exclude<ReplayWho, 'both'>; readonly until: Minute | null }
  /** 离今天那班车（line）还有 spare 分钟，你还剩 left 间；车开走了，你还没还完车。 */
  | { readonly kind: 'bus'; readonly at: Minute; readonly line: Minute; readonly spare: Minute; readonly left: number }
  | { readonly kind: 'gone'; readonly at: Minute }
  /** 白跑一趟：敲门被拒，或者到了门口听到淋浴声，没敲；连着等了 minutes 分钟（at 是等完的时刻）。 */
  | {
      readonly kind: 'wasted';
      readonly at: Minute;
      readonly who: Exclude<ReplayWho, 'both'>;
      readonly room: RoomId;
      readonly cause: WastedCause;
    }
  | { readonly kind: 'waited'; readonly at: Minute; readonly who: Exclude<ReplayWho, 'both'>; readonly minutes: Minute }
  /** 做完了最后一间；also 是另一边已经先做完了。两边同一分钟做完的，who 是 both。 */
  | { readonly kind: 'last'; readonly at: Minute; readonly who: ReplayWho; readonly also: boolean };

/** 时限是哪一种：贵宾，或者前台催房。 */
export type DeadlineKind = 'vip' | 'rush';

/** 连着等这么久才值得说一句；比时限早不超过这么久才说；离今天那班车还有这么久时说还剩几间。 */
const LONG_WAIT = 8;
const CLOSE_CALL = 60;
const BUS_SOON = 30;
/** 比时限早不超过这么多分钟才算险，说"只剩"（format.ts）。 */
export const BARELY = 15;
/** 两句话在回放里至少隔多少毫秒，看得完。 */
export const LINE_GAP = 1300;

/** 要紧的先后：小的先留。 */
const WEIGHT: Readonly<Record<ReplayLine['kind'], number>> = {
  start: 0,
  gone: 0,
  last: 1,
  late: 1,
  bus: 1,
  ahead: 2,
  onTime: 3,
  split: 3,
  waited: 4,
  level: 5,
  wasted: 6,
};

/** 回放里说的话，按时刻（文件开头第 3 条）。table 是 replayTable，用来量两句隔多少毫秒。 */
export function replayLines(
  you: ScoreCard,
  rival: ScoreCard,
  vips: readonly VipRoom[],
  line: Minute,
  params: Params,
  table: readonly number[],
): ReplayLine[] {
  const candidates = [
    ...openingLines(you.log, rival.log),
    ...deadlineLines(you, rival, vips, params),
    ...raceLines(you, rival),
    ...busLines(you, line),
    ...spentLines(you.log, 'you'),
    ...spentLines(rival.log, 'rival'),
  ];
  const kept: ReplayLine[] = [];
  const ranked = candidates
    // 还没看完就过时的不说。
    .filter((line) => holdsFor(line, table) >= LINE_GAP)
    .sort((a, b) => WEIGHT[a.kind] - WEIGHT[b.kind] || a.at - b.at);
  for (const line of ranked) {
    const time = msAt(table, line.at);
    if (kept.every((other) => Math.abs(msAt(table, other.at) - time) >= LINE_GAP)) kept.push(line);
  }
  return kept.sort((a, b) => a.at - b.at);
}

/** 谁反超、追平那种话，说的事在回放里撑多少毫秒；别的话说的是已经发生的事，不会过时。 */
function holdsFor(line: ReplayLine, table: readonly number[]): number {
  if (line.kind !== 'ahead' && line.kind !== 'level') return Infinity;
  return msAt(table, line.until ?? table.length - 1) - msAt(table, line.at);
}

/** minute 那一刻正在说的那一句：最后一句不晚于它的；还没有，或者它已经过时了，为 null。 */
export function lineAt(lines: readonly ReplayLine[], minute: number): ReplayLine | null {
  const line = lines.filter(({ at }) => at <= minute).at(-1) ?? null;
  if (line === null || (line.kind !== 'ahead' && line.kind !== 'level')) return line;
  return line.until === null || minute < line.until ? line : null;
}

/** 开工那一句，和从哪里起不一样（第一步就不一样时已经写在开工那一句里）。 */
function openingLines(you: readonly LogEntry[], rival: readonly LogEntry[]): ReplayLine[] {
  const mine = deeds(you);
  const theirs = deeds(rival);
  const first = mine[0];
  const other = theirs[0];
  if (first === undefined || other === undefined) return [];
  const alike = sameDeed(first.deed, other.deed);
  const lines: ReplayLine[] = [{ kind: 'start', at: 0, you: first.deed, rival: alike ? null : other.deed }];
  if (!alike) return lines;
  for (const [index, a] of mine.entries()) {
    const b = theirs[index];
    if (b === undefined) break;
    if (!sameDeed(a.deed, b.deed)) {
      lines.push({ kind: 'split', at: Math.max(a.at, b.at), you: a.deed, rival: b.deed });
      break;
    }
  }
  return lines;
}

/** 日志里的动作，不算回应事件（那是别人找上门，不是你选的下一步）；连着等的几次算一次。 */
function deeds(log: readonly LogEntry[]): { readonly at: Minute; readonly deed: ReplayDeed }[] {
  const list: { readonly at: Minute; readonly deed: ReplayDeed }[] = [];
  for (const { start, action } of log) {
    if (action.type === 'respond' || (action.type === 'wait' && list.at(-1)?.deed.type === 'wait')) continue;
    list.push({ at: start, deed: action });
  }
  return list;
}

/** 两步做的是不是同一件事：去同一间房，或者同一种动作（等几分钟不管）。 */
function sameDeed(a: ReplayDeed, b: ReplayDeed): boolean {
  if (a.type === 'service') return b.type === 'service' && a.room === b.room;
  return a.type === b.type;
}

/** 贵宾房和前台催房：赶在时限前做完的，时限到了还没做完的。 */
function deadlineLines(you: ScoreCard, rival: ScoreCard, vips: readonly VipRoom[], params: Params): ReplayLine[] {
  const lines: ReplayLine[] = [];
  const add = (room: RoomId, deadline: Minute, kind: DeadlineKind, sides: readonly ReplayWho[]): void => {
    const minutes = kind === 'vip' ? params.penalties.vipLate : params.penalties.rushLate;
    const late: ReplayWho[] = [];
    for (const who of sides) {
      const doneAt = doneTime(who === 'you' ? you.log : rival.log, room);
      if (doneAt !== null && doneAt <= deadline) {
        const spare = deadline - doneAt;
        if (spare <= CLOSE_CALL) lines.push({ kind: 'onTime', at: doneAt, who, room, deadline: kind, spare });
      } else {
        late.push(who);
      }
    }
    const who = late.length > 1 ? 'both' : late[0];
    if (who !== undefined) lines.push({ kind: 'late', at: deadline, who, room, deadline: kind, minutes });
  };
  for (const { room, deadline } of vips) add(room, deadline, 'vip', ['you', 'rival']);
  const mine = rushOf(you.log);
  const theirs = rushOf(rival.log);
  // 催房是哪一间、几点到时限只由世界定，但一边要是在催之前就做完了那间房，就没有催房这回事。
  if (mine !== null && theirs !== null) add(mine.room, mine.deadline, 'rush', ['you', 'rival']);
  else if (mine !== null) add(mine.room, mine.deadline, 'rush', ['you']);
  else if (theirs !== null) add(theirs.room, theirs.deadline, 'rush', ['rival']);
  return lines;
}

/** 这间房几点做完；没做完为 null。 */
function doneTime(log: readonly LogEntry[], room: RoomId): Minute | null {
  for (const { start, walk, events, outcome } of log) {
    if (outcome.type !== 'cleaned' || outcome.room !== room) continue;
    // 做完的时刻是到门口加打扫的分钟数，做完以后报修的几分钟不算（同 route.ts）。
    const stopped = events.reduce((sum, event) => (event.type === 'extraTowels' ? sum + event.minutes : sum), 0);
    return start + walk + stopped + outcome.minutes;
  }
  return null;
}

function rushOf(log: readonly LogEntry[]): { readonly room: RoomId; readonly deadline: Minute } | null {
  for (const { events } of log) {
    for (const event of events) if (event.type === 'rushRequest') return { room: event.room, deadline: event.deadline };
  }
  return null;
}

/** 谁多做完几间：反超、追平，和各自做完最后一间。 */
function raceLines(you: ScoreCard, rival: ScoreCard): ReplayLine[] {
  const rooms = (log: readonly LogEntry[], who: 'you' | 'rival') =>
    log.flatMap(({ outcome }) => {
      const at = outcome.type === 'cleaned' ? doneTime(log, outcome.room) : null;
      return at === null ? [] : [{ at, who }];
    });
  const mine = rooms(you.log, 'you');
  const theirs = rooms(rival.log, 'rival');
  const lines: ReplayLine[] = [];
  // 差的间数每变一次记一笔，正数是你多。同一分钟两边都做完一间：等两边都算上再记。
  const gaps: { readonly at: Minute; readonly gap: number }[] = [];
  let gap = 0;
  const all = [...mine, ...theirs].sort((a, b) => a.at - b.at);
  all.forEach((done, index) => {
    gap += done.who === 'you' ? 1 : -1;
    if (all[index + 1]?.at !== done.at) gaps.push({ at: done.at, gap });
  });
  // 上一次的差，和领先过的那一边：从没人领先过到有人领先不算反超，本来就一样多不算追平。
  let before = 0;
  let leader = 0;
  gaps.forEach(({ at, gap: now }, index) => {
    const side = Math.sign(now);
    const until = gaps.slice(index + 1).find((later) => Math.sign(later.gap) !== side)?.at ?? null;
    if (side === 0) {
      if (before !== 0) lines.push({ kind: 'level', at, who: before > 0 ? 'rival' : 'you', until });
    } else {
      if (leader === -side) lines.push({ kind: 'ahead', at, who: side > 0 ? 'you' : 'rival', until });
      leader = side;
    }
    before = now;
  });
  // 到下班还有没做完的那一边，没有最后一间。
  const lastMine = you.penaltyRooms.unfinished.length > 0 ? undefined : mine.at(-1)?.at;
  const lastTheirs = rival.penaltyRooms.unfinished.length > 0 ? undefined : theirs.at(-1)?.at;
  if (lastMine !== undefined && lastMine === lastTheirs) {
    lines.push({ kind: 'last', at: lastMine, who: 'both', also: false });
    return lines;
  }
  if (lastMine !== undefined) {
    lines.push({ kind: 'last', at: lastMine, who: 'you', also: lastTheirs !== undefined && lastTheirs < lastMine });
  }
  if (lastTheirs !== undefined) {
    lines.push({ kind: 'last', at: lastTheirs, who: 'rival', also: lastMine !== undefined && lastMine < lastTheirs });
  }
  return lines;
}

/** 今天那班车：快开的时候你还剩几间（到下班也没做完的也算），开走的时候你还没还完车。 */
function busLines(you: ScoreCard, line: Minute): ReplayLine[] {
  const back = you.score.finishMinute;
  const at = line - BUS_SOON;
  const later = you.log.filter(({ outcome }) => {
    const doneAt = outcome.type === 'cleaned' ? doneTime(you.log, outcome.room) : null;
    return doneAt !== null && doneAt > at;
  }).length;
  const left = later + you.penaltyRooms.unfinished.length;
  const lines: ReplayLine[] = [];
  if (at > 0 && at < back) lines.push({ kind: 'bus', at, line, spare: BUS_SOON, left });
  if (back > line) lines.push({ kind: 'gone', at: line });
  return lines;
}

/** 白跑和连着等了很久。 */
function spentLines(log: readonly LogEntry[], who: 'you' | 'rival'): ReplayLine[] {
  const lines: ReplayLine[] = [];
  let waiting = 0;
  for (const [index, { action, outcome, start, end }] of log.entries()) {
    if (action.type === 'wait') {
      waiting += end - start;
      if (log[index + 1]?.action.type !== 'wait') {
        if (waiting >= LONG_WAIT) lines.push({ kind: 'waited', at: end, who, minutes: waiting });
        waiting = 0;
      }
      continue;
    }
    const cause = wastedCause(outcome);
    if (action.type === 'service' && cause !== null) lines.push({ kind: 'wasted', at: end, who, room: action.room, cause });
  }
  return lines;
}

// ---------------------------------------------------------------------------
// 快慢（文件开头第 4 条）
// ---------------------------------------------------------------------------

/** 平常一秒走多少分钟；快下班时一秒走多少分钟；离先下班的那一边还有多少分钟起慢下来，用多少分钟慢下来。 */
const FAST = 48;
const SLOW = 19;
const SLOW_LEAD = 100;
const SLOW_EASE = 60;

/** 第 m 项是放到第 m 分钟要多少毫秒，到两边都还完车为止。 */
export function replayTable(you: ReplaySide, rival: ReplaySide): readonly number[] {
  const from = Math.min(you.back, rival.back) - SLOW_LEAD;
  const table = [0];
  let total = 0;
  for (let minute = 0; minute < replayEnd(you, rival); minute += 1) {
    const share = Math.min(1, Math.max(0, (minute - from) / SLOW_EASE));
    // 平滑地慢下来，看不出换挡。
    const eased = share * share * (3 - 2 * share);
    total += 1000 / (FAST + (SLOW - FAST) * eased);
    table.push(total);
  }
  return table;
}

/** 放到第 minute 分钟要多少毫秒；超过末尾的算末尾。 */
export function msAt(table: readonly number[], minute: number): number {
  const last = table.length - 1;
  if (minute >= last) return table[last] ?? 0;
  const floor = Math.max(0, Math.floor(minute));
  const from = table[floor] ?? 0;
  return from + ((table[floor + 1] ?? from) - from) * (Math.max(0, minute) - floor);
}

/** 放了 ms 毫秒，走到第几分钟（带小数）；放完了是末尾那一分钟。 */
export function minuteAtMs(table: readonly number[], ms: number): number {
  const last = table.length - 1;
  if (ms >= (table[last] ?? 0)) return last;
  let low = 0;
  let high = last;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((table[middle] ?? 0) <= ms) low = middle;
    else high = middle;
  }
  const from = table[low] ?? 0;
  const to = table[high] ?? from;
  return to <= from ? low : low + Math.max(0, ms - from) / (to - from);
}
