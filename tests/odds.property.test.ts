/**
 * 赶不赶得上车（src/policies/odds.ts）的性质测试。手算的用例在 tests/odds.test.ts；抽出来的世界和 View 对不对得上见
 * tests/sampling.property.test.ts，推演和规则对不对得上见 tests/rollout.property.test.ts，这里查它们拼起来以后的几组下班时间。
 *
 * 一局的输入：参数（三档和 BUS_PARAMS）、种子、一串下标，手写规则从第几步接手，看哪两个决策点。事件照公开的概率掷：撒密的会落在
 * 公开的时段以外，抽样器抽不出来。逐个场景和规则对照的几条把场景数改成 FEW，省时间；场景数从 params 读，单元测试里查。
 *
 * 1. 和规则一样：finishes 正好是第 0 到第 scenarios - 1 个抽出来的世界，各自从这个 View 还原的 State 起，用 apply 照手写规则做到
 *    下班、用 score 计的等效下班时间，从早到晚排好。
 * 2. 一扇门：doorFinishes 正好是同一批场景把这间房的脏乱换成三档、第一步就去这间房，门真的开了的那些，三档一样多。说了抽几个，
 *    就正好是排在最前面的那几个场景；不说照参数。
 * 3. 只看 View：View 深度冻结，算两遍相同；hideDifferently 造的第二个世界只换玩家还不知道的，走到同一步，两样都算得一样。
 * 4. 把握随钟点不减，等于一个一个数出来的；finishBy 是够比例的最早时刻；今天的车是够比例的最早一班。
 * 5. 把握准不准（固定种子）：真实的班次照手写规则做下去，写着几成的，真的赶上的大致就是几成，分档核对，界放得宽。
 * 6. 数值从 params 读：BUS_PARAMS 里它读的每一项都和三档不同（numbersUsedByOdds），前三条都在它下面跑。
 * 自检（固定种子）：第 1 条碰得到等着回应事件的；第 2 条碰得到有的场景门没开的、一个场景都没开的少。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  apply,
  initial,
  legalActionsForView,
  MESS_LEVELS,
  observe,
  PARAMS,
  runShift,
  score,
  stateOfView,
  type Action,
  type BusPace,
  type MessLevel,
  type Minute,
  type Params,
  type RoomId,
  type State,
  type View,
  type World,
} from '../src/engine';
import { busAtOrAfter, busLine, chanceBy, doorFinishes, finishBy, finishes } from '../src/policies/odds';
import { rulebook } from '../src/policies/rulebook';
import { knownFrom, sampleWorld } from '../src/policies/sampling';
import { generateWithEvents } from './helpers/events';
import { hideDifferently } from './helpers/hidden';
import { BUS_PARAMS, numbersUsedByOdds } from './helpers/params';
import { at, deepFreeze, picksArb, playShift, policyChooser, RUNS, seedArb, TIERS, TIMEOUT, type Trace } from './helpers/play';

/** 逐个场景和规则对照时抽几个。 */
const FEW = 6;
const PACES = ['loose', 'normal', 'tight', 'hard'] as const satisfies readonly BusPace[];

function few(params: Params, scenarios = FEW): Params {
  return deepFreeze({ ...params, bus: { ...params.bus, scenarios } });
}

const PARAM_SETS = {
  standard: few(PARAMS.standard),
  tight: few(PARAMS.tight),
  weekend: few(PARAMS.weekend),
  bus: few(BUS_PARAMS),
} satisfies Record<string, Params>;
type ParamSet = keyof typeof PARAM_SETS;

interface ShiftInput {
  set: ParamSet;
  seed: string;
  picks: number[];
  /** 手写规则从第几步接手，前面随机挑合法动作。 */
  takeOverAt: number;
  moments: [number, number];
}

const shiftArb: fc.Arbitrary<ShiftInput> = fc.record({
  set: fc.constantFrom<ParamSet>('standard', 'tight', 'weekend', 'bus'),
  seed: seedArb,
  picks: picksArb,
  takeOverAt: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 60 })),
  moments: fc.tuple(fc.nat({ max: 9999 }), fc.nat({ max: 9999 })),
});

function shiftOf({ set, seed, picks, takeOverAt }: ShiftInput): Trace {
  const world = generateWithEvents(seed, PARAM_SETS[set]);
  return playShift(world, picks, Number.POSITIVE_INFINITY, policyChooser(rulebook, takeOverAt));
}

/** 一局里按 moments 挑出来的决策点，班次都还没结束。 */
function pointsOf({ states }: Trace, moments: readonly number[]): State[] {
  const running = states.filter((state) => state.ended === null);
  return moments.map((moment) => at(running, moment % running.length));
}

const sorted = (times: readonly Minute[]): Minute[] => [...times].sort((a, b) => a - b);

/** 在 world 里从 view 起，先做 first（给了的话），再照手写规则做到下班：全程用 apply 走，用 score 计分。 */
function byTheRules(world: World, view: View, first: Action | null): { finish: Minute; after: State } {
  const start = stateOfView(view, world.params);
  const after = first === null ? start : apply(world, start, first);
  const { final } = runShift(world, { kind: 'view', policy: rulebook }, after);
  return { finish: score(world, final).equivalentFinish, after };
}

/** 照规则一个一个场景做出来的 finishes。 */
function finishesByTheRules(view: View, params: Params): Minute[] {
  const known = knownFrom(view, params);
  return sorted(Array.from({ length: params.bus.scenarios }, (_, index) => byTheRules(sampleWorld(known, index), view, null).finish));
}

/** 照规则一个一个场景做出来的 doorFinishes，抽 scenarios 个：只留这一步真的开了门的。 */
function doorByTheRules(view: View, params: Params, room: RoomId, scenarios: number): Record<MessLevel, Minute[]> {
  const known = knownFrom(view, params);
  const group = (mess: MessLevel): Minute[] =>
    sorted(
      Array.from({ length: scenarios }, (_, index) => {
        const { finish, after } = byTheRules(sampleWorld(known, index, { room, mess }), view, { type: 'service', room });
        const opened = after.rooms.some((progress) => progress.id === room && progress.messRevealed);
        return opened ? [finish] : [];
      }).flat(),
    );
  return { tidy: group('tidy'), normal: group('normal'), disaster: group('disaster') };
}

/** 这一刻可以第一次去开门的房间。 */
function closedDoors(view: View, params: Params): RoomId[] {
  return legalActionsForView(view, params).flatMap((action) =>
    action.type === 'service' && view.rooms.some((room) => room.id === action.room && room.mess === null) ? [action.room] : [],
  );
}

describe('性质：和一个一个场景照规则做到下班的相同', () => {
  it('finishes：随机可达的决策点上，第 0 到第 scenarios - 1 个场景的等效下班时间，从早到晚', () => {
    fc.assert(
      fc.property(shiftArb, (input) => {
        const trace = shiftOf(input);
        const { params } = trace.world;
        for (const state of pointsOf(trace, input.moments)) {
          const view = observe(trace.world, state);
          expect(finishes(view, params)).toEqual(finishesByTheRules(view, params));
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);

  it('doorFinishes：能第一次开门的房间里挑一间，三种脏乱各一组，只有门真的开了的场景，三组一样多；说了抽几个就是最前面的那几个', () => {
    fc.assert(
      fc.property(shiftArb, (input) => {
        const trace = shiftOf(input);
        const { params } = trace.world;
        for (const state of pointsOf(trace, input.moments)) {
          const view = observe(trace.world, state);
          const doors = closedDoors(view, params);
          if (doors.length === 0) continue;
          const room = at(doors, input.moments[1] % doors.length);
          const times = doorFinishes(view, params, room);
          expect(times).toEqual(doorByTheRules(view, params, room, params.bus.scenarios));
          // 比参数里的少几个、多几个都行。
          const count = 1 + (input.moments[0] % (FEW + 2));
          expect(doorFinishes(view, params, room, count)).toEqual(doorByTheRules(view, params, room, count));
          expect(new Set(MESS_LEVELS.map((mess) => times[mess].length)).size).toBe(1);
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);
});

describe('性质：只看 View', () => {
  it('View 冻结着也能算，算两遍相同；换掉玩家还不知道的，走到同一步算得一样', () => {
    fc.assert(
      fc.property(shiftArb, fc.array(fc.nat(), { minLength: 1, maxLength: 64 }), (input, noise) => {
        const trace = shiftOf(input);
        const { world } = trace;
        for (const state of pointsOf(trace, input.moments)) {
          const view = deepFreeze(observe(world, state));
          const other = observe(hideDifferently(world, state, noise), state);
          const times = finishes(view, world.params);
          expect(finishes(view, world.params)).toEqual(times);
          expect(finishes(other, world.params)).toEqual(times);
          const room = closedDoors(view, world.params)[0];
          if (room === undefined) continue;
          const door = doorFinishes(view, world.params, room);
          expect(doorFinishes(view, world.params, room)).toEqual(door);
          expect(doorFinishes(other, world.params, room)).toEqual(door);
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);
});

describe('性质：从一组下班时间里读', () => {
  const timesArb = fc.array(fc.integer({ min: 380, max: 620 }), { minLength: 1, maxLength: 60 }).map(sorted);

  it('把握等于一个一个数出来的，随钟点不减，早到头是 0，晚到头是 1', () => {
    fc.assert(
      fc.property(timesArb, (times) => {
        const chances = Array.from({ length: 243 }, (_, index) => chanceBy(times, 379 + index));
        expect(chances).toEqual(chances.map((_, index) => times.filter((minute) => minute <= 379 + index).length / times.length));
        expect(chances).toEqual(sorted(chances));
        expect([at(chances, 0), at(chances, 242)]).toEqual([0, 1]);
      }),
      { numRuns: RUNS },
    );
  });

  it('finishBy：到那一刻够比例，早 1 分钟就不够', () => {
    fc.assert(
      fc.property(timesArb, fc.integer({ min: 1, max: 100 }), (times, percent) => {
        const share = percent / 100;
        const minute = finishBy(times, share);
        expect(chanceBy(times, minute)).toBeGreaterThanOrEqual(share - 1e-9);
        expect(chanceBy(times, minute - 1)).toBeLessThan(share);
      }),
      { numRuns: RUNS },
    );
  });

  it('今天的车：赶得上它的够比例，赶得上前一班的不够；越紧的越早', () => {
    fc.assert(
      fc.property(timesArb, fc.constantFrom(PARAMS.standard, BUS_PARAMS), (times, params) => {
        const { every, share } = params.bus;
        const lines = PACES.map((pace) => {
          const line = busLine(times, params, pace);
          expect(busAtOrAfter(line, params)).toBe(line);
          expect(chanceBy(times, line)).toBeGreaterThanOrEqual(share[pace] - 1e-9);
          expect(chanceBy(times, line - every)).toBeLessThan(share[pace]);
          return line;
        });
        expect(lines).toEqual([...lines].sort((a, b) => b - a));
      }),
      { numRuns: RUNS },
    );
  });
});

describe('把握准不准（固定种子）', () => {
  /** 每档几班，每次抽几个场景。 */
  const SHIFTS = 60;
  const SCENARIOS = 200;
  /** 写着的把握按这几个数分成六档，两头是赶不上了和稳了。 */
  const BINS = [0.03, 0.25, 0.5, 0.75, 0.97];
  /** 一档里写着的平均和真的赶上的比例至多差这么多。同一班里的几次互相牵连，180 班算下来，偶然差出 0.05 左右是常事。 */
  const TOLERANCE = 0.12;

  it('整班照手写规则做，一班里看四次，对四种松紧的车和前后各一班：写着几成，真的赶上的大致就是几成', () => {
    const groups = Array.from({ length: BINS.length + 1 }, () => ({ said: 0, caught: 0, count: 0 }));
    for (const tier of TIERS) {
      const params = few(PARAMS[tier], SCENARIOS);
      const { every } = params.bus;
      for (let shift = 0; shift < SHIFTS; shift++) {
        const world = generateWithEvents(`odds-b-${shift}`, params);
        const { states, final } = runShift(world, { kind: 'view', policy: rulebook });
        const { equivalentFinish } = score(world, final);
        const opening = finishes(observe(world, initial(world)), params);
        const paced = PACES.map((pace) => busLine(opening, params, pace));
        const lines = new Set([Math.min(...paced) - every, ...paced, Math.max(...paced) + every]);
        for (const portion of [0, 1 / 3, 2 / 3, 5 / 6]) {
          const times = finishes(observe(world, at(states, Math.floor(portion * (states.length - 1)))), params);
          for (const line of lines) {
            const said = chanceBy(times, line);
            const group = at(groups, BINS.filter((edge) => said > edge).length);
            group.said += said;
            group.caught += Number(equivalentFinish <= line);
            group.count += 1;
          }
        }
      }
    }
    for (const [index, { said, caught, count }] of groups.entries()) {
      expect(count, `第 ${index} 档有几次`).toBeGreaterThan(100);
      expect(Math.abs(caught - said) / count, `第 ${index} 档：写着 ${said / count}，真的 ${caught / count}，${count} 次`).toBeLessThan(TOLERANCE);
    }
  }, TIMEOUT);
});

describe('自检（固定种子）', () => {
  it('BUS_PARAMS 里它读的每一项都和三档不同', () => {
    const odd = numbersUsedByOdds(BUS_PARAMS);
    for (const tier of TIERS) {
      const base = numbersUsedByOdds(PARAMS[tier]);
      expect(Object.keys(base)).toEqual(Object.keys(odd));
      expect(Object.keys(odd).filter((name) => odd[name] === base[name]), tier).toEqual([]);
    }
  });

  it('碰得到等着回应事件的决策点；一扇门在有的场景里开、有的不开', () => {
    let asked = 0;
    let mixed = 0;
    for (const input of fc.sample(shiftArb, { seed: 20261222, numRuns: 60 })) {
      const trace = shiftOf(input);
      const { params } = trace.world;
      asked += trace.states.filter((state) => state.ended === null && state.prompts.length > 0).length;
      for (const state of pointsOf(trace, input.moments)) {
        const view = observe(trace.world, state);
        for (const room of closedDoors(view, params)) {
          const { tidy } = doorFinishes(view, params, room);
          if (tidy.length > 0 && tidy.length < params.bus.scenarios) mixed++;
        }
      }
    }
    expect(asked).toBeGreaterThan(10);
    expect(mixed).toBeGreaterThan(10);
  });
});
