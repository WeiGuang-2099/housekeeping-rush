/**
 * 每班赶一班车的界面数据（src/ui/bus.ts）的测试：今天要赶哪班、把握写成几成、定成败的门三档各有几成、主界面那一条说哪一班、
 * 班次结束以后赶没赶上。
 *
 * 局面用一件意外也没有的小酒店（tests/helpers/bus.ts，手算用的数写在它开头）：只剩 1201 一间住一晚的退房房时，t 从服务间出发，
 * 四成 t + 31 还完车，五成 t + 37，一成 t + 55，所以那班车定在哪儿，就知道有几成。标准档的车是整点起每 20 分钟一班：450 是
 * 16:00，430、470、490 是前后几班。余量的数怎么来的见 tests/ui-slack.test.ts，这里只查它是哪班车减最早几点还完车。
 *
 * 1. 今天要赶的那班（todaysBus）：照开工的 View 和考勤卡的松紧定；做过事的 View 抛错。
 * 2. 几成（tenthsOf）：两头是 0 和 10，中间四舍五入，至少 1、至多 9；界线从参数读。
 * 3. 主界面那一条（busBar）五种说法：还说不准、稳了（前面还有一班有戏的，或者没有）、赶不上了（往后第一班有戏的，跳过没戏的）、
 *    违规、班次结束为 null。几分钟一班、多大算有戏、多小算定了都从参数读；同一个 View 只算一次，换了车重算。随机的班次上另有
 *    一条性质，把"说的是哪一班"照文件开头的规矩一班一班核对。
 * 4. 赶没赶上（busResult）：不晚于那班车算赶上，早几班怎么数，违规和判负的不算，老手照它自己的成绩看。
 * 5. ODD_PARAMS、BUS_PARAMS 里赶车的界面读的每一项都和三档不同。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { initial, observe, PARAMS, toClock, type BusPace, type Params, type State, type World } from '../src/engine';
import { chanceBy, doorFinishes, finishes } from '../src/policies/odds';
import { rulebook } from '../src/policies/rulebook';
import { busBar, busResult, doorChances, tenthsOf, todaysBus, type BusBar } from '../src/ui/bus';
import type { FailedSettlement, ScoredSettlement } from '../src/ui/settlement';
import { earliestFinish } from '../src/ui/slack';
import { ALWAYS_SHOWER, quietWorld, readyAt } from './helpers/bus';
import { act, play } from './helpers/drive';
import { generateWithEvents } from './helpers/events';
import { BUS_PARAMS, numbersUsedByBus, ODD_PARAMS } from './helpers/params';
import { at, deepFreeze, picksArb, playShift, policyChooser, RUNS, seedArb, TIERS, TIMEOUT } from './helpers/play';
import { leadGame, scoredSettle } from './helpers/settlement';
import { departure, stayover } from './helpers/world';

const { standard } = PARAMS;

/** 标准档的赶车参数，改几样。 */
function withBus(extra: Partial<Params['bus']>): Partial<Params> {
  return { bus: { ...standard.bus, ...extra } };
}

/** 主界面那一条，查的时候一定要有。 */
function barOf(world: World, state: State, line: number): BusBar {
  const bar = busBar(observe(world, state), world.params, line);
  if (bar === null) throw new Error('测试：班次还没结束，应该有那一条');
  return bar;
}

/** 那一条里说的是哪一班、怎么了、几成。 */
function said(world: World, state: State, line: number): Pick<BusBar, 'line' | 'today' | 'bus' | 'tenths'> {
  const { today, bus, tenths } = barOf(world, state, line);
  return { line, today, bus, tenths };
}

describe('todaysBus：今天要赶的那班', () => {
  // 开工前就退了房、一开工就能休息：打电话 2，走 1，打扫 24、30 或 48，走 1，休息 30，还车 5，63、69 或 87 还完车。
  // 6 分钟一班：66（09:36）赶得上四成，72（09:42）九成，90（10:00）都赶得上。
  const opening = quietWorld(
    { 1201: departure() },
    {
      shift: { ...standard.shift, breakEarliest: 0 },
      checkout: {
        beforeStart: { share: 1 },
        early: { ...standard.checkout.early, share: 0 },
        late: { ...standard.checkout.late, share: 0 },
        lateCheckout: { ...standard.checkout.lateCheckout, share: 0 },
      },
      ...withBus({ every: 6, share: { loose: 0.95, normal: 0.6, tight: 0.5, hard: 0.2 } }),
    },
  );

  it.each<[BusPace, share: number, clock: string]>([
    ['loose', 0.95, '10:00'],
    ['normal', 0.6, '09:42'],
    ['tight', 0.5, '09:42'],
    ['hard', 0.2, '09:36'],
  ])('松紧 %s：把握不小于 %d 的第一班是 %s', (pace, share, clock) => {
    expect(opening.params.bus.share[pace]).toBe(share);
    expect(toClock(todaysBus(observe(opening, initial(opening)), opening.params, pace))).toBe(clock);
  });

  it('View 已经做过事了：抛错，等一分钟也算做过', () => {
    const waited = observe(opening, play(opening, initial(opening), act.wait(1)));
    expect(() => todaysBus(waited, opening.params, 'normal')).toThrow('今天要赶的那班照开工的 View 定');
  });
});

describe('tenthsOf：把握写成几成', () => {
  it.each<[chance: number, tenths: number]>([
    [0, 0],
    [0.03, 0],
    [0.031, 1],
    [0.1, 1],
    [0.149, 1],
    [0.15, 2],
    [0.44, 4],
    [0.45, 5],
    [0.949, 9],
    [0.969, 9],
    [0.97, 10],
    [1, 10],
  ])('标准档的界线是 0.03：%d 写 %i', (chance, tenths) => {
    expect(standard.bus.settled).toBe(0.03);
    expect(tenthsOf(chance, standard)).toBe(tenths);
  });

  it('界线从参数读：ODD_PARAMS 是 0.05', () => {
    expect(ODD_PARAMS.bus.settled).toBe(0.05);
    expect([0.05, 0.051, 0.949, 0.95].map((chance) => tenthsOf(chance, ODD_PARAMS))).toEqual([0, 1, 9, 10]);
  });
});

describe('doorChances：第一次去开门，三档各有多大可能赶上', () => {
  const one = quietWorld({ 1201: departure() });

  it.each<[line: number, chances: readonly [tidy: number, normal: number, disaster: number]]>([
    [448, [0, 0, 0]],
    [449, [1, 0, 0]],
    [455, [1, 1, 0]],
    [473, [1, 1, 1]],
  ])('只剩这一间，418 出发，整洁 449、普通 455、灾难 473 还完车：赶 %i 那班', (line, [tidy, normal, disaster]) => {
    expect(doorChances(observe(one, readyAt(one, 418)), one.params, 1201, line)).toEqual({ tidy, normal, disaster });
  });

  it('后面还有一间住一晚的（同一个门位）：这一间越乱，留给它的越少', () => {
    // t 出发：t + 1 到，两间接着做，走 1，还车 5。那班车是 t + 7 + 54：这一间整洁（24）时，后一间做 30 分钟以内都行，九成；
    // 普通（30）时后一间要整洁，四成；灾难（48）时赶不上。
    const two = quietWorld({ 1201: departure(), 1202: departure() });
    const chances = doorChances(observe(two, readyAt(two, 200)), two.params, 1201, 261);
    expect(chances?.tidy).toBeCloseTo(0.9, 1);
    expect(chances?.normal).toBeCloseTo(0.4, 1);
    expect(chances?.disaster).toBe(0);
  });

  it('只抽几个场景：把握是最前面那几个里占几分之几，不说就照参数抽', () => {
    const two = quietWorld({ 1201: departure(), 1202: departure() });
    const view = observe(two, readyAt(two, 200));
    for (const count of [1, 3, 7]) {
      const times = doorFinishes(view, two.params, 1201, count);
      expect(times.normal).toHaveLength(count);
      const share = (group: readonly number[]): number => group.filter((minute) => minute <= 261).length / count;
      expect(doorChances(view, two.params, 1201, 261, count)).toEqual({
        tidy: share(times.tidy),
        normal: share(times.normal),
        disaster: share(times.disaster),
      });
    }
    const all = doorChances(view, two.params, 1201, 261);
    expect(all).toEqual(doorChances(view, two.params, 1201, 261, standard.bus.scenarios));
    // 头一个场景的把握不是 0 就是 1，和全部场景的不一样。
    expect(all).not.toEqual(doorChances(view, two.params, 1201, 261, 1));
  });

  it('没有一个场景里门开得了：null', () => {
    const shower = quietWorld({ 1201: stayover() }, { events: ALWAYS_SHOWER });
    expect(doorChances(observe(shower, readyAt(shower, 200)), shower.params, 1201, 450)).toBeNull();
  });
});

describe('busBar：主界面那一条', () => {
  const oneNight = quietWorld({ 1201: departure() });
  const party = quietWorld({ 1201: departure({ clue: 'partyOrFamily' }) });

  it('还说不准：说的就是今天那班', () => {
    expect(said(oneNight, readyAt(oneNight, 418), 450)).toEqual({ line: 450, today: 'open', bus: 450, tenths: 4 });
  });

  it('还说不准，只剩半成：照样说今天那班，不往后找', () => {
    // 419 出发，整洁的 450 还完车，正好踩着点。
    expect(said(party, readyAt(party, 419), 450)).toEqual({ line: 450, today: 'open', bus: 450, tenths: 1 });
  });

  it('稳了，前面还有一班有戏的：往前说第一班还没稳的，也稳了的那一班跳过去', () => {
    // 418 出发，最晚 473：490、510 都稳了，470 有九成。
    expect(said(oneNight, readyAt(oneNight, 418), 490)).toEqual({ line: 490, today: 'safe', bus: 470, tenths: 9 });
    expect(said(oneNight, readyAt(oneNight, 418), 510)).toEqual({ line: 510, today: 'safe', bus: 470, tenths: 9 });
  });

  it('稳了，前面第一班没稳的没戏：还说今天那班稳了，不管中间隔着几班稳了的', () => {
    // 414 出发，整洁的 445、普通的 451、灾难的 469：470 稳了，450 只有半成。
    expect(said(party, readyAt(party, 414), 470)).toEqual({ line: 470, today: 'safe', bus: 470, tenths: 10 });
    expect(said(party, readyAt(party, 414), 490)).toEqual({ line: 490, today: 'safe', bus: 490, tenths: 10 });
  });

  it('赶不上了：往后说第一班有戏的', () => {
    expect(said(oneNight, readyAt(oneNight, 418), 430)).toEqual({ line: 430, today: 'lost', bus: 450, tenths: 4 });
  });

  it('赶不上了，后一班只有半成，没戏：跳过去，说再后一班', () => {
    expect(said(party, readyAt(party, 419), 430)).toEqual({ line: 430, today: 'lost', bus: 470, tenths: 4 });
  });

  it('赶不上了，往后第一班有戏的已经稳了：说它稳了', () => {
    // 续住房 12、15、24 分钟，434 出发：453、456、465 还完车，都晚于 450，都不晚于 470。
    const stay = quietWorld({ 1201: stayover() });
    expect(said(stay, readyAt(stay, 434), 450)).toEqual({ line: 450, today: 'lost', bus: 470, tenths: 10 });
  });

  it('违规了：不管多早，不说余量和把握', () => {
    const found = { type: 'lostProperty', room: 1201, valuable: false } as const;
    const world: World = { ...quietWorld({ 1201: departure(), 1202: departure() }, { events: standard.events }), events: [found] };
    const asked = play(world, readyAt(world, 200), act.service(1201));
    expect(said(world, asked, 450).today).not.toBe('void');
    const state = play(world, asked, act.respond('ignore'));
    expect(said(world, state, 450)).toEqual({ line: 450, today: 'void', bus: 450, tenths: 0 });
  });

  it('班次结束了：null', () => {
    const ended = play(oneNight, readyAt(oneNight, 200), act.service(1201), act.finish());
    expect(ended.ended).toBe('returned');
    expect(busBar(observe(oneNight, ended), oneNight.params, 450)).toBeNull();
  });

  it('余量是说的那一班减最早几点还完车，跟着换班', () => {
    const state = readyAt(oneNight, 418);
    const earliest = earliestFinish(observe(oneNight, state), oneNight.params);
    for (const [line, bus] of [
      [450, 450],
      [490, 470],
      [430, 450],
    ] as const) {
      const bar = barOf(oneNight, state, line);
      expect(bar.earliest).toEqual(earliest);
      expect(bar.slack).toBe(bus - earliest.at);
    }
  });

  describe('数从参数读', () => {
    it('几分钟一班：12 分钟一班时，406 出发，437、443、461 还完车', () => {
      const world = quietWorld({ 1201: departure() }, withBus({ every: 12 }));
      const state = readyAt(world, 406);
      expect(said(world, state, 426)).toEqual({ line: 426, today: 'lost', bus: 438, tenths: 4 });
      expect(said(world, state, 474)).toEqual({ line: 474, today: 'safe', bus: 450, tenths: 9 });
    });

    it('多大算有戏：提到五成，四成的那一班就没戏了，往后、往前都不说它', () => {
      // 415 出发，446、452、470 还完车：450 有四成，470 稳了。
      expect(said(oneNight, readyAt(oneNight, 415), 430)).toEqual({ line: 430, today: 'lost', bus: 450, tenths: 4 });
      expect(said(oneNight, readyAt(oneNight, 415), 470)).toEqual({ line: 470, today: 'safe', bus: 450, tenths: 4 });
      const world = quietWorld({ 1201: departure() }, withBus({ share: { ...standard.bus.share, hard: 0.5 } }));
      expect(said(world, readyAt(world, 415), 430)).toEqual({ line: 430, today: 'lost', bus: 470, tenths: 10 });
      expect(said(world, readyAt(world, 415), 470)).toEqual({ line: 470, today: 'safe', bus: 470, tenths: 10 });
    });

    it('把握正好等于有戏的界线：算有戏，往后、往前都说它；界线再高一点点就不说了', () => {
      // 415 出发，450 有四成上下，抽出来正好是多少，界线就定多少；场景 600 个，再高 0.001 就超过它了。
      const exact = chanceBy(finishes(observe(oneNight, readyAt(oneNight, 415)), oneNight.params), 450);
      for (const [hard, bus] of [
        [exact, 450],
        [exact + 0.001, 470],
      ] as const) {
        const world = quietWorld({ 1201: departure() }, withBus({ share: { ...standard.bus.share, hard } }));
        expect(said(world, readyAt(world, 415), 430)).toMatchObject({ today: 'lost', bus });
        expect(said(world, readyAt(world, 415), 470)).toMatchObject({ today: 'safe', bus });
      }
    });

    it('多小算定了：一成半以内都算定了，九成的 470 就稳了，说 450 的四成', () => {
      const world = quietWorld({ 1201: departure() }, withBus({ settled: 0.15 }));
      expect(said(world, readyAt(world, 418), 470)).toEqual({ line: 470, today: 'safe', bus: 450, tenths: 4 });
    });
  });

  describe('同一个 View 只算一次', () => {
    it('再问一遍给的是同一个对象；换了一班车重算，再换回来也对', () => {
      const view = observe(oneNight, readyAt(oneNight, 418));
      const first = busBar(view, oneNight.params, 450);
      expect(busBar(view, oneNight.params, 450)).toBe(first);
      expect(busBar(view, oneNight.params, 490)).toMatchObject({ line: 490, today: 'safe', bus: 470 });
      expect(busBar(view, oneNight.params, 450)).toEqual(first);
    });

    it('内容一样的另一个 View 各算各的，结果相同', () => {
      const state = readyAt(oneNight, 418);
      const first = busBar(observe(oneNight, state), oneNight.params, 450);
      const second = busBar(observe(oneNight, state), oneNight.params, 450);
      expect(second).not.toBe(first);
      expect(second).toEqual(first);
    });
  });

  it('性质：随机的班次上，说的是哪一班都照规矩', () => {
    const few = deepFreeze({ ...standard, bus: { ...standard.bus, scenarios: 24 } });
    const { every, share } = few.bus;
    fc.assert(
      fc.property(seedArb, picksArb, fc.nat({ max: 80 }), fc.nat(), fc.integer({ min: -4, max: 6 }), (seed, picks, takeOverAt, moment, offset) => {
        const world = generateWithEvents(seed, few);
        const { states } = playShift(world, picks, Number.POSITIVE_INFINITY, policyChooser(rulebook, takeOverAt));
        const running = states.filter((state) => state.ended === null && !state.violation);
        const view = deepFreeze(observe(world, at(running, moment % running.length)));
        const line = 450 + every * offset;
        const bar = busBar(view, few, line);
        if (bar === null) throw new Error('测试：班次还没结束');

        const times = finishes(view, few);
        const tenths = (bus: number): number => tenthsOf(chanceBy(times, bus), few);
        const hopeful = (bus: number): boolean => chanceBy(times, bus) >= share.hard;
        expect(bar.line).toBe(line);
        expect(bar.tenths).toBe(tenths(bar.bus));
        expect(bar.slack).toBe(bar.bus - earliestFinish(view, few).at);
        expect(Math.abs(bar.bus - line) % every).toBe(0);
        if (tenths(line) > 0 && tenths(line) < 10) {
          expect(bar).toMatchObject({ today: 'open', bus: line });
        } else if (tenths(line) === 0) {
          expect(bar.today).toBe('lost');
          expect(bar.bus).toBeGreaterThan(line);
          expect(hopeful(bar.bus)).toBe(true);
          for (let bus = line; bus < bar.bus; bus += every) expect(hopeful(bus)).toBe(false);
        } else {
          expect(bar.today).toBe('safe');
          let unsure = line;
          while (tenths(unsure) === 10) unsure -= every;
          expect(bar.bus).toBe(hopeful(unsure) ? unsure : line);
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);
});

describe('busResult：赶没赶上', () => {
  const { world, state } = leadGame();
  const base = scoredSettle(world, state);
  const LINE = 450;

  /** 你 you 分钟、老手 veteran 分钟还完车（罚时算在里面），别的照 leadGame 的结算。 */
  function settlement(you: number, veteran = 440, extra: Partial<ScoredSettlement> = {}): ScoredSettlement {
    return {
      ...base,
      you: { ...base.you, score: { ...base.you.score, equivalentFinish: you } },
      veteran: { ...base.veteran, score: { ...base.veteran.score, equivalentFinish: veteran } },
      ...extra,
    };
  }

  it.each<[string, finish: number, expected: { stamp: string; margin: number; busesEarly: number }]>([
    ['踩着点', 450, { stamp: 'caught', margin: 0, busesEarly: 0 }],
    ['早 19 分钟，前一班还差 1 分钟', 431, { stamp: 'caught', margin: 19, busesEarly: 0 }],
    ['早 20 分钟，赶得上前一班', 430, { stamp: 'caught', margin: 20, busesEarly: 1 }],
    ['早 59 分钟，早两班', 391, { stamp: 'caught', margin: 59, busesEarly: 2 }],
    ['晚 1 分钟', 451, { stamp: 'missed', margin: -1, busesEarly: 0 }],
    ['晚了一班还多', 480, { stamp: 'missed', margin: -30, busesEarly: 0 }],
  ])('%s', (_name, finish, expected) => {
    expect(busResult(settlement(finish), LINE, standard)).toEqual({
      line: LINE,
      finish,
      veteranFinish: 440,
      veteranCaught: true,
      ...expected,
    });
  });

  it('早几班从参数读：12 分钟一班时，早 30 分钟是早两班', () => {
    expect(busResult(settlement(420), LINE, standard).busesEarly).toBe(1);
    expect(busResult(settlement(420), LINE, ODD_PARAMS).busesEarly).toBe(2);
  });

  it('违规的不算赶上：再早也盖违规的章，不说早几班', () => {
    const violations: ScoredSettlement['violations'] = [{ event: 'lostProperty', at: 300, room: 1307, saved: 3 }];
    expect(busResult(settlement(400, 440, { violations }), LINE, standard)).toMatchObject({
      stamp: 'violation',
      finish: 400,
      margin: 50,
      busesEarly: 0,
    });
  });

  it('判负的没有下班时间，也不算赶上；老手的照样看', () => {
    const { you, veteran, novice, oracle } = settlement(400, 440);
    const failed: FailedSettlement = {
      kind: 'failed',
      you: { walkedMinutes: you.score.walkedMinutes, log: you.log },
      veteran,
      novice,
      oracle,
      failure: { at: 300, room: 1307 },
    };
    expect(busResult(failed, LINE, standard)).toEqual({
      line: LINE,
      stamp: 'failed',
      finish: null,
      margin: null,
      busesEarly: 0,
      veteranFinish: 440,
      veteranCaught: true,
    });
  });

  it('老手赶没赶上看它自己的成绩：踩着点算赶上，晚 1 分钟不算，和你赶没赶上无关', () => {
    expect(busResult(settlement(500, 450), LINE, standard)).toMatchObject({ stamp: 'missed', veteranFinish: 450, veteranCaught: true });
    expect(busResult(settlement(400, 451), LINE, standard)).toMatchObject({ stamp: 'caught', veteranFinish: 451, veteranCaught: false });
  });
});

describe('自检', () => {
  it.each([
    ['ODD_PARAMS', ODD_PARAMS],
    ['BUS_PARAMS', BUS_PARAMS],
  ])('%s 里赶车的界面读的每一项都和三档不同', (_name, params) => {
    const odd = numbersUsedByBus(params);
    for (const tier of TIERS) {
      const base = numbersUsedByBus(PARAMS[tier]);
      expect(Object.keys(base)).toEqual(Object.keys(odd));
      expect(Object.keys(odd).filter((name) => odd[name] === base[name]), tier).toEqual([]);
    }
  });
});
