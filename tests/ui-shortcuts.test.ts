/**
 * 键盘的快捷键（src/ui/shortcuts.ts）的单元测试，只测纯函数；在 document 上听的胶水、和 reducer 连起来、主界面画出来的
 * 每个控件认得对不对在 tests/ui-keyboard.test.tsx。
 *
 * 1. keyIntent 逐个组合查：焦点九种（不在控件上；正在预览的房间、另一间房；动作栏的打给主管、等待（点了是上限 5 分钟）、
 *    收工还车；等 3 分钟、等 5 分钟的按钮；别的控件）× 预览八种（没有；合法的打扫 1204、打电话、等 3 分钟、等 5 分钟；
 *    不合法的打扫 1201、休息、收工还车）× 班次进行中、结束以后 × 按键的样子五种（平常、带修饰键、自动重复、输入法组字、
 *    已经被拦下）× 键八种（Enter、Escape，空格、Tab、a，写法不对的 Esc、enter、Return）× 离上一次 Enter 的毫秒数六种
 *    （没按过、0、ENTER_SETTLE - 1、ENTER_SETTLE、ENTER_SETTLE + 1、很久以前）。期望照文件开头的规则逐条写在 expected
 *    里，焦点的控件点了是哪个动作手写在 FOCI 里，不调用 ownAction。claimsKey 在同样的组合上查。
 * 2. 几个具体的情形写明结果：等待按钮点了是上限那一档，预览等 3 分钟时焦点停在它上面按 Enter 不确认；防连按（ENTER_SETTLE
 *    是 400 毫秒，不到的 Enter 在哪里都不确认、不拦，Esc 不受影响）。
 * 3. focusOf：没有焦点元素、body、html、游戏名、主界面的容器、事件的说明是不在控件上；四个数据属性（写得不对的当别的
 *    控件，几个都有时房间优先，其次动作栏、等几分钟、事件的选项）；原生的控件（tabIndex 为 -1 也算）、有 role 的、tabIndex
 *    不小于 0 的是别的控件。
 * 4. ownAction、sameAction 和平面图上房间方块的 roomKeyPicks。事件的选项按钮在班次里怎么按（Enter 确认选中的选项、Esc
 *    回到两个选项）在 tests/ui-events.test.tsx。
 *
 * 受控世界见 tests/helpers/world.ts：标准档，等待每次最多 5 分钟；08:30 在服务间，1201 是还没报已退的退房房，1204 是
 * 客人已出门的续住房，没写到的房间是整班不摘牌的请勿打扰房。
 */

import { describe, expect, it } from 'vitest';
import { initial, observe, type Action, type View } from '../src/engine';
import { BUTTONS, previewAction, type Preview } from '../src/ui/preview';
import {
  claimsKey,
  ENTER_SETTLE,
  focusOf,
  keyIntent,
  ownAction,
  roomKeyPicks,
  sameAction,
  type FocusFacts,
  type KeyFocus,
  type KeyIntent,
  type KeyPress,
} from '../src/ui/shortcuts';
import { act, play, waitUntil } from './helpers/drive';
import { deepFreeze } from './helpers/play';
import { controlledWorld, departure, stayover } from './helpers/world';

const world = controlledWorld({ 1201: departure(), 1204: stayover() });
const params = world.params;
/** 08:30 开工，在服务间。 */
const VIEW: View = deepFreeze(observe(world, initial(world)));
/** 在服务间等到 10:30 休息，休息完接着等：到 minute 那一刻（不早于休息完）。 */
function restedUntil(minute: number) {
  return waitUntil(world, play(world, waitUntil(world, initial(world), params.shift.breakEarliest), act.break()), minute);
}
/** 17:00 收工还车以后，班次结束。 */
const ENDED: View = deepFreeze(observe(world, play(world, restedUntil(params.shift.hardStop), act.finish())));

/** 平常的一次按键：不带修饰键、不是自动重复、没在组字、没被拦下，之前没按过 Enter。 */
function press(key: string, flags: Partial<Omit<KeyPress, 'key'>> = {}): KeyPress {
  return { key, repeat: false, modifiers: false, composing: false, handled: false, sinceEnter: null, ...flags };
}

/** 按键的样子（离上一次 Enter 多久另算，见 GAPS）。 */
type Manner = Partial<Omit<KeyPress, 'key' | 'sinceEnter'>>;

/** 按键的样子：平常，以及会被整个忽略的四种。 */
const MANNERS: readonly (readonly [string, Manner])[] = [
  ['平常', {}],
  ['带修饰键', { modifiers: true }],
  ['自动重复', { repeat: true }],
  ['输入法组字', { composing: true }],
  ['已经被拦下', { handled: true }],
];

/** 离上一次按下 Enter 的毫秒数：没按过、刚按过、差一毫秒、正好 ENTER_SETTLE、多一毫秒、很久以前。 */
const GAPS: readonly (number | null)[] = [null, 0, ENTER_SETTLE - 1, ENTER_SETTLE, ENTER_SETTLE + 1, 60_000];

/** 键：Enter、Escape 有意思，别的都没有（空格也没有）；写法不对的 Esc、enter、Return 不认。 */
const KEYS: readonly string[] = ['Enter', 'Escape', ' ', 'Tab', 'a', 'Esc', 'enter', 'Return'];

/** 焦点的九种，和它们的控件点了是哪个动作（手写，不调用 ownAction）。不在控件上、别的控件为 null。 */
const FOCI: readonly (readonly [string, KeyFocus, Action | null])[] = [
  ['不在控件上', { kind: 'none' }, null],
  ['正在预览的房间方块或房号 1204', { kind: 'room', room: 1204 }, act.service(1204)],
  ['另一间房 1201', { kind: 'room', room: 1201 }, act.service(1201)],
  ['动作栏的打给主管', { kind: 'action', type: 'call' }, act.call()],
  ['动作栏的等待（点了是上限 5 分钟）', { kind: 'action', type: 'wait' }, act.wait(5)],
  ['动作栏的收工还车', { kind: 'action', type: 'finish' }, act.finish()],
  ['等 3 分钟的按钮', { kind: 'waitOption', minutes: 3 }, act.wait(3)],
  ['等 5 分钟的按钮', { kind: 'waitOption', minutes: 5 }, act.wait(5)],
  ['别的控件', { kind: 'other' }, null],
];

/** 预览的八种：没有，四个合法的，三个不合法的（还没报已退、10:30 以前休息、没休息就收工）。 */
const ACTIONS: readonly (Action | null)[] = [
  null,
  act.service(1204),
  act.call(),
  act.wait(3),
  act.wait(5),
  act.service(1201),
  act.break(),
  act.finish(),
];

function previewOf(view: View, action: Action | null): Preview | null {
  return action === null ? null : previewAction(view, params, action);
}

/** 照文件开头的规则逐条写出的期望。gap 是离上一次 Enter 的毫秒数，owns 是焦点的控件点了的动作，legal 是预览合不合法。 */
function expected(
  key: string,
  manner: Manner,
  gap: number | null,
  focus: KeyFocus,
  owns: Action | null,
  action: Action | null,
  legal: boolean,
  ended: boolean,
): KeyIntent | null {
  // 第 1 条：没在预览、班次结束了、四种要忽略的按键样子，都不管。
  if (action === null || ended || Object.values(manner).some((flag) => flag)) return null;
  // 第 2 条：Esc 取消，焦点在哪里、预览合不合法、刚按过 Enter 没有都一样。
  if (key === 'Escape') return 'cancel';
  // 第 3 条：Enter 只在预览合法、离上一次 Enter 已经过了 ENTER_SETTLE 毫秒（没按过就不用等）时确认，并且焦点不在控件上，
  // 或者在这个动作自己的控件上。别的键都不管。
  if (key !== 'Enter' || !legal) return null;
  if (gap !== null && gap < ENTER_SETTLE) return null;
  if (focus.kind === 'none') return 'confirm';
  return owns !== null && JSON.stringify(owns) === JSON.stringify(action) ? 'confirm' : null;
}

describe('keyIntent：逐个组合', () => {
  it('预览：打扫 1204、打电话、等 3 和 5 分钟合法，打扫 1201、休息、收工还车不合法；结束以后都不合法', () => {
    expect(ACTIONS.map((action) => previewOf(VIEW, action)?.ok ?? null)).toEqual([null, true, true, true, true, false, false, false]);
    for (const action of ACTIONS) expect(previewOf(ENDED, action)?.ok ?? false).toBe(false);
    expect(ENDED.ended).not.toBeNull();
    expect(VIEW.ended).toBeNull();
  });

  it('每个组合都照规则；要确认时，焦点在控件上（第 2 种）才拦下默认动作', () => {
    let cases = 0;
    let confirms = 0;
    let cancels = 0;
    for (const [view, ended] of [
      [VIEW, false],
      [ENDED, true],
    ] as const) {
      for (const action of ACTIONS) {
        const preview = previewOf(view, action);
        for (const [focusName, focus, owns] of FOCI) {
          for (const [mannerName, manner] of MANNERS) {
            for (const key of KEYS) {
              for (const gap of GAPS) {
                const label = `${ended ? '结束以后' : '进行中'}，预览 ${JSON.stringify(action)}，焦点在${focusName}，${mannerName}按 ${JSON.stringify(key)}，离上一次 Enter ${String(gap)} 毫秒`;
                const intent = keyIntent(press(key, { ...manner, sinceEnter: gap }), focus, preview, view, params);
                const want = expected(key, manner, gap, focus, owns, action, preview?.ok ?? false, ended);
                expect(intent, label).toBe(want);
                expect(claimsKey(intent, focus), label).toBe(want === 'confirm' && focus.kind !== 'none');
                cases++;
                if (intent === 'confirm') confirms++;
                if (intent === 'cancel') cancels++;
              }
            }
          }
        }
      }
    }
    expect(cases).toBe(2 * ACTIONS.length * FOCI.length * MANNERS.length * KEYS.length * GAPS.length);
    // 确认：四个合法的预览上各自不在控件上那一次，加上自己的控件：1204 的房间、打电话的按钮、等 3 分钟的按钮、等 5 分钟的
    // 按钮和动作栏的等待（上限 5 分钟），一共 4 + 5 = 9 次，乘上不算连按的四种间隔（没按过、ENTER_SETTLE、多一毫秒、很久）。
    // 取消：进行中七个预览 × 九种焦点 × 六种间隔（Esc 不管隔多久）。
    expect(confirms).toBe(9 * 4);
    expect(cancels).toBe(7 * FOCI.length * GAPS.length);
  });
});

describe('keyIntent：防连按', () => {
  /** 离上一次 Enter gap 毫秒、焦点在 focus 上按 key，预览的是 1204。 */
  const after = (gap: number | null, focus: KeyFocus, key = 'Enter'): KeyIntent | null =>
    keyIntent(press(key, { sinceEnter: gap }), focus, previewOf(VIEW, act.service(1204)), VIEW, params);
  const foci: readonly KeyFocus[] = [{ kind: 'none' }, { kind: 'room', room: 1204 }];

  it('ENTER_SETTLE 是 400 毫秒', () => {
    expect(ENTER_SETTLE).toBe(400);
  });

  it('离上一次 Enter 不到 ENTER_SETTLE 毫秒：焦点不在控件上、在这个动作自己的控件上都不确认，也不拦下默认动作', () => {
    for (const gap of [0, 1, 100, ENTER_SETTLE - 1]) {
      for (const focus of foci) {
        expect(after(gap, focus), `${gap} ${focus.kind}`).toBeNull();
        expect(claimsKey(after(gap, focus), focus)).toBe(false);
      }
    }
  });

  it('之前没按过、正好 ENTER_SETTLE、更久以后：照常确认', () => {
    for (const gap of [null, ENTER_SETTLE, ENTER_SETTLE + 1, 5000]) {
      for (const focus of foci) expect(after(gap, focus), `${String(gap)} ${focus.kind}`).toBe('confirm');
    }
  });

  it('Esc 不受影响：刚按过 Enter 也照样取消', () => {
    for (const gap of [0, ENTER_SETTLE - 1]) {
      for (const focus of foci) expect(after(gap, focus, 'Escape')).toBe('cancel');
    }
  });
});

describe('keyIntent：几个具体的情形', () => {
  const at = (action: Action, focus: KeyFocus, key = 'Enter'): KeyIntent | null =>
    keyIntent(press(key), focus, previewOf(VIEW, action), VIEW, params);

  it('点了 1204 以后焦点留在 1204 上按 Enter：确认，拦下默认动作；焦点在 body 上：确认，不拦', () => {
    expect(at(act.service(1204), { kind: 'room', room: 1204 })).toBe('confirm');
    expect(claimsKey('confirm', { kind: 'room', room: 1204 })).toBe(true);
    expect(at(act.service(1204), { kind: 'none' })).toBe('confirm');
    expect(claimsKey('confirm', { kind: 'none' })).toBe(false);
  });

  it('预览 1204 时焦点在另一间房、取消、复制链接这些控件上按 Enter：不管，让浏览器点那个控件', () => {
    expect(at(act.service(1204), { kind: 'room', room: 1205 })).toBeNull();
    expect(at(act.service(1204), { kind: 'other' })).toBeNull();
    expect(at(act.service(1204), { kind: 'action', type: 'call' })).toBeNull();
  });

  it('等待：动作栏的"等待"点了是上限那一档；预览等 3 分钟时焦点在它上面按 Enter 不确认，在"3"上才确认', () => {
    expect(ownAction({ kind: 'action', type: 'wait' }, VIEW, params)).toEqual(act.wait(params.waitStepMinutes));
    expect(at(act.wait(3), { kind: 'action', type: 'wait' })).toBeNull();
    expect(at(act.wait(3), { kind: 'waitOption', minutes: 5 })).toBeNull();
    expect(at(act.wait(3), { kind: 'waitOption', minutes: 3 })).toBe('confirm');
    expect(at(act.wait(5), { kind: 'action', type: 'wait' })).toBe('confirm');
  });

  it('不合法的预览：Enter 在哪里都不确认，Esc 照样取消', () => {
    for (const [, focus] of FOCI) {
      expect(at(act.service(1201), focus)).toBeNull();
      expect(at(act.service(1201), focus, 'Escape')).toBe('cancel');
    }
  });

  it('空格不另有意思：焦点不在控件上、在自己的控件上都不管', () => {
    expect(at(act.service(1204), { kind: 'none' }, ' ')).toBeNull();
    expect(at(act.service(1204), { kind: 'room', room: 1204 }, ' ')).toBeNull();
  });

  it('claimsKey：只有确认、焦点在控件上时为 true；取消和不管都不拦', () => {
    const foci: readonly KeyFocus[] = FOCI.map(([, focus]) => focus);
    for (const focus of foci) {
      expect(claimsKey('confirm', focus)).toBe(focus.kind !== 'none');
      expect(claimsKey('cancel', focus)).toBe(false);
      expect(claimsKey(null, focus)).toBe(false);
    }
  });
});

/** 一个元素的几样，没写的取 body 的样子（没有 role 和数据属性，tabIndex 为 -1）。 */
function facts(tag: string, more: Partial<Omit<FocusFacts, 'tag'>> = {}): FocusFacts {
  return { tag, tabIndex: -1, role: null, room: null, action: null, wait: null, option: null, ...more };
}

describe('focusOf：焦点所在的元素是什么', () => {
  it('不在控件上：没有焦点元素、body、html、tabIndex 为 -1 的游戏名和事件的说明、主界面的容器、只能由程序放焦点的 div', () => {
    for (const element of [null, facts('body'), facts('html'), facts('h1'), facts('p'), facts('main'), facts('div'), facts('section')]) {
      expect(focusOf(element), JSON.stringify(element)).toEqual({ kind: 'none' });
    }
  });

  it('房间：平面图上能点的方块（role 为 button、tabIndex 为 0 的 g）和任务单的房号按钮都带 data-room', () => {
    expect(focusOf(facts('g', { role: 'button', tabIndex: 0, room: '1204' }))).toEqual({ kind: 'room', room: 1204 });
    expect(focusOf(facts('button', { tabIndex: 0, room: '1305' }))).toEqual({ kind: 'room', room: 1305 });
    // 做完以后不能点了的方块（没有 role 和 tabIndex）焦点还留在上面时，也还是那间房，不当不在控件上。
    expect(focusOf(facts('g', { room: '1204' }))).toEqual({ kind: 'room', room: 1204 });
  });

  it('动作栏的五个按钮（data-action）、等几分钟的按钮（data-wait）和事件的选项按钮（data-option，值原样是选项的编号）', () => {
    for (const type of BUTTONS) expect(focusOf(facts('button', { tabIndex: 0, action: type }))).toEqual({ kind: 'action', type });
    for (const minutes of [1, 2, 3, 4, 5]) {
      expect(focusOf(facts('button', { tabIndex: 0, wait: String(minutes) }))).toEqual({ kind: 'waitOption', minutes });
    }
    for (const option of ['register', 'ignore', 'refuse', 'open', 'x 1']) {
      expect(focusOf(facts('button', { tabIndex: 0, option }))).toEqual({ kind: 'respondOption', option });
    }
  });

  it('数据属性写得不对：当别的控件，不当不在控件上', () => {
    for (const room of ['', 'abc', '012', '-1', '1.5', ' 1204', '1204 ', '1e3', '99999999999999999999']) {
      expect(focusOf(facts('g', { room })), room).toEqual({ kind: 'other' });
    }
    for (const action of ['', 'service', 'respond', 'Wait', 'call ', 'select']) {
      expect(focusOf(facts('button', { action })), action).toEqual({ kind: 'other' });
    }
    for (const wait of ['', 'x', '03', '-3', '2.5']) {
      expect(focusOf(facts('button', { wait })), wait).toEqual({ kind: 'other' });
    }
    expect(focusOf(facts('button', { option: '' }))).toEqual({ kind: 'other' });
  });

  it('几个数据属性都有时：房间优先，其次动作栏，再次等几分钟，最后事件的选项', () => {
    expect(focusOf(facts('button', { room: '1204', action: 'call', wait: '3', option: 'register' }))).toEqual({
      kind: 'room',
      room: 1204,
    });
    expect(focusOf(facts('button', { action: 'call', wait: '3', option: 'register' }))).toEqual({ kind: 'action', type: 'call' });
    expect(focusOf(facts('button', { wait: '3', option: 'register' }))).toEqual({ kind: 'waitOption', minutes: 3 });
  });

  it('别的控件：原生的控件（tabIndex 为 -1 的也算）、有 role 的、tabIndex 不小于 0 的', () => {
    for (const tag of ['a', 'area', 'button', 'input', 'select', 'textarea', 'summary']) {
      expect(focusOf(facts(tag, { tabIndex: 0 })), tag).toEqual({ kind: 'other' });
      expect(focusOf(facts(tag)), `${tag}，tabIndex 为 -1`).toEqual({ kind: 'other' });
    }
    expect(focusOf(facts('div', { role: 'dialog' }))).toEqual({ kind: 'other' });
    expect(focusOf(facts('main', { role: 'main' }))).toEqual({ kind: 'other' });
    expect(focusOf(facts('div', { tabIndex: 0 }))).toEqual({ kind: 'other' });
    expect(focusOf(facts('g', { tabIndex: 2 }))).toEqual({ kind: 'other' });
  });
});

describe('ownAction 和 sameAction', () => {
  it('ownAction：房间是去那里打扫，动作栏的按钮照 buttonAction，等几分钟的按钮是等那几分钟，选项按钮是回应选那个选项；不在控件上、别的控件为 null', () => {
    expect(ownAction({ kind: 'room', room: 1204 }, VIEW, params)).toEqual(act.service(1204));
    expect(ownAction({ kind: 'action', type: 'restock' }, VIEW, params)).toEqual(act.restock());
    expect(ownAction({ kind: 'action', type: 'call' }, VIEW, params)).toEqual(act.call());
    expect(ownAction({ kind: 'action', type: 'break' }, VIEW, params)).toEqual(act.break());
    expect(ownAction({ kind: 'action', type: 'wait' }, VIEW, params)).toEqual(act.wait(5));
    expect(ownAction({ kind: 'action', type: 'finish' }, VIEW, params)).toEqual(act.finish());
    expect(ownAction({ kind: 'waitOption', minutes: 2 }, VIEW, params)).toEqual(act.wait(2));
    expect(ownAction({ kind: 'respondOption', option: 'register' }, VIEW, params)).toEqual(act.respond('register'));
    expect(ownAction({ kind: 'none' }, VIEW, params)).toBeNull();
    expect(ownAction({ kind: 'other' }, VIEW, params)).toBeNull();
  });

  it('ownAction：动作栏的等待跟着这一刻的上限走（16:58 只能等 2 分钟）', () => {
    const late = observe(world, restedUntil(params.shift.hardStop - 2));
    expect(ownAction({ kind: 'action', type: 'wait' }, late, params)).toEqual(act.wait(2));
  });

  it('sameAction：种类相同，打扫的房间、等待的分钟数、回应的选项也相同；属性的先后不要紧', () => {
    const all: readonly Action[] = [
      act.service(1204),
      act.service(1201),
      act.restock(),
      act.call(),
      act.break(),
      act.wait(3),
      act.wait(5),
      act.respond('a'),
      act.respond('b'),
      act.finish(),
    ];
    all.forEach((a, i) => {
      all.forEach((b, j) => {
        expect(sameAction(a, b), `${JSON.stringify(a)} 和 ${JSON.stringify(b)}`).toBe(i === j);
      });
    });
    expect(sameAction({ room: 1204, type: 'service' }, act.service(1204))).toBe(true);
    expect(sameAction({ minutes: 3, type: 'wait' }, act.wait(3))).toBe(true);
  });
});

describe('roomKeyPicks：平面图上的房间方块自己处理的按键', () => {
  it('空格总算点一下；Enter 在别的房间上算点一下，在正在预览的那一间上留给快捷键；别的键都不算', () => {
    expect(roomKeyPicks(' ', false)).toBe(true);
    expect(roomKeyPicks(' ', true)).toBe(true);
    expect(roomKeyPicks('Enter', false)).toBe(true);
    expect(roomKeyPicks('Enter', true)).toBe(false);
    for (const key of ['Escape', 'Tab', 'a', 'Spacebar', 'enter']) {
      expect(roomKeyPicks(key, false), key).toBe(false);
      expect(roomKeyPicks(key, true), key).toBe(false);
    }
  });
});
