/**
 * 掷事件（src/engine/generate.ts 的 generateEvents，文件开头第 6 条）的测试。generate 掷完房间以后调用它；这里多半直接调，
 * 房间是 generate 掷好的。
 *
 * 1. 确定：同一个种子、同一份 params 和房间，掷出来的完全相同；深度冻结的 params 和房间也能用，不修改它们。
 * 2. 和描述目录无关：带不带描述目录生成的房间，掷出来的事件相同（描述只改 descriptionId）。
 * 3. 合法：三档和 ODD_PARAMS 各 3000 个固定种子，事件表合法（tests/helpers/events.ts 的 eventProblems：同一个标识至多一个，
 *    淋浴声和客人回来只在续住房和请勿打扰房，客人回来的那一分钟在 0 和打扫总时长之间，失物只在退房房，催的是到那时已经
 *    退了房、不是贵宾房的退房房）；催房、加送毛巾、冒充者的时刻是 params 时段里的整数分钟；列表的顺序是房间的顺序
 *    （每间按淋浴声、客人回来、维修、失物），最后是催房、加送毛巾、冒充者。
 * 4. 子随机流：改一种事件的概率、时段，或者说什么、贵不贵重的比例，别的事件一个不变，房间也不变；这一种的概率调高时，
 *    原来有的原样还在（时刻、第几分钟、说什么、贵不贵重、催哪间都不变），调成 0 时一个都没有。
 * 5. 统计（写法和容差同 tests/generate.test.ts：四个标准差）：每种事件的概率；客人回来说请继续的比例、失物贵重的比例；
 *    客人回来的那一分钟在 1 到总时长减 1 里等概率；时刻在时段里等概率；催房的房间在候选里等概率。
 *    催房要有候选才催：到时段开头就有候选的班次（几乎全部），催房的比例就是 chancePerShift，时刻在时段里等概率；
 *    到时段末尾还没有候选的班次一定不催。同一间房的几种事件、不同房间的同一种事件、每班的几种事件互相独立：两两同时有的
 *    比例接近两者概率的乘积（两种事件错用了同一个子随机流时，各自的比例照样对，第 4 条也查不出，只是总一起有）。
 * 6. 边角：打扫总时长不到 2 分钟的房间没有客人回来；退房房都是贵宾房时一间候选都没有，不催；概率为 0 一个都不掷，
 *    为 1 每个能掷的都掷。
 * 7. generate 掷的事件就是 generateEvents 给它掷好的房间掷的，带不带描述目录都一样。
 * 8. ODD_PARAMS 里 generateEvents 读的概率和时段都和三档不同（numbersUsedByGenerateEvents），第 3 条在它下面查时段。
 */

import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  generate,
  generateEvents,
  PARAMS,
  type DepartureClue,
  type DescriptionEntry,
  type MessLevel,
  type Minute,
  type Params,
  type RoomTruth,
  type ScheduledEvent,
  type StayClue,
  type World,
} from '../src/engine';
import { cleanMinutes } from '../src/engine/rules';
import { eventProblems, generateWithEvents, rushCandidates } from './helpers/events';
import { numbersUsedByGenerateEvents, ODD_PARAMS } from './helpers/params';
import { deepFreeze, RUNS, seedArb, TIERS } from './helpers/play';

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

const MESS_LEVELS: readonly MessLevel[] = ['tidy', 'normal', 'disaster'];
const DEPARTURE_CLUES: readonly DepartureClue[] = ['oneNight', 'threeNightsPlus', 'partyOrFamily'];
const STAY_CLUES: readonly StayClue[] = ['business', 'tourist', 'family', 'longStay'];

/** 每种房型、线索、脏乱各一条的描述目录。 */
const CATALOG: readonly DescriptionEntry[] = MESS_LEVELS.flatMap((mess) => [
  ...DEPARTURE_CLUES.map((clue): DescriptionEntry => ({ id: `departure.${clue}.${mess}`, kind: 'departure', clue, mess })),
  ...STAY_CLUES.map((clue): DescriptionEntry => ({ id: `stayover.${clue}.${mess}`, kind: 'stayover', clue, mess })),
]);

const seeds = (prefix: string, count: number): string[] => Array.from({ length: count }, (_, i) => `${prefix}-${i}`);

/** 统计和合法性用的种子数。 */
const SEEDS = 3000;

/** 一班的一种事件。 */
type EventOf<T extends ScheduledEvent['type']> = Extract<ScheduledEvent, { type: T }>;

function eventsOfType<T extends ScheduledEvent['type']>(events: readonly ScheduledEvent[], type: T): EventOf<T>[] {
  return events.filter((event): event is EventOf<T> => event.type === type);
}

/** 时间窗 [from, to) 左闭右开，和 generate 的约定一致。 */
const within = (minute: Minute, from: Minute, to: Minute): boolean => Number.isInteger(minute) && from <= minute && minute < to;

/** 一间房内按这个顺序掷；每班至多一个的三种在全部房间以后，按这个顺序。 */
const ROOM_EVENTS = ['showerNoise', 'guestReturns', 'maintenance', 'lostProperty'] as const;
const SHIFT_EVENTS = ['rushRequest', 'extraTowels', 'impostor'] as const;

/** 事件在掷出来的列表里该排第几（越小越前）。 */
function positionOf(event: ScheduledEvent, rooms: readonly RoomTruth[]): number {
  switch (event.type) {
    case 'showerNoise':
    case 'guestReturns':
    case 'maintenance':
    case 'lostProperty':
      return rooms.findIndex((room) => room.id === event.room) * ROOM_EVENTS.length + ROOM_EVENTS.indexOf(event.type);
    case 'rushRequest':
    case 'extraTowels':
    case 'impostor':
      return rooms.length * ROOM_EVENTS.length + SHIFT_EVENTS.indexOf(event.type);
  }
}

describe.each(PARAM_SETS)('generateEvents：%s', (_name, params) => {
  it('性质：同一个种子、同一份 params 和房间，掷出来的完全相同；深度冻结的 params 和房间也能用，入参不变', () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const rooms = generate(seed, params).rooms;
        const events = generateEvents(seed, params, rooms);
        expect(generateEvents(seed, params, rooms)).toStrictEqual(events);
        const frozenParams = deepFreeze(structuredClone(params));
        const frozenRooms = deepFreeze(structuredClone(rooms));
        expect(generateEvents(seed, frozenParams, frozenRooms)).toStrictEqual(events);
        expect(frozenRooms).toStrictEqual(rooms);
        expect(frozenParams).toStrictEqual(params);
      }),
      { numRuns: RUNS },
    );
  });

  it('性质：和描述目录无关：带描述目录生成的房间掷出来的事件，和不带时相同', () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const plain = generateWithEvents(seed, params);
        const described = generateWithEvents(seed, params, CATALOG);
        // 自检：目录确实给房间挑了描述。
        expect(described.rooms.every((room) => room.descriptionId !== null)).toBe(true);
        expect(described.events).toStrictEqual(plain.events);
      }),
      { numRuns: RUNS },
    );
  });

  it('性质：generate 掷的事件就是 generateEvents 给它掷好的房间掷的，带不带描述目录都一样', () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const plain = generate(seed, params);
        expect(plain.events).toStrictEqual(generateEvents(seed, params, plain.rooms));
        expect(generate(seed, params, CATALOG).events).toStrictEqual(plain.events);
      }),
      { numRuns: RUNS },
    );
  });

  describe(`${SEEDS} 个固定种子`, () => {
    let worlds: World[] = [];
    // 放在 beforeAll 里生成：generate 抛错时报在这组测试上，而不是让整个文件收集失败。
    beforeAll(() => {
      worlds = seeds(`events-${params.tier}-${params.shift.hardStop}`, SEEDS).map((seed) => generateWithEvents(seed, params));
    });

    it('事件表合法，时刻在 params 的时段里，列表按房间的顺序排、每班至多一个的三种在最后', () => {
      const ev = params.events;
      const problems = worlds.flatMap((world) => {
        const found = eventProblems(world).map((problem) => `${world.seed}：${problem}`);
        const windows: [string, readonly { at: Minute }[], Minute, Minute][] = [
          ['催房', eventsOfType(world.events, 'rushRequest'), ev.rushRequest.from, ev.rushRequest.to],
          ['加送毛巾', eventsOfType(world.events, 'extraTowels'), ev.extraTowels.from, ev.extraTowels.to],
          ['冒充者', eventsOfType(world.events, 'impostor'), ev.impostor.from, ev.impostor.to],
        ];
        for (const [label, events, from, to] of windows) {
          for (const event of events) if (!within(event.at, from, to)) found.push(`${world.seed}：${label}的时刻 ${event.at}`);
        }
        const positions = world.events.map((event) => positionOf(event, world.rooms));
        if (positions.some((position, index) => index > 0 && position <= (positions[index - 1] ?? -1))) {
          found.push(`${world.seed}：顺序不对 ${JSON.stringify(world.events)}`);
        }
        return found;
      });
      expect(problems).toEqual([]);
      // 自检：七种事件都掷到过。
      for (const type of [...ROOM_EVENTS, ...SHIFT_EVENTS]) {
        expect(worlds.some((world) => world.events.some((event) => event.type === type)), type).toBe(true);
      }
    });
  });
});

/** 频率检验的容差：4 个标准差，写法同 tests/generate.test.ts。种子固定，结果是确定的。 */
const SIGMAS = 4;

function expectRate(hits: number, total: number, p: number, label: string): void {
  expect(total, label).toBeGreaterThan(0);
  const tolerance = SIGMAS * Math.sqrt((p * (1 - p)) / total);
  expect(Math.abs(hits / total - p), `${label}：${hits}/${total}，期望 ${p}`).toBeLessThanOrEqual(tolerance);
}

/** 时刻落在 [from, to) 里，样本均值离均匀分布的期望不超过 4 个标准差。 */
function expectUniformMinutes(values: readonly Minute[], from: Minute, to: Minute, label: string): void {
  expect(values.length, label).toBeGreaterThan(0);
  for (const value of values) expect(within(value, from, to), `${label}：${value}`).toBe(true);
  const width = to - from;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const sd = Math.sqrt((width * width - 1) / 12 / values.length);
  expect(Math.abs(mean - (from + to - 1) / 2), `${label} 的均值 ${mean}`).toBeLessThanOrEqual(SIGMAS * sd);
}

/**
 * 一串独立的伯努利试验（每次的概率可以不同）命中的次数，离期望不超过 4 个标准差。
 * 用来查"在候选里等概率"：每班命中第一个（最后一个）候选的概率是 1 / 候选数。
 */
function expectHits(hits: number, chances: readonly number[], label: string): void {
  expect(chances.length, label).toBeGreaterThan(0);
  const mean = chances.reduce((sum, p) => sum + p, 0);
  const sd = Math.sqrt(chances.reduce((sum, p) => sum + p * (1 - p), 0));
  expect(Math.abs(hits - mean), `${label}：${hits}，期望 ${mean.toFixed(1)}`).toBeLessThanOrEqual(SIGMAS * sd);
}

describe.each(PARAM_SETS)(`generateEvents 的统计频率：%s，${SEEDS} 个固定种子`, (_name, params) => {
  const ev = params.events;
  let worlds: World[] = [];
  beforeAll(() => {
    worlds = seeds(`event-stats-${params.tier}-${params.shift.hardStop}`, SEEDS).map((seed) => generateWithEvents(seed, params));
  });
  /** 每间房配上它这一班掷出来的事件。 */
  const roomsWith = (filter: (room: RoomTruth) => boolean): { room: RoomTruth; events: ScheduledEvent[] }[] =>
    worlds.flatMap((world) =>
      world.rooms.filter(filter).map((room) => ({
        room,
        events: world.events.filter((event) => 'room' in event && event.room === room.id && event.type !== 'rushRequest'),
      })),
    );

  it('淋浴声：每间续住房和请勿打扰房的比例接近 chancePerStayover', () => {
    const rooms = roomsWith((room) => room.kind !== 'departure');
    const hits = rooms.filter(({ events }) => events.some((event) => event.type === 'showerNoise')).length;
    expectRate(hits, rooms.length, ev.showerNoise.chancePerStayover, '淋浴声');
  });

  it('客人回来：每间续住房和请勿打扰房的比例接近 chancePerStayover，说请继续的比例接近 continueChance，那一分钟在 1 到总时长减 1 里等概率', () => {
    const rooms = roomsWith((room) => room.kind !== 'departure');
    const returns = rooms.flatMap(({ room, events }) => eventsOfType(events, 'guestReturns').map((event) => ({ room, event })));
    expectRate(returns.length, rooms.length, ev.guestReturns.chancePerStayover, '客人回来');
    expectRate(
      returns.filter(({ event }) => event.outcome === 'continue').length,
      returns.length,
      ev.guestReturns.continueChance,
      '说请继续',
    );
    // 第 n 间的总时长是 t，afterWork 在 1 到 t - 1 里等概率：均值 t / 2，方差 ((t - 1)² - 1) / 12。加起来看离期望几个标准差。
    let sum = 0;
    let mean = 0;
    let variance = 0;
    for (const { room, event } of returns) {
      const total = cleanMinutes(room.kind, room.mess, params);
      sum += event.afterWork;
      mean += total / 2;
      variance += ((total - 1) ** 2 - 1) / 12;
    }
    expect(Math.abs(sum - mean), `afterWork 之和 ${sum}，期望 ${mean}`).toBeLessThanOrEqual(SIGMAS * Math.sqrt(variance));
  });

  it('维修：每间房的比例接近 chancePerRoom；失物：每间退房房的比例接近 chancePerDeparture，贵重的比例接近 valuableShare', () => {
    const rooms = roomsWith(() => true);
    const repaired = rooms.filter(({ events }) => events.some((event) => event.type === 'maintenance')).length;
    expectRate(repaired, rooms.length, ev.maintenance.chancePerRoom, '维修');
    const departures = roomsWith((room) => room.kind === 'departure');
    const lost = departures.flatMap(({ events }) => eventsOfType(events, 'lostProperty'));
    expectRate(lost.length, departures.length, ev.lostProperty.chancePerDeparture, '失物');
    expectRate(lost.filter((event) => event.valuable).length, lost.length, ev.lostProperty.valuableShare, '贵重');
  });

  it('前台催房：到时段开头就有候选的班次，催的比例接近 chancePerShift、时刻在时段里等概率；到时段末尾还没有候选的不催；催的房间在候选里等概率', () => {
    const { from, to, chancePerShift } = ev.rushRequest;
    const ready = worlds.filter((world) => rushCandidates(world.rooms, from).length > 0);
    // 自检：几乎全部班次到时段开头就有候选。
    expect(ready.length / worlds.length).toBeGreaterThan(0.9);
    const rushed = ready.flatMap((world) => eventsOfType(world.events, 'rushRequest'));
    expectRate(rushed.length, ready.length, chancePerShift, '催房');
    expectUniformMinutes(
      rushed.map((event) => event.at),
      from,
      to,
      '催的时刻',
    );
    const hopeless = worlds.filter((world) => rushCandidates(world.rooms, to - 1).length === 0);
    expect(hopeless.flatMap((world) => eventsOfType(world.events, 'rushRequest'))).toEqual([]);

    // 在候选里等概率：每班催第一个候选的概率是 1 / 候选数，最后一个也是。
    const picks = worlds.flatMap((world) =>
      eventsOfType(world.events, 'rushRequest').map((event) => ({ event, candidates: rushCandidates(world.rooms, event.at) })),
    );
    const chances = picks.map(({ candidates }) => 1 / candidates.length);
    expectHits(picks.filter(({ event, candidates }) => event.room === candidates[0]?.id).length, chances, '催第一个候选');
    expectHits(picks.filter(({ event, candidates }) => event.room === candidates.at(-1)?.id).length, chances, '催最后一个候选');
  });

  it('加送毛巾和冒充者：每班的比例接近 chancePerShift，时刻在时段里等概率', () => {
    for (const [label, type, chance, from, to] of [
      ['加送毛巾', 'extraTowels', ev.extraTowels.chancePerShift, ev.extraTowels.from, ev.extraTowels.to],
      ['冒充者', 'impostor', ev.impostor.chancePerShift, ev.impostor.from, ev.impostor.to],
    ] as const) {
      const moments = worlds.flatMap((world) => eventsOfType(world.events, type)).map((event) => event.at);
      expectRate(moments.length, worlds.length, chance, label);
      expectUniformMinutes(moments, from, to, `${label}的时刻`);
    }
  });

  // 子随机流按"种子、房号、事件"分开。两种事件错用了同一个流（名字相同，掷出来的数也相同），各自的比例照样对，
  // 改一种的概率也不动另一种（子随机流那组测试查不出），只是两者总是一起有。这里看两两同时有的比例是不是概率的乘积。
  it('互相独立：同一间房的几种事件、不同房间的同一种事件、每班的几种事件，两两同时有的比例接近两者概率的乘积', () => {
    const has = (events: readonly ScheduledEvent[], type: ScheduledEvent['type']): boolean =>
      events.some((event) => event.type === type);
    const stays = roomsWith((room) => room.kind !== 'departure');
    const departures = roomsWith((room) => room.kind === 'departure');
    const sameRoom: [string, { events: ScheduledEvent[] }[], ScheduledEvent['type'], ScheduledEvent['type'], number][] = [
      ['淋浴声和客人回来', stays, 'showerNoise', 'guestReturns', ev.showerNoise.chancePerStayover * ev.guestReturns.chancePerStayover],
      ['淋浴声和维修', stays, 'showerNoise', 'maintenance', ev.showerNoise.chancePerStayover * ev.maintenance.chancePerRoom],
      ['客人回来和维修', stays, 'guestReturns', 'maintenance', ev.guestReturns.chancePerStayover * ev.maintenance.chancePerRoom],
      ['维修和失物', departures, 'maintenance', 'lostProperty', ev.maintenance.chancePerRoom * ev.lostProperty.chancePerDeparture],
    ];
    for (const [label, rooms, a, b, p] of sameRoom) {
      expectRate(rooms.filter(({ events }) => has(events, a) && has(events, b)).length, rooms.length, p, `同一间房的${label}`);
    }

    // 不同房间：每班把这类房间按 world.rooms 的顺序两两配对（不重叠），两间都有。
    const pairs = (kinds: (room: RoomTruth) => boolean): [ScheduledEvent[], ScheduledEvent[]][] =>
      worlds.flatMap((world) => {
        const rooms = world.rooms.filter(kinds);
        const eventsOf = (room: RoomTruth | undefined): ScheduledEvent[] =>
          world.events.filter((event) => event.type !== 'rushRequest' && 'room' in event && event.room === room?.id);
        return Array.from({ length: Math.floor(rooms.length / 2) }, (_, i): [ScheduledEvent[], ScheduledEvent[]] => [
          eventsOf(rooms[2 * i]),
          eventsOf(rooms[2 * i + 1]),
        ]);
      });
    const stayPairs = pairs((room) => room.kind !== 'departure');
    const departurePairs = pairs((room) => room.kind === 'departure');
    const twoRooms: [string, [ScheduledEvent[], ScheduledEvent[]][], ScheduledEvent['type'], number][] = [
      ['淋浴声', stayPairs, 'showerNoise', ev.showerNoise.chancePerStayover],
      ['客人回来', stayPairs, 'guestReturns', ev.guestReturns.chancePerStayover],
      ['维修', departurePairs, 'maintenance', ev.maintenance.chancePerRoom],
      ['失物', departurePairs, 'lostProperty', ev.lostProperty.chancePerDeparture],
    ];
    for (const [label, list, type, p] of twoRooms) {
      expectRate(list.filter(([a, b]) => has(a, type) && has(b, type)).length, list.length, p * p, `两间房都有${label}`);
    }

    // 每班至多一个的三种：催房只看到时段开头就有候选的班次（这些班次催不催只看概率）。
    const shifts = worlds.map((world) => world.events);
    const ready = worlds.filter((world) => rushCandidates(world.rooms, ev.rushRequest.from).length > 0).map((world) => world.events);
    const perShift: [string, ScheduledEvent[][], ScheduledEvent['type'], ScheduledEvent['type'], number][] = [
      ['加送毛巾和冒充者', shifts, 'extraTowels', 'impostor', ev.extraTowels.chancePerShift * ev.impostor.chancePerShift],
      ['催房和加送毛巾', ready, 'rushRequest', 'extraTowels', ev.rushRequest.chancePerShift * ev.extraTowels.chancePerShift],
      ['催房和冒充者', ready, 'rushRequest', 'impostor', ev.rushRequest.chancePerShift * ev.impostor.chancePerShift],
    ];
    for (const [label, list, a, b, p] of perShift) {
      expectRate(list.filter((events) => has(events, a) && has(events, b)).length, list.length, p, `每班的${label}`);
    }
  });
});

describe('generateEvents：子随机流', () => {
  const params = PARAMS.standard;
  const ev = params.events;
  const sample = seeds('event-stream', 300);

  /** 改了一项事件参数以后，各种事件前后的样子。 */
  type Variant = readonly [string, ScheduledEvent['type'], Params];
  const variant = (events: Partial<Params['events']>): Params => ({ ...params, events: { ...ev, ...events } });

  // 调高概率：这一种原来有的原样还在，还多出来一些；别的事件一个不变。
  const raised: Variant[] = [
    ['淋浴声的概率', 'showerNoise', variant({ showerNoise: { ...ev.showerNoise, chancePerStayover: 0.6 } })],
    ['客人回来的概率', 'guestReturns', variant({ guestReturns: { ...ev.guestReturns, chancePerStayover: 0.6 } })],
    ['维修的概率', 'maintenance', variant({ maintenance: { ...ev.maintenance, chancePerRoom: 0.6 } })],
    ['失物的概率', 'lostProperty', variant({ lostProperty: { ...ev.lostProperty, chancePerDeparture: 0.8 } })],
    ['催房的概率', 'rushRequest', variant({ rushRequest: { ...ev.rushRequest, chancePerShift: 1 } })],
    ['加送毛巾的概率', 'extraTowels', variant({ extraTowels: { ...ev.extraTowels, chancePerShift: 1 } })],
    ['冒充者的概率', 'impostor', variant({ impostor: { ...ev.impostor, chancePerShift: 1 } })],
  ];

  it.each(raised)('调高%s：房间不变，别的事件一个不变；这一种原来有的原样还在，还多出来一些', (_label, type, changed) => {
    let added = 0;
    for (const seed of sample) {
      const before = generateWithEvents(seed, params);
      const after = generateWithEvents(seed, changed);
      expect(after.rooms, seed).toStrictEqual(before.rooms);
      expect(after.events.filter((event) => event.type !== type), seed).toStrictEqual(before.events.filter((event) => event.type !== type));
      const was = before.events.filter((event) => event.type === type).map((event) => JSON.stringify(event));
      const now = after.events.filter((event) => event.type === type).map((event) => JSON.stringify(event));
      for (const event of was) expect(now, seed).toContain(event);
      added += now.length - was.length;
    }
    expect(added).toBeGreaterThan(0);
  });

  it.each(raised)('%s调成 0：这一种一个都没有，别的事件一个不变', (_label, type) => {
    const zero = (): Params => {
      switch (type) {
        case 'showerNoise':
          return variant({ showerNoise: { ...ev.showerNoise, chancePerStayover: 0 } });
        case 'guestReturns':
          return variant({ guestReturns: { ...ev.guestReturns, chancePerStayover: 0 } });
        case 'maintenance':
          return variant({ maintenance: { ...ev.maintenance, chancePerRoom: 0 } });
        case 'lostProperty':
          return variant({ lostProperty: { ...ev.lostProperty, chancePerDeparture: 0 } });
        case 'rushRequest':
          return variant({ rushRequest: { ...ev.rushRequest, chancePerShift: 0 } });
        case 'extraTowels':
          return variant({ extraTowels: { ...ev.extraTowels, chancePerShift: 0 } });
        case 'impostor':
          return variant({ impostor: { ...ev.impostor, chancePerShift: 0 } });
      }
    };
    const changed = zero();
    for (const seed of sample) {
      const before = generateWithEvents(seed, params).events;
      const after = generateWithEvents(seed, changed).events;
      expect(after.filter((event) => event.type === type), seed).toEqual([]);
      expect(after, seed).toStrictEqual(before.filter((event) => event.type !== type));
    }
  });

  // 只改说什么、贵不贵重的比例，或者时段：这一种有没有不变，变的只是那一项；别的事件一个不变。
  const reshaped: readonly (readonly [string, ScheduledEvent['type'], Params, (event: ScheduledEvent) => unknown])[] = [
    [
      '说请继续的比例',
      'guestReturns',
      variant({ guestReturns: { ...ev.guestReturns, continueChance: 0.9 } }),
      (event) => (event.type === 'guestReturns' ? { ...event, outcome: null } : event),
    ],
    [
      '贵重的比例',
      'lostProperty',
      variant({ lostProperty: { ...ev.lostProperty, valuableShare: 0.9 } }),
      (event) => (event.type === 'lostProperty' ? { ...event, valuable: null } : event),
    ],
    [
      '催房的时段',
      'rushRequest',
      variant({ rushRequest: { ...ev.rushRequest, from: 200, to: 260 } }),
      (event) => (event.type === 'rushRequest' ? { type: event.type } : event),
    ],
    [
      '加送毛巾的时段',
      'extraTowels',
      variant({ extraTowels: { ...ev.extraTowels, from: 100, to: 200 } }),
      (event) => (event.type === 'extraTowels' ? { ...event, at: null } : event),
    ],
    [
      '冒充者的时段',
      'impostor',
      variant({ impostor: { ...ev.impostor, from: 300, to: 400 } }),
      (event) => (event.type === 'impostor' ? { ...event, at: null } : event),
    ],
  ];

  it.each(reshaped)('改%s：房间和别的事件不变，这一种只有那一项会变，确实变了一些', (_label, type, changed, blank) => {
    let differs = 0;
    for (const seed of sample) {
      const before = generateWithEvents(seed, params);
      const after = generateWithEvents(seed, changed);
      expect(after.rooms, seed).toStrictEqual(before.rooms);
      // 催房换了时段，候选跟着变，可能这一班就没有候选了；别的几项有没有都不变。
      if (type === 'rushRequest') {
        expect(after.events.filter((event) => event.type !== type), seed).toStrictEqual(before.events.filter((event) => event.type !== type));
      } else {
        expect(after.events.map(blank), seed).toStrictEqual(before.events.map(blank));
      }
      if (JSON.stringify(after.events) !== JSON.stringify(before.events)) differs++;
    }
    expect(differs).toBeGreaterThan(0);
  });
});

describe('generateEvents：边角', () => {
  const base = PARAMS.standard;
  const always: Params['events'] = {
    showerNoise: { ...base.events.showerNoise, chancePerStayover: 1 },
    guestReturns: { ...base.events.guestReturns, chancePerStayover: 1 },
    rushRequest: { ...base.events.rushRequest, chancePerShift: 1 },
    extraTowels: { ...base.events.extraTowels, chancePerShift: 1 },
    maintenance: { ...base.events.maintenance, chancePerRoom: 1 },
    lostProperty: { ...base.events.lostProperty, chancePerDeparture: 1 },
    impostor: { ...base.events.impostor, chancePerShift: 1 },
  };

  it('概率都是 1：每间房该有的都有（淋浴声、客人回来、维修，退房房的失物），每班加送毛巾和冒充者都有，有候选就催', () => {
    const params: Params = { ...base, events: always };
    for (const seed of seeds('always', 100)) {
      const world = generateWithEvents(seed, params);
      expect(eventProblems(world), seed).toEqual([]);
      const expected = world.rooms.flatMap((room) =>
        room.kind === 'departure' ? ['maintenance', 'lostProperty'] : ['showerNoise', 'guestReturns', 'maintenance'],
      ).length;
      const hasRush = world.events.some((event) => event.type === 'rushRequest');
      expect(world.events, seed).toHaveLength(expected + 2 + (hasRush ? 1 : 0));
      const at = eventsOfType(world.events, 'rushRequest')[0]?.at;
      if (at === undefined) {
        // 没催，就是掷到的时刻一间候选都没有：时段开头都没有候选。
        expect(rushCandidates(world.rooms, base.events.rushRequest.from), seed).toEqual([]);
      }
    }
  });

  it('概率都是 0：一个事件都没有', () => {
    const never: Params['events'] = {
      showerNoise: { ...always.showerNoise, chancePerStayover: 0 },
      guestReturns: { ...always.guestReturns, chancePerStayover: 0 },
      rushRequest: { ...always.rushRequest, chancePerShift: 0 },
      extraTowels: { ...always.extraTowels, chancePerShift: 0 },
      maintenance: { ...always.maintenance, chancePerRoom: 0 },
      lostProperty: { ...always.lostProperty, chancePerDeparture: 0 },
      impostor: { ...always.impostor, chancePerShift: 0 },
    };
    for (const seed of seeds('never', 100)) expect(generateWithEvents(seed, { ...base, events: never }).events).toEqual([]);
  });

  it('打扫总时长不到 2 分钟的房间没有客人回来；正好 2 分钟的，客人在第 1 分钟回来', () => {
    // 续住房的基础时间 1 分钟，系数 1、2、3：整洁的 1 分钟，普通的 2 分钟，灾难的 3 分钟。退房房 30、60、90 分钟。
    const params: Params = {
      ...base,
      rooms: { ...base.rooms, stayover: { ...base.rooms.stayover, baseMinutes: 1 } },
      messMultiplier: { tidy: 1, normal: 2, disaster: 3 },
      events: always,
    };
    const seen = { tidy: 0, normal: 0, disaster: 0 };
    for (const seed of seeds('short', 200)) {
      const world = generateWithEvents(seed, params);
      expect(eventProblems(world), seed).toEqual([]);
      for (const room of world.rooms.filter((candidate) => candidate.kind !== 'departure')) {
        const returns = eventsOfType(world.events, 'guestReturns').filter((event) => event.room === room.id);
        seen[room.mess]++;
        if (room.mess === 'tidy') expect(returns, `${seed} ${room.id}`).toEqual([]);
        else if (room.mess === 'normal') expect(returns.map((event) => event.afterWork), `${seed} ${room.id}`).toEqual([1]);
        else expect(returns, `${seed} ${room.id}`).toHaveLength(1);
      }
    }
    // 自检：三档脏乱的续住房都有。
    expect(Object.values(seen).every((count) => count > 0), JSON.stringify(seen)).toBe(true);
  });

  it('退房房都是贵宾房：一间候选都没有，概率是 1 也不催', () => {
    const params: Params = {
      ...base,
      vipDeadlines: Array.from({ length: base.mix.departures }, (_, index) => 120 + 30 * index),
      events: always,
    };
    for (const seed of seeds('all-vip', 100)) {
      const world = generateWithEvents(seed, params);
      expect(world.rooms.filter((room) => room.kind === 'departure').every((room) => room.vipDeadline !== null), seed).toBe(true);
      expect(eventsOfType(world.events, 'rushRequest'), seed).toEqual([]);
      // 别的照常：每班加送毛巾和冒充者都有。
      expect(eventsOfType(world.events, 'extraTowels'), seed).toHaveLength(1);
      expect(eventsOfType(world.events, 'impostor'), seed).toHaveLength(1);
    }
  });
});

describe('generateEvents：数值从 params 读', () => {
  it('ODD_PARAMS 里 generateEvents 读的概率和时段都和三档不同', () => {
    const odd = numbersUsedByGenerateEvents(ODD_PARAMS);
    for (const tier of TIERS) {
      const base = numbersUsedByGenerateEvents(PARAMS[tier]);
      for (const [name, value] of Object.entries(odd)) expect(value, `${tier} 档的 ${name}`).not.toBe(base[name]);
    }
  });
});
