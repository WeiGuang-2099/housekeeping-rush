/**
 * 带事件的世界，以及读事件用的小工具。事件的性质测试（tests/events.property.test.ts）、掷事件的测试
 * （tests/generate-events.test.ts）、hideDifferently（tests/helpers/hidden.ts）和它的自检（tests/helpers.test.ts）共用。
 *
 * 1. 两种带事件的世界。generate 自己就掷事件（src/engine/generate.ts 开头第 6 条）；这里另有两种：
 *    - generateWithEvents：照真实的概率，用 generateEvents 掷这个种子的事件，和 generate 给的相同（generate 掷事件以前
 *      写的测试用它，留着不改）。平均每班三四个，几种事件一起来的局面少。
 *    - scatterEvents：密的，每间房、每班的事件都以高得多的概率撒上（见 SCATTER），加送毛巾和冒充者的时刻有不少落在
 *      17:00 前的最后半小时或者正好 17:00，好走到"加送毛巾以后来不及敲门""恰好 17:00 做完"这些少见的局面。
 *    eventWorld 按 EventSource 二选一，eventSourceArb 是它的 fast-check 生成器，两种各占一半。
 *    另有 denseEvents：一套参数，只把七种事件的概率换成 SCATTER 的，时段不变。照它掷出来的事件也密，时刻却都在公开的时段里，
 *    采样（src/policies/sampling.ts）的测试用它：撒的时刻可能在时段以外，采样抽不出来。
 *
 * 2. 撒的事件和掷的一样合法（eventProblems 检查，见 types.ts 里 ScheduledEvent 的注释）：同一个标识至多一个；淋浴声和
 *    客人回来只在续住房和请勿打扰房，客人回来的那一分钟在 0 和打扫总时长之间（不含两端）；失物只在退房房；催房的房间是
 *    退房房、不是贵宾房、退房时刻不晚于催的时刻。撒的催房时刻在 [1, 17:00) 里：17:00 以后不再发生事件，掷的时段
 *    也在 17:00 以前（tests/params.test.ts 检查三档）。
 *
 * 3. 读日志：一步里加送毛巾停下的分钟数，步行途中到达每个门位的时刻（加送毛巾停下的门位以后都往后挪），以及打扫这一步
 *    到门口的时刻。和 src/engine/recall.ts 的推法一样，这里另写一份，不调用引擎里的。
 */

import fc from 'fast-check';
import { generate, generateEvents } from '../../src/engine/generate';
import { walkPath } from '../../src/engine/layout';
import type { Params } from '../../src/engine/params';
import { createRng, type Rng } from '../../src/engine/rng';
import { cleanMinutes, eventKeyOf } from '../../src/engine/rules';
import type {
  DescriptionEntry,
  EventKey,
  EventRecord,
  LogEntry,
  Minute,
  Place,
  RoomTruth,
  ScheduledEvent,
  World,
} from '../../src/engine/types';

/** 七种事件，按 docs/DESIGN.md 事件表里的顺序：同一分钟里的几个事件按它排（rules.ts 的 EVENT_ORDER）。 */
export const EVENT_TYPES = [
  'showerNoise',
  'guestReturns',
  'rushRequest',
  'extraTowels',
  'maintenance',
  'lostProperty',
  'impostor',
] as const satisfies readonly ScheduledEvent['type'][];

/** 一种事件在 EVENT_TYPES 里排第几。 */
export function eventRank(type: ScheduledEvent['type']): number {
  return EVENT_TYPES.indexOf(type);
}

/** generate 生成的世界，加上 generateEvents 照真实的概率掷的事件：和 generate 给的相同（见文件开头第 1 条）。 */
export function generateWithEvents(seed: string, params: Params, descriptions?: readonly DescriptionEntry[]): World {
  const world = generate(seed, params, descriptions);
  return { ...world, events: generateEvents(seed, params, world.rooms) };
}

/**
 * generate 生成的世界，拿掉事件。规则、计分、observe、新手、手写规则、驱动函数和千里眼老手的老测试是照没有事件的世界
 * 写的（随机序列碰上要回应的事件、判负的班次没有成绩、对照用的参照模型不回应），用它造世界；带事件的世界由
 * tests/events.property.test.ts 等管着。generate 掷不掷事件，它给的都是同一个世界。
 */
export function generateWithoutEvents(seed: string, params: Params, descriptions?: readonly DescriptionEntry[]): World {
  return { ...generate(seed, params, descriptions), events: [] };
}

/**
 * 撒事件的概率：每间续住房和请勿打扰房的淋浴声、客人回来，每间房的维修，每间退房房的失物，每班的催房、加送毛巾、冒充者。
 * 都比三档的高得多（三档是 0.05、0.05、0.05、0.15、0.7、0.5、1/3）。
 */
export const SCATTER = {
  showerNoise: 0.4,
  guestReturns: 0.4,
  maintenance: 0.35,
  lostProperty: 0.5,
  rushRequest: 0.85,
  extraTowels: 0.85,
  impostor: 0.75,
} as const;

/** 只把七种事件的概率换成 SCATTER 的一套参数，时段、分钟数和别的都不变（文件开头第 1 条）。 */
export function denseEvents(params: Params): Params {
  const { events } = params;
  return {
    ...params,
    events: {
      showerNoise: { ...events.showerNoise, chancePerStayover: SCATTER.showerNoise },
      guestReturns: { ...events.guestReturns, chancePerStayover: SCATTER.guestReturns },
      rushRequest: { ...events.rushRequest, chancePerShift: SCATTER.rushRequest },
      extraTowels: { ...events.extraTowels, chancePerShift: SCATTER.extraTowels },
      maintenance: { ...events.maintenance, chancePerRoom: SCATTER.maintenance },
      lostProperty: { ...events.lostProperty, chancePerDeparture: SCATTER.lostProperty },
      impostor: { ...events.impostor, chancePerShift: SCATTER.impostor },
    },
  };
}

/** 17:00 前的最后这么多分钟，加送毛巾和冒充者的时刻有四成落在这里面。 */
const LATE_SPAN = 25;

/**
 * 加送毛巾和冒充者的时刻：四成五在 [0, 17:00) 里等概率，四成在 17:00 前的最后 LATE_SPAN 分钟里，一成五正好是 17:00
 * （加送毛巾永远不发生；冒充者只在恰好 17:00 做完一间房时发生）。
 */
function scatteredMoment(rng: Rng, hardStop: Minute): Minute {
  const roll = rng.next();
  if (roll < 0.45) return rng.int(0, hardStop - 1);
  if (roll < 0.85) return rng.int(Math.max(0, hardStop - LATE_SPAN), hardStop - 1);
  return hardStop;
}

/** 到 at 时能被催的房间：退房房，不是贵宾房，退房时刻不晚于 at。 */
export function rushCandidates(rooms: readonly RoomTruth[], at: Minute): RoomTruth[] {
  return rooms.filter((room) => room.kind === 'departure' && room.vipDeadline === null && room.availableFrom <= at);
}

/**
 * 给 world 撒一班密的事件，规则见文件开头第 1、2 条，撒法由 noise 决定（同一个 noise 撒出同样的事件）。
 * 用引擎的 createRng 只是为了把 noise 搅匀；它和 generate 用的随机流名字不同，撒出来的和掷出来的没有关系。
 */
export function scatterEvents(world: World, noise: readonly number[]): ScheduledEvent[] {
  const rng = createRng(`scatter:${noise.join(',')}`);
  const { params } = world;
  const { hardStop } = params.shift;
  const events: ScheduledEvent[] = [];
  for (const room of world.rooms) {
    if (room.kind !== 'departure') {
      if (rng.chance(SCATTER.showerNoise)) events.push({ type: 'showerNoise', room: room.id });
      const total = cleanMinutes(room.kind, room.mess, params);
      if (total >= 2 && rng.chance(SCATTER.guestReturns)) {
        const afterWork = rng.int(1, total - 1);
        events.push({ type: 'guestReturns', room: room.id, afterWork, outcome: rng.chance(0.5) ? 'continue' : 'comeBackLater' });
      }
    }
    if (rng.chance(SCATTER.maintenance)) events.push({ type: 'maintenance', room: room.id });
    if (room.kind === 'departure' && rng.chance(SCATTER.lostProperty)) {
      events.push({ type: 'lostProperty', room: room.id, valuable: rng.chance(0.5) });
    }
  }
  if (rng.chance(SCATTER.rushRequest)) {
    const at = rng.int(1, hardStop - 1);
    const candidates = rushCandidates(world.rooms, at);
    if (candidates.length > 0) events.push({ type: 'rushRequest', room: rng.pick(candidates).id, at });
  }
  if (rng.chance(SCATTER.extraTowels)) events.push({ type: 'extraTowels', at: scatteredMoment(rng, hardStop) });
  if (rng.chance(SCATTER.impostor)) events.push({ type: 'impostor', at: scatteredMoment(rng, hardStop) });
  return events;
}

/** 带事件的世界怎么造：照真实的概率掷（generated），或者按 noise 撒密的（scattered）。 */
export type EventSource = { readonly kind: 'generated' } | { readonly kind: 'scattered'; readonly noise: readonly number[] };

/** EventSource 的生成器：两种各占一半。 */
export const eventSourceArb: fc.Arbitrary<EventSource> = fc.oneof(
  fc.constant<EventSource>({ kind: 'generated' }),
  fc.array(fc.nat(), { minLength: 1, maxLength: 4 }).map((noise): EventSource => ({ kind: 'scattered', noise })),
);

/** 按 source 造一个带事件的世界（文件开头第 1 条）。 */
export function eventWorld(seed: string, params: Params, source: EventSource, descriptions?: readonly DescriptionEntry[]): World {
  if (source.kind === 'generated') return generateWithEvents(seed, params, descriptions);
  const world = generate(seed, params, descriptions);
  return { ...world, events: scatterEvents(world, source.noise) };
}

/** 世界里掷好的事件的标识，按事件表的顺序。 */
export function eventKeys(world: World): EventKey[] {
  return world.events.map(eventKeyOf);
}

/**
 * 事件表不合法的地方（types.ts 里 ScheduledEvent 的注释），一条一句；合法时为空。只查注释里写的约束，不查掷的时段
 * （时段是 generateEvents 的事，tests/generate-events.test.ts 另查）。时刻和分钟数要是整数。
 */
export function eventProblems(world: World): string[] {
  const problems: string[] = [];
  const keys = eventKeys(world);
  const seen = new Set<EventKey>();
  for (const key of keys) {
    if (seen.has(key)) problems.push(`标识 ${key} 不止一个`);
    seen.add(key);
  }
  const roomOf = (id: number): RoomTruth | undefined => world.rooms.find((room) => room.id === id);
  for (const event of world.events) {
    const label = JSON.stringify(event);
    switch (event.type) {
      case 'showerNoise':
      case 'guestReturns': {
        const room = roomOf(event.room);
        if (room === undefined || room.kind === 'departure') {
          problems.push(`${label}：不在续住房或请勿打扰房`);
          break;
        }
        if (event.type === 'guestReturns') {
          const total = cleanMinutes(room.kind, room.mess, world.params);
          if (!Number.isInteger(event.afterWork) || event.afterWork <= 0 || event.afterWork >= total) {
            problems.push(`${label}：afterWork 不在 0 和打扫总时长 ${total} 之间`);
          }
        }
        break;
      }
      case 'maintenance':
        if (roomOf(event.room) === undefined) problems.push(`${label}：没有这间房`);
        break;
      case 'lostProperty':
        if (roomOf(event.room)?.kind !== 'departure') problems.push(`${label}：不在退房房`);
        break;
      case 'rushRequest': {
        const room = roomOf(event.room);
        if (!Number.isInteger(event.at)) problems.push(`${label}：时刻不是整数`);
        if (room === undefined || !rushCandidates([room], event.at).includes(room)) {
          problems.push(`${label}：不是到催的时刻已经退了房、不是贵宾房的退房房`);
        }
        break;
      }
      case 'extraTowels':
      case 'impostor':
        if (!Number.isInteger(event.at)) problems.push(`${label}：时刻不是整数`);
        break;
    }
  }
  return problems;
}

/** 这一步里加送毛巾的记录；没有就是 undefined。 */
export function towelsIn(entry: LogEntry): Extract<EventRecord, { type: 'extraTowels' }> | undefined {
  return entry.events.find((record): record is Extract<EventRecord, { type: 'extraTowels' }> => record.type === 'extraTowels');
}

/** 走路的动作：打扫、补货、休息、收工。打电话、等待和回应原地不动。 */
export function walks(entry: LogEntry): boolean {
  const { type } = entry.action;
  return type === 'service' || type === 'restock' || type === 'break' || type === 'finish';
}

/** 步行途中到达的一个门位。 */
export interface Arrival {
  place: Place;
  minute: Minute;
}

/**
 * 一条日志步行途中到达每个门位的时刻（含起点和终点）：entry.start 出发，每个门位在出发加它的 offset 到达，加送毛巾停下的
 * 门位以后的门位都往后挪停下的分钟数（停下的那个门位本身不挪：先到达，再被叫住）。不走路的动作没有。
 */
export function walkArrivals(entry: LogEntry, params: Params): Arrival[] {
  if (!walks(entry)) return [];
  const towels = towelsIn(entry);
  let delay = 0;
  return walkPath(entry.from, entry.to, params).map((step): Arrival => {
    const arrival = { place: step.place, minute: entry.start + step.offset + delay };
    if (towels !== undefined && towels.place.floor === step.place.floor && towels.place.door === step.place.door) {
      delay += towels.minutes;
    }
    return arrival;
  });
}

/** 打扫这一步到门口的时刻（敲门、听到淋浴声、开门都在这一刻）：出发加步行，再加途中加送毛巾停下的分钟数。 */
export function doorTime(entry: LogEntry): Minute {
  return entry.start + entry.walk + (towelsIn(entry)?.minutes ?? 0);
}
