/**
 * 采样（src/policies/sampling.ts）的性质测试。每一类隐藏信息抽得到哪些值，一条一条查，见 sampling.test.ts。
 *
 * 世界和事件都由 generate 照公开的分布掷（generateWithEvents），用七套参数：三档、ODD_PARAMS、RULEBOOK_PARAMS，和事件密的
 * 周末档、RULEBOOK_PARAMS（denseEvents）。不用 scatterEvents：它撒的时刻可能在公开的时段以外，采样抽不出来。
 * 一局从开工走到班次结束，一半整班随机，一半先随机走几步再交给手写规则；从走过的状态里抽几个（最后一个总在里面），从那一刻
 * 的 View 抽世界。View、params 和读好的已知的事都深度冻结，改了哪一样都会抛错。
 *
 * 1. 重放：抽出来的是合法的世界，从开工起用 apply 照做同一串动作，每一步的 View 都和真实的完全相同。
 * 2. 前后两步：上一步抽出来的世界，照这一步看到的还对得上，这一步抽出来的就还是它（sampling.ts 开头第 3 条）。所以随机流
 *    只由任务单和第几个场景定，范围也没有收得太窄。
 * 3. 纯函数：同一个 View 的同一个场景总是同一个世界，和先抽哪个无关；场景不同，抽出来的不同；given 只改那一间的脏乱，和跟着
 *    脏乱变的客人中途回来是第几分钟；世界带不带房间描述，只差描述编号。
 * 4. 不泄露：hideDifferently 造的第二个世界只换玩家还不知道的，走到同一步，抽出来的一样。
 * 5. 还不知道的都会变（固定种子）：玩家还不知道的每一项，不同的场景抽出来的不都一样；开工时各项之间互不相干。
 * 6. 名次检验（固定种子）：真实的世界也是照公开的分布掷的，所以走到某一步以后，它和从那一刻的 View 抽的 SAMPLES 个世界应当
 *    分不出彼此：随便算一个数（例如没开过门的房间一共要打扫几分钟），真实的那个在它们中间排第几，应当是均匀的。一千来个
 *    局面的名次用卡方查。抽样的概率偏了，或者漏看了哪一类消息，名次就不均匀。
 * 自检（固定种子）：第 1 条的班次里每一类消息都出现过；第 2 条里对得上、对不上的都有；第 6 条里故意漏看一类消息，卡方就超。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { observe } from '../src/engine/observe';
import { PARAMS, type Params } from '../src/engine/params';
import { createRng } from '../src/engine/rng';
import { apply, cleanMinutes, eventKeyOf, initial } from '../src/engine/rules';
import type { EventKey, MessLevel, Minute, RoomId, RoomTruth, RoomView, State, View, World } from '../src/engine/types';
import { rulebook } from '../src/policies/rulebook';
import { knownFrom, sampleWorld, type Known } from '../src/policies/sampling';
import { play } from './helpers/drive';
import { denseEvents, EVENT_TYPES, eventProblems, generateWithEvents, rushCandidates } from './helpers/events';
import { hideDifferently } from './helpers/hidden';
import { ODD_PARAMS, RULEBOOK_PARAMS } from './helpers/params';
import { at, deepFreeze, lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIERS, TIMEOUT, type Trace } from './helpers/play';
import { withDescriptions } from './helpers/view';

const DENSE_WEEKEND = deepFreeze(denseEvents(PARAMS.weekend));
const DENSE_RULEBOOK = deepFreeze(denseEvents(RULEBOOK_PARAMS));
const PARAM_SETS: [string, Params][] = [
  ...TIERS.map((tier): [string, Params] => [tier, PARAMS[tier]]),
  ['ODD_PARAMS', deepFreeze(ODD_PARAMS)],
  ['RULEBOOK_PARAMS', deepFreeze(RULEBOOK_PARAMS)],
  ['事件密的周末档', DENSE_WEEKEND],
  ['事件密的 RULEBOOK_PARAMS', DENSE_RULEBOOK],
];
const paramsArb = fc.constantFrom(...PARAM_SETS.map(([, params]) => params));

const MESS_LEVELS = ['tidy', 'normal', 'disaster'] as const satisfies readonly MessLevel[];

/** fc.sample 的固定种子。 */
const SAMPLE_SEED = 20261222;

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** 一局：手写规则从第几步接手（无穷大是整班随机），看哪几步，从第几个场景抽起。 */
const shiftArb = fc.record({
  seed: seedArb,
  picks: picksArb,
  takeOverAt: fc.oneof(fc.constant(Number.POSITIVE_INFINITY), fc.nat({ max: 40 })),
  cuts: fc.array(fc.nat(), { minLength: 3, maxLength: 3 }),
  scenario: fc.nat(),
});
type ShiftInput = typeof shiftArb extends fc.Arbitrary<infer T> ? T : never;

/** 走完一局，cuts 换成要看的是第几个状态，最后一个总在里面。 */
function shiftOf(params: Params, input: ShiftInput): Trace & { cuts: number[] } {
  const world = generateWithEvents(input.seed, params);
  const trace = playShift(world, input.picks, Number.POSITIVE_INFINITY, policyChooser(rulebook, input.takeOverAt));
  const count = trace.states.length;
  return { ...trace, cuts: [...input.cuts.map((cut) => cut % count), count - 1] };
}

/** 从 world 在 state 这一刻的 View 读出来的已知的事，连同 View 都深度冻结。 */
function knownAt(world: World, state: State): Known {
  return deepFreeze(knownFrom(deepFreeze(observe(world, state)), world.params));
}

/** 从 from 起的 count 个场景。 */
function samplesOf(known: Known, count: number, from = 0): World[] {
  return Array.from({ length: count }, (_, i) => sampleWorld(known, from + i));
}

/** 一步一步比 View 用的摘要：日志只留条数和最后一条，前面的在前几步已经比过了。 */
function digest(view: View): string {
  return JSON.stringify([{ ...view, log: view.log.slice(-1) }, view.log.length]);
}

/** 一局的日志里出现过的消息：每一步的结果（没进门、没做完的写明原因），电话报的，路过看到的，发生的事件。 */
function messagesIn({ states }: Trace): string[] {
  return lastOf(states).log.flatMap(({ outcome, noticedLifted, events }) => [
    'reason' in outcome ? `${outcome.type}：${outcome.reason}` : outcome.type,
    ...(outcome.type === 'called' && outcome.newlyDeparted.length > 0 ? ['电话报了退房'] : []),
    ...(outcome.type === 'called' && outcome.newlyLifted.length > 0 ? ['电话报了摘牌'] : []),
    ...(noticedLifted.length > 0 ? ['路过看到摘牌'] : []),
    ...events.map((event) => event.type),
  ]);
}

describe.each(PARAM_SETS)('重放：%s', (_name, params) => {
  it('抽出来的是合法的世界，从开工起照做同一串动作，每一步的 View 都和真实的完全相同', () => {
    fc.assert(
      fc.property(shiftArb, (input) => {
        const { states, actions, cuts, ...trace } = shiftOf(params, input);
        // 带上房间描述：开过门的房间的描述编号也在 View 里。
        const world = withDescriptions(trace.world);
        const views = states.map((state) => digest(observe(world, state)));
        for (const cut of cuts) {
          for (const sample of samplesOf(knownAt(world, at(states, cut)), 3, input.scenario)) {
            expect(eventProblems(sample)).toEqual([]);
            let state = initial(sample);
            for (let step = 0; step <= cut; step++) {
              // 逐步比摘要，快；对不上了再逐项比，好看出差在哪里。
              const view = observe(sample, state);
              if (digest(view) !== views[step]) expect(view, `第 ${step} 步`).toStrictEqual(observe(world, at(states, step)));
              if (step < cut) state = apply(sample, state, at(actions, step));
            }
          }
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);
});

describe('前后两步', () => {
  /**
   * 从 step 走到 step + 1：step 时抽的第 scenario 个世界照新的 View 还对得上时，返回它和 step + 1 时抽的第 scenario 个，
   * 对不上了返回 null。抽出来的世界走到 step 时和真实的一样（上面的"重放"），所以接着真实的状态做这一步就行。
   */
  function across({ world, states, actions }: Trace, step: number, scenario: number): [World, World] | null {
    const before = at(states, step);
    const known = knownAt(world, at(states, step + 1));
    const old = sampleWorld(knownAt(world, before), scenario);
    const view = observe(old, apply(old, before, at(actions, step)));
    if (digest(view) !== digest(known.view)) return null;
    const now = sampleWorld(known, scenario);
    // 退房时刻和前台催房一起抽，有一样对不上就都重抽：打了电话、催了房的那一步，范围收窄了，原来重抽掉的一次可能反倒
    // 对上了，它们就换成那一次的（试过约十五万次，碰到过五次）。这样的步不比这两样。
    const { action, events } = lastOf(at(states, step + 1).log);
    if (action.type !== 'call' && !events.some((event) => event.type === 'rushRequest')) return [old, now];
    return [withoutCheckouts(old), withoutCheckouts(now)];
  }

  function withoutCheckouts(world: World): World {
    return {
      ...world,
      rooms: world.rooms.map((room) => (room.kind === 'departure' ? { ...room, availableFrom: 0 } : room)),
      events: world.events.filter((event) => event.type !== 'rushRequest'),
    };
  }

  /** 每一步。 */
  const steps = ({ states }: Trace): number[] => states.slice(1).map((_, step) => step);

  it('上一步抽出来的世界还对得上，这一步抽出来的就还是它', () => {
    fc.assert(
      fc.property(paramsArb, shiftArb, (params, input) => {
        const trace = shiftOf(params, input);
        for (const step of steps(trace)) {
          const pair = across(trace, step, input.scenario);
          if (pair !== null) expect(pair[1], `第 ${step} 步`).toStrictEqual(pair[0]);
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);

  it('自检：固定种子抽的班次里，还对得上的和对不上了的都不少', () => {
    let kept = 0;
    let total = 0;
    for (const [params, input] of fc.sample(fc.tuple(paramsArb, shiftArb), { numRuns: 20, seed: SAMPLE_SEED })) {
      const trace = shiftOf(params, input);
      for (const step of steps(trace)) {
        total++;
        if (across(trace, step, input.scenario) !== null) kept++;
      }
    }
    expect(kept).toBeGreaterThan(100);
    expect(total - kept).toBeGreaterThan(100);
  }, TIMEOUT);
});

describe('纯函数', () => {
  it('同一个 View 的同一个场景总是同一个世界，和先抽哪个无关', () => {
    fc.assert(
      fc.property(paramsArb, shiftArb, (params, input) => {
        const { world, states, cuts } = shiftOf(params, input);
        const calls = cuts.flatMap((cut) => [0, 1, 2].map((i) => ({ cut, scenario: input.scenario + i })));
        const once = calls.map(({ cut, scenario }) => sampleWorld(knownAt(world, at(states, cut)), scenario));
        // 倒着再抽一遍，同一个 View 只读一次。
        const knowns = new Map(cuts.map((cut) => [cut, knownAt(world, at(states, cut))]));
        const again = [...calls].reverse().map(({ cut, scenario }) => {
          const known = knowns.get(cut);
          return known === undefined ? null : sampleWorld(known, scenario);
        });
        expect(again.reverse()).toStrictEqual(once);
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);

  it('开工时抽的 50 个场景两两不同', () => {
    for (const [name, params] of PARAM_SETS) {
      const world = generateWithEvents('distinct', params);
      const samples = samplesOf(knownAt(world, initial(world)), 50).map((sample) => JSON.stringify(sample));
      expect(new Set(samples).size, name).toBe(50);
    }
  });

  it('given 只改那一间的脏乱，和跟着脏乱变的客人中途回来是第几分钟，别的都不变', () => {
    /** 抹掉房间 id 的脏乱和客人中途回来的分钟数。 */
    const blurred = (world: World, id: RoomId): unknown => ({
      ...world,
      rooms: world.rooms.map((room) => (room.id === id ? { ...room, mess: null } : room)),
      events: world.events.map((event) =>
        event.type === 'guestReturns' && event.room === id ? { ...event, afterWork: null } : event,
      ),
    });
    fc.assert(
      fc.property(paramsArb, shiftArb, fc.nat(), fc.constantFrom(...MESS_LEVELS), (params, input, pick, mess) => {
        const { world, states, cuts } = shiftOf(params, input);
        for (const cut of cuts) {
          const known = knownAt(world, at(states, cut));
          const closed = known.view.rooms.flatMap((room, index) => (room.mess === null ? [index] : []));
          if (closed.length === 0) continue;
          const index = at(closed, pick % closed.length);
          const plain = sampleWorld(known, input.scenario);
          const { id, mess: drawn } = at(plain.rooms, index);
          const forced = sampleWorld(known, input.scenario, { room: id, mess });
          expect(at(forced.rooms, index).mess).toBe(mess);
          expect(eventProblems(forced)).toEqual([]);
          expect(blurred(forced, id)).toStrictEqual(blurred(plain, id));
          if (drawn === mess) expect(forced).toStrictEqual(plain);
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);

  it('世界带不带房间描述，抽出来的只差描述编号：开过门的照抄 View 里的，没开过的是 null', () => {
    fc.assert(
      fc.property(paramsArb, shiftArb, (params, input) => {
        const { world, states, cuts } = shiftOf(params, input);
        const described = withDescriptions(world);
        for (const cut of cuts) {
          const known = knownAt(described, at(states, cut));
          const plain = sampleWorld(knownAt(world, at(states, cut)), input.scenario);
          expect(sampleWorld(known, input.scenario)).toStrictEqual({
            ...plain,
            rooms: plain.rooms.map((room, index) => ({ ...room, descriptionId: at(known.view.rooms, index).descriptionId })),
          });
        }
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);
});

describe('不泄露', () => {
  it('第二个世界只换玩家还不知道的，走到同一步，抽出来的世界一样', () => {
    fc.assert(
      fc.property(paramsArb, shiftArb, fc.array(fc.nat(), { minLength: 1, maxLength: 64 }), (params, input, noise) => {
        const { world, states, actions, cuts } = shiftOf(params, input);
        const cut = at(cuts, 0);
        const other = hideDifferently(world, at(states, cut), noise);
        const known = knownAt(world, at(states, cut));
        const hidden = knownAt(other, play(other, initial(other), ...actions.slice(0, cut)));
        expect(hidden.view).toStrictEqual(known.view);
        expect(samplesOf(hidden, 3, input.scenario)).toStrictEqual(samplesOf(known, 3, input.scenario));
      }),
      { numRuns: RUNS },
    );
  }, TIMEOUT);
});

describe('还不知道的都会变', () => {
  /** 玩家在 known 这一刻还不知道的每一项，和把它从一个抽出来的世界里取成数的写法；房间自己的事件取成有没有。 */
  function unknownIn({ view, params }: Known): [string, (world: World) => number][] {
    const { dnd, events } = params;
    const list: [string, (world: World) => number][] = [];
    const eventOf = (key: EventKey): void => {
      if (view.fired.includes(key)) return;
      list.push([
        key,
        (world) => {
          const event = world.events.find((candidate) => eventKeyOf(candidate) === key);
          if (event === undefined) return 0;
          return 'at' in event ? event.at : 1;
        },
      ]);
    };
    view.rooms.forEach(({ id, ...room }, index) => {
      const truthOf = (name: string, read: (truth: RoomTruth) => number): void => {
        list.push([`${name}:${id}`, (world) => read(at(world.rooms, index))]);
      };
      const stay = room.kind !== 'departure';
      if (room.mess === null) truthOf('mess', ({ mess }) => MESS_LEVELS.indexOf(mess));
      if (stay ? knocks(id, view) === 'none' : !room.lateCheckout && !room.flaggedDeparted) {
        truthOf('availableFrom', ({ availableFrom }) => availableFrom);
      }
      if (room.kind === 'dnd' && !room.dndLifted && view.minute < dnd.liftTo - 1) {
        truthOf('dndLiftsAt', ({ dndLiftsAt }) => dndLiftsAt ?? 0);
      }
      if (stay && room.mess === null) eventOf(`showerNoise:${id}`);
      if (room.doneAt !== null) return;
      eventOf(`maintenance:${id}`);
      eventOf(stay ? `guestReturns:${id}` : `lostProperty:${id}`);
    });
    if (view.minute < events.rushRequest.to - 1) eventOf('rushRequest');
    if (view.minute < events.extraTowels.to - 1) eventOf('extraTowels');
    if (view.minute < events.impostor.to - 1) eventOf('impostor');
    return list;
  }

  it.each(PARAM_SETS)('%s：手写规则走几步，还不知道的每一项，300 个场景抽出来的不都一样', (_name, params) => {
    for (const seed of ['vary-0', 'vary-1', 'vary-2']) {
      const world = generateWithEvents(seed, params);
      const { states } = playShift(world, [0], 9, policyChooser(rulebook));
      for (const step of [0, 3, 6, 9]) {
        const known = knownAt(world, at(states, step));
        const samples = samplesOf(known, 300);
        const unknown = unknownIn(known);
        expect(unknown.length).toBeGreaterThan(0);
        const constant = unknown.filter(([, read]) => new Set(samples.map(read)).size === 1).map(([name]) => name);
        expect(constant, `${seed} 第 ${step} 步`).toEqual([]);
      }
    }
  }, TIMEOUT);

  // 两项错用了同一条随机流，各自的分布照样对，名次检验也看不出，只是它们总是一起变。
  it('开工时各项互不相干：抽 4000 个场景，任何两项的相关系数都接近 0', () => {
    const world = generateWithEvents('independent', DENSE_RULEBOOK);
    const known = knownAt(world, initial(world));
    const samples = samplesOf(known, 4000);
    const columns = unknownIn(known).map(([name, read]) => {
      const values = samples.map(read);
      const mean = sum(values) / values.length;
      const deviation = Math.sqrt(sum(values.map((value) => (value - mean) ** 2)));
      return { name, scaled: values.map((value) => (value - mean) / deviation) };
    });
    // 每间房至少两项（脏乱和报修），所以至少有这么多列。
    expect(columns.length).toBeGreaterThan(2 * known.view.rooms.length);
    // 互不相干时相关系数的标准差约为 1 / sqrt(4000)。三千多对里，超过 5.5 个标准差的概率约万分之一。
    const tolerance = 5.5 / Math.sqrt(samples.length);
    const related = columns.flatMap((a, index) =>
      columns
        .slice(index + 1)
        .filter((b) => Math.abs(sum(a.scaled.map((value, i) => value * at(b.scaled, i)))) > tolerance)
        .map((b) => `${a.name} 和 ${b.name}`),
    );
    expect(related).toEqual([]);
  }, TIMEOUT);
});

/** 玩家从敲门知道的：被拒过，没被拒过就过了敲门这一关（进了门，或者听到淋浴声），或者没敲过（在门口回头的也算没敲）。 */
function knocks(room: RoomId, view: View): 'refused' | 'passed' | 'none' {
  const results = view.log.flatMap(({ action, outcome }) =>
    action.type === 'service' && action.room === room && (outcome.type !== 'turnedBack' || outcome.reason === 'showerNoise')
      ? [outcome.type]
      : [],
  );
  if (results.length === 0) return 'none';
  return results.includes('knockRefused') ? 'refused' : 'passed';
}

describe('名次检验', () => {
  /** 每个局面抽几个世界；真实的那个在它们中间排第 0 到第 SAMPLES。 */
  const SAMPLES = 19;
  /** 每套参数走多少局，每局停在随机的一步，班次已经结束的不算。 */
  const SHIFTS = 1200;
  /** 名次均匀时，自由度 19 的卡方超过 50 的概率约万分之一。 */
  const UNEVEN = 50;
  /** 不发生、不摘牌的，时刻当作比哪个都晚。 */
  const NEVER = 10_000;

  /** 一个局面：真实的世界，和从那一刻的 View 读出来的已知的事。 */
  interface Position {
    world: World;
    known: Known;
  }

  /** 统计量：看 View 定要算哪些房间，返回从一个世界里算出这个数的函数；这个局面上没有可算的就返回 null。 */
  type Statistic = (view: View) => ((world: World) => number) | null;

  /** View 里符合 keep 的房间，把它们在一个世界里的 value 加起来。 */
  function overRooms(keep: (room: RoomView, view: View) => boolean, value: (room: RoomTruth, params: Params) => number): Statistic {
    return (view) => {
      const kept = view.rooms.flatMap((room, index) => (keep(room, view) ? [index] : []));
      return kept.length === 0 ? null : ({ rooms, params }) => sum(kept.map((index) => value(at(rooms, index), params)));
    };
  }

  /** 每班至多一个的事件掷在几点；happened 是已经发生过的（玩家只知道范围），不然是还没发生的。 */
  function momentOf(type: 'rushRequest' | 'extraTowels' | 'impostor', happened: boolean): Statistic {
    return (view) => {
      if (view.fired.includes(type) !== happened) return null;
      return ({ events }) => {
        const event = events.find((candidate) => candidate.type === type);
        return event !== undefined && 'at' in event ? event.at : NEVER;
      };
    };
  }

  const onTime = (room: RoomView): boolean => room.kind === 'departure' && !room.lateCheckout;
  const hung = (room: RoomView): boolean => room.kind === 'dnd' && !room.dndLifted;
  const leaves = (room: RoomTruth): Minute => room.availableFrom;
  const lifts = (room: RoomTruth): Minute => room.dndLiftsAt ?? NEVER;

  const STATISTICS = {
    '没开过门的房间，要打扫的分钟数': overRooms((room) => room.mess === null, (room, params) => cleanMinutes(room.kind, room.mess, params)),
    '没标记已退的，退房时刻': overRooms((room) => onTime(room) && !room.flaggedDeparted, leaves),
    '标记了已退的，退房时刻': overRooms((room) => onTime(room) && room.flaggedDeparted, leaves),
    '没敲过门的，客人出门时刻': overRooms((room, view) => room.kind !== 'departure' && knocks(room.id, view) === 'none', leaves),
    '敲门被拒过的，客人出门时刻': overRooms((room, view) => knocks(room.id, view) === 'refused', leaves),
    '一敲门就不在的，客人出门时刻': overRooms((room, view) => room.kind !== 'departure' && knocks(room.id, view) === 'passed', leaves),
    '还挂着牌的，以后会摘的间数': overRooms(hung, (room) => (room.dndLiftsAt === null ? 0 : 1)),
    '还挂着牌的，摘牌时刻': overRooms(hung, lifts),
    '得知摘牌的，摘牌时刻': overRooms((room) => room.dndLifted, lifts),
    '还没催房，催房的时刻': momentOf('rushRequest', false),
    '催过房，那一刻能催的间数': (view) => {
      const rush = view.log.flatMap(({ events }) => events).find((event) => event.type === 'rushRequest');
      return rush === undefined ? null : ({ rooms }) => rushCandidates(rooms, rush.at).length;
    },
    '没加送过毛巾，它的时刻': momentOf('extraTowels', false),
    '加送过毛巾，它的时刻': momentOf('extraTowels', true),
    '没碰上冒充者，它的时刻': momentOf('impostor', false),
    '碰上过冒充者，它的时刻': momentOf('impostor', true),
    '有淋浴声的间数': () => ({ events }) => events.filter((event) => event.type === 'showerNoise').length,
    '客人中途回来的分钟数': () => ({ events }) => sum(events.map((event) => (event.type === 'guestReturns' ? event.afterWork : 0))),
    '要报修的间数': () => ({ events }) => events.filter((event) => event.type === 'maintenance').length,
    '有失物的间数，贵重的多算一点': () => ({ events }) =>
      sum(events.map((event) => (event.type === 'lostProperty' ? (event.valuable ? 1.1 : 1) : 0))),
  } satisfies Record<string, Statistic>;
  type StatisticName = keyof typeof STATISTICS;
  const NAMES = Object.keys(STATISTICS) as StatisticName[];

  /** 每套参数的局面，只走一遍。 */
  const POSITIONS = new Map<Params, Position[]>();

  /** 走 SHIFTS 局，每局先随机走 0 到 12 步，再交给手写规则，停在第 0 到 30 步。 */
  function positionsOf(params: Params): Position[] {
    const ready = POSITIONS.get(params);
    if (ready !== undefined) return ready;
    const positions: Position[] = [];
    for (let shift = 0; shift < SHIFTS; shift++) {
      const world = generateWithEvents(`calibration-${shift}`, params);
      const rng = createRng(`calibration-walk-${shift}`);
      const picks = Array.from({ length: 12 }, () => rng.int(0, 9999));
      const state = lastOf(playShift(world, picks, rng.int(0, 30), policyChooser(rulebook, rng.int(0, 12))).states);
      if (state.ended === null) positions.push({ world, known: knownAt(world, state) });
    }
    POSITIONS.set(params, positions);
    return positions;
  }

  /** 名次的直方图。一样大的，先后由固定的随机流定。blind 换掉读好的已知的事，默认不换。 */
  function ranks(params: Params, names: readonly StatisticName[], blind = (known: Known): Known => known) {
    const ties = createRng('calibration-ties');
    const counts = new Map(names.map((name) => [name, new Array<number>(SAMPLES + 1).fill(0)]));
    for (const { world, known } of positionsOf(params)) {
      const samples = samplesOf(blind(known), SAMPLES);
      for (const [name, histogram] of counts) {
        const read = STATISTICS[name](known.view);
        if (read === null) continue;
        const truth = read(world);
        const values = samples.map(read);
        const rank = values.filter((value) => value < truth).length + ties.int(0, values.filter((value) => value === truth).length);
        histogram[rank] = (histogram[rank] ?? 0) + 1;
      }
    }
    return counts;
  }

  /** 直方图离均匀有多远。 */
  function chiSquare(histogram: readonly number[]): number {
    const expected = sum(histogram) / histogram.length;
    return sum(histogram.map((count) => (count - expected) ** 2 / expected));
  }

  it.each([
    ['标准档', PARAMS.standard],
    ['周末档', PARAMS.weekend],
    ['事件密的 RULEBOOK_PARAMS', DENSE_RULEBOOK],
  ])('%s：真实的世界在抽出来的世界中间排第几，是均匀的', (_name, params) => {
    for (const [name, histogram] of ranks(params, NAMES)) {
      // 每一格的期望至少 5，卡方才算数。
      expect(sum(histogram) / histogram.length, name).toBeGreaterThanOrEqual(5);
      expect(chiSquare(histogram), name).toBeLessThan(UNEVEN);
    }
  }, TIMEOUT);

  const NO_LOWER = { after: Number.NEGATIVE_INFINITY };
  const ANYTIME = { ...NO_LOWER, by: Number.POSITIVE_INFINITY };
  /** 漏看的消息，看哪个统计量，和怎么漏看：把这类消息给出的范围放开。 */
  const BLIND: [string, StatisticName, (known: Known) => Known][] = [
    [
      '电话报没报退房',
      '没标记已退的，退房时刻',
      (known) => ({ ...known, rooms: known.rooms.map((it) => (it.room.kind === 'departure' ? { ...it, leaves: ANYTIME } : it)) }),
    ],
    [
      '敲门被拒',
      '敲门被拒过的，客人出门时刻',
      (known) => ({ ...known, rooms: known.rooms.map((it) => (it.room.kind === 'departure' ? it : { ...it, leaves: ANYTIME })) }),
    ],
    [
      '敲门时客人不在',
      '一敲门就不在的，客人出门时刻',
      (known) => ({ ...known, rooms: known.rooms.map((it) => (it.room.kind === 'departure' ? it : { ...it, leaves: ANYTIME })) }),
    ],
    [
      '请勿打扰房还挂着牌',
      '还挂着牌的，摘牌时刻',
      (known) => ({ ...known, rooms: known.rooms.map((it) => ({ ...it, lifts: { ...it.lifts, ...NO_LOWER } })) }),
    ],
    ['路上没被叫住', '没加送过毛巾，它的时刻', (known) => ({ ...known, towels: { ...known.towels, ...NO_LOWER } })],
    ['做完房间没碰上冒充者', '碰上过冒充者，它的时刻', (known) => ({ ...known, impostor: { ...known.impostor, ...NO_LOWER } })],
  ];

  it.each(BLIND)('自检：故意漏看%s，名次就不均匀', (_what, name, blind) => {
    const histogram = ranks(DENSE_RULEBOOK, [name], blind).get(name) ?? [];
    expect(chiSquare(histogram)).toBeGreaterThan(2 * UNEVEN);
  }, TIMEOUT);
});

describe('自检', () => {
  it('固定种子抽的班次里，采样要读的每一类消息都出现过', () => {
    const inputs = fc.sample(shiftArb, { numRuns: RUNS, seed: SAMPLE_SEED });
    const found = new Set(inputs.flatMap((input) => messagesIn(shiftOf(DENSE_WEEKEND, input))));
    expect([...found]).toEqual(
      expect.arrayContaining([
        ...EVENT_TYPES,
        'cleaned',
        'knockRefused',
        'interrupted：hardStop',
        'interrupted：guestReturns',
        'turnedBack：showerNoise',
        'turnedBack：linenShort',
        '电话报了退房',
        '电话报了摘牌',
        '路过看到摘牌',
        'finished',
      ]),
    );
  }, TIMEOUT);
});
