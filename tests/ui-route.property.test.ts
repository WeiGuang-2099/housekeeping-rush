/**
 * 轨迹（src/ui/route.ts）的性质测试，三档和 ODD_PARAMS。轨迹有两种：随机合法序列做到结束（playShift 不限步数）；
 * 先随机走几步，再交给新手做到结束（policyChooser(novice, takeOverAt)，随机序列很少自己收工）。对终态的日志查：
 *
 * 1. 首尾相接：walk 一个接一个，第一个的 from 是 start，后一个的 from 是前一个的 to，最后一个的 to 是 end；
 *    结束的班次，start 和 end 都是服务间。
 * 2. 每个 walk 要么是同层相邻门位（门位差 1，时长 walkMinutesPerDoor），要么是乘电梯（两层的门位 0，时长 liftMinutes）；
 *    steps 的时刻不倒退：每一项的开始不早于上一项的结束。
 * 3. walk 的分钟数加起来等于 score(world, 终态).walkedMinutes。
 * 4. 结的个数等于结果是 cleaned 或 interrupted 的日志条数，截断的结（到下班也没做完，unfinished）等于 interrupted 的条数，
 *    结的房号顺序和这些日志一致；叉的个数和房号顺序同 knockRefused 的日志。这里的世界都没有事件（tests/helpers/events.ts 的 generateWithoutEvents 去掉了事件），
 *    带事件的世界上的性质在 tests/ui-settlement-events.property.test.tsx。
 * 5. 等待的分钟数加起来等于 waited 的分钟数之和；每个门位至多一个圆点；圆点个数等于等过的不同门位数。
 * 6. 画法（你和四个对手各一次）：首尾是 lanePoint(start)、lanePoint(end)；相邻两点横坐标相同或纵坐标相同；所有点都在 0 到 width、
 *    0 到 height 之间；结（连同半径）在它的房间方块里，做完的照先后从 1 数，截断的不写数字；叉在走廊里、位于门和这一边的
 *    车道之间；画出的结、叉、圆点个数和模型相同。
 * 7. 两条线错开（docs/DESIGN.md 的"两条线错开"）：同一条路线两边画出来，点一样多；结心不重合（对手的在右边，隔开两个
 *    结的半径以上）；走廊上的横段不共线（对手的在下面，至少隔 8）；竖段（电梯旁、进房间）横坐标不同（对手的在右边，
 *    至少隔 10）。四个对手的偏移相同（tests/ui-route.test.ts），拿老手查。
 * 8. 自检（fc.sample 配固定种子）：走到了乘电梯、截断的结、敲门被拒、同一个门位等过不止一次、在服务间等待、在房门口等待、
 *    打电话、补货、强制下班、自己收工。ODD_PARAMS 不要求自己收工：光打扫就超过一整班，谁都不会在 17:00 前收工
 *    （同 tests/ui-preview.property.test.ts 开头第 4 条）。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PARAMS, score, type LogEntry, type Params, type Place, type State, type World } from '../src/engine';
import { novice } from '../src/policies/novice';
import { floorGeometry, placePoint } from '../src/ui/floorGeometry';
import { KNOT_RADIUS, lanePoint, RIVALS, routeDrawing, routeOf, type RouteSide, type RouteStep } from '../src/ui/route';
import { generateWithoutEvents } from './helpers/events';
import { ODD_PARAMS } from './helpers/params';
import { lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIMEOUT, TIERS } from './helpers/play';

/** 图上可能有的每一条线：你，和四个对手。 */
const LINES: readonly RouteSide[] = ['you', ...RIVALS];
const takeOverArb = fc.nat({ max: 40 });
const SAMPLE_SEED = 20261128;

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

/** 两种轨迹的终态：随机合法序列做到结束；先随机走 takeOverAt 步，再交给新手。 */
function finals(world: World, picks: readonly number[], takeOverAt: number): State[] {
  return [
    lastOf(playShift(world, picks).states),
    lastOf(playShift(world, picks, Number.POSITIVE_INFINITY, policyChooser(novice, takeOverAt)).states),
  ];
}

function samePlace(a: Place, b: Place): boolean {
  return a.floor === b.floor && a.door === b.door;
}

/** 一项的开始和结束：叉只有一个时刻。 */
function spanOf(step: RouteStep): readonly [number, number] {
  return step.kind === 'cross' ? [step.at, step.at] : [step.start, step.end];
}

/** 打扫的房号（结果是 cleaned 或 interrupted 的日志）和其中截断的条数。 */
function cleanings(log: readonly LogEntry[]): { readonly rooms: number[]; readonly cut: number } {
  const rooms: number[] = [];
  let cut = 0;
  for (const { outcome } of log) {
    if (outcome.type === 'cleaned' || outcome.type === 'interrupted') rooms.push(outcome.room);
    if (outcome.type === 'interrupted') cut++;
  }
  return { rooms, cut };
}

/** 检查一个终态的轨迹，见文件开头第 1 到 7 条。 */
function checkRoute(world: World, final: State): void {
  const { params } = world;
  const label = `${world.seed} ${final.minute} 分钟`;
  const route = routeOf(final.log, params);
  const walks = route.steps.flatMap((step) => (step.kind === 'walk' ? [step] : []));

  // 1. 首尾相接。
  let here = route.start;
  for (const step of walks) {
    expect(step.from, label).toStrictEqual(here);
    here = step.to;
  }
  expect(here, label).toStrictEqual(route.end);
  expect(route.start, label).toStrictEqual(params.layout.servicePoint);
  expect(route.end, label).toStrictEqual(params.layout.servicePoint);

  // 2. 每一步走动是同层相邻门位或者乘电梯；时刻不倒退。
  const { walkMinutesPerDoor, liftMinutes } = params.layout;
  for (const step of walks) {
    const duration = step.end - step.start;
    if (step.from.floor === step.to.floor) {
      expect(Math.abs(step.from.door - step.to.door), label).toBe(1);
      expect(duration, label).toBe(walkMinutesPerDoor);
    } else {
      expect([step.from.door, step.to.door], label).toEqual([0, 0]);
      expect(duration, label).toBe(liftMinutes);
    }
  }
  let clock = Number.NEGATIVE_INFINITY;
  for (const step of route.steps) {
    const [start, end] = spanOf(step);
    expect(start, label).toBeGreaterThanOrEqual(clock);
    expect(end, label).toBeGreaterThanOrEqual(start);
    clock = end;
  }

  // 3. 步行分钟。
  expect(walks.reduce((sum, step) => sum + step.end - step.start, 0), label).toBe(score(world, final).walkedMinutes);

  // 4. 结和叉。
  const knots = route.steps.flatMap((step) => (step.kind === 'knot' ? [step] : []));
  const crosses = route.steps.flatMap((step) => (step.kind === 'cross' ? [step] : []));
  const cleaned = cleanings(final.log);
  expect(knots.map((knot) => knot.room), label).toEqual(cleaned.rooms);
  expect(knots.filter((knot) => knot.ending === 'unfinished').length, label).toBe(cleaned.cut);
  expect(crosses.map((cross) => cross.room), label).toEqual(
    final.log.flatMap(({ outcome }) => (outcome.type === 'knockRefused' ? [outcome.room] : [])),
  );

  // 5. 等待。
  const waited = final.log.filter((entry) => entry.outcome.type === 'waited');
  const waitedMinutes = waited.reduce((sum, entry) => sum + (entry.outcome.type === 'waited' ? entry.outcome.minutes : 0), 0);
  expect(route.waits.reduce((sum, wait) => sum + wait.minutes, 0), label).toBe(waitedMinutes);
  const distinct = waited.filter((entry, index) => waited.findIndex((other) => samePlace(other.to, entry.to)) === index);
  expect(route.waits.map((wait) => wait.place), label).toStrictEqual(distinct.map((entry) => entry.to));

  // 6. 画法。
  const geometry = floorGeometry(params);
  for (const side of LINES) {
    const drawing = routeDrawing(route, geometry, side);
    const sideLabel = `${label} ${side}`;
    expect(drawing.points[0], sideLabel).toStrictEqual(lanePoint(geometry, route.start, side));
    expect(lastOf(drawing.points), sideLabel).toStrictEqual(lanePoint(geometry, route.end, side));
    for (let i = 1; i < drawing.points.length; i++) {
      const a = drawing.points[i - 1];
      const b = drawing.points[i];
      if (a === undefined || b === undefined) throw new Error('下标越界');
      expect(a.x === b.x || a.y === b.y, `${sideLabel} 第 ${i} 点`).toBe(true);
    }
    for (const point of drawing.points) {
      expect(point.x, sideLabel).toBeGreaterThanOrEqual(0);
      expect(point.x, sideLabel).toBeLessThanOrEqual(geometry.width);
      expect(point.y, sideLabel).toBeGreaterThanOrEqual(0);
      expect(point.y, sideLabel).toBeLessThanOrEqual(geometry.height);
    }
    for (const knot of drawing.knots) {
      const box = geometry.rooms.find((candidate) => candidate.id === knot.room);
      if (box === undefined) throw new Error(`平面图里没有 ${knot.room}`);
      expect(knot.center.x - KNOT_RADIUS, sideLabel).toBeGreaterThan(box.x);
      expect(knot.center.x + KNOT_RADIUS, sideLabel).toBeLessThan(box.x + box.width);
      expect(knot.center.y - KNOT_RADIUS, sideLabel).toBeGreaterThan(box.y);
      expect(knot.center.y + KNOT_RADIUS, sideLabel).toBeLessThan(box.y + box.height);
    }
    for (const cross of drawing.crosses) {
      const box = geometry.rooms.find((candidate) => candidate.id === cross.room);
      if (box === undefined) throw new Error(`平面图里没有 ${cross.room}`);
      const corridor = placePoint(geometry, box.place).y;
      const door = box.y < corridor ? box.y + box.height : box.y;
      const lane = lanePoint(geometry, box.place, side).y;
      expect(Math.min(door, lane) < cross.center.y && cross.center.y < Math.max(door, lane), sideLabel).toBe(true);
    }
    let done = 0;
    const numbers = final.log.flatMap(({ outcome }): (number | null)[] => {
      if (outcome.type === 'interrupted') return [null];
      return outcome.type === 'cleaned' ? [(done += 1)] : [];
    });
    expect(drawing.knots.map((knot) => knot.order), sideLabel).toEqual(numbers);
    expect(drawing.knots, sideLabel).toHaveLength(knots.length);
    expect(drawing.crosses, sideLabel).toHaveLength(crosses.length);
    expect(drawing.waits, sideLabel).toHaveLength(route.waits.length);
  }

  // 7. 两条线错开：同一条路线两边画出来，结心不重合，走廊上的横段不共线，竖段（电梯旁、进房间）横坐标不同。
  const you = routeDrawing(route, geometry, 'you');
  const rival = routeDrawing(route, geometry, 'veteran');
  expect(rival.points.length, label).toBe(you.points.length);
  for (const [index, knot] of you.knots.entries()) {
    const other = rival.knots[index];
    if (other === undefined) throw new Error('两边的结一样多');
    expect(other.center.x - knot.center.x, label).toBeGreaterThan(2 * KNOT_RADIUS);
  }
  for (let i = 1; i < you.points.length; i++) {
    const [a, b, c, d] = [you.points[i - 1], you.points[i], rival.points[i - 1], rival.points[i]];
    if (a === undefined || b === undefined || c === undefined || d === undefined) throw new Error('两边的点一样多');
    if (a.y === b.y && a.x !== b.x) expect(c.y === d.y && c.y - a.y >= 8, `${label} 第 ${i} 段横的`).toBe(true);
    if (a.x === b.x && a.y !== b.y) expect(c.x === d.x && c.x - a.x >= 10, `${label} 第 ${i} 段竖的`).toBe(true);
  }
}

describe('轨迹：性质', () => {
  it.each(PARAM_SETS)(
    '%s：随机序列和新手接手的终态，轨迹首尾相接、逐门位走、步行分钟和记号的个数对得上，画出来的点横平竖直、都在图里',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, takeOverArb, (seed, picks, takeOverAt) => {
          const world = generateWithoutEvents(seed, params);
          for (const final of finals(world, picks, takeOverAt)) {
            expect(final.ended).not.toBeNull();
            checkRoute(world, final);
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

/** 一个终态走到了哪些情形（文件开头第 8 条）。 */
function featuresOf(world: World, final: State): Set<string> {
  const found = new Set<string>();
  const route = routeOf(final.log, world.params);
  if (route.steps.some((step) => step.kind === 'walk' && step.from.floor !== step.to.floor)) found.add('乘电梯');
  if (route.steps.some((step) => step.kind === 'knot' && step.ending === 'unfinished')) found.add('截断的结');
  if (route.steps.some((step) => step.kind === 'cross')) found.add('敲门被拒');
  const waited = final.log.filter((entry) => entry.outcome.type === 'waited');
  if (waited.some((entry, index) => waited.findIndex((other) => samePlace(other.to, entry.to)) !== index)) {
    found.add('同一个门位等过不止一次');
  }
  if (waited.some((entry) => entry.to.door === 0)) found.add('在服务间等待');
  if (waited.some((entry) => entry.to.door !== 0)) found.add('在房门口等待');
  if (final.log.some((entry) => entry.outcome.type === 'called')) found.add('打电话');
  if (final.log.some((entry) => entry.outcome.type === 'restocked')) found.add('补货');
  if (final.ended === 'hardStop') found.add('强制下班');
  if (final.ended === 'returned') found.add('自己收工');
  return found;
}

const EVERY_FEATURE = [
  '乘电梯',
  '截断的结',
  '敲门被拒',
  '同一个门位等过不止一次',
  '在服务间等待',
  '在房门口等待',
  '打电话',
  '补货',
  '强制下班',
  '自己收工',
];

describe('轨迹：自检', () => {
  it.each(PARAM_SETS)(
    '%s：固定种子的样本走到了各种情形（ODD_PARAMS 不要求自己收工）',
    (name, params) => {
      const found = new Set<string>();
      const samples = fc.sample(fc.tuple(seedArb, picksArb, takeOverArb), { numRuns: RUNS, seed: SAMPLE_SEED });
      for (const [seed, picks, takeOverAt] of samples) {
        const world = generateWithoutEvents(seed, params);
        for (const final of finals(world, picks, takeOverAt)) for (const feature of featuresOf(world, final)) found.add(feature);
      }
      const expected = name === 'ODD_PARAMS' ? EVERY_FEATURE.filter((feature) => feature !== '自己收工') : EVERY_FEATURE;
      expect([...found].sort()).toEqual(expect.arrayContaining(expected));
      expect(expected.filter((feature) => !found.has(feature))).toEqual([]);
    },
    TIMEOUT,
  );
});
