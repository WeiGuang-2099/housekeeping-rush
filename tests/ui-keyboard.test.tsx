/**
 * 键盘的快捷键在浏览器这一侧（src/ui/keyboard.ts 的 watchKeys），以及和 reducer、主界面连起来的测试。规则本身（keyIntent、
 * focusOf 这些纯函数）在 tests/ui-shortcuts.test.ts。
 *
 * 1. watchKeys 用假的 document（下面的 fakeKeys）：焦点所在的元素可以换，监听器按事件名分开存，press 派发一次 keydown，
 *    给出监听器调了几次 preventDefault；按键的 timeStamp 不写就比上一下晚 SPACED_MS，不会被当成连按。查：不在主界面上（null）
 *    不挂、不记；只在 keydown 上挂一个，取消以后空了；每次按键时读焦点；焦点在这个动作自己的控件上确认时才拦下默认动作；
 *    带修饰键（四个各查一次）、自动重复、输入法组字、已经被拦下的不管；没有预览、预览不合法、班次结束以后；标签名不分大小写，
 *    没有 tabIndex 的元素当 -1；不传 host 就用 document（换成假的）。
 *    防连按：每一下 Enter 的 timeStamp 记进交进去的记性，下一下拿到两次之差；隔 100 毫秒的第二下不确认、不拦，隔 500 毫秒的
 *    照常确认，焦点在哪里都一样；压下的、别的处理函数拦下的、带修饰键的、组字的 Enter 也记，自动重复的和 Esc 不记；记性在
 *    重新订阅以后还在。
 * 2. 和 reducer 连起来，照 App 的接线（主界面上才订阅，model 一变就重新订阅，记性只有一份）：首页上不听；开工以后选了按
 *    Enter 就执行、按 Esc 就取消；按住不放自动重复的不再确认；连按（焦点停在按钮或平面图的方块上，第一下 Enter 打开预览、
 *    重新订阅，100 毫秒以后的第二下不确认，隔够了才确认）；确认收工还车到了结算页就不听，回到结束时的主界面按什么都不管。
 * 3. 主界面画出来的每个能取得焦点的元素（服务端渲染的 HTML 里的按钮、summary 和带 tabindex 的元素，不算 disabled 的），照它的
 *    标签名和属性造一个假的元素，焦点放在它上面按 Enter：确认的正好是游戏名（不在控件上）和这个动作自己的控件，拦下默认动作的
 *    正好是后者；按 Esc 每一个都取消。另查房号按钮的 data-room、等几分钟的按钮的 data-wait 和按钮上的字相同。
 * 4. 平面图上房间方块自己处理的按键（把组件当函数调，tests/helpers/probe.tsx）：正在预览的那一间按 Enter 不再点一次、
 *    不拦下；空格照样点；别的房间按 Enter 点一下。
 * 5. 提示文字：确认、取消按钮的 title 取自语言包（中文和测试语言各画一次）；"怎么玩"的操作那一行写着 Enter 和 Esc。
 * 6. watchEscape（2026-12-22，结算页正在放回放时按 Esc 跳到结尾，什么时候订阅由 SettlementScreen.tsx 定）：焦点在哪里都一样，
 *    只认平常按下的 Esc；取消以后空了；不传 host 就用 document。
 *
 * 测不到的留给 npm run dev 的手动检查：真的按键盘（按钮上的 Enter 是不是真的被 preventDefault 拦下、平面图方块的
 * onKeyDown 是不是真的先于 document 上的监听器跑）、真的焦点（点了按钮以后焦点落在哪里）。
 */

import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { zhUi } from '../src/content/zh/ui';
import { initial, observe, type Action, type State } from '../src/engine';
import { FloorPlan } from '../src/ui/FloorPlan';
import { watchEscape, watchKeys, type FocusElement, type KeyEvent, type KeyHost, type KeyMemory } from '../src/ui/keyboard';
import { previewAction } from '../src/ui/preview';
import { screenProps, shiftReducer, type ScreenData, type ShiftMessage, type ShiftModel } from '../src/ui/shift';
import { ShiftScreen } from '../src/ui/ShiftScreen';
import { ENTER_SETTLE, type KeyIntent } from '../src/ui/shortcuts';
import { act, play, waitUntil } from './helpers/drive';
import { inTestLanguage } from './helpers/language';
import { deepFreeze } from './helpers/play';
import { callInRender, elementsIn, propsOf } from './helpers/probe';
import { endingMessages } from './helpers/settlement';
import { controlledWorld, departure, stayover } from './helpers/world';

/** 假的元素：标签名、属性表，tabIndex 不给就没有这个属性（Element 的类型里本来就没有）。 */
function element(tagName: string, attributes: Readonly<Record<string, string>> = {}, tabIndex?: number): FocusElement {
  const getAttribute = (name: string): string | null => (Object.hasOwn(attributes, name) ? (attributes[name] ?? null) : null);
  return tabIndex === undefined ? { tagName, getAttribute } : { tagName, tabIndex, getAttribute };
}

const BODY = element('BODY', {}, -1);
/** 开新的一班时取得焦点的游戏名。 */
const HEADING = element('H1', {}, -1);
/** 平面图上能点的房间方块（SVG 的标签名是小写的）、任务单的房号按钮。 */
const BLOCK_1204 = element('g', { role: 'button', 'data-room': '1204' }, 0);
const PICK_1204 = element('BUTTON', { type: 'button', 'data-room': '1204' }, 0);
const BLOCK_1201 = element('g', { role: 'button', 'data-room': '1201' }, 0);
const CANCEL = element('BUTTON', { type: 'button', class: 'ab-cancel' }, 0);
const COPY = element('BUTTON', { type: 'button', 'data-copy': 'link' }, 0);
const SUMMARY = element('SUMMARY', {}, 0);
const CALL = element('BUTTON', { type: 'button', 'data-action': 'call' }, 0);
const WAIT = element('BUTTON', { type: 'button', 'data-action': 'wait' }, 0);
const option = (minutes: number): FocusElement => element('BUTTON', { type: 'button', 'data-wait': String(minutes) }, 0);

/** 一次按键的样子：没写的布尔值都是 false；timeStamp 见 SPACED_MS。 */
interface KeyOptions {
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly isComposing: boolean;
  readonly defaultPrevented: boolean;
  readonly timeStamp: number;
}

/** 不写 timeStamp 的按键，比上一下晚这么多毫秒：隔得比 ENTER_SETTLE 久，不会被当成连按。 */
const SPACED_MS = 1000;

interface FakeKeys {
  readonly host: KeyHost;
  /** 把焦点放到 element 上（null 是没有焦点元素）。 */
  readonly focus: (element: FocusElement | null) => void;
  /** 挂在某个事件上的监听器，按挂上的顺序。 */
  readonly listenersOf: (type: string) => readonly ((event: KeyEvent) => void)[];
  /** 挂过监听器的事件名（取消以后没有监听器的也算）。 */
  readonly eventTypes: () => string[];
  /** 派发一次 keydown，给出监听器调了几次 preventDefault。 */
  readonly press: (key: string, options?: Partial<KeyOptions>) => number;
}

/**
 * 假的 document（KeyHost）。派发时照浏览器的做法，按派发那一刻的名单的副本挨个调用：监听器在派发途中取消、重新订阅
 * （照 App 的接线，确认以后 model 变了就重新订阅），新挂上的这一次不调用。按键的 timeStamp 写了就用写的，没写就比上一下
 * 晚 SPACED_MS（第一下是 SPACED_MS）。
 */
function fakeKeys(focused: FocusElement | null = BODY): FakeKeys {
  let active = focused;
  let clock = 0;
  const listeners = new Map<string, ((event: KeyEvent) => void)[]>();
  const listenersOf = (type: string): readonly ((event: KeyEvent) => void)[] => listeners.get(type) ?? [];
  return {
    host: {
      get activeElement() {
        return active;
      },
      addEventListener: (type, listener) => {
        listeners.set(type, [...listenersOf(type), listener]);
      },
      removeEventListener: (type, listener) => {
        listeners.set(
          type,
          listenersOf(type).filter((candidate) => candidate !== listener),
        );
      },
    },
    focus: (next) => {
      active = next;
    },
    listenersOf,
    eventTypes: () => [...listeners.keys()],
    press: (key, options = {}) => {
      let prevented = 0;
      clock = options.timeStamp ?? clock + SPACED_MS;
      const event: KeyEvent = {
        key,
        repeat: options.repeat ?? false,
        ctrlKey: options.ctrlKey ?? false,
        altKey: options.altKey ?? false,
        metaKey: options.metaKey ?? false,
        shiftKey: options.shiftKey ?? false,
        isComposing: options.isComposing ?? false,
        defaultPrevented: options.defaultPrevented ?? false,
        timeStamp: clock,
        preventDefault: () => {
          prevented++;
        },
      };
      for (const listener of [...listenersOf('keydown')]) listener(event);
      return prevented;
    },
  };
}

/** 1201 是还没报已退的退房房，1204 是客人已出门的续住房；没写到的房间是整班不摘牌的请勿打扰房。 */
const world = controlledWorld({ 1201: departure(), 1204: stayover() });
const params = world.params;

/** 主界面交给 watchKeys 的几样：state 这一刻的 View（深度冻结）、params 和正在预览的动作；上一步的 View 它用不上，不给。 */
function screen(selected: Action | null, state: State = initial(world)): ScreenData {
  return { view: deepFreeze(observe(world, state)), before: null, params, selected };
}

/** 收工还车以后的状态：在服务间里等到 10:30 休息，再等到 17:00 还车（强制下班）。 */
function endedState(): State {
  const rested = play(world, waitUntil(world, initial(world), params.shift.breakEarliest), act.break());
  return play(world, waitUntil(world, rested, params.shift.hardStop), act.finish());
}

/** watched 给出的：交给 onKey 的每一次、取消监听的函数、交进去的记性。 */
interface Watched {
  readonly intents: KeyIntent[];
  readonly stop: () => void;
  readonly memory: KeyMemory;
}

/** 订阅 screen，记下交给 onKey 的每一次。记性不给就是一份新的（还没按过 Enter）。 */
function watched(data: ScreenData | null, fake: FakeKeys, memory: KeyMemory = { lastEnter: null }): Watched {
  const intents: KeyIntent[] = [];
  const stop = watchKeys(data, (intent) => intents.push(intent), memory, fake.host);
  return { intents, stop, memory };
}

describe('watchKeys：在 document 上听 keydown', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('不在主界面上（screen 为 null）：不挂监听器，按什么都不派发、不记；返回的函数什么也不做', () => {
    const fake = fakeKeys();
    const { intents, stop, memory } = watched(null, fake);
    expect(fake.eventTypes()).toEqual([]);
    expect(fake.press('Enter') + fake.press('Escape')).toBe(0);
    stop();
    expect(fake.eventTypes()).toEqual([]);
    expect(intents).toEqual([]);
    expect(memory.lastEnter).toBeNull();
  });

  it('主界面上：只在 keydown 上挂一个监听器；取消以后空了，再按什么也不派发', () => {
    const fake = fakeKeys();
    const { intents, stop } = watched(screen(act.call()), fake);
    expect(fake.eventTypes()).toEqual(['keydown']);
    expect(fake.listenersOf('keydown')).toHaveLength(1);
    stop();
    expect(fake.listenersOf('keydown')).toEqual([]);
    expect(fake.press('Enter') + fake.press('Escape')).toBe(0);
    expect(intents).toEqual([]);
  });

  it('焦点不在控件上（body、游戏名、主界面的容器、没有焦点元素）：Enter 确认，不拦下默认动作；Esc 取消，也不拦', () => {
    for (const focused of [BODY, HEADING, element('MAIN'), null]) {
      const fake = fakeKeys(focused);
      const { intents } = watched(screen(act.service(1204)), fake);
      expect(fake.press('Enter'), String(focused?.tagName)).toBe(0);
      expect(fake.press('Escape'), String(focused?.tagName)).toBe(0);
      expect(intents, String(focused?.tagName)).toEqual(['confirm', 'cancel']);
    }
  });

  it('焦点在这个动作自己的控件上：Enter 确认，拦下默认动作，按钮不再点一次；Esc 取消，不拦', () => {
    const cases: readonly (readonly [string, Action, FocusElement])[] = [
      ['平面图上的 1204', act.service(1204), BLOCK_1204],
      ['任务单上的 1204', act.service(1204), PICK_1204],
      ['动作栏的打给主管', act.call(), CALL],
      ['动作栏的等待（上限 5 分钟）', act.wait(5), WAIT],
      ['等 3 分钟的按钮', act.wait(3), option(3)],
      ['等 5 分钟的按钮', act.wait(5), option(5)],
    ];
    for (const [label, action, focused] of cases) {
      const fake = fakeKeys(focused);
      const { intents } = watched(screen(action), fake);
      expect(fake.press('Enter'), label).toBe(1);
      expect(fake.press('Escape'), label).toBe(0);
      expect(intents, label).toEqual(['confirm', 'cancel']);
    }
  });

  it('焦点在别的控件上：Enter 不派发、不拦（浏览器照常点那个控件）；Esc 照样取消', () => {
    const cases: readonly (readonly [string, Action, FocusElement])[] = [
      ['预览 1204，焦点在 1201', act.service(1204), BLOCK_1201],
      ['预览 1204，焦点在取消', act.service(1204), CANCEL],
      ['预览 1204，焦点在复制链接', act.service(1204), COPY],
      ['预览 1204，焦点在"怎么玩"', act.service(1204), SUMMARY],
      ['预览 1204，焦点在打给主管', act.service(1204), CALL],
      ['预览打电话，焦点在 1204', act.call(), PICK_1204],
      ['预览等 3 分钟，焦点在动作栏的等待（点了是 5 分钟）', act.wait(3), WAIT],
      ['预览等 3 分钟，焦点在 5 分钟', act.wait(3), option(5)],
    ];
    for (const [label, action, focused] of cases) {
      const fake = fakeKeys(focused);
      const { intents } = watched(screen(action), fake);
      expect(fake.press('Enter'), label).toBe(0);
      expect(fake.press('Escape'), label).toBe(0);
      expect(intents, label).toEqual(['cancel']);
    }
  });

  it('每次按键时读焦点，不在订阅时读：同一个监听器，焦点换了结果跟着换', () => {
    const fake = fakeKeys(CANCEL);
    const { intents } = watched(screen(act.service(1204)), fake);
    expect(fake.press('Enter')).toBe(0);
    fake.focus(BLOCK_1204);
    expect(fake.press('Enter')).toBe(1);
    fake.focus(BODY);
    expect(fake.press('Enter')).toBe(0);
    fake.focus(BLOCK_1201);
    expect(fake.press('Enter')).toBe(0);
    expect(intents).toEqual(['confirm', 'confirm']);
  });

  it('带修饰键（Ctrl、Alt、Meta、Shift 各一个）、自动重复、输入法组字、已经被拦下的：Enter、Esc 都不派发，也不拦', () => {
    const manners: readonly Partial<KeyOptions>[] = [
      { ctrlKey: true },
      { altKey: true },
      { metaKey: true },
      { shiftKey: true },
      { repeat: true },
      { isComposing: true },
      { defaultPrevented: true },
    ];
    for (const focused of [BODY, BLOCK_1204]) {
      const fake = fakeKeys(focused);
      const { intents } = watched(screen(act.service(1204)), fake);
      for (const manner of manners) {
        expect(fake.press('Enter', manner), JSON.stringify(manner)).toBe(0);
        expect(fake.press('Escape', manner), JSON.stringify(manner)).toBe(0);
      }
      expect(intents).toEqual([]);
      // 平常地按一下：照样确认，说明上面不管是因为那些样子。
      fake.press('Enter');
      expect(intents).toEqual(['confirm']);
    }
  });

  it('没有预览：Enter、Esc 都不管；空格和别的键也不管', () => {
    const fake = fakeKeys();
    const { intents } = watched(screen(null), fake);
    for (const key of ['Enter', 'Escape', ' ', 'a']) expect(fake.press(key)).toBe(0);
    expect(intents).toEqual([]);
  });

  it('预览不合法（1201 还没报已退）：Enter 在哪里都不确认；Esc 照样取消', () => {
    for (const focused of [BODY, element('g', { role: 'button', 'data-room': '1201' }, 0)]) {
      const fake = fakeKeys(focused);
      const { intents } = watched(screen(act.service(1201)), fake);
      expect(fake.press('Enter') + fake.press('Escape')).toBe(0);
      expect(intents).toEqual(['cancel']);
    }
  });

  it('班次结束以后（结束时的主界面）：就算交来一个预览，Enter、Esc 也都不管', () => {
    const fake = fakeKeys();
    const { intents } = watched(screen(act.call(), endedState()), fake);
    expect(fake.press('Enter') + fake.press('Escape')).toBe(0);
    expect(intents).toEqual([]);
  });

  it('标签名不分大小写；没有 tabIndex 属性的元素当 -1：普通的 div 不在控件上，button 照样是别的控件', () => {
    const cases: readonly (readonly [FocusElement, readonly KeyIntent[]])[] = [
      [element('DIV'), ['confirm']],
      [element('div'), ['confirm']],
      [element('DIV', {}, 0), []],
      [element('Button'), []],
      [element('button', { 'data-room': '1204' }), ['confirm']],
      [element('div', { role: 'dialog' }), []],
    ];
    for (const [focused, want] of cases) {
      const fake = fakeKeys(focused);
      const { intents } = watched(screen(act.service(1204)), fake);
      fake.press('Enter');
      expect(intents, `${focused.tagName} ${String(focused.tabIndex)}`).toEqual(want);
    }
  });

  it('不传 host 就用 document（换成假的）', () => {
    const fake = fakeKeys(BLOCK_1204);
    vi.stubGlobal('document', fake.host);
    const intents: KeyIntent[] = [];
    const stop = watchKeys(screen(act.service(1204)), (intent) => intents.push(intent), { lastEnter: null });
    expect(fake.listenersOf('keydown')).toHaveLength(1);
    expect(fake.press('Enter')).toBe(1);
    expect(intents).toEqual(['confirm']);
    stop();
    expect(fake.listenersOf('keydown')).toEqual([]);
  });
});

describe('watchKeys：防连按，记下每一下 Enter 的 timeStamp', () => {
  it('第一次按 Enter（还没记过）照常确认，记下它的 timeStamp', () => {
    const fake = fakeKeys(BLOCK_1204);
    const { intents, memory } = watched(screen(act.service(1204)), fake);
    expect(fake.press('Enter', { timeStamp: 5000 })).toBe(1);
    expect(intents).toEqual(['confirm']);
    expect(memory.lastEnter).toBe(5000);
  });

  it('两下 Enter 隔 100 毫秒：第二下不确认，也不拦下默认动作；隔 500 毫秒：第二下照常确认；焦点在哪里都一样', () => {
    const cases: readonly (readonly [number, readonly KeyIntent[]])[] = [
      [100, []],
      [500, ['confirm']],
    ];
    for (const [gap, second] of cases) {
      for (const focused of [BODY, HEADING, BLOCK_1204, PICK_1204]) {
        const label = `${focused.tagName}，隔 ${gap} 毫秒`;
        const fake = fakeKeys(focused);
        const { intents, memory } = watched(screen(act.service(1204)), fake);
        fake.press('Enter', { timeStamp: 2000 });
        const prevented = fake.press('Enter', { timeStamp: 2000 + gap });
        expect(intents, label).toEqual(['confirm', ...second]);
        expect(prevented, label).toBe(second.length > 0 && focused.tabIndex === 0 ? 1 : 0);
        expect(memory.lastEnter, label).toBe(2000 + gap);
      }
    }
  });

  it('压下的那一下也记：连按三下各隔 300 毫秒，后两下离上一下都不到 ENTER_SETTLE，都不确认', () => {
    const fake = fakeKeys(BODY);
    const { intents, memory } = watched(screen(act.service(1204)), fake);
    for (const at of [0, 300, 600]) fake.press('Enter', { timeStamp: at });
    expect(intents).toEqual(['confirm']);
    expect(memory.lastEnter).toBe(600);
    fake.press('Enter', { timeStamp: 600 + ENTER_SETTLE - 1 });
    fake.press('Enter', { timeStamp: 600 + ENTER_SETTLE - 1 + ENTER_SETTLE });
    expect(intents).toEqual(['confirm', 'confirm']);
  });

  it('别的处理函数拦下的 Enter（平面图的方块自己点了）也记：100 毫秒以后的下一下不确认', () => {
    const fake = fakeKeys(BLOCK_1204);
    const { intents, memory } = watched(screen(act.service(1204)), fake);
    expect(fake.press('Enter', { timeStamp: 3000, defaultPrevented: true })).toBe(0);
    expect(intents).toEqual([]);
    expect(memory.lastEnter).toBe(3000);
    expect(fake.press('Enter', { timeStamp: 3100 })).toBe(0);
    expect(fake.press('Enter', { timeStamp: 3100 + ENTER_SETTLE })).toBe(1);
    expect(intents).toEqual(['confirm']);
  });

  it('带修饰键、输入法组字的 Enter 也记；自动重复的不记；Esc 不记，也不受连按管', () => {
    for (const manner of [{ shiftKey: true }, { ctrlKey: true }, { isComposing: true }] as const) {
      const fake = fakeKeys(BODY);
      const { intents, memory } = watched(screen(act.service(1204)), fake);
      fake.press('Enter', { ...manner, timeStamp: 1000 });
      expect(memory.lastEnter, JSON.stringify(manner)).toBe(1000);
      fake.press('Enter', { timeStamp: 1100 });
      expect(intents, JSON.stringify(manner)).toEqual([]);
    }
    const fake = fakeKeys(BODY);
    const { intents, memory } = watched(screen(act.service(1204)), fake);
    fake.press('Enter', { timeStamp: 0 });
    fake.press('Enter', { timeStamp: 450, repeat: true });
    fake.press('Escape', { timeStamp: 460 });
    expect(memory.lastEnter).toBe(0);
    fake.press('Enter', { timeStamp: 470 });
    expect(intents).toEqual(['confirm', 'cancel', 'confirm']);
    expect(memory.lastEnter).toBe(470);
  });

  it('记性在调用的一方手里：取消订阅、重新订阅以后还在；不在主界面上（null）不挂监听器，也就不记', () => {
    const fake = fakeKeys(BLOCK_1204);
    const memory: KeyMemory = { lastEnter: null };
    const before = watched(screen(null), fake, memory);
    expect(fake.press('Enter', { timeStamp: 1000 })).toBe(0);
    expect(memory.lastEnter).toBe(1000);
    before.stop();
    const after = watched(screen(act.service(1204)), fake, memory);
    expect(fake.press('Enter', { timeStamp: 1100 })).toBe(0);
    expect(after.intents).toEqual([]);
    expect(fake.press('Enter', { timeStamp: 1100 + ENTER_SETTLE })).toBe(1);
    expect(after.intents).toEqual(['confirm']);
    after.stop();
    const away = watched(null, fake, memory);
    fake.press('Enter', { timeStamp: 9000 });
    expect(memory.lastEnter).toBe(1100 + ENTER_SETTLE);
    away.stop();
  });
});

describe('watchEscape：结算页正在放回放时听 Esc', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('焦点在哪里都一样（按钮、标题、进度条、没有焦点元素）：按一下 Esc 叫一次，不拦下默认动作；只在 keydown 上挂一个，取消以后空了', () => {
    for (const focused of [BODY, HEADING, CANCEL, SUMMARY, element('INPUT', { type: 'range' }, 0), null]) {
      const fake = fakeKeys(focused);
      const onEscape = vi.fn();
      const stop = watchEscape(onEscape, fake.host);
      expect(fake.eventTypes()).toEqual(['keydown']);
      expect(fake.listenersOf('keydown')).toHaveLength(1);
      expect(fake.press('Escape'), String(focused?.tagName)).toBe(0);
      expect(onEscape, String(focused?.tagName)).toHaveBeenCalledTimes(1);
      stop();
      expect(fake.listenersOf('keydown')).toEqual([]);
      fake.press('Escape');
      expect(onEscape, String(focused?.tagName)).toHaveBeenCalledTimes(1);
    }
  });

  it('别的键不管；带修饰键（四个各一个）、输入法正在组字、别的处理函数拦下的 Esc 也不管', () => {
    const fake = fakeKeys();
    const onEscape = vi.fn();
    watchEscape(onEscape, fake.host);
    for (const key of ['Enter', ' ', 'e', 'ArrowRight', 'Tab']) fake.press(key);
    const manners: readonly Partial<KeyOptions>[] = [
      { ctrlKey: true },
      { altKey: true },
      { metaKey: true },
      { shiftKey: true },
      { isComposing: true },
      { defaultPrevented: true },
    ];
    for (const manner of manners) fake.press('Escape', manner);
    expect(onEscape).not.toHaveBeenCalled();
    fake.press('Escape');
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('不传 host 就用 document（换成假的）', () => {
    const fake = fakeKeys();
    vi.stubGlobal('document', fake.host);
    const onEscape = vi.fn();
    const stop = watchEscape(onEscape);
    fake.press('Escape');
    expect(onEscape).toHaveBeenCalledTimes(1);
    stop();
    expect(fake.listenersOf('keydown')).toEqual([]);
  });
});

/**
 * 照 App 的接线开一个"应用"（App.tsx 开头第 8 条）：主界面上交 screenProps，首页和结算页上交 null；派发的就是按键的
 * 意思；model 一变就取消、重新订阅。记性和 App 的 useRef 一样只有一份，每次订阅原样交进去。send 也用来模拟鼠标点了按钮、
 * 浏览器照常点了按钮。
 */
function app(first: ShiftModel, fake: FakeKeys): { readonly model: () => ShiftModel; readonly send: (message: ShiftMessage) => void } {
  let model = first;
  let stop = (): void => undefined;
  const memory: KeyMemory = { lastEnter: null };
  const send = (message: ShiftMessage): void => {
    model = shiftReducer(model, message);
    subscribe();
  };
  const subscribe = (): void => {
    stop();
    stop = watchKeys(model.page === 'shift' ? screenProps(model) : null, (intent) => send({ type: intent }), memory, fake.host);
  };
  subscribe();
  return { model: () => model, send };
}

/** 停在首页的这一班（受控世界，标准档）。 */
function homeModel(): ShiftModel {
  return { world, state: initial(world), before: null, selected: null, page: 'home', picking: false };
}

describe('和 reducer 连起来：照 App 的接线', () => {
  it('首页上不听；开工以后选了 1204，焦点在 body 上按 Enter：做了 1204，预览清掉；再选打电话按 Esc：取消，班次不变', () => {
    const fake = fakeKeys(BODY);
    const shift = app(homeModel(), fake);
    expect(fake.listenersOf('keydown')).toEqual([]);
    expect(fake.press('Enter')).toBe(0);
    shift.send({ type: 'begin' });
    expect(fake.listenersOf('keydown')).toHaveLength(1);
    shift.send({ type: 'select', action: act.service(1204) });
    expect(fake.press('Enter')).toBe(0);
    const done = shift.model();
    expect(done.selected).toBeNull();
    expect(done.page).toBe('shift');
    expect(done.state.log.map((entry) => entry.action)).toEqual([act.service(1204)]);
    shift.send({ type: 'select', action: act.call() });
    fake.press('Escape');
    expect(shift.model().selected).toBeNull();
    expect(shift.model().state).toBe(done.state);
    // 监听器始终只有一个：每次 model 变了都先取消上一个。
    expect(fake.listenersOf('keydown')).toHaveLength(1);
  });

  it('等待：焦点在别的分钟数上按 Enter 不确认；焦点在选中的分钟数上按 Enter 确认，拦下默认动作，等的正是那几分钟', () => {
    const fake = fakeKeys(option(5));
    const shift = app(homeModel(), fake);
    shift.send({ type: 'begin' });
    shift.send({ type: 'select', action: act.wait(3) });
    const before = shift.model();
    expect(fake.press('Enter')).toBe(0);
    expect(shift.model()).toBe(before);
    fake.focus(option(3));
    expect(fake.press('Enter')).toBe(1);
    expect(shift.model().state.minute).toBe(3);
    expect(shift.model().selected).toBeNull();
  });

  it('按住 Enter 不放：第一下确认；按钮又被点了一下（浏览器照常点）以后，自动重复的那几下不再确认', () => {
    const fake = fakeKeys(CALL);
    const shift = app(homeModel(), fake);
    shift.send({ type: 'begin' });
    shift.send({ type: 'select', action: act.call() });
    expect(fake.press('Enter')).toBe(1);
    expect(shift.model().state.log).toHaveLength(1);
    // 没有预览时 Enter 由浏览器点按钮，又选了打电话；按住不放，接下来的都是自动重复。
    expect(fake.press('Enter', { repeat: true })).toBe(0);
    shift.send({ type: 'select', action: act.call() });
    for (let i = 0; i < 3; i++) expect(fake.press('Enter', { repeat: true })).toBe(0);
    expect(shift.model().state.log).toHaveLength(1);
    expect(shift.model().selected).toEqual(act.call());
  });

  it('连按：焦点停在打给主管上、还没预览，第一下 Enter 由浏览器点按钮打开预览（重新订阅了），100 毫秒以后的第二下不确认；隔够了再按才确认', () => {
    const fake = fakeKeys(CALL);
    const shift = app(homeModel(), fake);
    shift.send({ type: 'begin' });
    expect(fake.press('Enter', { timeStamp: 10_000 })).toBe(0);
    // 没有预览，这一下不管；浏览器照常点了按钮：选了打电话，model 变了，重新订阅。
    shift.send({ type: 'select', action: act.call() });
    expect(fake.press('Enter', { timeStamp: 10_100 })).toBe(0);
    expect(shift.model().state.log).toEqual([]);
    expect(shift.model().selected).toEqual(act.call());
    // 压下的这一下浏览器也照常点了按钮，又选了同一个预览，再重新订阅一次。
    shift.send({ type: 'select', action: act.call() });
    expect(fake.press('Enter', { timeStamp: 10_100 + ENTER_SETTLE })).toBe(1);
    expect(shift.model().state.log.map((entry) => entry.action)).toEqual([act.call()]);
    expect(shift.model().selected).toBeNull();
  });

  it('连按：平面图的方块，第一下 Enter 由方块自己点（拦下了默认动作），100 毫秒以后的第二下也不确认', () => {
    const fake = fakeKeys(BLOCK_1204);
    const shift = app(homeModel(), fake);
    shift.send({ type: 'begin' });
    // 方块的 onKeyDown 先跑（选了 1204，拦下这次按键），React 还没重画，document 上的监听器拿的还是没有预览的那一刻。
    expect(fake.press('Enter', { timeStamp: 20_000, defaultPrevented: true })).toBe(0);
    shift.send({ type: 'select', action: act.service(1204) });
    // 第二下：正在预览的方块自己不点（roomKeyPicks），快捷键也不确认。
    expect(fake.press('Enter', { timeStamp: 20_100 })).toBe(0);
    expect(shift.model().state.log).toEqual([]);
    expect(fake.press('Enter', { timeStamp: 20_100 + ENTER_SETTLE })).toBe(1);
    expect(shift.model().state.log.map((entry) => entry.action)).toEqual([act.service(1204)]);
  });

  it('确认收工还车：到了结算页，不再听；回到结束时的主界面，按什么都不管', () => {
    const fake = fakeKeys(BODY);
    const shift = app(homeModel(), fake);
    shift.send({ type: 'begin' });
    const messages = endingMessages(params);
    // 最后一对是选收工还车再确认：确认这一下用键盘。
    expect(messages.slice(-2)).toEqual([{ type: 'select', action: act.finish() }, { type: 'confirm' }]);
    for (const message of messages.slice(0, -1)) shift.send(message);
    expect(fake.press('Enter')).toBe(0);
    expect(shift.model().page).toBe('settlement');
    expect(shift.model().state.ended).not.toBeNull();
    expect(fake.listenersOf('keydown')).toEqual([]);
    shift.send({ type: 'show', page: 'shift' });
    expect(fake.listenersOf('keydown')).toHaveLength(1);
    const ended = shift.model();
    for (const key of ['Enter', 'Escape']) expect(fake.press(key)).toBe(0);
    expect(shift.model()).toBe(ended);
  });
});

/** 一个能取得焦点的元素：在 HTML 里怎么叫（第一个类名或标签名，后面跟数据属性的值）、做成的假元素。 */
interface Focusable {
  readonly label: string;
  readonly element: FocusElement;
}

/**
 * 服务端渲染的 HTML 里能取得焦点的元素，按出现的顺序：按钮、summary 和带 tabindex 的元素，不算 disabled 的。属性原样，
 * 标签名照浏览器的样子：HTML 的大写，SVG 的 g 小写；tabIndex 照属性，没写的按钮和 summary 是 0。
 */
function focusablesIn(html: string): Focusable[] {
  const found: Focusable[] = [];
  for (const match of html.matchAll(/<([a-z][a-z0-9]*)((?:\s+[\w-]+="[^"]*")*)\s*>/g)) {
    const tag = match[1] ?? '';
    const attributes: Record<string, string> = Object.fromEntries(
      [...(match[2] ?? '').matchAll(/([\w-]+)="([^"]*)"/g)].map((pair) => [pair[1] ?? '', pair[2] ?? '']),
    );
    const native = tag === 'button' || tag === 'summary';
    const tabindex = attributes.tabindex;
    if ((!native && tabindex === undefined) || Object.hasOwn(attributes, 'disabled')) continue;
    const name = attributes.class?.split(' ')[0] ?? tag;
    const data = attributes['data-room'] ?? attributes['data-action'] ?? attributes['data-wait'];
    found.push({
      label: data === undefined ? name : `${name} ${data}`,
      element: element(tag === 'g' ? tag : tag.toUpperCase(), attributes, tabindex === undefined ? 0 : Number(tabindex)),
    });
  }
  return found;
}

/** 今天要赶的车：16:00，随便一班都行，快捷键不管它。 */
const LINE = 450;

/** 主界面（带复制按钮），正在预览 selected。 */
function screenHtml(selected: Action): string {
  const view = deepFreeze(observe(world, initial(world)));
  const ignore = (): void => undefined;
  return renderToStaticMarkup(
    <ShiftScreen
      view={view}
      before={null}
      params={params}
      selected={selected}
      line={LINE}
      onSelect={ignore}
      onCancel={ignore}
      onConfirm={ignore}
      onCopyLink={() => Promise.resolve(true)}
    />,
  );
}

describe('主界面画出来的每个能取得焦点的元素', () => {
  it('能取得焦点的有：游戏名、声音开关、复制链接、"怎么玩"、每间房的方块和房号、取消、确认、等几分钟的五个按钮、动作栏的五个按钮', () => {
    // 只查有这些（下一个用例挨个按 Enter）：别处以后多了按钮或链接，那是别的控件，Enter 照样不确认。
    const rooms = observe(world, initial(world)).rooms.map((room) => room.id);
    const labels = focusablesIn(screenHtml(act.wait(3))).map((focusable) => focusable.label);
    expect(labels.filter((label) => label.startsWith('fp-room '))).toEqual(rooms.map((room) => `fp-room ${room}`));
    expect(labels.filter((label) => label.startsWith('ts-pick ')).sort()).toEqual(rooms.map((room) => `ts-pick ${room}`).sort());
    expect(labels).toEqual(
      expect.arrayContaining([
        'h1',
        'sound-switch',
        'copy-link-button',
        'summary',
        'ab-cancel',
        'ab-confirm',
        ...[1, 2, 3, 4, 5].map((minutes) => `ab-wait-option ${minutes}`),
        ...['restock', 'call', 'break', 'wait', 'finish'].map((type) => `ab-button ${type}`),
      ]),
    );
  });

  it('焦点放在每一个上按 Enter：确认的正好是游戏名和这个动作自己的控件，拦下默认动作的正好是后者；按 Esc 每一个都取消', () => {
    const cases: readonly (readonly [Action, readonly string[]])[] = [
      [act.service(1204), ['h1', 'fp-room 1204', 'ts-pick 1204']],
      [act.call(), ['h1', 'ab-button call']],
      [act.wait(3), ['h1', 'ab-wait-option 3']],
      [act.wait(5), ['h1', 'ab-wait-option 5', 'ab-button wait']],
      // 不合法：哪里都不确认，确认按钮 disabled，取不到焦点。
      [act.service(1201), []],
    ];
    for (const [selected, want] of cases) {
      const focusables = focusablesIn(screenHtml(selected));
      expect(previewAction(observe(world, initial(world)), params, selected).ok).toBe(want.length > 0);
      const confirmed: string[] = [];
      const claimed: string[] = [];
      for (const { label, element: focused } of focusables) {
        const fake = fakeKeys(focused);
        const { intents } = watched(screen(selected), fake);
        if (fake.press('Enter') > 0) claimed.push(label);
        if (intents.includes('confirm')) confirmed.push(label);
        expect(fake.press('Escape'), label).toBe(0);
        expect(intents.filter((intent) => intent === 'cancel'), label).toEqual(['cancel']);
      }
      expect(confirmed, JSON.stringify(selected)).toEqual(want);
      expect(claimed, JSON.stringify(selected)).toEqual(want.filter((label) => label !== 'h1'));
    }
  });

  it('任务单的房号按钮带 data-room、等几分钟的按钮带 data-wait，和按钮上的字相同', () => {
    const html = screenHtml(act.wait(3));
    const picks = [...html.matchAll(/<button type="button" class="ts-pick" data-room="(\d+)"[^>]*>(\d+)<\/button>/g)];
    expect(picks).toHaveLength(observe(world, initial(world)).rooms.length);
    for (const pick of picks) expect(pick[1]).toBe(pick[2]);
    const options = [...html.matchAll(/<button type="button" class="ab-wait-option mono" data-wait="(\d+)"[^>]*>(\d+)<\/button>/g)];
    expect(options.map((match) => match[2])).toEqual(['1', '2', '3', '4', '5']);
    for (const match of options) expect(match[1]).toBe(match[2]);
  });
});

describe('平面图上房间方块自己处理的按键', () => {
  /** 平面图里某间房的方块（g）的 onKeyDown：把平面图和方块都当函数调，取方块画出来的 g 的属性。 */
  function keyDownOf(room: number, selected: Action | null, onSelect: (action: Action) => void) {
    const view = deepFreeze(observe(world, initial(world)));
    const preview = selected === null ? null : previewAction(view, params, selected);
    const blocks = elementsIn(callInRender(FloorPlan, { view, params, preview, onSelect })).filter(
      (candidate) => typeof candidate.type === 'function' && propsOf(candidate).onPick !== undefined,
    );
    const block = blocks.find((candidate) => {
      const box = propsOf(candidate).box;
      return typeof box === 'object' && box !== null && 'id' in box && box.id === room;
    });
    if (block === undefined || typeof block.type !== 'function') throw new Error(`平面图上没有 ${room} 的方块`);
    const draw = block.type as (props: unknown) => ReactNode;
    const [g] = elementsIn(callInRender(draw, block.props)).filter((candidate) => candidate.type === 'g');
    if (g === undefined) throw new Error(`${room} 的方块没画出 g`);
    expect(propsOf(g)['data-room']).toBe(room);
    const onKeyDown = propsOf(g).onKeyDown;
    if (typeof onKeyDown !== 'function') throw new Error(`${room} 的方块不能按`);
    return (key: string): number => {
      let prevented = 0;
      onKeyDown({
        key,
        preventDefault: () => {
          prevented++;
        },
      });
      return prevented;
    };
  }

  it('正在预览的那一间：Enter 不再点一次、不拦下（留给快捷键确认）；空格照样点一下', () => {
    const picked: Action[] = [];
    const press = keyDownOf(1204, act.service(1204), (action) => picked.push(action));
    expect(press('Enter')).toBe(0);
    expect(picked).toEqual([]);
    expect(press(' ')).toBe(1);
    expect(picked).toEqual([act.service(1204)]);
  });

  it('别的房间、没在预览时：Enter 和空格都点一下，拦下默认动作；Esc 和别的键不管', () => {
    for (const selected of [act.service(1204), act.call(), null]) {
      const picked: Action[] = [];
      const press = keyDownOf(1205, selected, (action) => picked.push(action));
      expect(press('Enter')).toBe(1);
      expect(press(' ')).toBe(1);
      expect(press('Escape') + press('a')).toBe(0);
      expect(picked).toEqual([act.service(1205), act.service(1205)]);
    }
  });
});

describe('告诉玩家', () => {
  it('确认、取消按钮的提示文字取自语言包：中文写着也可以按 Enter、Esc；测试语言画出的是标记', () => {
    expect(zhUi.shortcuts).toEqual({ confirm: '也可以按 Enter', cancel: '也可以按 Esc' });
    const html = screenHtml(act.service(1204));
    expect(html).toContain(`<button type="button" class="ab-cancel" title="${zhUi.shortcuts.cancel}">${zhUi.preview.cancel}</button>`);
    expect(html).toContain(`<button type="button" class="ab-confirm" title="${zhUi.shortcuts.confirm}">${zhUi.preview.confirm}</button>`);
    const view = deepFreeze(observe(world, initial(world)));
    const ignore = (): void => undefined;
    const test = renderToStaticMarkup(
      inTestLanguage(
        <ShiftScreen
          view={view}
          before={null}
          params={params}
          selected={act.service(1201)}
          line={LINE}
          onSelect={ignore}
          onCancel={ignore}
          onConfirm={ignore}
        />,
      ),
    );
    expect(test).toContain('<button type="button" class="ab-cancel" title="[shortcuts.cancel]">[preview.cancel]</button>');
    expect(test).toContain('<button type="button" class="ab-confirm" title="[shortcuts.confirm]" disabled="">[preview.confirm]</button>');
  });

  it('"怎么玩"的操作那一行写着键盘上 Enter 确认、Esc 取消，原来的两句照留', () => {
    const text = zhUi.guide.controls.text();
    expect(text).toBe('先看预览，按“确认”才算数，键盘上 Enter 确认、Esc 取消；确认了不能撤销，刷新页面就从头再来。');
    expect(zhUi.guide.controls.term).toBe('操作');
  });
});
