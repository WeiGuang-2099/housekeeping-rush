/**
 * 主界面四个部件、赶车的那一条和主界面的渲染测试：在 Node 里用 react-dom/server 渲染成 HTML 字符串，查要显示的东西都显示了、
 * 文字取自语言包（src/content/zh/ui.ts）、数值取自参数。状态和已知信息怎么推的在 tests/ui-rooms.test.ts，
 * 时间轴和平面图的位置在 tests/ui-timeline.test.ts 和 tests/ui-floor-geometry.test.ts，余量在 tests/ui-slack.test.ts，把握和
 * 定成败的门在 tests/ui-bus.test.ts 和 tests/ui-door.test.ts，这里只查画出来的结果和主界面怎么把它们接起来。
 * 班次结束以后动作栏的"看结算"也在这里；结算页和轨迹图的渲染在 tests/ui-settlement-render.test.tsx。
 * 主界面每画一次都要照 View 抽样算把握，抽不出来的局面（客人出门的时刻不在线索的时段里……）会抛错，所以画主界面的受控世界，
 * 隐藏信息都写在公开的时段以内。
 * 受控世界里没写到的房间都是整班不摘牌的请勿打扰房（tests/helpers/world.ts）。
 * 这里不套 LanguageProvider，用的是 context 的默认值（中文）；切换语言和测试语言包的渲染在 tests/ui-language.test.tsx。
 */

import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { zhUi } from '../src/content/zh/ui';
import {
  initial,
  observe,
  PARAMS,
  recall,
  toClock,
  type Action,
  type Params,
  type State,
  type View,
  type World,
} from '../src/engine';
import { allRooms } from '../src/engine/layout';
import { ActionBar, type DoorNews } from '../src/ui/ActionBar';
import { busBar, type BusBar as Bar } from '../src/ui/bus';
import { BusBar } from '../src/ui/BusBar';
import { Cart } from '../src/ui/Cart';
import { FloorPlan } from '../src/ui/FloorPlan';
import { Guide } from '../src/ui/Guide';
import { floorGeometry, placePoint } from '../src/ui/floorGeometry';
import { clueLines, guideRoomText } from '../src/ui/format';
import { previewAction } from '../src/ui/preview';
import { roomInfos, taskGroup, taskSheetOrder } from '../src/ui/rooms';
import { ShiftScreen } from '../src/ui/ShiftScreen';
import { TaskSheet } from '../src/ui/TaskSheet';
import { Timeline, type TimelineProps } from '../src/ui/Timeline';
import { percentOf, timelineModel } from '../src/ui/timelineModel';
import { quietWorld, readyAt } from './helpers/bus';
import { act, last, play, waitUntil } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze, TIERS } from './helpers/play';
import { controlledWorld, departure, dnd, HAND_PARAMS, stayover } from './helpers/world';

type Widget = (props: { view: View; params: Params }) => ReactElement;

/** 用 world 这一刻的 View 渲染一个部件。View 先深度冻结：部件不能修改它。 */
function render(Component: Widget, world: World, state: State): string {
  return renderToStaticMarkup(<Component view={deepFreeze(observe(world, state))} params={world.params} />);
}

/** 今天要赶的车：16:00。规则里它由开工的 View 抽样定（bus.ts 的 todaysBus），画出来的样子只要一个合理的钟点。 */
const LINE = 450;

/** 用 world 这一刻的 View 渲染时间轴，gap 是余量那一段。 */
function renderTimeline(world: World, state: State, gap: TimelineProps['gap'] = null): string {
  return renderToStaticMarkup(
    <Timeline view={deepFreeze(observe(world, state))} params={world.params} line={LINE} gap={gap} />,
  );
}

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;

/**
 * 用 world 这一刻的 View 渲染主界面，selected 是正在预览的动作。before 是上一步的状态；不给就和开工一样没有上一步：不写刚才
 * 变了几分钟，也没有定成败的门那一句。
 */
function renderScreen(world: World, state: State, selected: Action | null = null, before: State | null = null): string {
  return renderToStaticMarkup(
    <ShiftScreen
      view={deepFreeze(observe(world, state))}
      before={before === null ? null : deepFreeze(observe(world, before))}
      params={world.params}
      selected={selected}
      line={LINE}
      onSelect={ignore}
      onCancel={ignore}
      onConfirm={ignore}
    />,
  );
}

/** 带 data-room 的元素按出现顺序的房号。 */
function roomsIn(html: string): number[] {
  return [...html.matchAll(/data-room="(\d+)"/g)].map((match) => Number(match[1]));
}

/** 任务单里某一行的 HTML。 */
function rowOf(html: string, room: number): string {
  const match = new RegExp(`<tr[^>]*data-room="${room}"[\\s\\S]*?</tr>`).exec(html);
  if (match === null) throw new Error(`任务单里没有 ${room} 这一行`);
  return match[0];
}

/** 任务单里的行，按出现的顺序：房间那一行是房号，摘牌时段那一行是 'lift'。 */
function sheetRowsIn(html: string): (number | 'lift')[] {
  return [...html.matchAll(/<tr class="(?:ts-row [^"]*" data-room="(\d+)"|ts-group-note")/g)].map((match) =>
    match[1] === undefined ? 'lift' : Number(match[1]),
  );
}

function count(html: string, pattern: RegExp): number {
  return [...html.matchAll(pattern)].length;
}

/** 任务单某一行已知信息那一格里的 HTML（不含 td 本身）。 */
function factsCellOf(html: string, room: number): string {
  const match = /<td class="ts-facts">([\s\S]*?)<\/td>/.exec(rowOf(html, room));
  if (match?.[1] === undefined) throw new Error(`任务单 ${room} 那一行没有已知信息那一格`);
  return match[1];
}

/** 已知信息那一格先是一条以上的已知信息，最后是房间描述：已知信息写完才接描述（index.css 让 .ts-desc 另起一行）。 */
const FACTS_THEN_DESCRIPTION = /^(?:<span class="ts-fact [^"]*">[^<]*<\/span>)+<span class="ts-desc">[^<]*<\/span>$/;

/**
 * 做完的房间折成一行（TaskSheet.tsx 的 FoldedFacts）：已知信息那一格是一个收着的 details，summary 里是几点做完，
 * 超了时的贵宾、催房时限在它前面；后面是别的已知信息，有描述的最后是描述。
 */
const FOLDED =
  /^<details class="ts-more"><summary>(?:<span class="ts-fact is-(?:vip|rush)">[^<]*<\/span>)*<span class="ts-fact is-done">[^<]*<\/span><\/summary>(?:<span class="ts-fact [^"]*">[^<]*<\/span>)+(?:<span class="ts-desc">[^<]*<\/span>)?<\/details>$/;

/** 平面图上某间房方块第二行的字：房型简称和说明，去掉标签，中间隔一个空格。 */
function tagOf(html: string, room: number): string {
  const start = html.indexOf(`data-room="${room}" data-status=`);
  if (start < 0) throw new Error(`平面图上没有 ${room}`);
  const match = /<text class="fp-room-tag"[^>]*>([\s\S]*?)<\/text>/.exec(html.slice(start));
  if (match?.[1] === undefined) throw new Error(`${room} 的方块里没有第二行`);
  return match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

describe('任务单', () => {
  const world = controlledWorld({
    1201: departure({ clue: 'threeNightsPlus' }),
    1202: departure({ vipDeadline: 270 }),
    1203: stayover({ availableFrom: 100, clue: 'tourist' }),
    1205: dnd({ clue: 'longStay' }),
    1207: stayover(),
  });

  it('开工时：标题、还没打过电话；每间房一行，顺序同 taskSheetOrder；每行有房号、房型、线索和已知信息', () => {
    const start = initial(world);
    const html = render(TaskSheet, world, start);
    expect(html).toContain(zhUi.taskSheet.title);
    expect(html).toContain(zhUi.taskSheet.noCallYet);
    const view = observe(world, start);
    const ordered = taskSheetOrder(roomInfos(view, world.params, recall(view, world.params)));
    expect(roomsIn(html)).toEqual(ordered.map((info) => info.room.id));
    expect(count(html, /<tr class="ts-row /g)).toBe(view.rooms.length);
    expect(count(html, /<tr /g)).toBe(view.rooms.length + 1);
    const vipRow = rowOf(html, 1202);
    for (const text of ['1202', zhUi.kind.departure, zhUi.clue.oneNight, zhUi.taskSheet.vip(toClock(270), false), zhUi.taskSheet.notDeparted]) {
      expect(vipRow).toContain(text);
    }
    expect(rowOf(html, 1201)).toContain(zhUi.clue.threeNightsPlus);
    expect(rowOf(html, 1203)).toContain(zhUi.taskSheet.notKnocked);
    expect(rowOf(html, 1205)).toContain(zhUi.kind.dnd);
    expect(rowOf(html, 1205)).toContain(zhUi.taskSheet.neverConfirmed);
  });

  it('打过电话：顶上写挂断的时刻；路过请勿打扰房的门位以后，那一行写确认仍挂牌的时刻', () => {
    // 去 1207（门位 4）的路上第 3 分钟经过 1205 的门位 3；打扫完停在门位 4，再打电话。
    const passed = play(world, initial(world), act.service(1207));
    const passedHtml = render(TaskSheet, world, passed);
    expect(passedHtml).toContain(zhUi.taskSheet.noCallYet);
    expect(rowOf(passedHtml, 1205)).toContain(zhUi.taskSheet.stillHung(toClock(3)));
    const called = play(world, passed, act.call());
    const calledHtml = render(TaskSheet, world, called);
    expect(calledHtml).toContain(zhUi.taskSheet.lastCall(toClock(called.minute)));
    expect(calledHtml).not.toContain(zhUi.taskSheet.noCallYet);
    expect(rowOf(calledHtml, 1205)).toContain(zhUi.taskSheet.stillHung(toClock(called.minute)));
    expect(rowOf(calledHtml, 1201)).toContain(zhUi.taskSheet.departed);
  });

  it('13:59 以后还确认仍挂牌：那一行写今天不会摘牌了，不再写还不知道；照旧在挂牌那一组', () => {
    // 326 从服务间去 1207（门位 4），329 经过 1205 的门位 3。
    const late = play(world, waitUntil(world, initial(world), 326), act.service(1207));
    const html = render(TaskSheet, world, late);
    expect(factsCellOf(html, 1205)).toBe(
      `<span class="ts-fact is-hungForGood">${zhUi.taskSheet.hungForGood(toClock(329))}</span>`,
    );
    expect(rowOf(html, 1205)).toMatch(/^<tr class="ts-row [^"]*\bin-hung\b/);
    // 早一分钟（328 经过）还说不准。
    const early = play(world, waitUntil(world, initial(world), 325), act.service(1207));
    expect(factsCellOf(render(TaskSheet, world, early), 1205)).toBe(
      `<span class="ts-fact is-stillHung">${zhUi.taskSheet.stillHung(toClock(328))}</span>`,
    );
  });

  it('敲门被拒写回来时间（按敲门被拒的说法），做完写完成时刻和脏乱', () => {
    const refused = play(world, initial(world), act.service(1203));
    const comeBack = observe(world, refused).rooms.find((room) => room.id === 1203)?.knownAvailableFrom ?? null;
    if (comeBack === null) throw new Error('1203 没有回来时间');
    expect(rowOf(render(TaskSheet, world, refused), 1203)).toContain(zhUi.taskSheet.comeBack.refused(toClock(comeBack)));
    const done = play(world, waitUntil(world, refused, comeBack), act.service(1203));
    const row = rowOf(render(TaskSheet, world, done), 1203);
    expect(row).toContain(zhUi.taskSheet.done(toClock(done.minute)));
    expect(row).toContain(zhUi.taskSheet.mess(zhUi.mess.normal, 15));
  });

  it('还不知道摘牌的请勿打扰房那一组下面紧跟一行摘牌时段，横跨整张表（格数和房间那一行一样），钟点从 params.dnd 读', () => {
    const start = initial(world);
    const html = render(TaskSheet, world, start);
    const view = observe(world, start);
    const ordered = taskSheetOrder(roomInfos(view, world.params, recall(view, world.params)));
    const lastHung = ordered.map((info) => taskGroup(info.room)).lastIndexOf('hung');
    expect(lastHung).toBeGreaterThan(0);
    const expected: (number | 'lift')[] = ordered.map((info) => info.room.id);
    expected.splice(lastHung + 1, 0, 'lift');
    expect(sheetRowsIn(html)).toEqual(expected);
    const cells = count(rowOf(html, 1201), /<t[dh][ >]/g);
    expect(cells).toBe(5);
    expect(html).toContain(
      `<tr class="ts-group-note"><td colSpan="${cells}" class="ts-lift">${zhUi.taskSheet.liftWindow('11:00', '14:00')}</td></tr>`,
    );
    expect(zhUi.taskSheet.liftWindow('11:00', '14:00')).toBe('请勿打扰房摘牌只在 11:00 到 14:00 之间');
    expect([toClock(world.params.dnd.liftFrom), toClock(world.params.dnd.liftTo)]).toEqual(['11:00', '14:00']);
  });

  it('做完的房间排在摘牌时段那一行的后面：那一行只跟着还挂着的那一组', () => {
    const done = play(world, initial(world), act.service(1207));
    const rows = sheetRowsIn(render(TaskSheet, world, done));
    expect(rows.at(-1)).toBe(1207);
    expect(rows.at(-2)).toBe('lift');
    expect(rows.filter((row) => row === 'lift')).toHaveLength(1);
  });

  it('那一组空了就不写：唯一的请勿打扰房打电话得知摘牌以后，摘牌时段那一行没有了', () => {
    const rooms = Object.fromEntries(allRooms(HAND_PARAMS.standard).map((id) => [id, stayover()]));
    const only = controlledWorld({ ...rooms, 1205: dnd({ dndLiftsAt: 0 }) });
    const start = initial(only);
    expect(sheetRowsIn(render(TaskSheet, only, start))).toContain('lift');
    const called = play(only, start, act.call());
    const html = render(TaskSheet, only, called);
    expect(observe(only, called).rooms.find((room) => room.id === 1205)?.dndLifted).toBe(true);
    expect(sheetRowsIn(html)).not.toContain('lift');
    expect(html).not.toContain('ts-lift');
  });

  it('钟点从 params.dnd 读：摘牌时段换成 120 到 300，写 10:30 到 13:30', () => {
    const params: Params = { ...HAND_PARAMS.standard, dnd: { ...HAND_PARAMS.standard.dnd, liftFrom: 120, liftTo: 300 } };
    const custom = controlledWorld({ 1201: stayover() }, { params });
    const html = render(TaskSheet, custom, initial(custom));
    expect(html).toContain(`<td colSpan="5" class="ts-lift">${zhUi.taskSheet.liftWindow('10:30', '13:30')}</td>`);
    expect(html).not.toContain('11:00 到 14:00');
  });

  it('ODD_PARAMS：打电话 4 分钟，挂断的时刻从日志来', () => {
    const odd = controlledWorld({ 301: departure() }, { params: ODD_PARAMS });
    const called = play(odd, initial(odd), act.call());
    expect(called.minute).toBe(ODD_PARAMS.callMinutes);
    expect(render(TaskSheet, odd, called)).toContain(zhUi.taskSheet.lastCall(toClock(ODD_PARAMS.callMinutes)));
  });

  it('延迟退房的那一行写客人几点走，平面图上鼠标停在方块上的说明也写；钟点从 params.checkout.lateCheckout.at 读', () => {
    const late = controlledWorld({ 1204: departure({ lateCheckout: true, availableFrom: 210 }) });
    const start = initial(late);
    expect(factsCellOf(render(TaskSheet, late, start), 1204)).toBe(
      `<span class="ts-fact is-lateCheckout">${zhUi.taskSheet.lateCheckout('12:00')}</span>` +
        `<span class="ts-fact is-notDeparted">${zhUi.taskSheet.notDeparted}</span>`,
    );
    const facts = [zhUi.taskSheet.lateCheckout('12:00'), zhUi.taskSheet.notDeparted];
    const title = titleOf(render(FloorPlan, late, start), 1204);
    expect(title).toBe(zhUi.taskSheet.summary(1204, zhUi.kind.departure, zhUi.clue.oneNight, facts, null));
    expect(title).toBe('1204 退房 住一晚：延迟退房，12:00 退，还没报已退');
    // 改成 12:30（240）：任务单和提示文字都写 12:30，不再写 12:00。
    const base = HAND_PARAMS.standard;
    const params: Params = { ...base, checkout: { ...base.checkout, lateCheckout: { ...base.checkout.lateCheckout, at: 240 } } };
    const custom = controlledWorld({ 1204: departure({ lateCheckout: true, availableFrom: 240 }) }, { params });
    const customRow = rowOf(render(TaskSheet, custom, initial(custom)), 1204);
    const customTitle = titleOf(render(FloorPlan, custom, initial(custom)), 1204);
    for (const text of [customRow, customTitle]) {
      expect(text).toContain(zhUi.taskSheet.lateCheckout('12:30'));
      expect(text).not.toContain('12:00');
    }
  });
});

describe('布草车', () => {
  it.each([...TIERS.map((tier) => [tier, PARAMS[tier]] as const), ['ODD_PARAMS', ODD_PARAMS] as const])(
    '%s：格子数等于容量，开工时全是实心格',
    (_name, params) => {
      const world = controlledWorld({}, { params });
      const html = render(Cart, world, initial(world));
      expect(count(html, /class="cart-cell(?: is-full)?"/g)).toBe(params.cart.capacity);
      expect(count(html, /class="cart-cell is-full"/g)).toBe(params.cart.capacity);
      expect(html).toContain(zhUi.cart.count(params.cart.capacity, params.cart.capacity));
      expect(html).toContain(zhUi.cart.title);
    },
  );

  it('打扫用掉的变空：退房房用 2 份，续住房用 1 份', () => {
    const world = controlledWorld({ 1201: departure(), 1203: stayover() });
    const state = play(world, initial(world), act.call(), act.service(1201), act.service(1203));
    const capacity = world.params.cart.capacity;
    const left = capacity - world.params.rooms.departure.linen - world.params.rooms.stayover.linen;
    expect(state.cart).toBe(left);
    const html = render(Cart, world, state);
    expect(count(html, /class="cart-cell(?: is-full)?"/g)).toBe(capacity);
    expect(count(html, /class="cart-cell is-full"/g)).toBe(left);
    expect(html).toContain(zhUi.cart.label(left, capacity));
  });
});

/** 时间轴上刻度下面（或休息那一段下面）的说明：data-role 到字的对照，按出现的顺序。 */
function notesIn(html: string): Record<string, string> {
  return Object.fromEntries(
    [...html.matchAll(/<span class="tl-note" data-role="(\w+)"[^>]*>([^<]*)<\/span>/g)].map((match) => [match[1], match[2]]),
  );
}

/** 一个元素的行内样式里的位置和大小：left、width 是百分数，top、height 是像素，没写的是 0。 */
function boxOf(style: string | undefined): { left: number; width: number; top: number; height: number } {
  const of = (name: string): number => Number(new RegExp(`(?:^|;)${name}:(-?[\\d.e-]+)`).exec(style ?? '')?.[1] ?? 0);
  return { left: of('left'), width: of('width'), top: of('top'), height: of('height') };
}

/** 时间轴上类名正好是 name 的每个元素的位置和大小，按出现的顺序。 */
function boxesIn(html: string, name: string) {
  return [...html.matchAll(new RegExp(`<div class="${name}"(?: [a-z-]+="[^"]*")*? style="([^"]*)"`, 'g'))].map((match) => boxOf(match[1]));
}

/** 两个世界开工时，时间轴上的旗差几行。 */
function rowsMore(more: World, less: World): number {
  const rows = (world: World): number => timelineModel(observe(world, initial(world)), world.params, LINE).lanes;
  return rows(more) - rows(less);
}

/** 时间轴上带字的刻度的钟点，按出现的顺序。 */
function tickClocksIn(html: string): string[] {
  return [...html.matchAll(/<span class="tl-tick-label mono"[^>]*>([^<]*)<\/span>/g)].map((match) => match[1] ?? '');
}

describe('时间轴', () => {
  it('开工时：刻度的钟点，贵宾时限的小旗；10:30、14:30、17:00 下面各一句说明；现在几点写在上面那一条里，这里不写', () => {
    const world = controlledWorld({ 1202: departure({ vipDeadline: 270 }), 1304: departure({ vipDeadline: 330 }) });
    const html = renderTimeline(world, initial(world));
    expect(tickClocksIn(html)).toEqual(['08:30', '10:30', '14:30', '17:00']);
    expect(roomsIn(html)).toEqual([1202, 1304]);
    expect(html).toContain(zhUi.timeline.vipTitle(1202, toClock(270), false));
    expect(notesIn(html)).toEqual({
      breakEarliest: zhUi.timeline.breakWindow,
      breakLatest: zhUi.timeline.breakLatest,
      hardStop: zhUi.timeline.hardStop,
    });
    expect(html).not.toContain(`>${zhUi.timeline.breakTaken}<`);
    expect(html).not.toContain(zhUi.timeline.now);
  });

  it('说明的字：14:30 写没休息就只能休息，17:00 写强制下班，三句两两不同', () => {
    expect(zhUi.timeline.breakLatest).toBe('没休息就只能休息');
    expect(zhUi.timeline.hardStop).toBe('强制下班');
    const notes = [zhUi.timeline.breakWindow, zhUi.timeline.breakLatest, zhUi.timeline.hardStop];
    expect(new Set(notes).size).toBe(notes.length);
  });

  it('三句说明在各自的刻度下面：和刻度的钟点同一个横向位置', () => {
    const world = controlledWorld({});
    const html = renderTimeline(world, initial(world));
    for (const [role, clock] of [
      ['breakEarliest', '10:30'],
      ['breakLatest', '14:30'],
      ['hardStop', '17:00'],
    ] as const) {
      const label = new RegExp(`<span class="tl-tick-label mono" style="left:([\\d.]+%)[^"]*">${clock}</span>`).exec(html);
      const note = new RegExp(`<span class="tl-note" data-role="${role}" style="left:([\\d.]+%)`).exec(html);
      expect(note?.[1], role).toBe(label?.[1]);
      expect(note?.[1], role).toBeDefined();
    }
  });

  it('ODD_PARAMS：刻度的钟点从参数换算', () => {
    const world = controlledWorld({}, { params: ODD_PARAMS });
    const { shift } = ODD_PARAMS;
    const html = renderTimeline(world, initial(world));
    expect(tickClocksIn(html)).toEqual([0, shift.breakEarliest, shift.breakLatest, shift.hardStop].map(toClock));
    expect(html).not.toContain('>17:00<');
  });

  it('"休息"写在实际休息那一段的中点：休息得很晚的那一次是 430 处', () => {
    // 1307 灾难级退房房在 13 楼门位 4，走 8 分钟、做 48 分钟：351 出发，407 做完，已过 14:30，只能休息；
    // 走回服务间 8 分钟，415 到 445 休息，中点 430。
    const world = controlledWorld({ 1307: departure({ mess: 'disaster' }) });
    const done = play(world, waitUntil(world, play(world, initial(world), act.call()), 351), act.service(1307));
    const rested = play(world, done, act.break());
    expect(last(rested)).toMatchObject({ start: 407, walk: 8, end: 445 });
    const html = renderTimeline(world, rested);
    const model = timelineModel(observe(world, rested), world.params, LINE);
    expect(model.breakTaken).toEqual({ from: 415, to: 445 });
    const note = /<span class="tl-note" data-role="breakTaken" style="left:([\d.]+)%/.exec(html);
    expect(Number(note?.[1])).toBeCloseTo(percentOf(430, model.end), 9);
  });

  it('休息过了：不再写可以休息和只能休息，改写休息，17:00 的说明照写；敲门被拒的房间在回来时间处有小点', () => {
    const world = controlledWorld({ 1203: stayover({ availableFrom: 200 }) });
    const refused = play(world, initial(world), act.service(1203));
    const rested = play(world, waitUntil(world, refused, world.params.shift.breakEarliest), act.break());
    const html = renderTimeline(world, rested);
    expect(html).not.toContain(zhUi.timeline.breakWindow);
    expect(html).not.toContain(zhUi.timeline.breakLatest);
    expect(notesIn(html)).toEqual({ hardStop: zhUi.timeline.hardStop, breakTaken: zhUi.timeline.breakTaken });
    const comeBack = observe(world, rested).rooms.find((room) => room.id === 1203)?.knownAvailableFrom ?? null;
    if (comeBack === null) throw new Error('1203 没有回来时间');
    expect(html).toContain(zhUi.timeline.comeBackTitle.refused(1203, toClock(comeBack)));
  });

  it('今天要赶的车：一根粗线和一面写着钟点、画着小车的旗，在它的钟点处；不是房间的旗，没有房号；过了那一刻才划掉，改说开走了', () => {
    const world = controlledWorld({});
    const rested = play(world, waitUntil(world, initial(world), world.params.shift.breakEarliest), act.break());
    const left = `left:${(450 / 510) * 100}%`;
    for (const [minute, gone] of [
      [150, false],
      [450, false],
      [451, true],
    ] as const) {
      const html = renderTimeline(world, waitUntil(world, rested, minute));
      const state = gone ? ' is-gone' : '';
      expect(html, String(minute)).toContain(`<div class="tl-pole is-bus${state}" style="${left};`);
      const flag = /<span class="(tl-flag is-bus[^"]*)" data-lane="0" title="([^"]*)" style="([^"]*)"><svg class="icon icon-bus"[\s\S]*?<\/svg><span class="mono">([^<]*)<\/span><\/span>/.exec(html);
      expect(flag?.slice(1), String(minute)).toEqual([
        `tl-flag is-bus${state}`,
        zhUi.timeline.busTitle('16:00', gone),
        expect.stringMatching(new RegExp(`^${left.replace('.', '\\.')};`)),
        '16:00',
      ]);
      expect(roomsIn(html), String(minute)).toEqual([]);
    }
  });

  it('指针和圆点在现在那一刻：开工在最左边，12:45 在正中间', () => {
    const world = controlledWorld({});
    for (const [minute, left] of [
      [0, 0],
      [255, 50],
    ] as const) {
      const html = renderTimeline(world, waitUntil(world, initial(world), minute));
      for (const part of ['tl-now', 'tl-now-dot']) expect(boxesIn(html, part).map((box) => box.left), `${part} ${minute}`).toEqual([left]);
    }
  });

  it('旗分行：每高一行，旗和旗杆的顶都往上挪同样多，都在轨道里；旗杆从自己那面旗的下面一直接到轴上', () => {
    // 贵宾 15:40、15:50，车 16:00，两两相差不到一面旗的宽，排成三行。
    const world = controlledWorld({ 1202: departure({ vipDeadline: 430 }), 1304: departure({ vipDeadline: 440 }) });
    const html = renderTimeline(world, initial(world));
    const flags = [...html.matchAll(/<div class="tl-pole[^"]*" style="([^"]*)"><\/div><span class="tl-flag[^"]*"[^>]* data-lane="(\d+)"[^>]* style="([^"]*)">/g)].map(
      (match) => ({ lane: Number(match[2]), pole: boxOf(match[1]), flag: boxOf(match[3]) }),
    );
    const byLane = [...flags].sort((a, b) => a.lane - b.lane);
    expect(byLane.map((one) => one.lane)).toEqual([0, 1, 2]);
    const [low, middle, high] = byLane.map((one) => one.flag.top);
    if (low === undefined || middle === undefined || high === undefined) throw new Error('不是三行');
    expect(high).toBeGreaterThanOrEqual(0);
    expect(middle - high).toBeGreaterThan(0);
    expect(low - middle).toBe(middle - high);
    const [axis] = boxesIn(html, 'tl-axis');
    if (axis === undefined) throw new Error('没有轴');
    for (const { lane, pole, flag } of flags) {
      expect(pole.left, `第 ${lane} 行`).toBe(flag.left);
      const under = pole.top - flag.top;
      expect(under, `第 ${lane} 行`).toBe((byLane[0]?.pole.top ?? 0) - low);
      expect(under, `第 ${lane} 行`).toBeGreaterThan(0);
      expect(under, `第 ${lane} 行`).toBeLessThanOrEqual(low - middle);
    }
    // 断在半路上就看不出旗指的是轴上哪一刻。
    for (const { lane, pole } of flags) expect(pole.top + pole.height, `第 ${lane} 行`).toBeGreaterThanOrEqual(axis.top);
    // 少两行旗，轨道就矮两行。
    const track = (drawn: string): number => boxesIn(drawn, 'tl-track')[0]?.height ?? 0;
    const alone = controlledWorld({});
    expect(track(html) - track(renderTimeline(alone, initial(alone)))).toBe(rowsMore(world, alone) * (low - middle));
  });

  it('车离轴的尽头不到 30 分钟：旗标出来，窄屏上样式表照它往里挪，不伸出框；早一点的不标', () => {
    const world = controlledWorld({});
    const flagAt = (line: number, state: State = initial(world)): string => {
      const html = renderToStaticMarkup(<Timeline view={observe(world, state)} params={world.params} line={line} />);
      return /<span class="tl-flag is-bus[^>]*>/.exec(html)?.[0] ?? '没有车的旗';
    };
    // 轴到 17:00（510）；17:20（530）的车把轴延到它自己那里；16:40 是 490，16:20 是 470。
    for (const line of [490, 510, 530]) expect(flagAt(line), `车在 ${line}`).toContain(' data-edge="end"');
    expect(flagAt(470)).toContain('tl-flag is-bus');
    for (const line of [470, 480]) expect(flagAt(line), `车在 ${line}`).not.toContain('data-edge');
    expect(flagAt(481)).toContain('data-edge');
    // 17:05 还没还车：轴延到现在，17:00 的车还是挨着尽头；延到 17:30 就不挨着了。
    const rested = play(world, waitUntil(world, initial(world), world.params.shift.breakEarliest), act.break());
    expect(flagAt(510, { ...rested, minute: 515 })).toContain('data-edge');
    expect(flagAt(510, { ...rested, minute: 540 })).not.toContain('data-edge');
  });

  it('余量那一段：够的时候框在车的左边，从最早几点还完车画到那班车；要晚的时候在右边，换一种样子；最早那一刻是一根短粗线；没有余量就都不画', () => {
    const world = controlledWorld({});
    // 轴从 0 到 510：408 在 80% 处，459 在 90% 处。
    const enough = renderTimeline(world, initial(world), { early: 408, bus: 459 });
    expect(enough).toMatch(/<div class="tl-gap" style="left:80%;width:10%;/);
    expect(enough).toMatch(new RegExp(`<div class="tl-early" title="${zhUi.timeline.earliest('15:18')}" style="left:80%;`));
    const short = renderTimeline(world, initial(world), { early: 459, bus: 408 });
    expect(short).toMatch(/<div class="tl-gap is-short" style="left:80%;width:10%;/);
    expect(short).toMatch(new RegExp(`<div class="tl-early" title="${zhUi.timeline.earliest('16:09')}" style="left:90%;`));
    const none = renderTimeline(world, initial(world), null);
    for (const part of ['tl-gap', 'tl-early']) expect(none).not.toContain(part);
  });
});

/** 一个编出来的余量和把握：10:50 时最早 15:20 还完车，今天赶 16:00 的车，十次里有 6 次。140 加各项的 270 是 410。 */
function barOf(change: Partial<Bar> = {}): Bar {
  const parts = { clean: 200, walk: 30, rest: 30, restock: 5, back: 5, wait: 0, fine: 0 };
  return { line: LINE, today: 'open', bus: LINE, tenths: 6, slack: 40, earliest: { at: 410, parts }, ...change };
}

describe('赶车的那一条', () => {
  const { bar: words } = zhUi.bus;
  /** 大字的提示文字：是 0 的两项（等人、罚时）不写。 */
  const sum = '现在 10:50，还要打扫 200 分钟，走路 30，休息 30，补货 5，还车 5，最早 15:20 还完车';

  function renderBar(bar: Bar | null, change = 0, until: number | null = null): string {
    return renderToStaticMarkup(<BusBar now={140} until={until} line={LINE} bar={bar} change={change} />);
  }

  /** 钟点那两行以后的 HTML：余量和把握。 */
  function afterClock(html: string): string {
    const match = /<\/span><\/p>([\s\S]*)<\/section>$/.exec(html.replace(/^[\s\S]*?<p class="bb-clock">/, ''));
    if (match?.[1] === undefined) throw new Error('那一条里没有钟点');
    return match[1];
  }

  it('最左边是现在几点；没有预览时下面写现在，正在预览时写预览到几点，换一种样子', () => {
    expect(renderBar(barOf())).toMatch(
      new RegExp(
        `^<section class="bus-bar" aria-label="${words.label}"><p class="bb-clock"><span class="bb-now mono">10:50</span><span class="bb-until">${zhUi.timeline.now}</span></p>`,
      ),
    );
    expect(renderBar(barOf(), 0, 170)).toContain(
      `<span class="bb-now mono">10:50</span><span class="bb-until is-preview">${zhUi.timeline.previewTo('11:20')}</span></p>`,
    );
  });

  it('大字写余量，数单独一块，提示文字是"最早"怎么加出来的；小字写把握', () => {
    expect(afterClock(renderBar(barOf()))).toBe(
      `<p class="bb-slack"><span class="bb-big" title="${sum}">${words.spare.before}<b class="mono">40</b>${words.spare.after}</span></p>` +
        `<p class="bb-odds">${words.open('16:00', 6)}</p>`,
    );
  });

  it('照预想要晚：写要晚几分钟，数是正的，换一种样子；一分钟都耽误不起时没有数', () => {
    expect(afterClock(renderBar(barOf({ slack: -12 })))).toBe(
      `<p class="bb-slack is-short"><span class="bb-big" title="${sum}">${words.short.before}<b class="mono">12</b>${words.short.after}</span></p>` +
        `<p class="bb-odds">${words.open('16:00', 6)}</p>`,
    );
    expect(afterClock(renderBar(barOf({ slack: 0 })))).toContain(`<p class="bb-slack"><span class="bb-big" title="${sum}">${words.exact}</span></p>`);
  });

  it('今天那班定了、说的是别的一班：大字前面写赶几点的，另成一块（窄屏上收起来）；说的还是今天那班就不写', () => {
    const safe = afterClock(renderBar(barOf({ today: 'safe', bus: 430, tenths: 7, slack: 20 })));
    expect(safe).toContain(
      `<span class="bb-big" title="${sum}"><span class="bb-which">${words.towards('15:40')} </span>${words.spare.before}<b class="mono">20</b>`,
    );
    expect(safe).toContain(`<p class="bb-odds">${words.safeNext('16:00', '15:40', 7)}</p>`);
    const lost = afterClock(renderBar(barOf({ today: 'lost', bus: 490, tenths: 3, slack: -5 })));
    expect(lost).toContain(`<span class="bb-which">${words.towards('16:40')} </span>${words.short.before}<b class="mono">5</b>`);
    expect(lost).toContain(`<p class="bb-odds">${words.lost('16:00', '16:40', 3)}</p>`);
    const settled = afterClock(renderBar(barOf({ today: 'safe', tenths: 10 })));
    expect(settled).not.toContain('bb-which');
    expect(settled).toContain(`<p class="bb-odds">${words.safe('16:00')}</p>`);
  });

  it('刚才这一步变了几分钟：带正负号写在大字后面，提示文字说省出还是耽误；没变不写', () => {
    const changeOf = (minutes: number): string | null =>
      /<\/span>(<span class="bb-change"[\s\S]*)<\/p><p class="bb-odds">/.exec(renderBar(barOf(), minutes))?.[1] ?? null;
    expect(changeOf(6)).toBe(
      `<span class="bb-change" title="刚才这一步省出 6 分钟"><span class="bb-just">${words.change} </span><span class="mono">+6</span></span>`,
    );
    expect(changeOf(-3)).toBe(
      `<span class="bb-change" title="刚才这一步耽误了 3 分钟"><span class="bb-just">${words.change} </span><span class="mono">\u22123</span></span>`,
    );
    expect(changeOf(0)).toBeNull();
  });

  it('违规了：写不算赶上，没有数，也不写刚才变了几分钟；小字只写今天要赶哪班', () => {
    expect(afterClock(renderBar(barOf({ today: 'void', tenths: 0 }), -7))).toBe(
      `<p class="bb-slack is-short"><span class="bb-big" title="${sum}">${words.violation}</span></p>` +
        `<p class="bb-odds">${zhUi.bus.line('16:00')}</p>`,
    );
  });

  it('班次结束以后：只有钟点和今天要赶哪班', () => {
    expect(afterClock(renderBar(null, -7))).toBe(`<p class="bb-odds">${zhUi.bus.line('16:00')}</p>`);
  });
});

describe('平面图', () => {
  it('每间房一个方块，状态和房间的状态相同；楼层名、电梯、服务间、你和图例都有', () => {
    const world = controlledWorld({
      1201: departure(),
      1202: departure({ vipDeadline: 270 }),
      1203: stayover({ availableFrom: 100 }),
      1207: stayover(),
    });
    const refused = play(world, initial(world), act.call(), act.service(1207), act.service(1203));
    const html = render(FloorPlan, world, refused);
    const statuses = Object.fromEntries([...html.matchAll(/data-room="(\d+)" data-status="(\w+)"/g)].map((match) => [Number(match[1]), match[2]]));
    const view = observe(world, refused);
    expect(Object.keys(statuses)).toHaveLength(view.rooms.length);
    expect(statuses[1201]).toBe('open');
    expect(statuses[1207]).toBe('done');
    expect(statuses[1203]).toBe('later');
    expect(statuses[1205]).toBe('locked');
    for (const text of [
      zhUi.floorPlan.floor(12),
      zhUi.floorPlan.floor(13),
      zhUi.floorPlan.lift,
      zhUi.floorPlan.servicePoint,
      zhUi.floorPlan.you,
      zhUi.floorPlan.legend.done,
      zhUi.floorPlan.legend.locked,
      zhUi.floorPlan.legend.later,
      zhUi.floorPlan.vipTag(toClock(270)),
    ]) {
      expect(html).toContain(text);
    }
    // 方块第二行：房型简称加一条说明。
    const comeBack = view.rooms.find((room) => room.id === 1203)?.knownAvailableFrom ?? null;
    if (comeBack === null) throw new Error('1203 没有回来时间');
    expect(tagOf(html, 1203)).toBe(`${zhUi.kindShort.stayover} ${zhUi.floorPlan.laterTag(toClock(comeBack))}`);
    expect(tagOf(html, 1202)).toBe(`${zhUi.kindShort.departure} ${zhUi.floorPlan.vipTag(toClock(270))}`);
    expect(tagOf(html, 1201)).toBe(`${zhUi.kindShort.departure} ${zhUi.clueShort.oneNight}`);
    expect(tagOf(html, 1205)).toBe(`${zhUi.kindShort.dnd} ${zhUi.clueShort.business}`);
    // 你的圆点在 View 的位置上：打扫完 1203 停在 12 楼门位 2。
    const you = /<g class="fp-you"><circle cx="([\d.]+)" cy="([\d.]+)"/.exec(html);
    expect(view.place).toEqual({ floor: 12, door: 2 });
    expect({ x: Number(you?.[1]), y: Number(you?.[2]) }).toEqual(placePoint(floorGeometry(world.params), view.place));
  });

  it('ODD_PARAMS：5 楼和 3 楼，16 间房', () => {
    const world = controlledWorld({}, { params: ODD_PARAMS });
    const html = render(FloorPlan, world, initial(world));
    expect(roomsIn(html)).toHaveLength(16);
    expect(html).toContain(zhUi.floorPlan.floor(5));
    expect(html).toContain(zhUi.floorPlan.floor(3));
    expect(html).not.toContain(zhUi.floorPlan.floor(12));
  });
});

describe('主界面', () => {
  it.each(TIERS)('%s：游戏名、难度档、赶车的那一条、四个部件和动作栏都在', (tier) => {
    const world = controlledWorld({}, { tier });
    const html = renderScreen(world, initial(world));
    expect(html).toContain(zhUi.title);
    expect(html).toContain(zhUi.tier[tier]);
    const parts = ['bus-bar', 'timeline', 'floor-plan', 'task-sheet', 'cart', 'action-bar'];
    for (const part of parts) expect(html.split(`class="${part}"`).length - 1, part).toBe(1);
  });

  it('布草车在旁边那一栏的最上面，任务单在它下面：放在任务单下面会落到贴底的动作栏后面', () => {
    const world = controlledWorld({});
    const html = renderScreen(world, initial(world));
    const side = /<aside class="shift-side">([\s\S]*)<\/aside>/.exec(html)?.[1];
    if (side === undefined) throw new Error('主界面里没有旁边那一栏');
    expect(side.startsWith('<section class="cart"')).toBe(true);
    expect(side.indexOf('class="task-sheet"')).toBeGreaterThan(side.indexOf('class="cart"'));
  });
});

/** 贴顶的那一块（赶车的那一条和时间轴）里面的 HTML。 */
function topIn(html: string): string {
  const match = /<div class="shift-top">([\s\S]*)<\/div><div class="shift-body">/.exec(html);
  if (match?.[1] === undefined) throw new Error('主界面里没有贴顶的那一块');
  return match[1];
}

describe('主界面贴顶的那一块', () => {
  // 没有意外的小酒店，三间房（1201、1202 在门位 1，1203 在门位 2）。先做两间续住房：16、32 做完；34 打完电话，知道 1201 退了；
  // 1201 是整洁的，35 到门口，59 做完。
  const world = quietWorld({ 1201: departure({ mess: 'tidy' }), 1202: stayover(), 1203: stayover() });
  const start = initial(world);
  const cleaned = play(world, start, act.service(1202), act.service(1203));
  const called = play(world, cleaned, act.call());
  const done = play(world, called, act.service(1201));
  const rested = play(world, waitUntil(world, done, world.params.shift.breakEarliest), act.break());
  const ended = play(world, rested, act.finish());

  /** 自己拼的一块：余量和把握照 state 的 View，几点、预览到几点、刚才变了几分钟都写明；ended 时时间轴上没有余量。 */
  function topOf(state: State, now: number, until: number | null, change: number, selected: Action | null = null): string {
    const view = deepFreeze(observe(world, state));
    const bar = busBar(view, world.params, LINE);
    return renderToStaticMarkup(
      <>
        <BusBar now={now} until={until} line={LINE} bar={bar} change={change} />
        <Timeline
          view={view}
          params={world.params}
          line={LINE}
          preview={selected === null ? null : previewAction(view, world.params, selected)}
          gap={bar === null ? null : { early: bar.earliest.at, bus: bar.bus }}
        />
      </>,
    );
  }

  it('就是赶车的那一条和时间轴，照这一刻的 View 画：开工时没有刚才变了几分钟；等 3 分钟余量就少 3 分钟，打一次电话少 2 分钟', () => {
    expect(topIn(renderScreen(world, start))).toBe(topOf(start, 0, null, 0));
    const waited = play(world, start, act.wait(3));
    expect(topIn(renderScreen(world, waited, null, start))).toBe(topOf(waited, 3, null, -3));
    expect(topIn(renderScreen(world, called, null, cleaned))).toBe(topOf(called, 34, null, -2));
    // 同一刻，没有上一步（打开页面）就不写。
    expect(topIn(renderScreen(world, called))).toBe(topOf(called, 34, null, 0));
  });

  it('开出来比平均干净，余量就多了：住一晚的退房房平均算 29 分钟，整洁的 24 分钟，多 5 分钟', () => {
    // 平均：四成整洁 24、五成普通 30、一成灾难 48，共 29.4，取整 29。打完电话以后最早是 34 + 走 1 + 29 + 走回 1 + 休息 30 +
    // 还车 5，正好 100；做完是 59，只剩走回 1、休息 30、还车 5，95。
    expect(done.minute).toBe(59);
    expect(busBar(observe(world, called), world.params, LINE)?.earliest.at).toBe(100);
    expect(busBar(observe(world, done), world.params, LINE)?.earliest.at).toBe(95);
    expect(topIn(renderScreen(world, done, null, called))).toBe(topOf(done, 59, null, 5));
  });

  it('正在预览：钟点下面写最晚做到几点，时间轴画虚影；余量、把握和刚才变了几分钟都不跟着预览变，不合法的预览什么也不变', () => {
    // 去 1201：35 到门口，最晚（灾难）83 做完。
    const previewing = renderScreen(world, called, act.service(1201), cleaned);
    expect(topIn(previewing)).toBe(topOf(called, 34, 83, -2, act.service(1201)));
    const withoutGhost = (html: string): string => html.replace(/<div class="tl-ghost[^>]*><\/div>/g, '');
    const plain = topIn(renderScreen(world, called, null, cleaned));
    expect(withoutGhost(topIn(previewing))).toBe(
      plain.replace(`<span class="bb-until">${zhUi.timeline.now}<`, `<span class="bb-until is-preview">${zhUi.timeline.previewTo('09:53')}<`),
    );
    // 还没到 10:30 不能休息。
    expect(topIn(renderScreen(world, called, act.break(), cleaned))).toBe(plain);
  });

  it('班次结束以后：只写几点和今天要赶哪班，时间轴上没有余量', () => {
    // 59 做完，等到 120，走回服务间 1 分钟，休息 121 到 151，还车 5 分钟，156。
    expect(ended.minute).toBe(156);
    const html = topIn(renderScreen(world, ended, null, rested));
    expect(html).toBe(topOf(ended, 156, null, 0));
    for (const part of ['bb-slack', 'tl-gap', 'tl-early']) expect(html).not.toContain(part);
  });
});

describe('定成败的那扇门：动作栏里的一句', () => {
  // 两间续住房做完、休息过了，只剩 1201 一间退房房，灾难：405 从门位 2 出发，406 到门口。整洁 24 分钟、普通 30、灾难 48，做完
  // 走回去 1 分钟、还车 5，分别 436、442、460 还完车。赶 16:00（450）的车，前两种一定赶得上，灾难一定赶不上：这扇门定成败。
  const world = quietWorld({ 1201: departure({ mess: 'disaster' }), 1202: stayover(), 1203: stayover() });
  const others = play(world, readyAt(world, 152), act.service(1202), act.service(1203));
  const before = waitUntil(world, others, 405);
  const opened = play(world, before, act.service(1201));
  const { door: words } = zhUi.bus;
  const told = words.told(zhUi.mess.disaster, 48, [words.otherwise(zhUi.mess.tidy, 10), words.otherwise(zhUi.mess.normal, 10)]);
  const LINE_OF_DOOR = `<p class="ab-result" data-result="door">${told}</p>`;

  it('揭晓以后写在别的结果后面：哪一档、打扫多久，要是另外两档赶不赶得上；没有上一步就没有这一句', () => {
    expect(told).toBe('这扇门定成败：灾难，打扫 48 分钟。要是整洁，赶得上；要是普通，赶得上。');
    const plain = idleOf(renderScreen(world, opened));
    expect(plain).toMatch(/^<p class="ab-result" data-result="doneAll">[^<]*<\/p>$/);
    expect(idleOf(renderScreen(world, opened, null, before))).toBe(`${plain}${LINE_OF_DOOR}`);
  });

  it('预览动作时让给预览；做了下一个动作就没有了；离那班车还早、三种都赶得上的同一扇门没有这一句', () => {
    expect(renderScreen(world, opened, act.wait(1), before)).not.toContain('ab-result');
    const next = play(world, opened, act.wait(1));
    expect(renderScreen(world, next, null, opened)).not.toContain('data-result="door"');
    const early = waitUntil(world, others, 300);
    expect(renderScreen(world, play(world, early, act.service(1201)), null, early)).not.toContain('data-result="door"');
  });

  /** 单画动作栏：door 照写的给，牌子是一个记号。 */
  function renderBar(state: State, door: DoorNews | null): string {
    return renderToStaticMarkup(
      <ActionBar
        view={deepFreeze(observe(world, state))}
        params={world.params}
        preview={null}
        door={door}
        panel={<i>牌子</i>}
        onSelect={ignore}
        onCancel={ignore}
        onConfirm={ignore}
      />,
    );
  }

  const door: DoorNews = {
    room: 1201,
    kind: 'departure',
    clue: 'oneNight',
    arrive: 406,
    marks: [
      { mess: 'tidy', minutes: 24, at: 430, tenths: 10 },
      { mess: 'normal', minutes: 30, at: 436, tenths: 4 },
      { mess: 'disaster', minutes: 48, at: 454, tenths: 0 },
    ],
    found: 1,
    told: true,
  };

  it('慢慢开着的时候只写在敲哪间的门，别的结果和原因都先不写；牌子放在动作栏的最前面', () => {
    const html = renderBar(opened, { ...door, told: false });
    expect(html.startsWith(`<section class="action-bar" aria-label="${zhUi.actions.label}"><i>牌子</i><div class="ab-preview"`)).toBe(true);
    expect(idleOf(html)).toBe(`<p class="ab-hint">${words.knocking(1201)}</p>`);
    // 17:00 以后也一样：只能收工还车的原因揭晓以后才写。
    expect(idleOf(renderBar(waitUntil(world, before, 510), { ...door, told: false }))).toBe(`<p class="ab-hint">${words.knocking(1201)}</p>`);
  });

  it('揭晓以后：别的结果、这一句、只能做一种动作的原因，按这个先后；几成照另外两档写', () => {
    // 一直没休息，350 去 1201：399 做完，已过 14:30，只能休息。
    const unrested = waitUntil(world, play(world, initial(world), act.call(), act.service(1202), act.service(1203)), 350);
    const late = play(world, unrested, act.service(1201));
    const line = words.told(zhUi.mess.normal, 30, [words.otherwise(zhUi.mess.tidy, 10), words.otherwise(zhUi.mess.disaster, 0)]);
    expect(idleOf(renderBar(late, door))).toMatch(
      new RegExp(
        `^<p class="ab-result" data-result="doneAll">[^<]*</p><p class="ab-result" data-result="door">${line}</p><p class="ab-hint">${zhUi.illegal.mustBreak('14:30')}</p>$`,
      ),
    );
  });

  it('班次结束以后没有这一句', () => {
    const ended = play(world, opened, act.finish());
    expect(idleOf(renderBar(ended, door))).toBe(`<p class="ab-hint">${zhUi.preview.ended('16:10')}</p>`);
  });
});

/** 页头下面那一句目标和计分（整个 p 元素）。 */
function goalOf(params: Params): string {
  const { vipLate, rushLate, unfinished } = params.penalties;
  return `<p class="shift-goal">${zhUi.goal(toClock(LINE), vipLate, rushLate, unfinished)}</p>`;
}

describe('页头下面的目标和计分', () => {
  it.each([...TIERS.map((tier) => [tier, PARAMS[tier]] as const), ['ODD_PARAMS', ODD_PARAMS] as const])(
    '%s：紧跟在页头后面、"怎么玩"和时间轴前面，写今天要赶几点的车，贵宾超时、催房超时和没做完的每间罚时从参数读',
    (_name, params) => {
      const world = controlledWorld({}, { params });
      const html = renderScreen(world, initial(world));
      expect(html).toContain(`</header>${goalOf(params)}<details class="shift-guide">`);
      expect(html.split('class="shift-goal"').length - 1).toBe(1);
    },
  );

  it.each([...TIERS.map((tier) => [tier, PARAMS[tier]] as const), ['ODD_PARAMS', ODD_PARAMS] as const])(
    '%s："怎么玩"收着（没有 open），点开的那一行取自语言包，里面就是按这一班的 params 和要赶的车画的 Guide，后面紧跟贴顶的那一块',
    (_name, params) => {
      const world = controlledWorld({}, { params });
      const html = renderScreen(world, initial(world));
      const guide = renderToStaticMarkup(<Guide params={params} line={LINE} />);
      expect(html).toContain(
        `<details class="shift-guide"><summary>${zhUi.guide.title}</summary>${guide}</details><div class="shift-top"><section class="bus-bar"`,
      );
      expect(html.split('<details').length - 1).toBe(1);
    },
  );

  it('分钟数真的写进去了：ODD_PARAMS 罚 35、25 和 50，和标准档的 30、20、45 不同；钉住中文的样子', () => {
    expect(ODD_PARAMS.penalties).toEqual({ vipLate: 35, rushLate: 25, unfinished: 50 });
    const goal = (vipLate: number, rushLate: number, unfinished: number) => zhUi.goal('15:40', vipLate, rushLate, unfinished);
    for (const text of ['15:40', '35', '25', '50']) expect(goal(35, 25, 50)).toContain(text);
    expect(goal(35, 25, 50)).not.toBe(goal(50, 25, 35));
    expect(goal(35, 25, 50)).not.toBe(goal(35, 50, 25));
    expect(goal(30, 20, 45)).toBe(
      '今天要赶 15:40 的车：还完车的时刻加上罚时，不晚于它就赶上，越早越好。贵宾房超时每间罚 30 分钟，催房超时每间罚 20 分钟，收工时没做完的房间每间罚 45 分钟',
    );
  });

  it('整班都在，不被替掉：开过门、敲门被拒、打过电话、预览动作、17:00 以后、班次结束以后都是同一句', () => {
    const world = controlledWorld({
      1201: departure(),
      // 商务客人 09:30（60）以前出门：开工去敲被拒，说 09:30 以后再来。
      1203: stayover({ availableFrom: 50 }),
      1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
    });
    const start = initial(world);
    const opened = play(world, start, act.service(1207));
    const rested = play(world, waitUntil(world, start, world.params.shift.breakEarliest), act.break());
    const late = waitUntil(world, rested, world.params.shift.hardStop);
    const screens = [
      renderScreen(world, opened),
      renderScreen(world, play(world, start, act.service(1203))),
      renderScreen(world, play(world, start, act.call())),
      renderScreen(world, start, act.service(1201)),
      renderScreen(world, late),
      renderScreen(world, play(world, late, act.finish())),
    ];
    for (const html of screens) expect(html).toContain(`</header>${goalOf(world.params)}`);
  });
});

/** 主界面页头下面那一块"怎么玩"（details 里面的部分）。 */
function shiftGuideOf(html: string): string {
  const match = /<details class="shift-guide">([\s\S]*?)<\/details>/.exec(html);
  if (match?.[1] === undefined) throw new Error('主界面没有"怎么玩"');
  return match[1];
}

/** 照 clueLines 写出来的一张客人类型的表。 */
function cluesHtml(kind: 'departure' | 'stayover', params: Params): string {
  const lines = clueLines(kind, params, zhUi).map((line) => `<div><dt>${line.term}</dt><dd>${line.text}</dd></div>`);
  return `<dl class="guide-clues">${lines.join('')}</dl>`;
}

describe('主界面"怎么玩"里的客人类型', () => {
  it.each([...TIERS.map((tier) => [tier, PARAMS[tier]] as const), ['ODD_PARAMS', ODD_PARAMS] as const])(
    '%s：退房、续住那句话下面各一张客人类型的表（字照 clueLines，按这一班的 params），请勿打扰那句话下面写同续住房',
    (_name, params) => {
      const world = controlledWorld({}, { params });
      const guide = shiftGuideOf(renderScreen(world, initial(world)));
      for (const kind of ['departure', 'stayover'] as const) {
        expect(guide, kind).toContain(`${guideRoomText(kind, params, zhUi)}</p>${cluesHtml(kind, params)}</div></li>`);
      }
      expect(guide).toContain(`${zhUi.guide.dnd}</p><p class="guide-same">${zhUi.guide.sameClues}</p></div></li>`);
      expect(guide.split('<dl class="guide-clues">').length - 1).toBe(2);
    },
  );

  it('钉住中文：标准档商务那一行，周末档家庭那一行（都在房里）；打过电话、班次结束以后还是同一块', () => {
    const standard = controlledWorld({ 1201: departure() });
    const start = initial(standard);
    const guide = shiftGuideOf(renderScreen(standard, start));
    expect(guide).toContain('<div><dt>商务</dt><dd>开工时三成在房里，在的话 09:30 前出门；房里偏整洁</dd></div>');
    const weekend = controlledWorld({}, { tier: 'weekend' });
    expect(shiftGuideOf(renderScreen(weekend, initial(weekend)))).toContain(
      '<div><dt>家庭</dt><dd>开工时都在房里，09:45 到 12:00 出门；房里常常很乱</dd></div>',
    );
    const { breakEarliest, hardStop } = standard.params.shift;
    const called = play(standard, start, act.call());
    const rested = play(standard, waitUntil(standard, called, breakEarliest), act.break());
    const ended = play(standard, waitUntil(standard, rested, hardStop), act.finish());
    for (const state of [called, ended]) expect(shiftGuideOf(renderScreen(standard, state))).toBe(guide);
  });
});

/** 动作栏五个按钮各自能不能点（没有 disabled 就是能点）。 */
function buttonsIn(html: string): Record<string, boolean> {
  return Object.fromEntries(
    [...html.matchAll(/<button[^>]*data-action="(\w+)"[^>]*>/g)].map((match) => [match[1], !match[0].includes('disabled=""')]),
  );
}

/** 预览那一块去掉标签以后的字。 */
function previewTextOf(html: string): string {
  const match = /<div class="ab-preview"[\s\S]*?<div class="ab-buttons">/.exec(html);
  if (match === null) throw new Error('没有预览那一块');
  return match[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

/** 合法动作的预览里那几句代价（ab-lines 的每一项），按出现的顺序。 */
function planLinesOf(html: string): string[] {
  const list = /<ul class="ab-lines">([\s\S]*?)<\/ul>/.exec(html);
  if (list?.[1] === undefined) throw new Error('预览里没有那几句代价');
  return [...list[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((match) => match[1] ?? '');
}

/** 没选动作时预览那一块的 HTML：上一个动作的结果（ab-result）和说明（ab-hint），只有这一块的内容。 */
function idleOf(html: string): string {
  const match = /<div class="ab-preview" aria-live="polite" aria-label="[^"]*">([\s\S]*?)<\/div><div class="ab-buttons">/.exec(html);
  if (match?.[1] === undefined) throw new Error('没有预览那一块');
  return match[1];
}

describe('动作预览', () => {
  const world = controlledWorld({
    1201: departure(),
    1202: departure({ vipDeadline: 270 }),
    1204: stayover(),
    1305: stayover(),
  });

  it('没选动作：写提示；五个按钮都能点（不合法的点了看原因）；没做完的房间都能点，房号是按钮', () => {
    const html = renderScreen(world, initial(world));
    expect(previewTextOf(html)).toContain(zhUi.preview.hint);
    expect(buttonsIn(html)).toEqual({ restock: true, call: true, break: true, wait: true, finish: true });
    for (const type of ['restock', 'call', 'break', 'wait', 'finish'] as const) expect(html).toContain(`>${zhUi.actions[type]}<`);
    expect(count(html, /class="fp-room [^"]*is-pickable"/g)).toBe(observe(world, initial(world)).rooms.length);
    expect(count(html, /class="ts-pick"/g)).toBe(observe(world, initial(world)).rooms.length);
    expect(html).not.toContain('class="tl-ghost"');
    expect(html).not.toContain('class="fp-path"');
  });

  it('预览去没敲过门的续住房：标题和几句代价、确认能按；时间轴画虚影到最晚做完；平面图描出目标和路线；任务单描出那一行；布草车高亮 1 格', () => {
    const html = renderScreen(world, initial(world), act.service(1204));
    const text = previewTextOf(html);
    for (const line of [
      zhUi.preview.service(1204),
      zhUi.preview.walk(2, '08:32'),
      zhUi.preview.cleaning(12, 24),
      zhUi.preview.finishAt('08:44', '08:56'),
      zhUi.preview.mayBeRefused('08:33'),
      zhUi.preview.linen(1, world.params.cart.capacity - 1),
    ]) {
      expect(text).toContain(line);
    }
    expect(html).toMatch(/<button type="button" class="ab-confirm" title="[^"]*">/);
    expect(html).toContain('class="tl-ghost"');
    expect(html).toContain(zhUi.timeline.previewTo('08:56'));
    expect(html).toMatch(/class="fp-room is-open is-selected is-pickable" data-room="1204"/);
    expect(html).toMatch(/<tr class="ts-row is-open in-todo is-selected" data-room="1204"/);
    expect(count(html, /class="cart-cell is-full is-use"/g)).toBe(1);
    // 路线：从服务间（12 楼门位 0）沿走廊走到门位 2。
    const geometry = floorGeometry(world.params);
    const points = [0, 1, 2].map((door) => placePoint(geometry, { floor: 12, door })).map((p) => `${p.x},${p.y}`);
    expect(html).toContain(`<polyline class="fp-path" points="${points.join(' ')}"`);
  });

  it('虚影：从现在到最早做完是一段，最早到最晚另一段，最后一根短线在最晚那一刻；没有早晚之分的只有一段', () => {
    // 去 1204：08:44 最早做完（14），08:56 最晚（26）。
    const service = renderScreen(world, initial(world), act.service(1204));
    const of = (minute: number): number => (minute / 510) * 100;
    const [solid] = boxesIn(service, 'tl-ghost');
    expect(solid?.left).toBe(0);
    expect(solid?.width).toBeCloseTo(of(14), 9);
    const [range] = boxesIn(service, 'tl-ghost-range');
    expect(range?.left).toBeCloseTo(of(14), 9);
    expect(range?.width).toBeCloseTo(of(12), 9);
    expect(boxesIn(service, 'tl-ghost-end').map((box) => box.left)).toEqual([expect.closeTo(of(26), 9)]);
    // 打电话是 2 分钟，没有范围。
    const call = renderScreen(world, initial(world), act.call());
    expect(boxesIn(call, 'tl-ghost').map((box) => box.width)).toEqual([expect.closeTo(of(2), 9)]);
    expect(boxesIn(call, 'tl-ghost-range')).toEqual([]);
    expect(boxesIn(call, 'tl-ghost-end').map((box) => box.left)).toEqual([expect.closeTo(of(2), 9)]);
  });

  it('预览的动作 17:00 以后才做完：轴延到那一刻，虚影的那根短线在最右端，不伸出框', () => {
    // 16:40 去 13 楼门位 3 的 1305：走 7 分钟，16:47 开始做，要 15 分钟，17:00 停下。走回服务间 7 分钟、还车 5 分钟：17:12（522）。
    const rested = play(world, waitUntil(world, initial(world), world.params.shift.breakEarliest), act.break());
    const late = play(world, waitUntil(world, rested, 490), act.service(1305));
    expect(late).toMatchObject({ minute: 510, ended: null });
    const html = renderScreen(world, late, act.finish());
    expect(previewTextOf(html)).toContain('17:12');
    expect(boxesIn(html, 'tl-now').map((box) => box.left)).toEqual([expect.closeTo((510 / 522) * 100, 9)]);
    expect(boxesIn(html, 'tl-ghost-end').map((box) => box.left)).toEqual([100]);
  });

  it('跨层的路线经过两层的门位 0（电梯）', () => {
    const html = renderScreen(world, initial(world), act.service(1305));
    const geometry = floorGeometry(world.params);
    const points = [
      { floor: 12, door: 0 },
      { floor: 13, door: 0 },
      { floor: 13, door: 1 },
      { floor: 13, door: 2 },
      { floor: 13, door: 3 },
    ].map((place) => placePoint(geometry, place));
    expect(html).toContain(`points="${points.map((p) => `${p.x},${p.y}`).join(' ')}"`);
  });

  it('路线从你现在的位置出发；不在服务间时预览不合法的动作也没有路线', () => {
    // 做完 1204 停在 12 楼门位 2。
    const state = play(world, initial(world), act.service(1204));
    const geometry = floorGeometry(world.params);
    const html = renderScreen(world, state, act.service(1305));
    const points = [
      { floor: 12, door: 2 },
      { floor: 12, door: 1 },
      { floor: 12, door: 0 },
      { floor: 13, door: 0 },
      { floor: 13, door: 1 },
      { floor: 13, door: 2 },
      { floor: 13, door: 3 },
    ].map((place) => placePoint(geometry, place));
    expect(html).toContain(`points="${points.map((p) => `${p.x},${p.y}`).join(' ')}"`);
    expect(renderScreen(world, state, act.service(1201))).not.toContain('class="fp-path"');
  });

  it('布草车描出的是最后几个实心格：这一步从车里拿走的那几份', () => {
    // 做完 1204 用掉 1 份，剩 7 份；预览退房房要 2 份，描出第 6、7 格（下标 5、6）。
    const state = play(world, initial(world), act.call(), act.service(1204));
    const html = renderScreen(world, state, act.service(1201));
    const cells = [...html.matchAll(/class="(cart-cell(?: [^"]*)?)"/g)].map((match) => match[1]);
    expect(cells).toEqual([
      ...Array.from({ length: 5 }, () => 'cart-cell is-full'),
      'cart-cell is-full is-use',
      'cart-cell is-full is-use',
      'cart-cell',
    ]);
  });

  it('预览还不知道摘牌的请勿打扰房：做不了，原因写打给主管问问，或者路过它门口能看到', () => {
    // 受控世界里没写到的 1203 是整班不摘牌的请勿打扰房。
    const html = renderScreen(world, initial(world), act.service(1203));
    expect(previewTextOf(html)).toContain(zhUi.preview.cannot + zhUi.illegal.dndNotLifted(1203));
    expect(zhUi.illegal.dndNotLifted(1203)).toBe('1203 挂着请勿打扰，还不知道摘牌：打给主管问问，或者路过它门口能看到');
  });

  it('预览今天不会摘牌了的请勿打扰房：做不了，原因写今天不会摘牌了，不再叫人打电话或路过去看', () => {
    // 13:59 挂断的电话确认 1203 仍挂牌。
    const state = play(world, waitUntil(world, initial(world), 327), act.call());
    const text = previewTextOf(renderScreen(world, state, act.service(1203)));
    expect(text).toContain(zhUi.preview.cannot + zhUi.preview.cannotForGood(1203));
    expect(text).not.toContain(zhUi.illegal.dndNotLifted(1203));
  });

  it('预览不合法的动作：写做不了和原因，确认不能按；没有虚影和路线，目标照样描出来', () => {
    const html = renderScreen(world, initial(world), act.service(1201));
    expect(previewTextOf(html)).toContain(zhUi.preview.cannot + zhUi.illegal.notFlagged(1201));
    expect(html).toMatch(/<button type="button" class="ab-confirm" title="[^"]*" disabled="">/);
    expect(html).not.toContain('class="tl-ghost"');
    expect(html).not.toContain('class="fp-path"');
    expect(html).toMatch(/data-room="1201"[^>]*aria-pressed="true"/);
  });

  it('贵宾房：写赶不赶得上时限；布草车高亮 2 格', () => {
    const called = play(world, initial(world), act.call());
    const html = renderScreen(world, called, act.service(1202));
    expect(previewTextOf(html)).toContain(zhUi.preview.onTime(zhUi.preview.vip, '13:00'));
    expect(count(html, /class="cart-cell is-full is-use"/g)).toBe(world.params.rooms.departure.linen);
  });

  it('等待：选分钟数的一排按钮从 1 到上限，选中的那个按下；虚影到等完的时刻', () => {
    const html = renderScreen(world, initial(world), act.wait(3));
    expect(previewTextOf(html)).toContain(zhUi.preview.waitPlan(3, '08:33'));
    const options = [...html.matchAll(/<button type="button" class="ab-wait-option mono" data-wait="\d+" aria-pressed="(\w+)">(\d+)</g)];
    expect(options.map((match) => Number(match[2]))).toEqual([1, 2, 3, 4, 5]);
    expect(options.filter((match) => match[1] === 'true').map((match) => Number(match[2]))).toEqual([3]);
    expect(html).toContain(zhUi.timeline.previewTo('08:33'));
    expect(buttonsIn(html)).toMatchObject({ wait: true });
    expect(html).toMatch(/data-action="wait"[^>]*aria-pressed="true"/);
  });

  it('补货：布草车高亮会补回来的空格', () => {
    const state = play(world, initial(world), act.call(), act.service(1201));
    const html = renderScreen(world, state, act.restock());
    expect(count(html, /class="cart-cell is-refill"/g)).toBe(world.params.cart.capacity - state.cart);
    expect(previewTextOf(html)).toContain(zhUi.preview.restockPlan(toClock(state.minute + 1 + 5), world.params.cart.capacity));
  });

  it('打完电话、没选动作：动作栏写主管这次报了哪些房间，不写提示；预览动作时让给预览', () => {
    // 这个世界里 1201、1202 开工前已退，没写到的房间整班不摘牌。
    const called = play(world, initial(world), act.call());
    const html = renderScreen(world, called);
    expect(html).toContain(`<p class="ab-result" data-result="called">${zhUi.preview.called([1201, 1202], [])}</p>`);
    expect(previewTextOf(html)).not.toContain(zhUi.preview.hint);
    expect(renderScreen(world, called, act.wait(1))).not.toContain('ab-result');
    // 马上再打一次：没有新的变化，也写一句。
    expect(renderScreen(world, play(world, called, act.call()))).toContain(
      `<p class="ab-result" data-result="called">${zhUi.preview.called([], [])}</p>`,
    );
  });

  it('预览休息：已经在服务间时不写步行，只写几点开始到几点，加一句休息的规矩', () => {
    const state = waitUntil(world, initial(world), world.params.shift.breakEarliest);
    const html = renderScreen(world, state, act.break());
    expect(planLinesOf(html)).toEqual([zhUi.preview.breakPlan('10:30', '11:00'), zhUi.preview.breakRule]);
    expect(previewTextOf(html)).not.toContain(zhUi.preview.walk(0, '10:30'));
  });

  it('预览休息：从门口走回服务间时先写步行几分钟、几点到', () => {
    // 做完 1204 停在门位 2：118 出发，120 到服务间。
    const atDoor = waitUntil(world, play(world, initial(world), act.service(1204)), world.params.shift.breakEarliest - 2);
    expect(planLinesOf(renderScreen(world, atDoor, act.break()))).toEqual([
      zhUi.preview.walk(2, '10:30'),
      zhUi.preview.breakPlan('10:30', '11:00'),
      zhUi.preview.breakRule,
    ]);
  });

  it('预览补货、收工还车：在服务间时照样写"就在这里"', () => {
    const restock = planLinesOf(renderScreen(world, initial(world), act.restock()));
    expect(restock[0]).toBe(zhUi.preview.walk(0, '08:30'));
    // 收工还车要先做完退房房和续住房：换一个只有整班不摘牌的请勿打扰房的世界。
    const empty = controlledWorld({});
    const rested = play(empty, waitUntil(empty, initial(empty), empty.params.shift.breakEarliest), act.break());
    const finish = planLinesOf(renderScreen(empty, rested, act.finish()));
    expect(finish[0]).toBe(zhUi.preview.walk(0, '11:00'));
  });

  it('补完货、没选动作：动作栏写几点补完、车里几份，不写提示；预览动作时让给预览，做了下一个动作就没有了', () => {
    // 做完 1204（门位 2）是 17，车里剩 7 份；走回服务间 2 分钟，补货 5 分钟，24（08:54）补完，补满 8 份。
    const restocked = play(world, initial(world), act.service(1204), act.restock());
    expect(restocked.cart).toBe(world.params.cart.capacity);
    const html = renderScreen(world, restocked);
    expect(idleOf(html)).toBe(`<p class="ab-result" data-result="restocked">${zhUi.preview.restocked('08:54', world.params.cart.capacity)}</p>`);
    expect(previewTextOf(html)).not.toContain(zhUi.preview.hint);
    expect(renderScreen(world, restocked, act.wait(1))).not.toContain('ab-result');
    expect(previewTextOf(renderScreen(world, play(world, restocked, act.wait(1))))).toContain(zhUi.preview.hint);
  });

  it('休息完、没选动作：动作栏写几点休息完，不写提示', () => {
    const rested = play(world, waitUntil(world, initial(world), world.params.shift.breakEarliest), act.break());
    const html = renderScreen(world, rested);
    expect(idleOf(html)).toBe(`<p class="ab-result" data-result="rested">${zhUi.preview.rested('11:00')}</p>`);
    expect(renderScreen(world, rested, act.wait(1))).not.toContain('ab-result');
  });

  it('预览打扫：还没休息、到 14:30（含）才结束时，写接下来只能休息；早上出发不写', () => {
    // 1204 续住房在门位 2：357 出发，359 到，360 被拒，或者 371 到 383 做完，都不早于 14:30。
    const html = renderScreen(world, waitUntil(world, initial(world), 357), act.service(1204));
    expect(previewTextOf(html)).toContain(zhUi.preview.breakNextSure('14:30'));
    const early = previewTextOf(renderScreen(world, initial(world), act.service(1204)));
    expect(early).not.toContain(zhUi.preview.breakNextSure('14:30'));
    expect(early).not.toContain(zhUi.preview.breakNextMaybe('14:30'));
  });

  it('预览收工还车：还不知道摘牌的请勿打扰房写在最后，不挡收工，每间罚多少从参数读', () => {
    const finishWorld = controlledWorld({ 1201: stayover() });
    const done = play(finishWorld, initial(finishWorld), act.service(1201));
    const rested = play(finishWorld, waitUntil(finishWorld, done, 119), act.break());
    const hung = observe(finishWorld, rested)
      .rooms.filter((room) => room.id !== 1201)
      .map((room) => room.id);
    const text = previewTextOf(renderScreen(finishWorld, rested, act.finish()));
    // 休息完人就在服务间，不用走路，还车 returnCartMinutes 分钟。
    expect(text).toContain(zhUi.preview.finishPlan(toClock(rested.minute + finishWorld.params.shift.returnCartMinutes)));
    expect(text).toContain(zhUi.preview.finishHung(hung, finishWorld.params.penalties.unfinished));
    expect(text.trim().endsWith(zhUi.preview.finishHung(hung, finishWorld.params.penalties.unfinished))).toBe(true);
    // 13:59 挂断的电话确认了每一间仍挂牌：只写今天不会摘牌了，不再写罚时的那一句。
    const called = play(finishWorld, waitUntil(finishWorld, rested, 327), act.call());
    const late = previewTextOf(renderScreen(finishWorld, called, act.finish()));
    expect(late.trim().endsWith(zhUi.preview.finishForGood(hung))).toBe(true);
    expect(late).not.toContain(zhUi.preview.finishHung(hung, finishWorld.params.penalties.unfinished));
  });

  it('14:30 起还没休息：只有休息能点，房间和房号都不能点，提示写原因', () => {
    const state = waitUntil(world, initial(world), world.params.shift.breakLatest);
    const html = renderScreen(world, state);
    expect(buttonsIn(html)).toEqual({ restock: false, call: false, break: true, wait: false, finish: false });
    expect(html).not.toContain('is-pickable');
    expect(html).not.toContain('class="ts-pick"');
    expect(previewTextOf(html)).toContain(zhUi.illegal.mustBreak('14:30'));
  });

  it('17:00 以后只有收工还车能点；还完车以后什么都不能点，写几点还完车', () => {
    const rested = play(world, waitUntil(world, initial(world), world.params.shift.breakEarliest), act.break());
    const late = waitUntil(world, rested, world.params.shift.hardStop);
    const lateHtml = renderScreen(world, late);
    expect(buttonsIn(lateHtml)).toEqual({ restock: false, call: false, break: false, wait: false, finish: true });
    expect(previewTextOf(lateHtml)).toContain(zhUi.illegal.afterHardStop('17:00'));
    const forced = renderScreen(world, late, act.finish());
    expect(previewTextOf(forced)).toContain(zhUi.preview.forced('17:00'));
    const ended = play(world, late, act.finish());
    const endedHtml = renderScreen(world, ended);
    expect(buttonsIn(endedHtml)).toEqual({ restock: false, call: false, break: false, wait: false, finish: false });
    expect(previewTextOf(endedHtml)).toContain(zhUi.preview.ended(toClock(ended.minute)));
  });
});

describe('班次结束以后的看结算', () => {
  const world = controlledWorld({ 1201: stayover() });
  const rested = play(world, waitUntil(world, initial(world), world.params.shift.breakEarliest), act.break());
  const late = waitUntil(world, rested, world.params.shift.hardStop);
  const ended = play(world, late, act.finish());

  /** 画主界面，给了 onSettlement。 */
  function withSettlement(state: State, selected: Action | null = null): string {
    return renderToStaticMarkup(
      <ShiftScreen
        view={deepFreeze(observe(world, state))}
        before={null}
        params={world.params}
        selected={selected}
        line={LINE}
        onSelect={ignore}
        onCancel={ignore}
        onConfirm={ignore}
        onSettlement={ignore}
      />,
    );
  }

  const SETTLE_BUTTON = `<button type="button" class="ab-settle">${zhUi.settlement.open}</button>`;

  it('结束时的主界面给了 onSettlement：预览的位置上写几点还完车，后面是"看结算"按钮；五个动作按钮照样都不能点', () => {
    const html = withSettlement(ended);
    expect(html.split(SETTLE_BUTTON).length - 1).toBe(1);
    expect(previewTextOf(html)).toContain(`${zhUi.preview.ended(toClock(ended.minute))} ${zhUi.settlement.open}`);
    expect(html).toContain(`<p class="ab-hint">${zhUi.preview.ended(toClock(ended.minute))}</p>${SETTLE_BUTTON}`);
    expect(buttonsIn(html)).toEqual({ restock: false, call: false, break: false, wait: false, finish: false });
  });

  it('班次进行中给了 onSettlement 也没有"看结算"（17:00 以后、预览还车时也没有）；没给 onSettlement 时结束了也没有', () => {
    for (const html of [withSettlement(initial(world)), withSettlement(late), withSettlement(late, act.finish())]) {
      expect(html).not.toContain('ab-settle');
    }
    expect(renderScreen(world, ended)).not.toContain('ab-settle');
  });

  it('给不给 onSettlement，进行中画出来的主界面逐字相同；结束时只差"看结算"那个按钮', () => {
    for (const state of [initial(world), rested, late]) expect(withSettlement(state)).toBe(renderScreen(world, state));
    expect(withSettlement(ended).replace(SETTLE_BUTTON, '')).toBe(renderScreen(world, ended));
  });
});

/** 平面图上某间房方块的提示文字（<title> 里的字）。 */
function titleOf(html: string, room: number): string {
  const match = new RegExp(`<g class="fp-room[^"]*" data-room="${room}"[^>]*><title>([\\s\\S]*?)</title>`).exec(html);
  if (match?.[1] === undefined) throw new Error(`平面图上 ${room} 没有提示文字`);
  return match[1];
}

describe('房间描述', () => {
  const text1207 = zhUi.descriptions['stayover.business.normal.1'].text;
  const text1203 = zhUi.descriptions['stayover.business.normal.2'].text;
  const world = controlledWorld({
    // 续住房默认是商务、普通，和这两条描述的标签对得上。1205 不写描述，是 null。
    1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
    1203: stayover({ availableFrom: 50, descriptionId: 'stayover.business.normal.2' }),
    1205: stayover(),
  });
  const cleaned = play(world, initial(world), act.service(1207));
  const opened1207 = zhUi.preview.opened(1207, text1207);

  it('开工时：哪里都没有描述，也没有上一个动作的结果', () => {
    const html = renderScreen(world, initial(world));
    expect(html).not.toContain(text1207);
    expect(html).not.toContain(text1203);
    expect(html).not.toContain('ts-desc');
    expect(html).not.toContain('ab-result');
  });

  it('打扫完 1207、没选动作：任务单那一行、平面图的提示文字、动作栏的开门看到都有描述，动作栏不写提示', () => {
    const html = renderScreen(world, cleaned);
    expect(rowOf(html, 1207)).toContain(`<span class="ts-desc">${text1207}</span>`);
    expect(count(html, /class="ts-desc"/g)).toBe(1);
    expect(titleOf(html, 1207)).toContain(text1207);
    expect(titleOf(html, 1203)).not.toContain(text1203);
    expect(html).toContain(`<p class="ab-result" data-result="opened">${opened1207}</p>`);
    // 正文直接查，不只经 zhUi.preview.opened 算出的期望值：句子的模板丢了描述时，期望值也会跟着丢。
    expect(previewTextOf(html)).toContain(text1207);
    expect(previewTextOf(html)).not.toContain(zhUi.preview.hint);
    expect(html).not.toContain(text1203);
  });

  it('做完的房间折成一行：已知信息那一格是收着的 details，summary 里只有几点做完；脏乱写完才接描述，都收在里面', () => {
    const cell = factsCellOf(renderScreen(world, cleaned), 1207);
    expect(cell).toMatch(FOLDED);
    // 不给 open：开工以后第一次画出来是收着的，开没开由浏览器记着。
    expect(cell).not.toMatch(/<details[^>]*\bopen\b/);
    // 1207 开工就去，4 分钟到门口，打扫 15 分钟，08:49 做完。
    expect(cell).toContain(`<summary><span class="ts-fact is-done">${zhUi.taskSheet.done('08:49')}</span></summary>`);
    expect(cell.endsWith(`<span class="ts-desc">${text1207}</span></details>`)).toBe(true);
    expect(cell).toContain('class="ts-fact is-mess"');
  });

  it('没有描述的房间做完了也折，里面只有脏乱；赶上了的贵宾时限也收进去，summary 里照样只有几点做完', () => {
    const vipWorld = controlledWorld({ 1201: departure({ vipDeadline: 270 }), 1205: stayover(), 1207: stayover() });
    const html = renderScreen(vipWorld, play(vipWorld, initial(vipWorld), act.service(1205), act.call(), act.service(1201)));
    const plain = factsCellOf(html, 1205);
    expect(plain).toMatch(FOLDED);
    expect(plain).not.toContain('ts-desc');
    const vip = factsCellOf(html, 1201);
    expect(vip).toMatch(FOLDED);
    const summary = /<summary>([\s\S]*?)<\/summary>/.exec(vip)?.[1] ?? '';
    expect(summary).toMatch(/^<span class="ts-fact is-done">[^<]*<\/span>$/);
    expect(vip.indexOf('class="ts-fact is-vip"')).toBeGreaterThan(vip.indexOf('</summary>'));
    expect(vip).toContain('class="ts-fact is-mess"');
    // 没做完的 1207 那一行不折。
    expect(rowOf(html, 1207)).not.toContain('<details');
  });

  it('贵宾、催房超了时限：时限那一条留在 summary 里，写在几点做完前面（罚了分，要一直看得见）', () => {
    // 1201 的贵宾时限是 32（09:02）：开工打电话，走到门位 1，打扫 30 分钟，33（09:03）做完，晚 1 分钟。
    const lateWorld = controlledWorld({ 1201: departure({ vipDeadline: 32 }), 1207: stayover() });
    const lateState = play(lateWorld, initial(lateWorld), act.call(), act.service(1201));
    const done = `<span class="ts-fact is-done">${zhUi.taskSheet.done('09:03')}</span>`;
    const vip = factsCellOf(renderScreen(lateWorld, lateState), 1201);
    expect(vip).toMatch(FOLDED);
    expect(/<summary>([\s\S]*?)<\/summary>/.exec(vip)?.[1]).toBe(
      `<span class="ts-fact is-vip">${zhUi.taskSheet.vip('09:02', true)}</span>${done}`,
    );
    expect(vip.slice(vip.indexOf('</summary>'))).not.toContain('is-vip');
    // 催房是事件，这里不另造带催房的世界，直接改 View：1201 换成 32 的催房时限，一样留在 summary 里。
    const view = observe(lateWorld, lateState);
    const rushView = {
      ...view,
      rooms: view.rooms.map((room) => (room.id === 1201 ? { ...room, vipDeadline: null, rushDeadline: 32 } : room)),
    };
    const rush = factsCellOf(renderToStaticMarkup(<TaskSheet view={deepFreeze(rushView)} params={lateWorld.params} />), 1201);
    expect(rush).toMatch(FOLDED);
    expect(/<summary>([\s\S]*?)<\/summary>/.exec(rush)?.[1]).toBe(
      `<span class="ts-fact is-rush">${zhUi.taskSheet.rush('09:02', true)}</span>${done}`,
    );
  });

  it('两间带描述的房间先后开门（两种先后都试）：任务单那一行和方块的提示文字各写自己的描述，动作栏只写刚开门那一间的', () => {
    const text1205 = zhUi.descriptions['stayover.business.normal.2'].text;
    const twoWorld = controlledWorld({
      // 续住房默认是商务、普通，和这两条描述的标签对得上。
      1205: stayover({ descriptionId: 'stayover.business.normal.2' }),
      1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
    });
    const own = (room: 1205 | 1207): string => (room === 1205 ? text1205 : text1207);
    const orders: readonly (readonly [1205 | 1207, 1205 | 1207])[] = [
      [1205, 1207],
      [1207, 1205],
    ];
    for (const [first, last] of orders) {
      const label = `先开 ${first} 再开 ${last}`;
      const html = renderScreen(twoWorld, play(twoWorld, initial(twoWorld), act.service(first), act.service(last)));
      for (const [room, other] of orders) {
        expect(rowOf(html, room), `${label}：${room} 那一行`).toContain(`<span class="ts-desc">${own(room)}</span>`);
        expect(rowOf(html, room), `${label}：${room} 那一行`).not.toContain(own(other));
        expect(titleOf(html, room), `${label}：${room} 的提示文字`).toContain(own(room));
        expect(titleOf(html, room), `${label}：${room} 的提示文字`).not.toContain(own(other));
      }
      const text = previewTextOf(html);
      expect(text, label).toContain(zhUi.preview.opened(last, own(last)));
      expect(text, label).toContain(own(last));
      expect(text, label).not.toContain(own(first));
    }
  });

  it('同一个状态预览打电话：开门看到让给预览；不预览时（取消以后）又出现；任务单照样有描述', () => {
    const previewing = renderScreen(world, cleaned, act.call());
    expect(previewTextOf(previewing)).not.toContain(opened1207);
    expect(previewing).not.toContain('ab-result');
    expect(rowOf(previewing, 1207)).toContain(`<span class="ts-desc">${text1207}</span>`);
    expect(previewTextOf(renderScreen(world, cleaned))).toContain(opened1207);
  });

  it('接着去 1203 被拒：1203 的描述没有揭晓；动作栏不再写 1207 的开门看到，改写客人说几点以后再来；任务单 1207 那一行照样有描述', () => {
    const refused = play(world, cleaned, act.service(1203));
    const html = renderScreen(world, refused);
    expect(html).not.toContain(text1203);
    expect(rowOf(html, 1203)).not.toContain('ts-desc');
    expect(previewTextOf(html)).not.toContain(opened1207);
    const comeBack = observe(world, refused).rooms.find((room) => room.id === 1203)?.knownAvailableFrom ?? null;
    if (comeBack === null) throw new Error('1203 没有回来时间');
    expect(html).toContain(`<p class="ab-result" data-result="refused">${zhUi.preview.refused(1203, toClock(comeBack))}</p>`);
    expect(previewTextOf(html)).not.toContain(zhUi.preview.hint);
    expect(rowOf(html, 1207)).toContain(`<span class="ts-desc">${text1207}</span>`);

    // 再打扫完没有描述的 1205：那一行没有描述，也没有上一个动作的结果，动作栏写提示。
    const done = play(world, refused, act.service(1205));
    const doneHtml = renderScreen(world, done);
    expect(observe(world, done).rooms.find((room) => room.id === 1205)?.doneAt).not.toBeNull();
    expect(rowOf(doneHtml, 1205)).not.toContain('ts-desc');
    expect(doneHtml).not.toContain('ab-result');
    expect(previewTextOf(doneHtml)).toContain(zhUi.preview.hint);
  });

  it('被 17:00 截断的房间：描述照样显示，动作栏里开门看到和"17:00 已过"的原因同时在', () => {
    const textCut = zhUi.descriptions['departure.oneNight.disaster.1'].text;
    const cutWorld = controlledWorld({ 1201: departure({ mess: 'disaster', descriptionId: 'departure.oneNight.disaster.1' }) });
    const { breakEarliest, hardStop } = cutWorld.params.shift;
    const rested = play(cutWorld, waitUntil(cutWorld, initial(cutWorld), breakEarliest), act.break());
    // 16:30 打电话，16:32 挂断，16:33 到 1201，灾难的退房房要 48 分钟，做到 17:00 停下。
    const cut = play(cutWorld, waitUntil(cutWorld, rested, 480), act.call(), act.service(1201));
    expect(cut.minute).toBe(hardStop);
    expect(observe(cutWorld, cut).rooms.find((room) => room.id === 1201)?.doneAt).toBeNull();
    const html = renderScreen(cutWorld, cut);
    expect(rowOf(html, 1201)).toContain(`<span class="ts-desc">${textCut}</span>`);
    // 没做完的那一行不折，也是已知信息写完才接描述。
    expect(factsCellOf(html, 1201)).toMatch(FACTS_THEN_DESCRIPTION);
    expect(rowOf(html, 1201)).not.toContain('<details');
    expect(titleOf(html, 1201)).toContain(textCut);
    const text = previewTextOf(html);
    expect(text).toContain(zhUi.preview.opened(1201, textCut));
    expect(text).toContain(textCut);
    expect(text).toContain(zhUi.illegal.afterHardStop('17:00'));
    // 先写开门看到，紧接着写原因：index.css 的 .ab-result + .ab-hint 靠这个相邻的先后，读屏软件也先读描述。
    expect(html).toMatch(/<p class="ab-result" data-result="opened">[^<]*<\/p><p class="ab-hint">/);
  });
});

describe('在门口看到摘牌', () => {
  const text1207 = zhUi.descriptions['stayover.business.normal.1'].text;

  /** 任务单里这间房那一行写着已摘牌。 */
  function liftedRow(html: string, room: number): boolean {
    return rowOf(html, room).includes(`class="ts-fact is-lifted">${zhUi.taskSheet.lifted}<`);
  }

  it('路过看到一间、打扫完有描述的房间：先写开门看到，紧挨着写在门口看到，不写提示；任务单那一行改成已摘牌', () => {
    // 1205（门位 3）在 150 摘牌：150 从服务间去 1207（门位 4），153 经过门位 3 看到它，154 到门口，169 做完。
    const world = controlledWorld({
      1205: dnd({ dndLiftsAt: 150 }),
      1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
    });
    const before = waitUntil(world, initial(world), 150);
    expect(liftedRow(renderScreen(world, before), 1205)).toBe(false);
    const state = play(world, before, act.service(1207));
    const html = renderScreen(world, state);
    expect(idleOf(html)).toBe(
      `<p class="ab-result" data-result="opened">${zhUi.preview.opened(1207, text1207)}</p>` +
        `<p class="ab-result" data-result="noticed">${zhUi.preview.noticed([1205])}</p>`,
    );
    expect(liftedRow(html, 1205)).toBe(true);
    // 预览动作时两句都让给预览；做了下一个动作（在门口等 1 分钟，什么都没看到）就没有了，写提示，任务单照样是已摘牌。
    expect(renderScreen(world, state, act.wait(1))).not.toContain('ab-result');
    const next = renderScreen(world, play(world, state, act.wait(1)));
    expect(next).not.toContain('ab-result');
    expect(previewTextOf(next)).toContain(zhUi.preview.hint);
    expect(liftedRow(next, 1205)).toBe(true);
  });

  it('贵宾房正好是最后一间能做的：开门看到、贵宾那一句、都做完了，三句按这个顺序', () => {
    const text1201 = zhUi.descriptions['departure.oneNight.normal.1'].text;
    // 只写一间 1201，别的都是整班不摘牌的请勿打扰房；开工打电话，09:03 做完，还没休息。
    const world = controlledWorld({ 1201: departure({ vipDeadline: 270, descriptionId: 'departure.oneNight.normal.1' }) });
    const hung = world.rooms.map((room) => room.id).filter((id) => id !== 1201);
    const html = renderScreen(world, play(world, initial(world), act.call(), act.service(1201)));
    const lines = [
      ['opened', zhUi.preview.opened(1201, text1201)],
      ['vipInTime', zhUi.preview.vipInTime(1201, '13:00', 237)],
      ['doneAll', zhUi.preview.doneAll(15, hung, [], zhUi.preview.breakFirst)],
    ];
    expect(idleOf(html)).toBe(lines.map(([kind, line]) => `<p class="ab-result" data-result="${kind}">${line}</p>`).join(''));
  });

  it('补货的路上看到两间：先写几点补完，再写在门口看到，房号按 view.rooms 的顺序', () => {
    // 同 rules.service.test.ts：1201（门位 1）和 1205（门位 3）都在 170 摘牌。150 去 1208，169 做完，等 1 分钟到 170；
    // 回服务间补货：171 经过门位 3 看到 1205，173 经过门位 1 看到 1201，174 到服务间，179（11:29）补完。
    const world = controlledWorld({ 1201: dnd({ dndLiftsAt: 170 }), 1205: dnd({ dndLiftsAt: 170 }), 1208: stayover() });
    const state = play(world, waitUntil(world, initial(world), 150), act.service(1208), act.wait(1), act.restock());
    const html = renderScreen(world, state);
    expect(idleOf(html)).toBe(
      `<p class="ab-result" data-result="restocked">${zhUi.preview.restocked('11:29', 8)}</p>` +
        `<p class="ab-result" data-result="noticed">${zhUi.preview.noticed([1201, 1205])}</p>`,
    );
    expect([liftedRow(html, 1201), liftedRow(html, 1205)]).toEqual([true, true]);
  });

  it('只有在门口看到的那一句：在 1206 门口等到 1205 摘牌，不写提示', () => {
    // 开工去 1206（门位 3），18 做完，原地等到 150，最后一次等待结束时看到 1205。
    const world = controlledWorld({ 1205: dnd({ dndLiftsAt: 150 }), 1206: stayover() });
    const waited = waitUntil(world, play(world, initial(world), act.service(1206)), 150);
    expect(idleOf(renderScreen(world, waited))).toBe(`<p class="ab-result" data-result="noticed">${zhUi.preview.noticed([1205])}</p>`);
  });

  it('14:30 起只能休息：两句结果照写，后面紧跟原因', () => {
    // 1205 在 300 摘牌：341 从服务间去 1207，344 经过门位 3 看到它，345 到门口，360（14:30）做完，还没休息。
    const world = controlledWorld({
      1205: dnd({ dndLiftsAt: 300 }),
      1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
    });
    const state = play(world, waitUntil(world, initial(world), 341), act.service(1207));
    expect(state.minute).toBe(world.params.shift.breakLatest);
    expect(idleOf(renderScreen(world, state))).toBe(
      `<p class="ab-result" data-result="opened">${zhUi.preview.opened(1207, text1207)}</p>` +
        `<p class="ab-result" data-result="noticed">${zhUi.preview.noticed([1205])}</p>` +
        `<p class="ab-hint">${zhUi.illegal.mustBreak('14:30')}</p>`,
    );
  });

  it('收工还车的路上看到摘牌：班次结束以后只写几点还完车，不写在门口看到', () => {
    // 10:30 在服务间休息到 11:00，去 1207 打扫，169 做完，在门口等到 200（1205 在 200 摘牌）；
    // 收工还车：201 经过门位 3 看到 1205，204 到服务间，209（11:59）还完车。
    const world = controlledWorld({ 1205: dnd({ dndLiftsAt: 200 }), 1207: stayover() });
    const rested = play(world, waitUntil(world, initial(world), world.params.shift.breakEarliest), act.break());
    const ended = play(world, waitUntil(world, play(world, rested, act.service(1207)), 200), act.finish());
    expect(last(ended)).toMatchObject({ end: 209, outcome: { type: 'finished' }, noticedLifted: [1205] });
    const html = renderScreen(world, ended);
    expect(idleOf(html)).toBe(`<p class="ab-hint">${zhUi.preview.ended('11:59')}</p>`);
    expect(liftedRow(html, 1205)).toBe(true);
  });
});
