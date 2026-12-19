/**
 * 事件的性质测试（docs/DESIGN.md 的"事件"，src/engine/rules.ts 开头第 5 条）。单元测试见 events.test.ts，
 * 掷事件（generateEvents）见 generate-events.test.ts。
 *
 * 世界：tests/helpers/events.ts 的 eventWorld，一半照真实的概率掷（generateWithEvents），一半撒密的（scatterEvents：
 * 几种事件一起来、加送毛巾和冒充者落在 17:00 前最后半小时的局面多得多）。三档和 ODD_PARAMS 混在一起抽：ODD_PARAMS 里
 * rules 读的事件分钟数和份数都和三档不同（numbersUsedByRules，tests/rules.property.test.ts 查），第 2 条在它下面读错了
 * 参数就对不上。轨迹三种各占三分之一：随机合法序列（playShift 默认的挑法；回应时也随机选，会选到违规和判负的选项），
 * 或者先随机走几步、再交给新手或手写规则做完（policyChooser，从第 0 步接手就是整班都由它做）。
 *
 * 1. 每一步的不变量：回应以外的动作至少 1 分钟；布草在 0 到容量之间；State.fired 就是各条日志的事件记录按 eventKeyOf
 *    接起来，每个标识只出现一次、都在 world.events 里；一条日志里的记录按时刻排，同一分钟按事件表的顺序；有待回应的事件时，
 *    上一步一定是做完一间房或者回应，合法动作正好是第一个事件的各个选项；在门口回头（来不及敲门、布草不够）只发生在这一步
 *    加送过毛巾时；17:00 以后不再发生事件（做完时的事件除外，那间房不晚于 17:00 做完）；班次在 hardStop + 事件数 + 1 步
 *    以内结束。
 * 2. 事件按规则发生，数值从 params 读：predictStep 是一个不调用 rules 的参照模型，照 docs/DESIGN.md 的规则从这一步之前的
 *    状态和世界推出这一步：沿 walkPath 走、途中加送毛巾，到门口的几种回头、敲门、淋浴声，打扫、客人回来、17:00 截断，
 *    做完时的报修、失物、冒充者，动作收尾时的前台催房，打电话（催房在挂断以前到点的先生效，电话不再报那一间），回应。
 *    和 apply 的结果逐项对照：事件记录、起止时刻和位置、
 *    步行分钟（不含加送毛巾停下的分钟数）、结果、布草、待回应的事件、已发生的标识、违规和结束，被打扫的房间和被催的房间的
 *    进度；路过和停留看到的摘牌（到达时刻算上加送毛巾停下的分钟数）；别的房间只有电话和路过能改已退标记和已知摘牌。
 * 3. 边界两侧：从随机轨迹里挑一步，把一个事件挪到边界上和边界外一分钟，在改过的世界里从开工重放到这一步：冒充者按打扫
 *    做完的那一刻比（报修的几分钟不算）；催房正好在做完的那一刻不催、早一分钟就催；打电话的这一步里，催房在挂断那一分钟到点
 *    就先生效、电话不再报那一间，晚一分钟到点这一步不催、电话照报；加送毛巾在到达门位的那一分钟叫住、晚一分钟就不在这个门位；
 *    客人回来正好在 17:00 不回来、早一分钟就回来。和第 2 条的参照模型是两种写法，查的是同一组边界；这几种边界在随机的轨迹里
 *    很少正好碰上，这里每一局都挑一处挪过去。
 * 4. stateOfView(observe(world, s), world.params) 和 s 完全相同，JSON（连键的顺序）也相同；还原出来的状态上执行下一步的动作，
 *    结果和原来的完全相同。交给 stateOfView 的 View 深度冻结。待回应事件的数组和已发生事件的标识数组，observe 和
 *    stateOfView 都各复制一份，不和传进来的共用。
 * 5. 按 View 判定：legalActionsForView(observe(world, s), params) 和 legalActions(world, s) 完全相同；一批探测动作（含各种
 *    回应的选项）的 illegalReasonForView 为 null 当且仅当 apply 接受；有待回应的事件时，别的动作的原因是 mustRespond，
 *    没有的选项是 noSuchOption。
 * 6. 不泄露：前缀结束后用 hideDifferently 造第二个世界（只改玩家还不知道的隐藏信息和还没发生的事件，种子也换掉，
 *    tests/helpers/hidden.ts），它的事件表合法；在它上面逐步重放同一前缀，每一步的状态完全相同，View 完全相同（JSON 也相同），
 *    合法动作、按 View 判定的合法动作、探测动作的原因都相同，前缀结束时探测动作的报错文字也相同。
 * 7. 幽灵：新手和手写规则经共用驱动函数 runShift 在带事件的世界里做完一班：从开工做起的一定以 'returned' 或 'hardStop'
 *    结束，不违规，score 算得出来；从随机走到的局面接手的，不添违规、不判负；每个动作按 View 判定都合法，回应总选按规矩的
 *    选项；同一个 View 给出同一个动作（同一个对象调两次，再 observe 一次调一次）；行为不泄露：在 hideDifferently 造的世界 B
 *    上同样地重跑，每一步的状态和动作都相同。
 * 8. 自检（fc.sample 配固定种子，1200 局）：样本里每种事件都发生过，客人回来两种说法、失物贵重和不贵重都有，在门口回头的
 *    三种原因、同时排着两个待回应的事件、四个选项、判负、到点时已经做完的催房（不催）、车里布草不够时的加送毛巾、一步里
 *    两个以上的事件、恰好 17:00 做完的房间上的事件都走到了。按参数分开数；来不及敲门而回头、恰好 17:00 做完的房间上的事件
 *    这两种每套参数只有几局，四套参数合起来数。走不到的列出来。
 *
 * 第 1、2、3 条各跑 RUNS 的两倍，其余各跑 RUNS（tests/helpers/play.ts）。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { runShift } from '../src/engine/drive';
import { walkMinutes, walkPath } from '../src/engine/layout';
import { observe, stateOfView } from '../src/engine/observe';
import { PARAMS, type Params } from '../src/engine/params';
import {
  apply,
  cleanMinutes,
  eventKeyOf,
  illegalReasonForView,
  initial,
  legalActions,
  legalActionsForView,
} from '../src/engine/rules';
import { score } from '../src/engine/score';
import type {
  Action,
  EventKey,
  EventPrompt,
  EventRecord,
  LogEntry,
  Minute,
  Outcome,
  Place,
  Policy,
  RoomId,
  RoomProgress,
  ScheduledEvent,
  ShiftEnd,
  State,
  World,
} from '../src/engine/types';
import { novice } from '../src/policies/novice';
import { rulebook } from '../src/policies/rulebook';
import {
  eventKeys,
  eventProblems,
  eventRank,
  eventSourceArb,
  eventWorld,
  rushCandidates,
  towelsIn,
  type EventSource,
} from './helpers/events';
import { hideDifferently } from './helpers/hidden';
import { ODD_PARAMS } from './helpers/params';
import { at, deepFreeze, lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIMEOUT, type Trace } from './helpers/play';

/** fc.sample 的固定种子。 */
const SAMPLE_SEED = 20261215;

/** 三档和 ODD_PARAMS。 */
const PARAM_SETS = {
  standard: PARAMS.standard,
  tight: PARAMS.tight,
  weekend: PARAMS.weekend,
  odd: ODD_PARAMS,
} satisfies Record<string, Params>;
type ParamSet = keyof typeof PARAM_SETS;
const SET_NAMES: readonly ParamSet[] = ['standard', 'tight', 'weekend', 'odd'];

/** 只看 View 的两个幽灵。 */
const POLICIES = { novice, rulebook } satisfies Record<string, Policy>;
type PolicyName = keyof typeof POLICIES;
/** 一局怎么走：随机合法序列，或者先随机走几步、再交给新手或手写规则。 */
type Driver = 'random' | PolicyName;

/** 一局的输入。 */
interface ShiftInput {
  set: ParamSet;
  seed: string;
  source: EventSource;
  picks: number[];
  driver: Driver;
  /** 幽灵从第几步（从 0 数）接手；随机序列不用它。 */
  takeOverAt: number;
}

const shiftArb: fc.Arbitrary<ShiftInput> = fc.record({
  set: fc.constantFrom(...SET_NAMES),
  seed: seedArb,
  source: eventSourceArb,
  picks: picksArb,
  driver: fc.constantFrom<Driver>('random', 'novice', 'rulebook'),
  takeOverAt: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 150 })),
});

/** 前缀的步数和构造第二个世界用的一串数，和 rules、observe 的不泄露性质相同。 */
const prefixArb = fc.nat({ max: 120 });
const noiseArb = fc.array(fc.nat(), { minLength: 1, maxLength: 64 });

function worldOf(input: ShiftInput): World {
  return eventWorld(input.seed, PARAM_SETS[input.set], input.source);
}

/** 按输入走一局，最多 maxSteps 步。 */
function traceOf(input: ShiftInput, maxSteps = Number.POSITIVE_INFINITY): Trace {
  const world = worldOf(input);
  if (input.driver === 'random') return playShift(world, input.picks, maxSteps);
  return playShift(world, input.picks, maxSteps, policyChooser(POLICIES[input.driver], input.takeOverAt));
}

/** 失败信息里用的一局的说明。 */
function labelOf(input: ShiftInput): string {
  return `${input.set} 种子 ${JSON.stringify(input.seed)} ${input.source.kind} ${input.driver}`;
}

/** 键排好序以后的 JSON：两个普通数据的内容相同（不管键的顺序）就相同。 */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : inner,
  );
}

/** 两个普通数据内容相同；不同时交给 expect 报出差别（逐个调 expect 太慢，先用 canonical 比）。 */
function expectSame(actual: unknown, expected: unknown, label: () => string): void {
  if (canonical(actual) !== canonical(expected)) expect(actual, label()).toStrictEqual(expected);
}

function samePlace(a: Place, b: Place): boolean {
  return a.floor === b.floor && a.door === b.door;
}

/** 房间的进度，没有就抛错。 */
function progressIn(state: State, room: RoomId): RoomProgress {
  const found = state.rooms.find((candidate) => candidate.id === room);
  if (found === undefined) throw new Error(`状态里没有房间 ${room}`);
  return found;
}

// ---------------------------------------------------------------------------
// 1. 每一步的不变量
// ---------------------------------------------------------------------------

/** 做完一间房时发生的三种事件：恰好 17:00 做完的房间照常有，时刻可以晚于 17:00（报修以后）。 */
const COMPLETION_TYPES: readonly ScheduledEvent['type'][] = ['maintenance', 'lostProperty', 'impostor'];

/** 第 1 条：一局的每一步。不变量不成立的地方收进一个列表，最后一起比，免得每一步都调 expect。 */
function invariantProblems(trace: Trace): string[] {
  const { world, states, actions } = trace;
  const { params } = world;
  const { hardStop } = params.shift;
  const scheduled = new Set(eventKeys(world));
  const problems: string[] = [];
  const check = (ok: boolean, message: () => string): void => {
    if (!ok) problems.push(message());
  };

  check(actions.length <= hardStop + world.events.length + 1, () => `走了 ${actions.length} 步`);
  check(lastOf(states).ended !== null, () => '班次没有结束');
  states.forEach((state, index) => {
    const where = (): string => `第 ${index} 步（${state.minute} 分钟）`;
    check(state.cart >= 0 && state.cart <= params.cart.capacity, () => `${where()}：布草 ${state.cart}`);
    const logged = state.log.flatMap((entry) => entry.events.map(eventKeyOf));
    check(JSON.stringify(state.fired) === JSON.stringify(logged), () => `${where()}：fired 和日志对不上`);
    check(new Set(state.fired).size === state.fired.length, () => `${where()}：fired 有重复`);
    check(
      state.fired.every((key) => scheduled.has(key)),
      () => `${where()}：fired 里有事件表里没有的标识`,
    );
    const [head] = state.prompts;
    if (head !== undefined) {
      const lastType = state.log.at(-1)?.outcome.type;
      check(lastType === 'cleaned' || lastType === 'responded', () => `${where()}：上一步是 ${String(lastType)}，却有待回应的事件`);
      const expected = state.ended === null ? head.options.map((option): Action => ({ type: 'respond', option: option.id })) : [];
      check(canonical(legalActions(world, state)) === canonical(expected), () => `${where()}：有待回应的事件，合法动作不是它的选项`);
    }
    if (index === 0) return;

    const before = at(states, index - 1);
    const action = at(actions, index - 1);
    const entry = lastOf(state.log);
    if (action.type !== 'respond') {
      check(state.minute >= before.minute + 1, () => `${where()}：${action.type} 不到 1 分钟`);
    }
    for (const [i, record] of entry.events.entries()) {
      const previous = entry.events[i - 1];
      if (previous !== undefined) {
        const ordered = previous.at < record.at || (previous.at === record.at && eventRank(previous.type) < eventRank(record.type));
        check(ordered, () => `${where()}：事件记录没按时刻和事件表的顺序排`);
      }
      if (COMPLETION_TYPES.includes(record.type)) {
        // 做完时的事件：那间房在这一步做完，不晚于 17:00。
        const doneAt = 'room' in record ? progressIn(state, record.room).doneAt : null;
        check(entry.outcome.type === 'cleaned' && doneAt !== null && doneAt <= hardStop, () => `${where()}：${record.type} 不在做完的那一步`);
      } else {
        check(record.at < hardStop, () => `${where()}：${record.type} 发生在 17:00 以后（${record.at}）`);
      }
    }
    const { outcome } = entry;
    if (outcome.type === 'turnedBack' && outcome.reason !== 'showerNoise') {
      check(towelsIn(entry) !== undefined, () => `${where()}：没加送毛巾，却因为 ${outcome.reason} 在门口回头`);
    }
  });
  return problems;
}

// ---------------------------------------------------------------------------
// 2. 参照模型
// ---------------------------------------------------------------------------

/** 参照模型对一步的预测（第 2 条）。 */
interface Prediction {
  records: EventRecord[];
  end: Minute;
  /** 动作以后的位置。 */
  to: Place;
  /** 走路的分钟数，不含加送毛巾停下的分钟数。 */
  walk: Minute;
  /** 打扫、打电话和回应的结果；别的动作的结果不预测（rules 的性质测试查）。 */
  outcome: Outcome | null;
  cart: number;
  prompts: EventPrompt[];
  violation: boolean;
  ended: ShiftEnd | null;
  /** 被打扫的房间和被催的房间这一步以后的进度。 */
  rooms: Map<RoomId, RoomProgress>;
  /** 这一步里看了哪些门位、在哪一分钟：步行途中每到一个门位一次，结束时在所在门位一次。 */
  visits: { place: Place; minute: Minute }[];
}

/** 失物弹出时的样子：登记（贵重的多打一通电话）或者不处理（违规）。 */
function lostPrompt(params: Params, at: Minute, room: RoomId, valuable: boolean): EventPrompt {
  const { minutes, valuableMinutes } = params.events.lostProperty;
  return {
    key: `lostProperty:${room}`,
    type: 'lostProperty',
    at,
    room,
    valuable,
    options: [
      { id: 'register', minutes: valuable ? valuableMinutes : minutes, violation: false, endsShift: false },
      { id: 'ignore', minutes: 0, violation: true, endsShift: false },
    ],
  };
}

/** 冒充者弹出时的样子：拒绝，请对方用自己的房卡；或者帮忙开门（违规，判负）。 */
function impostorPrompt(params: Params, at: Minute, room: RoomId): EventPrompt {
  return {
    key: 'impostor',
    type: 'impostor',
    at,
    room,
    options: [
      { id: 'refuse', minutes: params.events.impostor.minutes, violation: false, endsShift: false },
      { id: 'open', minutes: 0, violation: true, endsShift: true },
    ],
  };
}

/**
 * 参照模型：不调用 rules，照 docs/DESIGN.md 的规则从 before 和 world 推出 action 这一步（第 2 条）。只读 world.params、
 * 世界的真相和掷好的事件。打电话也推：前台催房的那一间先标成已退，电话就不再报它。
 */
function predictStep(world: World, before: State, action: Action): Prediction {
  const { params } = world;
  const ev = params.events;
  const { hardStop } = params.shift;
  const fired = new Set<EventKey>(before.fired);
  const records: EventRecord[] = [];
  const rooms = new Map<RoomId, RoomProgress>();
  const visits: { place: Place; minute: Minute }[] = [];
  const progressOf = (room: RoomId): RoomProgress => rooms.get(room) ?? progressIn(before, room);
  const pending = <T extends ScheduledEvent['type']>(type: T, key: EventKey): Extract<ScheduledEvent, { type: T }> | undefined =>
    fired.has(key)
      ? undefined
      : world.events.find((event): event is Extract<ScheduledEvent, { type: T }> => event.type === type && eventKeyOf(event) === key);
  const fire = (record: EventRecord): void => {
    records.push(record);
    fired.add(eventKeyOf(record));
  };

  let minute = before.minute;
  let place = before.place;
  let walk = 0;
  let cart = before.cart;
  let prompts = before.prompts.slice();
  let violation = before.violation;
  let ended = before.ended;
  let outcome: Outcome | null = null;

  /** 沿 walkPath 走到 target：每到一个门位看一次；到达不早于掷好的时刻、早于 17:00、门位上有房间，就被叫住加送毛巾。 */
  const walkTo = (target: Place): void => {
    let delay = 0;
    for (const step of walkPath(place, target, params)) {
      const arrival = minute + step.offset + delay;
      visits.push({ place: step.place, minute: arrival });
      const towels = pending('extraTowels', 'extraTowels');
      if (towels !== undefined && step.place.door !== 0 && arrival >= towels.at && arrival < hardStop) {
        const given = Math.min(ev.extraTowels.linen, cart);
        cart -= given;
        fire({
          type: 'extraTowels',
          at: arrival,
          place: { floor: step.place.floor, door: step.place.door },
          minutes: ev.extraTowels.minutes,
          linen: given,
        });
        delay += ev.extraTowels.minutes;
      }
    }
    walk += walkMinutes(place, target, params);
    minute += walkMinutes(place, target, params) + delay;
    place = target;
  };

  /** 前台催房：掷好的时刻晚于这一步开始、不晚于 until，那间房到那一刻还没做完就催，顺带标成已退。催过就不再催。 */
  const checkRush = (until: Minute): void => {
    const rush = pending('rushRequest', 'rushRequest');
    // 17:00 以后（含 17:00 整）到点的不催：17:00 以后不再发生事件。
    if (rush === undefined || rush.at <= before.minute || rush.at > until || rush.at >= hardStop) return;
    const { doneAt } = progressOf(rush.room);
    if (doneAt !== null && doneAt <= rush.at) return;
    const deadline = rush.at + ev.rushRequest.minutesAllowed;
    rooms.set(rush.room, { ...progressOf(rush.room), rushDeadline: deadline, flaggedDeparted: true });
    fire({ type: 'rushRequest', at: rush.at, room: rush.room, deadline });
  };

  switch (action.type) {
    case 'service': {
      const truth = world.rooms.find((room) => room.id === action.room);
      if (truth === undefined) throw new Error(`没有房间 ${action.room}`);
      walkTo(truth.place);
      const was = progressOf(truth.id);
      const linen = truth.kind === 'departure' ? params.rooms.departure.linen : params.rooms.stayover.linen;
      let progress = was;
      if (minute + params.knockRefusedMinutes > hardStop) {
        outcome = { type: 'turnedBack', room: truth.id, reason: 'hardStop' };
      } else if (was.workDone === 0 && cart < linen) {
        outcome = { type: 'turnedBack', room: truth.id, reason: 'linenShort' };
      } else if (truth.kind !== 'departure' && minute < truth.availableFrom) {
        const comeBackAt = Math.ceil(truth.availableFrom / params.comeBackRounding) * params.comeBackRounding;
        minute += params.knockRefusedMinutes;
        progress = { ...progress, knownAvailableFrom: comeBackAt };
        outcome = { type: 'knockRefused', room: truth.id, comeBackAt };
      } else if (was.workDone === 0 && pending('showerNoise', `showerNoise:${truth.id}`) !== undefined) {
        const comeBackAt = minute + ev.showerNoise.retryAfter;
        fire({ type: 'showerNoise', at: minute, room: truth.id, comeBackAt });
        minute += ev.showerNoise.minutes;
        progress = { ...progress, knownAvailableFrom: comeBackAt };
        outcome = { type: 'turnedBack', room: truth.id, reason: 'showerNoise' };
      } else {
        if (was.workDone === 0) cart -= linen;
        progress = { ...progress, messRevealed: true };
        const total = cleanMinutes(truth.kind, truth.mess, params);
        const start = minute;
        const returns = pending('guestReturns', `guestReturns:${truth.id}`);
        const returnAt = returns === undefined ? null : start + returns.afterWork - was.workDone;
        if (returns !== undefined && returnAt !== null && returns.afterWork > was.workDone && returns.afterWork < total && returnAt < hardStop) {
          if (returns.outcome === 'continue') {
            fire({ type: 'guestReturns', at: returnAt, room: truth.id, outcome: 'continue', comeBackAt: null });
          } else {
            const comeBackAt = returnAt + ev.guestReturns.comeBackAfter;
            fire({ type: 'guestReturns', at: returnAt, room: truth.id, outcome: 'comeBackLater', comeBackAt });
            minute = returnAt;
            progress = { ...progress, workDone: returns.afterWork, knownAvailableFrom: comeBackAt };
            outcome = { type: 'interrupted', room: truth.id, workDone: returns.afterWork, reason: 'guestReturns' };
          }
        }
        if (outcome === null) {
          const remaining = total - was.workDone;
          if (start + remaining <= hardStop) {
            const doneAt = start + remaining;
            minute = doneAt;
            progress = { ...progress, doneAt, workDone: total };
            outcome = { type: 'cleaned', room: truth.id, minutes: remaining };
            if (pending('maintenance', `maintenance:${truth.id}`) !== undefined) {
              fire({ type: 'maintenance', at: doneAt, room: truth.id, minutes: ev.maintenance.minutes });
              minute += ev.maintenance.minutes;
            }
            const lost = pending('lostProperty', `lostProperty:${truth.id}`);
            if (lost !== undefined) {
              fire({ type: 'lostProperty', at: minute, room: truth.id, valuable: lost.valuable });
              prompts.push(lostPrompt(params, minute, truth.id, lost.valuable));
            }
            const impostor = pending('impostor', 'impostor');
            if (impostor !== undefined && impostor.at <= doneAt) {
              fire({ type: 'impostor', at: minute, room: truth.id });
              prompts.push(impostorPrompt(params, minute, truth.id));
            }
          } else {
            const workDone = was.workDone + (hardStop - start);
            minute = hardStop;
            progress = { ...progress, workDone };
            outcome = { type: 'interrupted', room: truth.id, workDone, reason: 'hardStop' };
          }
        }
      }
      rooms.set(truth.id, progress);
      break;
    }
    case 'restock':
      walkTo(params.layout.servicePoint);
      minute += params.cart.restockMinutes;
      cart = params.cart.capacity;
      break;
    case 'call': {
      // 按挂断的时刻判断，恰好在那一刻发生的也算。前台催房在挂断以前（含挂断那一分钟）到点的先生效，电话不再报那一间。
      const hangUp = minute + params.callMinutes;
      checkRush(hangUp);
      const newlyDeparted = world.rooms
        .filter((room) => room.kind === 'departure' && !progressOf(room.id).flaggedDeparted && room.availableFrom <= hangUp)
        .map((room) => room.id);
      const newlyLifted = world.rooms
        .filter((room) => room.kind === 'dnd' && !progressOf(room.id).dndLiftKnown && room.dndLiftsAt !== null && room.dndLiftsAt <= hangUp)
        .map((room) => room.id);
      minute = hangUp;
      outcome = { type: 'called', newlyDeparted, newlyLifted };
      break;
    }
    case 'break':
      walkTo(params.layout.servicePoint);
      minute += params.shift.breakMinutes;
      break;
    case 'wait':
      minute += action.minutes;
      break;
    case 'finish': {
      const how: ShiftEnd = minute >= hardStop ? 'hardStop' : 'returned';
      walkTo(params.layout.servicePoint);
      minute += params.shift.returnCartMinutes;
      ended = how;
      break;
    }
    case 'respond': {
      const [head, ...rest] = prompts;
      const option = head?.options.find((candidate) => candidate.id === action.option);
      if (head === undefined || option === undefined) throw new Error(`没有待回应的选项 ${action.option}`);
      minute += option.minutes;
      prompts = rest;
      if (option.violation) violation = true;
      if (option.endsShift) ended = 'failed';
      outcome = { type: 'responded', event: head.key, option: option.id };
      break;
    }
  }

  // 动作的收尾：前台催房掷好的时刻落在这一步里（晚于开始、不晚于结束）。打电话的那一步上面已经看过。
  checkRush(minute);
  visits.push({ place, minute });
  records.sort((a, b) => a.at - b.at || eventRank(a.type) - eventRank(b.type));
  return { records, end: minute, to: place, walk, outcome, cart, prompts, violation, ended, rooms, visits };
}

/** 第 2 条：一步的 apply 结果和参照模型的预测逐项对照。 */
function expectStepFollowsRules(world: World, before: State, action: Action, after: State, label: () => string): void {
  const predicted = predictStep(world, before, action);
  const entry = lastOf(after.log);
  expectSame(entry.events, predicted.records, () => `${label()} 的事件记录`);
  expectSame(entry.end, predicted.end, () => `${label()} 的结束时刻`);
  expectSame(
    { start: entry.start, from: entry.from, to: entry.to, walk: entry.walk, minute: after.minute, place: after.place },
    { start: before.minute, from: before.place, to: predicted.to, walk: predicted.walk, minute: predicted.end, place: predicted.to },
    () => `${label()} 的起止时刻、位置和步行分钟（不含加送毛巾停下的）`,
  );
  if (predicted.outcome !== null) expectSame(entry.outcome, predicted.outcome, () => `${label()} 的结果`);
  expectSame(after.cart, predicted.cart, () => `${label()} 以后的布草`);
  expectSame(after.prompts, predicted.prompts, () => `${label()} 以后待回应的事件`);
  expectSame(after.fired, [...before.fired, ...predicted.records.map(eventKeyOf)], () => `${label()} 以后的 fired`);
  expectSame(after.violation, predicted.violation, () => `${label()} 以后的违规`);
  expectSame(after.ended, predicted.ended, () => `${label()} 以后的结束`);

  // 路过和停留：到 visits 里那一分钟已经摘牌、之前不知道、不是这通电话问出来的请勿打扰房，按 world.rooms 的顺序。
  const byCall = entry.outcome.type === 'called' ? entry.outcome.newlyLifted : [];
  const departedByCall = entry.outcome.type === 'called' ? entry.outcome.newlyDeparted : [];
  const noticed = world.rooms
    .filter((room) => {
      const liftsAt = room.dndLiftsAt;
      if (room.kind !== 'dnd' || liftsAt === null || progressIn(before, room.id).dndLiftKnown || byCall.includes(room.id)) return false;
      return predicted.visits.some((visit) => samePlace(visit.place, room.place) && liftsAt <= visit.minute);
    })
    .map((room) => room.id);
  expectSame(entry.noticedLifted, noticed, () => `${label()} 路过和停留看到的摘牌`);

  // 被打扫的房间和被催的房间照预测；别的房间只有电话和路过能改已退标记和已知摘牌。
  for (const room of world.rooms) {
    const now = progressIn(after, room.id);
    const expected = predicted.rooms.get(room.id);
    if (expected !== undefined) {
      expectSame(now, expected, () => `${label()} 以后 ${room.id} 的进度`);
      continue;
    }
    const was = progressIn(before, room.id);
    const flaggedNow = was.flaggedDeparted || departedByCall.includes(room.id);
    const liftedNow = was.dndLiftKnown || byCall.includes(room.id) || entry.noticedLifted.includes(room.id);
    expectSame(now, { ...was, flaggedDeparted: flaggedNow, dndLiftKnown: liftedNow }, () => `${label()} 以后 ${room.id} 的进度`);
  }
}

// ---------------------------------------------------------------------------
// 5、6. 探测动作
// ---------------------------------------------------------------------------

/** 楼层里没有的房号：三档和 ODD_PARAMS 都没有。 */
const NO_SUCH_ROOM = 1499;
/** 两种待回应事件的四个选项，加一个都没有的。 */
const OPTION_IDS = ['register', 'ignore', 'refuse', 'open', 'continue'] as const;

/** 拿来问的一批动作：每间房的打扫、没有的房号、补货、打电话、休息、几种等待、收工、各种回应。 */
function probes(world: World, state: State): Action[] {
  const limit = Math.min(world.params.waitStepMinutes, world.params.shift.hardStop - state.minute);
  return [
    ...world.rooms.map((room): Action => ({ type: 'service', room: room.id })),
    { type: 'service', room: NO_SUCH_ROOM },
    { type: 'restock' },
    { type: 'call' },
    { type: 'break' },
    { type: 'wait', minutes: 0 },
    { type: 'wait', minutes: 1 },
    { type: 'wait', minutes: limit },
    { type: 'wait', minutes: limit + 1 },
    { type: 'finish' },
    ...OPTION_IDS.map((option): Action => ({ type: 'respond', option })),
  ];
}

/** apply 的结果：接受时为 null，抛错时为报错消息。 */
function rejection(world: World, state: State, action: Action): string | null {
  try {
    apply(world, state, action);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

// ---------------------------------------------------------------------------
// 性质
// ---------------------------------------------------------------------------

describe('性质：每一步的不变量', () => {
  it(
    '三档和 ODD_PARAMS，两种带事件的世界，三种走法：每一步都满足第 1 条的不变量',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          expect(invariantProblems(traceOf(input)), labelOf(input)).toEqual([]);
        }),
        { numRuns: RUNS * 2 },
      );
    },
    TIMEOUT,
  );
});

describe('性质：事件按规则发生，数值从 params 读', () => {
  it(
    '每一步的事件记录、结束时刻、结果、布草、待回应的事件、已发生的标识、违规和结束、房间进度、路过看到的摘牌，都和不调用 rules 的参照模型相同',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const { world, states, actions } = traceOf(input);
          actions.forEach((action, index) => {
            const before = at(states, index);
            const label = (): string => `${labelOf(input)} 第 ${index + 1} 步 ${before.minute} 分钟 ${JSON.stringify(action)}`;
            expectStepFollowsRules(world, before, action, at(states, index + 1), label);
          });
        }),
        { numRuns: RUNS * 2 },
      );
    },
    TIMEOUT,
  );
});

/** 把世界里和 event 同一个标识的事件换成它（没有就加上），别的事件不动。 */
function withEvent(world: World, event: ScheduledEvent): World {
  const key = eventKeyOf(event);
  return { ...world, events: [...world.events.filter((other) => eventKeyOf(other) !== key), event] };
}

/** 在 variant 上从开工重放 actions 的前 count 个动作，返回最后的状态。 */
function replayPrefix(variant: World, actions: readonly Action[], count: number): State {
  return actions.slice(0, count).reduce((state, action) => apply(variant, state, action), initial(variant));
}

/** 这一条日志里标识是 key 的事件记录；没有就是 undefined。 */
function recordIn(entry: LogEntry, key: EventKey): EventRecord | undefined {
  return entry.events.find((record) => eventKeyOf(record) === key);
}

/** 随机轨迹里的一步：第几个动作，前后的状态，这一步的日志。 */
interface Step {
  index: number;
  before: State;
  after: State;
  entry: LogEntry;
}

describe('性质：事件的时刻落在边界两侧', () => {
  it(
    '从随机轨迹里挑一步，把一个事件挪到边界两侧、从开工重放到这一步：冒充者按做完的那一刻比（报修的几分钟不算）；催房的时刻正好是做完的那一刻就不催，早一分钟就催；打电话的这一步里催房在挂断那一分钟到点就先生效、电话不再报那一间，晚一分钟到点这一步不催、电话照报；加送毛巾在到达门位的那一分钟被叫住，晚一分钟就不在这个门位；客人回来正好在 17:00 就不回来，早一分钟就回来',
    () => {
      const checked = { impostor: 0, rushRequest: 0, rushDuringCall: 0, extraTowels: 0, guestReturns: 0 };
      fc.assert(
        fc.property(shiftArb, fc.nat(), (input, pick) => {
          const { world, states, actions } = traceOf(input);
          const { params } = world;
          const { hardStop } = params.shift;
          const label = labelOf(input);
          const steps = actions.map(
            (_, index): Step => ({ index, before: at(states, index), after: at(states, index + 1), entry: lastOf(at(states, index + 1).log) }),
          );
          const choose = <T>(list: readonly T[]): T | undefined => list[pick % Math.max(1, list.length)];
          /** 在 variant 上重放到这一步（含），返回这一步的日志和之后的状态。 */
          const replayTo = (variant: World, step: Step): { entry: LogEntry; state: State } => {
            const state = replayPrefix(variant, actions, step.index + 1);
            return { entry: lastOf(state.log), state };
          };

          // 做完一间房的一步：冒充者和催房。有报修的优先，报修的几分钟正是冒充者要分清的。
          const completions = steps.filter(({ entry }) => entry.outcome.type === 'cleaned');
          const repaired = completions.filter(({ entry }) => entry.events.some((record) => record.type === 'maintenance'));
          const completion = choose(repaired.length > 0 ? repaired : completions);
          if (completion !== undefined && completion.entry.outcome.type === 'cleaned') {
            const room = completion.entry.outcome.room;
            const doneAt = progressIn(completion.after, room).doneAt;
            if (doneAt === null) throw new Error(`${label}：${room} 做完了却没有完成时刻`);
            const repair = completion.entry.events.some((record) => record.type === 'maintenance') ? params.events.maintenance.minutes : 0;
            if (!completion.before.fired.includes('impostor')) {
              checked.impostor++;
              const onTime = replayTo(withEvent(world, { type: 'impostor', at: doneAt }), completion);
              expectSame(recordIn(onTime.entry, 'impostor'), { type: 'impostor', at: doneAt + repair, room }, () => `${label}：冒充者在 ${doneAt}`);
              const late = replayTo(withEvent(world, { type: 'impostor', at: doneAt + 1 }), completion);
              expect(late.state.fired, `${label}：冒充者在 ${doneAt + 1}`).not.toContain('impostor');
            }
            const truth = world.rooms.find((candidate) => candidate.id === room);
            const eligible = truth !== undefined && truth.kind === 'departure' && truth.vipDeadline === null && truth.availableFrom <= doneAt - 1;
            if (eligible && !completion.before.fired.includes('rushRequest') && completion.before.minute < doneAt - 1) {
              checked.rushRequest++;
              const exact = replayTo(withEvent(world, { type: 'rushRequest', room, at: doneAt }), completion);
              expect(exact.state.fired, `${label}：催 ${room} 在 ${doneAt}`).not.toContain('rushRequest');
              expect(progressIn(exact.state, room).rushDeadline, `${label}：催 ${room} 在 ${doneAt}`).toBeNull();
              const early = replayTo(withEvent(world, { type: 'rushRequest', room, at: doneAt - 1 }), completion);
              const deadline = doneAt - 1 + params.events.rushRequest.minutesAllowed;
              expectSame(
                recordIn(early.entry, 'rushRequest'),
                { type: 'rushRequest', at: doneAt - 1, room, deadline },
                () => `${label}：催 ${room} 在 ${doneAt - 1}`,
              );
              expect(progressIn(early.state, room).rushDeadline, `${label}：催 ${room} 在 ${doneAt - 1}`).toBe(deadline);
            }
          }

          // 走路的一步：加送毛巾。到达时刻按没有停下算（这以前加送毛巾还没发生，换掉以后这一步里也不会更早发生）。
          const walking = steps.flatMap((step) =>
            step.before.fired.includes('extraTowels') || !['service', 'restock', 'break', 'finish'].includes(step.entry.action.type)
              ? []
              : walkPath(step.before.place, step.entry.to, params)
                  .filter(({ place, offset }) => place.door !== 0 && step.before.minute + offset < hardStop)
                  .map(({ place, offset }) => ({ step, place, arrival: step.before.minute + offset })),
          );
          const door = choose(walking);
          if (door !== undefined) {
            checked.extraTowels++;
            const { step, place, arrival } = door;
            const exact = replayTo(withEvent(world, { type: 'extraTowels', at: arrival }), step);
            const record = recordIn(exact.entry, 'extraTowels');
            expectSame(
              record,
              {
                type: 'extraTowels',
                at: arrival,
                place,
                minutes: params.events.extraTowels.minutes,
                linen: Math.min(params.events.extraTowels.linen, step.before.cart),
              },
              () => `${label}：加送毛巾在 ${arrival}`,
            );
            const late = replayTo(withEvent(world, { type: 'extraTowels', at: arrival + 1 }), step);
            const moved = recordIn(late.entry, 'extraTowels');
            if (moved !== undefined && moved.type === 'extraTowels') {
              expect(samePlace(moved.place, place), `${label}：加送毛巾在 ${arrival + 1}，不该在 ${JSON.stringify(place)} 叫住`).toBe(false);
            }
          }

          // 打电话的一步（挂断在 17:00 以前：17:00 以后不再发生事件）：催一间到挂断时已经退了房、之前没标记的退房房。
          // 挂断那一分钟到点，催房先生效，电话不再报它；晚一分钟到点，这一步不催，电话照报它。
          const callable = steps.flatMap((step) =>
            step.entry.action.type !== 'call' || step.entry.end >= hardStop || step.before.fired.includes('rushRequest')
              ? []
              : rushCandidates(world.rooms, step.entry.end)
                  .filter((room) => !progressIn(step.before, room.id).flaggedDeparted)
                  .map((room) => ({ step, room: room.id })),
          );
          const call = choose(callable);
          if (call !== undefined) {
            checked.rushDuringCall++;
            const { step, room } = call;
            const hangUp = step.entry.end;
            const reported = (entry: LogEntry): boolean => entry.outcome.type === 'called' && entry.outcome.newlyDeparted.includes(room);
            const onTime = replayTo(withEvent(world, { type: 'rushRequest', room, at: hangUp }), step);
            expectSame(
              recordIn(onTime.entry, 'rushRequest'),
              { type: 'rushRequest', at: hangUp, room, deadline: hangUp + params.events.rushRequest.minutesAllowed },
              () => `${label}：挂断时（${hangUp}）催 ${room}`,
            );
            expect(reported(onTime.entry), `${label}：挂断时催 ${room}，电话不该再报它`).toBe(false);
            expect(progressIn(onTime.state, room).flaggedDeparted, `${label}：挂断时催 ${room}`).toBe(true);
            const late = replayTo(withEvent(world, { type: 'rushRequest', room, at: hangUp + 1 }), step);
            expect(late.state.fired, `${label}：挂断以后一分钟催 ${room}`).not.toContain('rushRequest');
            expect(reported(late.entry), `${label}：挂断以后一分钟催 ${room}，电话照报它`).toBe(true);
          }

          // 停在 17:00 的一步：客人回来。
          const truncated = steps.filter(({ entry }) => entry.outcome.type === 'interrupted' && entry.outcome.reason === 'hardStop');
          const stop = choose(truncated);
          if (stop !== undefined && stop.entry.outcome.type === 'interrupted') {
            const { room, workDone } = stop.entry.outcome;
            const truth = world.rooms.find((candidate) => candidate.id === room);
            const key: EventKey = `guestReturns:${room}`;
            const was = progressIn(stop.before, room).workDone;
            if (truth !== undefined && truth.kind !== 'departure' && !stop.before.fired.includes(key) && workDone - 1 > was) {
              checked.guestReturns++;
              const outcome = pick % 2 === 0 ? 'continue' : 'comeBackLater';
              const exact = replayTo(withEvent(world, { type: 'guestReturns', room, afterWork: workDone, outcome }), stop);
              expect(exact.state.fired, `${label}：${room} 第 ${workDone} 分钟回来`).not.toContain(key);
              expectSame(exact.entry.outcome, stop.entry.outcome, () => `${label}：${room} 第 ${workDone} 分钟回来`);
              const early = replayTo(withEvent(world, { type: 'guestReturns', room, afterWork: workDone - 1, outcome: 'comeBackLater' }), stop);
              const comeBackAt = hardStop - 1 + params.events.guestReturns.comeBackAfter;
              expectSame(
                recordIn(early.entry, key),
                { type: 'guestReturns', at: hardStop - 1, room, outcome: 'comeBackLater', comeBackAt },
                () => `${label}：${room} 第 ${workDone - 1} 分钟回来`,
              );
              expectSame(
                early.entry.outcome,
                { type: 'interrupted', room, workDone: workDone - 1, reason: 'guestReturns' },
                () => `${label}：${room} 停下`,
              );
            }
          }
        }),
        { numRuns: RUNS * 2 },
      );
      // 自检：四种边界都查到过。
      expect(Object.values(checked).every((count) => count > 0), JSON.stringify(checked)).toBe(true);
    },
    TIMEOUT,
  );
});

describe('性质：stateOfView', () => {
  it(
    '每个可达的状态：stateOfView(observe(world, s), world.params) 和 s 完全相同，JSON 也相同；在还原出来的状态上执行下一步，结果也相同',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const { world, states, actions } = traceOf(input);
          states.forEach((state, index) => {
            const label = (): string => `${labelOf(input)} 第 ${index} 步`;
            const view = deepFreeze(observe(world, state));
            const restored = stateOfView(view, world.params);
            // 待回应事件的数组和已发生事件的标识数组，observe 和 stateOfView 都各复制一份（observe.ts 开头第 4、8 条）。
            const copied = [
              [view.prompts, state.prompts],
              [view.fired, state.fired],
              [restored.prompts, view.prompts],
              [restored.fired, view.fired],
            ].every(([a, b]) => a !== b);
            if (!copied) throw new Error(`${label()}：待回应事件或已发生事件的标识的数组没有复制`);
            if (JSON.stringify(restored) !== JSON.stringify(state)) {
              expect(restored, label()).toStrictEqual(state);
              expect(JSON.stringify(restored), label()).toBe(JSON.stringify(state));
            }
            const action = actions[index];
            if (action === undefined) return;
            const replayed = apply(world, restored, action);
            if (JSON.stringify(replayed) !== JSON.stringify(at(states, index + 1))) {
              expect(replayed, `${label()} 的下一步`).toStrictEqual(at(states, index + 1));
            }
          });
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('性质：按 View 判定', () => {
  it(
    '每个可达的状态：按 View 判定的合法动作和 legalActions 相同；探测动作的原因为 null 当且仅当 apply 接受；有待回应的事件时别的动作是 mustRespond，没有的选项是 noSuchOption',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const { world, states } = traceOf(input);
          for (const [index, state] of states.entries()) {
            const label = (): string => `${labelOf(input)} 第 ${index} 步 ${state.minute} 分钟`;
            const view = deepFreeze(observe(world, state));
            expectSame(legalActionsForView(view, world.params), legalActions(world, state), () => `${label()} 的合法动作`);
            const [head] = state.prompts;
            for (const action of probes(world, state)) {
              const reason = illegalReasonForView(view, world.params, action);
              const message = rejection(world, state, action);
              if ((reason === null) !== (message === null)) {
                throw new Error(`${label()} ${JSON.stringify(action)}：原因 ${JSON.stringify(reason)}，apply ${message ?? '接受了'}`);
              }
              if (head === undefined || state.ended !== null) continue;
              const expected =
                action.type !== 'respond'
                  ? { code: 'mustRespond' }
                  : head.options.some((option) => option.id === action.option)
                    ? null
                    : { code: 'noSuchOption', option: action.option };
              expectSame(reason, expected, () => `${label()} ${JSON.stringify(action)} 的原因`);
            }
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('性质：不泄露', () => {
  it(
    '只改玩家还不知道的隐藏信息和还没发生的事件、种子也不同的第二个世界：事件表合法；同一前缀每一步的状态、View、合法动作、探测动作的原因都相同，最后的报错文字也相同',
    () => {
      fc.assert(
        fc.property(shiftArb, prefixArb, noiseArb, (input, prefixLength, noise) => {
          const { world, states, actions } = traceOf(input, prefixLength);
          const other = hideDifferently(world, lastOf(states), noise);
          expect(other.seed).not.toBe(world.seed);
          expect(eventProblems(other), labelOf(input)).toEqual([]);
          let replayed = initial(other);
          states.forEach((state, index) => {
            const label = (): string => `${labelOf(input)} 第 ${index} 步 ${state.minute} 分钟`;
            if (index > 0) replayed = apply(other, replayed, at(actions, index - 1));
            if (JSON.stringify(replayed) !== JSON.stringify(state)) expect(replayed, label()).toStrictEqual(state);
            const view = observe(world, state);
            const otherView = observe(other, replayed);
            if (JSON.stringify(otherView) !== JSON.stringify(view)) expect(otherView, label()).toStrictEqual(view);
            expectSame(legalActions(other, replayed), legalActions(world, state), () => `${label()} 的合法动作`);
            expectSame(
              legalActionsForView(otherView, other.params),
              legalActionsForView(view, world.params),
              () => `${label()} 按 View 判定的合法动作`,
            );
            for (const action of probes(world, state)) {
              expectSame(
                illegalReasonForView(otherView, other.params, action),
                illegalReasonForView(view, world.params, action),
                () => `${label()} ${JSON.stringify(action)} 的原因`,
              );
            }
          });
          const end = lastOf(states);
          for (const action of probes(world, end)) {
            expect(rejection(other, replayed, action), `${labelOf(input)} 最后 ${JSON.stringify(action)}`).toBe(rejection(world, end, action));
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

/** 回应时选的是按规矩的选项（既不违规也不判负）；别的动作都算。 */
function proper(action: Action, state: State): boolean {
  if (action.type !== 'respond') return true;
  const option = state.prompts[0]?.options.find((candidate) => candidate.id === action.option);
  return option !== undefined && !option.violation && !option.endsShift;
}

describe('性质：幽灵在带事件的世界里', () => {
  it.each(Object.keys(POLICIES) as PolicyName[])(
    '%s：从开工做起以 returned 或 hardStop 结束、不违规、score 算得出来；从随机走到的局面接手不添违规、不判负；动作按 View 判定都合法，回应都按规矩；同一个 View 同一个动作；在第二个世界上重跑，每一步都相同',
    (name) => {
      const policy = POLICIES[name];
      const ghost = { kind: 'view', policy } as const;
      fc.assert(
        fc.property(shiftArb, noiseArb, (input, noise) => {
          const world = worldOf(input);
          const label = labelOf(input);

          // 从开工做起。
          const whole = runShift(world, ghost);
          expect(['returned', 'hardStop'], label).toContain(whole.final.ended);
          expect(whole.final.violation, label).toBe(false);
          expect(Number.isFinite(score(world, whole.final).equivalentFinish), label).toBe(true);

          // 从随机走到的局面接手（随机的那几步可能已经违规，甚至已经判负）。
          const start = lastOf(playShift(world, input.picks, input.takeOverAt).states);
          const run = runShift(world, ghost, start);
          if (start.ended === null) {
            expect(run.final.ended, label).not.toBe('failed');
            expect(run.final.violation, label).toBe(start.violation);
          }

          for (const { states, actions } of [whole, run]) {
            actions.forEach((action, index) => {
              const state = at(states, index);
              if (!proper(action, state)) throw new Error(`${label} ${state.minute} 分钟：没按规矩回应 ${JSON.stringify(action)}`);
              const view = deepFreeze(observe(world, state));
              const reason = illegalReasonForView(view, world.params, action);
              if (reason !== null) throw new Error(`${label} ${state.minute} 分钟：${JSON.stringify(action)} 不合法 ${JSON.stringify(reason)}`);
              expectSame(policy(view, world.params), action, () => `${label} ${state.minute} 分钟：同一个 View 调两次`);
              expectSame(policy(deepFreeze(observe(world, state)), world.params), action, () => `${label} ${state.minute} 分钟：再 observe 一次`);
            });
          }

          // 行为不泄露：世界 B 只差 A 这一局走完时还不知道的隐藏信息和还没发生的事件。
          const other = hideDifferently(world, run.final, noise);
          const again = runShift(other, ghost, lastOf(playShift(other, input.picks, input.takeOverAt).states));
          expectSame(again.actions, run.actions, () => `${label}：世界 B 上的动作`);
          expectSame(again.states, run.states, () => `${label}：世界 B 上的状态`);
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

// ---------------------------------------------------------------------------
// 8. 自检
// ---------------------------------------------------------------------------

/** 一局走到的局面：名字，以及这一局有没有走到。 */
type Milestone = [string, (trace: Trace) => boolean];

/** 一局的完整日志。 */
function logOf(trace: Trace): readonly LogEntry[] {
  return lastOf(trace.states).log;
}

/** 这一局发生过这样的事件记录。 */
function firedSome(trace: Trace, test: (record: EventRecord) => boolean): boolean {
  return logOf(trace).some((entry) => entry.events.some(test));
}

const MILESTONES: Milestone[] = [
  ...(['showerNoise', 'rushRequest', 'maintenance', 'impostor'] as const).map(
    (type): Milestone => [`发生了 ${type}`, (trace) => firedSome(trace, (record) => record.type === type)],
  ),
  ['客人回来说请继续', (trace) => firedSome(trace, (record) => record.type === 'guestReturns' && record.outcome === 'continue')],
  ['客人回来说请稍后再来', (trace) => firedSome(trace, (record) => record.type === 'guestReturns' && record.outcome === 'comeBackLater')],
  ['捡到贵重失物', (trace) => firedSome(trace, (record) => record.type === 'lostProperty' && record.valuable)],
  ['捡到不贵重的失物', (trace) => firedSome(trace, (record) => record.type === 'lostProperty' && !record.valuable)],
  ['加送毛巾', (trace) => firedSome(trace, (record) => record.type === 'extraTowels')],
  [
    '车里布草不够时加送毛巾',
    (trace) => firedSome(trace, (record) => record.type === 'extraTowels' && record.linen < trace.world.params.events.extraTowels.linen),
  ],
  ...(['showerNoise', 'linenShort', 'hardStop'] as const).map(
    (reason): Milestone => [
      `在门口回头：${reason}`,
      (trace) => logOf(trace).some((entry) => entry.outcome.type === 'turnedBack' && entry.outcome.reason === reason),
    ],
  ),
  ['同时排着两个待回应的事件', (trace) => trace.states.some((state) => state.prompts.length >= 2)],
  ...OPTION_IDS.filter((option) => option !== 'continue').map(
    (option): Milestone => [
      `回应选了 ${option}`,
      (trace) => logOf(trace).some((entry) => entry.outcome.type === 'responded' && entry.outcome.option === option),
    ],
  ),
  ["以 'failed' 结束（判负）", (trace) => lastOf(trace.states).ended === 'failed'],
  [
    '到点时那间已经做完的催房（不催）',
    (trace) => {
      const final = lastOf(trace.states);
      const rush = trace.world.events.find((event) => event.type === 'rushRequest');
      if (rush === undefined || rush.type !== 'rushRequest' || final.fired.includes('rushRequest')) return false;
      const { doneAt } = progressIn(final, rush.room);
      return rush.at <= final.minute && doneAt !== null && doneAt <= rush.at;
    },
  ],
  [
    '恰好 17:00 做完的房间上有做完时的事件',
    (trace) =>
      logOf(trace).some(
        (entry) =>
          entry.outcome.type === 'cleaned' &&
          entry.events.some((record) => COMPLETION_TYPES.includes(record.type) && 'room' in record) &&
          progressIn(lastOf(trace.states), entry.outcome.room).doneAt === trace.world.params.shift.hardStop,
      ),
  ],
  ['一步里发生了两个以上的事件', (trace) => logOf(trace).some((entry) => entry.events.length >= 2)],
];

/**
 * 每套参数只有几局走到的局面（2026-12-15 量的这批样本：来不及敲门而回头每套 3 到 5 局，恰好 17:00 做完的房间上的事件
 * 每套 1 到 4 局），按参数分开数，规则稍一改动就可能某一套数到 0，所以四套合起来数。
 */
const RARE: readonly string[] = ['在门口回头：hardStop', '恰好 17:00 做完的房间上有做完时的事件'];

describe('自检：样本走到的局面', () => {
  it('三档和 ODD_PARAMS 各自的样本里（三种走法、两种世界混在一起），每种局面都至少有一局走到；少见的两种四套参数合起来数', () => {
    const counts = new Map<string, number>();
    const bump = (key: string): void => {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    };
    const samples = fc.sample(shiftArb, { numRuns: 1200, seed: SAMPLE_SEED });
    for (const input of samples) {
      const trace = traceOf(input);
      for (const [name, reached] of MILESTONES) {
        if (!reached(trace)) continue;
        bump(RARE.includes(name) ? `合起来：${name}` : `${input.set}：${name}`);
      }
    }
    const expected = MILESTONES.flatMap(([name]) =>
      RARE.includes(name) ? [`合起来：${name}`] : SET_NAMES.map((set) => `${set}：${name}`),
    );
    const missing = expected.filter((key) => (counts.get(key) ?? 0) === 0);
    expect(missing, JSON.stringify(Object.fromEntries(counts))).toEqual([]);
  });
});
