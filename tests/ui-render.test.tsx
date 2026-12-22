/**
 * 主界面四个部件和主界面的渲染测试：在 Node 里用 react-dom/server 渲染成 HTML 字符串，查要显示的东西都显示了、
 * 文字取自语言包（src/content/zh/ui.ts）、数值取自参数。状态和已知信息怎么推的在 tests/ui-rooms.test.ts，
 * 时间轴和平面图的位置在 tests/ui-timeline.test.ts 和 tests/ui-floor-geometry.test.ts，这里只查画出来的结果。
 * 班次结束以后动作栏的"看结算"也在这里；结算页和轨迹图的渲染在 tests/ui-settlement-render.test.tsx。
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
import { Cart } from '../src/ui/Cart';
import { FloorPlan } from '../src/ui/FloorPlan';
import { Guide } from '../src/ui/Guide';
import { floorGeometry, placePoint } from '../src/ui/floorGeometry';
import { clueLines, guideRoomText } from '../src/ui/format';
import { roomInfos, taskGroup, taskSheetOrder } from '../src/ui/rooms';
import { ShiftScreen } from '../src/ui/ShiftScreen';
import { TaskSheet } from '../src/ui/TaskSheet';
import { Timeline } from '../src/ui/Timeline';
import { percentOf, timelineModel } from '../src/ui/timelineModel';
import { act, last, play, waitUntil } from './helpers/drive';
import { ODD_PARAMS } from './helpers/params';
import { deepFreeze, TIERS } from './helpers/play';
import { controlledWorld, departure, dnd, stayover } from './helpers/world';

type Widget = (props: { view: View; params: Params }) => ReactElement;

/** 用 world 这一刻的 View 渲染一个部件。View 先深度冻结：部件不能修改它。 */
function render(Component: Widget, world: World, state: State): string {
  return renderToStaticMarkup(<Component view={deepFreeze(observe(world, state))} params={world.params} />);
}

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;

/** 用 world 这一刻的 View 渲染主界面，selected 是正在预览的动作。 */
function renderScreen(world: World, state: State, selected: Action | null = null): string {
  return renderToStaticMarkup(
    <ShiftScreen
      view={deepFreeze(observe(world, state))}
      params={world.params}
      selected={selected}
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
    const rooms = Object.fromEntries(allRooms(PARAMS.standard).map((id) => [id, stayover()]));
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
    const params: Params = { ...PARAMS.standard, dnd: { ...PARAMS.standard.dnd, liftFrom: 120, liftTo: 300 } };
    const custom = controlledWorld({ 1201: stayover() }, { params });
    const html = render(TaskSheet, custom, initial(custom));
    expect(html).toContain(`<td colSpan="5" class="ts-lift">${zhUi.taskSheet.liftWindow('10:30', '13:30')}</td>`);
    expect(html).not.toContain('11:00 到 14:00');
  });

  it('ODD_PARAMS：打电话 3 分钟，挂断的时刻从日志来', () => {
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
    const base = PARAMS.standard;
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

describe('时间轴', () => {
  it('开工时：现在 08:30，刻度的钟点，贵宾时限的小旗；10:30、14:30、16:00、17:00 下面各一句说明', () => {
    const world = controlledWorld({ 1202: departure({ vipDeadline: 270 }), 1304: departure({ vipDeadline: 330 }) });
    const html = render(Timeline, world, initial(world));
    expect(html).toContain(zhUi.timeline.now(toClock(0)));
    for (const clock of ['08:30', '10:30', '14:30', '16:00', '17:00']) expect(html).toContain(`>${clock}<`);
    expect(roomsIn(html)).toEqual([1202, 1304]);
    expect(html).toContain(zhUi.timeline.vipTitle(1202, toClock(270), false));
    expect(notesIn(html)).toEqual({
      breakEarliest: zhUi.timeline.breakWindow,
      breakLatest: zhUi.timeline.breakLatest,
      targetFinish: zhUi.timeline.targetFinish,
      hardStop: zhUi.timeline.hardStop,
    });
    expect(html).not.toContain(`>${zhUi.timeline.breakTaken}<`);
  });

  it('说明的字：14:30 写没休息就只能休息，16:00 写目标下班，17:00 写强制下班，四句两两不同', () => {
    expect(zhUi.timeline.breakLatest).toBe('没休息就只能休息');
    expect(zhUi.timeline.targetFinish).toBe('目标下班');
    expect(zhUi.timeline.hardStop).toBe('强制下班');
    const notes = [zhUi.timeline.breakWindow, zhUi.timeline.breakLatest, zhUi.timeline.targetFinish, zhUi.timeline.hardStop];
    expect(new Set(notes).size).toBe(notes.length);
  });

  it('16:00、17:00 的说明在它们的刻度下面：和刻度的钟点同一个横向位置', () => {
    const world = controlledWorld({});
    const html = render(Timeline, world, initial(world));
    for (const [role, clock] of [
      ['targetFinish', '16:00'],
      ['hardStop', '17:00'],
    ] as const) {
      const label = new RegExp(`<span class="tl-tick-label mono" style="left:([\\d.]+%)[^"]*">${clock}</span>`).exec(html);
      const note = new RegExp(`<span class="tl-note" data-role="${role}" style="left:([\\d.]+%)`).exec(html);
      expect(note?.[1], role).toBe(label?.[1]);
      expect(note?.[1], role).toBeDefined();
    }
  });

  it('休息得很晚（中点离 16:00 不到 NOTE_SPAN 分钟）：不写 16:00 的说明，免得和"休息"叠在一起；17:00 照写', () => {
    // 1307 灾难级退房房在 13 楼门位 4，走 8 分钟、做 48 分钟：351 出发，407 做完，已过 14:30，只能休息；
    // 走回服务间 8 分钟，415 到 445 休息，中点 430，离 16:00（450）20 分钟。
    const world = controlledWorld({ 1307: departure({ mess: 'disaster' }) });
    const done = play(world, waitUntil(world, play(world, initial(world), act.call()), 351), act.service(1307));
    expect(done.minute).toBe(407);
    const rested = play(world, done, act.break());
    expect(last(rested)).toMatchObject({ start: 407, walk: 8, end: 445 });
    const notes = notesIn(render(Timeline, world, rested));
    expect(notes).toEqual({ hardStop: zhUi.timeline.hardStop, breakTaken: zhUi.timeline.breakTaken });
  });

  it('ODD_PARAMS：刻度的钟点从参数换算', () => {
    const world = controlledWorld({}, { params: ODD_PARAMS });
    const html = render(Timeline, world, initial(world));
    const { shift } = ODD_PARAMS;
    for (const minute of [shift.breakEarliest, shift.breakLatest, shift.targetFinish, shift.hardStop]) {
      expect(html).toContain(`>${toClock(minute)}<`);
    }
    expect(html).not.toContain('>17:00<');
  });

  it('"休息"写在实际休息那一段的中点（16:00 那句让不让开按这个位置算）：休息得很晚的那一次是 430 处', () => {
    const world = controlledWorld({ 1307: departure({ mess: 'disaster' }) });
    const done = play(world, waitUntil(world, play(world, initial(world), act.call()), 351), act.service(1307));
    const rested = play(world, done, act.break());
    const html = render(Timeline, world, rested);
    const model = timelineModel(observe(world, rested), world.params);
    expect(model.breakTaken).toEqual({ from: 415, to: 445 });
    const note = /<span class="tl-note" data-role="breakTaken" style="left:([\d.]+)%/.exec(html);
    expect(Number(note?.[1])).toBeCloseTo(percentOf(430, model.end), 9);
  });

  it('休息过了：不再写可以休息和只能休息，改写休息；指针上方是现在的时刻；敲门被拒的房间在回来时间处有小点', () => {
    const world = controlledWorld({ 1203: stayover({ availableFrom: 200 }) });
    const refused = play(world, initial(world), act.service(1203));
    const rested = play(world, waitUntil(world, refused, world.params.shift.breakEarliest), act.break());
    const html = render(Timeline, world, rested);
    expect(rested.minute).toBeGreaterThan(0);
    expect(html).toContain(zhUi.timeline.now(toClock(rested.minute)));
    expect(html).not.toContain(zhUi.timeline.now(toClock(0)));
    expect(html).not.toContain(zhUi.timeline.breakWindow);
    expect(html).not.toContain(zhUi.timeline.breakLatest);
    expect(html).toContain(`>${zhUi.timeline.breakTaken}<`);
    // 10:30 休息的中点离 16:00 很远，16:00、17:00 的说明照写。
    expect(notesIn(html)).toEqual({
      targetFinish: zhUi.timeline.targetFinish,
      hardStop: zhUi.timeline.hardStop,
      breakTaken: zhUi.timeline.breakTaken,
    });
    const comeBack = observe(world, rested).rooms.find((room) => room.id === 1203)?.knownAvailableFrom ?? null;
    if (comeBack === null) throw new Error('1203 没有回来时间');
    expect(html).toContain(zhUi.timeline.comeBackTitle.refused(1203, toClock(comeBack)));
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
  it.each(TIERS)('%s：游戏名、难度档、四个部件和动作栏都在', (tier) => {
    const world = controlledWorld({}, { tier });
    const html = renderScreen(world, initial(world));
    expect(html).toContain(zhUi.title);
    expect(html).toContain(zhUi.tier[tier]);
    for (const part of ['class="timeline"', 'class="floor-plan"', 'class="task-sheet"', 'class="cart"', 'class="action-bar"']) {
      expect(html).toContain(part);
    }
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

/** 页头下面那一句目标和计分（整个 p 元素）。 */
function goalOf(params: Params): string {
  return `<p class="shift-goal">${zhUi.goal(params.penalties.vipLate, params.penalties.rushLate, params.penalties.unfinished)}</p>`;
}

describe('页头下面的目标和计分', () => {
  it.each([...TIERS.map((tier) => [tier, PARAMS[tier]] as const), ['ODD_PARAMS', ODD_PARAMS] as const])(
    '%s：紧跟在页头后面、"怎么玩"和时间轴前面，贵宾超时、催房超时和没做完的每间罚时从参数读',
    (_name, params) => {
      const world = controlledWorld({}, { params });
      const html = renderScreen(world, initial(world));
      expect(html).toContain(`</header>${goalOf(params)}<details class="shift-guide">`);
      expect(html.split('class="shift-goal"').length - 1).toBe(1);
    },
  );

  it.each([...TIERS.map((tier) => [tier, PARAMS[tier]] as const), ['ODD_PARAMS', ODD_PARAMS] as const])(
    '%s："怎么玩"收着（没有 open），点开的那一行取自语言包，里面就是按这一班的 params 画的 Guide，后面紧跟时间轴',
    (_name, params) => {
      const world = controlledWorld({}, { params });
      const html = renderScreen(world, initial(world));
      const guide = renderToStaticMarkup(<Guide params={params} />);
      expect(html).toContain(
        `<details class="shift-guide"><summary>${zhUi.guide.title}</summary>${guide}</details><section class="timeline"`,
      );
      expect(html.split('<details').length - 1).toBe(1);
    },
  );

  it('分钟数真的写进去了：ODD_PARAMS 罚 35、25 和 50，和标准档的 30、20、45 不同；钉住中文的样子', () => {
    expect(ODD_PARAMS.penalties).toEqual({ vipLate: 35, rushLate: 25, unfinished: 50 });
    expect(zhUi.goal(35, 25, 50)).toContain('35');
    expect(zhUi.goal(35, 25, 50)).toContain('25');
    expect(zhUi.goal(35, 25, 50)).toContain('50');
    expect(zhUi.goal(35, 25, 50)).not.toBe(zhUi.goal(50, 25, 35));
    expect(zhUi.goal(35, 25, 50)).not.toBe(zhUi.goal(35, 50, 25));
    expect(zhUi.goal(30, 20, 45)).toBe(
      '成绩是还完车的时刻加罚时，越早越好：贵宾房超时每间罚 30 分钟，催房超时每间罚 20 分钟，收工时没做完的房间每间罚 45 分钟',
    );
  });

  it('整班都在，不被替掉：开过门、敲门被拒、打过电话、预览动作、17:00 以后、班次结束以后都是同一句', () => {
    const world = controlledWorld({
      1201: departure(),
      1203: stayover({ availableFrom: 100 }),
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
        params={world.params}
        selected={selected}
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
    1203: stayover({ availableFrom: 100, descriptionId: 'stayover.business.normal.2' }),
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
    // 催房要到阶段 2 有了事件才有，这里直接改 View：1201 换成 32 的催房时限，一样留在 summary 里。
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
