/**
 * 界面推出的房间状态、已知信息、任务单顺序和平面图说明（src/ui/rooms.ts）的单元测试，以及动作栏里上一个动作的结果
 * 用的几个函数：刚开过门、刚敲门被拒、刚打完电话、刚补完货、刚休息完、刚做完赶上时限的贵宾房、刚做完最后一间能做的房间、
 * 这一步在门口看到的摘牌。
 *
 * 受控世界里没写到的房间都是整班不摘牌的请勿打扰房（tests/helpers/world.ts）。起始状态一律由 initial 加一串合法动作
 * 推出来，再 observe 成 View，界面只拿 View 和 params。标准档的几何：12 楼 1201 到 1208 在门位 1 到 4
 * （每两间一个门位，前一间在上排），13 楼 1301 到 1307 在门位 1 到 4；服务间是 12 楼门位 0。同层每个门位 1 分钟。
 * 退房房普通 30 分钟、灾难 48 分钟，续住房普通 15 分钟；打电话 2 分钟（HAND_PARAMS），敲门被拒 1 分钟，补货 5 分钟，休息 30 分钟。
 */

import { describe, expect, it } from 'vitest';
import {
  cleanMinutes,
  initial,
  observe,
  PARAMS,
  recall,
  type Params,
  type RoomId,
  type State,
  type View,
  type World,
} from '../src/engine';
import {
  hungForGood,
  justCalled,
  justDoneAll,
  justNoticed,
  justOpened,
  justRefused,
  justRestocked,
  justRested,
  justVipInTime,
  resultKinds,
  roomFacts,
  roomInfos,
  roomStatus,
  roomTag,
  splitHung,
  taskGroup,
  taskSheetOrder,
  type RoomFact,
  type RoomInfo,
} from '../src/ui/rooms';
import { act, errorOf, last, play, waitUntil } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze } from './helpers/play';
import { controlledWorld, departure, dnd, HAND_PARAMS, stayover } from './helpers/world';

/** 这一刻的 View。 */
function viewAt(world: World, state: State): View {
  return observe(world, state);
}

/** 这一刻某间房的状态和已知信息，和界面一样从 View 推。 */
function infoAt(world: World, state: State, id: RoomId): RoomInfo {
  const view = viewAt(world, state);
  const info = roomInfos(view, world.params, recall(view, world.params)).find((candidate) => candidate.room.id === id);
  if (info === undefined) throw new Error(`View 里没有房间 ${id}`);
  return info;
}

function factsAt(world: World, state: State, id: RoomId): readonly RoomFact[] {
  return infoAt(world, state, id).facts;
}

/** View 里某间房客人告知的回来时间；没有就让测试失败。 */
function comeBackOf(world: World, state: State, id: RoomId): number {
  const room = viewAt(world, state).rooms.find((candidate) => candidate.id === id);
  if (room === undefined || room.knownAvailableFrom === null) throw new Error(`房间 ${id} 没有回来时间`);
  return room.knownAvailableFrom;
}

/** 任务单的房号顺序。 */
function sheetOrder(view: View, world: World): RoomId[] {
  return taskSheetOrder(roomInfos(view, world.params, recall(view, world.params))).map((info) => info.room.id);
}

describe('状态', () => {
  it('开工时：退房房还没报已退、请勿打扰房还不知道摘牌的是 locked，续住房看起来能进是 open', () => {
    const world = controlledWorld({ 1201: departure(), 1203: stayover(), 1205: dnd() });
    const start = initial(world);
    expect(infoAt(world, start, 1201).status).toBe('locked');
    expect(infoAt(world, start, 1203).status).toBe('open');
    expect(infoAt(world, start, 1205).status).toBe('locked');
  });

  it('退房房打电话报了已退就 open，做完是 done', () => {
    const world = controlledWorld({ 1201: departure() });
    const called = play(world, initial(world), act.call());
    expect(infoAt(world, called, 1201).status).toBe('open');
    const cleaned = play(world, called, act.service(1201));
    expect(infoAt(world, cleaned, 1201).status).toBe('done');
  });

  it('请勿打扰房得知摘牌以后 open', () => {
    const world = controlledWorld({ 1205: dnd({ dndLiftsAt: 50 }) });
    const before = play(world, initial(world), act.call());
    expect(infoAt(world, before, 1205).status).toBe('locked');
    const after = play(world, waitUntil(world, before, 50), act.call());
    expect(infoAt(world, after, 1205).status).toBe('open');
  });

  it('客人说了回来时间：到那一刻之前是 later，到了那一刻是 open；之后做完是 done', () => {
    const world = controlledWorld({ 1203: stayover({ availableFrom: 100 }) });
    const refused = play(world, initial(world), act.service(1203));
    const comeBack = comeBackOf(world, refused, 1203);
    expect(comeBack).toBeGreaterThan(refused.minute);
    expect(infoAt(world, refused, 1203).status).toBe('later');
    expect(infoAt(world, waitUntil(world, refused, comeBack - 1), 1203).status).toBe('later');
    const reached = waitUntil(world, refused, comeBack);
    expect(infoAt(world, reached, 1203).status).toBe('open');
    expect(infoAt(world, play(world, reached, act.service(1203)), 1203).status).toBe('done');
  });

  it('roomStatus 只看这间房和现在的时刻：同一间房换个时刻，later 变 open', () => {
    const world = controlledWorld({ 1203: stayover({ availableFrom: 100 }) });
    const refused = play(world, initial(world), act.service(1203));
    const room = infoAt(world, refused, 1203).room;
    const comeBack = comeBackOf(world, refused, 1203);
    expect(roomStatus(room, comeBack - 1)).toBe('later');
    expect(roomStatus(room, comeBack)).toBe('open');
  });
});

describe('已知信息', () => {
  it('贵宾退房房：开工时是时限和还没报已退；报了已退写已退房；做完写完成时刻、脏乱和分钟数', () => {
    const world = controlledWorld({ 1202: departure({ vipDeadline: 270 }) });
    const start = initial(world);
    expect(factsAt(world, start, 1202)).toEqual([{ code: 'vip', deadline: 270, overdue: false }, { code: 'notDeparted' }]);
    const called = play(world, start, act.call());
    expect(factsAt(world, called, 1202)).toEqual([{ code: 'vip', deadline: 270, overdue: false }, { code: 'departed' }]);
    // 打完电话 2 分钟，走到 1202（门位 1）1 分钟，普通退房房 30 分钟。
    const cleaned = play(world, called, act.service(1202));
    expect(factsAt(world, cleaned, 1202)).toEqual([
      { code: 'vip', deadline: 270, overdue: false },
      { code: 'done', at: 33 },
      { code: 'mess', level: 'normal', minutes: 30 },
    ]);
  });

  it('超时：没做完的到了时限就算赶不上，差一分钟还不算；做完的看完成时刻，恰好在时限做完不算超时', () => {
    const late = controlledWorld({ 1202: departure({ vipDeadline: 40 }) });
    const vip = (world: World, state: State): RoomFact | undefined => factsAt(world, state, 1202)[0];
    expect(vip(late, waitUntil(late, initial(late), 39))).toEqual({ code: 'vip', deadline: 40, overdue: false });
    const atDeadline = waitUntil(late, initial(late), 40);
    expect(vip(late, atDeadline)).toEqual({ code: 'vip', deadline: 40, overdue: true });
    expect(vip(late, play(late, atDeadline, act.call(), act.service(1202)))).toEqual({
      code: 'vip',
      deadline: 40,
      overdue: true,
    });
    // 打电话到 2，走到 1202 到 3，做到 33：恰好在时限 33 做完。
    const exact = controlledWorld({ 1202: departure({ vipDeadline: 33 }) });
    const done = play(exact, initial(exact), act.call(), act.service(1202));
    expect(vip(exact, done)).toEqual({ code: 'vip', deadline: 33, overdue: false });
  });

  it('延迟退房写在时限之后、进度之前，带着客人几点走（标准档 12:00，即 210）', () => {
    const world = controlledWorld({ 1204: departure({ lateCheckout: true, availableFrom: 210, vipDeadline: null }) });
    expect(factsAt(world, initial(world), 1204)).toEqual([{ code: 'lateCheckout', at: 210 }, { code: 'notDeparted' }]);
    expect(world.params.checkout.lateCheckout.at).toBe(210);
  });

  it('延迟退房几点走从参数读：改成 12:30（240）就写 240；报了已退、做完以后照样写在最前面；不是延迟退房的不写', () => {
    const base = HAND_PARAMS.standard;
    const params: Params = { ...base, checkout: { ...base.checkout, lateCheckout: { ...base.checkout.lateCheckout, at: 240 } } };
    const world = controlledWorld(
      { 1204: departure({ lateCheckout: true, availableFrom: 240 }), 1201: departure({ availableFrom: 240 }) },
      { params },
    );
    const start = initial(world);
    expect(factsAt(world, start, 1204)).toEqual([{ code: 'lateCheckout', at: 240 }, { code: 'notDeparted' }]);
    expect(factsAt(world, start, 1201)).toEqual([{ code: 'notDeparted' }]);
    // 240 打电话，242 挂断报了已退；走到 1204（门位 2）2 分钟，普通的退房房 30 分钟，274 做完。
    const called = play(world, waitUntil(world, start, 240), act.call());
    expect(factsAt(world, called, 1204)).toEqual([{ code: 'lateCheckout', at: 240 }, { code: 'departed' }]);
    const done = play(world, called, act.service(1204));
    expect(factsAt(world, done, 1204)).toEqual([
      { code: 'lateCheckout', at: 240 },
      { code: 'done', at: 274 },
      { code: 'mess', level: 'normal', minutes: 30 },
    ]);
  });

  it('续住房：没敲过门；敲门被拒写回来时间（原因是敲门被拒）；做完写完成时刻和脏乱', () => {
    const world = controlledWorld({ 1203: stayover({ availableFrom: 100, mess: 'disaster' }) });
    const start = initial(world);
    expect(factsAt(world, start, 1203)).toEqual([{ code: 'notKnocked' }]);
    const refused = play(world, start, act.service(1203));
    const comeBack = comeBackOf(world, refused, 1203);
    expect(factsAt(world, refused, 1203)).toEqual([{ code: 'comeBack', at: comeBack, cause: 'refused' }]);
    const done = play(world, waitUntil(world, refused, comeBack), act.service(1203));
    expect(factsAt(world, done, 1203)).toEqual([
      { code: 'done', at: comeBack + 24 },
      { code: 'mess', level: 'disaster', minutes: 24 },
    ]);
  });

  it('还不知道摘牌的请勿打扰房：开工时还没确认过；路过它的门位记下那一分钟；打电话以后是挂断的时刻', () => {
    const world = controlledWorld({ 1205: dnd(), 1207: stayover() });
    const start = initial(world);
    expect(factsAt(world, start, 1205)).toEqual([{ code: 'stillHung', confirmedAt: null }]);
    // 去 1207（门位 4）的路上第 3 分钟经过 1205 的门位 3，打扫完停在门位 4。
    const passed = play(world, start, act.service(1207));
    expect(factsAt(world, passed, 1205)).toEqual([{ code: 'stillHung', confirmedAt: 3 }]);
    const called = play(world, passed, act.call());
    expect(factsAt(world, called, 1205)).toEqual([{ code: 'stillHung', confirmedAt: called.minute }]);
  });

  it('已知摘牌的请勿打扰房：已摘牌，再像续住房一样写没敲过门或回来时间', () => {
    const world = controlledWorld({ 1205: dnd({ dndLiftsAt: 50, availableFrom: 200 }) });
    const lifted = play(world, waitUntil(world, initial(world), 50), act.call());
    expect(factsAt(world, lifted, 1205)).toEqual([{ code: 'lifted' }, { code: 'notKnocked' }]);
    const refused = play(world, lifted, act.service(1205));
    expect(factsAt(world, refused, 1205)).toEqual([
      { code: 'lifted' },
      { code: 'comeBack', at: comeBackOf(world, refused, 1205), cause: 'refused' },
    ]);
  });

  it('做到一半被 17:00 截断：写已退房、脏乱和总分钟数，再写已做的分钟数', () => {
    const world = controlledWorld({ 1201: departure({ mess: 'disaster' }) });
    const params = world.params;
    let state = play(world, initial(world), act.call());
    state = play(world, waitUntil(world, state, params.shift.breakEarliest), act.break());
    // 走到 1201 要 1 分钟，471 到达，灾难的退房房要 48 分钟，做到 510 停下，做了 39 分钟。
    state = play(world, waitUntil(world, state, params.shift.hardStop - 40), act.service(1201));
    expect(state.minute).toBe(params.shift.hardStop);
    expect(factsAt(world, state, 1201)).toEqual([
      { code: 'departed' },
      { code: 'mess', level: 'disaster', minutes: 48 },
      { code: 'workDone', minutes: 39, total: 48 },
    ]);
  });

  it('续住房做到一半被 17:00 截断：开过门，不再写还没敲过门', () => {
    const world = controlledWorld({ 1203: stayover({ mess: 'disaster' }) });
    const { shift } = world.params;
    let state = play(world, waitUntil(world, initial(world), shift.breakEarliest), act.break());
    // 走到 1203 要 2 分钟，502 到达，灾难的续住房要 24 分钟，做到 510 停下，做了 8 分钟。
    state = play(world, waitUntil(world, state, shift.hardStop - 10), act.service(1203));
    expect(state.minute).toBe(shift.hardStop);
    expect(factsAt(world, state, 1203)).toEqual([
      { code: 'mess', level: 'disaster', minutes: 24 },
      { code: 'workDone', minutes: 8, total: 24 },
    ]);
  });

  it('分钟数从参数读：ODD_PARAMS 下普通的退房房要 50 分钟（标准档 30 分钟）', () => {
    const world = controlledWorld({ 301: departure() }, { params: ODD_PARAMS });
    const done = play(world, initial(world), act.call(), act.service(301));
    const expected = cleanMinutes('departure', 'normal', ODD_PARAMS);
    expect(expected).not.toBe(cleanMinutes('departure', 'normal', HAND_PARAMS.standard));
    expect(factsAt(world, done, 301)).toContainEqual({ code: 'mess', level: 'normal', minutes: expected });
  });

  it('recall 的结果里没有还不知道摘牌的请勿打扰房时抛错：recall 和 View 对不上', () => {
    const world = controlledWorld({ 1205: dnd() });
    const view = viewAt(world, initial(world));
    const room = view.rooms.find((candidate) => candidate.id === 1205);
    if (room === undefined) throw new Error('View 里没有 1205');
    const message = errorOf(() => roomFacts(room, view, world.params, { lastCallAt: null, stillHung: [] }));
    expect(message).toContain('1205');
  });
});

describe('今天不会摘牌了', () => {
  // 标准档摘牌只在 [150, 330) 里的某一分钟，最后一分钟是 329（13:59）。
  const params = HAND_PARAMS.standard;

  it('hungForGood：确认仍挂牌的时刻不早于摘牌时段的最后一分钟才算，差一分钟还不算', () => {
    expect(params.dnd.liftTo).toBe(330);
    expect(hungForGood(328, params)).toBe(false);
    expect(hungForGood(329, params)).toBe(true);
    expect(hungForGood(params.shift.hardStop, params)).toBe(true);
    expect(hungForGood(0, params)).toBe(false);
  });

  it('hungForGood 和定义逐个对照：时段里已经没有晚于确认时刻的分钟；时段从参数读，三档、ODD_PARAMS 和改过的时段都对', () => {
    const shifted: Params = { ...HAND_PARAMS.standard, dnd: { liftChance: 0.5, liftFrom: 60, liftTo: 200 } };
    const single: Params = { ...HAND_PARAMS.standard, dnd: { liftChance: 0.5, liftFrom: 240, liftTo: 241 } };
    for (const candidate of [PARAMS.standard, PARAMS.tight, PARAMS.weekend, ODD_PARAMS, shifted, single]) {
      const { liftFrom, liftTo } = candidate.dnd;
      for (let confirmedAt = -60; confirmedAt <= 600; confirmedAt++) {
        let canStillLift = false;
        for (let minute = liftFrom; minute < liftTo; minute++) if (minute > confirmedAt) canStillLift = true;
        expect(hungForGood(confirmedAt, candidate), `${liftFrom} ${liftTo} ${confirmedAt}`).toBe(!canStillLift);
      }
    }
    // 改过的时段确实和标准档不同，上面的对照才说明是从参数读的。
    expect(hungForGood(199, shifted)).toBe(true);
    expect(hungForGood(199, params)).toBe(false);
  });

  it('路过门位：确认在 13:58 的还说不准，在 13:59 和以后的今天不会摘牌了；没确认过的还说不准；任务单上仍在挂牌那一组', () => {
    // 没写到的房间都是整班不摘牌的请勿打扰房。326 从服务间去 1207（门位 4）：327 到门位 1（1201、1202），
    // 328 到门位 2（1203、1204），329 到门位 3（1205、1206），330 到门位 4，打扫 15 分钟，345 做完时再看一次门位 4（1208）。
    const world = controlledWorld({ 1207: stayover() });
    const state = play(world, waitUntil(world, initial(world), 326), act.service(1207));
    expect(state.minute).toBe(345);
    expect(factsAt(world, state, 1201)).toEqual([{ code: 'stillHung', confirmedAt: 327 }]);
    expect(factsAt(world, state, 1204)).toEqual([{ code: 'stillHung', confirmedAt: 328 }]);
    expect(factsAt(world, state, 1205)).toEqual([{ code: 'hungForGood', confirmedAt: 329 }]);
    expect(factsAt(world, state, 1206)).toEqual([{ code: 'hungForGood', confirmedAt: 329 }]);
    expect(factsAt(world, state, 1208)).toEqual([{ code: 'hungForGood', confirmedAt: 345 }]);
    expect(factsAt(world, state, 1301)).toEqual([{ code: 'stillHung', confirmedAt: null }]);
    const info = infoAt(world, state, 1205);
    expect(info.status).toBe('locked');
    expect(taskGroup(info.room)).toBe('hung');
    const view = viewAt(world, state);
    expect(splitHung(recall(view, world.params), world.params)).toEqual({
      unsure: [1201, 1202, 1203, 1204, 1301, 1302, 1303, 1304, 1305, 1306, 1307],
      forGood: [1205, 1206, 1208],
    });
  });

  it('打电话：挂断在 13:58 的都还说不准，挂断在 13:59 的都今天不会摘牌了；已知摘牌的不在两份里', () => {
    const world = controlledWorld({ 1205: dnd({ dndLiftsAt: 200 }) });
    const early = play(world, waitUntil(world, initial(world), 326), act.call());
    expect(early.minute).toBe(328);
    expect(factsAt(world, early, 1301)).toEqual([{ code: 'stillHung', confirmedAt: 328 }]);
    const late = play(world, waitUntil(world, initial(world), 327), act.call());
    expect(late.minute).toBe(329);
    expect(factsAt(world, late, 1301)).toEqual([{ code: 'hungForGood', confirmedAt: 329 }]);
    expect(factsAt(world, late, 1205)).toEqual([{ code: 'lifted' }, { code: 'notKnocked' }]);
    const others = viewAt(world, late)
      .rooms.filter((room) => room.id !== 1205)
      .map((room) => room.id);
    expect(splitHung(recall(viewAt(world, early), world.params), world.params)).toEqual({ unsure: others, forGood: [] });
    expect(splitHung(recall(viewAt(world, late), world.params), world.params)).toEqual({ unsure: [], forGood: others });
  });

  it('时段从参数读：摘牌时段改到 200 结束，199 挂断的电话就够了', () => {
    const shifted: Params = { ...HAND_PARAMS.standard, dnd: { liftChance: 0.5, liftFrom: 60, liftTo: 200 } };
    const world = controlledWorld({}, { params: shifted });
    const called = play(world, waitUntil(world, initial(world), 197), act.call());
    expect(factsAt(world, called, 1301)).toEqual([{ code: 'hungForGood', confirmedAt: 199 }]);
    const standard = controlledWorld({});
    expect(factsAt(standard, play(standard, waitUntil(standard, initial(standard), 197), act.call()), 1301)).toEqual([
      { code: 'stillHung', confirmedAt: 199 },
    ]);
  });
});

describe('任务单的顺序', () => {
  const world = controlledWorld({
    1201: departure(),
    1202: departure({ vipDeadline: 330 }),
    1203: stayover(),
    1204: departure({ vipDeadline: 270 }),
    1301: stayover(),
  });
  /** 没写到的房间都是还不知道摘牌的请勿打扰房，按 view.rooms 的顺序。 */
  const hungRooms = world.rooms.filter((room) => room.kind === 'dnd').map((room) => room.id);

  it('开工时：有时限的按时限排在最前，其余没做完的按 view.rooms 的顺序，再是还不知道摘牌的请勿打扰房', () => {
    const view = viewAt(world, initial(world));
    expect(sheetOrder(view, world)).toEqual([1204, 1202, 1201, 1203, 1301, ...hungRooms]);
  });

  it('做完的排到最后，按 view.rooms 的顺序：做完的贵宾房不按时限往前或往后挪', () => {
    const state = play(world, initial(world), act.call(), act.service(1203), act.service(1202));
    const view = viewAt(world, state);
    expect(sheetOrder(view, world)).toEqual([1204, 1201, 1301, ...hungRooms, 1202, 1203]);
  });

  it('催房时限也算时限，和贵宾时限一起按时间排', () => {
    const view = viewAt(world, initial(world));
    const withRush: View = {
      ...view,
      rooms: view.rooms.map((room) => (room.id === 1201 ? { ...room, rushDeadline: 300 } : room)),
    };
    expect(sheetOrder(withRush, world)).toEqual([1204, 1201, 1202, 1203, 1301, ...hungRooms]);
  });

  it('分组：做完、有时限、还不知道摘牌、其余', () => {
    const state = play(world, initial(world), act.call(), act.service(1203));
    const rooms = viewAt(world, state).rooms;
    const group = (id: RoomId): string => {
      const room = rooms.find((candidate) => candidate.id === id);
      if (room === undefined) throw new Error(`View 里没有房间 ${id}`);
      return taskGroup(room);
    };
    expect([group(1203), group(1204), group(1205), group(1201)]).toEqual(['done', 'deadline', 'hung', 'todo']);
  });

  it('返回新数组，不修改传入的数组', () => {
    const view = viewAt(world, initial(world));
    const infos = deepFreeze(roomInfos(view, world.params, recall(view, world.params)));
    const ordered = taskSheetOrder(infos);
    expect(ordered).not.toBe(infos);
    expect(infos.map((info) => info.room.id)).toEqual(view.rooms.map((room) => room.id));
  });
});

describe('平面图方块第二行的说明', () => {
  it('此刻 later 的写回来时间，回来时间过了改写线索', () => {
    const world = controlledWorld({ 1203: stayover({ availableFrom: 100, clue: 'family' }) });
    const refused = play(world, initial(world), act.service(1203));
    const comeBack = comeBackOf(world, refused, 1203);
    expect(roomTag(infoAt(world, refused, 1203))).toEqual({ code: 'later', at: comeBack });
    expect(roomTag(infoAt(world, waitUntil(world, refused, comeBack), 1203))).toEqual({ code: 'clue', clue: 'family' });
  });

  it('有贵宾时限的写贵宾时限，有催房时限的写催房时限，贵宾在前；都没有的写线索', () => {
    const world = controlledWorld({ 1202: departure({ vipDeadline: 330 }), 1201: departure({ clue: 'partyOrFamily' }) });
    const view = viewAt(world, initial(world));
    const infos = roomInfos(view, world.params, recall(view, world.params));
    const info = (id: RoomId): RoomInfo => {
      const found = infos.find((candidate) => candidate.room.id === id);
      if (found === undefined) throw new Error(`View 里没有房间 ${id}`);
      return found;
    };
    expect(roomTag(info(1202))).toEqual({ code: 'vip', deadline: 330 });
    expect(roomTag(info(1201))).toEqual({ code: 'clue', clue: 'partyOrFamily' });
    const rush = (base: RoomInfo): RoomInfo => ({ ...base, room: { ...base.room, rushDeadline: 300 } });
    expect(roomTag(rush(info(1201)))).toEqual({ code: 'rush', deadline: 300 });
    expect(roomTag(rush(info(1202)))).toEqual({ code: 'vip', deadline: 330 });
  });
});

describe('justOpened：刚开过门的房间', () => {
  /** View 里某间房的 RoomView。 */
  function roomIn(view: View, id: RoomId): View['rooms'][number] {
    const room = view.rooms.find((candidate) => candidate.id === id);
    if (room === undefined) throw new Error(`View 里没有房间 ${id}`);
    return room;
  }

  it('开工时没有日志：null', () => {
    const world = controlledWorld({ 1203: stayover() });
    expect(justOpened(viewAt(world, initial(world)))).toBeNull();
  });

  it('最后一个动作打扫完一间房：就是那间房在 View 里的样子（同一个对象），做完的时刻和描述都在', () => {
    const world = controlledWorld({ 1203: stayover({ descriptionId: 'stayover.business.normal.1' }), 1207: stayover() });
    const view = viewAt(world, play(world, initial(world), act.service(1207), act.service(1203)));
    const opened = justOpened(view);
    expect(opened).toBe(roomIn(view, 1203));
    expect(opened?.doneAt).not.toBeNull();
    expect(opened?.descriptionId).toBe('stayover.business.normal.1');
  });

  it('最后一个动作做到 17:00 被截断：也是那间房', () => {
    const world = controlledWorld({ 1201: departure({ mess: 'disaster' }) });
    const { breakEarliest, hardStop } = world.params.shift;
    const rested = play(world, waitUntil(world, initial(world), breakEarliest), act.break());
    const cut = play(world, waitUntil(world, rested, hardStop - 40), act.call(), act.service(1201));
    expect(cut.minute).toBe(hardStop);
    const view = viewAt(world, cut);
    expect(justOpened(view)).toBe(roomIn(view, 1201));
    expect(roomIn(view, 1201).doneAt).toBeNull();
  });

  it('最后一个动作敲门被拒：null', () => {
    const world = controlledWorld({ 1203: stayover({ availableFrom: 100 }) });
    expect(justOpened(viewAt(world, play(world, initial(world), act.service(1203))))).toBeNull();
  });

  it('打扫完以后又做了别的动作（等待、打电话）：null', () => {
    const world = controlledWorld({ 1203: stayover() });
    const cleaned = play(world, initial(world), act.service(1203));
    expect(justOpened(viewAt(world, cleaned))).not.toBeNull();
    expect(justOpened(viewAt(world, play(world, cleaned, act.wait(1))))).toBeNull();
    expect(justOpened(viewAt(world, play(world, cleaned, act.call())))).toBeNull();
  });
});

describe('justRefused：刚敲门被拒', () => {
  // 1203 的客人 100 才出门，回来时间按 15 分钟向上取整是 105；1201 开工前已退。
  const world = controlledWorld({ 1201: departure(), 1203: stayover({ availableFrom: 100 }) });

  it('最后一个动作敲门被拒：房号和客人说的回来时间（就是 View 里那间房的 knownAvailableFrom）', () => {
    const refused = play(world, initial(world), act.service(1203));
    expect(justRefused(viewAt(world, refused))).toEqual({ room: 1203, comeBackAt: 105 });
    expect(comeBackOf(world, refused, 1203)).toBe(105);
  });

  it('开工时、打扫完、打电话、被拒以后又做了别的动作（等待）：null', () => {
    const start = initial(world);
    expect(justRefused(viewAt(world, start))).toBeNull();
    expect(justRefused(viewAt(world, play(world, start, act.call())))).toBeNull();
    expect(justRefused(viewAt(world, play(world, start, act.call(), act.service(1201))))).toBeNull();
    expect(justRefused(viewAt(world, play(world, start, act.service(1203), act.wait(1))))).toBeNull();
  });
});

describe('justCalled：刚打完电话', () => {
  // 1201 开工前已退，1202 在 50 退房，1203 延迟退房（12:00）；1305 在 1 摘牌，1306 在 60 摘牌；没写到的整班不摘牌。
  const world = controlledWorld({
    1201: departure(),
    1202: departure({ availableFrom: 50 }),
    1203: departure({ availableFrom: 210, lateCheckout: true }),
    1305: dnd({ dndLiftsAt: 1 }),
    1306: dnd({ dndLiftsAt: 60 }),
  });

  it('只列这通电话新报的房间，各按 view.rooms 的顺序；已经知道的不再报；什么都没报也不是 null', () => {
    const first = play(world, initial(world), act.call());
    expect(justCalled(viewAt(world, first))).toEqual({ departed: [1201], lifted: [1305] });
    const again = play(world, first, act.call());
    expect(justCalled(viewAt(world, again))).toEqual({ departed: [], lifted: [] });
    const later = play(world, waitUntil(world, again, 60), act.call());
    expect(justCalled(viewAt(world, later))).toEqual({ departed: [1202], lifted: [1306] });
    const lunch = play(world, waitUntil(world, later, 210), act.call());
    expect(justCalled(viewAt(world, lunch))).toEqual({ departed: [1203], lifted: [] });
  });

  it('一通电话同时报两间已退：按 view.rooms 的顺序', () => {
    const both = play(world, waitUntil(world, initial(world), 50), act.call());
    expect(justCalled(viewAt(world, both))).toEqual({ departed: [1201, 1202], lifted: [1305] });
  });

  it('开工时、打完电话以后又做了别的动作（等待、打扫）、敲门被拒：null', () => {
    const start = initial(world);
    expect(justCalled(viewAt(world, start))).toBeNull();
    const called = play(world, start, act.call());
    expect(justCalled(viewAt(world, play(world, called, act.wait(1))))).toBeNull();
    expect(justCalled(viewAt(world, play(world, called, act.service(1201))))).toBeNull();
    const knockWorld = controlledWorld({ 1203: stayover({ availableFrom: 100 }) });
    expect(justCalled(viewAt(knockWorld, play(knockWorld, initial(knockWorld), act.service(1203))))).toBeNull();
  });
});

describe('justRestocked：刚补完货', () => {
  // 1203 续住房在门位 2：开工走 2 分钟到，打扫 15 分钟，17 做完，车里剩 7 份；走回服务间 2 分钟，补货 5 分钟，24 补完。
  const world = controlledWorld({ 1203: stayover() });
  const cleaned = play(world, initial(world), act.service(1203));

  it('最后一个动作补货：补完的时刻（就是那条日志的 end）和车里现在的份数（补满了）', () => {
    expect(cleaned.cart).toBe(world.params.cart.capacity - 1);
    const restocked = play(world, cleaned, act.restock());
    expect(last(restocked)).toMatchObject({ start: 17, end: 24, outcome: { type: 'restocked' } });
    expect(justRestocked(viewAt(world, restocked))).toEqual({ at: 24, cart: world.params.cart.capacity });
  });

  it('份数取 View 的 cart：紧档的车装 6 份；把 View 的 cart 换掉，份数跟着换', () => {
    // 开工时就在服务间，车是满的也能补：不用走路，补货 5 分钟。
    const tight = controlledWorld({}, { tier: 'tight' });
    const view = viewAt(tight, play(tight, initial(tight), act.restock()));
    const { capacity, restockMinutes } = tight.params.cart;
    expect(capacity).toBe(6);
    expect(justRestocked(view)).toEqual({ at: restockMinutes, cart: 6 });
    expect(justRestocked({ ...view, cart: 3 })).toEqual({ at: restockMinutes, cart: 3 });
  });

  it('开工时、打扫、打电话、休息、补完货以后又做了别的动作（等待）：null', () => {
    const start = initial(world);
    expect(justRestocked(viewAt(world, start))).toBeNull();
    expect(justRestocked(viewAt(world, cleaned))).toBeNull();
    expect(justRestocked(viewAt(world, play(world, start, act.call())))).toBeNull();
    const rested = play(world, waitUntil(world, start, world.params.shift.breakEarliest), act.break());
    expect(justRestocked(viewAt(world, rested))).toBeNull();
    expect(justRestocked(viewAt(world, play(world, cleaned, act.restock(), act.wait(1))))).toBeNull();
  });
});

describe('justRested：刚休息完', () => {
  const world = controlledWorld({ 1203: stayover() });
  const { breakEarliest, breakLatest, breakMinutes } = world.params.shift;

  it('最后一个动作休息：休息完的时刻，就是那条日志的 end；在服务间原地休息、从门口走回来都一样', () => {
    const here = play(world, waitUntil(world, initial(world), breakEarliest), act.break());
    expect(last(here)).toMatchObject({ walk: 0, end: breakEarliest + breakMinutes, outcome: { type: 'breakTaken' } });
    expect(justRested(viewAt(world, here))).toBe(breakEarliest + breakMinutes);
    // 做完 1203 停在门位 2：118 出发，120 到服务间，休息到 150。
    const atDoor = waitUntil(world, play(world, initial(world), act.service(1203)), breakEarliest - 2);
    const walked = play(world, atDoor, act.break());
    expect(last(walked)).toMatchObject({ walk: 2, end: breakEarliest + breakMinutes });
    expect(justRested(viewAt(world, walked))).toBe(breakEarliest + breakMinutes);
  });

  it('14:30 起只能休息时才去：休息完是 15:00，取的是日志的 end', () => {
    const forced = play(world, waitUntil(world, initial(world), breakLatest), act.break());
    expect(justRested(viewAt(world, forced))).toBe(breakLatest + breakMinutes);
    expect(breakLatest + breakMinutes).toBe(390);
  });

  it('开工时、补货、等待、休息完以后又做了别的动作（等待）：null', () => {
    const start = initial(world);
    expect(justRested(viewAt(world, start))).toBeNull();
    expect(justRested(viewAt(world, play(world, start, act.restock())))).toBeNull();
    expect(justRested(viewAt(world, play(world, start, act.wait(1))))).toBeNull();
    const rested = play(world, waitUntil(world, start, breakEarliest), act.break());
    expect(justRested(viewAt(world, play(world, rested, act.wait(1))))).toBeNull();
  });
});

describe('justVipInTime：刚做完一间赶上时限的贵宾房', () => {
  // 1201 是贵宾退房房，开工前已退：开工先打电话（2 分钟），走到门位 1（3），打扫 30 分钟，33（09:03）做完。1203 是普通的续住房。
  const vipAt = (deadline: number): World => controlledWorld({ 1201: departure({ vipDeadline: deadline }), 1203: stayover() });
  const cleanVip = (world: World): State => play(world, initial(world), act.call(), act.service(1201));

  it('比时限早做完：房号、时限和早了几分钟', () => {
    const world = vipAt(270);
    const state = cleanVip(world);
    expect(last(state)).toMatchObject({ end: 33, outcome: { type: 'cleaned', room: 1201 } });
    expect(justVipInTime(viewAt(world, state))).toEqual({ room: 1201, deadline: 270, early: 237 });
  });

  it('正好在时限做完也算赶上（score 的口径：不晚于时限就不罚），早 0 分钟；晚 1 分钟是 null', () => {
    const onTime = vipAt(33);
    expect(justVipInTime(viewAt(onTime, cleanVip(onTime)))).toEqual({ room: 1201, deadline: 33, early: 0 });
    const late = vipAt(32);
    expect(justVipInTime(viewAt(late, cleanVip(late)))).toBeNull();
  });

  it('开工时、做完的不是贵宾房、做完贵宾房以后又做了别的动作：null', () => {
    const world = vipAt(270);
    const start = initial(world);
    expect(justVipInTime(viewAt(world, start))).toBeNull();
    expect(justVipInTime(viewAt(world, play(world, start, act.service(1203))))).toBeNull();
    expect(justVipInTime(viewAt(world, play(world, cleanVip(world), act.wait(1))))).toBeNull();
    // 贵宾房先做完，接着做的是普通房：说的是最后做完的那一间。
    expect(justVipInTime(viewAt(world, play(world, cleanVip(world), act.service(1203))))).toBeNull();
  });
});

describe('justDoneAll：刚做完最后一间能做的房间', () => {
  // 受控世界里没写到的房间都是整班不摘牌的请勿打扰房：只写一间续住房 1207，做完它就只剩还挂着牌的。
  const idsBut = (world: World, ...done: RoomId[]): RoomId[] =>
    world.rooms.map((room) => room.id).filter((id) => !done.includes(id));
  /** 按 resultLines 的用法：同一个 View 的 recall 结果。 */
  const doneAllAt = (world: World, state: State) => {
    const view = viewAt(world, state);
    return justDoneAll(view, world.params, recall(view, world.params));
  };

  it('做完最后一间：房间总数，剩下还不知道摘牌的请勿打扰房按 view.rooms 的顺序；早上看到的都说不准', () => {
    const world = controlledWorld({ 1207: stayover() });
    const state = play(world, initial(world), act.service(1207));
    expect(doneAllAt(world, state)).toEqual({ total: 15, unsure: idsBut(world, 1207), forGood: [] });
    const view = viewAt(world, state);
    expect(doneAllAt(world, state)?.unsure).toEqual(view.rooms.filter((room) => room.id !== 1207).map((room) => room.id));
  });

  it('按确认仍挂牌的时刻分两份：13:59 以后看到的今天不会摘牌了，没看过的说不准（和收工预览一个分法）', () => {
    const world = controlledWorld({ 1207: stayover() });
    const { breakEarliest } = world.params.shift;
    const { liftTo } = world.params.dnd;
    // 休息过，14:00 才去做 1207：路上和门口看到 12 楼那几间时已过 13:59；13 楼的没打电话、没去过。
    const rested = play(world, waitUntil(world, initial(world), breakEarliest), act.break());
    const state = play(world, waitUntil(world, rested, liftTo), act.service(1207));
    const left = idsBut(world, 1207);
    expect(doneAllAt(world, state)).toEqual({
      total: 15,
      unsure: left.filter((id) => id > 1300),
      forGood: left.filter((id) => id < 1300),
    });
    // 电话正好 13:59 挂断：13 楼的也确认了，全都今天不会摘牌了。
    const called = play(world, waitUntil(world, rested, liftTo - 1 - world.params.callMinutes), act.call(), act.service(1207));
    expect(doneAllAt(world, called)).toEqual({ total: 15, unsure: [], forGood: left });
    // 早一分钟挂断（13:58）：13 楼的还说不准。
    const early = play(world, waitUntil(world, rested, liftTo - 2 - world.params.callMinutes), act.call(), act.service(1207));
    expect(doneAllAt(world, early)?.unsure).toEqual(left.filter((id) => id > 1300));
  });

  it('还有能做的房间是 null：没做的续住房、没报已退的退房房、已经知道摘了牌的请勿打扰房都算能做的', () => {
    const two = controlledWorld({ 1203: stayover(), 1207: stayover() });
    const first = play(two, initial(two), act.service(1207));
    expect(doneAllAt(two, first)).toBeNull();
    expect(doneAllAt(two, play(two, first, act.service(1203)))).toEqual({
      total: 15,
      unsure: idsBut(two, 1203, 1207),
      forGood: [],
    });
    // 1201 开工前就退了房，但没打电话，玩家不知道：照样是能做的（先打电话）。
    const unflagged = controlledWorld({ 1201: departure(), 1207: stayover() });
    expect(doneAllAt(unflagged, play(unflagged, initial(unflagged), act.service(1207)))).toBeNull();
    // 1301 在 1 摘牌，等到 1 再打电话就知道了：摘了牌、还没做，是能做的。
    const lifted = controlledWorld({ 1301: dnd({ dndLiftsAt: 1 }), 1207: stayover() });
    const known = play(lifted, waitUntil(lifted, initial(lifted), 1), act.call(), act.service(1207));
    expect(viewAt(lifted, known).rooms.find((room) => room.id === 1301)?.dndLifted).toBe(true);
    expect(doneAllAt(lifted, known)).toBeNull();
  });

  it('已经摘了牌、玩家还不知道的请勿打扰房，照 View 算还不知道摘牌，列在说不准的里面', () => {
    // 1301 在 1 摘牌；不打电话，只在 12 楼做 1207，不经过 13 楼。
    const world = controlledWorld({ 1301: dnd({ dndLiftsAt: 1 }), 1207: stayover() });
    const state = play(world, waitUntil(world, initial(world), 1), act.service(1207));
    expect(doneAllAt(world, state)).toEqual({ total: 15, unsure: idsBut(world, 1207), forGood: [] });
    expect(doneAllAt(world, state)?.unsure).toContain(1301);
  });

  it('开工时、做完以后又做了别的动作、做到 17:00 停下：null', () => {
    const world = controlledWorld({ 1207: stayover() });
    const { breakEarliest, hardStop } = world.params.shift;
    const start = initial(world);
    expect(doneAllAt(world, start)).toBeNull();
    expect(doneAllAt(world, play(world, start, act.service(1207), act.wait(1)))).toBeNull();
    // 休息过，17:00 前 5 分钟才去做 1207：4 分钟到门口，做 1 分钟到 17:00 停下，没做完。
    const rested = play(world, waitUntil(world, start, breakEarliest), act.break());
    const cut = play(world, waitUntil(world, rested, hardStop - 5), act.service(1207));
    expect(last(cut).outcome).toMatchObject({ type: 'interrupted', room: 1207 });
    expect(doneAllAt(world, cut)).toBeNull();
  });

  it('房间总数从 View 读：ODD_PARAMS 的楼层不是 15 间', () => {
    const world = controlledWorld({ 301: departure() }, { params: ODD_PARAMS });
    const state = play(world, initial(world), act.call(), act.service(301));
    expect(world.rooms.length).not.toBe(15);
    expect(doneAllAt(world, state)).toEqual({ total: world.rooms.length, unsure: idsBut(world, 301), forGood: [] });
  });
});

describe('justNoticed：这一步在门口看到摘牌的请勿打扰房', () => {
  /** View 里某间房是不是已知摘牌。 */
  function liftedIn(view: View, id: RoomId): boolean {
    const room = view.rooms.find((candidate) => candidate.id === id);
    if (room === undefined) throw new Error(`View 里没有房间 ${id}`);
    return room.dndLifted;
  }

  // 1205（门位 3）在 150 摘牌，1206、1207 是续住房（门位 3、4）；没写到的房间整班不摘牌。
  const world = controlledWorld({ 1205: dnd({ dndLiftsAt: 150 }), 1206: stayover(), 1207: stayover() });

  it('开工时没有日志：空的；在服务间等到摘牌也看不到（服务间没有房间）', () => {
    expect(justNoticed(viewAt(world, initial(world)))).toEqual([]);
    expect(justNoticed(viewAt(world, waitUntil(world, initial(world), 155)))).toEqual([]);
  });

  it('路过：150 从服务间去 1207，153 经过 1205 的门位 3 看到它摘牌了，View 里它是已摘牌；做了下一个动作就没有了', () => {
    const before = waitUntil(world, initial(world), 150);
    expect(liftedIn(viewAt(world, before), 1205)).toBe(false);
    const passed = play(world, before, act.service(1207));
    expect(last(passed).outcome).toMatchObject({ type: 'cleaned', room: 1207 });
    const view = viewAt(world, passed);
    expect(justNoticed(view)).toEqual([1205]);
    expect(liftedIn(view, 1205)).toBe(true);
    expect(justNoticed(viewAt(world, play(world, passed, act.wait(1))))).toEqual([]);
  });

  it('停留：在 1206 门口等到 150，最后一次等待结束时看到；140 去打扫 1206，158 做完时看到对门的 1205', () => {
    // 开工去 1206：3 到门口，18 做完，原地等到 150。
    const waited = waitUntil(world, play(world, initial(world), act.service(1206)), 150);
    expect(last(waited).outcome.type).toBe('waited');
    expect(justNoticed(viewAt(world, waited))).toEqual([1205]);
    // 140 出发，143 到门口（1205 还没摘），158 做完。
    const cleaned = play(world, waitUntil(world, initial(world), 140), act.service(1206));
    expect(last(cleaned)).toMatchObject({ end: 158, outcome: { type: 'cleaned', room: 1206 } });
    expect(justNoticed(viewAt(world, cleaned))).toEqual([1205]);
  });

  it('几间：按 view.rooms 的顺序，不按看到的先后；补货走回服务间的路上看到的也算', () => {
    // 同 rules.service.test.ts：1201（门位 1）和 1205（门位 3）都在 170 摘牌。150 去 1208，169 做完，等 1 分钟到 170；
    // 回服务间补货：171 经过门位 3 看到 1205，173 经过门位 1 看到 1201。
    const two = controlledWorld({ 1201: dnd({ dndLiftsAt: 170 }), 1205: dnd({ dndLiftsAt: 170 }), 1208: stayover() });
    const state = play(two, waitUntil(two, initial(two), 150), act.service(1208), act.wait(1), act.restock());
    expect(last(state).outcome.type).toBe('restocked');
    const view = viewAt(two, state);
    expect(justNoticed(view)).toEqual([1201, 1205]);
    expect([liftedIn(view, 1201), liftedIn(view, 1205)]).toEqual([true, true]);
  });

  it('打电话报的摘牌不在这里（在 justCalled 里）：在 1206 门口打电话，挂断时的门位观察不再记它', () => {
    // 开工去 1206，18 做完，原地等到 148 打电话，150 挂断。
    const atDoor = waitUntil(world, play(world, initial(world), act.service(1206)), 148);
    const view = viewAt(world, play(world, atDoor, act.call()));
    expect(justCalled(view)).toEqual({ departed: [], lifted: [1205] });
    expect(justNoticed(view)).toEqual([]);
  });
});

describe('resultKinds：上一个动作的结果有哪几句', () => {
  /** 按 resultLines 的用法：同一个 View 的 recall 结果。 */
  const kindsAt = (world: World, state: State) => {
    const view = viewAt(world, state);
    return resultKinds(view, world.params, recall(view, world.params));
  };

  it('开工、等待、收工还车：没有动作本身的结果', () => {
    const world = controlledWorld({ 1207: stayover() });
    const start = initial(world);
    expect(kindsAt(world, start)).toEqual([]);
    expect(kindsAt(world, play(world, start, act.wait(3)))).toEqual([]);
    const rested = play(world, waitUntil(world, start, world.params.shift.breakEarliest), act.break());
    const ended = play(world, play(world, rested, act.service(1207)), act.finish());
    expect(ended.ended).toBe('returned');
    expect(kindsAt(world, ended)).toEqual([]);
  });

  it('开门的打扫是开门看到（不管有没有描述，做到 17:00 停下的也是）；敲门被拒、电话、补货、休息各一种', () => {
    const world = controlledWorld({ 1201: departure(), 1203: stayover({ availableFrom: 100 }), 1208: stayover(), 1307: departure() });
    const start = initial(world);
    expect(kindsAt(world, play(world, start, act.service(1208)))).toEqual(['opened']);
    expect(kindsAt(world, play(world, start, act.service(1203)))).toEqual(['refused']);
    expect(kindsAt(world, play(world, start, act.call()))).toEqual(['called']);
    expect(kindsAt(world, play(world, start, act.call(), act.call()))).toEqual(['called']);
    expect(kindsAt(world, play(world, start, act.restock()))).toEqual(['restocked']);
    expect(kindsAt(world, play(world, waitUntil(world, start, world.params.shift.breakEarliest), act.break()))).toEqual([
      'rested',
    ]);
    // 1307 是 13 楼门位 4 的退房房：16:30 打电话问到已退，过去开门，做到 17:00 停下。
    const rested = play(world, waitUntil(world, start, world.params.shift.breakEarliest), act.break());
    const late = play(world, waitUntil(world, rested, world.params.shift.hardStop - 30), act.call(), act.service(1307));
    expect(last(late).outcome).toMatchObject({ type: 'interrupted', room: 1307 });
    expect(kindsAt(world, late)).toEqual(['opened']);
  });

  it('先后：动作本身的结果，再是贵宾、做完最后一间、在门口看到的摘牌', () => {
    // 1201 是贵宾退房房，13:00 的时限，开工前已退，是唯一能做的房间：做完它既赶上时限，又是最后一间。
    const vip = controlledWorld({ 1201: departure({ vipDeadline: 270 }) });
    expect(kindsAt(vip, play(vip, initial(vip), act.call(), act.service(1201)))).toEqual(['opened', 'vipInTime', 'doneAll']);
    // 同 justNoticed：150 从服务间去 1207，153 经过门位 3 看到 1205 摘牌，还有能做的 1205，不是最后一间。
    const lift = controlledWorld({ 1205: dnd({ dndLiftsAt: 150 }), 1207: stayover() });
    expect(kindsAt(lift, play(lift, waitUntil(lift, initial(lift), 150), act.service(1207)))).toEqual(['opened', 'noticed']);
  });
});

describe('roomInfos', () => {
  it('按 view.rooms 的顺序，每间一项，状态和已知信息与单独推的相同；不修改深度冻结的 View', () => {
    const world = controlledWorld({ 1201: departure(), 1203: stayover() });
    const view = deepFreeze(viewAt(world, play(world, initial(world), act.call())));
    const memory = recall(view, world.params);
    const infos = roomInfos(view, world.params, memory);
    expect(infos.map((info) => info.room)).toEqual(view.rooms);
    for (const info of infos) {
      expect(info.status).toBe(roomStatus(info.room, view.minute));
      expect(info.facts).toEqual(roomFacts(info.room, view, world.params, memory));
    }
  });
});
