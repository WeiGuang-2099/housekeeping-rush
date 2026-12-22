/**
 * 隐藏信息一项一项怎么抽（docs/DESIGN.md 的"隐藏信息与线索"和"事件"）。分布都写在 params 里，是公开的；抽法只在这里写一份，
 * 两处用它：generate.ts 按种子掷出一个世界，老手（src/policies/sampling.ts）从一个 View 抽"可能的世界"。
 *
 * 1. 每个函数收到一条随机流，只抽自己这一项，返回抽到的值。它们不知道种子，也不看别的房间，所以策略能用；
 *    由种子掷出整个世界的 generate 和 generateEvents 不在这里，策略不许导入（tests/engine-purity.test.ts）。
 * 2. 每个函数用几次随机数、先抽哪个，都是约定：改了，同一个种子生成的世界就变了（tests/generate.test.ts、
 *    tests/generate-events.test.ts 钉住了几班）。
 * 3. 时刻一律是整数分钟，params 里的时间窗 [from, to) 左闭右开，在里面等概率抽一个整数分钟（generate.ts 文件开头第 1 条）。
 */

import type { MessDistribution, Params } from './params';
import type { Rng } from './rng';
import type { Clue, MessLevel, Minute, RoomKind, StayClue } from './types';

/**
 * 三档脏乱，从整洁到灾难。抽取时照这个固定的顺序，顺序决定随机数映射到哪个结果，所以写死在这里，
 * 不依赖 params 里对象键的顺序。漏掉的项永远抽不到，会被 tests/generate.test.ts 的统计测试发现。
 */
export const MESS_LEVELS = ['tidy', 'normal', 'disaster'] as const satisfies readonly MessLevel[];

type CheckoutSegment = keyof Params['checkout'];
/** 退房分布的四段，按这个顺序抽。 */
export const CHECKOUT_SEGMENTS = ['beforeStart', 'early', 'late', 'lateCheckout'] as const satisfies readonly CheckoutSegment[];
/** 不含延迟退房的三段：补足贵宾候选时用；采样时也用，延迟退房印在任务单上，不用抽。 */
export const ON_TIME_SEGMENTS = ['beforeStart', 'early', 'late'] as const satisfies readonly CheckoutSegment[];

/** 这条线索的脏乱分布：退房线索查退房的表，续住线索查续住的表（请勿打扰房带的也是续住线索）。 */
export function messDistribution(clue: Clue, params: Params): MessDistribution {
  const tables: Record<Clue, { mess: MessDistribution }> = { ...params.departureClues, ...params.stayClues };
  return tables[clue].mess;
}

/** 按分布抽一档脏乱。 */
export function drawMess(rng: Rng, mess: MessDistribution): MessLevel {
  return rng.pick(MESS_LEVELS, MESS_LEVELS.map((level) => mess[level]));
}

/** 在时间窗 [from, to) 里等概率抽一个整数分钟。 */
export function minuteIn(rng: Rng, from: Minute, to: Minute): Minute {
  if (!(Number.isInteger(from) && Number.isInteger(to) && from < to)) {
    throw new Error(`generate: 时间窗 [${from}, ${to}) 必须是非空的整数分钟区间`);
  }
  return rng.int(from, to - 1);
}

/** 退房房的退房时刻（availableFrom）：按 segments 里各段的 share 选一段，再在段内抽时刻。 */
export function drawCheckout(
  rng: Rng,
  params: Params,
  segments: readonly CheckoutSegment[],
): { availableFrom: Minute; lateCheckout: boolean } {
  const { checkout } = params;
  const segment = rng.pick(segments, segments.map((name) => checkout[name].share));
  switch (segment) {
    case 'beforeStart':
      return { availableFrom: params.shift.beforeStart, lateCheckout: false };
    case 'early':
    case 'late':
      return { availableFrom: minuteIn(rng, checkout[segment].from, checkout[segment].to), lateCheckout: false };
    case 'lateCheckout':
      return { availableFrom: checkout.lateCheckout.at, lateCheckout: true };
  }
}

/**
 * 续住房和请勿打扰房的客人出门时刻（availableFrom）。
 * 请勿打扰房实际最早可进的时刻是 max(dndLiftsAt, availableFrom)，摘牌不等于客人已出门。
 * 以 min(1, inRoomAtStart + inRoomBoost) 的概率开工时人在房内，出门时刻在线索的时间窗里抽，
 * 再整体推迟 leaveDelay；否则客人开工前已出门。周末档的这个做法和 prototype/README.md 一致。
 */
export function drawGuestLeaves(rng: Rng, params: Params, clue: StayClue): Minute {
  const { inRoomAtStart, leaveFrom, leaveTo } = params.stayClues[clue];
  const { inRoomBoost, leaveDelay } = params.guests;
  if (!rng.chance(Math.min(1, inRoomAtStart + inRoomBoost))) return params.shift.beforeStart;
  return minuteIn(rng, leaveFrom + leaveDelay, leaveTo + leaveDelay);
}

/** 请勿打扰房的摘牌时刻；null 表示整班不摘。 */
export function drawDndLift(rng: Rng, params: Params): Minute | null {
  const { liftChance, liftFrom, liftTo } = params.dnd;
  return rng.chance(liftChance) ? minuteIn(rng, liftFrom, liftTo) : null;
}

/** 续住房和请勿打扰房：第一次开门时有没有淋浴声。 */
export function drawShowerNoise(rng: Rng, params: Params): boolean {
  return rng.chance(params.events.showerNoise.chancePerStayover);
}

/**
 * 续住房和请勿打扰房：客人中途回来，打扫到第几分钟、说什么；不回来为 null。total 是这间房的打扫总时长，
 * 回来的那一分钟在里面等概率（不含 0 和 total），总时长不到 2 分钟就没有这个事件。
 */
export function drawGuestReturns(
  rng: Rng,
  params: Params,
  total: Minute,
): { afterWork: Minute; outcome: 'continue' | 'comeBackLater' } | null {
  const { chancePerStayover, continueChance } = params.events.guestReturns;
  if (!rng.chance(chancePerStayover) || total < 2) return null;
  const afterWork = rng.int(1, total - 1);
  return { afterWork, outcome: rng.chance(continueChance) ? 'continue' : 'comeBackLater' };
}

/** 每间房：做完时有没有发现维修问题。 */
export function drawMaintenance(rng: Rng, params: Params): boolean {
  return rng.chance(params.events.maintenance.chancePerRoom);
}

/** 退房房：做完时捡没捡到失物，是不是贵重物品；没有为 null。 */
export function drawLostProperty(rng: Rng, params: Params): { valuable: boolean } | null {
  const { chancePerDeparture, valuableShare } = params.events.lostProperty;
  return rng.chance(chancePerDeparture) ? { valuable: rng.chance(valuableShare) } : null;
}

/** 前台今天几点催房；不催为 null。催哪一间由调用方在 rushCandidates 里等概率挑，用同一条随机流。 */
export function drawRushMinute(rng: Rng, params: Params): Minute | null {
  const { chancePerShift, from, to } = params.events.rushRequest;
  return rng.chance(chancePerShift) ? minuteIn(rng, from, to) : null;
}

/** 前台在 at 这一刻会催的房间：到那时已经退了房、不是贵宾房的退房房，按 rooms 的顺序。一间都没有就不催。 */
export function rushCandidates<T extends { kind: RoomKind; vipDeadline: Minute | null; availableFrom: Minute }>(
  rooms: readonly T[],
  at: Minute,
): T[] {
  return rooms.filter((room) => room.kind === 'departure' && room.vipDeadline === null && room.availableFrom <= at);
}

/** 今天几点以后会有客人请你加送毛巾；没有为 null。 */
export function drawExtraTowels(rng: Rng, params: Params): Minute | null {
  const { chancePerShift, from, to } = params.events.extraTowels;
  return rng.chance(chancePerShift) ? minuteIn(rng, from, to) : null;
}

/** 今天几点以后会有自称客人的人请你开门；没有为 null。 */
export function drawImpostor(rng: Rng, params: Params): Minute | null {
  const { chancePerShift, from, to } = params.events.impostor;
  return rng.chance(chancePerShift) ? minuteIn(rng, from, to) : null;
}
