/**
 * 每班赶一班车（docs/DESIGN.md 的"成败：每班赶一班车"）的界面数据：今天要赶哪班，现在还差多远，班次结束以后赶没赶上。纯函数。
 *
 * 1. 界面里只有这个文件导入 src/policies/odds.ts（tests/ui-boundary.test.ts 第 9 条的例外）：它只收 View 和 params，拿不到
 *    World，算出来的只含玩家已知的信息，和幽灵不是一回事，所以班次进行中也能用。
 * 2. 今天要赶的那班（todaysBus）从开工的 View 算：松紧由考勤卡定（card.ts）。日志不是空的就不是开工，抛错。
 * 3. 赶上（busResult）：等效下班时间不晚于那班车的钟点，罚时算在里面。违规的不算赶上（抢快换不来），判负的没有下班时间，也
 *    不算。车是目标不是规则，引擎、计分和幽灵都不读它，老手赶没赶上是照它的成绩看的。
 * 4. 把握写成几成（tenthsOf）：抽样会抖，写到百分之几是假的精确。0 是赶不上了，10 是稳了，其余 1 到 9。
 * 5. 主界面那一条（busBar，画在 BusBar.tsx）：大字写余量（slack.ts，那班车的钟点减"最早几点还完车"），小字写把握。今天那班还说
 *    不准时说的就是它，只剩一成也说它。稳了就往前看第一班还没稳的，赶不上了就往后找；两样都要还有戏（把握不小于
 *    params.bus.share.hard，不然刚丢了一班又是一班没戏的），前面没有就还说今天那班稳了。违规了怎样都不算赶上，不说余量和把握；
 *    班次结束了为 null。同一个 View 只算一次（bars）：慢开的门揭晓以前那一条停在确认以前的样子，揭晓的那一刻换成新的，两边都是
 *    算过的，不在揭晓的时候再等一遍推演。
 */

import type { BusPace, MessLevel, Minute, Params, RoomId, View } from '../engine';
import { busLine, chanceBy, doorFinishes, finishes } from '../policies/odds';
import type { Settlement } from './settlement';
import { earliestFinish, type Earliest } from './slack';

/** 今天要赶的那班车的钟点。opening 是开工那一刻的 View。 */
export function todaysBus(opening: View, params: Params, pace: BusPace): Minute {
  if (opening.log.length > 0) throw new Error('赶车：今天要赶的那班照开工的 View 定，这个 View 已经做过事了');
  return busLine(finishes(opening, params), params, pace);
}

/**
 * 把握写成几成（文件开头第 4 条）：不到 params.bus.settled 算赶不上了，是 0；高过 1 减它算稳了，是 10；其余四舍五入，
 * 至少 1，至多 9。
 */
export function tenthsOf(chance: number, params: Params): number {
  const { settled } = params.bus;
  if (chance <= settled) return 0;
  if (chance >= 1 - settled) return 10;
  return Math.min(9, Math.max(1, Math.round(chance * 10)));
}

/**
 * 第一次去开 room 的门，三种脏乱各有多大可能赶上 line 那班车。view 是确认以前的，"去打扫这间房"要合法。没有一个场景里门
 * 开得了时为 null（真的开了门，这几乎不会发生）。scenarios 是抽几个场景（odds.ts 的 doorFinishes）。
 */
export function doorChances(
  view: View,
  params: Params,
  room: RoomId,
  line: Minute,
  scenarios = params.bus.scenarios,
): Readonly<Record<MessLevel, number>> | null {
  const { tidy, normal, disaster } = doorFinishes(view, params, room, scenarios);
  if (tidy.length === 0 || normal.length === 0 || disaster.length === 0) return null;
  return { tidy: chanceBy(tidy, line), normal: chanceBy(normal, line), disaster: chanceBy(disaster, line) };
}

/** 今天那班车怎么样了：还说不准、稳了、赶不上了，违规了不算赶上。 */
export type BusFate = 'open' | 'safe' | 'lost' | 'void';

/** 主界面那一条写的（文件开头第 5 条）。 */
export interface BusBar {
  /** 今天要赶的那班车的钟点，它怎么样了。 */
  readonly line: Minute;
  readonly today: BusFate;
  /** 大字和小字说的是哪一班，赶上它有几成把握，余量还有几分钟（负数是照预想要晚几分钟）。 */
  readonly bus: Minute;
  readonly tenths: number;
  readonly slack: Minute;
  readonly earliest: Earliest;
}

const bars = new WeakMap<View, BusBar>();

/** 主界面那一条（文件开头第 5 条）；班次结束了为 null。 */
export function busBar(view: View, params: Params, line: Minute): BusBar | null {
  if (view.ended !== null) return null;
  const known = bars.get(view);
  if (known !== undefined && known.line === line) return known;
  const earliest = earliestFinish(view, params);
  const { bus, today, tenths } = view.violation ? { bus: line, today: 'void' as const, tenths: 0 } : busInSight(view, params, line);
  const bar: BusBar = { line, today, bus, tenths, slack: bus - earliest.at, earliest };
  bars.set(view, bar);
  return bar;
}

/** 说的是哪一班：今天那班还说不准就是它，定了就往前或者往后找（文件开头第 5 条）。 */
function busInSight(view: View, params: Params, line: Minute): Pick<BusBar, 'bus' | 'today' | 'tenths'> {
  const times = finishes(view, params);
  const { every, share } = params.bus;
  const tenthsAt = (bus: Minute): number => tenthsOf(chanceBy(times, bus), params);
  const tenths = tenthsAt(line);
  if (tenths > 0 && tenths < 10) return { bus: line, today: 'open', tenths };
  let bus = line;
  if (tenths === 0) {
    while (chanceBy(times, bus) < share.hard) bus += every;
    return { bus, today: 'lost', tenths: tenthsAt(bus) };
  }
  while (tenthsAt(bus) === 10) bus -= every;
  if (chanceBy(times, bus) < share.hard) return { bus: line, today: 'safe', tenths };
  return { bus, today: 'safe', tenths: tenthsAt(bus) };
}

/** 章上盖的字：赶上了、没赶上、违规、判负。 */
export type BusStamp = 'caught' | 'missed' | 'violation' | 'failed';

/** 班次结束以后，赶没赶上今天那班车。 */
export interface BusResult {
  /** 今天要赶的那班车的钟点。 */
  readonly line: Minute;
  readonly stamp: BusStamp;
  /** 等效下班时间；判负的没有，为 null。 */
  readonly finish: Minute | null;
  /** 比那班车早几分钟到：正数是早，0 是踩着点，负数是晚；判负的为 null。 */
  readonly margin: Minute | null;
  /** 还早了几班：等效下班时间赶得上的最早一班，比今天要赶的早几班；没赶上、违规、判负的为 0。 */
  readonly busesEarly: number;
  /** 老手的等效下班时间，它赶没赶上同一班。 */
  readonly veteranFinish: Minute;
  readonly veteranCaught: boolean;
}

/** 赶没赶上（文件开头第 3 条）。line 是今天要赶的那班。 */
export function busResult(settlement: Settlement, line: Minute, params: Params): BusResult {
  const veteranFinish = settlement.veteran.score.equivalentFinish;
  const common = { line, veteranFinish, veteranCaught: veteranFinish <= line };
  if (settlement.kind === 'failed') return { ...common, stamp: 'failed', finish: null, margin: null, busesEarly: 0 };
  const finish = settlement.you.score.equivalentFinish;
  const margin = line - finish;
  const stamp: BusStamp = settlement.violations.length > 0 ? 'violation' : margin >= 0 ? 'caught' : 'missed';
  return {
    ...common,
    stamp,
    finish,
    margin,
    busesEarly: stamp === 'caught' ? Math.floor(margin / params.bus.every) : 0,
  };
}
