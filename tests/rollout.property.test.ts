/**
 * 推演（src/policies/rollout.ts）的性质测试：它的数字模型和规则、手写规则、计分一分钟不差。
 *
 * 一局的输入：参数（三档、RULEBOOK_PARAMS，和它只剩六间房的 SMALL）、种子、事件的来源（照真实的概率掷，或者撒密的，
 * tests/helpers/events.ts 的 eventWorld）、一串下标，以及手写规则从第几步接手（不接手就一直随机挑合法动作）。从轨迹里挑两个班次
 * 还没结束的局面，有等着回应事件的再加一个。每个局面用真实的世界和从 View 抽的三个世界（sampling.ts）推演；撒的事件会落在公开的
 * 时段以外，抽样器抽不出来，只用真实的世界。
 *
 * 1. 对照：第一个动作取 null 和每个合法动作，play 给出的等效下班时间，等于用 stateOfView 从 View 还原 State、apply 第一个动作、
 *    再用 apply 和手写规则做到下班、用 score 计的；opened 为真，正好是第一个动作第一次开了一间房的门。有事件等着回应时只推演
 *    null：推演自己按规矩回应，对照里由手写规则回应。交给 Rollout 的 View、世界和真相（scenarioOf）都深度冻结，改了就抛错。
 *    随机抽不一定碰得到的几处边界另有受控世界，除了照样对照，还和手算的钟点比。
 * 2. 前后几次 play 互不影响：同一个 Rollout 打乱顺序推演，和每次新建一个推演的结果相同。
 * 3. 班次已经结束的 View 抛错，指定回应也抛错。
 * 4. 自检：固定种子的一批样本也照第 1 条逐个对照，并且少见的分支都走到了（BRANCHES）。
 *
 * RULEBOOK_PARAMS 里推演读的每项数值都和三档不同，由 veteran.property.test.ts 核对。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { observe, stateOfView } from '../src/engine/observe';
import { PARAMS, type Params } from '../src/engine/params';
import { createRng } from '../src/engine/rng';
import { apply, initial, legalActionsForView } from '../src/engine/rules';
import { score } from '../src/engine/score';
import type { Action, LogEntry, Minute, State, View, World } from '../src/engine/types';
import { Rollout, scenarioOf } from '../src/policies/rollout';
import { rulebook } from '../src/policies/rulebook';
import { knownFrom, sampleWorld } from '../src/policies/sampling';
import { act, play, waitUntil } from './helpers/drive';
import { eventSourceArb, eventWorld, EVENT_TYPES, type EventSource } from './helpers/events';
import { RULEBOOK_PARAMS } from './helpers/params';
import { at, choose, deepFreeze, lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIMEOUT } from './helpers/play';
import { controlledWorld, departure, dnd, hotel, stayover } from './helpers/world';

/** 两层各三间房的小酒店：早早做完，手写规则没房可做时休息、补货的那几步才常走到（三档里几百局才有几次）。 */
const SMALL: Params = {
  ...RULEBOOK_PARAMS,
  layout: {
    ...RULEBOOK_PARAMS.layout,
    floors: [
      { floor: 3, rooms: [301, 302, 303] },
      { floor: 5, rooms: [501, 502, 503] },
    ],
  },
  mix: { departures: 2, stayovers: 2, dnd: 2 },
};

const PARAM_SETS = {
  standard: PARAMS.standard,
  tight: PARAMS.tight,
  weekend: PARAMS.weekend,
  rulebook: RULEBOOK_PARAMS,
  small: SMALL,
} satisfies Record<string, Params>;
type ParamSet = keyof typeof PARAM_SETS;

/** 一局的输入。 */
interface ShiftInput {
  set: ParamSet;
  seed: string;
  source: EventSource;
  picks: number[];
  /** 手写规则从第几步（从 0 数）接手；null 是一直随机挑合法动作。 */
  takeOverAt: number | null;
  /** 挑局面用的下标。 */
  moments: [number, number];
}

const shiftArb: fc.Arbitrary<ShiftInput> = fc.record({
  set: fc.constantFrom<ParamSet>('standard', 'tight', 'weekend', 'rulebook', 'small'),
  seed: seedArb,
  source: eventSourceArb,
  picks: picksArb,
  takeOverAt: fc.option(fc.integer({ min: 0, max: 60 }), { nil: null }),
  moments: fc.tuple(fc.nat({ max: 9999 }), fc.nat({ max: 9999 })),
});

/** 从 View 抽几个世界。 */
const SAMPLED_WORLDS = 3;

/** 一个局面：交给推演的 View，和推演用的几个世界，都深度冻结。 */
interface Point {
  view: View;
  worlds: World[];
}

/** 一局里挑出来的局面（见文件开头）。 */
function pointsOf(input: ShiftInput): Point[] {
  const params: Params = PARAM_SETS[input.set];
  const world = eventWorld(input.seed, params, input.source);
  const chooser = input.takeOverAt === null ? choose : policyChooser(rulebook, input.takeOverAt);
  const running = playShift(world, input.picks, Number.POSITIVE_INFINITY, chooser).states.filter((state) => state.ended === null);
  const asked = running.filter((state) => state.prompts.length > 0);
  const states = input.moments.map((moment) => at(running, moment % running.length));
  if (asked.length > 0) states.push(at(asked, input.moments[0] % asked.length));
  return states.map((state): Point => {
    const view = observe(world, state);
    if (input.source.kind === 'scattered') return deepFreeze({ view, worlds: [world] });
    const known = knownFrom(view, params);
    const sampled = Array.from({ length: SAMPLED_WORLDS }, (_, index) => sampleWorld(known, index));
    return deepFreeze({ view, worlds: [world, ...sampled] });
  });
}

/** 要推演的第一个动作：有事件等着回应时只有 null，别的时候是 null 和每个合法动作。 */
function firstsOf(view: View, params: Params): (Action | null)[] {
  return view.prompts.length > 0 ? [null] : [null, ...legalActionsForView(view, params)];
}

/** 对照走的一步：这一步以前的 View，和这一步的日志。 */
interface Step {
  view: View;
  entry: LogEntry;
}

/** 对照：用 stateOfView 还原 State，apply 第一个动作，再用 apply 和手写规则做到下班，用 score 计分。 */
function byTheRules(world: World, view: View, first: Action | null): { finish: Minute; opened: boolean; steps: Step[] } {
  const { params } = world;
  const steps: Step[] = [];
  let state = stateOfView(view, params);
  const doorsAtStart = doorsOpened(state);
  if (first !== null) {
    state = apply(world, state, first);
    steps.push({ view, entry: lastOf(state.log) });
  }
  const opened = doorsOpened(state) > doorsAtStart;
  while (state.ended === null) {
    const now = observe(world, state);
    state = apply(world, state, rulebook(now, params));
    steps.push({ view: now, entry: lastOf(state.log) });
  }
  return { finish: score(world, state).equivalentFinish, opened, steps };
}

/** 开过门的房间有几间。 */
function doorsOpened(state: State): number {
  return state.rooms.filter((room) => room.messRevealed).length;
}

/** 第 1 条：一个局面里对不上的地方，一处一句，都对得上时为空。给了 seen，就把走到的少见分支记进去。 */
function mismatches({ view, worlds }: Point, seen?: Set<string>): string[] {
  const { params } = at(worlds, 0);
  const rollout = new Rollout(view, params);
  return worlds.flatMap((world, index) => {
    const scenario = deepFreeze(scenarioOf(world, view));
    return firstsOf(view, params).flatMap((first) => {
      const { finish, opened, steps } = byTheRules(world, view, first);
      if (seen !== undefined) for (const branch of branchesOf(params, first, steps)) seen.add(branch);
      const played = rollout.play(scenario, first);
      if (played === finish && rollout.opened === opened) return [];
      return [
        `${view.minute} 分钟，第 ${index} 个世界，先做 ${JSON.stringify(first)}：` +
          `推演 ${played}（开门 ${rollout.opened}），照规则 ${finish}（开门 ${opened}）`,
      ];
    });
  });
}

/** 自检要走到的少见分支：每种事件，客人中途回来，停在 17:00，三种在门口回头，以及手写规则少见的几步。 */
const BRANCHES = [
  ...EVENT_TYPES.map((type) => `事件 ${type}`),
  '客人请稍后再来，做到一半',
  '回去接着做完',
  '打扫停在 17:00',
  '在门口回头 showerNoise',
  '在门口回头 linenShort',
  '在门口回头 hardStop',
  '敲门被拒',
  '第一个动作就是收工',
  '17:00 起收工',
  '14:30 起只能休息',
  '没房可做，call',
  '没房可做，break',
  '没房可做，restock',
  '没房可做，finish',
  '没房可做，wait',
];

/** 一次推演走到的分支，从对照的每一步读。 */
function branchesOf(params: Params, first: Action | null, steps: readonly Step[]): string[] {
  const { hardStop, breakLatest } = params.shift;
  return steps.flatMap(({ view, entry }, index) => {
    const { action, outcome } = entry;
    const found: string[] = entry.events.map((record) => `事件 ${record.type}`);
    if (outcome.type === 'interrupted') {
      found.push(outcome.reason === 'hardStop' ? '打扫停在 17:00' : '客人请稍后再来，做到一半');
    }
    if (outcome.type === 'cleaned' && view.rooms.some((room) => room.id === outcome.room && room.workDone > 0)) {
      found.push('回去接着做完');
    }
    if (outcome.type === 'turnedBack') found.push(`在门口回头 ${outcome.reason}`);
    if (outcome.type === 'knockRefused') found.push('敲门被拒');
    if (index === 0 && first?.type === 'finish') found.push('第一个动作就是收工');
    // 下面是手写规则自己走的步，指定的第一个动作不算。
    if (view.prompts.length > 0 || (index === 0 && first !== null)) return found;
    if (view.minute >= hardStop) found.push('17:00 起收工');
    else if (!view.breakTaken && view.minute >= breakLatest) found.push('14:30 起只能休息');
    else if (!legalActionsForView({ ...view, cart: params.cart.capacity }, params).some(({ type }) => type === 'service')) {
      // 满车也没有一间房能去。
      found.push(`没房可做，${action.type}`);
    }
    return found;
  });
}

describe('性质：推演和规则、手写规则、计分一分钟不差', () => {
  it(
    '随机可达的局面（含等着回应事件的、带事件的、手写规则接手的），真实的世界和抽出来的世界，每个合法的第一个动作：等效下班时间和有没有开门都相同',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          expect(pointsOf(input).flatMap((point) => mismatches(point))).toEqual([]);
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );

  it(
    '前后几次推演互不影响：同一个 Rollout 打乱顺序推演，和每次新建一个推演的结果相同',
    () => {
      fc.assert(
        fc.property(shiftArb, fc.string(), (input, shuffleSeed) => {
          for (const { view, worlds } of pointsOf(input)) {
            const { params } = at(worlds, 0);
            const plays = worlds.flatMap((world) => {
              const scenario = deepFreeze(scenarioOf(world, view));
              return firstsOf(view, params).map((first) => (rollout: Rollout) => [rollout.play(scenario, first), rollout.opened]);
            });
            const shared = new Rollout(view, params);
            const shuffled = createRng(shuffleSeed).shuffle(plays);
            expect(shuffled.map((run) => run(shared))).toEqual(shuffled.map((run) => run(new Rollout(view, params))));
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );

  it('班次已经结束的 View 不能推演；等着回应的事件由推演自己回应，指定回应抛错', () => {
    const world = eventWorld('ended', PARAMS.standard, { kind: 'generated' });
    const { states } = playShift(world, [0], Number.POSITIVE_INFINITY, policyChooser(rulebook));
    expect(() => new Rollout(observe(world, lastOf(states)), world.params)).toThrow('推演：班次已经结束');
    const start = observe(world, at(states, 0));
    expect(() => new Rollout(start, world.params).play(scenarioOf(world, start), act.respond('register'))).toThrow('按规矩回应');
  });
});

describe('对照：随机抽不一定碰得到的边界，钟点手算', () => {
  /** 休息完的状态：第 120 分钟开始休息，150 分钟在服务间休息完。 */
  const rested = (world: World): State => play(world, waitUntil(world, initial(world), 120), act.break());
  const oneRoom = hotel([1201]);

  it.each<[string, World, (world: World) => State, first: Action | null, finish: Minute]>([
    [
      '收工的那一刻恰好摘牌：算没做完，罚 45',
      controlledWorld({ 1201: dnd({ dndLiftsAt: 160 }) }, { params: oneRoom }),
      (world) => waitUntil(world, rested(world), 160),
      act.finish(),
      160 + 5 + 45,
    ],
    [
      // 152 打完电话。先做 1201：177 做完，1203 走 1 分钟、做 48 分钟，226 做完，都赶上；1202 在 242 做完。反过来 1201 要到 227。
      '两间房的时限一样早：先做排在前面的',
      controlledWorld(
        {
          1201: departure({ mess: 'tidy', vipDeadline: 226 }),
          1202: stayover(),
          1203: departure({ mess: 'disaster', vipDeadline: 226 }),
        },
        { params: hotel([1201, 1202, 1203]) },
      ),
      (world) => play(world, rested(world), act.call()),
      null,
      242 + 1 + 5,
    ],
    [
      // 1201 在 183 做完，登记到 186；1202 在 184 被催，登记完就能去，216 做完。
      '登记失物的时候前台来催房：登记完就能去',
      controlledWorld(
        { 1201: departure(), 1202: departure({ availableFrom: 160 }) },
        {
          params: hotel([1201, 1202]),
          events: [
            { type: 'lostProperty', room: 1201, valuable: false },
            { type: 'rushRequest', room: 1202, at: 184 },
          ],
        },
      ),
      (world) => play(world, rested(world), act.call(), act.service(1201)),
      null,
      216 + 1 + 5,
    ],
    [
      // 119 在门位 1，走 1 分钟到服务间，正好是最早能休息的 120。
      '没房可做，走到服务间恰好是最早能休息的时刻：去休息',
      controlledWorld({ 1201: stayover() }, { params: oneRoom }),
      (world) => waitUntil(world, play(world, initial(world), act.service(1201)), 119),
      null,
      120 + 30 + 5,
    ],
    [
      // 151 开门用掉最后一份，156 客人请稍后再来；186 回去，在门口送毛巾 2 分钟，再做 10 分钟，198 做完。
      '送毛巾时车已经空了：不欠着，不用为它补货',
      controlledWorld(
        { 1201: stayover() },
        {
          params: hotel([1201], { cart: { capacity: 1, restockMinutes: 5 } }),
          events: [
            { type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' },
            { type: 'extraTowels', at: 160 },
          ],
        },
      ),
      (world) => play(world, rested(world), act.service(1201)),
      null,
      198 + 1 + 5,
    ],
  ])('%s', (_name, world, stateIn, first, finish) => {
    const view = observe(world, stateIn(world));
    expect(new Rollout(view, world.params).play(scenarioOf(world, view), first)).toBe(finish);
    expect(mismatches({ view, worlds: [world] })).toEqual([]);
  });
});

describe('自检', () => {
  it(
    '固定种子的一批局面也逐个对照，并且少见的分支都走到了',
    () => {
      const seen = new Set<string>();
      const inputs = fc.sample(shiftArb, { numRuns: 150, seed: 20261222 });
      expect(inputs.flatMap(pointsOf).flatMap((point) => mismatches(point, seen))).toEqual([]);
      expect(BRANCHES.filter((branch) => !seen.has(branch))).toEqual([]);
    },
    TIMEOUT,
  );
});
