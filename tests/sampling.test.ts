/**
 * 采样（src/policies/sampling.ts）的单元测试：在受控世界里走几步，从那一刻的 View 抽一批世界，看一类隐藏信息抽到过的值
 * 是不是正好是玩家还排除不掉的那些：多一个是放过了对不上的，少一个是范围收得太窄。有几处还拿抽到的占比和手算的条件概率比：
 * 脏乱的三档，还没发生的事以后也不发生，前台催过一间以后别的房间那时退没退。
 * 随机可达局面上的重放、不泄露和名次检验见 sampling.property.test.ts。
 *
 * 那个文件开头第 2 条列的范围一条一条查：脏乱、退房、客人出门、摘牌、已经发生和还没发生的事件、前台催房；另外查 given
 * （把一间没开过门的房间的脏乱定成某一档），和抽不到时报错。随机流由任务单派生，所以结果是确定的。
 *
 * 受控世界里没写到的房间都是整班不摘牌的请勿打扰房，线索是商务客人（tests/helpers/world.ts）。标准档的几何和耗时：
 * 12 楼 1201 到 1208 在门位 1 到 4（每两间一个门位），服务间是 12 楼门位 0，每个门位 1 分钟。打电话 2 分钟（HAND_PARAMS），敲门被拒
 * 1 分钟，补货 5 分钟，休息 30 分钟（120 起），等待每次最多 5 分钟。退房房普通脏乱打扫 30 分钟；续住房和请勿打扰房
 * 整洁 12、普通 15、灾难 24 分钟。510 是 17:00。
 */

import { describe, expect, it } from 'vitest';
import { observe } from '../src/engine/observe';
import { PARAMS, type Params } from '../src/engine/params';
import { cleanMinutes, initial } from '../src/engine/rules';
import type { MessLevel, Minute, RoomId, RoomTruth, ScheduledEvent, State, World } from '../src/engine/types';
import { knownFrom, sampleWorld } from '../src/policies/sampling';
import { act, last, play, waitUntil } from './helpers/drive';
import { denseEvents } from './helpers/events';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze } from './helpers/play';
import { BEFORE_START, controlledWorld, departure, dnd, stayover } from './helpers/world';

/** 每个用例抽多少个世界。最宽的范围有一百多分钟，要让每一分钟都抽得到。 */
const SCENARIOS = 4000;
const MESS_LEVELS = ['tidy', 'normal', 'disaster'] as const satisfies readonly MessLevel[];

/** 从 state 这一刻的 View（深度冻结）抽出来的一批世界。 */
function sampled(world: World, state: State, given: { room: RoomId; mess: MessLevel } | null = null): World[] {
  const known = knownFrom(deepFreeze(observe(world, state)), world.params);
  return Array.from({ length: SCENARIOS }, (_, scenario) => sampleWorld(known, scenario, given));
}

/** lo 到 hi（两端都含）的每一分钟。 */
function minutes(lo: Minute, hi: Minute): Minute[] {
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}

/** 抽到过的不同的值，从小到大，null 排最后。 */
function seen(values: readonly (number | null)[]): (number | null)[] {
  const order = (value: number | null): number => value ?? Number.POSITIVE_INFINITY;
  return [...new Set(values)].sort((a, b) => order(a) - order(b));
}

/** worlds 里符合 fits 的占比，和手算的概率 expected 差不到 4 个标准差。 */
function expectShare(worlds: readonly World[], expected: number, fits: (world: World) => boolean): void {
  const share = worlds.filter(fits).length / worlds.length;
  expect(Math.abs(share - expected)).toBeLessThan(4 * Math.sqrt((expected * (1 - expected)) / worlds.length));
}

/** 一件事以 chance 的概率发生，时刻在 total 种里等可能；到现在还没发生，只剩 left 种对得上。它以后也不发生的概率。 */
function neverChance(chance: number, left: number, total: number): number {
  return (1 - chance) / (1 - chance + (chance * left) / total);
}

function truthOf(world: World, id: RoomId): RoomTruth {
  const room = world.rooms.find((candidate) => candidate.id === id);
  if (room === undefined) throw new Error(`没有房间 ${id}`);
  return room;
}

/** 房间 id 抽到过的退房时刻或者客人出门的时刻，和摘牌的时刻。 */
const leaves = (worlds: readonly World[], id: RoomId) => seen(worlds.map((world) => truthOf(world, id).availableFrom));
const lifts = (worlds: readonly World[], id: RoomId) => seen(worlds.map((world) => truthOf(world, id).dndLiftsAt));

/** 每班至多一个的 type 类事件抽到过的时刻，没有是 null。 */
function moments(worlds: readonly World[], type: 'rushRequest' | 'extraTowels' | 'impostor'): (Minute | null)[] {
  return seen(
    worlds.map(({ events }) => {
      const event = events.find((candidate) => candidate.type === type);
      return event !== undefined && 'at' in event ? event.at : null;
    }),
  );
}

/** 一个世界里房间 id 自己的事件：淋浴声、客人中途回来、维修和失物。 */
function eventsAt(world: World, id: RoomId): ScheduledEvent[] {
  return world.events.filter((event) => event.type !== 'rushRequest' && 'room' in event && event.room === id);
}

/** 房间 id 的客人抽到过在打扫到第几分钟时回来，不回来是 null。 */
function returns(worlds: readonly World[], id: RoomId): (Minute | null)[] {
  return seen(
    worlds.map((world) => {
      const event = eventsAt(world, id).find((candidate) => candidate.type === 'guestReturns');
      return event !== undefined && 'afterWork' in event ? event.afterWork : null;
    }),
  );
}

/** 开工以后一直在服务间：120 休息，再等到 minute。 */
function rested(world: World, minute: Minute): State {
  const { breakEarliest } = world.params.shift;
  return waitUntil(world, play(world, waitUntil(world, initial(world), breakEarliest), act.break()), minute);
}

describe('脏乱', () => {
  it('开过门的就是看到的那一档；没开过的照线索的分布', () => {
    const world = controlledWorld({
      1201: stayover({ clue: 'family', mess: 'tidy' }),
      1203: stayover({ clue: 'family', mess: 'tidy' }),
    });
    const worlds = sampled(world, play(world, initial(world), act.service(1201)));
    expect(new Set(worlds.map((sample) => truthOf(sample, 1201).mess))).toEqual(new Set(['tidy']));
    const { mess } = world.params.stayClues.family;
    for (const level of MESS_LEVELS) expectShare(worlds, mess[level], (sample) => truthOf(sample, 1203).mess === level);
  });
});

describe('退房的时刻', () => {
  it('没打过电话的不加条件：开工前，或者早段、晚段里的任何一分钟', () => {
    const world = controlledWorld({ 1201: departure() });
    expect(leaves(sampled(world, initial(world)), 1201)).toEqual([BEFORE_START, ...minutes(0, 149)]);
  });

  it('电话没报的，晚于最近一通电话的挂断时刻', () => {
    const world = controlledWorld({ 1201: departure({ availableFrom: 149 }) });
    // 0 和 138 各打一通，2 和 140 挂断。
    const state = play(world, waitUntil(world, play(world, initial(world), act.call()), 138), act.call());
    expect(leaves(sampled(world, state), 1201)).toEqual(minutes(141, 149));
  });

  it('电话报的，不晚于这一通的挂断时刻，晚于上一通的', () => {
    const world = controlledWorld({ 1201: departure(), 1202: departure({ availableFrom: 105 }) });
    // 8 和 108 各打一通，10 挂断时报了 1201，110 挂断时报了 1202。
    const state = play(world, waitUntil(world, play(world, waitUntil(world, initial(world), 8), act.call()), 108), act.call());
    const worlds = sampled(world, state);
    expect(leaves(worlds, 1201)).toEqual([BEFORE_START, ...minutes(0, 10)]);
    expect(leaves(worlds, 1202)).toEqual(minutes(11, 110));
  });

  it('延迟退房印在任务单上，打没打过电话都是那一刻', () => {
    const { at } = PARAMS.standard.checkout.lateCheckout;
    const world = controlledWorld({ 1201: departure({ lateCheckout: true, availableFrom: at }) });
    expect(leaves(sampled(world, initial(world)), 1201)).toEqual([at]);
    const called = play(world, waitUntil(world, initial(world), at), act.call());
    expect(leaves(sampled(world, called), 1201)).toEqual([at]);
  });

  it('前台催过的，不晚于催的时刻，晚于催以前最后一通电话的挂断时刻；别的房间那时已经退了的，可能小了', () => {
    // 催房的时段在标准档是 150 起，那时按时退房的都退了；ODD_PARAMS 是 120 起，和晚段（120 到 149）叠着。
    const world = controlledWorld(
      { 501: departure({ availableFrom: 125 }), 502: departure({ availableFrom: 140 }) },
      { params: ODD_PARAMS, events: [{ type: 'rushRequest', room: 501, at: 130 }] },
    );
    // 116 打电话，120 挂断，两间都没报；130 前台催 501，等到 132 时知道。
    const called = play(world, waitUntil(world, initial(world), 116), act.call());
    const worlds = sampled(world, waitUntil(world, called, 132));
    expect(leaves(worlds, 501)).toEqual(minutes(121, 130));
    expect(leaves(worlds, 502)).toEqual(minutes(121, 149));
    // 502 在 121 到 149 这 29 分钟里等可能；130 以前退了的（10 分钟），前台只有一半可能挑中 501。
    // 所以可能是 (10 / 2) / (10 / 2 + 19) = 5 / 24，不看这一层会是 10 / 29。
    expectShare(worlds, 5 / 24, (sample) => truthOf(sample, 502).availableFrom <= 130);

    // 换成 127 再打一通，131 挂断：130 催的已经算知道了，这通电话只报别的，502 没报。
    const again = sampled(world, play(world, waitUntil(world, called, 127), act.call()));
    expect(leaves(again, 501)).toEqual(minutes(121, 130));
    expect(leaves(again, 502)).toEqual(minutes(132, 149));
  });
});

describe('客人出门的时刻', () => {
  it('没敲过门的不加条件：开工前，或者线索的时间窗里（周末档推迟 30 分钟）的任何一分钟', () => {
    const world = controlledWorld({ 1201: stayover() }, { tier: 'weekend' });
    expect(leaves(sampled(world, initial(world)), 1201)).toEqual([BEFORE_START, ...minutes(30, 89)]);
  });

  it('敲门被拒的，晚于到门口的时刻，往上取整正好是客人说的回来时间', () => {
    const world = controlledWorld({
      1201: stayover({ clue: 'tourist', availableFrom: 40 }),
      1203: stayover({ clue: 'tourist', availableFrom: 40 }),
    });
    // 1 到 1201 门口，33 到 1203 门口，客人都说 45 再来。取整是 15 分钟一档，所以 1201 的下界是 30，1203 的是 33。
    let state = play(world, initial(world), act.service(1201));
    state = play(world, waitUntil(world, state, 32), act.service(1203));
    expect(last(state).outcome).toMatchObject({ type: 'knockRefused', room: 1203, comeBackAt: 45 });
    const worlds = sampled(world, state);
    expect(leaves(worlds, 1201)).toEqual(minutes(31, 45));
    expect(leaves(worlds, 1203)).toEqual(minutes(34, 45));

    // 51 再到 1201 门口，进了门：只多知道不晚于 51，原来的范围不变。
    const entered = play(world, waitUntil(world, state, 50), act.service(1201));
    expect(leaves(sampled(world, entered), 1201)).toEqual(minutes(31, 45));
  });

  it('敲门这一关过了的，不晚于到门口的时刻：进了门的，和听到淋浴声的（门没开，脏乱还不知道）', () => {
    const world = controlledWorld(
      { 1201: stayover({ clue: 'tourist' }), 1203: stayover({ clue: 'tourist' }) },
      { events: [{ type: 'showerNoise', room: 1203 }, { type: 'extraTowels', at: 30 }] },
    );
    // 33 走到门位 1，先送毛巾，35 才敲 1201 的门；50 做完，51 到 1203 门口，听到淋浴声。
    const state = play(world, waitUntil(world, initial(world), 32), act.service(1201), act.service(1203));
    expect(last(state).outcome).toMatchObject({ type: 'turnedBack', reason: 'showerNoise' });
    const worlds = sampled(world, state);
    expect(leaves(worlds, 1201)).toEqual([BEFORE_START, ...minutes(15, 35)]);
    expect(leaves(worlds, 1203)).toEqual([BEFORE_START, ...minutes(15, 51)]);
    expect(new Set(worlds.map((sample) => truthOf(sample, 1203).mess))).toEqual(new Set(MESS_LEVELS));
  });

  it('到了门口没敲门的，还是不加条件：加送毛巾以后布草不够，或者来不及敲门', () => {
    const anytime = [BEFORE_START, ...minutes(15, 149)];
    const rooms = { 1201: stayover({ clue: 'tourist' }) };
    const events: ScheduledEvent[] = [{ type: 'extraTowels', at: 40 }];

    // 布草车只装 1 份，路上给了客人。
    const { standard } = PARAMS;
    const empty = controlledWorld(rooms, { events, params: { ...standard, cart: { ...standard.cart, capacity: 1 } } });
    const short = play(empty, waitUntil(empty, initial(empty), 45), act.service(1201));
    expect(last(short).outcome).toMatchObject({ type: 'turnedBack', reason: 'linenShort' });
    expect(leaves(sampled(empty, short), 1201)).toEqual(anytime);

    // 509 到门口，送毛巾 2 分钟，已经过了 510。
    const world = controlledWorld(rooms, { events });
    const late = play(world, rested(world, 508), act.service(1201));
    expect(last(late).outcome).toMatchObject({ type: 'turnedBack', reason: 'hardStop' });
    expect(leaves(sampled(world, late), 1201)).toEqual(anytime);
  });
});

describe('摘牌的时刻', () => {
  it('电话没报的，晚于挂断时刻，或者整班不摘；电话报的，不晚于这一通的挂断时刻，晚于上一通的', () => {
    const world = controlledWorld({ 1203: dnd({ dndLiftsAt: 205 }) });
    // 200 和 210 挂断，第二通报了 1203。
    const state = play(world, waitUntil(world, play(world, rested(world, 198), act.call()), 208), act.call());
    const worlds = sampled(world, state);
    expect(lifts(worlds, 1203)).toEqual(minutes(201, 210));
    expect(lifts(worlds, 1201)).toEqual([...minutes(211, 329), null]);
    // 摘牌的时段是 150 到 329 这 180 分钟，还剩 119 分钟。
    const never = neverChance(world.params.dnd.liftChance, 119, 180);
    expectShare(worlds, never, (sample) => truthOf(sample, 1201).dndLiftsAt === null);
  });

  it('路过时还挂着的，晚于那一刻；路过得知的，不晚于这一次看到的时刻，晚于上一次的', () => {
    const world = controlledWorld({ 1207: stayover(), 1203: dnd({ dndLiftsAt: 205 }) });
    // 197 路过门位 2（1203 和 1204），199 到 1207 门口，214 做完；回服务间，216 又路过门位 2，1203 摘了牌。
    const state = play(world, rested(world, 195), act.service(1207), act.restock());
    expect(last(state).noticedLifted).toEqual([1203]);
    const worlds = sampled(world, state);
    expect(lifts(worlds, 1203)).toEqual(minutes(198, 216));
    expect(lifts(worlds, 1204)).toEqual([...minutes(217, 329), null]);
    // 13 楼没去过：摘牌的时段里任何一分钟，或者不摘。
    expect(lifts(worlds, 1301)).toEqual([...minutes(150, 329), null]);
  });

  it('同一步里看到两次门位才得知的，不晚于后一次：日志只写是这一步得知的', () => {
    const world = controlledWorld({ 1204: stayover(), 1203: dnd({ dndLiftsAt: 200 }) });
    // 190 挂断。195 到 1204 门口，1203 在隔壁，还挂着；210 做完时看到摘了牌。
    const state = play(world, waitUntil(world, play(world, rested(world, 188), act.call()), 193), act.service(1204));
    expect(last(state)).toMatchObject({ end: 210, noticedLifted: [1203] });
    expect(lifts(sampled(world, state), 1203)).toEqual(minutes(191, 210));
  });

  it('时段过了还挂着的，整班不摘', () => {
    const world = controlledWorld({});
    // 329 是时段里的最后一分钟，这时挂断。
    expect(lifts(sampled(world, play(world, rested(world, 327), act.call())), 1203)).toEqual([null]);
  });
});

describe('事件', () => {
  /** 事件多的标准档，各种事件都容易抽到。 */
  const dense: Params = denseEvents(PARAMS.standard);

  it('已经发生的七种事件，抽出来的每个世界里都有，房间、贵不贵重、说了什么都原样', () => {
    const rooms: ScheduledEvent[] = [
      { type: 'maintenance', room: 1201 },
      { type: 'lostProperty', room: 1201, valuable: true },
      { type: 'guestReturns', room: 1207, afterWork: 5, outcome: 'comeBackLater' },
      { type: 'showerNoise', room: 1205 },
      { type: 'rushRequest', room: 1202, at: 160 },
    ];
    const world = controlledWorld(
      { 1201: departure(), 1202: departure(), 1205: stayover(), 1207: stayover() },
      { events: [...rooms, { type: 'extraTowels', at: 35 }, { type: 'impostor', at: 30 }] },
    );
    // 33 做完 1201，报修，接着是失物和冒充者；去 1207 的路上加送毛巾，做了 5 分钟客人回来；去 1205 听到淋浴声；等到 160 催房。
    let state = play(world, initial(world), act.call(), act.service(1201), act.respond('register'), act.respond('refuse'));
    state = waitUntil(world, play(world, state, act.service(1207), act.service(1205)), 165);
    expect(state.fired).toHaveLength(7);

    const worlds = sampled(world, state);
    const kept = new Set(rooms.map((event) => JSON.stringify(event)));
    const missing = worlds.filter(({ events }) => events.filter((event) => kept.has(JSON.stringify(event))).length < kept.size);
    expect(missing).toEqual([]);
    // 加送毛巾和冒充者掷在几点，玩家只知道范围（下面两个用例）。
    expect(moments(worlds, 'extraTowels')).not.toContain(null);
    expect(moments(worlds, 'impostor')).not.toContain(null);
  });

  it('房间自己的事件：没做完的房间样样可能有，也可能没有；做完时没发生的，就是没有', () => {
    const world = controlledWorld(
      { 1201: stayover(), 1202: departure(), 1203: stayover(), 1204: departure() },
      { params: dense },
    );
    const worlds = sampled(world, play(world, initial(world), act.call(), act.service(1201), act.service(1202)));
    /** 房间 id 抽到过的事件，不写哪一间、打扫到第几分钟；'无' 是什么都没有。 */
    const found = (id: RoomId): string[] => {
      const kinds = worlds.flatMap((sample) => {
        const events = eventsAt(sample, id).map((event) => {
          if (event.type === 'guestReturns') return `客人回来：${event.outcome}`;
          return event.type === 'lostProperty' ? `失物：${event.valuable ? '贵重' : '普通'}` : event.type;
        });
        return events.length === 0 ? ['无'] : events;
      });
      return [...new Set(kinds)].sort();
    };
    expect(found(1201)).toEqual(['无']);
    expect(found(1202)).toEqual(['无']);
    expect(found(1203)).toEqual(['maintenance', 'showerNoise', '客人回来：comeBackLater', '客人回来：continue', '无'].sort());
    expect(found(1204)).toEqual(['maintenance', '失物：普通', '失物：贵重', '无'].sort());
  });

  it('客人中途回来：没开过门的，在这一档的打扫总时长里面；17:00 截断、只做了一半的，不早于已经做的分钟数', () => {
    const world = controlledWorld({ 1201: stayover(), 1203: stayover() }, { params: dense });
    // 501 到 1201 门口，510 停下，做了 9 分钟，一共要 15 分钟。正好第 9 分钟回来的，17:00 先到，也没有发生，所以还可能是它。
    const state = play(world, rested(world, 500), act.service(1201));
    expect(last(state).outcome).toMatchObject({ type: 'interrupted', workDone: 9 });
    const worlds = sampled(world, state);
    expect(returns(worlds, 1201)).toEqual([...minutes(9, 14), null]);
    const never = neverChance(dense.events.guestReturns.chancePerStayover, 6, 14);
    expectShare(worlds, never, (sample) => eventsAt(sample, 1201).every((event) => event.type !== 'guestReturns'));
    // 门开过，不会再有淋浴声。
    expect(worlds.flatMap((sample) => eventsAt(sample, 1201)).filter((event) => event.type === 'showerNoise')).toEqual([]);
    for (const mess of MESS_LEVELS) {
      const total = cleanMinutes('stayover', mess, dense);
      const same = worlds.filter((sample) => truthOf(sample, 1203).mess === mess);
      expect(returns(same, 1203), mess).toEqual([...minutes(1, total - 1), null]);
    }
  });

  it('加送毛巾：还没发生的，晚于最近一次走到有房间的门位的时刻；发生过的，不晚于被叫住的时刻，晚于上一次没被叫住的', () => {
    const quiet = controlledWorld({ 1207: stayover() });
    // 441 到 444 走过门位 1 到 4；459 做完时也在门位 4，可是没在走路，不算。在那里等到 510 不算，17:00 以后走回去也不算。
    const passed = play(quiet, rested(quiet, 440), act.service(1207));
    const home = play(quiet, waitUntil(quiet, passed, 510), act.finish());
    for (const state of [passed, home]) {
      expect(moments(sampled(quiet, state), 'extraTowels')).toEqual([...minutes(445, 449), null]);
    }

    // 41 走过门位 1，42 走到门位 2，被叫住：同一步里先走过的门位也算。
    const midway = controlledWorld({ 1207: stayover() }, { events: [{ type: 'extraTowels', at: 42 }] });
    const halfway = play(midway, waitUntil(midway, initial(midway), 40), act.service(1207));
    expect(moments(sampled(midway, halfway), 'extraTowels')).toEqual([42]);

    const world = controlledWorld({ 1201: stayover(), 1203: stayover() }, { events: [{ type: 'extraTowels', at: 65 }] });
    // 41 到 1201 门口，56 做完，从门位 1 回服务间补货；69 再出门，70 走到门位 1，被叫住。
    const back = play(world, waitUntil(world, initial(world), 40), act.service(1201), act.restock());
    const stopped = play(world, waitUntil(world, back, 69), act.service(1203));
    expect(last(stopped).events).toMatchObject([{ type: 'extraTowels', at: 70 }]);
    expect(moments(sampled(world, stopped), 'extraTowels')).toEqual(minutes(57, 70));
  });

  it('冒充者：还没发生的，晚于最近一次做完房间的时刻；发生过的，不晚于碰上时做完的时刻（不算报修），晚于上一次做完的', () => {
    const quiet = controlledWorld({ 1201: stayover() });
    // 425 到门口，440 做完。
    const done = play(quiet, rested(quiet, 424), act.service(1201));
    expect(moments(sampled(quiet, done), 'impostor')).toEqual([...minutes(441, 449), null]);

    const world = controlledWorld(
      { 1201: stayover(), 1202: stayover() },
      { events: [{ type: 'maintenance', room: 1201 }, { type: 'maintenance', room: 1202 }, { type: 'impostor', at: 120 }] },
    );
    // 116 做完 1201，报修到 118；133 做完隔壁的 1202，报修到 135，碰上冒充者。
    const met = play(world, waitUntil(world, initial(world), 100), act.service(1201), act.service(1202));
    expect(met).toMatchObject({ minute: 135, prompts: [{ type: 'impostor' }] });
    expect(moments(sampled(world, met), 'impostor')).toEqual(minutes(117, 133));
  });

  it('前台催房，还没催过的：今天不催，时刻还没到，或者到点时那一间已经做完；不催贵宾房和还没退的', () => {
    const world = controlledWorld(
      { 1201: departure(), 1202: departure(), 1203: departure({ vipDeadline: 270 }) },
      { params: dense },
    );
    // 150 到 1201 门口，180 做完，等到 200。
    const cleaned = play(world, waitUntil(world, play(world, initial(world), act.call()), 149), act.service(1201));
    const worlds = sampled(world, waitUntil(world, cleaned, 200));
    const rushes = (id: RoomId): (Minute | null)[] =>
      seen(worlds.flatMap(({ events }) => events.flatMap((e) => (e.type === 'rushRequest' && e.room === id ? [e.at] : []))));
    expect(rushes(1201)).toEqual(minutes(180, 299));
    expect(rushes(1202)).toEqual(minutes(201, 299));
    expect(rushes(1203)).toEqual([]);
    // 150 到 299 每一分钟催两间里的哪一间，一共 300 种，对得上的是上面的 120 加 99 种。
    const { chancePerShift } = dense.events.rushRequest;
    const none = ({ events }: World): boolean => events.every((event) => event.type !== 'rushRequest');
    expectShare(worlds, neverChance(chancePerShift, 219, 300), none);

    // 到点时一间都还没退，前台就不催，这不算对不上：只有一间延迟退房、210 才退的，150 到 209 的 60 分钟都是不催。
    const late = controlledWorld({ 1201: departure({ lateCheckout: true, availableFrom: 210 }) }, { params: dense });
    const start = sampled(late, initial(late));
    expect(moments(start, 'rushRequest')).toEqual([...minutes(210, 299), null]);
    expectShare(start, 1 - (chancePerShift * 90) / 150, none);
  });

  it('时刻不在公开的时段里，怎么抽都对不上，就报错，不空转', () => {
    // 加送毛巾的时段从 30 起，这里写成 0，1 走到门位 1 就被叫住。
    const world = controlledWorld({ 1201: stayover() }, { events: [{ type: 'extraTowels', at: 0 }] });
    const known = knownFrom(observe(world, play(world, initial(world), act.service(1201))), world.params);
    expect(() => sampleWorld(known, 0)).toThrow(/抽不到/);
  });
});

describe('given', () => {
  it('把一间没开过门的房间的脏乱定成给的那一档；开过门的抛错', () => {
    const world = controlledWorld({ 1201: stayover({ mess: 'tidy' }), 1203: departure() });
    const state = play(world, initial(world), act.service(1201));
    for (const mess of MESS_LEVELS) {
      const worlds = sampled(world, state, { room: 1203, mess });
      expect(new Set(worlds.map((sample) => truthOf(sample, 1203).mess))).toEqual(new Set([mess]));
      expect(() => sampled(world, state, { room: 1201, mess })).toThrow(/1201 开过门/);
    }
  });
});
