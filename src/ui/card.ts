/**
 * 考勤卡（docs/DESIGN.md 的"成败"第二节）：一张卡最多五班，赶上三班就过。五局三胜管的是"再来一班"。纯函数，存在本机成绩里
 * （records.ts）。
 *
 * 1. 一格（Punch）是一班：要赶哪班车、盖的什么章、几点下班。只有第一次玩完的班次打卡（records.ts 的 play 为 1）：重玩同一班
 *    是练习，看过了结算再赶，不算数。违规和判负算没赶上。
 * 2. 赶上够数（params.bus.card.need）就过，没赶上的多到不可能过了就没过，都不必打满（cardVerdict）。
 * 3. 松紧（BusPace）管这张卡上的每一班：过了，下一张要赶的车紧一档；没过，松一档；到头了就照旧（nextPace）。玩得好的人碰到的
 *    车越来越早，输赢才不会一边倒。
 * 4. 卡满了还留着给结算页看，下一班打卡时才换新的（addPunch）；下一班要赶哪班车，按新的那张算（openCard）。
 */

import type { BusPace, Minute, Params } from '../engine';
import type { BusResult, BusStamp } from './bus';

/** 卡上的一格。 */
export interface Punch {
  /** 要赶的那班车的钟点。 */
  readonly line: Minute;
  readonly stamp: BusStamp;
  /** 等效下班时间；判负的没有，为 null。 */
  readonly finish: Minute | null;
}

export interface Card {
  readonly pace: BusPace;
  readonly punches: readonly Punch[];
}

/** 从松到紧。 */
export const PACES = ['loose', 'normal', 'tight', 'hard'] as const satisfies readonly BusPace[];
/** 一格都没打的第一张卡。 */
export const FIRST_CARD: Card = { pace: 'normal', punches: [] };

export type CardVerdict = 'open' | 'passed' | 'lost';

/** 赶上了几班，没赶上几班（违规、判负算没赶上）。 */
export function cardScore(card: Card): { readonly caught: number; readonly missed: number } {
  const caught = card.punches.filter((punch) => punch.stamp === 'caught').length;
  return { caught, missed: card.punches.length - caught };
}

/** 这张卡过了、没过，还是没打完（文件开头第 2 条）。 */
export function cardVerdict(card: Card, params: Params): CardVerdict {
  const { rounds, need } = params.bus.card;
  const { caught, missed } = cardScore(card);
  if (caught >= need) return 'passed';
  return missed > rounds - need ? 'lost' : 'open';
}

/** 下一张卡多紧（文件开头第 3 条）；这张没打完就还是它自己的。 */
export function nextPace(card: Card, params: Params): BusPace {
  const verdict = cardVerdict(card, params);
  if (verdict === 'open') return card.pace;
  const index = PACES.indexOf(card.pace) + (verdict === 'passed' ? 1 : -1);
  return PACES[index] ?? card.pace;
}

/** 下一班打在哪张卡上：没打完的就是它，打完了是一张新的。 */
export function openCard(card: Card, params: Params): Card {
  return cardVerdict(card, params) === 'open' ? card : { pace: nextPace(card, params), punches: [] };
}

/** 打一格，返回打了以后的卡（文件开头第 4 条）。 */
export function addPunch(card: Card, punch: Punch, params: Params): Card {
  const { pace, punches } = openCard(card, params);
  return { pace, punches: [...punches, punch] };
}

/** 这一班的结果打在卡上是什么样。 */
export function punchOf(bus: BusResult): Punch {
  return { line: bus.line, stamp: bus.stamp, finish: bus.finish };
}
