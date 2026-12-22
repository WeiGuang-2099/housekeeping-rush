/**
 * 定成败的那扇门（src/ui/door.ts）的测试：哪扇门算，门开以前页面照什么画，第几毫秒画成什么样，响几下。画出来的牌子在
 * tests/ui-door-render.test.tsx；三档各有几成怎么算在 tests/ui-bus.test.ts。
 *
 * 局面用一件意外也没有的小酒店（tests/helpers/bus.ts，手算用的数写在它开头）。大多数用例是 418 从服务间出发去只剩的一间
 * 退房房 1201，赶 450（16:00）那班车：419 到门口，整洁的 443 做完、449 还完车，普通的 455，灾难的 473，只有整洁的赶得上。
 *
 * 1. 哪扇门（doorOf）：三档的把握最高和最低差到 params.bus.decides 才算；三个钟点、几成、真的是哪一档；没有确认以前的
 *    View、做的不是打扫、没进得了门、第二次去、违规了、把握差得不够、抽不出门开得了的场景，都不算。到门口的时刻算上路上被
 *    叫住加送毛巾的分钟；做不完的停在 17:00。先拿几个场景看一眼（params.bus.glance），差得远远不够的就到此为止：手写的局面查
 *    界线，固定种子的真实班次查结果和直接照全部场景判的一样、差得远的那些没再往下算。
 * 2. 门开以前（atDoor）：只有人和钟点换成到门口的，别的都是确认以前的。随机的班次上另有一条性质：门里换一档脏乱、换一条
 *    描述，揭晓以前的页面和牌子一模一样。
 * 3. 放的先后（revealAt、doorFrame）：敲三下，掀开，指针一档一档走，停够了才揭晓，越乱越久；揭晓以后留一会儿淡掉。
 * 4. 轴（spotOf）：第一档以前压到 LEAD 那么长，以后照分钟等比。
 * 5. 响的几下（doorCues）和画面对得上。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  apply,
  generate,
  initial,
  MESS_LEVELS,
  observe,
  PARAMS,
  type Action,
  type MessLevel,
  type Minute,
  type Params,
  type Policy,
  type RoomId,
  type State,
  type Tier,
  type View,
  type World,
} from '../src/engine';
import { novice } from '../src/policies/novice';
import { rulebook } from '../src/policies/rulebook';
import { doorChances, tenthsOf, todaysBus } from '../src/ui/bus';
import {
  atDoor,
  doorCues,
  doorFrame,
  doorOf,
  FADE_MS,
  HAND_AT,
  HOLD_MS,
  KNOCK_AT,
  KNOCK_MS,
  LEAD,
  OPEN_AT,
  revealAt,
  spotOf,
  STOP_MS,
  SWING_MS,
  type Door,
} from '../src/ui/door';
import { ALWAYS_SHOWER, quietWorld, readyAt } from './helpers/bus';
import { act, play } from './helpers/drive';
import { generateWithEvents } from './helpers/events';
import { at, deepFreeze, lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIMEOUT, type Trace } from './helpers/play';
import { withDescriptions } from './helpers/view';
import { departure, patchWorld, stayover } from './helpers/world';

const { standard } = PARAMS;
const LINE = 450;

/** 一步：确认以前和以后的 View。 */
interface Step {
  readonly before: View;
  readonly view: View;
}

/** 在 state 上做 action 这一步。 */
function step(world: World, state: State, action: Action): Step {
  return { before: observe(world, state), view: observe(world, apply(world, state, action)) };
}

/** 418 出发去只剩的 1201，里面是 mess；要改的参数写在 bus 里。 */
function lastRoom(mess: MessLevel, bus: Partial<Params['bus']> = {}): { world: World } & Step {
  const world = quietWorld({ 1201: departure({ mess }) }, { bus: { ...standard.bus, ...bus } });
  return { world, ...step(world, readyAt(world, 418), act.service(1201)) };
}

/** 一定要有的那扇门。 */
function doorIn({ before, view }: Step, params: Params, line: Minute): Door {
  const door = doorOf(before, view, params, line);
  if (door === null) throw new Error('测试：这一步开的应该是定成败的门');
  return door;
}

/** 上面那个局面的门，真的是第 found 档。 */
function doorFound(found: number): Door {
  const { world, ...views } = lastRoom(at(MESS_LEVELS, found));
  return doorIn(views, world.params, LINE);
}

/** 三档的把握，最高和最低差多少。 */
function spreadOf(chances: Readonly<Record<MessLevel, number>>): number {
  const values = MESS_LEVELS.map((mess) => chances[mess]);
  return Math.max(...values) - Math.min(...values);
}

/** 一班里每次第一次开门：确认以前的状态、那一步、开的是哪间。 */
function firstDoors({ states, actions }: Trace): { state: State; action: Action; room: RoomId }[] {
  return actions.flatMap((action, index) => {
    if (action.type !== 'service') return [];
    const opened = (state: State): boolean => state.rooms.some((room) => room.id === action.room && room.messRevealed);
    const state = at(states, index);
    return !opened(state) && opened(at(states, index + 1)) ? [{ state, action, room: action.room }] : [];
  });
}

describe('doorOf：哪扇门', () => {
  it.each([0, 1, 2])('三档只有整洁的赶得上：到门口的时刻，三个钟点，各几成，真的是第 %i 档', (found) => {
    expect(doorFound(found)).toEqual({
      room: 1201,
      kind: 'departure',
      clue: 'oneNight',
      arrive: 419,
      marks: [
        { mess: 'tidy', minutes: 24, at: 443, tenths: 10 },
        { mess: 'normal', minutes: 30, at: 449, tenths: 0 },
        { mess: 'disaster', minutes: 48, at: 467, tenths: 0 },
      ],
      found,
    });
  });

  it('几成照确认以前算：后面还有一间住一晚的，这一间整洁有九成，普通四成，灾难赶不上', () => {
    // 200 出发，两间在同一个门位，走 1 分钟、还车 5：赶 261 时两间一共不能超过 54 分钟。
    const world = quietWorld({ 1201: departure(), 1202: departure() });
    const door = doorIn(step(world, readyAt(world, 200), act.service(1201)), world.params, 261);
    expect(door.marks.map(({ tenths }) => tenths)).toEqual([9, 4, 0]);
  });

  describe('差多少才算', () => {
    it('正好差到 params.bus.decides 就算，差一点就不算', () => {
      const { world, before, view } = lastRoom('normal', { decides: 1 });
      expect(doorOf(before, view, world.params, LINE)).not.toBeNull();
      const more = lastRoom('normal', { decides: 1.01 });
      expect(doorOf(more.before, more.view, more.world.params, LINE)).toBeNull();
    });

    it('看最高和最低的差：整洁的都赶得上、普通九成、灾难四成，差六成', () => {
      const line = 200 + 7 + 72;
      for (const [decides, slow] of [
        [0.5, true],
        [0.7, false],
      ] as const) {
        const world = quietWorld({ 1201: departure(), 1202: departure() }, { bus: { ...standard.bus, decides } });
        const { before, view } = step(world, readyAt(world, 200), act.service(1201));
        expect(doorOf(before, view, world.params, line) !== null, `差 ${decides} 算定成败`).toBe(slow);
      }
    });

    it('哪一档都赶得上，或者哪一档都赶不上：不算', () => {
      const { world, before, view } = lastRoom('normal');
      expect(doorOf(before, view, world.params, 473)).toBeNull();
      expect(doorOf(before, view, world.params, 448)).toBeNull();
    });
  });

  describe('先拿几个场景看一眼（params.bus.glance）', () => {
    // 200 出发，后面还有同一个门位的一间住一晚的。整洁的都赶得上，普通九成，灾难四成，全部场景差六成；后一间是整洁的那些场景里，
    // 这一间多乱都赶得上，一点也不差，所以看头几个场景，差多少都有。
    const line = 200 + 7 + 72;
    const rooms = { 1201: departure(), 1202: departure() } as const;
    const plain = quietWorld(rooms);
    const ahead = observe(plain, readyAt(plain, 200));

    /** 照头 scenarios 个场景（不说就是全部），三档的把握最高和最低差多少。 */
    function gap(scenarios?: number): number {
      const chances = doorChances(ahead, plain.params, 1201, line, scenarios);
      if (chances === null) throw new Error('测试：退房房的门每个场景都开得了');
      return spreadOf(chances);
    }

    /** 同一扇门，照改过的赶车参数算。 */
    function doorWith(bus: Partial<Params['bus']>): Door | null {
      const world = quietWorld(rooms, { bus: { ...standard.bus, ...bus } });
      const { before, view } = step(world, readyAt(world, 200), act.service(1201));
      return doorOf(before, view, world.params, line);
    }

    it('这一眼的差比 decides 还少 short 以上：不算；正好少 short 的接着算，写的几成照全部场景', () => {
      expect(gap()).toBeCloseTo(0.6, 1);
      const seen = { stopped: 0, tied: 0, wentOn: 0 };
      for (let scenarios = 1; scenarios <= 40; scenarios++) {
        for (const short of [0, 0.125, 0.25]) {
          const glanced = gap(scenarios);
          const door = doorWith({ decides: 0.5, glance: { scenarios, short } });
          seen[glanced < 0.5 - short ? 'stopped' : glanced === 0.5 - short ? 'tied' : 'wentOn']++;
          expect(door !== null, `看 ${scenarios} 个，差 ${glanced}，放宽 ${short}`).toBe(glanced >= 0.5 - short);
          if (door !== null) expect(door.marks.map(({ tenths }) => tenths)).toEqual([10, 9, 4]);
        }
      }
      // 停下的、正好差那么多的、接着算的都碰到了。
      for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    });

    it('这一眼差得够，全部算下来不够：不算', () => {
      const counts = Array.from({ length: 40 }, (_, index) => index + 1);
      const widest = counts.reduce((best, count) => (gap(count) > gap(best) ? count : best));
      expect(gap(widest)).toBeGreaterThan(gap());
      expect(doorWith({ decides: (gap() + gap(widest)) / 2, glance: { scenarios: widest, short: 0 } })).toBeNull();
    });

    it('看的那几个场景里门都没开，看不出差多少：接着往下算', () => {
      // 住了好几天的客人 201 在不在房里，每个场景不一样，大约一半不在；真的这一间空着。开得了时整洁的 219 还完车，普通的 222，
      // 灾难的 231。头一个场景里开不开得了，换个房号就重抽一次，挑头一个没开的。
      const found = [1201, 1202, 1203, 1204, 1205, 1206, 1207, 1208].flatMap((room) => {
        const world = quietWorld(
          { [room]: stayover({ clue: 'longStay', availableFrom: -30 }) },
          { bus: { ...standard.bus, glance: { scenarios: 1, short: 0 } } },
        );
        const { before, view } = step(world, readyAt(world, 200), act.service(room));
        return doorChances(before, world.params, room, 220, 1) === null ? [{ world, before, view }] : [];
      })[0];
      if (found === undefined) throw new Error('测试：八间里总有一间头一个场景没开门');
      expect(lastOf(found.view.log).outcome.type).toBe('cleaned');
      expect(doorIn(found, found.world.params, 220).marks.map(({ tenths }) => tenths)).toEqual([10, 0, 0]);
    });

    it('固定种子的真实班次：结果和直接照全部场景判的一样；差得远的那些，没再读全部要抽几个', () => {
      // 头两班里各有一扇门，这一眼差得不到 decides，全部算下来够：界线要是没放宽，就漏掉了。
      const shifts = [
        ['standard', 'glance-8', rulebook],
        ['tight', 'glance-9', novice],
        ['weekend', 'glance-0', rulebook],
      ] as const satisfies readonly (readonly [Tier, string, Policy])[];
      const seen = { doors: 0, slow: 0, far: 0, narrow: 0, nearlyMissed: 0 };
      for (const [tier, seed, policy] of shifts) {
        const params = PARAMS[tier];
        const { decides, glance } = params.bus;
        // doorFinishes 不说抽几个时才读它（src/policies/odds.ts），读到就是往下算了。
        const glanceOnly: Params = {
          ...params,
          bus: {
            ...params.bus,
            get scenarios(): number {
              throw new Error('测试：往下算了');
            },
          },
        };
        const world = generate(seed, params);
        const today = todaysBus(observe(world, initial(world)), params, 'normal');
        for (const { state, action, room } of firstDoors(playShift(world, [0], Number.POSITIVE_INFINITY, policyChooser(policy)))) {
          const { before, view } = step(world, state, action);
          const door = doorOf(before, view, params, today);
          const chances = doorChances(before, params, room, today);
          const glanced = doorChances(before, params, room, today, glance.scenarios);
          const slow = chances !== null && spreadOf(chances) >= decides;
          seen.doors++;
          expect(door !== null, `${tier} ${seed} ${room}`).toBe(slow);
          if (slow) {
            seen.slow++;
            expect(door?.marks.map(({ tenths }) => tenths)).toEqual(MESS_LEVELS.map((mess) => tenthsOf(chances[mess], params)));
            if (glanced !== null && spreadOf(glanced) < decides) seen.nearlyMissed++;
          }
          if (glanced !== null && spreadOf(glanced) < decides - glance.short) {
            seen.far++;
            expect(doorOf(before, view, glanceOnly, today)).toBeNull();
          } else {
            if (!slow) seen.narrow++;
            expect(() => doorOf(before, view, glanceOnly, today)).toThrow('测试：往下算了');
          }
        }
      }
      expect(seen.doors).toBeGreaterThan(30);
      // 多数一眼就看得出差得远；该放慢的、往下算了又不够的、只差一点就漏掉的都碰到了。
      expect(seen.far).toBeGreaterThan(seen.doors / 2);
      for (const kind of ['slow', 'narrow', 'nearlyMissed'] as const) expect(seen[kind], kind).toBeGreaterThan(0);
    }, TIMEOUT);
  });

  it('没有确认以前的 View（刚打开页面）：不算', () => {
    const { world, view } = lastRoom('normal');
    expect(doorOf(null, view, world.params, LINE)).toBeNull();
  });

  it('做的不是打扫：不算；日志空着也不算', () => {
    const world = quietWorld({ 1201: departure() });
    const ready = readyAt(world, 418);
    const opened = play(world, ready, act.service(1201));
    for (const action of [act.wait(1), act.finish()]) {
      expect(doorOf(observe(world, opened), observe(world, apply(world, opened, action)), world.params, LINE)).toBeNull();
    }
    // 门是在这两个 View 之间开的，可是最后一步不是它。
    expect(doorOf(observe(world, ready), observe(world, play(world, opened, act.wait(1))), world.params, LINE)).toBeNull();
    const start = observe(world, readyAt(world, 200));
    expect(doorOf(start, { ...start, log: [] }, world.params, LINE)).toBeNull();
  });

  describe('没进得了门的不算，哪怕门里定着成败', () => {
    // 200 出发，续住房整洁的 219 还完车，普通的 222，灾难的 231：赶 220 时只有整洁的赶得上。
    const line = 220;

    it.each<[string, World, outcome: string]>([
      ['客人在，敲门被拒', quietWorld({ 1201: stayover({ clue: 'longStay', availableFrom: 260 }) }), 'knockRefused'],
      [
        '听到淋浴声，没敲门',
        { ...quietWorld({ 1201: stayover() }, { events: standard.events }), events: [{ type: 'showerNoise', room: 1201 }] },
        'turnedBack',
      ],
      [
        '路上加送毛巾，布草不够了',
        {
          ...quietWorld({ 1201: stayover() }, { events: standard.events, cart: { ...standard.cart, capacity: 1 } }),
          events: [{ type: 'extraTowels', at: 150 }],
        },
        'turnedBack',
      ],
    ])('%s', (_name, world, outcome) => {
      const { before, view } = step(world, readyAt(world, 200), act.service(1201));
      expect(lastOf(view.log).outcome.type).toBe(outcome);
      expect(doorOf(before, view, world.params, line)).toBeNull();
      // 同样的一步，门要是开了就算。
      const open = { ...patchWorld(world, { 1201: { availableFrom: -30 } }), events: [] };
      expect(doorOf(before, step(open, readyAt(open, 200), act.service(1201)).view, world.params, line)).not.toBeNull();
    });
  });

  it('第二次去的不算：第一次开了门，客人中途回来请你晚点再来', () => {
    const world: World = {
      ...quietWorld({ 1201: stayover() }, { events: standard.events }),
      events: [{ type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' }],
    };
    const ready = readyAt(world, 200);
    const first = step(world, ready, act.service(1201));
    expect(lastOf(first.view.log).outcome).toMatchObject({ type: 'interrupted', reason: 'guestReturns' });
    expect(doorOf(first.before, first.view, world.params, 220)?.found).toBe(1);

    // 做了 5 分钟，206 停下，客人说 236 以后再来：在门口等到那时候接着做，普通的还剩 10 分钟。
    const waited = play(world, ready, act.service(1201), ...Array.from({ length: 6 }, () => act.wait(5)));
    const second = step(world, waited, act.service(1201));
    expect(lastOf(second.view.log).outcome.type).toBe('cleaned');
    expect(doorOf(second.before, second.view, world.params, 250)).toBeNull();
  });

  it('违规了怎样都不算赶上，后面的门不放慢；照规矩登记了的照样算', () => {
    const found = { type: 'lostProperty', room: 1201, valuable: false } as const;
    const world: World = { ...quietWorld({ 1201: departure(), 1202: departure() }, { events: standard.events }), events: [found] };
    const asked = play(world, readyAt(world, 200), act.service(1201));
    // 登记完 234 去同一个门位的 1202：整洁的 264 还完车，普通的 270。不登记的早 3 分钟，也只差在这两档之间。
    const honest = step(world, play(world, asked, act.respond('register')), act.service(1202));
    expect(doorOf(honest.before, honest.view, world.params, 265)).not.toBeNull();
    const sneaky = step(world, play(world, asked, act.respond('ignore')), act.service(1202));
    expect(doorOf(sneaky.before, sneaky.view, world.params, 265)).toBeNull();
  });

  it('一个场景里门都开不了（照参数每间都有淋浴声）：不算', () => {
    const world = quietWorld({ 1201: stayover() }, { events: ALWAYS_SHOWER });
    const { before, view } = step(world, readyAt(world, 200), act.service(1201));
    expect(lastOf(view.log).outcome.type).toBe('cleaned');
    expect(doorOf(before, view, world.params, 220)).toBeNull();
  });

  it('路上被叫住加送毛巾：到门口的时刻往后挪，三个钟点跟着挪', () => {
    const world: World = {
      ...quietWorld({ 1201: departure() }, { events: standard.events }),
      events: [{ type: 'extraTowels', at: 150 }],
    };
    const door = doorIn(step(world, readyAt(world, 418), act.service(1201)), world.params, LINE);
    // 419 到门口，送毛巾 2 分钟，421 才开始敲门。
    expect(door.arrive).toBe(421);
    expect(door.marks.map((mark) => mark.at)).toEqual([445, 451, 469]);
  });

  it('17:00 以前做不完的，钟点停在 17:00', () => {
    // 480 出发，整洁的 505 做完；普通的要 511，灾难的要 529，都做不完。
    const world = quietWorld({ 1201: departure() });
    const door = doorIn(step(world, readyAt(world, 480), act.service(1201)), world.params, 511);
    expect(door.marks.map((mark) => mark.at)).toEqual([505, 510, 510]);
    expect(door.marks.map((mark) => mark.minutes)).toEqual([24, 30, 48]);
  });
});

describe('atDoor：门开以前页面照什么画', () => {
  it('只有人和钟点换成到门口的，别的都是确认以前的：没开过门，没做完，日志里没有这一步', () => {
    const { world, before, view } = lastRoom('disaster');
    const door = doorIn({ before, view }, world.params, LINE);
    const page = atDoor(before, view, door);
    expect({ place: page.place, minute: page.minute }).toEqual({ place: { floor: 12, door: 1 }, minute: 419 });
    expect({ ...page, place: before.place, minute: before.minute }).toEqual(before);
    expect(page.rooms.map((room) => [room.mess, room.descriptionId, room.doneAt])).toEqual([[null, null, null]]);
    expect(page.log).toHaveLength(view.log.length - 1);
  });

  it('不改传进来的两个 View', () => {
    const { world, before, view } = lastRoom('disaster');
    const door = doorIn({ before, view }, world.params, LINE);
    expect(() => atDoor(deepFreeze(before), deepFreeze(view), deepFreeze(door))).not.toThrow();
  });
});

describe('性质：揭晓以前什么都漏不出来', () => {
  const few = deepFreeze({ ...standard, bus: { ...standard.bus, scenarios: 30, decides: 0.1, glance: { scenarios: 10, short: 0.05 } } });

  it('随机的班次：门里换成另外两档、换一条描述，算不算定成败、三个钟点几成、页面、揭晓以前牌子的每一帧都一样，只有真的是哪一档不同', () => {
    let seen = 0;
    fc.assert(
      fc.property(seedArb, picksArb, fc.nat({ max: 40 }), fc.nat(), fc.constantFrom(-20, 0, 20), (seed, picks, takeOverAt, moment, offset) => {
        const world = withDescriptions(generateWithEvents(seed, few));
        const trace = playShift(world, picks, Number.POSITIVE_INFINITY, policyChooser(rulebook, takeOverAt));
        const doors = firstDoors(trace);
        if (doors.length === 0) return;
        const { state, action, room } = at(doors, moment % doors.length);
        // 赶的车定在这一班真的下班前后，三档的把握才常常差得多。
        const line = lastOf(trace.states).minute + offset;
        const cases = MESS_LEVELS.map((mess) => {
          const other = patchWorld(world, { [room]: { mess, descriptionId: `other-${mess}` } });
          const views = step(other, state, action);
          return { mess, ...views, door: doorOf(views.before, views.view, few, line) };
        });
        if (cases.some(({ door }) => door === null)) {
          expect(cases.map(({ door }) => door)).toEqual([null, null, null]);
          return;
        }
        seen++;
        const shown = cases.map(({ before, view, door, mess }, index) => {
          if (door === null) throw new Error('测试：上面查过了');
          expect(door.found).toBe(index);
          expect(at(door.marks, index).mess).toBe(mess);
          return { page: atDoor(before, view, door), door: { ...door, found: null }, reveal: revealAt(door), of: door };
        });
        const [first] = shown;
        if (first === undefined) throw new Error('测试：三档都有');
        for (const other of shown) {
          expect(other.page).toStrictEqual(first.page);
          expect(other.door).toStrictEqual(first.door);
          for (let ms = 0; ms < Math.min(first.reveal, other.reveal); ms += 90) {
            expect(doorFrame(other.of, ms)).toStrictEqual(doorFrame(first.of, ms));
          }
        }
      }),
      { numRuns: RUNS },
    );
    // 差一成就算定成败时，将近一半的班次碰得到。
    expect(seen).toBeGreaterThan(20);
  }, TIMEOUT);

  it('三档的几成就是确认以前三种脏乱各自的把握', () => {
    const world = generateWithEvents('door-chances', few);
    let seen = 0;
    for (const { state, action, room } of firstDoors(playShift(world, [0], Number.POSITIVE_INFINITY, policyChooser(rulebook, 0)))) {
      const views = step(world, state, action);
      const door = doorOf(views.before, views.view, few, LINE);
      const chances = doorChances(views.before, few, room, LINE);
      if (door === null || chances === null) continue;
      seen++;
      expect(door.marks.map((mark) => mark.tenths)).toEqual(MESS_LEVELS.map((mess) => tenthsOf(chances[mess], few)));
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('放的先后（revealAt、doorFrame）', () => {
  /** 三扇一样的门，真的分别是整洁、普通、灾难。 */
  const DOORS = [doorFound(0), doorFound(1), doorFound(2)] as const;
  const [tidy, normal, disaster] = DOORS;

  it('揭晓的时刻：走到门口 360，敲门和掀开 680，走到整洁 700，停 360；后面每一档 260 加每分钟 28，再停 360', () => {
    expect(KNOCK_AT).toBe(360);
    expect(HAND_AT).toBe(1040);
    expect(STOP_MS).toBe(360);
    expect(revealAt(tidy)).toBe(1040 + 700 + 360);
    // 普通比整洁多 6 分钟，灾难比普通多 18 分钟。
    expect(revealAt(normal)).toBe(revealAt(tidy) + 260 + 28 * 6 + 360);
    expect(revealAt(disaster)).toBe(revealAt(normal) + 260 + 28 * 18 + 360);
  });

  it('从确认到停在真的那一档约 2 到 4 秒，越乱越久', () => {
    const reveals = DOORS.map(revealAt);
    expect(reveals).toEqual([...reveals].sort((a, b) => a - b));
    expect(new Set(reveals).size).toBe(3);
    expect(Math.min(...reveals)).toBeGreaterThanOrEqual(2000);
    expect(Math.max(...reveals)).toBeLessThan(4100);
  });

  it('先后：人走到门口才敲，敲完了才开始掀，开始掀了指针才走', () => {
    expect(KNOCK_AT + KNOCK_MS).toBeLessThan(OPEN_AT);
    expect(OPEN_AT).toBeLessThan(HAND_AT);
    const still = { shake: 0, swing: 0, minute: 419, passed: 0, landed: false };
    expect(doorFrame(disaster, KNOCK_AT)).toMatchObject(still);
    expect(doorFrame(disaster, OPEN_AT)).toMatchObject(still);
    expect(doorFrame(disaster, HAND_AT)).toMatchObject({ minute: 419, passed: 0, landed: false });
  });

  it('敲三下：每下门晃一晃又回来，中间停住，别的时候不晃', () => {
    const third = KNOCK_MS / 3;
    for (const knock of [0, 1, 2]) {
      expect(doorFrame(tidy, KNOCK_AT + third * (knock + 0.25)).shake, `第 ${knock} 下`).toBeCloseTo(2.5);
      expect(doorFrame(tidy, KNOCK_AT + third * (knock + 0.75)).shake, `第 ${knock} 下以后`).toBe(0);
    }
    for (const ms of [0, KNOCK_AT - 1, KNOCK_AT + KNOCK_MS + 1, OPEN_AT, 9999]) {
      expect(doorFrame(tidy, ms).shake).toBeCloseTo(0);
    }
  });

  it('掀开：一路越开越大，先快后慢，掀到头就不动了', () => {
    const swings = [0, 0.25, 0.5, 0.75, 1].map((part) => doorFrame(tidy, OPEN_AT + part * SWING_MS).swing);
    expect(swings[0]).toBe(0);
    expect(swings[4]).toBe(104);
    // 1 - (1 - 0.5) 的平方，一半的时候开了四分之三。
    expect(swings[2]).toBeCloseTo(78);
    expect(swings).toEqual([...swings].sort((a, b) => a - b));
    expect(doorFrame(tidy, OPEN_AT + 5000).swing).toBe(104);
  });

  it('指针：先快后慢走到整洁，停住；是它就不走了，停够 360 毫秒揭晓', () => {
    expect(doorFrame(tidy, HAND_AT + 350).minute).toBeCloseTo(419 + 24 * 0.75);
    expect(doorFrame(tidy, 1740)).toMatchObject({ minute: 443, passed: 0, landed: false });
    expect(doorFrame(tidy, 2099)).toMatchObject({ minute: 443, passed: 0, landed: false });
    expect(doorFrame(tidy, 2100)).toMatchObject({ minute: 443, passed: 0, landed: true });
    expect(doorFrame(tidy, 4000)).toMatchObject({ minute: 443, passed: 0, landed: true });
  });

  it('不是它：停过以后接着走，离开的那一刻算走过去；走到真的那一档为止', () => {
    expect(doorFrame(disaster, 2099)).toMatchObject({ minute: 443, passed: 0 });
    expect(doorFrame(disaster, 2100)).toMatchObject({ minute: 443, passed: 1 });
    expect(doorFrame(disaster, 2101).minute).toBeGreaterThan(443);
    // 普通：2100 起走 428 毫秒，2528 到 449，停到 2888。
    expect(doorFrame(disaster, 2528)).toMatchObject({ minute: 449, passed: 1 });
    expect(doorFrame(disaster, 2887)).toMatchObject({ minute: 449, passed: 1 });
    expect(doorFrame(disaster, 2888)).toMatchObject({ minute: 449, passed: 2, landed: false });
    // 灾难：再走 764 毫秒，3652 到 467，停到 4012。
    expect(doorFrame(disaster, 3652)).toMatchObject({ minute: 467, passed: 2, landed: false });
    expect(doorFrame(disaster, 4011).landed).toBe(false);
    expect(doorFrame(disaster, 4012)).toMatchObject({ minute: 467, passed: 2, landed: true });
    expect(doorFrame(normal, 2888)).toMatchObject({ minute: 449, passed: 1, landed: true });
  });

  it('指针不倒着走，不越过真的那一档', () => {
    for (const door of DOORS) {
      const minutes = Array.from({ length: 160 }, (_, index) => doorFrame(door, index * 40).minute);
      expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
      expect(minutes[0]).toBe(door.arrive);
      expect(lastOf(minutes)).toBe(at(door.marks, door.found).at);
    }
  });

  it('牌子：出来、淡掉各 160 毫秒，中间不透明；揭晓以后留 2.2 秒', () => {
    expect([HOLD_MS, FADE_MS]).toEqual([2200, 160]);
    for (const door of DOORS) {
      const end = revealAt(door) + HOLD_MS;
      const opacity = [0, 80, 160, 1000, end - 160, end - 80, end, end + 50].map((ms) => doorFrame(door, ms).opacity);
      expect(opacity).toEqual([0, 0.5, 1, 1, 1, 0.5, 0, 0]);
    }
  });

  it('停在 17:00 的两档：普通、灾难在同一刻，走过去不倒退，也不出 NaN', () => {
    const world = quietWorld({ 1201: departure({ mess: 'disaster' }) });
    const door = doorIn(step(world, readyAt(world, 480), act.service(1201)), world.params, 511);
    // 普通：481 到 505 以后再走 5 分钟；灾难：0 分钟，只有底数 260。
    expect(revealAt(door)).toBe(2100 + 260 + 28 * 5 + 360 + 260 + 360);
    expect(doorFrame(door, revealAt(door))).toMatchObject({ minute: 510, passed: 2, landed: true });
  });
});

describe('spotOf：一刻在轴上的位置', () => {
  const door = doorFound(1);

  it('到门口是 0，第一档在 LEAD，灾难在头上；第一档以前压短，以后照分钟等比', () => {
    expect(LEAD).toBe(0.24);
    expect(spotOf(door, 419)).toBe(0);
    expect(spotOf(door, 431)).toBeCloseTo(0.12);
    expect(spotOf(door, 443)).toBeCloseTo(0.24);
    // 普通在整洁和灾难之间 6 / 24 的地方。
    expect(spotOf(door, 449)).toBeCloseTo(0.24 + 0.76 / 4);
    expect(spotOf(door, 455)).toBeCloseTo(0.24 + 0.76 / 2);
    expect(spotOf(door, 467)).toBe(1);
  });

  it('一路往右，不回头', () => {
    const spots = Array.from({ length: 49 }, (_, index) => spotOf(door, 419 + index));
    expect(spots).toEqual([...spots].sort((a, b) => a - b));
    expect(new Set(spots).size).toBe(spots.length);
  });

  it('几档挤在同一刻也有位置：普通、灾难都停在 17:00，都在头上；三档都停在到门口的那一刻，不除以 0', () => {
    const late: Door = { ...door, arrive: 481, marks: door.marks.map((mark, index) => ({ ...mark, at: index === 0 ? 505 : 510 })) };
    expect(spotOf(late, 505)).toBeCloseTo(0.24);
    expect(spotOf(late, 510)).toBe(1);
    const stuck: Door = { ...door, arrive: 510, marks: door.marks.map((mark) => ({ ...mark, at: 510 })) };
    expect([510, 511].map((minute) => spotOf(stuck, minute))).toEqual([0.24, 1]);
  });
});

describe('doorCues：响的几下', () => {
  it.each([0, 1, 2])('真的是第 %i 档：敲三下，门开，每到一档一下，停住一下', (found) => {
    const cues = doorCues(doorFound(found));
    expect(cues.map((cue) => cue.sound)).toEqual([
      'knock',
      'knock',
      'knock',
      'open',
      ...Array.from({ length: found + 1 }, () => 'tick'),
      'land',
    ]);
    expect(cues.map((cue) => cue.at)).toEqual(cues.map((cue) => cue.at).sort((a, b) => a - b));
  });

  it('和画面对得上：响的那一刻门开始晃、开始掀、指针走到、揭晓', () => {
    const door = doorFound(2);
    const reached = [443, 449, 467];
    for (const { at: ms, sound } of doorCues(door)) {
      const [was, now, next] = [doorFrame(door, ms - 1), doorFrame(door, ms), doorFrame(door, ms + 1)];
      if (sound === 'knock') {
        expect(was.shake).toBe(0);
        expect(next.shake).toBeGreaterThan(0);
      } else if (sound === 'open') {
        expect(now.swing).toBe(0);
        expect(next.swing).toBeGreaterThan(0);
      } else if (sound === 'tick') {
        const minute = reached.shift();
        expect(now.minute).toBe(minute);
        expect(was.minute).toBeLessThan(minute ?? 0);
      } else {
        expect([was.landed, now.landed]).toEqual([false, true]);
      }
    }
    expect(reached).toEqual([]);
  });
});
