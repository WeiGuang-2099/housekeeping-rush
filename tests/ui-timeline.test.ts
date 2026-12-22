/**
 * 时间轴上画什么（src/ui/timelineModel.ts）的单元测试：刻度和整点从参数和开工时刻来，休息的浅色带、14:30 的线和
 * 休息过的那一段，16:00 下面写不写说明（休息那一段的中点离 16:00 不到 NOTE_SPAN 分钟时不写，两侧的边界），
 * 时限的小旗和分行（贵宾的在下面几行，催房的在上面另起的几行；这一档掷得出催房就从开工起留一行），回来时间的小点
 * （带原因），以及 17:00 以后轴的右端。带事件的世界上的休息那一段（加送毛巾停下以后才开始）和三种原因在
 * tests/ui-events.test.tsx。
 * 受控世界里没写到的房间都是整班不摘牌的请勿打扰房（tests/helpers/world.ts），没有时限。
 */

import { describe, expect, it } from 'vitest';
import {
  fromClock,
  initial,
  observe,
  PARAMS,
  type LogEntry,
  type Minute,
  type Params,
  type State,
  type View,
  type World,
} from '../src/engine';
import { LABEL_SPAN, middleOf, NOTE_SPAN, percentOf, timelineModel, type TimelineFlag } from '../src/ui/timelineModel';
import { act, last, play, waitUntil } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze } from './helpers/play';
import { controlledWorld, departure, stayover } from './helpers/world';

function modelAt(world: World, state: State) {
  return timelineModel(observe(world, state), world.params);
}

/** 把 View 里几间房的催房时限换掉（一班至多一次催房，几面催房的旗挤在一起只能这样造）。 */
function withRush(view: View, rush: Record<number, Minute>): View {
  return { ...view, rooms: view.rooms.map((room) => ({ ...room, rushDeadline: rush[room.id] ?? room.rushDeadline })) };
}

describe('刻度', () => {
  it('标准档开工时：轴到 17:00，带字的刻度是开工、10:30、14:30、16:00、17:00，整点从 09:00 起到 16:00', () => {
    const world = controlledWorld({});
    const model = modelAt(world, initial(world));
    expect(model.end).toBe(fromClock('17:00'));
    expect(model.now).toBe(0);
    expect(model.ticks).toEqual([
      { role: 'start', at: 0 },
      { role: 'breakEarliest', at: fromClock('10:30') },
      { role: 'breakLatest', at: fromClock('14:30') },
      { role: 'targetFinish', at: fromClock('16:00') },
      { role: 'hardStop', at: fromClock('17:00') },
    ]);
    expect(model.hours).toEqual(['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'].map(fromClock));
  });

  it('从参数读：ODD_PARAMS 的休息窗口、目标下班和强制下班都换了', () => {
    const world = controlledWorld({}, { params: ODD_PARAMS });
    const model = modelAt(world, initial(world));
    const { shift } = ODD_PARAMS;
    expect(model.end).toBe(shift.hardStop);
    expect(model.ticks.map((tick) => tick.at)).toEqual([
      0,
      shift.breakEarliest,
      shift.breakLatest,
      shift.targetFinish,
      shift.hardStop,
    ]);
    expect(model.breakWindow).toEqual({ from: shift.breakEarliest, to: shift.hardStop });
    expect(model.breakLatest).toBe(shift.breakLatest);
    expect(model.hours.at(-1)).toBeLessThan(shift.hardStop);
  });

  it('17:00 以后还车，轴的右端延到现在', () => {
    const world = controlledWorld({ 1208: stayover() });
    const { shift } = world.params;
    let state = play(world, waitUntil(world, initial(world), shift.breakEarliest), act.break());
    // 在 1208 门口（门位 4）等到 17:00，回服务间还车要走 4 分钟再还 5 分钟。
    state = play(world, state, act.service(1208));
    state = play(world, waitUntil(world, state, shift.hardStop), act.finish());
    expect(state.minute).toBeGreaterThan(shift.hardStop);
    const model = modelAt(world, state);
    expect(model.end).toBe(state.minute);
    expect(model.now).toBe(state.minute);
    expect(percentOf(model.now, model.end)).toBe(100);
  });

  it('percentOf：开工是 0，轴的右端是 100，正中是 50', () => {
    expect(percentOf(0, 510)).toBe(0);
    expect(percentOf(510, 510)).toBe(100);
    expect(percentOf(255, 510)).toBe(50);
  });
});

describe('休息', () => {
  it('还没休息：浅色带从 10:30 到轴的右端，14:30 有线，没有休息过的那一段', () => {
    const world = controlledWorld({});
    const model = modelAt(world, initial(world));
    expect(model.breakWindow).toEqual({ from: PARAMS.standard.shift.breakEarliest, to: model.end });
    expect(model.breakLatest).toBe(PARAMS.standard.shift.breakLatest);
    expect(model.breakTaken).toBeNull();
  });

  it('休息过了：不再画浅色带和 14:30 的线，休息那一段从到达服务间到休息结束', () => {
    const world = controlledWorld({ 1203: stayover() });
    const { shift } = world.params;
    // 做完 1203 停在门位 2，等到 10:28 再回服务间，走 2 分钟，10:30 到达，休息 30 分钟。
    const ready = waitUntil(world, play(world, initial(world), act.service(1203)), shift.breakEarliest - 2);
    const rested = play(world, ready, act.break());
    const model = modelAt(world, rested);
    expect(model.breakWindow).toBeNull();
    expect(model.breakLatest).toBeNull();
    expect(model.breakTaken).toEqual({ from: shift.breakEarliest, to: shift.breakEarliest + shift.breakMinutes });
  });
});

/**
 * 开工时的 View，改成在服务间从 from 休息到 to（日志里只有这一条休息，不经 apply）：用来把休息那一段摆在 16:00 说明的
 * 边界两侧。timelineModel 只读这条日志的开始、步行和结束，和 View 的 breakTaken。
 */
function restedView(world: World, from: Minute, to: Minute): View {
  const view = observe(world, initial(world));
  const service = world.params.layout.servicePoint;
  const entry: LogEntry = {
    start: from,
    end: to,
    from: service,
    to: service,
    action: { type: 'break' },
    outcome: { type: 'breakTaken' },
    walk: 0,
    noticedLifted: [],
    events: [],
  };
  return { ...view, minute: to, breakTaken: true, log: [entry] };
}

describe('16:00 下面写不写说明（targetNote）', () => {
  it('还没休息时写；10:30 休息过了也写（中点 10:45 离 16:00 远）', () => {
    const world = controlledWorld({});
    const { shift } = world.params;
    expect(modelAt(world, initial(world)).targetNote).toBe(true);
    const rested = play(world, waitUntil(world, initial(world), shift.breakEarliest), act.break());
    const model = modelAt(world, rested);
    expect(model.breakTaken).toEqual({ from: shift.breakEarliest, to: shift.breakEarliest + shift.breakMinutes });
    expect(model.targetNote).toBe(true);
  });

  it('休息得很晚（走法合法）：1307 灾难级退房房 407 做完，走回服务间 415 到 445 休息，中点 430 离 16:00 只有 20 分钟，不写', () => {
    const world = controlledWorld({ 1307: departure({ mess: 'disaster' }) });
    const done = play(world, waitUntil(world, play(world, initial(world), act.call()), 351), act.service(1307));
    const rested = play(world, done, act.break());
    expect(last(rested)).toMatchObject({ start: 407, walk: 8, end: 445 });
    const model = modelAt(world, rested);
    expect(model.breakTaken).toEqual({ from: 415, to: 445 });
    expect(model.targetNote).toBe(false);
  });

  it('边界：中点离 16:00 正好 NOTE_SPAN 分钟时写，差 1 分钟就不写；早一侧和晚一侧都查', () => {
    const world = controlledWorld({});
    const { targetFinish, breakMinutes } = world.params.shift;
    expect(NOTE_SPAN).toBe(40);
    const noteAt = (middle: Minute): boolean => {
      const from = middle - breakMinutes / 2;
      return timelineModel(restedView(world, from, from + breakMinutes), world.params).targetNote;
    };
    expect(noteAt(targetFinish - NOTE_SPAN)).toBe(true);
    expect(noteAt(targetFinish - NOTE_SPAN + 1)).toBe(false);
    expect(noteAt(targetFinish)).toBe(false);
    expect(noteAt(targetFinish + NOTE_SPAN - 1)).toBe(false);
    expect(noteAt(targetFinish + NOTE_SPAN)).toBe(true);
  });

  it('从参数读 16:00：ODD_PARAMS 的目标下班是 400，中点 360 写、361 不写（标准档的 16:00 是 450，这两个都写）', () => {
    const odd = controlledWorld({}, { params: ODD_PARAMS });
    const standard = controlledWorld({});
    expect(ODD_PARAMS.shift.targetFinish).toBe(400);
    for (const [world, middle, expected] of [
      [odd, 360, true],
      [odd, 361, false],
      [standard, 360, true],
      [standard, 361, true],
    ] as const) {
      const from = middle - 10;
      expect(timelineModel(restedView(world, from, from + 20), world.params).targetNote, `${middle}`).toBe(expected);
    }
  });

  it('中点按到达服务间的时刻算（开始加步行），不按动作开始的时刻：走 8 分钟，两种算法差 4 分钟，正好落在边界两侧', () => {
    const world = controlledWorld({});
    /** 动作 start 开始、走 8 分钟、休息到 end。 */
    const walkedModel = (start: Minute, end: Minute) => {
      const view = restedView(world, start, end);
      return timelineModel({ ...view, log: view.log.map((entry) => ({ ...entry, walk: 8 })) }, world.params);
    };
    // 388 开始，396 到 426 休息：中点 411，离 16:00 39 分钟，不写（按开始算是 407，离 43 分钟，会写）。
    const early = walkedModel(388, 426);
    expect(early.breakTaken).toEqual({ from: 396, to: 426 });
    expect(early.targetNote).toBe(false);
    // 467 开始，475 到 505 休息：中点 490，离 16:00 40 分钟，写（按开始算是 486，离 36 分钟，不会写）。
    const late = walkedModel(467, 505);
    expect(late.breakTaken).toEqual({ from: 475, to: 505 });
    expect(late.targetNote).toBe(true);
  });

  it('middleOf：两端的平均，可以是半分钟', () => {
    expect(middleOf({ from: 415, to: 445 })).toBe(430);
    expect(middleOf({ from: 120, to: 150 })).toBe(135);
    expect(middleOf({ from: 100, to: 121 })).toBe(110.5);
  });
});

describe('时限的小旗', () => {
  it('每间有贵宾时限的房间一面旗，按时刻排；做没做完、赶不赶得上照实记', () => {
    const world = controlledWorld({
      1202: departure({ vipDeadline: 330 }),
      1204: departure({ vipDeadline: 40 }),
    });
    const start = modelAt(world, initial(world));
    expect(start.flags.map(({ room, kind, at, done, overdue }) => ({ room, kind, at, done, overdue }))).toEqual([
      { room: 1204, kind: 'vip', at: 40, done: false, overdue: false },
      { room: 1202, kind: 'vip', at: 330, done: false, overdue: false },
    ]);
    // 打电话到 2，走到 1204 到 2 + 2 = 4，做到 34：赶上了 40。
    const done = modelAt(world, play(world, initial(world), act.call(), act.service(1204)));
    expect(done.flags[0]).toMatchObject({ room: 1204, done: true, overdue: false });
    const overdue = modelAt(world, waitUntil(world, initial(world), 40));
    expect(overdue.flags[0]).toMatchObject({ room: 1204, done: false, overdue: true });
  });

  it('分行：同一种旗里相差不到 LABEL_SPAN 分钟的放在不同的行，放进编号最小的够远的行', () => {
    const world = controlledWorld({
      1201: departure({ vipDeadline: 270 }),
      1202: departure({ vipDeadline: 270 + LABEL_SPAN / 2 }),
      1203: departure({ vipDeadline: 270 + LABEL_SPAN }),
      1204: departure({ vipDeadline: 270 + (LABEL_SPAN * 3) / 2 }),
    });
    const model = modelAt(world, initial(world));
    const lanes = Object.fromEntries(model.flags.map((flag) => [flag.room, flag.lane]));
    // 1203 离 1201 正好 LABEL_SPAN，回到第 0 行；1204 离第 0 行的 1203 不够远，离第 1 行的 1202 正好够远。
    expect(lanes).toEqual({ 1201: 0, 1202: 1, 1203: 0, 1204: 1 });
    // 贵宾两行，加上开工就给催房留的一行。
    expect(model.lanes).toBe(3);
  });

  it('催房的旗在贵宾的那几行上面另起，自己分行；贵宾的旗不挪行', () => {
    const world = controlledWorld({ 1202: departure({ vipDeadline: 270 }) });
    const start = observe(world, initial(world));
    const view = withRush(start, {
      1201: 270 + LABEL_SPAN / 2,
      1203: 270 + LABEL_SPAN - 1,
      1204: 270 + LABEL_SPAN,
      1205: 270 + LABEL_SPAN * 2,
    });
    const model = timelineModel(view, world.params);
    const lanes = Object.fromEntries(model.flags.map((flag) => [flag.room, flag.lane]));
    // 1204 和 1202 差 LABEL_SPAN，以前会和它放进同一行；现在催房只在贵宾那一行上面排：320、369、370 各占一行，470 回到第一行。
    expect(lanes).toEqual({ 1202: 0, 1201: 1, 1203: 2, 1204: 3, 1205: 1 });
    expect(model.lanes).toBe(4);
    expect(model.flags.filter((flag) => flag.kind === 'rush').map((flag) => flag.room)).toEqual([1201, 1203, 1204, 1205]);
    // 没有催房时贵宾的旗也在第 0 行，行数是贵宾一行加留给催房的一行。
    const before = timelineModel(start, world.params);
    expect(before.flags.map((flag) => [flag.room, flag.lane])).toEqual([[1202, 0]]);
    expect(before.lanes).toBe(2);
  });

  it('一面催房的旗出来，正好落进开工就留着的那一行：行数不变，贵宾的旗不挪行（三档）', () => {
    for (const tier of ['standard', 'tight', 'weekend'] as const) {
      const deadlines = PARAMS[tier].vipDeadlines;
      const world = controlledWorld(
        Object.fromEntries(deadlines.map((deadline, index) => [1201 + index, departure({ vipDeadline: deadline })])),
        { tier },
      );
      const start = observe(world, initial(world));
      const before = timelineModel(start, world.params);
      for (const at of [150, 270, 300, 330, 345]) {
        const after = timelineModel(withRush(start, { 1207: at }), world.params);
        expect(after.lanes, `${tier} ${at}`).toBe(before.lanes);
        expect(after.flags.filter((flag) => flag.kind === 'vip')).toEqual(before.flags);
        expect(after.flags.find((flag) => flag.kind === 'rush')?.lane).toBe(deadlines.length);
      }
    }
  });

  it('同一行里相邻两面旗至少隔 LABEL_SPAN 分钟（三档开工时的贵宾时限）', () => {
    for (const tier of ['standard', 'tight', 'weekend'] as const) {
      const world = controlledWorld(
        Object.fromEntries(PARAMS[tier].vipDeadlines.map((deadline, index) => [1201 + index, departure({ vipDeadline: deadline })])),
        { tier },
      );
      const model = modelAt(world, initial(world));
      expect(model.flags).toHaveLength(PARAMS[tier].vipDeadlines.length);
      const byLane = new Map<number, TimelineFlag[]>();
      for (const flag of model.flags) byLane.set(flag.lane, [...(byLane.get(flag.lane) ?? []), flag]);
      for (const flags of byLane.values()) {
        for (let index = 1; index < flags.length; index++) {
          const [before, after] = [flags[index - 1], flags[index]];
          if (before === undefined || after === undefined) throw new Error('下标越界');
          expect(after.at - before.at).toBeGreaterThanOrEqual(LABEL_SPAN);
        }
      }
      // 三档都掷得出催房：开工就给它留一行。
      expect(model.lanes).toBe(byLane.size + 1);
    }
  });

  it('没有时限时没有旗；掷得出催房（chancePerShift 大于 0）就留一行，掷不出的参数行数是 0', () => {
    const world = controlledWorld({});
    const model = modelAt(world, initial(world));
    expect(model.flags).toEqual([]);
    expect(world.params.events.rushRequest.chancePerShift).toBeGreaterThan(0);
    expect(model.lanes).toBe(1);
    const standard = PARAMS.standard;
    const noRush: Params = {
      ...standard,
      events: { ...standard.events, rushRequest: { ...standard.events.rushRequest, chancePerShift: 0 } },
    };
    const quiet = controlledWorld({}, { params: noRush });
    expect(modelAt(quiet, initial(quiet)).lanes).toBe(0);
    const vip = controlledWorld({ 1201: departure({ vipDeadline: 270 }) }, { params: noRush });
    expect(modelAt(vip, initial(vip)).lanes).toBe(1);
  });
});

describe('回来时间的小点', () => {
  it('敲门被拒的房间在回来时间处一个小点（原因是敲门被拒），做完以后没有', () => {
    const world = controlledWorld({ 1203: stayover({ availableFrom: 100 }) });
    const refused = play(world, initial(world), act.service(1203));
    const model = modelAt(world, refused);
    const comeBack = observe(world, refused).rooms.find((room) => room.id === 1203)?.knownAvailableFrom;
    expect(model.comeBacks).toEqual([{ room: 1203, at: comeBack, cause: 'refused' }]);
    const done = play(world, waitUntil(world, refused, comeBack ?? 0), act.service(1203));
    expect(modelAt(world, done).comeBacks).toEqual([]);
  });
});

describe('纯函数', () => {
  it('不修改深度冻结的 View，同一个 View 两次结果相同', () => {
    const world = controlledWorld({ 1202: departure({ vipDeadline: 270 }) });
    const view = deepFreeze(observe(world, play(world, initial(world), act.call())));
    expect(timelineModel(view, world.params)).toEqual(timelineModel(view, world.params));
  });
});
