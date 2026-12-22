/**
 * 客人的留言卡（src/ui/notes.ts，docs/DESIGN.md 的"成败"第三节）的单元测试：这一班做过哪几件值得写的事（deedsOf），能给哪几张卡、
 * 先给哪张、客人写不写（notesFor）。给哪一张、最近给过的让开在 tests/ui-records.test.ts（addPlay），正文在 tests/content-notes.test.ts，
 * 随机合法序列上的性质在 tests/ui-notes.property.test.ts。
 *
 * 1. deedsOf：班次没结束抛错；判负的没有。每件事一个用例，日志里真有时才算：没给出毛巾（车里空了）不算，请你晚点再来、听到
 *    淋浴声的要后来真做完，请你继续的不算；贵宾房早 60 分钟、催的房赶上时限，边界两侧都查。违规的一班只剩没管的那件失物。
 *    先后：照发生的先后，贵宾房和催的房排在最后。
 * 2. notesFor：只给这一班做过的事的卡，列了线索的只给那几种房间；先后按事情，同一件事按目录；写不写由种子定，每件事、每间房
 *    各用自己的随机流，多久写一次和定的一样；同一件事有几位客人时先给会写的那位；没管失物的一定写。
 */

import { describe, expect, it } from 'vitest';
import { NOTE_IDS, noteTags, type NoteDeed } from '../src/content';
import {
  initial,
  observe,
  PARAMS,
  type Action,
  type Clue,
  type Params,
  type RoomId,
  type ScheduledEvent,
  type State,
  type View,
  type World,
} from '../src/engine';
import { deedsOf, notesFor, VIP_SPARE, type Deed } from '../src/ui/notes';
import { act, last, play, progress, waitUntil } from './helpers/drive';
import { deepFreeze } from './helpers/play';
import { controlledWorld, departure, dnd, HAND_PARAMS, hotel, stayover, type RoomSetup } from './helpers/world';

/** 一层楼八间房的小酒店：1201、1202 在门位 1，1203、1204 在门位 2，照此往后。没写明的房间整班不摘牌，不用管。 */
const HOTEL = hotel([1201, 1202, 1203, 1204, 1205, 1206, 1207, 1208]);

/** 结束时的 View，和它的参数。 */
interface Ended {
  readonly view: View;
  readonly params: Params;
}

/** 班次做到结束时的 View。 */
function endedView(world: World, state: State): Ended {
  if (state.ended === null) throw new Error('测试：班次还没结束');
  return { view: observe(world, state), params: world.params };
}

/** 等到能休息（10:30），休息，收工。房间都做完了才行。 */
function wrapUp(world: World, state: State): State {
  return play(world, waitUntil(world, state, Math.max(state.minute, 120)), act.break(), act.finish());
}

/** 不做了：等到能休息，休息，再一直等到 17:00 收工。没做完的房间就那么放着。 */
function giveUp(world: World, state: State): State {
  const rested = play(world, waitUntil(world, state, Math.max(state.minute, 120)), act.break());
  return play(world, waitUntil(world, rested, 510), act.finish());
}

/** 一班：照 actions 做，再休息、收工。 */
function shift(
  rooms: Record<RoomId, RoomSetup>,
  events: ScheduledEvent[],
  actions: readonly Action[],
  params: Params = HOTEL,
): Ended & { readonly world: World } {
  const world = controlledWorld(rooms, { params, events });
  return { world, ...endedView(world, wrapUp(world, play(world, initial(world), ...actions))) };
}

function deedsIn({ view, params }: Ended): Deed[] {
  return deedsOf(view, params);
}

describe('deedsOf：什么时候能算', () => {
  it('班次没结束抛错', () => {
    const world = controlledWorld({ 1201: stayover() }, { params: HOTEL });
    expect(() => deedsOf(observe(world, initial(world)), HOTEL)).toThrow('留言卡：班次还没结束');
  });

  it('平平常常的一班：没有事件、没有贵宾房，一件都没有', () => {
    expect(deedsIn(shift({ 1201: stayover(), 1203: departure() }, [], [act.call(), act.service(1201), act.service(1203)]))).toEqual([]);
  });

  it('17:00 强制下班的一班照样算', () => {
    const world = controlledWorld({ 1201: stayover(), 1203: stayover() }, { params: HOTEL, events: [{ type: 'maintenance', room: 1201 }] });
    const state = giveUp(world, play(world, initial(world), act.service(1201)));
    expect(state.ended).toBe('hardStop');
    expect(deedsIn(endedView(world, state))).toEqual([{ kind: 'repair', room: 1201, clue: 'business', minutes: 2 }]);
  });
});

describe('deedsOf：送了毛巾', () => {
  /** 退房房 1201 做完（2 分布草），再走别的路时在门口被叫住；车里原来有 capacity 份，叫住时要 linen 份。 */
  const withCart = (capacity: number, linen: number): Ended => {
    const { standard } = PARAMS;
    const params: Params = {
      ...HOTEL,
      cart: { ...standard.cart, capacity },
      events: { ...standard.events, extraTowels: { ...standard.events.extraTowels, linen } },
    };
    // 打电话 2 分钟，走 1 分钟，做 30 分钟，33 做完；毛巾 10 分起就有人要，做完以后动身补货时在 1201 的门口被叫住。
    return shift({ 1201: departure() }, [{ type: 'extraTowels', at: 10 }], [act.call(), act.service(1201), act.restock()], params);
  };

  it('走廊里被叫住送了毛巾：写哪一层、花了几分钟，不写哪间房', () => {
    const ended = shift({ 1201: stayover() }, [{ type: 'extraTowels', at: 0 }], [act.service(1201)]);
    expect(deedsIn(ended)).toEqual([{ kind: 'towels', floor: 12, minutes: 2 }]);
  });

  it('在哪一层被叫住就写哪一层，不是服务间那一层', () => {
    const ended = shift({ 1301: stayover() }, [{ type: 'extraTowels', at: 0 }], [act.service(1301)], HAND_PARAMS.standard);
    expect(deedsIn(ended)).toEqual([{ kind: 'towels', floor: 13, minutes: 2 }]);
  });

  it('车里空了，一条都没给出去：不算；给了一部分的算', () => {
    const empty = withCart(2, 1);
    expect(empty.view.log.flatMap(({ events }) => events)).toMatchObject([{ type: 'extraTowels', at: 33, linen: 0 }]);
    expect(deedsIn(empty)).toEqual([]);
    const some = withCart(3, 2);
    expect(some.view.log.flatMap(({ events }) => events)).toMatchObject([{ type: 'extraTowels', at: 33, linen: 1 }]);
    expect(deedsIn(some)).toEqual([{ kind: 'towels', floor: 12, minutes: 2 }]);
  });
});

describe('deedsOf：失物', () => {
  const lost = (valuable: boolean, option: string): Ended =>
    shift({ 1201: departure({ clue: 'partyOrFamily' }) }, [{ type: 'lostProperty', room: 1201, valuable }], [
      act.call(),
      act.service(1201),
      act.respond(option),
    ]);

  it.each([
    // 贵重的是钱包，登记要多打一通电话，5 分钟；别的 3 分钟。没管的写省了几分钟，就是登记要花的。
    [true, 'register', 'wallet', 5],
    [false, 'register', 'item', 3],
    [true, 'ignore', 'walletLeft', 5],
    [false, 'ignore', 'itemLeft', 3],
  ] as const)('贵重 %s，%s：%s，%s 分钟', (valuable, option, kind, minutes) => {
    const ended = lost(valuable, option);
    expect(ended.view.violation).toBe(option === 'ignore');
    expect(deedsIn(ended)).toEqual([{ kind, room: 1201, clue: 'partyOrFamily', minutes }]);
  });
});

describe('deedsOf：自称客人的人请你开门', () => {
  const rooms = { 1201: stayover(), 1301: stayover() };
  const events: ScheduledEvent[] = [{ type: 'impostor', at: 20 }];

  it('没给开：写做完的那间房在哪一层、花了几分钟', () => {
    // 1201 在 1 到 16 分做完，还没到 20；做完 1301（走 6 分钟）时才碰上。
    const ended = shift(rooms, events, [act.service(1201), act.service(1301), act.respond('refuse')], HAND_PARAMS.standard);
    expect(deedsIn(ended)).toEqual([{ kind: 'impostor', floor: 13, minutes: 1 }]);
  });

  it('开了门就判负：什么都没有，哪怕前面送过毛巾、报过修', () => {
    const world = controlledWorld(rooms, {
      params: HAND_PARAMS.standard,
      events: [...events, { type: 'extraTowels', at: 0 }, { type: 'maintenance', room: 1201 }],
    });
    const state = play(world, initial(world), act.service(1201), act.service(1301), act.respond('open'));
    expect(state.ended).toBe('failed');
    const ended = endedView(world, state);
    expect(ended.view.log.flatMap(({ events: happened }) => happened.map(({ type }) => type))).toEqual(['extraTowels', 'maintenance', 'impostor']);
    expect(deedsIn(ended)).toEqual([]);
    expect(notesFor(ended.view, ended.params, 'any')).toEqual([]);
  });

  it('先没管失物，后来又给人开了门：没管失物的那张也没有', () => {
    const world = controlledWorld(
      { 1201: departure(), 1202: departure() },
      { params: HOTEL, events: [{ type: 'lostProperty', room: 1201, valuable: true }, { type: 'impostor', at: 40 }] },
    );
    // 1201 在 33 做完，还没到 40；1202 在 63 做完，出门时碰上。
    const ignored = play(world, initial(world), act.call(), act.service(1201), act.respond('ignore'));
    expect(ignored).toMatchObject({ ended: null, violation: true });
    const state = play(world, ignored, act.service(1202), act.respond('open'));
    expect(state.ended).toBe('failed');
    expect(deedsIn(endedView(world, state))).toEqual([]);
  });
});

describe('deedsOf：客人请你晚点再来，听到淋浴声没敲门', () => {
  const back = (outcome: 'continue' | 'comeBackLater'): ScheduledEvent[] => [{ type: 'guestReturns', room: 1201, afterWork: 5, outcome }];
  const room = { 1201: stayover({ clue: 'family' }) };

  it('请你晚点再来，后来做完了：写几点做完的', () => {
    const world = controlledWorld(room, { params: HOTEL, events: back('comeBackLater') });
    let state = play(world, initial(world), act.service(1201));
    // 1 分到，做了 5 分钟，客人回来；30 分钟以后，按 15 分钟往上取整，45 再来。
    expect(last(state).outcome).toEqual({ type: 'interrupted', room: 1201, workDone: 5, reason: 'guestReturns' });
    state = play(world, waitUntil(world, state, 45), act.service(1201));
    expect(progress(state, 1201).doneAt).toBe(55);
    expect(deedsIn(endedView(world, wrapUp(world, state)))).toEqual([{ kind: 'askedLater', room: 1201, clue: 'family', doneAt: 55 }]);
  });

  it('请你晚点再来，后来没做完：不算；请你继续的不算', () => {
    const world = controlledWorld(room, { params: HOTEL, events: back('comeBackLater') });
    const left = giveUp(world, play(world, initial(world), act.service(1201)));
    expect(progress(left, 1201).doneAt).toBeNull();
    expect(deedsIn(endedView(world, left))).toEqual([]);
    expect(deedsIn(shift(room, back('continue'), [act.service(1201)]))).toEqual([]);
  });

  it('听到淋浴声没敲门，后来做完了才算', () => {
    const world = controlledWorld(room, { params: HOTEL, events: [{ type: 'showerNoise', room: 1201 }] });
    const heard = play(world, initial(world), act.service(1201));
    // 1 分到，听 1 分钟；20 分钟以后，往上取整，30 再来；45 做完。
    expect(last(heard).outcome).toEqual({ type: 'turnedBack', room: 1201, reason: 'showerNoise' });
    const done = play(world, waitUntil(world, heard, 30), act.service(1201));
    expect(deedsIn(endedView(world, wrapUp(world, done)))).toEqual([{ kind: 'shower', room: 1201, clue: 'family', doneAt: 45 }]);
    const left = giveUp(world, heard);
    expect(deedsIn(endedView(world, left))).toEqual([]);
  });
});

describe('deedsOf：贵宾房早早做完，前台催的房赶上了', () => {
  /** 先休息，再等到 from 去做 1201（走 1 分钟，做 30 分钟，from + 31 做完），再等到能收工。 */
  const doneFrom = (setup: RoomSetup, events: ScheduledEvent[], from: number): Ended => {
    const world = controlledWorld({ 1201: setup }, { params: HOTEL, events });
    let state = play(world, waitUntil(world, play(world, initial(world), act.call()), 120), act.break());
    state = play(world, waitUntil(world, state, from), act.service(1201));
    expect(progress(state, 1201).doneAt).toBe(from + 31);
    return endedView(world, play(world, state, act.finish()));
  };

  it('贵宾房比时限早 60 分钟做完就算，早 59 分钟不算', () => {
    expect(VIP_SPARE).toBe(60);
    const vip = departure({ clue: 'threeNightsPlus', vipDeadline: 270 });
    expect(deedsIn(doneFrom(vip, [], 179))).toEqual([{ kind: 'vip', room: 1201, clue: 'threeNightsPlus', deadline: 270, doneAt: 210 }]);
    expect(deedsIn(doneFrom(vip, [], 180))).toEqual([]);
  });

  it('前台催的房正好踩着时限做完就算，晚 1 分钟不算；没催的不算', () => {
    // 150 催，时限 225。
    const rush: ScheduledEvent[] = [{ type: 'rushRequest', room: 1201, at: 150 }];
    expect(deedsIn(doneFrom(departure(), rush, 194))).toEqual([{ kind: 'rush', room: 1201, clue: 'oneNight', deadline: 225, doneAt: 225 }]);
    expect(deedsIn(doneFrom(departure(), rush, 195))).toEqual([]);
    expect(deedsIn(doneFrom(departure(), [], 194))).toEqual([]);
  });

  it('贵宾房、催的房没做完：不算', () => {
    const world = controlledWorld(
      { 1201: departure({ vipDeadline: 270 }), 1202: departure() },
      { params: HOTEL, events: [{ type: 'rushRequest', room: 1202, at: 150 }] },
    );
    const state = giveUp(world, play(world, initial(world), act.call()));
    expect(state.rooms.find(({ id }) => id === 1202)?.rushDeadline).toBe(225);
    expect(deedsIn(endedView(world, state))).toEqual([]);
  });
});

/**
 * 什么都碰上的一班（不违规）：打电话（2）；1201 路上送毛巾（3 到 5），做完（35）捡到钱包，又有人请你开门，登记（40）、
 * 拒绝（41）；1202 做完（71）捡到别的东西，登记（74）；1204 贵宾房做完（105）；1205 做了 5 分钟客人回来（111）；补货（119）；
 * 1206 听到淋浴声（123）；1207 做完（139）报修（141）；打电话（143），得知 1203 退了；休息（147 到 177）时前台催 1203，
 * 时限 225；1203 做完（209），1205 做完（220），1206 做完（235），收工。
 */
function busyShift(): Ended {
  const world = controlledWorld(
    {
      1201: departure({ clue: 'threeNightsPlus' }),
      1202: departure({ clue: 'partyOrFamily' }),
      1203: departure({ availableFrom: 140, lateCheckout: true }),
      1204: departure({ vipDeadline: 330 }),
      1205: stayover({ clue: 'family' }),
      1206: stayover({ clue: 'tourist' }),
      1207: stayover({ clue: 'longStay' }),
    },
    {
      params: HOTEL,
      events: [
        { type: 'lostProperty', room: 1201, valuable: true },
        { type: 'lostProperty', room: 1202, valuable: false },
        { type: 'guestReturns', room: 1205, afterWork: 5, outcome: 'comeBackLater' },
        { type: 'showerNoise', room: 1206 },
        { type: 'maintenance', room: 1207 },
        { type: 'rushRequest', room: 1203, at: 150 },
        { type: 'extraTowels', at: 0 },
        { type: 'impostor', at: 0 },
      ],
    },
  );
  let state = play(world, initial(world), act.call(), act.service(1201), act.respond('register'), act.respond('refuse'));
  expect(state.minute).toBe(41);
  state = play(world, state, act.service(1202), act.respond('register'), act.service(1204), act.service(1205), act.restock());
  expect(state.minute).toBe(119);
  state = play(world, state, act.service(1206), act.service(1207), act.call(), act.break());
  expect(state.minute).toBe(177);
  state = play(world, state, act.service(1203), act.service(1205), act.service(1206), act.finish());
  expect(state).toMatchObject({ minute: 243, ended: 'returned', violation: false });
  return endedView(world, state);
}

describe('deedsOf：什么都碰上的一班', () => {
  it('照发生的先后，贵宾房和催的房排在最后（按任务单的顺序），线索是那间房的', () => {
    expect(deedsIn(busyShift())).toEqual([
      { kind: 'towels', floor: 12, minutes: 2 },
      { kind: 'wallet', room: 1201, clue: 'threeNightsPlus', minutes: 5 },
      { kind: 'impostor', floor: 12, minutes: 1 },
      { kind: 'item', room: 1202, clue: 'partyOrFamily', minutes: 3 },
      { kind: 'askedLater', room: 1205, clue: 'family', doneAt: 220 },
      { kind: 'shower', room: 1206, clue: 'tourist', doneAt: 235 },
      { kind: 'repair', room: 1207, clue: 'longStay', minutes: 2 },
      { kind: 'rush', room: 1203, clue: 'oneNight', deadline: 225, doneAt: 209 },
      { kind: 'vip', room: 1204, clue: 'oneNight', deadline: 330, doneAt: 105 },
    ]);
  });

  it('违规的一班：别的都不写，只剩没管的那件；登记了的那件也不写', () => {
    const rooms = { 1201: departure({ vipDeadline: 330 }), 1202: departure(), 1203: departure() };
    const events: ScheduledEvent[] = [
      { type: 'extraTowels', at: 0 },
      { type: 'maintenance', room: 1201 },
      { type: 'lostProperty', room: 1202, valuable: true },
      { type: 'lostProperty', room: 1203, valuable: false },
    ];
    const run = (first: string, second: string): Deed['kind'][] =>
      deedsIn(
        shift(rooms, events, [
          act.call(),
          act.service(1201),
          act.service(1202),
          act.respond(first),
          act.service(1203),
          act.respond(second),
        ]),
      ).map(({ kind }) => kind);
    expect(run('register', 'register')).toEqual(['towels', 'repair', 'wallet', 'item', 'vip']);
    expect(run('ignore', 'register')).toEqual(['walletLeft']);
    expect(run('register', 'ignore')).toEqual(['itemLeft']);
    expect(run('ignore', 'ignore')).toEqual(['walletLeft', 'itemLeft']);
  });

  it('日志和任务单对不上（不该发生）：抛错，不拿别的房间顶替', () => {
    const { view, params } = shift({ 1201: departure() }, [{ type: 'lostProperty', room: 1201, valuable: true }], [
      act.call(),
      act.service(1201),
      act.respond('register'),
    ]);
    const others = view.rooms.filter(({ id }) => id !== 1201);
    expect(() => deedsOf({ ...view, rooms: others }, params)).toThrow('留言卡：没有房间 1201');
    const silent = view.log.map((entry) => ({ ...entry, events: [] }));
    expect(() => deedsOf({ ...view, log: silent }, params)).toThrow('留言卡：日志里没有回应的那件事 lostProperty:1201');
  });

  it('不修改 View（深度冻结的照样能用），两次一样', () => {
    const { view, params } = busyShift();
    deepFreeze(view);
    expect(deedsOf(view, params)).toEqual(deedsOf(view, params));
    expect(notesFor(view, params, 'k7m2qx')).toEqual(notesFor(view, params, 'k7m2qx'));
  });
});

/** 能给的卡的编号。 */
function idsIn({ view, params }: Ended, seed = 'k7m2qx'): string[] {
  return notesFor(view, params, seed).map(({ id }) => id);
}

describe('notesFor：能给哪几张', () => {
  it('一件都没有：一张都没有', () => {
    expect(idsIn(shift({ 1201: stayover() }, [], [act.service(1201)]))).toEqual([]);
  });

  it('只给做过的事的卡，卡上的事就是那一件', () => {
    const { view, params } = busyShift();
    const deeds = deedsOf(view, params);
    const notes = notesFor(view, params, 'k7m2qx');
    for (const { id, deed } of notes) {
      expect(deed.kind, id).toBe(noteTags(id).deed);
      expect(deeds, id).toContainEqual(deed);
    }
    expect(new Set(notes.map(({ deed }) => deed.kind))).toEqual(new Set(deeds.map(({ kind }) => kind)));
  });

  it.each<readonly [Clue, readonly string[]]>([
    // 请你晚点再来：孩子刚睡着的只给家庭，开电话会的只给商务，躺了一会儿的给游客和长住。
    ['family', ['askedLater.1']],
    ['business', ['askedLater.2']],
    ['tourist', ['askedLater.3']],
    ['longStay', ['askedLater.3']],
  ])('列了线索的只给那几种房间：请你晚点再来，%s', (clue, ids) => {
    const world = controlledWorld({ 1201: stayover({ clue }) }, {
      params: HOTEL,
      events: [{ type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' }],
    });
    const asked = play(world, initial(world), act.service(1201));
    const state = wrapUp(world, play(world, waitUntil(world, asked, 45), act.service(1201)));
    expect(idsIn(endedView(world, state))).toEqual(ids);
  });

  it('报修：还住着的由那间房写，退了房的由工程部写；失物里孩子的袜子只给聚会或家庭', () => {
    const repair = (setup: RoomSetup): string[] =>
      idsIn(shift({ 1201: setup }, [{ type: 'maintenance', room: 1201 }], [act.call(), act.service(1201)]));
    expect(repair(stayover({ clue: 'business' }))).toEqual(['repair.1', 'repair.2']);
    expect(repair(stayover({ clue: 'longStay' }))).toEqual(['repair.1', 'repair.2']);
    expect(repair(departure({ clue: 'oneNight' }))).toEqual(['repair.3']);
    const item = (clue: Clue): string[] =>
      idsIn(shift({ 1201: departure({ clue }) }, [{ type: 'lostProperty', room: 1201, valuable: false }], [
        act.call(),
        act.service(1201),
        act.respond('register'),
      ]));
    expect(item('partyOrFamily')).toEqual(['item.1', 'item.2', 'item.3']);
    expect(item('oneNight')).toEqual(['item.1', 'item.3']);
  });

  it('请勿打扰房摘牌以后做的，照样算', () => {
    const world = controlledWorld({ 1201: dnd({ clue: 'tourist', dndLiftsAt: 150 }) }, { params: HOTEL, events: [{ type: 'maintenance', room: 1201 }] });
    let state = play(world, waitUntil(world, initial(world), 150), act.call(), act.service(1201));
    state = play(world, state, act.break(), act.finish());
    expect(idsIn(endedView(world, state))).toEqual(['repair.1', 'repair.2']);
  });
});

/** 挑的先后：没管失物的在最前，再是要你自己拿主意的、少见的，贵宾房提前做完最常见，放在最后。 */
const ORDER: readonly NoteDeed[] = [
  'walletLeft',
  'itemLeft',
  'impostor',
  'wallet',
  'rush',
  'askedLater',
  'towels',
  'shower',
  'item',
  'repair',
  'vip',
];

describe('notesFor：先后', () => {
  it('先按事情排，同一件事按目录的先后', () => {
    expect(idsIn(busyShift())).toEqual([
      'impostor.1',
      'impostor.2',
      'wallet.1',
      'wallet.2',
      'rush.1',
      'rush.2',
      'askedLater.1',
      'towels.1',
      'towels.2',
      'towels.3',
      'shower.1',
      'shower.2',
      'item.1',
      'item.2',
      'item.3',
      'repair.1',
      'repair.2',
      'vip.1',
      'vip.2',
      'vip.3',
    ]);
  });

  it('没管两件失物：钱包的在前', () => {
    const ended = shift(
      { 1201: departure(), 1202: departure() },
      [
        { type: 'lostProperty', room: 1201, valuable: false },
        { type: 'lostProperty', room: 1202, valuable: true },
      ],
      [act.call(), act.service(1201), act.respond('ignore'), act.service(1202), act.respond('ignore')],
    );
    expect(idsIn(ended)).toEqual(['walletLeft.1', 'walletLeft.2', 'itemLeft.1', 'itemLeft.2']);
  });

  it('写不写不影响先后：不管哪个种子都是这个顺序', () => {
    const ended = busyShift();
    for (let index = 0; index < 50; index += 1) {
      const kinds = notesFor(ended.view, ended.params, `s${index}`).map(({ deed }) => ORDER.indexOf(deed.kind));
      expect(kinds).toEqual([...kinds].sort((a, b) => a - b));
      expect(kinds).not.toContain(-1);
    }
  });
});

describe('notesFor：客人写不写', () => {
  const SEEDS = Array.from({ length: 2000 }, (_, index) => `seed-${index}`);

  /** 每件事的客人写不写（同一件事只有一位客人时，几张卡都一样）。 */
  function sentBy({ view, params }: Ended, seed: string): Map<NoteDeed, boolean> {
    const sent = new Map<NoteDeed, boolean>();
    for (const note of notesFor(view, params, seed)) {
      const known = sent.get(note.deed.kind);
      if (known !== undefined) expect(note.sent, note.id).toBe(known);
      sent.set(note.deed.kind, note.sent);
    }
    return sent;
  }

  it('多久写一次：送毛巾、钱包、催的房、请你晚点再来、没给人开门约三成半，别的约一成半；两件事各掷各的', () => {
    const ended = busyShift();
    const rates: Readonly<Partial<Record<NoteDeed, number>>> = {
      impostor: 0.35,
      wallet: 0.35,
      rush: 0.35,
      askedLater: 0.35,
      towels: 0.35,
      shower: 0.15,
      item: 0.15,
      repair: 0.15,
      vip: 0.15,
    };
    const all = SEEDS.map((seed) => sentBy(ended, seed));
    const share = (...kinds: readonly NoteDeed[]): number => all.filter((sent) => kinds.every((kind) => sent.get(kind))).length / all.length;
    // 两千个种子，标准差不到 0.011；差到 0.04 就不是碰巧。
    for (const [kind, rate] of Object.entries(rates)) expect(Math.abs(share(kind as NoteDeed) - rate), kind).toBeLessThan(0.04);
    // 各用自己的随机流：两件事一起写的，约是各自的乘积；共用一条流的话就是小的那个。
    expect(Math.abs(share('wallet', 'rush') - 0.35 * 0.35)).toBeLessThan(0.04);
    expect(Math.abs(share('towels', 'askedLater') - 0.35 * 0.35)).toBeLessThan(0.04);
    expect(share('item', 'repair')).toBeLessThan(0.06);
  });

  it('同一间房的两件事也各掷各的：捡到钱包、报了修，一起写的约是乘积，不是小的那个', () => {
    const ended = shift(
      { 1201: departure() },
      [
        { type: 'maintenance', room: 1201 },
        { type: 'lostProperty', room: 1201, valuable: true },
      ],
      [act.call(), act.service(1201), act.respond('register')],
    );
    const both = SEEDS.filter((seed) => {
      const sent = sentBy(ended, seed);
      return sent.get('wallet') === true && sent.get('repair') === true;
    });
    // 乘积是 0.0525，两千个种子的标准差约 0.005；用同一次随机的话是 0.15。
    expect(Math.abs(both.length / SEEDS.length - 0.35 * 0.15)).toBeLessThan(0.02);
  });

  it.each([
    ['钱包', true],
    ['别的失物', false],
  ])('没管失物的一定写：%s', (_name, valuable) => {
    const ended = shift({ 1201: departure() }, [{ type: 'lostProperty', room: 1201, valuable }], [
      act.call(),
      act.service(1201),
      act.respond('ignore'),
    ]);
    for (const seed of SEEDS.slice(0, 200)) {
      expect(notesFor(ended.view, ended.params, seed).map(({ sent }) => sent)).toEqual([true, true]);
    }
  });

  /** 1201、1202 两间商务客人的房间都要报修，照 order 的先后做；events 是其中真的要报修的几间。 */
  const repairs = (order: readonly RoomId[], broken: readonly RoomId[]): Ended =>
    shift(
      { 1201: stayover(), 1202: stayover() },
      broken.map((room) => ({ type: 'maintenance', room })),
      order.map((room) => act.service(room)),
    );
  /** 第一张卡是哪间房的客人，写不写。 */
  const firstOf = ({ view, params }: Ended, seed: string): readonly [RoomId | null, boolean] => {
    const [note] = notesFor(view, params, seed);
    if (note === undefined) throw new Error('测试：一张卡都没有');
    return ['room' in note.deed ? note.deed.room : null, note.sent];
  };

  it('同一件事有两位客人：先给会写的那位；都写、都不写就给先碰上的；写不写跟着房间，和先做哪间、另一间坏没坏无关', () => {
    const alone = { 1201: repairs([1201, 1202], [1201]), 1202: repairs([1201, 1202], [1202]) };
    const both = repairs([1201, 1202], [1201, 1202]);
    const swapped = repairs([1202, 1201], [1201, 1202]);
    const seen = { first: 0, second: 0, both: 0, neither: 0 };
    for (const seed of SEEDS.slice(0, 400)) {
      const [, a] = firstOf(alone[1201], seed);
      const [, b] = firstOf(alone[1202], seed);
      seen[a && b ? 'both' : a ? 'first' : b ? 'second' : 'neither'] += 1;
      expect(firstOf(both, seed), seed).toEqual(a ? [1201, true] : b ? [1202, true] : [1201, false]);
      expect(firstOf(swapped, seed), seed).toEqual(b ? [1202, true] : a ? [1201, true] : [1202, false]);
    }
    expect(seen.first).toBeGreaterThan(20);
    expect(seen.second).toBeGreaterThan(20);
    expect(seen.both).toBeGreaterThan(0);
    expect(seen.neither).toBeGreaterThan(200);
  });

  it('种子不同，写不写就可能不同；同一个种子总是一样', () => {
    const ended = busyShift();
    const patterns = SEEDS.slice(0, 50).map((seed) => JSON.stringify([...sentBy(ended, seed)]));
    expect(new Set(patterns).size).toBeGreaterThan(10);
    expect(SEEDS.slice(0, 50).map((seed) => JSON.stringify([...sentBy(ended, seed)]))).toEqual(patterns);
  });
});

describe('测试用的先后表', () => {
  it('ORDER 正好是目录里的每一件事', () => {
    expect([...ORDER].sort()).toEqual([...new Set(NOTE_IDS.map((id) => noteTags(id).deed))].sort());
  });
});
