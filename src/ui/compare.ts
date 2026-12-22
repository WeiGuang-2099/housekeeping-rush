/**
 * 和上一局比（docs/DESIGN.md 的"成败"第二节）：同一个种子重玩，世界一模一样，两局差的每一分钟都是走法差出来的。纯函数。
 *
 * 1. 差在哪几项（parts）：把两局的等效下班时间都拆成走路、打扫、等待、电话、补货、休息、白跑、意外、还车和罚时，逐项相减。
 *    一条日志里，走路是 walk，路上送毛巾和做完报修的分钟数算意外，剩下的按动作归一项；回应事件也算意外；敲门被拒、听到淋浴声
 *    这些没进门的，剩下的分钟数算白跑（走过去的路仍算走路）。每一分钟恰好归一项，所以各项的差加起来正好是两局差的分钟数。
 *    差 0 分钟的不列，差得多的在前。
 * 2. 从哪一步起不一样（split）：第一个不同的动作。在它以前两局每一步都相同，世界又相同，所以这一步开始的时刻也相同，一个钟点
 *    就够。一步都没变时为 null。
 */

import type { Action, EventKey, LogEntry, Minute, Params } from '../engine';
import { responsesOf, sameAction, type ScoreCard } from './settlement';

/** 等效下班时间拆成的几项（文件开头第 1 条）。 */
export const COMPARE_PARTS = [
  'walk',
  'clean',
  'wait',
  'call',
  'restock',
  'break',
  'wasted',
  'events',
  'finish',
  'penalties',
] as const;
export type ComparePart = (typeof COMPARE_PARTS)[number];

/** 一项差多少分钟：正数是这一局多。 */
export interface PartDiff {
  readonly part: ComparePart;
  readonly minutes: Minute;
}

/** 一步做的事；回应事件时另记是哪件事、按没按规矩。 */
export type CompareDeed =
  | Exclude<Action, { readonly type: 'respond' }>
  | { readonly type: 'respond'; readonly event: EventKey; readonly proper: boolean };

export interface CompareSplit {
  /** 第几步，从 1 数。 */
  readonly step: number;
  /** 这一步开始的时刻，两局相同。 */
  readonly at: Minute;
  readonly last: CompareDeed;
  readonly now: CompareDeed;
}

export interface Comparison {
  /** 这一局的等效下班时间减上一局的：负数是早了。 */
  readonly diff: Minute;
  readonly parts: readonly PartDiff[];
  readonly split: CompareSplit | null;
}

export function compareRuns(now: ScoreCard, last: ScoreCard, params: Params): Comparison {
  const mine = partsOf(now);
  const before = partsOf(last);
  const parts = COMPARE_PARTS.map((part) => ({ part, minutes: mine[part] - before[part] })).filter(
    ({ minutes }) => minutes !== 0,
  );
  return {
    diff: now.score.equivalentFinish - last.score.equivalentFinish,
    parts: parts.sort((a, b) => Math.abs(b.minutes) - Math.abs(a.minutes)),
    split: splitOf(now.log, last.log, params),
  };
}

/** 一局的等效下班时间拆成几项，加起来正好是它。 */
export function partsOf(card: ScoreCard): Record<ComparePart, Minute> {
  const { vipLate, rushLate, unfinished } = card.score.penalties;
  const sum: Record<ComparePart, Minute> = {
    walk: 0,
    clean: 0,
    wait: 0,
    call: 0,
    restock: 0,
    break: 0,
    wasted: 0,
    events: 0,
    finish: 0,
    penalties: vipLate + rushLate + unfinished,
  };
  for (const entry of card.log) {
    const aside = entry.events.reduce(
      (minutes, event) => minutes + (event.type === 'extraTowels' || event.type === 'maintenance' ? event.minutes : 0),
      0,
    );
    sum.walk += entry.walk;
    sum.events += aside;
    sum[partFor(entry)] += entry.end - entry.start - entry.walk - aside;
  }
  return sum;
}

/** 走路和意外以外，这一步剩下的分钟数归哪一项。 */
function partFor({ outcome }: LogEntry): ComparePart {
  switch (outcome.type) {
    case 'cleaned':
    case 'interrupted':
      return 'clean';
    case 'knockRefused':
    case 'turnedBack':
      return 'wasted';
    case 'waited':
      return 'wait';
    case 'called':
      return 'call';
    case 'restocked':
      return 'restock';
    case 'breakTaken':
      return 'break';
    case 'responded':
      return 'events';
    case 'finished':
      return 'finish';
  }
}

function splitOf(now: readonly LogEntry[], last: readonly LogEntry[], params: Params): CompareSplit | null {
  const index = now.findIndex((entry, position) => {
    const other = last[position];
    return other === undefined || !sameAction(entry.action, other.action);
  });
  const mine = now[index];
  const before = last[index];
  if (mine === undefined || before === undefined) return null;
  return { step: index + 1, at: mine.start, last: deedOf(before, last, params), now: deedOf(mine, now, params) };
}

function deedOf({ action, outcome }: LogEntry, log: readonly LogEntry[], params: Params): CompareDeed {
  if (action.type !== 'respond') return action;
  const { event } = outcome.type === 'responded' ? outcome : { event: null };
  const response = responsesOf(log, params).find(({ prompt }) => prompt.key === event);
  if (response === undefined || event === null) throw new Error('和上一局比：日志里没有这次回应');
  return { type: 'respond', event, proper: !response.option.violation && !response.option.endsShift };
}
