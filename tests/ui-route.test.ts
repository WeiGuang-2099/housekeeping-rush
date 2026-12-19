/**
 * 轨迹（src/ui/route.ts）的单元测试：
 *
 * 1. routeOf：同层、跨层（乘电梯）、ODD_PARAMS 下的分钟数；敲门被拒是叉，被拒后再来做完的叉和结都有；17:00 截断的结；
 *    同一个门位整班的等待合成一项；打电话、补货、休息、还车不加记号；空日志；不首尾相接、步行分钟对不上的日志抛错；纯函数。
 * 2. lanePoint：两条线怎么错开，关系钉死（docs/DESIGN.md 的"两条线错开"）：每个门位上你在上、新手在下，相隔至少 8，都在走廊里；
 *    门位 0 处你在左、新手在右，相隔至少 10，乘电梯的两段竖线分得开，都在电梯和门位 1 的房间之间；门位 1 起你在左、新手在右，
 *    相隔超过两个结的半径（两个结碰不到），加上结的半径都不出这个门位的房间方块。标准档和 ODD_PARAMS 的每个门位都查。
 * 3. routeDrawing：折线的点按 steps 的顺序；结在房间方块里、竖直居中；叉在门外 CROSS_GAP 处（上排、下排各一例）；
 *    结从 1 数；等待的圆点在门位的点上，半径是 waitRadius。标准档和 ODD_PARAMS 各一份。
 *    全知和新手两条对手的线不同时画，偏移相同：每个门位上 lanePoint 一样，同一条路线画出来一样。
 * 4. waitRadius；SIDES、RIVALS、ROUTE_SHOWN 的名单；shownSides（三种显示乘两种对手）。
 *
 * 标准档的数值：门位间步行 1 分钟，电梯 4 分钟，续住房 15 分钟。坐标从 placePoint、lanePoint 和房间方块算，不写死数。
 * 受控世界里没写到的房间都是整班不摘牌的请勿打扰房。
 */

import { describe, expect, it } from 'vitest';
import { cleanMinutes, initial, PARAMS, type LogEntry, type Params, type Place, type RoomId } from '../src/engine';
import { floorGeometry, placePoint, type FloorGeometry, type RoomBox } from '../src/ui/floorGeometry';
import {
  CROSS_GAP,
  KNOT_RADIUS,
  lanePoint,
  RIVALS,
  ROUTE_SHOWN,
  routeDrawing,
  routeOf,
  shownSides,
  SIDES,
  waitRadius,
  type Route,
  type RouteStep,
  type Side,
} from '../src/ui/route';
import { act, errorOf, play, waitUntil } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze, objectsIn } from './helpers/play';
import { cutGame, refusedGame } from './helpers/settlement';
import { controlledWorld, stayover } from './helpers/world';

const STANDARD = PARAMS.standard;
const SERVICE: Place = STANDARD.layout.servicePoint;

/** 一步走动。 */
function walk(from: Place, to: Place, start: number, end: number): RouteStep {
  return { kind: 'walk', from, to, start, end };
}

/** 房间 room 的方块。 */
function boxOf(geometry: FloorGeometry, room: RoomId): RoomBox {
  const box = geometry.rooms.find((candidate) => candidate.id === room);
  if (box === undefined) throw new Error(`平面图里没有 ${room}`);
  return box;
}

describe('routeOf', () => {
  it('同层：逐个门位走到 1204（12 楼门位 2），再在房间里打一个结；起点是服务间，终点是 1204 的门位', () => {
    const world = controlledWorld({ 1204: stayover() });
    const state = play(world, initial(world), act.service(1204));
    const route = routeOf(state.log, world.params);
    expect(route.steps).toStrictEqual([
      walk({ floor: 12, door: 0 }, { floor: 12, door: 1 }, 0, 1),
      walk({ floor: 12, door: 1 }, { floor: 12, door: 2 }, 1, 2),
      { kind: 'knot', room: 1204, place: { floor: 12, door: 2 }, start: 2, end: 17, cut: false },
    ]);
    expect(route.start).toStrictEqual(SERVICE);
    expect(route.end).toStrictEqual({ floor: 12, door: 2 });
    expect(route.waits).toEqual([]);
  });

  it('跨层：第一步是乘电梯（12 楼门位 0 到 13 楼门位 0，4 分钟），再走三步到 1305 的门位 3，结从 7 开始', () => {
    const world = controlledWorld({ 1305: stayover() });
    const route = routeOf(play(world, initial(world), act.service(1305)).log, world.params);
    expect(route.steps).toStrictEqual([
      walk({ floor: 12, door: 0 }, { floor: 13, door: 0 }, 0, 4),
      walk({ floor: 13, door: 0 }, { floor: 13, door: 1 }, 4, 5),
      walk({ floor: 13, door: 1 }, { floor: 13, door: 2 }, 5, 6),
      walk({ floor: 13, door: 2 }, { floor: 13, door: 3 }, 6, 7),
      { kind: 'knot', room: 1305, place: { floor: 13, door: 3 }, start: 7, end: 22, cut: false },
    ]);
  });

  it('ODD_PARAMS：电梯 3 分钟（5 楼到 3 楼），每个门位 2 分钟，结从 7 开始，打扫的分钟数从参数读', () => {
    const world = controlledWorld({ 303: stayover() }, { params: ODD_PARAMS });
    const route = routeOf(play(world, initial(world), act.service(303)).log, ODD_PARAMS);
    expect(route.steps).toStrictEqual([
      walk({ floor: 5, door: 0 }, { floor: 3, door: 0 }, 0, 3),
      walk({ floor: 3, door: 0 }, { floor: 3, door: 1 }, 3, 5),
      walk({ floor: 3, door: 1 }, { floor: 3, door: 2 }, 5, 7),
      { kind: 'knot', room: 303, place: { floor: 3, door: 2 }, start: 7, end: 7 + cleanMinutes('stayover', 'normal', ODD_PARAMS), cut: false },
    ]);
    expect(route.start).toStrictEqual(ODD_PARAMS.layout.servicePoint);
  });

  it('敲门被拒：第一步只有一个叉（2 分到门口），没有结；整局是先叉后结', () => {
    const { world, state } = refusedGame();
    const first = routeOf(state.log.slice(0, 1), world.params);
    expect(first.steps.filter((step) => step.kind !== 'walk')).toStrictEqual([
      { kind: 'cross', room: 1203, place: { floor: 12, door: 2 }, at: 2 },
    ]);
    const marks = routeOf(state.log, world.params).steps.filter((step) => step.kind !== 'walk');
    expect(marks.map((step) => step.kind)).toEqual(['cross', 'knot']);
    expect(marks[1]).toMatchObject({ kind: 'knot', room: 1203, start: 105, end: 120, cut: false });
  });

  it('做到 17:00 停下：cutGame 的 1201 是结，cut 为 true，从 501 到 17:00', () => {
    const { world, state } = cutGame();
    const knots = routeOf(state.log, world.params).steps.filter((step) => step.kind === 'knot');
    expect(knots).toStrictEqual([
      { kind: 'knot', room: 1201, place: { floor: 12, door: 1 }, start: 501, end: world.params.shift.hardStop, cut: true },
    ]);
  });

  it('等待按门位整班合并：服务间 2 + 4 分钟，1204 门口 3 + 2 分钟；每个门位一项，按第一次等的先后', () => {
    const world = controlledWorld({ 1204: stayover() });
    const state = play(
      world,
      initial(world),
      act.wait(2),
      act.service(1204),
      act.wait(3),
      act.wait(2),
      act.restock(),
      act.wait(4),
    );
    expect(state.log[1]).toMatchObject({ end: 19 });
    expect(routeOf(state.log, world.params).waits).toStrictEqual([
      { place: SERVICE, minutes: 6, first: 0 },
      { place: { floor: 12, door: 2 }, minutes: 5, first: 19 },
    ]);
  });

  it('打电话、补货、休息、还车不加记号，只多出走回服务间的几段', () => {
    const world = controlledWorld({ 1204: stayover() });
    const back = [walk({ floor: 12, door: 2 }, { floor: 12, door: 1 }, 0, 0), walk({ floor: 12, door: 1 }, SERVICE, 0, 0)];
    // 1204 在 17 做完，打电话（17 到 19），回服务间补货（19 出发，20、21 到门位 1、0）。
    const restocked = play(world, initial(world), act.service(1204), act.call(), act.restock());
    expect(routeOf(restocked.log, world.params).steps.slice(3)).toStrictEqual([
      { ...back[0], start: 19, end: 20 },
      { ...back[1], start: 20, end: 21 },
    ]);
    expect(routeOf(restocked.log, world.params).steps).toHaveLength(5);
    // 在 1204 门口等到 118，回服务间休息（118 出发，120 到），收工不走路。
    const finished = play(world, waitUntil(world, play(world, initial(world), act.service(1204)), 118), act.break(), act.finish());
    const route = routeOf(finished.log, world.params);
    expect(route.steps.map((step) => step.kind)).toEqual(['walk', 'walk', 'knot', 'walk', 'walk']);
    expect(route.steps.slice(3)).toStrictEqual([
      { ...back[0], start: 118, end: 119 },
      { ...back[1], start: 119, end: 120 },
    ]);
    expect(route.end).toStrictEqual(SERVICE);
  });

  it('从班次中间截一段日志：起点是这一段第一条日志的 from，不是服务间', () => {
    const world = controlledWorld({ 1204: stayover() });
    const { log } = play(world, initial(world), act.service(1204), act.restock());
    const route = routeOf(log.slice(1), world.params);
    expect(route.start).toStrictEqual({ floor: 12, door: 2 });
    expect(route.end).toStrictEqual(SERVICE);
    expect(route.steps.map((step) => step.kind)).toEqual(['walk', 'walk']);
  });

  it('空日志：起点和终点都是服务间，没有 steps 和 waits', () => {
    expect(routeOf([], STANDARD)).toStrictEqual({ start: SERVICE, end: SERVICE, steps: [], waits: [] });
    expect(routeOf([], ODD_PARAMS).start).toStrictEqual(ODD_PARAMS.layout.servicePoint);
  });

  it('坏日志抛错：第二条的起点不是第一条的终点；一条的步行分钟和 walkPath 对不上', () => {
    const world = controlledWorld({ 1204: stayover() });
    const { log } = play(world, initial(world), act.service(1204), act.restock());
    const [first, second] = log;
    if (first === undefined || second === undefined) throw new Error('日志少于两条');
    const jumped: LogEntry[] = [first, { ...second, from: { floor: 12, door: 3 } }];
    expect(errorOf(() => routeOf(jumped, world.params))).toBe('轨迹：第 1 条日志的起点不是上一条的终点');
    const longer: LogEntry[] = [{ ...first, walk: first.walk + 1 }, second];
    expect(errorOf(() => routeOf(longer, world.params))).toBe('轨迹：第 0 条日志的步行分钟和 walkPath 对不上');
  });

  it('有事件的日志条目抛错（轨迹图要到事件进界面时再定怎么画）：带着事件记录的，到了门口没进去的', () => {
    const towels = controlledWorld({ 1204: stayover() }, { events: [{ type: 'extraTowels', at: 0 }] });
    const withTowels = play(towels, initial(towels), act.service(1204)).log;
    expect(errorOf(() => routeOf(withTowels, towels.params))).toBe('轨迹：第 0 条日志里有事件，轨迹图要到事件进界面时再定怎么画');
    const shower = controlledWorld({ 1204: stayover() }, { events: [{ type: 'showerNoise', room: 1204 }] });
    const turnedBack = play(shower, initial(shower), act.restock(), act.service(1204)).log;
    expect(errorOf(() => routeOf(turnedBack, shower.params))).toBe('轨迹：第 1 条日志里有事件，轨迹图要到事件进界面时再定怎么画');
    // 对照：同样的走法，世界里没有事件时照常画。
    const quiet = controlledWorld({ 1204: stayover() });
    expect(() => routeOf(play(quiet, initial(quiet), act.restock(), act.service(1204)).log, quiet.params)).not.toThrow();
  });

  it('纯函数：深度冻结的日志照样算，每次返回新对象，不和日志共用对象', () => {
    const { world, state } = refusedGame();
    const log = deepFreeze([...state.log]);
    const route = routeOf(log, world.params);
    const again = routeOf(log, world.params);
    expect(again).toStrictEqual(route);
    expect(again).not.toBe(route);
    const shared = [...objectsIn(route)].filter((node) => objectsIn(log).has(node));
    expect(shared).toEqual([]);
    expect([...objectsIn(route)].filter((node) => objectsIn(again).has(node))).toEqual([]);
  });
});

/** 平面图上的每个门位（每层从门位 0 到最后一个门位）。 */
function placesOf(geometry: FloorGeometry): Place[] {
  return geometry.floors.flatMap((band) => Array.from({ length: band.doors + 1 }, (_, door) => ({ floor: band.floor, door })));
}

describe('lanePoint：两条线怎么错开', () => {
  const sets = [
    ['标准档', STANDARD],
    ['ODD_PARAMS', ODD_PARAMS],
  ] as const;

  it.each(sets)('%s：每个门位上你在上、新手在下，相隔至少 8；两边都在走廊里（中线上下 20 以内）', (_name, params) => {
    const geometry = floorGeometry(params);
    const places = placesOf(geometry);
    expect(places.length).toBeGreaterThan(8);
    for (const place of places) {
      const you = lanePoint(geometry, place, 'you');
      const novice = lanePoint(geometry, place, 'novice');
      expect(novice.y - you.y, JSON.stringify(place)).toBeGreaterThanOrEqual(8);
      const corridor = placePoint(geometry, place).y;
      for (const point of [you, novice]) expect(Math.abs(point.y - corridor), JSON.stringify(place)).toBeLessThan(20);
    }
  });

  it.each(sets)('%s：门位 0 处你在左、新手在右，相隔至少 10（乘电梯的两段竖线分得开）；都在电梯方块的右边和门位 1 的房间方块的左边之间', (_name, params) => {
    const geometry = floorGeometry(params);
    const liftRight = Math.max(...geometry.lift.map((segment) => segment.x + segment.width));
    const roomLeft = Math.min(...geometry.rooms.filter((box) => box.place.door === 1).map((box) => box.x));
    for (const band of geometry.floors) {
      const place = { floor: band.floor, door: 0 };
      const you = lanePoint(geometry, place, 'you');
      const novice = lanePoint(geometry, place, 'novice');
      expect(novice.x - you.x, String(band.floor)).toBeGreaterThanOrEqual(10);
      for (const { x } of [you, novice]) {
        expect(x).toBeGreaterThan(liftRight);
        expect(x).toBeLessThan(roomLeft);
      }
    }
  });

  it.each(sets)('%s：门位 1 起你在左、新手在右，相隔超过两个结的半径（两个结碰不到）；加上结的半径都不出这个门位的房间方块', (_name, params) => {
    const geometry = floorGeometry(params);
    for (const box of geometry.rooms) {
      const you = lanePoint(geometry, box.place, 'you');
      const novice = lanePoint(geometry, box.place, 'novice');
      expect(novice.x - you.x, String(box.id)).toBeGreaterThan(2 * KNOT_RADIUS);
      for (const { x } of [you, novice]) {
        expect(x - KNOT_RADIUS).toBeGreaterThan(box.x);
        expect(x + KNOT_RADIUS).toBeLessThan(box.x + box.width);
      }
    }
  });

  it.each(sets)('%s：全知的偏移和新手的一样（两条对手的线不同时画）：每个门位上 lanePoint 相同，和你的不同', (_name, params) => {
    const geometry = floorGeometry(params);
    for (const place of placesOf(geometry)) {
      const oracle = lanePoint(geometry, place, 'oracle');
      expect(oracle, JSON.stringify(place)).toStrictEqual(lanePoint(geometry, place, 'novice'));
      expect(oracle, JSON.stringify(place)).not.toStrictEqual(lanePoint(geometry, place, 'you'));
    }
  });

  it('同一条路线两边画出来：结心不重合（新手的在右边，隔开两个半径以上），走廊上的横段不共线（新手的在下面），竖段横坐标不同', () => {
    const world = controlledWorld({ 1201: stayover(), 1305: stayover({ availableFrom: 100 }) });
    const state = play(world, initial(world), act.service(1201), act.service(1305), act.restock());
    const geometry = floorGeometry(world.params);
    const route = routeOf(state.log, world.params);
    const you = routeDrawing(route, geometry, 'you');
    const novice = routeDrawing(route, geometry, 'novice');
    expect(you.knots).toHaveLength(1);
    for (const [index, knot] of you.knots.entries()) {
      const other = novice.knots[index];
      if (other === undefined) throw new Error('两边的结一样多');
      expect(other.center.x - knot.center.x).toBeGreaterThan(2 * KNOT_RADIUS);
      expect(other.center.y).toBe(knot.center.y);
    }
    let horizontal = 0;
    let vertical = 0;
    for (let i = 1; i < you.points.length; i++) {
      const [a, b, c, d] = [you.points[i - 1], you.points[i], novice.points[i - 1], novice.points[i]];
      if (a === undefined || b === undefined || c === undefined || d === undefined) throw new Error('两边的点一样多');
      if (a.y === b.y && a.x !== b.x) {
        horizontal++;
        expect(c.y).toBe(d.y);
        expect(c.y - a.y).toBeGreaterThanOrEqual(8);
      }
      if (a.x === b.x && a.y !== b.y) {
        vertical++;
        expect(c.x).toBe(d.x);
        expect(c.x - a.x).toBeGreaterThanOrEqual(10);
      }
    }
    // 走了两层的走廊、乘了电梯、进了房间也敲了门：横段和竖段都有。
    expect(horizontal).toBeGreaterThan(2);
    expect(vertical).toBeGreaterThan(2);
  });
});

/** route 照规则画出来的折线：lanePoint(start)、每个走动的 lanePoint(to)，结和叉是 center 再回 lanePoint。 */
function expectedPoints(route: Route, geometry: FloorGeometry, side: Side, centers: readonly { x: number; y: number }[]): { x: number; y: number }[] {
  const points = [lanePoint(geometry, route.start, side)];
  let mark = 0;
  for (const step of route.steps) {
    if (step.kind === 'walk') {
      points.push(lanePoint(geometry, step.to, side));
    } else {
      const center = centers[mark];
      if (center === undefined) throw new Error('记号的中心不够');
      mark++;
      points.push(center, lanePoint(geometry, step.place, side));
    }
  }
  return points;
}

describe('routeDrawing', () => {
  it.each([
    ['标准档', STANDARD, 1204],
    ['ODD_PARAMS', ODD_PARAMS, 303],
  ] as const)('%s：折线的点按 steps 的顺序；结在方块里、竖直居中、横坐标是 lanePoint 的，从 1 数；圆点在门位的点上', (_name, params, room) => {
    const world = controlledWorld({ [room]: stayover() }, { params });
    const state = play(world, initial(world), act.wait(3), act.service(room), act.wait(2), act.wait(1), act.restock());
    const geometry = floorGeometry(params);
    const route = routeOf(state.log, params);
    for (const side of SIDES) {
      const drawing = routeDrawing(route, geometry, side);
      expect(drawing.knots).toHaveLength(1);
      const [knot] = drawing.knots;
      if (knot === undefined) throw new Error('没有结');
      const box = boxOf(geometry, room);
      const at = lanePoint(geometry, box.place, side);
      expect(knot).toStrictEqual({ room, order: 1, center: { x: at.x, y: box.y + box.height / 2 }, cut: false, start: knot.start, end: knot.end });
      expect(drawing.points).toStrictEqual(expectedPoints(route, geometry, side, [knot.center]));
      expect(drawing.points[0]).toStrictEqual(lanePoint(geometry, params.layout.servicePoint, side));
      expect(drawing.waits).toStrictEqual(
        route.waits.map((wait) => ({ center: placePoint(geometry, wait.place), radius: waitRadius(wait.minutes), minutes: wait.minutes })),
      );
      expect(drawing.waits.map((wait) => wait.minutes)).toEqual([3, 3]);
      expect(drawing.crosses).toEqual([]);
    }
  });

  it('结按这一边的先后从 1 数', () => {
    const world = controlledWorld({ 1201: stayover(), 1204: stayover(), 1305: stayover() });
    const state = play(world, initial(world), act.service(1201), act.service(1204), act.service(1305));
    const drawing = routeDrawing(routeOf(state.log, world.params), floorGeometry(world.params), 'novice');
    expect(drawing.knots.map((knot) => [knot.room, knot.order])).toEqual([
      [1201, 1],
      [1204, 2],
      [1305, 3],
    ]);
  });

  it('叉在门外 CROSS_GAP 处、位于门和车道之间：上排的 1203 在门下面，下排的 1204 在门上面', () => {
    const geometry = floorGeometry(STANDARD);
    const top = refusedGame();
    const bottomWorld = controlledWorld({ 1204: stayover({ availableFrom: 100 }) });
    const bottom = play(bottomWorld, initial(bottomWorld), act.service(1204));
    expect(bottom.log[0]?.outcome.type).toBe('knockRefused');
    const cases = [
      [top.state.log.slice(0, 1), 1203, 'top'],
      [bottom.log, 1204, 'bottom'],
    ] as const;
    for (const [log, room, row] of cases) {
      const box = boxOf(geometry, room);
      const corridor = placePoint(geometry, box.place).y;
      expect(box.y < corridor ? 'top' : 'bottom').toBe(row);
      for (const side of SIDES) {
        const drawing = routeDrawing(routeOf(log, STANDARD), geometry, side);
        const at = lanePoint(geometry, box.place, side);
        const door = row === 'top' ? box.y + box.height : box.y;
        const y = row === 'top' ? door + CROSS_GAP : door - CROSS_GAP;
        expect(drawing.crosses, `${room} ${side}`).toStrictEqual([{ room, center: { x: at.x, y }, at: 2 }]);
        // 在门和这一边的车道之间。
        expect(Math.min(door, at.y) < y && y < Math.max(door, at.y)).toBe(true);
        expect(drawing.points.slice(-2)).toStrictEqual([{ x: at.x, y }, at]);
        expect(drawing.knots).toEqual([]);
      }
    }
  });

  it('同一个门位两边的圆点同心，半径相同', () => {
    const world = controlledWorld({});
    const state = play(world, initial(world), act.wait(5), act.wait(5));
    const route = routeOf(state.log, world.params);
    const geometry = floorGeometry(world.params);
    const [you, novice, oracle] = SIDES.map((side) => routeDrawing(route, geometry, side).waits);
    expect(you).toStrictEqual(novice);
    expect(oracle).toStrictEqual(novice);
    expect(you).toStrictEqual([{ center: placePoint(geometry, SERVICE), radius: waitRadius(10), minutes: 10 }]);
  });

  it('同一条路线（乘电梯、敲门被拒、打扫）全知画出来和新手的完全一样，和你的点不同', () => {
    const world = controlledWorld({ 1201: stayover(), 1305: stayover({ availableFrom: 100 }) });
    const state = play(world, initial(world), act.service(1201), act.service(1305), act.restock());
    const geometry = floorGeometry(world.params);
    const route = routeOf(state.log, world.params);
    const oracle = routeDrawing(route, geometry, 'oracle');
    expect(oracle.knots.length + oracle.crosses.length).toBeGreaterThan(1);
    expect(oracle).toStrictEqual(routeDrawing(route, geometry, 'novice'));
    expect(oracle.points).not.toStrictEqual(routeDrawing(route, geometry, 'you').points);
  });
});

describe('routeDrawing：日志和平面图对不上', () => {
  it('打扫的房间不在这条日志的终点门位上，或者平面图里没有这间房：抛错，不把结画到别的地方', () => {
    const world = controlledWorld({ 1204: stayover() });
    const { log } = play(world, initial(world), act.service(1204));
    const [entry] = log;
    if (entry === undefined || entry.outcome.type !== 'cleaned') throw new Error('第一条应当是打扫完 1204');
    const geometry = floorGeometry(world.params);
    const moved: LogEntry[] = [{ ...entry, outcome: { ...entry.outcome, room: 1201 } }];
    expect(errorOf(() => routeDrawing(routeOf(moved, world.params), geometry, 'you'))).toBe('轨迹：房间 1201 不在 12 楼门位 2');
    const missing: LogEntry[] = [{ ...entry, outcome: { ...entry.outcome, room: 999 } }];
    expect(errorOf(() => routeDrawing(routeOf(missing, world.params), geometry, 'you'))).toBe('轨迹：平面图里没有房间 999');
  });
});

describe('waitRadius', () => {
  it('随分钟数不减；1 分钟时是正数；封顶以后等于最大值', () => {
    let previous = 0;
    for (let minutes = 1; minutes <= 600; minutes++) {
      const radius = waitRadius(minutes);
      expect(radius).toBeGreaterThanOrEqual(previous);
      previous = radius;
    }
    expect(waitRadius(1)).toBeGreaterThan(0);
    expect(waitRadius(200)).toBe(waitRadius(10_000));
    expect(waitRadius(1)).toBeLessThan(waitRadius(20));
    expect(waitRadius(20)).toBeLessThan(waitRadius(200));
  });

  it('最大值不超过走廊的半宽 20，也不超过电梯旁空隙（门位 1 的房间方块的左边减电梯方块的右边）的一半', () => {
    for (const params of [STANDARD, ODD_PARAMS] as readonly Params[]) {
      const geometry = floorGeometry(params);
      const liftRight = Math.max(...geometry.lift.map((segment) => segment.x + segment.width));
      const firstRoom = geometry.rooms.find((box) => box.place.door === 1);
      if (firstRoom === undefined) throw new Error('没有门位 1 的房间');
      const max = waitRadius(1_000_000);
      expect(max).toBeLessThanOrEqual(20);
      expect(max).toBeLessThanOrEqual((firstRoom.x - liftRight) / 2);
    }
  });
});

describe('三边、对手和显示哪几条', () => {
  it('SIDES 是你、新手、全知（成绩表的列也是这个顺序）；对手是新手、全知；显示切换是两条都看、只看你、只看对手', () => {
    expect(SIDES).toEqual(['you', 'novice', 'oracle']);
    expect(RIVALS).toEqual(['novice', 'oracle']);
    expect(ROUTE_SHOWN).toEqual(['both', 'you', 'rival']);
  });

  it('shownSides：两条都看是你和对手（你在前），只看你是你，只看对手是对手；两条对手的线从不同时出现', () => {
    expect(shownSides('both', 'novice')).toEqual(['you', 'novice']);
    expect(shownSides('both', 'oracle')).toEqual(['you', 'oracle']);
    expect(shownSides('you', 'novice')).toEqual(['you']);
    expect(shownSides('you', 'oracle')).toEqual(['you']);
    expect(shownSides('rival', 'novice')).toEqual(['novice']);
    expect(shownSides('rival', 'oracle')).toEqual(['oracle']);
    for (const shown of ROUTE_SHOWN) {
      for (const rival of RIVALS) {
        const sides = shownSides(shown, rival);
        expect(sides.filter((side) => side !== 'you'), `${shown} ${rival}`).toEqual(shown === 'you' ? [] : [rival]);
      }
    }
  });

  it('shownSides 每次返回新的数组', () => {
    expect(shownSides('both', 'novice')).not.toBe(shownSides('both', 'novice'));
    expect(shownSides('rival', 'oracle')).not.toBe(shownSides('rival', 'oracle'));
  });
});
