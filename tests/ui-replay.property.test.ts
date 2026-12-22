/**
 * 下班那一刻的回放（src/ui/replay.ts）的性质测试，三档和 ODD_PARAMS，带生成规则掷的事件（掷得密一些）。同一个世界里的几班
 * （tests/helpers/race.ts 的 runsIn）互相当对手：
 *
 * 1. 位置：日志里每一步开始和结束的时刻，人在那一步的起点和终点；打扫到一半时人在那间房的方块里；任意一分钟（含半路和两头以外）
 *    都有位置，不出平面图；关键点按时刻排，同一时刻的两个关键点在同一处（不会一下跳过去），两个关键点之间匀着往前走，不倒退。
 * 2. 房间：做完的到做完那一刻正好填满，以后一直满；做到一半就下班的停在零和六成之间；没开过门的一直空着；只增不减。做完几间
 *    和照日志重放的终态相同。
 * 3. 快慢：每一分钟折算的毫秒数严格往上走，一分钟比一分钟慢或一样，平常一秒 48 分钟，最后一秒 19 分钟；毫秒和分钟互逆，两头对得上。
 * 4. 说的话：从开工那一句起，按时刻，都在回放以内，两句至少隔 LINE_GAP 毫秒；没留下的那些，要么是还没看完就过时的，要么隔不开
 *    的地方有一句至少一样要紧的。每一句说的事都和日志、成绩单对得上；车开走时还没还完车的，一定说。
 * 5. 任意一分钟，正说着谁反超、追平时，和那一刻两边做完的间数对得上。
 * 6. 自检（固定种子）：每种话都说到了，两边都轮得到；有分几趟做的、做到一半下班的、路上停下的、白跑的。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { initial, PARAMS, type Minute, type Params, type RoomId, type State, type World } from '../src/engine';
import { floorGeometry, type FloorGeometry, type Point } from '../src/ui/floorGeometry';
import {
  doneBy,
  fillAt,
  lineAt,
  LINE_GAP,
  minuteAtMs,
  msAt,
  pointAt,
  raceOf,
  replayLines,
  type Race,
  type ReplayLine,
  type ReplaySide,
  type ReplayWho,
} from '../src/ui/replay';
import { lanePoint, type RouteSide } from '../src/ui/route';
import type { ScoreCard, VipRoom } from '../src/ui/settlement';
import { play } from './helpers/drive';
import { denseEvents, generateWithEvents } from './helpers/events';
import { ODD_PARAMS } from './helpers/params';
import { picksArb, RUNS, seedArb, TIERS, TIMEOUT } from './helpers/play';
import { pairsOf, runsIn } from './helpers/race';

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, denseEvents(PARAMS[tier])] as const),
  ['ODD_PARAMS', denseEvents(ODD_PARAMS)],
];
const takeOverArb = fc.nat({ max: 40 });
/** 今天那班车：从还早到赶不上都有。 */
const lineArb = fc.integer({ min: 200, max: 560 });
/** 一段里的几处，0 到 1，精确到千分之一。不用 fc.double：它抽出来的绝大多数是贴着 0 的极小的数，等于只查了开头。 */
const shareArb = fc.integer({ min: 0, max: 1000 }).map((thousandths) => thousandths / 1000);
const sharesArb = fc.array(shareArb, { minLength: 4, maxLength: 4 });
const SAMPLE_SEED = 20261222;

/** 照日志重放的终态：几点做完哪间，从这里取。 */
function stateOf(world: World, card: ScoreCard): State {
  return play(world, initial(world), ...card.log.map(({ action }) => action));
}

function vipsOf(world: World): VipRoom[] {
  return world.rooms.flatMap(({ id, vipDeadline }) => (vipDeadline === null ? [] : [{ room: id, deadline: vipDeadline }]));
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 坐标算下来的误差。 */
const NEAR = 1e-6;

/**
 * 逐分钟、逐个关键点查的地方很多，一处一个 expect 太慢：先把不对的收下来，查完一起断言是空的。
 */
type Report = (ok: boolean, label: () => string) => void;

function collect(run: (report: Report) => void): void {
  const problems: string[] = [];
  run((ok, label) => {
    if (!ok && problems.length < 5) problems.push(label());
  });
  expect(problems).toEqual([]);
}

function checkPlaces(
  report: Report,
  card: ScoreCard,
  side: ReplaySide,
  lane: RouteSide,
  geometry: FloorGeometry,
  shares: readonly number[],
): void {
  // 日志里每一步的起点和终点；打扫到一半时在房里。
  for (const { start, end, from, to } of card.log) {
    report(distance(pointAt(side, start), lanePoint(geometry, from, lane)) < NEAR, () => `${lane} 第 ${start} 分钟不在起点`);
    report(distance(pointAt(side, end), lanePoint(geometry, to, lane)) < NEAR, () => `${lane} 第 ${end} 分钟不在终点`);
  }
  for (const { room, from, to } of side.visits) {
    const box = geometry.rooms.find(({ id }) => id === room);
    if (box === undefined) throw new Error(`没有房间 ${room}`);
    const { x, y } = pointAt(side, (from + to) / 2);
    report(x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height, () => `第 ${(from + to) / 2} 分钟不在 ${room} 里`);
  }
  // 任意一分钟都有位置，不出平面图。
  const last = side.back;
  for (const share of [...shares, -0.1, 0, 1, 1.2]) {
    const { x, y } = pointAt(side, share * last);
    report(x >= 0 && x <= geometry.width && y >= 0 && y <= geometry.height, () => `第 ${share * last} 分钟在 (${x}, ${y})`);
  }
  report(distance(pointAt(side, -1), pointAt(side, 0)) === 0, () => '开工以前不在开工的地方');
  report(distance(pointAt(side, last + 100), pointAt(side, last)) === 0, () => '还完车以后还在动');
  // 关键点：按时刻；同一时刻在同一处；两个之间匀着往前走。
  const [low = 0, high = 1] = [...shares].sort((a, b) => a - b);
  side.keys.forEach((key, index) => {
    const next = side.keys[index + 1];
    if (next === undefined) return;
    report(next.at >= key.at, () => `第 ${index} 个关键点以后时刻倒退`);
    if (next.at === key.at) {
      report(distance(key.point, next.point) < NEAR, () => `第 ${key.at} 分钟一下跳过去`);
      return;
    }
    const at = (share: number): Point => pointAt(side, key.at + (next.at - key.at) * share);
    const [a, b] = [at(low), at(high)];
    report(distance(key.point, a) <= distance(key.point, b) + NEAR, () => `${key.at} 到 ${next.at} 倒退`);
    report(distance(b, next.point) <= distance(a, next.point) + NEAR, () => `${key.at} 到 ${next.at} 倒退`);
    // 走了几成的时间就走了几成的路，不停在原处再一下跳过去。
    const whole = distance(key.point, next.point);
    report(Math.abs(distance(key.point, a) - low * whole) < NEAR, () => `${key.at} 到 ${next.at} 走得不匀`);
    // 在两个关键点连成的直线上。
    report(
      Math.abs(distance(key.point, a) + distance(a, next.point) - distance(key.point, next.point)) < NEAR,
      () => `${key.at} 到 ${next.at} 走偏`,
    );
  });
}

function checkRooms(report: Report, world: World, card: ScoreCard, side: ReplaySide): void {
  const final = stateOf(world, card);
  const cleaned = final.rooms.flatMap(({ doneAt }) => (doneAt === null ? [] : [doneAt]));
  for (let minute = 0; minute <= side.back; minute++) {
    report(doneBy(side, minute) === cleaned.filter((at) => at <= minute).length, () => `第 ${minute} 分钟做完的间数`);
  }
  report(side.doneAt.length === cleaned.length, () => '做完的间数');
  for (const { id, doneAt, workDone } of final.rooms) {
    const fill = (minute: number): number => fillAt(side, id, minute);
    let before = 0;
    for (let minute = 0; minute <= side.back; minute++) {
      const now = fill(minute);
      report(now >= before - NEAR && now <= 1 + NEAR, () => `${id} 第 ${minute} 分钟填到 ${now}`);
      before = now;
    }
    const last = fill(side.back);
    if (doneAt !== null) {
      report(Math.abs(fill(doneAt) - 1) < NEAR && Math.abs(last - 1) < NEAR, () => `${id} 做完了没填满`);
      report(fill(doneAt - 0.5) < 1, () => `${id} 还没做完就填满了`);
    } else {
      // 做到一半就下班的填到六成，没开过门的空着。
      report(Math.abs(last - (workDone > 0 ? 0.6 : 0)) < NEAR, () => `${id} 没做完，填到 ${last}`);
    }
  }
}

function checkPace(report: Report, race: Race, shares: readonly number[]): void {
  const { table, end, you, rival } = race;
  report(table[0] === 0 && table.length === end + 1, () => '快慢表的首尾');
  const first = Math.min(you.back, rival.back);
  let slowest = 0;
  for (let minute = 0; minute < end; minute++) {
    const step = (table[minute + 1] ?? NaN) - (table[minute] ?? NaN);
    report(step > 0 && step >= slowest - NEAR, () => `第 ${minute} 分钟又快起来`);
    if (minute <= first - 100) report(Math.abs(step - 1000 / 48) < NEAR, () => `第 ${minute} 分钟不是平常的快慢`);
    if (minute >= first - 40) report(Math.abs(step - 1000 / 19) < NEAR, () => `第 ${minute} 分钟不是最慢`);
    slowest = step;
  }
  const total = table[end] ?? NaN;
  let before = 0;
  for (const share of [...shares].sort((a, b) => a - b)) {
    const minute = minuteAtMs(table, share * total);
    report(minute >= before, () => `${share * total} 毫秒倒退`);
    before = minute;
    report(Math.abs(msAt(table, minute) - share * total) < 1e-3, () => `${share * total} 毫秒折算不回来`);
    report(Math.abs(minuteAtMs(table, msAt(table, share * end)) - share * end) < NEAR, () => `第 ${share * end} 分钟折算不回来`);
  }
  report(minuteAtMs(table, 0) === 0 && minuteAtMs(table, total) === end, () => '首尾对不上');
}

/** 要紧的先后（replay.ts 的 WEIGHT，另写一份）：前面的先留。 */
const RANKS: readonly (readonly ReplayLine['kind'][])[] = [
  ['start', 'gone'],
  ['last', 'late', 'bus'],
  ['ahead'],
  ['onTime', 'split'],
  ['waited'],
  ['level'],
  ['wasted'],
];

function rankOf({ kind }: ReplayLine): number {
  return RANKS.findIndex((kinds) => kinds.includes(kind));
}

/** 谁反超、追平撑多少毫秒；别的话不会过时。 */
function holds(line: ReplayLine, table: readonly number[]): number {
  if (line.kind !== 'ahead' && line.kind !== 'level') return Number.POSITIVE_INFINITY;
  return msAt(table, line.until ?? table.length - 1) - msAt(table, line.at);
}

/** 一边：成绩单、回放和重放的终态。 */
interface Told {
  readonly card: ScoreCard;
  readonly side: ReplaySide;
}

/** 那一刻谁做完得多：1 是你，-1 是对手，0 一样多。 */
function lead(you: ReplaySide, rival: ReplaySide, minute: number): number {
  return Math.sign(doneBy(you, minute) - doneBy(rival, minute));
}

/** 这句话说的事对不对（文件开头第 4 条），照日志和成绩单另查一遍。 */
function factHolds(line: ReplayLine, you: Told, rival: Told, vips: readonly VipRoom[], bus: Minute, end: Minute): boolean {
  const sides = (who: ReplayWho): Told[] => (who === 'both' ? [you, rival] : [who === 'you' ? you : rival]);
  const others = (who: ReplayWho): Told[] => (who === 'both' ? [] : sides(who === 'you' ? 'rival' : 'you'));
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  switch (line.kind) {
    case 'start': {
      const [mine, theirs] = [you.card.log[0]?.action, rival.card.log[0]?.action];
      // 一样时只写一件；等待和补货这样的动作，只要是同一种就算一样。
      const alike = mine?.type === theirs?.type && (mine?.type !== 'service' || same(mine, theirs));
      return same(line.you, mine) && (alike ? line.rival === null : same(line.rival, theirs));
    }
    case 'split': {
      // 两边都真的在那以前（含）开始做这件事，是同一种动作时去的是不同的房间；晚的那一边正好在那一刻开始。
      const starts = ({ card }: Told, deed: unknown): Minute[] =>
        card.log.flatMap(({ start, action }) => (start <= line.at && same(action, deed) ? [start] : []));
      const [mine, theirs] = [starts(you, line.you), starts(rival, line.rival)];
      const differs = line.you.type === 'service' ? !same(line.you, line.rival) : line.you.type !== line.rival.type;
      return differs && mine.length > 0 && theirs.length > 0 && [...mine, ...theirs].includes(line.at);
    }
    case 'onTime':
    case 'late': {
      const kind = line.deadline === 'vip' ? 'vipLate' : 'rushLate';
      const deadline = line.kind === 'late' ? line.at : line.at + line.spare;
      const known = (card: ScoreCard): boolean =>
        line.deadline === 'vip'
          ? vips.some((vip) => vip.room === line.room && vip.deadline === deadline)
          : rushDeadline(card, line.room) === deadline;
      const late = ({ card }: Told): boolean => card.penaltyRooms[kind].includes(line.room);
      if (!sides(line.who).every(({ card }) => known(card))) return false;
      // 误了的说全：没说到的那一边没误。
      if (line.kind === 'late') return sides(line.who).every(late) && !others(line.who).some(late);
      return !sides(line.who).some(late) && line.spare >= 0 && line.spare <= 60;
    }
    case 'ahead':
    case 'level': {
      const side = line.who === 'you' ? 1 : -1;
      const now = lead(you.side, rival.side, line.at);
      if (now !== (line.kind === 'level' ? 0 : side)) return false;
      // 追平是从落后追上来的，反超的以前落后过。
      const earlier = Array.from({ length: line.at }, (_, minute) => lead(you.side, rival.side, minute));
      if (line.kind === 'level' ? earlier.at(-1) !== -side : !earlier.includes(-side)) return false;
      let until: Minute | null = null;
      for (let minute = line.at + 1; minute <= end && until === null; minute++) {
        if (lead(you.side, rival.side, minute) !== now) until = minute;
      }
      return line.until === until;
    }
    case 'bus':
      return (
        line.line === bus &&
        line.spare === 30 &&
        line.at === bus - 30 &&
        line.left === you.side.doneAt.length - doneBy(you.side, line.at) + you.card.penaltyRooms.unfinished.length &&
        you.side.back > line.at
      );
    case 'gone':
      return line.at === bus && you.side.back > bus;
    case 'wasted':
      return sides(line.who).every(({ card }) =>
        card.log.some(
          ({ end: at, outcome }) =>
            at === line.at &&
            (line.cause === 'knockRefused'
              ? outcome.type === 'knockRefused' && outcome.room === line.room
              : outcome.type === 'turnedBack' && outcome.reason === 'showerNoise' && outcome.room === line.room),
        ),
      );
    case 'waited':
      return sides(line.who).every(({ card }) => {
        // 那一段全是等待，正好这么久，前后都不是等待。
        const inside = card.log.filter(({ start, end: at }) => start >= line.at - line.minutes && at <= line.at && at > start);
        const [first, last] = [inside[0], inside.at(-1)];
        if (first === undefined || last === undefined) return false;
        const [before, after] = [card.log[card.log.indexOf(first) - 1], card.log[card.log.indexOf(last) + 1]];
        return (
          line.minutes >= 8 &&
          inside.every(({ action }) => action.type === 'wait') &&
          last.end === line.at &&
          first.start === line.at - line.minutes &&
          before?.action.type !== 'wait' &&
          after?.action.type !== 'wait'
        );
      });
    case 'last': {
      const lastOf = ({ card, side }: Told): Minute | null =>
        card.penaltyRooms.unfinished.length > 0 || side.doneAt.length === 0 ? null : Math.max(...side.doneAt);
      if (!sides(line.who).every((each) => lastOf(each) === line.at)) return false;
      if (line.who === 'both') return !line.also;
      // 说到一边时，另一边不在同一分钟；also 是另一边已经先做完了。
      return others(line.who).every((other) => {
        const at = lastOf(other);
        return at !== line.at && line.also === (at !== null && at < line.at);
      });
    }
  }
}

function checkLines(
  report: Report,
  race: Race,
  you: Told,
  rival: Told,
  vips: readonly VipRoom[],
  bus: Minute,
  params: Params,
): void {
  const { lines, table, end } = race;
  report(lines[0]?.kind === 'start' && lines[0].at === 0, () => '第一句不是开工');
  lines.forEach((line, index) => {
    const next = lines[index + 1];
    const label = (): string => JSON.stringify(line);
    report(line.at >= 0 && line.at <= end, () => `不在回放以内 ${label()}`);
    if (next !== undefined) report(msAt(table, next.at) - msAt(table, line.at) >= LINE_GAP, () => `隔得太近 ${label()}`);
    report(holds(line, table) >= LINE_GAP, () => `还没看完就过时 ${label()}`);
    report(factHolds(line, you, rival, vips, bus, end), () => `说得不对 ${label()}`);
  });
  report(lines.some(({ kind }) => kind === 'gone') === you.side.back > bus, () => '车开走了那一句');
  // 宽表里两句只要不在同一分钟就都留得下：拿它当全部的候选。没留下的都有理由。
  const wide = table.map((_, minute) => minute * LINE_GAP);
  const candidates = replayLines(you.card, rival.card, vips, bus, params, wide);
  const kept = new Set(lines.map((line) => JSON.stringify(line)));
  for (const candidate of candidates) {
    report(factHolds(candidate, you, rival, vips, bus, end), () => `说得不对 ${JSON.stringify(candidate)}`);
    if (kept.has(JSON.stringify(candidate)) || holds(candidate, table) < LINE_GAP) continue;
    const time = msAt(table, candidate.at);
    const closer = lines.some((line) => Math.abs(msAt(table, line.at) - time) < LINE_GAP && rankOf(line) <= rankOf(candidate));
    report(closer, () => `没说 ${JSON.stringify(candidate)}`);
  }
  // 误了时限的，候选里一定有，除非同一分钟有一样要紧的。
  const lateRooms = (card: ScoreCard): readonly RoomId[] => [...card.penaltyRooms.vipLate, ...card.penaltyRooms.rushLate];
  for (const room of new Set([...lateRooms(you.card), ...lateRooms(rival.card)])) {
    const deadline = vips.find((vip) => vip.room === room)?.deadline ?? rushDeadline(you.card, room) ?? rushDeadline(rival.card, room);
    const said = candidates.find(({ at }) => at === deadline);
    report(said !== undefined && rankOf(said) <= 1, () => `没说 ${room} 误了时限`);
  }
}

/** 这一班里前台催这间房的时限；没催过为 null。 */
function rushDeadline(card: ScoreCard, room: RoomId): Minute | null {
  for (const { events } of card.log) {
    for (const event of events) if (event.type === 'rushRequest' && event.room === room) return event.deadline;
  }
  return null;
}

/** 任意一分钟，正说着谁反超、追平时，和那一刻做完的间数对得上；别的话是最后一句不晚于那一刻的。 */
function checkMoments(report: Report, { lines, you, rival, end }: Race, shares: readonly number[]): void {
  const minutes = [...Array.from({ length: end + 1 }, (_, minute) => minute), ...shares.map((share) => share * end)];
  for (const minute of minutes) {
    const line = lineAt(lines, minute);
    const latest = lines.filter(({ at }) => at <= minute).at(-1);
    if (line === null) {
      // 空着只有一种情形：最后一句是反超或者追平，已经不是那样了。
      const stale = latest?.kind === 'ahead' || latest?.kind === 'level' ? latest.until : null;
      report(stale !== null && stale <= minute, () => `第 ${minute} 分钟空着`);
      continue;
    }
    report(line === latest, () => `第 ${minute} 分钟说的不是最后一句`);
    if (line.kind !== 'ahead' && line.kind !== 'level') continue;
    const expected = line.kind === 'level' ? 0 : line.who === 'you' ? 1 : -1;
    report(lead(you, rival, minute) === expected, () => `第 ${minute} 分钟不是这样 ${JSON.stringify(line)}`);
  }
}

const caseArb = fc.record({ seed: seedArb, picks: picksArb, takeOverAt: takeOverArb, line: lineArb, shares: sharesArb });

describe('回放：性质', () => {
  it.each(PARAM_SETS)(
    '%s：任意一分钟都有位置，两个关键点之间不倒退；做完的填满，没做完的不满',
    (_name, params) => {
      const geometry = floorGeometry(params);
      fc.assert(
        fc.property(caseArb, ({ seed, picks, takeOverAt, line, shares }) => {
          const world = generateWithEvents(seed, params);
          const cards = runsIn(world, picks, takeOverAt);
          for (const card of cards) {
            const race = raceOf(card, card, 'veteran', vipsOf(world), line, params, geometry);
            collect((report) => {
              checkPlaces(report, card, race.you, 'you', geometry, shares);
              checkPlaces(report, card, race.rival, 'veteran', geometry, shares);
              checkRooms(report, world, card, race.you);
            });
            expect([race.you.back, race.you.finish]).toEqual([card.score.finishMinute, card.score.equivalentFinish]);
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );

  it.each(PARAM_SETS)(
    '%s：快慢单调、首尾对得上；说的话隔得开、都对得上，任意一分钟说谁领先都和做完的间数一致',
    (_name, params) => {
      const geometry = floorGeometry(params);
      fc.assert(
        fc.property(caseArb, ({ seed, picks, takeOverAt, line, shares }) => {
          const world = generateWithEvents(seed, params);
          const vips = vipsOf(world);
          for (const [you, rival] of pairsOf(runsIn(world, picks, takeOverAt))) {
            const race = raceOf(you, rival, 'novice', vips, line, params, geometry);
            collect((report) => {
              checkPace(report, race, shares);
              checkLines(report, race, { card: you, side: race.you }, { card: rival, side: race.rival }, vips, line, params);
              checkMoments(report, race, shares);
            });
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('回放：自检', () => {
  it(
    '固定种子的样本里，每种话都说到了，两边都轮得到；有分几趟做的、做到一半下班的、路上停下的、白跑的',
    () => {
      const seen = new Set<string>();
      for (const [, params] of PARAM_SETS) {
        const geometry = floorGeometry(params);
        for (const { seed, picks, takeOverAt, line } of fc.sample(caseArb, { numRuns: RUNS / 4, seed: SAMPLE_SEED })) {
          const world = generateWithEvents(seed, params);
          const vips = vipsOf(world);
          for (const [you, rival] of pairsOf(runsIn(world, picks, takeOverAt))) {
            const race = raceOf(you, rival, 'novice', vips, line, params, geometry);
            for (const each of race.lines) {
              seen.add(each.kind);
              if ('who' in each) seen.add(`${each.kind}：${each.who}`);
              if ('deadline' in each) seen.add(`${each.kind}：${each.deadline}`);
              if ('cause' in each) seen.add(`${each.kind}：${each.cause}`);
              if ('until' in each) seen.add(`${each.kind}：${each.until === null ? '到最后' : '有尽头'}`);
              if (each.kind === 'last') seen.add(each.also ? '最后一间：晚的' : '最后一间：早的');
              if (each.kind === 'start') seen.add(each.rival === null ? '开工一样' : '开工不一样');
            }
            for (let minute = 0; minute <= race.end; minute++) if (lineAt(race.lines, minute) === null) seen.add('空着');
            const { visits, crosses } = race.you;
            if (visits.some(({ before }) => before > 0)) seen.add('分几趟');
            if (you.penaltyRooms.unfinished.some((room) => visits.some((visit) => visit.room === room))) seen.add('做到一半');
            if (you.log.some(({ events }) => events.some(({ type }) => type === 'extraTowels'))) seen.add('路上停下');
            if (crosses.length > 0) seen.add('白跑');
          }
        }
      }
      const kinds = RANKS.flat();
      const expected = [
        ...kinds,
        ...(['onTime', 'late', 'ahead', 'level', 'waited', 'last', 'wasted'] as const).flatMap((kind) => [`${kind}：you`, `${kind}：rival`]),
        ...['late：both', 'last：both', 'onTime：vip', 'onTime：rush', 'late：vip', 'late：rush'],
        ...['wasted：knockRefused', 'wasted：showerNoise'],
        ...['ahead：到最后', 'ahead：有尽头', 'level：有尽头', '最后一间：晚的', '最后一间：早的', '开工一样', '开工不一样'],
        ...['空着', '分几趟', '做到一半', '路上停下', '白跑'],
      ];
      expect(expected.filter((each) => !seen.has(each))).toEqual([]);
    },
    TIMEOUT,
  );
});
