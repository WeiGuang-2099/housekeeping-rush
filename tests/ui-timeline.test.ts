/**
 * 时间轴上画什么（src/ui/timelineModel.ts）的单元测试：刻度和整点从参数和开工时刻来，休息的浅色带、14:30 的线和
 * 休息过的那一段，时限的小旗、今天要赶的车和它们怎么分行（贵宾的和车在下面几行，催房的在上面另起的几行；这一档掷得出催房就从
 * 开工起留一行），车什么时候算开走了，回来时间的小点（带原因），轴的右端延到哪里（17:00 以后的车、预览、现在），以及余量那一段
 * 在轴上的位置（gapOf）。带事件的世界上的休息那一段（加送毛巾停下以后才开始）和三种原因在 tests/ui-events.test.tsx。
 * 受控世界里没写到的房间都是整班不摘牌的请勿打扰房（tests/helpers/world.ts），没有时限。今天要赶的车不写明时是 16:00（LINE）。
 */

import { describe, expect, it } from 'vitest';
import {
  fromClock,
  initial,
  observe,
  PARAMS,
  type Minute,
  type Params,
  type State,
  type View,
  type World,
} from '../src/engine';
import { gapOf, LABEL_SPAN, middleOf, percentOf, timelineModel, type TimelineModel } from '../src/ui/timelineModel';
import { act, play, waitUntil } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze, TIERS } from './helpers/play';
import { controlledWorld, departure, HAND_PARAMS, stayover, type RoomSetup } from './helpers/world';

/** 今天要赶的车：16:00。 */
const LINE: Minute = fromClock('16:00');

function modelAt(world: World, state: State, line: Minute = LINE): TimelineModel {
  return timelineModel(observe(world, state), world.params, line);
}

/** 几间带贵宾时限的退房房，从 1201 起按 deadlines 的顺序。 */
function vipRooms(deadlines: readonly Minute[]): Record<number, RoomSetup> {
  return Object.fromEntries(deadlines.map((deadline, index) => [1201 + index, departure({ vipDeadline: deadline })]));
}

/** 把 View 里几间房的催房时限换掉（一班至多一次催房，几面催房的旗挤在一起只能这样造）。 */
function withRush(view: View, rush: Record<number, Minute>): View {
  return { ...view, rooms: view.rooms.map((room) => ({ ...room, rushDeadline: rush[room.id] ?? room.rushDeadline })) };
}

describe('刻度', () => {
  it('标准档开工时：轴到 17:00，带字的刻度是开工、10:30、14:30、17:00（16:00 不再是刻度，由今天要赶的车标着），整点从 09:00 起到 16:00', () => {
    const world = controlledWorld({});
    const model = modelAt(world, initial(world));
    expect(model.end).toBe(fromClock('17:00'));
    expect(model.now).toBe(0);
    expect(model.ticks).toEqual([
      { role: 'start', at: 0 },
      { role: 'breakEarliest', at: fromClock('10:30') },
      { role: 'breakLatest', at: fromClock('14:30') },
      { role: 'hardStop', at: fromClock('17:00') },
    ]);
    expect(model.hours).toEqual(['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'].map(fromClock));
  });

  it('从参数读：ODD_PARAMS 的休息窗口和强制下班都换了', () => {
    const world = controlledWorld({}, { params: ODD_PARAMS });
    const model = modelAt(world, initial(world));
    const { shift } = ODD_PARAMS;
    expect(model.end).toBe(shift.hardStop);
    expect(model.ticks.map((tick) => tick.at)).toEqual([0, shift.breakEarliest, shift.breakLatest, shift.hardStop]);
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

  it('17:00 以后的车（17:20）：轴的右端从开工起就延到它，17:00 的刻度还在 17:00，17:00 也成了轴上的一个整点', () => {
    const world = controlledWorld({});
    const late = fromClock('17:20');
    const model = modelAt(world, initial(world), late);
    expect(model.end).toBe(late);
    expect(model.ticks.at(-1)).toEqual({ role: 'hardStop', at: fromClock('17:00') });
    expect(model.hours.at(-1)).toBe(fromClock('17:00'));
    expect(model.breakWindow?.to).toBe(late);
    expect(percentOf(model.bus.at, model.end)).toBe(100);
  });

  it('预览的动作 17:00 以后才做完时，轴的右端也延到它；车和预览谁晚就到谁，都早于 17:00 时还是 17:00', () => {
    const world = controlledWorld({});
    const view = observe(world, initial(world));
    const endOf = (line: string, until: string | null): Minute =>
      timelineModel(view, world.params, fromClock(line), until === null ? null : fromClock(until)).end;
    expect(endOf('16:00', '17:06')).toBe(fromClock('17:06'));
    expect(endOf('17:20', '17:06')).toBe(fromClock('17:20'));
    expect(endOf('17:20', '17:30')).toBe(fromClock('17:30'));
    expect(endOf('16:00', '16:40')).toBe(fromClock('17:00'));
    expect(endOf('16:00', null)).toBe(fromClock('17:00'));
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
    expect(model.breakWindow).toEqual({ from: HAND_PARAMS.standard.shift.breakEarliest, to: model.end });
    expect(model.breakLatest).toBe(HAND_PARAMS.standard.shift.breakLatest);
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

  it('middleOf（休息那一段的说明写在哪儿）：两端的平均，可以是半分钟', () => {
    expect(middleOf({ from: 415, to: 445 })).toBe(430);
    expect(middleOf({ from: 120, to: 150 })).toBe(135);
    expect(middleOf({ from: 100, to: 121 })).toBe(110.5);
  });
});

/** 一个 model 里分好的行：每间房（或 'bus'）在第几行。 */
function lanesOf(model: TimelineModel): Record<string, number> {
  return { ...Object.fromEntries(model.flags.map((flag) => [flag.room, flag.lane])), bus: model.bus.lane };
}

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

  it('分行：贵宾的旗和要赶的车按时刻放，相差不到 LABEL_SPAN 分钟的放在不同的行，放进编号最小的够远的行', () => {
    expect(LABEL_SPAN).toBe(100);
    // 270、320、370、420，车在 450：370 离 270 正好 100，回到第 0 行；420 离第 0 行的 370 不够远，离第 1 行的 320 正好够远；
    // 车离 370 是 80、离 420 是 30，都不够远，另起第 2 行。
    const world = controlledWorld(vipRooms([270, 320, 370, 420]));
    const model = modelAt(world, initial(world));
    expect(lanesOf(model)).toEqual({ 1201: 0, 1202: 1, 1203: 0, 1204: 1, bus: 2 });
    // 贵宾和车三行，加上开工就给催房留的一行。
    expect(model.lanes).toBe(4);
  });

  it('催房的旗在贵宾和车的那几行上面另起，自己分行；贵宾的旗和车不挪行', () => {
    const world = controlledWorld({ 1202: departure({ vipDeadline: 270 }) });
    const start = observe(world, initial(world));
    const view = withRush(start, {
      1201: 270 + LABEL_SPAN / 2,
      1203: 270 + LABEL_SPAN - 1,
      1204: 270 + LABEL_SPAN,
      1205: 270 + LABEL_SPAN * 2,
    });
    const model = timelineModel(view, world.params, LINE);
    // 贵宾 270 和车 450 隔得够远，都在第 0 行。1204 和 1202 差 LABEL_SPAN，不和它放进同一行：催房只在贵宾那一行上面排，
    // 320、369、370 各占一行，470 回到第一行（和车只差 20 分钟，也不往车那一行放）。
    expect(lanesOf(model)).toEqual({ 1202: 0, bus: 0, 1201: 1, 1203: 2, 1204: 3, 1205: 1 });
    expect(model.lanes).toBe(4);
    expect(model.flags.filter((flag) => flag.kind === 'rush').map((flag) => flag.room)).toEqual([1201, 1203, 1204, 1205]);
    // 没有催房时贵宾的旗也在第 0 行，行数是贵宾和车的一行加留给催房的一行。
    const before = timelineModel(start, world.params, LINE);
    expect(lanesOf(before)).toEqual({ 1202: 0, bus: 0 });
    expect(before.lanes).toBe(2);
  });

  it('一面催房的旗出来，正好落进开工就留着的那一行：行数不变，贵宾的旗和车都不挪行（三档，车挨着时限和离得远都查）', () => {
    for (const tier of TIERS) {
      const world = controlledWorld(vipRooms(PARAMS[tier].vipDeadlines), { tier });
      const start = observe(world, initial(world));
      for (const line of [360, LINE, 530]) {
        const before = timelineModel(start, world.params, line);
        for (const at of [150, 270, 300, 330, 345]) {
          const label = `${tier} ${line} ${at}`;
          const after = timelineModel(withRush(start, { 1207: at }), world.params, line);
          expect(after.lanes, label).toBe(before.lanes);
          expect(after.flags.filter((flag) => flag.kind === 'vip'), label).toEqual(before.flags);
          expect(after.bus, label).toEqual(before.bus);
          expect(after.flags.find((flag) => flag.kind === 'rush')?.lane, label).toBe(before.lanes - 1);
        }
      }
    }
  });

  it('同一行里相邻两面旗（含车）至少隔 LABEL_SPAN 分钟，行号从 0 连着排（三档开工时的贵宾时限，车从 13:30 到 17:20）', () => {
    for (const tier of TIERS) {
      const { vipDeadlines } = PARAMS[tier];
      const world = controlledWorld(vipRooms(vipDeadlines), { tier });
      for (let line = fromClock('13:30'); line <= fromClock('17:20'); line += 10) {
        const model = modelAt(world, initial(world), line);
        const label = `${tier} ${line}`;
        expect(model.flags, label).toHaveLength(vipDeadlines.length);
        const byLane = new Map<number, Minute[]>();
        for (const flag of [...model.flags, model.bus]) byLane.set(flag.lane, [...(byLane.get(flag.lane) ?? []), flag.at]);
        for (const times of byLane.values()) {
          const sorted = [...times].sort((a, b) => a - b);
          sorted.slice(1).forEach((at, index) => {
            expect(at - (sorted[index] ?? at), label).toBeGreaterThanOrEqual(LABEL_SPAN);
          });
        }
        expect([...byLane.keys()].sort((a, b) => a - b), label).toEqual([...byLane.keys()].map((_, index) => index));
        // 三档都掷得出催房：开工就给它留一行。
        expect(model.lanes, label).toBe(byLane.size + 1);
      }
    }
  });

  it('没有时限时没有旗，车占一行；掷得出催房（chancePerShift 大于 0）就再留一行，掷不出的参数不留', () => {
    const world = controlledWorld({});
    const model = modelAt(world, initial(world));
    expect(model.flags).toEqual([]);
    expect(world.params.events.rushRequest.chancePerShift).toBeGreaterThan(0);
    expect(model.lanes).toBe(2);
    const standard = HAND_PARAMS.standard;
    const noRush: Params = {
      ...standard,
      events: { ...standard.events, rushRequest: { ...standard.events.rushRequest, chancePerShift: 0 } },
    };
    const quiet = controlledWorld({}, { params: noRush });
    expect(modelAt(quiet, initial(quiet)).lanes).toBe(1);
    // 270 和车 450 隔得够远，合一行；400 和车只差 50 分钟，车另起一行。
    const vip = controlledWorld({ 1201: departure({ vipDeadline: 270 }) }, { params: noRush });
    expect(modelAt(vip, initial(vip)).lanes).toBe(1);
    const close = controlledWorld({ 1201: departure({ vipDeadline: 400 }) }, { params: noRush });
    expect(modelAt(close, initial(close)).lanes).toBe(2);
  });
});

describe('今天要赶的车', () => {
  it('在它的钟点上；和贵宾的旗按时刻一起排行，时刻相同的排在贵宾后面', () => {
    // 车夹在两面旗中间：270 第 0 行，车 300 离它 30 分钟，第 1 行，330 离两面都不到 100 分钟，第 2 行。
    const between = controlledWorld(vipRooms([270, 330]));
    expect(modelAt(between, initial(between), 300).bus.at).toBe(300);
    expect(lanesOf(modelAt(between, initial(between), 300))).toEqual({ 1201: 0, bus: 1, 1202: 2 });
    // 车比贵宾早：车先放。
    expect(lanesOf(modelAt(between, initial(between), 250))).toEqual({ bus: 0, 1201: 1, 1202: 2 });
    // 同一时刻：贵宾先放。
    const same = controlledWorld(vipRooms([270]));
    expect(lanesOf(modelAt(same, initial(same), 270))).toEqual({ 1201: 0, bus: 1 });
  });

  it('车不算旗：flags 里只有贵宾和催房的，按时刻排', () => {
    const world = controlledWorld(vipRooms([330, 270]));
    const model = modelAt(world, initial(world), 300);
    expect(model.flags.map((flag) => [flag.room, flag.kind, flag.at])).toEqual([
      [1202, 'vip', 270],
      [1201, 'vip', 330],
    ]);
  });

  it('过了它的钟点才算开走了：正好在那一分钟还没走，晚一分钟就走了', () => {
    const world = controlledWorld({});
    const early = waitUntil(world, initial(world), 60);
    expect(modelAt(world, early, 61).bus.gone).toBe(false);
    expect(modelAt(world, early, 60).bus.gone).toBe(false);
    expect(modelAt(world, early, 59).bus.gone).toBe(true);
  });
});

describe('余量那一段（gapOf）', () => {
  it('赶得上：从最早还完车到车，左端就是最早', () => {
    // 最早 380，车 450，轴到 510：左端 380 / 510，宽 70 / 510。
    const gap = gapOf(380, 450, 510);
    expect(gap.left).toBeCloseTo((380 / 510) * 100, 10);
    expect(gap.width).toBeCloseTo((70 / 510) * 100, 10);
    expect(gap.early).toBe(gap.left);
    expect(gap.short).toBe(false);
  });

  it('照预想要晚：在车的右边，从车到最早；正好赶上时宽是 0，不算晚', () => {
    // 最早 470，车 450：左端是车，宽 20 / 510。
    const late = gapOf(470, 450, 510);
    expect(late.left).toBeCloseTo((450 / 510) * 100, 10);
    expect(late.width).toBeCloseTo((20 / 510) * 100, 10);
    expect(late.early).toBeCloseTo((470 / 510) * 100, 10);
    expect(late.short).toBe(true);
    const even = gapOf(450, 450, 510);
    expect(even).toMatchObject({ width: 0, short: false });
    expect(even.early).toBe(even.left);
  });

  it('伸出轴的右端的停在右端：最早晚过轴的右端，"最早"画在 100，宽只到右端；说的那班车也在右端以外时，宽是 0，照样是晚了', () => {
    const over = gapOf(560, 450, 510);
    expect(over.left).toBeCloseTo((450 / 510) * 100, 10);
    expect(over.left + over.width).toBeCloseTo(100, 10);
    expect(over).toMatchObject({ early: 100, short: true });
    expect(gapOf(560, 530, 510)).toEqual({ left: 100, width: 0, early: 100, short: true });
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
    expect(timelineModel(view, world.params, LINE)).toEqual(timelineModel(view, world.params, LINE));
  });
});
