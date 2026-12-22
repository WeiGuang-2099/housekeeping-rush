/**
 * 赶不赶得上车（src/policies/odds.ts）的单元测试：从一组下班时间里读把握、最早做得到的时刻和今天的车，用手写的数组查；
 * finishes 和 doorFinishes 用只有一两间房、一件意外也没有的小酒店查（tests/helpers/bus.ts，手算用的数写在它开头）。随机局面上
 * 和规则的对照、不泄露、把握准不准，见 tests/odds.property.test.ts。
 */

import { describe, expect, it } from 'vitest';
import {
  apply,
  fromClock,
  initial,
  MESS_LEVELS,
  observe,
  PARAMS,
  SHIFT_START_OF_DAY,
  toClock,
  type BusPace,
  type Minute,
} from '../src/engine';
import { busAtOrAfter, busLine, chanceBy, doorFinishes, finishBy, finishes } from '../src/policies/odds';
import { ALWAYS_SHOWER, quietWorld, readyAt } from './helpers/bus';
import { act, play, waitUntil } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { departure, stayover } from './helpers/world';

const { standard } = PARAMS;

/** 各个下班时间各有几个。 */
function tally(times: readonly Minute[]): Record<Minute, number> {
  const counts: Record<Minute, number> = {};
  for (const minute of times) counts[minute] = (counts[minute] ?? 0) + 1;
  return counts;
}

/** values 里的数各占几分之几。 */
function shares(times: readonly Minute[], values: readonly Minute[]): number[] {
  const counts = tally(times);
  return values.map((value) => (counts[value] ?? 0) / times.length);
}

/** 每一项和期望差不到 0.08：600 个场景里一项的比例，标准差不超过 0.0205。随机流由任务单派生，每次跑都一样。 */
function expectShares(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((share, index) => expect(Math.abs(share - (expected[index] ?? NaN)), `第 ${index} 项 ${share}`).toBeLessThan(0.08));
}

describe('chanceBy：不晚于那班车的占几分之几', () => {
  const TIMES = [10, 20, 20, 30];

  it.each<[string, line: Minute, chance: number]>([
    ['比最早的还早：一个都赶不上', 9, 0],
    ['正好是最早的钟点：算赶上', 10, 0.25],
    ['夹在中间', 19, 0.25],
    ['一样早的几个一起算', 20, 0.75],
    ['比最晚的早 1 分钟', 29, 0.75],
    ['正好是最晚的钟点：都赶上', 30, 1],
    ['更晚', 99, 1],
  ])('%s', (_name, line, chance) => {
    expect(chanceBy(TIMES, line)).toBe(chance);
  });

  it('只有一个场景：不是 0 就是 1', () => {
    expect([chanceBy([42], 41), chanceBy([42], 42)]).toEqual([0, 1]);
  });

  it('一个场景都没有：抛错，不给 0 除以 0', () => {
    expect(() => chanceBy([], 10)).toThrow('赶车：没有推演出下班时间');
  });
});

describe('finishBy：至少占这么大一部分的场景做得到的最早时刻', () => {
  const TEN = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

  it.each<[string, share: number, minute: Minute]>([
    ['十个里三个', 0.3, 30],
    ['三成多一点就要四个', 0.301, 40],
    ['不到一个也要一个', 0.001, 10],
    ['全部', 1, 100],
  ])('%s', (_name, share, minute) => {
    expect(finishBy(TEN, share)).toBe(minute);
  });

  it('比例乘场景数因为浮点误差大了一丁点，不多要一个：0.55 × 100 是 55.00000000000001，还是第 55 个', () => {
    expect(0.55 * 100).toBeGreaterThan(55);
    const times = Array.from({ length: 100 }, (_, index) => index + 1);
    expect(finishBy(times, 0.55)).toBe(55);
  });

  it('一个场景都没有：抛错', () => {
    expect(() => finishBy([], 0.4)).toThrow('赶车：没有推演出下班时间');
  });
});

describe('busAtOrAfter：不早于这一刻的第一班车，从整点数起', () => {
  it.each<[from: string, bus: string]>([
    ['08:30', '08:40'],
    ['08:40', '08:40'],
    ['08:41', '09:00'],
    ['15:59', '16:00'],
    ['16:00', '16:00'],
    ['16:01', '16:20'],
  ])('标准档 20 分钟一班：%s 以后的第一班是 %s', (from, bus) => {
    expect(toClock(busAtOrAfter(fromClock(from), standard))).toBe(bus);
  });

  it('几分钟一班从参数读：ODD_PARAMS 是 12 分钟一班，照样停在整点上', () => {
    const { every } = ODD_PARAMS.bus;
    expect(toClock(busAtOrAfter(0, ODD_PARAMS))).toBe('08:36');
    for (let minute = 0; minute <= 120; minute++) {
      const bus = busAtOrAfter(minute, ODD_PARAMS);
      expect(bus - minute).toBeGreaterThanOrEqual(0);
      expect(bus - minute).toBeLessThan(every);
      expect((bus + SHIFT_START_OF_DAY) % every).toBe(0);
    }
    expect(toClock(busAtOrAfter(fromClock('15:49'), ODD_PARAMS))).toBe('16:00');
  });
});

describe('busLine：今天要赶的那班', () => {
  // 十个场景：第 2 个 16:01，第 3 个 16:21，第 4 个 16:41，第 5 个 17:01 做完。
  const TIMES = ['15:50', '16:01', '16:21', '16:41', '17:01', '17:02', '17:03', '17:04', '17:05', '17:06'].map(fromClock);

  it.each<[BusPace, need: number, bus: string]>([
    ['loose', 5, '17:20'],
    ['normal', 4, '17:00'],
    ['tight', 3, '16:40'],
    ['hard', 2, '16:20'],
  ])('松紧 %s：十个场景里至少 %i 个赶得上的最早一班是 %s', (pace, need, bus) => {
    expect(standard.bus.share[pace] * 10).toBe(need);
    expect(toClock(busLine(TIMES, standard, pace))).toBe(bus);
  });

  it('那个场景正好踩着点：就是那一班', () => {
    expect(toClock(busLine([fromClock('16:00'), fromClock('18:00')], standard, 'normal'))).toBe('16:00');
  });
});

describe('finishes：从这个 View 起照手写规则做到下班', () => {
  it('只剩一间住一晚的退房房：t 出发，t + 1 到，做 24、30 或者 48 分钟，走回来 1，还车 5；三种各占四成、五成、一成', () => {
    const world = quietWorld({ 1201: departure() });
    const times = finishes(observe(world, readyAt(world, 200)), world.params);
    expect(times).toHaveLength(600);
    expect(Object.keys(tally(times))).toEqual(['231', '237', '255']);
    expectShares(shares(times, [231, 237, 255]), [0.4, 0.5, 0.1]);
  });

  it('从早到晚排好，抽几个场景从参数读', () => {
    const world = quietWorld({ 1201: departure(), 1203: departure() }, { bus: { ...standard.bus, scenarios: 37 } });
    const times = finishes(observe(world, initial(world)), world.params);
    expect(times).toHaveLength(37);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Set(times).size).toBeGreaterThan(1);
  });

  it('看得到的已经定了：房间都做完了，每个场景都一样', () => {
    const world = quietWorld({ 1201: departure() });
    const state = play(world, readyAt(world, 200), act.service(1201));
    // 普通的 30 分钟：231 做完，走 1，还车 5。
    expect(new Set(finishes(observe(world, state), world.params))).toEqual(new Set([237]));
  });

  it('罚时算在里面：贵宾时限 230，整洁的 225 做完，普通的 231、灾难的 249 都晚了，罚 30', () => {
    const world = quietWorld({ 1201: departure({ vipDeadline: 230 }) });
    const times = finishes(observe(world, readyAt(world, 200)), world.params);
    expect(Object.keys(tally(times))).toEqual(['231', '267', '285']);
  });

  it('班次已经结束：抛错', () => {
    const world = quietWorld({ 1201: departure() });
    const ended = play(world, readyAt(world, 200), act.service(1201), act.finish());
    expect(() => finishes(observe(world, ended), world.params)).toThrow('班次已经结束');
  });
});

describe('doorFinishes：第一次去开一间房的门，三种脏乱各自几点下班', () => {
  it('只剩这一间：整洁的都是 231，普通的都是 237，灾难的都是 255，每个场景的门都开得了', () => {
    const world = quietWorld({ 1201: departure() });
    const times = doorFinishes(observe(world, readyAt(world, 200)), world.params, 1201);
    expect({ tidy: tally(times.tidy), normal: tally(times.normal), disaster: tally(times.disaster) }).toEqual({
      tidy: { 231: 600 },
      normal: { 237: 600 },
      disaster: { 255: 600 },
    });
  });

  it('别的都不动：另一间的脏乱每个场景在三档里是同一个，三组逐个正好差 6 分钟和 24 分钟', () => {
    const world = quietWorld({ 1201: departure(), 1203: departure({ clue: 'threeNightsPlus' }) });
    const { tidy, normal, disaster } = doorFinishes(observe(world, readyAt(world, 200)), world.params, 1201);
    expect(new Set(tidy).size).toBe(3);
    expect(normal).toEqual(tidy.map((minute) => minute + 6));
    expect(disaster).toEqual(tidy.map((minute) => minute + 24));
  });

  it('第一步就是去这一间，不管手写规则自己想先去哪间：先做 1202，1201 的贵宾时限就赶不上', () => {
    // 手写规则会先去有时限的 1201：236 到，整洁的 260 做完，赶得上 270；再做同一个门位的 1202，走 1、还车 5。
    // 先去 1202：整洁的 260 做完，1201 最早 284 做完，过了 270，罚 30。
    const world = quietWorld({ 1201: departure({ vipDeadline: 270 }), 1202: departure() });
    const view = observe(world, readyAt(world, 235));
    const done = [284, 290, 308];
    expect(Object.keys(tally(doorFinishes(view, world.params, 1201).tidy))).toEqual(done.map((minute) => String(minute + 6)));
    expect(Object.keys(tally(doorFinishes(view, world.params, 1202).tidy))).toEqual(done.map((minute) => String(minute + 6 + 30)));
  });

  it('只留门真的开了的场景：游客 30 出发、31 到门口时还在房里的不算，三档一样多', () => {
    // 开工时不在房里的三成，在的七成里 15 到 31 之间出门的占 17 / 135：一共 0.388。
    const world = quietWorld({ 1201: stayover({ clue: 'tourist' }) });
    const { tidy, normal, disaster } = doorFinishes(observe(world, waitUntil(world, initial(world), 30)), world.params, 1201);
    expectShares([tidy.length / 600], [0.3 + (0.7 * 17) / 135]);
    expect([normal.length, disaster.length]).toEqual([tidy.length, tidy.length]);
  });

  it('每个场景里都有淋浴声：门都不开，三组都是空的', () => {
    const world = quietWorld({ 1201: stayover() }, { events: ALWAYS_SHOWER });
    expect(doorFinishes(observe(world, readyAt(world, 200)), world.params, 1201)).toEqual({ tidy: [], normal: [], disaster: [] });
  });

  it('抽几个场景：不说就从参数读；说了几个就抽几个，正好是多抽时排在前面的那几个', () => {
    const rooms = { 1201: departure(), 1203: departure({ clue: 'threeNightsPlus' }) } as const;
    const world = quietWorld(rooms, { bus: { ...standard.bus, scenarios: 9 } });
    const view = observe(world, readyAt(world, 200));
    expect(doorFinishes(view, world.params, 1201).tidy).toHaveLength(9);
    // 多抽一个，三档各多一个下班时间，已经有的一个都不变。
    let before = doorFinishes(view, world.params, 1201, 1);
    expect(before.tidy).toHaveLength(1);
    for (let count = 2; count <= 12; count++) {
      const times = doorFinishes(view, world.params, 1201, count);
      for (const mess of MESS_LEVELS) {
        const added = tally(times[mess]);
        for (const minute of before[mess]) added[minute] = (added[minute] ?? 0) - 1;
        expect(Object.values(added).filter((left) => left !== 0), `${mess} 抽 ${count} 个`).toEqual([1]);
      }
      before = times;
    }
    // 参数里写 9 个，和直接说 9 个是同一批。
    expect(doorFinishes(view, world.params, 1201)).toEqual(doorFinishes(view, { ...world.params, bus: standard.bus }, 1201, 9));
  });

  it('开过门的房间抛错', () => {
    const world = quietWorld({ 1201: departure() });
    const state = readyAt(world, 200);
    const opened = observe(world, apply(world, state, act.service(1201)));
    expect(() => doorFinishes(opened, world.params, 1201)).toThrow('1201 开过门');
  });
});
