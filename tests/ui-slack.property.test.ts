/**
 * 余量里的"从现在起一点不耽误，最早几点还完车"（src/ui/slack.ts）的性质测试。手算的用例在 tests/ui-slack.test.ts。
 *
 * 世界和事件由 generate 照公开的分布掷，用五套参数：三档、BUS_PARAMS（余量读的每一项都换掉），和只有八间房的标准档（做得完得早，
 * 走得到"都做完了、还没休息"）。一局先随机走几步（可以一步不走，也可以整班随机），再交给新手做到下班：新手收工以前会再问一次
 * 还不知道摘牌的请勿打扰房，所以"都做完了、也没有说不准的房间"几乎每班都走得到。
 *
 * 1. 能做的都做完以后，"最早"正好是现在走回去还车的等效下班时间，余量也就是这个成绩离那班车的分钟数。真的用 apply 休息、还车，
 *    用 score 计分来对。没有还说不准会不会摘牌的请勿打扰房时才逐字相等（有的话照折算的算）；走回去的路上碰上加送毛巾是意外，
 *    "最早"里没有它，对的时候减掉。
 * 2. 只看 View：hideDifferently 造的第二个世界只换玩家还不知道的，走到同一步算出来的一样。交给它的 View 深度冻结，算两遍也一样。
 *    现在它本来就只收 View，这一条防的是以后有人改成收 World。
 * 3. at 正好是现在的钟点加 parts 各项，各项都是不为负的整数。
 * 4. 对照另写的一份（reference）：打扫、走路（在所有门位的顺序里找最短的，不用"每层走到最远"这个想法）、休息、补货（一次一次
 *    装）、还车、时限的罚时逐项相同；躲不掉的等夹在两头之间，不短于每间自己的，不长于把说了时刻的几间排个最好的顺序真做一遍。
 *    只比到 17:00 一间都不用放弃的局面，要放弃的见第 5 条。
 * 5. 到 17:00 要放弃几间的局面（剩下不超过 MOST_LEFT 间的）：把放弃哪几间全部枚举一遍，每一种照同样的几项算（留下的到 17:00
 *    做得完，放弃了能做的就等到 17:00，再加罚时），取最早的一种（bestGivingUp）。slack.ts 是一间一间挑的，不会比它早；先挑了近的，
 *    后面少做一间、多绕几分钟，就不是最早的：整班新手的几乎没有，先随机走几步的占百分之二，多半只晚几分钟。上限放宽到两间
 *    没做完的罚时。
 * 6. 数值从 params 读：BUS_PARAMS 里余量读的每一项都和三档不同（numbersUsedBySlack），上面几条都在它下面跑。
 * 自检（固定种子）：第 1 条碰得到罚了时的、17:00 还有没做完的、有请勿打扰房的、还没休息的；第 4 条碰得到要补货的、要等的、
 *    折算过的、要跨楼层的、半途停下的；第 5 条碰得到放弃了挂牌的、说了时刻的、放弃了不止一间的、还留下几间的，挑得不是最早的
 *    不到二十分之一。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  apply,
  cleanMinutes,
  legalActions,
  MESS_LEVELS,
  messDistribution,
  observe,
  PARAMS,
  recall,
  score,
  walkMinutes,
  type Minute,
  type Params,
  type Place,
  type RoomView,
  type State,
  type View,
  type World,
} from '../src/engine';
import { novice } from '../src/policies/novice';
import { splitHung } from '../src/ui/rooms';
import { earliestFinish, type SlackParts } from '../src/ui/slack';
import { act } from './helpers/drive';
import { generateWithEvents, towelsIn } from './helpers/events';
import { hideDifferently } from './helpers/hidden';
import { BUS_PARAMS, numbersUsedBySlack } from './helpers/params';
import { at, deepFreeze, picksArb, playShift, policyChooser, RUNS, seedArb, TIERS, TIMEOUT, type Trace } from './helpers/play';

const { standard } = PARAMS;

/** 八间房的标准档：12 楼六间，13 楼两间，一间贵宾房，一间请勿打扰房。 */
const EIGHT_ROOMS: Params = {
  ...standard,
  layout: {
    ...standard.layout,
    floors: [
      { floor: 12, rooms: [1201, 1202, 1203, 1204, 1205, 1206] },
      { floor: 13, rooms: [1301, 1302] },
    ],
  },
  mix: { departures: 4, stayovers: 3, dnd: 1 },
  vipDeadlines: [270],
};

const PARAM_SETS: [string, Params][] = [
  ...TIERS.map((tier): [string, Params] => [tier, PARAMS[tier]]),
  ['BUS_PARAMS', deepFreeze(BUS_PARAMS)],
  ['八间房', deepFreeze(EIGHT_ROOMS)],
];

/** 一局：新手从第几步接手，无穷大是整班随机。 */
const shiftArb = fc.record({
  seed: seedArb,
  picks: picksArb,
  takeOverAt: fc.oneof(fc.constant(0), fc.nat({ max: 60 }), fc.constant(Number.POSITIVE_INFINITY)),
});
type ShiftInput = typeof shiftArb extends fc.Arbitrary<infer T> ? T : never;

function shiftOf(params: Params, { seed, picks, takeOverAt }: ShiftInput): Trace {
  return playShift(generateWithEvents(seed, params), picks, Number.POSITIVE_INFINITY, policyChooser(novice, takeOverAt));
}

/** 固定的一批局，自检用：一半整班新手，一半先随机走三十步。 */
function fixedShifts(params: Params, count: number): Trace[] {
  return Array.from({ length: count }, (_, i) =>
    shiftOf(params, { seed: `slack-${i}`, picks: [i, 7 * i + 3, 11 * i + 5, 13 * i + 1], takeOverAt: i % 2 === 0 ? 0 : 30 }),
  );
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/**
 * 能做的都做完了：没有等着回应的事件，没做完的只剩今天不会摘牌了的请勿打扰房，或者已经到了 17:00；而且现在就能收工，还没
 * 休息的现在就能去休息（10:30 以前去不了，"最早"里不算这一段等）。
 */
function wrapsUp(world: World, state: State): boolean {
  const view = observe(world, state);
  const { params } = world;
  if (view.ended !== null || view.prompts.length > 0) return false;
  const { unsure, forGood } = splitHung(recall(view, params), params);
  const left = view.rooms.filter((room) => room.doneAt === null && !forGood.includes(room.id));
  if (unsure.length > 0 || (left.length > 0 && view.minute < params.shift.hardStop)) return false;
  return view.breakTaken || legalActions(world, state).some((action) => action.type === 'break');
}

/** 从现在起休息（还没休的话）、收工还车，是几点的成绩；路上加送毛巾停下的分钟数减掉。 */
function walkingBack(world: World, state: State): Minute {
  const rested = state.breakTaken ? state : apply(world, state, act.break());
  const end = apply(world, rested, act.finish());
  const towels = end.log.slice(state.log.length).map((entry) => towelsIn(entry)?.minutes ?? 0);
  return score(world, end).equivalentFinish - sum(towels);
}

/** 走过一组门位最少走几分钟：out 停在最后一处，walk 再走回服务间。 */
interface Route {
  out: Minute;
  walk: Minute;
}

/**
 * 从 from 出发，doors 的每一组各自最少走几分钟：每个顺序都算到（按走过的那一组和停在哪里存下最短的）。下标是走过的那一组，
 * 第几个门位占第几位；0 是一处都不去，最后一个是全部。
 */
function routesFrom(from: Place, doors: readonly Place[], params: Params): Route[] {
  const homes = [from, ...doors].map((door) => walkMinutes(door, params.layout.servicePoint, params));
  const between = doors.map((door) => doors.map((other) => walkMinutes(other, door, params)));
  const routes: Route[] = [{ out: 0, walk: at(homes, 0) }];
  const best: Minute[][] = [[]];
  for (let visited = 1; visited < 1 << doors.length; visited++) {
    const ends = doors.map((door, last) => {
      const before = visited & ~(1 << last);
      if (before === visited) return Infinity;
      if (before === 0) return walkMinutes(from, door, params);
      return Math.min(...at(best, before).map((minutes, previous) => minutes + at(at(between, last), previous)));
    });
    best.push(ends);
    routes.push({ out: Math.min(...ends), walk: Math.min(...ends.map((minutes, last) => minutes + at(homes, last + 1))) });
  }
  return routes;
}

/** 走过这些门位再回服务间，最少走几分钟。 */
function shortestTour(from: Place, doors: readonly Place[], params: Params): Minute {
  return at(routesFrom(from, doors, params), (1 << doors.length) - 1).walk;
}

/** 一间说了时刻的房间：几点以后，还要几分钟，走回服务间几分钟。 */
interface Timed {
  from: Minute;
  left: Minute;
  home: Minute;
}

/** 几间都从各自的时刻以后做、一间接一间，做完最后一间走回服务间，最早几点（每个顺序都试；间与间走路不算）。 */
function bestOrder(rooms: readonly Timed[], start: Minute): Minute {
  const ends = rooms.map((room, index) => {
    const others = rooms.filter((_, other) => other !== index);
    // 最后做 room：别的几间按时刻早晚做，总是最快做完。
    const before = [...others].sort((a, b) => a.from - b.from).reduce((time, other) => Math.max(time, other.from) + other.left, start);
    return Math.max(before, room.from) + room.left + room.home;
  });
  return Math.min(...ends);
}

/** 至少、至多几分钟。 */
interface Between {
  least: Minute;
  most: Minute;
}

interface Reference {
  /** 除了打扫和等，各项各是几分钟。 */
  parts: Omit<SlackParts, 'clean' | 'wait'>;
  /** 打扫的分钟数：取整时正好一半的（例如 2.5），浮点误差让它往哪边取都行，别的都只有一个数。 */
  clean: Between;
  /** 等的分钟数。 */
  wait: Between;
  /** 碰到了什么，自检用。 */
  seen: string[];
}

/** 一间还没做完的房间。 */
interface Undone {
  room: RoomView;
  /** 还要打扫几分钟；还不知道摘牌的是折算以前的。 */
  minutes: Minute;
  /** 还不知道摘牌的，以后还会摘牌的概率；别的是 1。 */
  odds: number;
  /** 最近一次确认仍挂牌以后，摘牌的时段过去了一段：折算出来的数正好一半时（例如 4.5），浮点误差让它往哪边取整都行。 */
  blurred: boolean;
  hung: boolean;
  /** 几点以后才进得去，不知道的为 null。 */
  from: Minute | null;
  linen: number;
}

/** 没做完的房间，照公开的分布另算一遍，按任务单的顺序。 */
function undoneIn(view: View, params: Params): Undone[] {
  const { liftChance, liftFrom, liftTo } = params.dnd;
  const confirmed = new Map(recall(view, params).stillHung.map((hung) => [hung.room, hung.confirmedAt]));
  return view.rooms.flatMap((room): Undone[] => {
    if (room.doneAt !== null) return [];
    const chances = messDistribution(room.clue, params);
    const minutes =
      room.mess === null
        ? // 加一点点：正好一半的（40.5、16.5）都往上取，单元测试里各有一个。
          Math.round(sum(MESS_LEVELS.map((mess) => chances[mess] * cleanMinutes(room.kind, mess, params))) + 1e-9)
        : cleanMinutes(room.kind, room.mess, params) - room.workDone;
    const linen = room.workDone > 0 ? 0 : params.rooms[room.kind === 'departure' ? 'departure' : 'stayover'].linen;
    const from = room.knownAvailableFrom ?? (room.lateCheckout && !room.flaggedDeparted ? params.checkout.lateCheckout.at : null);
    const confirmedAt = confirmed.get(room.id);
    if (confirmedAt === undefined) return [{ room, minutes, odds: 1, blurred: false, hung: false, from, linen }];
    // 还可能摘牌的那些分钟，比它们加上整班不摘。
    const left = Math.min(liftTo - liftFrom, Math.max(0, liftTo - 1 - (confirmedAt ?? -1)));
    const later = (liftChance * left) / (liftTo - liftFrom);
    const blurred = left < liftTo - liftFrom;
    return [{ room, minutes, odds: blurred ? later / (later + 1 - liftChance) : liftChance, blurred, hung: true, from: null, linen: 0 }];
  });
}

/** 折算以后取整到分钟，nudge 是正好一半的往哪边取。 */
function weighted({ odds }: Undone, minutes: Minute, nudge: number): Minute {
  return odds === 1 ? minutes : Math.round(odds * minutes + nudge);
}

/** 一次一次补，直到够这几间用，要几分钟。 */
function restockFor(view: View, rooms: readonly Undone[], params: Params): Minute {
  const linen = sum(rooms.map((one) => one.linen));
  let times = 0;
  while (view.cart + times * params.cart.capacity < linen) times++;
  return times * params.cart.restockMinutes;
}

/** 时限的罚时：做完了的看做完的时刻；没做完的，直奔过去、开出整洁最早几点做完。催房和贵宾的都是退房房，不会半途停下。 */
function lateFines(view: View, params: Params): Minute {
  const late = (deadline: Minute | null, room: RoomView): boolean => {
    if (deadline === null) return false;
    return (room.doneAt ?? view.minute + walkMinutes(view.place, room.place, params) + cleanMinutes(room.kind, 'tidy', params)) > deadline;
  };
  const { vipLate, rushLate } = params.penalties;
  return (
    vipLate * view.rooms.filter((room) => late(room.vipDeadline, room)).length +
    rushLate * view.rooms.filter((room) => late(room.rushDeadline, room)).length
  );
}

/** 这几间房各在哪个门位，同一个门位只算一处；另外给一间房的门位占第几位（routesFrom 的下标）。 */
function doorsOf(rooms: readonly Undone[]): { doors: Place[]; bitOf: (one: Undone) => number } {
  const nameOf = ({ room }: Undone): string => `${room.place.floor}-${room.place.door}`;
  const doors = new Map(rooms.map((one) => [nameOf(one), one.room.place]));
  const names = [...doors.keys()];
  return { doors: [...doors.values()], bitOf: (one) => 1 << names.indexOf(nameOf(one)) };
}

/** 照 slack.ts 开头的第 2 条另写的一份；到 17:00 要放弃几间的局面不管，返回 null。 */
function reference(view: View, params: Params): Reference | null {
  const { shift } = params;
  const undone = undoneIn(view, params);
  const doable = undone.filter((one) => !one.hung);
  const cleaning = (nudge: number): Minute => sum(undone.map((one) => weighted(one, one.minutes, nudge)));
  const clean = { least: cleaning(-1e-9), most: cleaning(1e-9) };

  const { doors } = doorsOf(doable);
  const { walk, out } = at(routesFrom(view.place, doors, params), (1 << doors.length) - 1);
  const restock = restockFor(view, doable, params);
  const rest = view.breakTaken ? 0 : shift.breakMinutes;
  const fine = lateFines(view, params);

  const timed = doable.flatMap(({ room, from, minutes }): Timed[] =>
    from === null ? [] : [{ from, left: minutes, home: walkMinutes(room.place, params.layout.servicePoint, params) }],
  );
  // 打扫取整差的那一分钟，等的时候两头各让一分。
  const others = view.minute + walk + rest + restock;
  // 每间自己的：做完它，从它或者更晚才进得去的那几间里最近的一间走回去。
  const alone = Math.max(
    view.minute,
    ...timed.map(({ from, left }) => from + left + Math.min(...timed.filter((other) => other.from >= from).map(({ home }) => home))),
  );
  const inOrder = timed.length === 0 ? view.minute : bestOrder(timed, view.minute);
  if (Math.max(view.minute + clean.most + out + restock + rest, inOrder) > shift.hardStop) return null;

  const seen = [
    ...(restock > 0 ? ['要补货'] : []),
    ...(alone > others + clean.most ? ['要等'] : []),
    ...(undone.some((one) => one.hung && weighted(one, one.minutes, 0) > 0) ? ['折算过的请勿打扰房'] : []),
    ...(new Set(doors.map((door) => door.floor)).size > 1 ? ['跨楼层'] : []),
    ...(doable.some(({ room }) => room.workDone > 0) ? ['半途停下'] : []),
    ...(fine > 0 ? ['时限罚过'] : []),
  ];
  return {
    parts: { walk, rest, restock, back: shift.returnCartMinutes, fine },
    clean,
    wait: { least: Math.max(0, alone - others - clean.most), most: Math.max(0, inOrder - others - clean.least) },
    seen,
  };
}

/** 剩下的房间不超过这么多间时，才把放弃哪几间全部枚举一遍。 */
const MOST_LEFT = 10;

/** 到 17:00 要放弃几间时，最早的一种；at 是等效下班时间，given 是放弃的那几间。 */
interface GivingUp {
  at: Minute;
  given: readonly Undone[];
  kept: readonly Undone[];
}

/**
 * 把放弃哪几间全部枚举一遍，最早的一种。留下的几间：照走到最后一间的最短的路，到 17:00 都做得完，说了时刻的从那时起一间接一间
 * 也做得完。最早几点：忙完、等到说了时刻的几间做完、放弃了能做的就等到 17:00，三样里最晚的，再加罚时。剩下的超过 MOST_LEFT 间，
 * 或者一间都不用放弃时返回 null。
 */
function bestGivingUp(view: View, params: Params): GivingUp | null {
  const { hardStop, breakMinutes, returnCartMinutes } = params.shift;
  const undone = undoneIn(view, params);
  if (undone.length === 0 || undone.length > MOST_LEFT) return null;
  const { doors, bitOf } = doorsOf(undone.filter((one) => !one.hung));
  const routes = routesFrom(view.place, doors, params);
  const fine = lateFines(view, params);
  const rest = view.breakTaken ? 0 : breakMinutes;
  const cost = undone.map((one) => {
    const nudge = one.blurred ? -1e-9 : 0;
    return { left: weighted(one, one.minutes, nudge), fine: weighted(one, params.penalties.unfinished, nudge) };
  });
  const leftOf = (one: Undone): Minute => at(cost, undone.indexOf(one)).left;

  /** 留下 kept 这几间时的等效下班时间；到 17:00 做不完的给 null。 */
  const finishWith = (kept: readonly Undone[]): Minute | null => {
    const { out, walk } = at(routes, kept.reduce((visited, one) => (one.hung ? visited : visited | bitOf(one)), 0));
    const busy = view.minute + sum(kept.map(leftOf)) + restockFor(view, kept, params) + rest;
    const timed = kept.flatMap((one) => (one.from === null ? [] : [{ from: one.from, left: leftOf(one), room: one.room }]));
    timed.sort((a, b) => a.from - b.from);
    const lastDone = timed.reduce((clock, { from, left }) => Math.max(clock, from) + left, view.minute);
    if (kept.length > 0 && Math.max(busy + out, lastDone) > hardStop) return null;
    // 从每个时刻起看：那以后才进得去的几间都做完，再从最近的一间走回去。
    const home = timed.map(({ from }) => {
      const later = timed.filter((other) => other.from >= from);
      return from + sum(later.map(({ left }) => left)) + Math.min(...later.map(({ room }) => walkMinutes(room.place, params.layout.servicePoint, params)));
    });
    const given = undone.filter((one) => !kept.includes(one));
    const until = Math.max(busy + walk, ...home, ...(given.some((one) => !one.hung) ? [hardStop] : []));
    return until + returnCartMinutes + fine + sum(given.map((one) => at(cost, undone.indexOf(one)).fine));
  };

  if (finishWith(undone) !== null) return null;
  let best: GivingUp | null = null;
  for (let choice = 0; choice < 1 << undone.length; choice++) {
    const kept = undone.filter((_, index) => (choice & (1 << index)) !== 0);
    const finish = finishWith(kept);
    if (finish === null || (best !== null && finish >= best.at)) continue;
    best = { at: finish, kept, given: undone.filter((one) => !kept.includes(one)) };
  }
  return best;
}

describe.each(PARAM_SETS)('%s', (_name, params) => {
  it('能做的都做完以后，"最早"正好是现在走回去还车的等效下班时间', () => {
    fc.assert(
      fc.property(shiftArb, (input) => {
        const { world, states } = shiftOf(params, input);
        for (const state of states.filter((candidate) => wrapsUp(world, candidate))) {
          expect(earliestFinish(observe(world, state), params).at).toBe(walkingBack(world, state));
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);

  it('只看 View：换掉玩家还不知道的，每一步算出来的都一样；View 冻结着也能算，算两遍相同', () => {
    fc.assert(
      fc.property(shiftArb, fc.nat(), fc.array(fc.nat(), { minLength: 1, maxLength: 64 }), (input, cut, noise) => {
        const { world, states } = shiftOf(params, input);
        const upTo = cut % states.length;
        const other = hideDifferently(world, at(states, upTo), noise);
        for (const state of states.slice(0, upTo + 1)) {
          const view = deepFreeze(observe(world, state));
          const here = earliestFinish(view, params);
          expect(earliestFinish(observe(other, state), params)).toEqual(here);
          expect(earliestFinish(view, params)).toEqual(here);
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);

  it('"最早"正好是现在的钟点加各项，各项都是不为负的整数', () => {
    fc.assert(
      fc.property(shiftArb, (input) => {
        const { world, states } = shiftOf(params, input);
        for (const state of states) {
          const { at: earliest, parts } = earliestFinish(observe(world, state), params);
          expect(earliest).toBe(state.minute + sum(Object.values(parts)));
          expect(Object.entries(parts).filter(([, minutes]) => !Number.isInteger(minutes) || minutes < 0)).toEqual([]);
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);

  it('逐项和另写的一份相同，等的分钟数在两头之间', () => {
    fc.assert(
      fc.property(shiftArb, (input) => {
        const { world, states } = shiftOf(params, input);
        for (const state of states.filter(({ ended }) => ended === null)) {
          const view = observe(world, state);
          const expected = reference(view, params);
          if (expected === null) continue;
          const { clean, wait, ...rest } = earliestFinish(view, params).parts;
          expect(rest).toEqual(expected.parts);
          expect(clean).toBeGreaterThanOrEqual(expected.clean.least);
          expect(clean).toBeLessThanOrEqual(expected.clean.most);
          expect(wait).toBeGreaterThanOrEqual(expected.wait.least);
          expect(wait).toBeLessThanOrEqual(expected.wait.most);
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);

  it('到 17:00 要放弃几间时：不早于枚举出来最早的一种，晚的不超过两间没做完的罚时', () => {
    fc.assert(
      fc.property(shiftArb, (input) => {
        const { world, states } = shiftOf(params, input);
        for (const state of states.filter(({ ended }) => ended === null)) {
          const view = observe(world, state);
          const best = bestGivingUp(view, params);
          if (best === null) continue;
          const { at: earliest } = earliestFinish(view, params);
          expect(earliest).toBeGreaterThanOrEqual(best.at);
          expect(earliest).toBeLessThanOrEqual(best.at + 2 * params.penalties.unfinished);
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);
});

describe('自检（固定种子）', () => {
  it('BUS_PARAMS 里余量读的每一项都和三档不同', () => {
    const odd = numbersUsedBySlack(BUS_PARAMS);
    for (const tier of TIERS) {
      const base = numbersUsedBySlack(PARAMS[tier]);
      expect(Object.keys(base)).toEqual(Object.keys(odd));
      expect(Object.keys(odd).filter((name) => odd[name] === base[name]), tier).toEqual([]);
    }
  });

  it('第 1 条碰得到：罚了时的、17:00 还有没做完的、今天不会摘牌的请勿打扰房、还没休息的', () => {
    const kinds = new Map<string, number>();
    const count = (kind: string, yes: boolean): void => {
      if (yes) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    };
    // 八间房的多做几班：还没休息就都做完了的少见。
    for (const [params, shifts] of [[standard, 60], [EIGHT_ROOMS, 150]] as const) {
      for (const { world, states } of fixedShifts(params, shifts)) {
        for (const state of states.filter((candidate) => wrapsUp(world, candidate))) {
          const { fine } = earliestFinish(observe(world, state), params).parts;
          const unfinished = state.minute >= params.shift.hardStop && state.rooms.some((room) => room.doneAt === null);
          count('一共', true);
          count('罚了时', fine > 0);
          count('17:00 还有没做完的', unfinished);
          count('今天不会摘牌', splitHung(recall(observe(world, state), params), params).forGood.length > 0);
          count('还没休息', !state.breakTaken);
        }
      }
    }
    for (const kind of ['一共', '罚了时', '17:00 还有没做完的', '今天不会摘牌', '还没休息']) {
      expect(kinds.get(kind) ?? 0, kind).toBeGreaterThanOrEqual(5);
    }
  });

  it('第 4 条比得到的局面不少，要补货的、要等的、折算过的、跨楼层的、半途停下的、罚过时限的都有', () => {
    let compared = 0;
    const seen = new Map<string, number>();
    for (const params of [standard, EIGHT_ROOMS]) {
      for (const { world, states } of fixedShifts(params, 60)) {
        for (const state of states.filter(({ ended }) => ended === null)) {
          const expected = reference(observe(world, state), params);
          if (expected === null) continue;
          compared++;
          for (const kind of expected.seen) seen.set(kind, (seen.get(kind) ?? 0) + 1);
        }
      }
    }
    expect(compared).toBeGreaterThan(1000);
    for (const kind of ['要补货', '要等', '折算过的请勿打扰房', '跨楼层', '半途停下', '时限罚过']) {
      expect(seen.get(kind) ?? 0, kind).toBeGreaterThanOrEqual(5);
    }
  });

  it('第 5 条比得到的局面不少，放弃了挂牌的、说了时刻的、不止一间的、还留下几间的都有；挑得不是最早的不到二十分之一', () => {
    let compared = 0;
    let later = 0;
    const seen = new Map<string, number>();
    for (const params of [standard, EIGHT_ROOMS]) {
      for (const { world, states } of fixedShifts(params, 150)) {
        for (const state of states.filter(({ ended }) => ended === null)) {
          const view = observe(world, state);
          const best = bestGivingUp(view, params);
          if (best === null) continue;
          compared++;
          if (earliestFinish(view, params).at > best.at) later++;
          const kinds = [
            ...(best.given.some((one) => one.hung && one.odds > 0) ? ['放弃了挂牌的'] : []),
            ...(best.given.some((one) => one.from !== null) ? ['放弃了说了时刻的'] : []),
            ...(best.given.filter((one) => !one.hung).length > 1 ? ['放弃了不止一间'] : []),
            ...(best.kept.some((one) => !one.hung) ? ['还留下几间'] : []),
          ];
          for (const kind of kinds) seen.set(kind, (seen.get(kind) ?? 0) + 1);
        }
      }
    }
    expect(compared).toBeGreaterThan(200);
    expect(later).toBeLessThan(compared / 20);
    for (const kind of ['放弃了挂牌的', '放弃了说了时刻的', '放弃了不止一间', '还留下几间']) {
      expect(seen.get(kind) ?? 0, kind).toBeGreaterThanOrEqual(5);
    }
  });

  it('最短的一圈真的比过顺序：11、12、13 楼各一间时，12 楼夹在中间要多坐一趟电梯', () => {
    const doors: Place[] = [
      { floor: 11, door: 3 },
      { floor: 12, door: 1 },
      { floor: 13, door: 2 },
    ];
    // 三趟电梯 12 分钟，每层进出各一次 2 × (3 + 1 + 2) = 12 分钟；照 11、12、13 的顺序走是 28。
    expect(shortestTour(standard.layout.servicePoint, doors, standard)).toBe(24);
    expect(shortestTour({ floor: 13, door: 3 }, [], standard)).toBe(7);
    // 停在最后一处的另算，最远的放在最后：12、13、11 楼是 1 + (1 + 4 + 2) + (2 + 4 + 3) = 17，12、11、13 楼是 18。
    // 只去 11 和 13 楼（第 0、2 位）：先 13 楼，(4 + 2) + (2 + 4 + 3) = 15，先 11 楼是 16。
    const routes = routesFrom(standard.layout.servicePoint, doors, standard);
    expect([at(routes, 0b111).out, at(routes, 0b101).out]).toEqual([17, 15]);
  });
});
