/**
 * 下班那一刻的回放（src/ui/replay.ts）的单元测试：
 *
 * 1. 一边（replaySide）：人在哪儿（走路、进出房间、停着等、被叫住送毛巾），走过的线，房间填了多少（分几趟做的接着填，到下班也
 *    没做完的最多填到六成），白跑的叉，几点做完、几点还完车。
 * 2. 说的话（replayLines）：先用一张宽表（每分钟 LINE_GAP 毫秒，不在同一分钟的两句都留得下）逐种核对收下了哪些话，边界两侧都
 *    查；再查挑的规矩：开工那一句总在，隔不开留要紧的，一样要紧留早的，撑不到看完的反超和追平不说。lineAt 是那一刻说哪一句。
 * 3. 快慢（replayTable、msAt、minuteAtMs）：平常一秒 48 分钟，离先下班的那一边还有 100 分钟起，用 60 分钟降到一秒 19 分钟。
 * 4. 桌面的颜色（lightAt），合成一场（raceOf）。
 *
 * 钟点手算，写在用例里；两边的成绩单从走法推（tests/helpers/race.ts）。位置用轨迹图的 lanePoint（tests/ui-route.test.ts 管着）。
 * 随机的走法在 tests/ui-replay.property.test.ts，画出来在 tests/ui-race-render.test.tsx。
 *
 * 标准档的数值：门位间步行 1 分钟，退房房 30 分钟，续住房 15 分钟，打电话 2 分钟（HAND_PARAMS），敲门被拒 1 分钟，淋浴声 1 分钟，送毛巾 2 分钟，
 * 报修 2 分钟，120 起休息 30 分钟，还车 5 分钟，催房给 75 分钟，贵宾超时罚 30 分钟，催房超时罚 20 分钟。
 */

import { describe, expect, it } from 'vitest';
import type { Action, Minute, RoomId, World } from '../src/engine';
import { floorGeometry, type Point } from '../src/ui/floorGeometry';
import {
  doneBy,
  fillAt,
  lightAt,
  lineAt,
  LINE_GAP,
  minuteAtMs,
  msAt,
  pointAt,
  raceOf,
  replayEnd,
  replayLines,
  replaySide,
  replayTable,
  trailAt,
  type ReplayLine,
  type ReplaySide,
} from '../src/ui/replay';
import { lanePoint, RIVALS, type RouteSide } from '../src/ui/route';
import type { ScoreCard, VipRoom } from '../src/ui/settlement';
import { act } from './helpers/drive';
import { cardAfter, cardOf, waits } from './helpers/race';
import { cutGame, evenGame, refusedGame } from './helpers/settlement';
import { controlledWorld, departure, HAND_PARAMS, hotel, stayover } from './helpers/world';

const STANDARD = HAND_PARAMS.standard;
const GEOMETRY = floorGeometry(STANDARD);
/** 休息、收工：每一班的最后两步。 */
const ENDING = [act.break(), act.finish()];

/** 12 楼门位 door 上，这一边的车道。 */
function door(number: number, side: RouteSide = 'you'): Point {
  return lanePoint(GEOMETRY, { floor: 12, door: number }, side);
}

/** 站在房间里：门的正上或正下方，房间方块的正中那么高。 */
function inside(room: RoomId, number: number, side: RouteSide = 'you'): Point {
  const box = GEOMETRY.rooms.find(({ id }) => id === room);
  if (box === undefined) throw new Error(`没有房间 ${room}`);
  return { x: door(number, side).x, y: box.y + box.height / 2 };
}

/** 两点之间走了 share。 */
function between(from: Point, to: Point, share: number): Point {
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
}

function expectAt(side: ReplaySide, minute: number, point: Point): void {
  const { x, y } = pointAt(side, minute);
  expect(x, `第 ${minute} 分钟的 x`).toBeCloseTo(point.x, 9);
  expect(y, `第 ${minute} 分钟的 y`).toBeCloseTo(point.y, 9);
}

describe('一边：人在哪儿', () => {
  /** 1201 续住房：走 1 分钟，1 到 16 打扫，在门口等到 119，走回去 120 到 150 休息，155 还完车。 */
  const world = controlledWorld({ 1201: stayover() });
  const card = cardAfter(world, act.service(1201), ...waits(16, 119), ...ENDING);
  const side = replaySide(card, STANDARD, GEOMETRY, 'you');

  it('走路匀速；开了门用 1 分钟走进房间，最后 1 分钟走出来；等的时候停在门口，休息、还车在服务间', () => {
    expectAt(side, 0, door(0));
    expectAt(side, 0.5, between(door(0), door(1), 0.5));
    expectAt(side, 1, door(1));
    expectAt(side, 1.25, between(door(1), inside(1201, 1), 0.25));
    expectAt(side, 2, inside(1201, 1));
    expectAt(side, 8, inside(1201, 1));
    expectAt(side, 15, inside(1201, 1));
    expectAt(side, 15.75, between(inside(1201, 1), door(1), 0.75));
    expectAt(side, 16, door(1));
    expectAt(side, 70, door(1));
    expectAt(side, 119, door(1));
    expectAt(side, 119.5, between(door(1), door(0), 0.5));
    for (const minute of [120, 135, 150, 155]) expectAt(side, minute, door(0));
  });

  it('开工以前、还完车以后停在那儿', () => {
    expectAt(side, -5, door(0));
    expectAt(side, 999, door(0));
  });

  it('对手走右边、下边的车道，哪个对手都一样', () => {
    for (const rival of RIVALS) {
      const other = replaySide(card, STANDARD, GEOMETRY, rival);
      expectAt(other, 0.5, between(door(0, 'veteran'), door(1, 'veteran'), 0.5));
      expectAt(other, 8, inside(1201, 1, 'veteran'));
    }
    expect(door(1, 'veteran')).not.toEqual(door(1));
  });

  it('下排的房间往下走', () => {
    const below = controlledWorld({ 1202: stayover() });
    const low = replaySide(cardAfter(below, act.service(1202), ...waits(16, 119), ...ENDING), STANDARD, GEOMETRY, 'you');
    expectAt(low, 8, inside(1202, 1));
    expect(pointAt(low, 8).y).toBeGreaterThan(door(1).y);
    expect(pointAt(side, 8).y).toBeLessThan(door(1).y);
  });

  it('做得很短的一趟，进出各用三分之一：17:00 前只做了 2 分钟', () => {
    // 打电话 2 分，等到 120 休息，507 去 1201（508 到），510 停下，做了 2 分钟。
    const late = controlledWorld({ 1201: departure() });
    const cut = cardAfter(late, act.call(), ...waits(2, 120), act.break(), ...waits(150, 507), act.service(1201), act.finish());
    const short = replaySide(cut, STANDARD, GEOMETRY, 'you');
    expectAt(short, 508, door(1));
    expectAt(short, 508 + 1 / 3, between(door(1), inside(1201, 1), 0.5));
    expectAt(short, 508 + 2 / 3, inside(1201, 1));
    expectAt(short, 509, inside(1201, 1));
    expectAt(short, 510 - 1 / 3, between(inside(1201, 1), door(1), 0.5));
    expectAt(short, 510, door(1));
  });

  it('路上被叫住送毛巾：停在那个门口 2 分钟再接着走', () => {
    // 30 出发去门位 2 的 1203，31 到门位 1 停到 33，34 到，49 做完。
    const towels = controlledWorld({ 1203: stayover() }, { events: [{ type: 'extraTowels', at: 30 }] });
    const stopped = replaySide(
      cardAfter(towels, ...waits(0, 30), act.service(1203), ...waits(49, 118), ...ENDING),
      STANDARD,
      GEOMETRY,
      'you',
    );
    expectAt(stopped, 30.5, between(door(0), door(1), 0.5));
    for (const minute of [31, 32, 33]) expectAt(stopped, minute, door(1));
    expectAt(stopped, 33.5, between(door(1), door(2), 0.5));
    expectAt(stopped, 34, door(2));
    expect(stopped.doneAt).toEqual([49]);
  });

  it('走过的线：到那一刻为止的每个转折，最后一点就是人在的地方', () => {
    expect(trailAt(side, 0.5)).toEqual([door(0), door(0), between(door(0), door(1), 0.5)]);
    const trail = trailAt(side, 8);
    // 开工、走一步的起点和终点、进门以前、房间里、现在。
    expect(trail).toEqual([door(0), door(0), door(1), door(1), inside(1201, 1), inside(1201, 1)]);
    const whole = trailAt(side, 155);
    expect(whole.at(-1)).toEqual(door(0));
    expect(whole).toHaveLength(side.keys.length + 1);
  });
});

describe('一边：房间填了多少', () => {
  it('从开门到做完匀着填满，填满以后不再变；没开过门的是 0', () => {
    const world = controlledWorld({ 1201: stayover(), 1203: stayover() });
    const side = replaySide(
      cardAfter(world, act.service(1201), act.service(1203), ...waits(32, 118), ...ENDING),
      STANDARD,
      GEOMETRY,
      'you',
    );
    // 1201 在 1 到 16，1203 在 17 到 32。
    expect([0, 1, 4, 8.5, 16, 17, 155].map((minute) => fillAt(side, 1201, minute))).toEqual([0, 0, 0.2, 0.5, 1, 1, 1]);
    expect([0, 16, 17, 20, 24.5, 32, 155].map((minute) => fillAt(side, 1203, minute))).toEqual([0, 0, 0, 0.2, 0.5, 1, 1]);
    expect(fillAt(side, 1205, 155)).toBe(0);
    expect(side.visits.map(({ room, from, to, before, after, done }) => [room, from, to, before, after, done])).toEqual([
      [1201, 1, 16, 0, 1, true],
      [1203, 17, 32, 0, 1, true],
    ]);
  });

  it('客人回来、分两趟做的：第二趟接着第一趟的填，中间不变', () => {
    // 1 到门口，做了 5 分钟客人回来，说 36 以后再来；在门口等到 36，做完剩下的 10 分钟。
    const world = controlledWorld(
      { 1201: stayover() },
      { events: [{ type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' }] },
    );
    const side = replaySide(
      cardAfter(world, act.service(1201), ...waits(6, 36), act.service(1201), ...waits(46, 119), ...ENDING),
      STANDARD,
      GEOMETRY,
      'you',
    );
    const fill = (minute: number): number => fillAt(side, 1201, minute);
    expect(fill(3.5)).toBeCloseTo(1 / 6, 9);
    for (const minute of [6, 20, 36]) expect(fill(minute)).toBeCloseTo(1 / 3, 9);
    expect(fill(41)).toBeCloseTo(2 / 3, 9);
    for (const minute of [46, 155]) expect(fill(minute)).toBeCloseTo(1, 9);
    expect(side.visits.map(({ done }) => done)).toEqual([false, true]);
    expect(side.doneAt).toEqual([46]);
    // 第一趟停下以后人走出来，在门口等。
    expectAt(side, 6, door(1));
    expectAt(side, 41, inside(1201, 1));
  });

  it('到下班也没做完的，最多填到六成；一次都没进去的是空的', () => {
    // cutGame：1201 做了 501 到 510 的 9 分钟，17:00 停下；1203 没去。
    const { world, state } = cutGame();
    const side = replaySide(cardOf(world, state), STANDARD, GEOMETRY, 'you');
    expect(fillAt(side, 1201, 501)).toBe(0);
    expect(fillAt(side, 1201, 505.5)).toBeCloseTo(0.3, 9);
    for (const minute of [510, 516]) expect(fillAt(side, 1201, minute)).toBeCloseTo(0.6, 9);
    expect(fillAt(side, 1203, 516)).toBe(0);
    expect(side.visits.map(({ done }) => done)).toEqual([false]);
    expect(side.doneAt).toEqual([]);
  });
});

describe('一边：做完几间、白跑、几点还完车', () => {
  it('做完的时刻不算报修的几分钟；做完的那一分钟就算做完', () => {
    // 打电话 2 分，1201 在 3 到 33，报修到 35；走 1 分钟，1203 在 36 到 51。
    const world = controlledWorld(
      { 1201: departure(), 1203: stayover() },
      { events: [{ type: 'maintenance', room: 1201 }] },
    );
    const side = replaySide(
      cardAfter(world, act.call(), act.service(1201), act.service(1203), ...waits(51, 118), ...ENDING),
      STANDARD,
      GEOMETRY,
      'you',
    );
    expect(side.doneAt).toEqual([33, 51]);
    expect([0, 32.9, 33, 50.9, 51, 999].map((minute) => doneBy(side, minute))).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('白跑：敲门被拒的那一刻、那个门口', () => {
    // refusedGame：2 到 1203 的门口，被拒。
    const { world, state } = refusedGame();
    const side = replaySide(cardOf(world, state), STANDARD, GEOMETRY, 'you');
    expect(side.crosses).toEqual([{ at: 2, point: door(2) }]);
  });

  it('还完车的时刻和等效下班时间分开记：贵宾超时罚 30 分钟', () => {
    const { world, state } = evenGame();
    const side = replaySide(cardOf(world, state), STANDARD, GEOMETRY, 'you');
    expect({ back: side.back, finish: side.finish }).toEqual({ back: 286, finish: 316 });
  });

  it('回放放到两边都还完车', () => {
    expect(replayEnd(resting(200), resting(260))).toBe(260);
    expect(replayEnd(resting(260), resting(200))).toBe(260);
  });
});

/** 只有还完车的时刻要紧的一边，量快慢用。 */
function resting(back: Minute): ReplaySide {
  return { keys: [{ at: 0, point: door(0) }], visits: [], crosses: [], doneAt: [], back, finish: back };
}

/** 每分钟 perMinute 毫秒，一直一样快。 */
function evenTable(perMinute: number, minutes = 600): number[] {
  return Array.from({ length: minutes + 1 }, (_, minute) => minute * perMinute);
}

/** 宽表：不在同一分钟的两句都隔得开，撑得过一分钟的反超、追平都看得完。 */
const WIDE = evenTable(LINE_GAP);
/** 很晚的一班车：快开和开走的话都轮不到。 */
const NO_BUS = 9999;

interface Told {
  readonly vips?: readonly VipRoom[];
  readonly line?: Minute;
  readonly table?: readonly number[];
}

/** 两边说的话。没写的：没有贵宾房，没有班车，宽表。 */
function told(you: ScoreCard, rival: ScoreCard, { vips = [], line = NO_BUS, table = WIDE }: Told = {}): ReplayLine[] {
  return replayLines(you, rival, vips, line, STANDARD, table);
}

/** 只看这几种。 */
function only(lines: readonly ReplayLine[], ...kinds: readonly ReplayLine['kind'][]): ReplayLine[] {
  return lines.filter(({ kind }) => kinds.includes(kind));
}

/** 一班：照 actions 做，from 时人在门位 2，在那里等到 118，走回去 120 休息，155 还完车。 */
function twoRooms(world: World, from: Minute, ...actions: Action[]): ScoreCard {
  return cardAfter(world, ...actions, ...waits(from, 118), ...ENDING);
}

/** 同上，from 时人在门位 3，等到 117；已经过了 117 的不等。 */
function threeRooms(world: World, from: Minute, ...actions: Action[]): ScoreCard {
  return cardAfter(world, ...actions, ...waits(from, 117), ...ENDING);
}

describe('说的话：开工和岔开', () => {
  const world = controlledWorld({ 1201: stayover(), 1203: stayover() });
  /** 1201 在 1 到 16，1203 在 17 到 32。 */
  const straight = twoRooms(world, 32, act.service(1201), act.service(1203));

  it('先做的一样：开工那一句只写一件事；第一处不同的动作说一句岔开', () => {
    // 对手做完 1201 先等 5 分钟，1203 在 22 到 37。
    const waited = twoRooms(world, 37, act.service(1201), act.wait(5), act.service(1203));
    expect(told(straight, waited)).toEqual([
      { kind: 'start', at: 0, you: { type: 'service', room: 1201 }, rival: null },
      { kind: 'split', at: 16, you: { type: 'service', room: 1203 }, rival: { type: 'wait', minutes: 5 } },
      { kind: 'last', at: 32, who: 'you', also: false },
      // 37 对手追平，也做完了最后一间：同一分钟只留要紧的那一句。
      { kind: 'last', at: 37, who: 'rival', also: true },
      // 两边都等到 118 才走回去休息，只留先收下的你那一句。
      { kind: 'waited', at: 118, who: 'you', minutes: 86 },
    ]);
  });

  it('第一步就不一样：开工那一句写两件事，不再说岔开', () => {
    const other = cardAfter(world, act.service(1203), act.service(1201), ...waits(33, 119), ...ENDING);
    // 对手 1203 在 2 到 17，1201 在 18 到 33。
    expect(only(told(straight, other), 'start', 'split')).toEqual([
      { kind: 'start', at: 0, you: { type: 'service', room: 1201 }, rival: { type: 'service', room: 1203 } },
    ]);
  });

  it('岔开的那一刻是两边各自开始那一步里晚的那个；换个方向，两边的事对调', () => {
    // 两边都打电话、做 1201（3 到 18）、等着。你等 3 分钟，21 去 1203；对手等 10 分钟，28 又打一通电话，30 去 1203。
    const you = twoRooms(world, 37, act.call(), act.service(1201), act.wait(3), act.service(1203));
    const rival = twoRooms(world, 46, act.call(), act.service(1201), act.wait(5), act.wait(5), act.call(), act.service(1203));
    expect(only(told(you, rival), 'start', 'split')).toEqual([
      { kind: 'start', at: 0, you: { type: 'call' }, rival: null },
      { kind: 'split', at: 28, you: { type: 'service', room: 1203 }, rival: { type: 'call' } },
    ]);
    expect(only(told(rival, you), 'split')).toEqual([
      { kind: 'split', at: 28, you: { type: 'call' }, rival: { type: 'service', room: 1203 } },
    ]);
  });

  it('只差等了几分钟、分几次等，不算岔开：一直一样就不说', () => {
    const once = twoRooms(world, 37, act.service(1201), act.wait(5), act.service(1203));
    const twice = twoRooms(world, 35, act.service(1201), act.wait(1), act.wait(2), act.service(1203));
    expect(only(told(once, twice), 'start', 'split')).toEqual([
      { kind: 'start', at: 0, you: { type: 'service', room: 1201 }, rival: null },
    ]);
    expect(only(told(straight, straight), 'split')).toEqual([]);
  });

  it('开工先等着的，等几分钟都算一样', () => {
    const five = twoRooms(world, 37, act.wait(5), act.service(1201), act.service(1203));
    const three = twoRooms(world, 35, act.wait(3), act.service(1201), act.service(1203));
    expect(only(told(five, three), 'start', 'split')).toEqual([
      { kind: 'start', at: 0, you: { type: 'wait', minutes: 5 }, rival: null },
    ]);
  });

  it('怎么回应一件事不算岔开', () => {
    // 1201 退房房做完（33）有失物：你登记（到 36），对手不管。之后两边都去 1203。
    const lost = controlledWorld(
      { 1201: departure(), 1203: stayover() },
      { events: [{ type: 'lostProperty', room: 1201, valuable: false }] },
    );
    const you = twoRooms(lost, 52, act.call(), act.service(1201), act.respond('register'), act.service(1203));
    const rival = twoRooms(lost, 49, act.call(), act.service(1201), act.respond('ignore'), act.service(1203));
    expect(only(told(you, rival), 'start', 'split')).toEqual([{ kind: 'start', at: 0, you: { type: 'call' }, rival: null }]);
  });

  it('事情找上门的先后不一样，也不算岔开：那不是自己选的下一步', () => {
    // 30 起有人请开门，做完一间才碰上。你先等 5 分钟，做完第二间 1203（37）碰上；对手先等 15 分钟，做完第一间 1201（31）就碰上。
    const knocked = controlledWorld(
      { 1201: stayover(), 1203: stayover(), 1205: stayover() },
      { events: [{ type: 'impostor', at: 30 }] },
    );
    const [a, b, c] = [act.service(1201), act.service(1203), act.service(1205)];
    const you = threeRooms(knocked, 54, act.wait(5), a, b, act.respond('refuse'), c);
    const rival = threeRooms(knocked, 64, ...waits(0, 15), a, act.respond('refuse'), b, c);
    expect(only(told(you, rival), 'start', 'split')).toEqual([
      { kind: 'start', at: 0, you: { type: 'wait', minutes: 5 }, rival: null },
    ]);
  });
});

describe('说的话：时限', () => {
  /**
   * 都先打电话（2 分钟）。early 先做 1201（3 到 33），late 先做 1203（4 到 19）再做 1201（20 到 50）；两边最后都做 1205，
   * 1201 不是最后一间，所以赶上时限那一句不会和做完最后一间的那一句撞在同一分钟。
   */
  const world = controlledWorld({ 1201: departure(), 1203: stayover(), 1205: stayover() });
  const early = threeRooms(world, 65, act.call(), act.service(1201), act.service(1203), act.service(1205));
  const late = threeRooms(world, 67, act.call(), act.service(1203), act.service(1201), act.service(1205));
  const vip = (deadline: Minute): Told => ({ vips: [{ room: 1201, deadline }] });

  it('离时限不到一小时做完才算险，正好在时限做完也算赶上；晚一分钟就是误了', () => {
    const lines = (deadline: Minute): ReplayLine[] => only(told(early, early, vip(deadline)), 'onTime', 'late');
    const onTime = (spare: Minute): ReplayLine => ({ kind: 'onTime', at: 33, who: 'you', room: 1201, deadline: 'vip', spare });
    // 两边走法相同，同一分钟的两句只留先收下的你那一句。
    expect(lines(33)).toEqual([onTime(0)]);
    expect(lines(93)).toEqual([onTime(60)]);
    expect(lines(94)).toEqual([]);
    expect(lines(32)).toEqual([{ kind: 'late', at: 32, who: 'both', room: 1201, deadline: 'vip', minutes: 30 }]);
  });

  it('一边赶上、一边误了：各说各的，误了的在时限那一刻说', () => {
    expect(only(told(early, late, vip(40)), 'onTime', 'late')).toEqual([
      { kind: 'onTime', at: 33, who: 'you', room: 1201, deadline: 'vip', spare: 7 },
      { kind: 'late', at: 40, who: 'rival', room: 1201, deadline: 'vip', minutes: 30 },
    ]);
    expect(only(told(late, early, vip(40)), 'onTime', 'late')).toEqual([
      { kind: 'onTime', at: 33, who: 'rival', room: 1201, deadline: 'vip', spare: 7 },
      { kind: 'late', at: 40, who: 'you', room: 1201, deadline: 'vip', minutes: 30 },
    ]);
  });

  it('两边都赶上，各说各的；两边都误了，合成一句', () => {
    expect(only(told(early, late, vip(55)), 'onTime', 'late')).toEqual([
      { kind: 'onTime', at: 33, who: 'you', room: 1201, deadline: 'vip', spare: 22 },
      { kind: 'onTime', at: 50, who: 'rival', room: 1201, deadline: 'vip', spare: 5 },
    ]);
    expect(only(told(early, late, vip(30)), 'onTime', 'late')).toEqual([
      { kind: 'late', at: 30, who: 'both', room: 1201, deadline: 'vip', minutes: 30 },
    ]);
  });

  it('路上被叫住送毛巾的那一间，做完的时刻算上停下的 2 分钟', () => {
    // 30 出发去门位 2 的 1203，在门位 1 停 2 分钟，34 到，49 做完；50 到 65 做 1205。
    const towels = controlledWorld({ 1203: stayover(), 1205: stayover() }, { events: [{ type: 'extraTowels', at: 30 }] });
    const card = threeRooms(towels, 65, ...waits(0, 30), act.service(1203), act.service(1205));
    const lines = (deadline: Minute): ReplayLine[] => only(told(card, card, { vips: [{ room: 1203, deadline }] }), 'onTime', 'late');
    expect(lines(49)).toEqual([{ kind: 'onTime', at: 49, who: 'you', room: 1203, deadline: 'vip', spare: 0 }]);
    expect(lines(48)).toEqual([{ kind: 'late', at: 48, who: 'both', room: 1203, deadline: 'vip', minutes: 30 }]);
  });

  it('到下班也没做的贵宾房，时限那一刻也说误了', () => {
    const { world: cut, state } = cutGame();
    const card = cardOf(cut, state);
    expect(only(told(card, card, { vips: [{ room: 1203, deadline: 300 }] }), 'late')).toEqual([
      { kind: 'late', at: 300, who: 'both', room: 1203, deadline: 'vip', minutes: 30 },
    ]);
  });

  it('前台催房：时限是催的时刻加 75 分钟，误了罚 20 分钟；两边都被催的一起算', () => {
    // 20 催 1203，时限 95。你 1201 在 3 到 33，1203 在 34 到 64；对手等到 80 才去 1203，81 到 111。最后都做 1205。
    const rushed = rushedWorld(20);
    const quick = threeRooms(rushed, 80, act.call(), act.service(1201), act.service(1203), act.service(1205));
    const slow = threeRooms(rushed, 127, act.call(), act.service(1201), ...waits(33, 80), act.service(1203), act.service(1205));
    expect(only(told(quick, slow), 'onTime', 'late')).toEqual([
      { kind: 'onTime', at: 64, who: 'you', room: 1203, deadline: 'rush', spare: 31 },
      { kind: 'late', at: 95, who: 'rival', room: 1203, deadline: 'rush', minutes: 20 },
    ]);
    expect(only(told(slow, slow), 'late')).toEqual([
      { kind: 'late', at: 95, who: 'both', room: 1203, deadline: 'rush', minutes: 20 },
    ]);
  });

  it('催之前就做完了那间房的一边，没有催房这回事', () => {
    // 50 催 1203，时限 125。before 的 1203 在 4 到 34 就做完了；after 等到 48，1203 在 49 到 79。最后都做 1205。
    const rushed = rushedWorld(50);
    const before = threeRooms(rushed, 82, act.call(), act.service(1203), act.service(1201), act.service(1205));
    const after = threeRooms(rushed, 95, act.call(), act.service(1201), ...waits(33, 48), act.service(1203), act.service(1205));
    expect(only(told(after, before), 'onTime', 'late')).toEqual([
      { kind: 'onTime', at: 79, who: 'you', room: 1203, deadline: 'rush', spare: 46 },
    ]);
    expect(only(told(before, after), 'onTime', 'late')).toEqual([
      { kind: 'onTime', at: 79, who: 'rival', room: 1203, deadline: 'rush', spare: 46 },
    ]);
    expect(only(told(before, before), 'onTime', 'late')).toEqual([]);
  });
});

/** 1201、1203 退房房，1205 续住房，at 那一分钟前台催 1203。 */
function rushedWorld(at: Minute): World {
  return controlledWorld(
    { 1201: departure(), 1203: departure(), 1205: stayover() },
    { events: [{ type: 'rushRequest', room: 1203, at }] },
  );
}

/** 12 楼的四间续住房：1201、1202 在门位 1，1203、1204 在门位 2。 */
function fourRooms(): World {
  return controlledWorld({ 1201: stayover(), 1202: stayover(), 1203: stayover(), 1204: stayover() });
}

/**
 * 你后来居上的一场。你先等 10 分钟，四间在 26、41、57、72 做完；对手 16、31 做完两间，等到 60，76、91 做完另外两间。
 * 差几间：16 对手多一间，26 平，31 对手多一间，41 平，57 你多一间，72 多两间，76 多一间，91 平。
 */
function comeback(): { readonly you: ScoreCard; readonly rival: ScoreCard } {
  const world = fourRooms();
  const [a, b, c, d] = [act.service(1201), act.service(1202), act.service(1203), act.service(1204)];
  return {
    you: twoRooms(world, 72, act.wait(5), act.wait(5), a, b, c, d),
    rival: twoRooms(world, 91, a, b, ...waits(31, 60), c, d),
  };
}

describe('说的话：谁领先', () => {
  it('后来居上的一场，逐句手算', () => {
    const { you, rival } = comeback();
    expect(told(you, rival)).toEqual([
      { kind: 'start', at: 0, you: { type: 'wait', minutes: 5 }, rival: { type: 'service', room: 1201 } },
      { kind: 'waited', at: 10, who: 'you', minutes: 10 },
      // 16 对手做完第一间，从没人领先过到有人领先，不算反超。26 你追平，31 对手又多一间，本来就是它领先，也不算反超。
      { kind: 'level', at: 26, who: 'you', until: 31 },
      { kind: 'level', at: 41, who: 'you', until: 57 },
      { kind: 'ahead', at: 57, who: 'you', until: 91 },
      { kind: 'waited', at: 60, who: 'rival', minutes: 29 },
      { kind: 'last', at: 72, who: 'you', also: false },
      { kind: 'last', at: 91, who: 'rival', also: true },
      { kind: 'waited', at: 118, who: 'you', minutes: 46 },
    ]);
  });

  it('换个方向：对手后来居上，谁追平、谁反超都对调', () => {
    const { you, rival } = comeback();
    expect(only(told(rival, you), 'level', 'ahead', 'last')).toEqual([
      { kind: 'level', at: 26, who: 'rival', until: 31 },
      { kind: 'level', at: 41, who: 'rival', until: 57 },
      { kind: 'ahead', at: 57, who: 'rival', until: 91 },
      { kind: 'last', at: 72, who: 'rival', also: false },
      { kind: 'last', at: 91, who: 'you', also: true },
    ]);
  });

  it('反超一直说到对手追平为止，中间多几间变了不管；同一分钟两边都做完一间，等两边都算上再记', () => {
    // 对手 1201 在 16 做完，等到 73，1202 到 88，等 1 分钟，走 1 分钟，1203 在 90 到 105，1204 到 120。
    const world = fourRooms();
    const [a, b, c, d] = [act.service(1201), act.service(1202), act.service(1203), act.service(1204)];
    const slow = twoRooms(world, 120, a, ...waits(16, 73), b, act.wait(1), c, d);
    // 你先等 5 分钟，21、36、52、67 做完：21 追平，36 多一间，67 多三间，120 对手才追平。
    const you = twoRooms(world, 67, act.wait(5), a, b, c, d);
    expect(only(told(you, slow), 'level', 'ahead')).toEqual([
      { kind: 'level', at: 21, who: 'you', until: 36 },
      { kind: 'ahead', at: 36, who: 'you', until: 120 },
    ]);
    // 两边同一分钟做完第一间（16）：一直一样多，不算追平；31 起你领先，从没落后过，也不算反超。120 的追平和对手做完最后一间
    // 在同一分钟，让给要紧的那一句。
    const quick = twoRooms(world, 62, a, b, c, d);
    expect(only(told(quick, slow), 'level', 'ahead')).toEqual([]);
    // 上面的 16 也是岔开的那一刻，说的是岔开。走得一模一样的两班没有岔开，每间都同一分钟做完，也从头到尾不说追平。
    expect(only(told(quick, quick), 'level', 'ahead')).toEqual([]);
  });

  it('没做完的一边落后到最后：反超以后 until 是 null', () => {
    // 对手只做完 1201（16），休息完打一通电话，等到 500 去 1203（502 到），17:00 停下；1202 没去。
    const world = controlledWorld({ 1201: stayover(), 1202: stayover(), 1203: departure() });
    const rival = cardAfter(
      world,
      act.service(1201),
      ...waits(16, 119),
      act.break(),
      act.call(),
      ...waits(152, 500),
      act.service(1203),
      act.finish(),
    );
    // 你先等 20 分钟，1201、1202 在 36、51 做完，打电话，走 1 分钟，1203 在 54 到 84。
    const you = twoRooms(world, 84, ...waits(0, 20), act.service(1201), act.service(1202), act.call(), act.service(1203));
    expect(rival.penaltyRooms.unfinished).toEqual([1202, 1203]);
    expect(only(told(you, rival), 'level', 'ahead', 'last')).toEqual([
      { kind: 'level', at: 36, who: 'you', until: 51 },
      { kind: 'ahead', at: 51, who: 'you', until: null },
      // 对手还有两间没做完，没有它做完最后一间那一句。
      { kind: 'last', at: 84, who: 'you', also: false },
    ]);
    expect(only(told(rival, you), 'last')).toEqual([{ kind: 'last', at: 84, who: 'rival', also: false }]);
  });

  it('两边同一分钟做完最后一间：合成一句，不分先后', () => {
    const world = controlledWorld({ 1201: stayover(), 1203: stayover() });
    const you = twoRooms(world, 32, act.service(1201), act.service(1203));
    // 对手换个顺序，等 1 分钟：1203 在 3 到 18，1201 在 19 到 34；你也等 2 分钟。
    const same = twoRooms(world, 34, act.service(1201), act.wait(2), act.service(1203));
    const other = cardAfter(world, act.wait(1), act.service(1203), act.service(1201), ...waits(34, 119), ...ENDING);
    expect(only(told(same, other), 'last')).toEqual([{ kind: 'last', at: 34, who: 'both', also: false }]);
    expect(only(told(you, you), 'last')).toEqual([{ kind: 'last', at: 32, who: 'both', also: false }]);
  });

  it('两边都有没做完的：没有最后一间', () => {
    const { world, state } = cutGame();
    const card = cardOf(world, state);
    expect(only(told(card, card), 'last', 'level', 'ahead')).toEqual([]);
  });
});

describe('说的话：今天那班车', () => {
  const { you, rival } = comeback();
  /** 你 26、41、57、72 做完，155 还完车。 */
  const bus = (line: Minute): ReplayLine[] => only(told(you, rival, { line }), 'bus', 'gone');
  const soon = (line: Minute, left: number): ReplayLine => ({ kind: 'bus', at: line - 30, line, spare: 30, left });

  it('开车前 30 分钟说还剩几间：那一分钟正好做完的不算还剩的', () => {
    expect(bus(170)).toEqual([soon(170, 0)]);
    expect(bus(86)[0]).toEqual(soon(86, 2));
    expect(bus(87)[0]).toEqual(soon(87, 1));
  });

  it('一开工就在 30 分钟以内的、那时已经还完车的不说', () => {
    expect(only(bus(30), 'bus')).toEqual([]);
    expect(only(bus(31), 'bus')).toEqual([soon(31, 4)]);
    expect(only(bus(184), 'bus')).toEqual([soon(184, 0)]);
    expect(only(bus(185), 'bus')).toEqual([]);
  });

  it('车开走的那一刻还没还完车，说一句；正好赶上的不说', () => {
    expect(only(bus(154), 'gone')).toEqual([{ kind: 'gone', at: 154 }]);
    expect(only(bus(155), 'gone')).toEqual([]);
  });

  it('只看你赶不赶得上，不看对手', () => {
    const { world, state } = cutGame();
    const slow = cardOf(world, state);
    expect(only(told(you, slow, { line: 400 }), 'bus', 'gone')).toEqual([]);
    // 到下班也没做完的也算还剩的：cutGame 两间都没做完，516 还完车。
    expect(only(told(slow, you, { line: 480 }), 'bus', 'gone')).toEqual([soon(480, 2), { kind: 'gone', at: 480 }]);
  });
});

describe('说的话：白跑和干等', () => {
  const world = fourRooms();
  const [a, b] = [act.service(1201), act.service(1202)];

  it('连着等 8 分钟才说，等完的那一刻说；不到的不说', () => {
    // 做完 1201（16）以后等着。
    const run = (...pause: Action[]): ScoreCard => {
      const from = 16 + pause.reduce((sum, action) => sum + (action.type === 'wait' ? action.minutes : 0), 0);
      const done = from + 15 + 16 + 15;
      return twoRooms(world, done, a, ...pause, b, act.service(1203), act.service(1204));
    };
    const first = (card: ScoreCard): ReplayLine | undefined => only(told(card, card), 'waited')[0];
    expect(first(run(act.wait(5), act.wait(3)))).toEqual({ kind: 'waited', at: 24, who: 'you', minutes: 8 });
    // 7 分钟的不说，头一句是休息以前等的那一段。
    expect(first(run(act.wait(5), act.wait(2)))).toMatchObject({ at: 118 });
  });

  it('中间隔了别的事，各算各的', () => {
    // 等 5 分钟，打电话，再等 5 分钟：都不到 8 分钟。
    const split = twoRooms(world, 74, act.wait(5), act.call(), act.wait(5), a, b, act.service(1203), act.service(1204));
    const waited = only(told(split, split), 'waited');
    expect(waited.map(({ at }) => at)).toEqual([118]);
  });

  it('两边的都说', () => {
    const { you, rival } = comeback();
    expect(only(told(you, rival), 'waited').map((line) => (line.kind === 'waited' ? [line.at, line.who, line.minutes] : []))).toEqual([
      [10, 'you', 10],
      [60, 'rival', 29],
      [118, 'you', 46],
    ]);
  });

  it('敲门被拒、听到淋浴声算白跑，写明是哪一种，说在这一步结束的时候', () => {
    // 2 到 1203 的门口，被拒，3 结束。
    const { world: refused, state } = refusedGame();
    const card = cardOf(refused, state);
    const clean = controlledWorld({ 1201: stayover() });
    const other = cardAfter(clean, act.service(1201), ...waits(16, 119), ...ENDING);
    expect(only(told(card, other), 'wasted')).toEqual([{ kind: 'wasted', at: 3, who: 'you', room: 1203, cause: 'knockRefused' }]);
    expect(only(told(other, card), 'wasted')).toEqual([{ kind: 'wasted', at: 3, who: 'rival', room: 1203, cause: 'knockRefused' }]);
    // 1 到 1201 的门口，听到淋浴声，2 结束，21 以后再来。
    const shower = controlledWorld({ 1201: stayover() }, { events: [{ type: 'showerNoise', room: 1201 }] });
    const turned = cardAfter(shower, a, ...waits(2, 21), a, ...waits(36, 119), ...ENDING);
    expect(only(told(turned, other), 'wasted')).toEqual([{ kind: 'wasted', at: 2, who: 'you', room: 1201, cause: 'showerNoise' }]);
  });

  it('送完毛巾布草不够、只好走开的不算白跑：图上有叉，不说', () => {
    // 车里只装得下 2 份。30 出发去门位 2 的 1203（要 2 份），路上送掉 1 份，34 到门口进不去；回去补货再来。
    const params = hotel([1201, 1202, 1203, 1204], { cart: { ...STANDARD.cart, capacity: 2 } });
    const short = controlledWorld(
      { 1201: stayover(), 1202: stayover(), 1203: departure(), 1204: stayover() },
      { params, events: [{ type: 'extraTowels', at: 30 }] },
    );
    const card = cardAfter(
      short,
      act.call(),
      ...waits(2, 30),
      act.service(1203),
      act.restock(), // 34 走 2 分钟，36 到 41
      act.service(1203), // 43 到 73
      act.restock(), // 75 到 80
      act.service(1201), // 81 到 96
      act.service(1202), // 到 111
      act.restock(), // 112 到 117
      act.service(1204), // 119 到 134
      ...ENDING,
    );
    const lines = replayLines(card, card, [], NO_BUS, params, WIDE);
    expect(only(lines, 'wasted')).toEqual([]);
    expect(replaySide(card, params, floorGeometry(params), 'you').crosses.map(({ at }) => at)).toEqual([34]);
  });
});

describe('说的话：挑哪几句', () => {
  const { you, rival } = comeback();

  it('隔得开的都留，差一点就只留要紧的：离开工 10 分钟的那一句', () => {
    const waited = (table: readonly number[]): boolean =>
      told(you, rival, { table }).some(({ kind, at }) => kind === 'waited' && at === 10);
    // 每分钟 130 毫秒，10 分钟正好 1300。
    expect(LINE_GAP).toBe(1300);
    expect(waited(evenTable(130))).toBe(true);
    expect(waited(evenTable(129))).toBe(false);
    // 开工那一句总在。
    expect(told(you, rival, { table: evenTable(1) })).toEqual([
      { kind: 'start', at: 0, you: { type: 'wait', minutes: 5 }, rival: { type: 'service', room: 1201 } },
    ]);
  });

  it('每分钟 130 毫秒，两句要隔 10 分钟：逐句手算', () => {
    expect(told(you, rival, { table: evenTable(130) })).toEqual([
      { kind: 'start', at: 0, you: { type: 'wait', minutes: 5 }, rival: { type: 'service', room: 1201 } },
      { kind: 'waited', at: 10, who: 'you', minutes: 10 },
      // 26 的追平只撑到 31，650 毫秒，看不完，不说。41 的撑到 57。
      { kind: 'level', at: 41, who: 'you', until: 57 },
      { kind: 'ahead', at: 57, who: 'you', until: 91 },
      // 60 对手等了 29 分钟：离反超只有 3 分钟，反超要紧。
      { kind: 'last', at: 72, who: 'you', also: false },
      { kind: 'last', at: 91, who: 'rival', also: true },
      { kind: 'waited', at: 118, who: 'you', minutes: 46 },
    ]);
  });

  it('反超和追平撑不到看完的不要：正好够的要', () => {
    // 41 的追平撑到 57，16 分钟；每分钟 82 毫秒是 1312，81 毫秒是 1296。
    const level = (perMinute: number): boolean =>
      told(you, rival, { table: evenTable(perMinute) }).some(({ kind, at }) => kind === 'level' && at === 41);
    // 82 毫秒时两句要隔 16 分钟，57 的反超离它正好 16 分钟，留得下。
    expect(level(82)).toBe(true);
    expect(level(81)).toBe(false);
  });

  it('一样要紧、隔不开的留早的', () => {
    // 你 32、对手 37 做完最后一间，差 5 分钟。
    const world = controlledWorld({ 1201: stayover(), 1203: stayover() });
    const first = twoRooms(world, 32, act.service(1201), act.service(1203));
    const second = twoRooms(world, 37, act.service(1201), act.wait(5), act.service(1203));
    expect(only(told(first, second, { table: evenTable(130) }), 'last')).toEqual([{ kind: 'last', at: 32, who: 'you', also: false }]);
    expect(only(told(second, first, { table: evenTable(130) }), 'last')).toEqual([{ kind: 'last', at: 32, who: 'rival', also: false }]);
  });

  it('要紧的先后：车开走了比做完最后一间要紧，车快开了比反超和追平要紧', () => {
    const kinds = (line: Minute): string[] =>
      told(you, rival, { line, table: evenTable(130) }).map(({ kind, at }) => `${kind} ${at}`);
    // 75 开走，离你做完最后一间（72）3 分钟，留开走的；45 说快开了，离 41 的追平 4 分钟，留快开的。
    expect(kinds(75)).toEqual(['start 0', 'waited 10', 'bus 45', 'ahead 57', 'gone 75', 'last 91', 'waited 118']);
    // 81 开走，离 72 还是只有 9 分钟；51 说快开了，离 57 的反超 6 分钟，留快开的，41 的追平离它正好 10 分钟，留得下。
    expect(kinds(81)).toEqual(['start 0', 'waited 10', 'level 41', 'bus 51', 'gone 81', 'last 91', 'waited 118']);
  });
});

describe('那一刻说哪一句', () => {
  const start: ReplayLine = { kind: 'start', at: 0, you: { type: 'call' }, rival: null };
  const ahead: ReplayLine = { kind: 'ahead', at: 40, who: 'you', until: 55 };
  const level: ReplayLine = { kind: 'level', at: 70, who: 'rival', until: 90 };
  const waited: ReplayLine = { kind: 'waited', at: 100, who: 'you', minutes: 9 };
  const lead: ReplayLine = { kind: 'ahead', at: 130, who: 'rival', until: null };
  const lines = [start, ahead, level, waited, lead];

  it('最后一句不晚于那一刻的；还没有的是 null', () => {
    expect(lineAt([], 10)).toBeNull();
    expect(lineAt([ahead], 39.9)).toBeNull();
    expect(lineAt(lines, 0)).toBe(start);
    expect(lineAt(lines, 39.9)).toBe(start);
    expect(lineAt(lines, 40)).toBe(ahead);
  });

  it('反超和追平到 until 那一分钟就空着，不退回更早的一句；until 是 null 的一直说到最后', () => {
    expect(lineAt(lines, 54.9)).toBe(ahead);
    expect(lineAt(lines, 55)).toBeNull();
    expect(lineAt(lines, 69.9)).toBeNull();
    expect(lineAt(lines, 89.9)).toBe(level);
    expect(lineAt(lines, 90)).toBeNull();
    expect(lineAt(lines, 999)).toBe(lead);
  });

  it('说已经发生的事的，不会过时', () => {
    expect(lineAt(lines, 100)).toBe(waited);
    expect(lineAt(lines, 129.9)).toBe(waited);
    expect(lineAt([waited], 999)).toBe(waited);
  });
});

describe('快慢', () => {
  /** 你 260、对手 200 还完车：100 起慢下来，160 起最慢，放到 260。 */
  const table = replayTable(resting(260), resting(200));
  const step = (minute: number): number => (table[minute + 1] ?? NaN) - (table[minute] ?? NaN);

  it('从 0 起，一分钟一项，到两边都还完车为止；谁先还完车都一样', () => {
    expect(table[0]).toBe(0);
    expect(table).toHaveLength(261);
    expect(replayTable(resting(200), resting(260))).toEqual(table);
  });

  it('平常一秒 48 分钟；离先下班的那一边 100 分钟起慢下来，60 分钟以后一秒 19 分钟', () => {
    for (const minute of [0, 50, 99, 100]) expect(step(minute), `${minute}`).toBeCloseTo(1000 / 48, 6);
    expect(step(101)).toBeGreaterThan(1000 / 48);
    // 走了四分之一：0.25 × 0.25 × (3 - 0.5) = 0.15625，一秒 48 - 29 × 0.15625 = 43.46875 分钟；走了一半是正中间，33.5。
    expect(step(115)).toBeCloseTo(1000 / 43.46875, 6);
    expect(step(130)).toBeCloseTo(1000 / 33.5, 6);
    for (const minute of [160, 200, 259]) expect(step(minute), `${minute}`).toBeCloseTo(1000 / 19, 6);
    expect(step(159)).toBeLessThan(1000 / 19);
  });

  it('平常的一班一共 12 秒上下', () => {
    // 440、460 还完车：前 340 分钟 7.1 秒，慢下来的 60 分钟约 1.9 秒，最后 60 分钟 3.2 秒。
    const total = replayTable(resting(440), resting(460)).at(-1) ?? 0;
    expect(total).toBeGreaterThan(11_500);
    expect(total).toBeLessThan(12_500);
  });

  it('分钟折算成毫秒：中间匀着走，两头夹住', () => {
    expect(msAt(table, 0)).toBe(0);
    expect(msAt(table, -3)).toBe(0);
    expect(msAt(table, 48)).toBeCloseTo(1000, 6);
    expect(msAt(table, 24.5)).toBeCloseTo((24.5 * 1000) / 48, 6);
    expect(msAt(table, 200.5)).toBeCloseTo(((table[200] ?? 0) + (table[201] ?? 0)) / 2, 6);
    expect(msAt(table, 260)).toBe(table[260]);
    expect(msAt(table, 999)).toBe(table[260]);
  });

  it('毫秒折算回分钟：和上面互逆，两头夹住', () => {
    expect(minuteAtMs(table, 0)).toBe(0);
    expect(minuteAtMs(table, -10)).toBe(0);
    expect(minuteAtMs(table, 1000)).toBeCloseTo(48, 6);
    for (const minute of [0.25, 60, 130.5, 200.75, 259.9]) expect(minuteAtMs(table, msAt(table, minute))).toBeCloseTo(minute, 6);
    expect(minuteAtMs(table, (table[260] ?? 0) - 1)).toBeLessThan(260);
    expect(minuteAtMs(table, table[260] ?? 0)).toBe(260);
    expect(minuteAtMs(table, 1e9)).toBe(260);
  });
});

describe('桌面的颜色', () => {
  it('早上灰白，下午发黄，傍晚最暖；中间匀着变，之前之后停在两头', () => {
    expect(lightAt(0)).toBe('rgb(230, 227, 218)');
    expect(lightAt(210)).toBe('rgb(235, 228, 211)');
    // 210 和 400 正中间。
    expect(lightAt(305)).toBe('rgb(234, 224, 201)');
    expect(lightAt(400)).toBe('rgb(233, 219, 190)');
    expect(lightAt(450)).toBe('rgb(230, 208, 172)');
    expect(lightAt(500)).toBe('rgb(222, 190, 152)');
    expect(lightAt(999)).toBe('rgb(222, 190, 152)');
    expect(lightAt(-10)).toBe('rgb(230, 227, 218)');
  });
});

describe('合成一场', () => {
  it('两边各走各的车道，时限、班车都传到说的话里，放到晚的那一边还完车', () => {
    // 你 1201 在 3 到 33，1203 在 34 到 49，155 还完车。对手等到 80 才去 1201，81 到 111，贵宾时限 100 误了；多等 5 分钟，
    // 160 还完车。
    const world = controlledWorld({ 1201: departure(), 1203: stayover() });
    const you = twoRooms(world, 49, act.call(), act.service(1201), act.service(1203));
    const rival = cardAfter(
      world,
      act.call(),
      act.service(1203),
      ...waits(19, 80),
      act.service(1201),
      ...waits(111, 119),
      act.break(),
      act.wait(5),
      act.finish(),
    );
    const vips = [{ room: 1201, deadline: 100 }];
    const race = raceOf(you, rival, 'novice', vips, 150, STANDARD, GEOMETRY);
    expect(race.you).toEqual(replaySide(you, STANDARD, GEOMETRY, 'you'));
    expect(race.rival).toEqual(replaySide(rival, STANDARD, GEOMETRY, 'novice'));
    expect(race.table).toEqual(replayTable(race.you, race.rival));
    expect(race.end).toBe(160);
    expect(race.lines).toEqual(replayLines(you, rival, vips, 150, STANDARD, race.table));
    expect(only(race.lines, 'late', 'gone')).toEqual([
      { kind: 'late', at: 100, who: 'rival', room: 1201, deadline: 'vip', minutes: 30 },
      { kind: 'gone', at: 150 },
    ]);
    // 换过来看，晚的是你：还是放到 160。
    expect(raceOf(rival, you, 'last', [], NO_BUS, STANDARD, GEOMETRY).end).toBe(160);
  });
});
