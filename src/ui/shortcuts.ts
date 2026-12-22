/**
 * 键盘的快捷键（2026-12-14 试玩反馈：每走一步都要点房间、看预览、再到屏幕底下点"确认"）：主界面上、班次进行中、
 * 正在预览时，Enter 确认，Esc 取消。确认以后不能撤销（docs/DESIGN.md 的"撤销"），所以 Enter 只在不会按错的地方确认。
 * 这里是纯函数；在 document 上听 keydown、读焦点所在的元素的胶水在 keyboard.ts。
 *
 * 1. 什么时候管（keyIntent）：正在预览（preview 不为 null），班次还没结束（view.ended 为 null）。首页和结算页上不听：
 *    App 只在主界面上订阅（keyboard.ts）。带 Ctrl、Alt、Meta、Shift 的，按住不放自动重复的，输入法正在组字的，已经被
 *    别的处理函数拦下的（defaultPrevented，例如平面图上房间方块自己处理的按键）都不管。空格不另有意思。离上一次按下
 *    Enter 不到 ENTER_SETTLE 毫秒的 Enter 也不确认（防连按，见第 3 条），Esc 不受这一条管。
 * 2. Esc：取消预览，焦点在哪里都一样。
 * 3. Enter：预览合法（preview.ok），离上一次按下 Enter 已经过了 ENTER_SETTLE（400）毫秒（之前没按过就不用等），
 *    才确认，并且焦点
 *    - 不在控件上（focusOf 给 none）：body，或者只能由程序放焦点的元素，例如开新的一班时取得焦点的游戏名（h1，tabIndex
 *      为 -1）；
 *    - 或者在这个动作自己的控件上（ownAction 和预览的动作相同）：正在预览的那间房的方块或房号（平面图、任务单），按
 *      buttonAction 点了正是这个动作的动作栏按钮，选的正是这几分钟的等待按钮，选的正是这个选项的回应按钮。这时拦下
 *      浏览器的默认动作（claimsKey），那个控件不再点一次。
 *    要回应的事件弹出时焦点在它的说明上（ActionBar.tsx，tabIndex 为 -1，不在控件上）：选了一个选项以后按 Enter 确认，
 *    Esc 取消、回到两个选项；没选选项时没有预览，Enter 什么也不做（第 1 条）。
 *    焦点在别的控件上（别的房间、取消、别的分钟数、复制链接、"怎么玩"的 summary……）时不管，照浏览器平常的样子点那个控件。
 *    焦点在"确认"上也不管：浏览器自己点它，只确认一次。
 *    防连按：焦点停在一个控件上、还没在预览时，第一下 Enter 由浏览器点那个控件（平面图的方块是它自己点）打开预览，焦点
 *    就停在了这个动作自己的控件上，手一抖或者心急连按的第二下就会确认，来不及看预览（和不让"再点一次房间就确认"是同一个
 *    道理）。所以离上一次 Enter 不到 ENTER_SETTLE 毫秒的 Enter 不确认，焦点在哪里都一样。压下的这一下不拦下默认动作：
 *    浏览器照常点那个控件，只是又选了同一个预览；平面图上正在预览的那个方块自己也不点（第 6 条）。上一次 Enter 的时刻由
 *    keyboard.ts 记：不算自动重复的每一下都记，不管这里判了什么，别的处理函数拦下的也记。
 * 4. 预览打开时不挪焦点（这里和组件都不动它）：焦点要是挪到"确认"上，碰一下空格就确认了。
 * 5. 焦点所在的元素是什么（focusOf）：先看四个数据属性。data-room：平面图上每个房间方块都带（做完的、还不能进的也带），
 *    任务单的每一行（tr）和房号按钮也带，其中取得到焦点的只有能点的方块和房号按钮；data-action：动作栏的五个按钮；
 *    data-wait：等几分钟的那一排按钮；data-option：要回应的事件的选项按钮（值是选项的编号，空串当写得不对）。写得不对的
 *    当别的控件。没有这几个属性的，原生的控件（按钮、链接、输入框、summary 这些）、有 role 的、按 Tab 走得到的（tabIndex
 *    不小于 0）都是别的控件，其余（body、html、tabIndex 为 -1 的游戏名和事件的说明）是不在控件上。认不准的一律当别的控件：
 *    宁可不管，不误确认。
 * 6. 平面图上能点的房间方块是 role 为 button 的 g，按键由它自己的 onKeyDown 处理（FloorPlan.tsx），在 document 上的
 *    监听器之前跑（React 的事件挂在 #root 上）。roomKeyPicks：空格和 Enter 算点一下，但正在预览的那一间，Enter 留给
 *    快捷键：方块不再点一次，也不拦下这次按键，和原生的按钮被快捷键拦下默认动作一样。
 */

import type { Action, Minute, Params, RoomId, View } from '../engine';
import { BUTTONS, buttonAction, type ButtonType, type Preview } from './preview';

/** 一次按键：keyboard.ts 从 KeyboardEvent 读出来的几样。 */
export interface KeyPress {
  /** KeyboardEvent 的 key：'Enter'、'Escape'、' '（空格）…… */
  readonly key: string;
  /** 按住不放时自动重复的那几次。 */
  readonly repeat: boolean;
  /** 同时按着 Ctrl、Alt、Meta（Command 或 Windows 键）或 Shift。 */
  readonly modifiers: boolean;
  /** 输入法正在组字。 */
  readonly composing: boolean;
  /** 已经被别的处理函数拦下了（defaultPrevented）。 */
  readonly handled: boolean;
  /** 离上一次按下 Enter（不算自动重复）过了几毫秒；之前没记下过为 null。 */
  readonly sinceEnter: number | null;
}

/**
 * 离上一次按下 Enter 不到这么多毫秒的 Enter 不确认（文件开头第 3 条的防连按）。这是界面上防手抖、防连按的间隔，
 * 不是玩法规则，所以不放进 params（和 CopyLink.tsx 的 COPIED_MS 一样是界面自己的常数）。
 */
export const ENTER_SETTLE = 400;

/** 焦点所在的元素：keyboard.ts 从 document.activeElement 读出来的几样，都是原样。 */
export interface FocusFacts {
  /** 标签名，小写：HTML 的 button、h1、body，SVG 的 g…… */
  readonly tag: string;
  /** tabIndex：按 Tab 走得到的不小于 0；body、只能由程序放焦点的游戏名是 -1。 */
  readonly tabIndex: number;
  /** role 属性；没有为 null。下面四个数据属性也一样。 */
  readonly role: string | null;
  readonly room: string | null;
  readonly action: string | null;
  readonly wait: string | null;
  readonly option: string | null;
}

/** 焦点在哪里（见文件开头第 5 条）。 */
export type KeyFocus =
  | { readonly kind: 'none' }
  | { readonly kind: 'room'; readonly room: RoomId }
  | { readonly kind: 'action'; readonly type: ButtonType }
  | { readonly kind: 'waitOption'; readonly minutes: Minute }
  | { readonly kind: 'respondOption'; readonly option: string }
  | { readonly kind: 'other' };

/** 按键要派发的消息：确认或取消（shift.ts 的 confirm、cancel）。 */
export type KeyIntent = 'confirm' | 'cancel';

/** 原生的控件：没写 tabIndex 也走得到，Enter 在它们上面另有意思（点按钮、打开链接、展开 summary……）。 */
const NATIVE_CONTROLS: readonly string[] = ['a', 'area', 'button', 'input', 'select', 'textarea', 'summary'];

const NONE: KeyFocus = { kind: 'none' };
const OTHER: KeyFocus = { kind: 'other' };

/** 焦点所在的元素是什么，规则见文件开头第 5 条。焦点不在任何元素上（null）当不在控件上。 */
export function focusOf(facts: FocusFacts | null): KeyFocus {
  if (facts === null) return NONE;
  if (facts.room !== null) {
    const room = wholeNumber(facts.room);
    return room === null ? OTHER : { kind: 'room', room };
  }
  if (facts.action !== null) {
    const type = BUTTONS.find((button) => button === facts.action);
    return type === undefined ? OTHER : { kind: 'action', type };
  }
  if (facts.wait !== null) {
    const minutes = wholeNumber(facts.wait);
    return minutes === null ? OTHER : { kind: 'waitOption', minutes };
  }
  if (facts.option !== null) return facts.option === '' ? OTHER : { kind: 'respondOption', option: facts.option };
  const control = NATIVE_CONTROLS.includes(facts.tag) || facts.role !== null || facts.tabIndex >= 0;
  return control ? OTHER : NONE;
}

/** 十进制写的非负整数，不带符号、空白和前导零（data-room="1204"、data-wait="3"）；别的写法为 null。 */
function wholeNumber(text: string): number | null {
  if (!/^(?:0|[1-9]\d*)$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}

/** 这次按键要确认、取消，还是不管（null），规则见文件开头第 1 到 3 条。 */
export function keyIntent(
  press: KeyPress,
  focus: KeyFocus,
  preview: Preview | null,
  view: View,
  params: Params,
): KeyIntent | null {
  if (press.modifiers || press.repeat || press.composing || press.handled) return null;
  if (preview === null || view.ended !== null) return null;
  if (press.key === 'Escape') return 'cancel';
  if (press.key !== 'Enter' || !preview.ok || tooSoon(press.sinceEnter)) return null;
  if (focus.kind === 'none') return 'confirm';
  const own = ownAction(focus, view, params);
  return own !== null && sameAction(own, preview.action) ? 'confirm' : null;
}

/** 离上一次按下 Enter 还不到 ENTER_SETTLE 毫秒：这一下当连按，不确认（文件开头第 3 条）。之前没按过（null）的不算。 */
function tooSoon(sinceEnter: number | null): boolean {
  return sinceEnter !== null && sinceEnter < ENTER_SETTLE;
}

/** 要不要拦下浏览器的默认动作：焦点在这个动作自己的控件上确认时拦（文件开头第 3 条），那个控件不再点一次；别的时候不拦。 */
export function claimsKey(intent: KeyIntent | null, focus: KeyFocus): boolean {
  return intent === 'confirm' && focus.kind !== 'none';
}

/**
 * 焦点所在的控件自己点了是哪个动作：房间是去那里打扫，动作栏的按钮照 buttonAction（等待是上限那一档），等几分钟的按钮是
 * 等那几分钟，选项按钮是回应选那个选项。不在控件上、别的控件为 null。
 */
export function ownAction(focus: KeyFocus, view: View, params: Params): Action | null {
  switch (focus.kind) {
    case 'room':
      return { type: 'service', room: focus.room };
    case 'action':
      return buttonAction(focus.type, view, params);
    case 'waitOption':
      return { type: 'wait', minutes: focus.minutes };
    case 'respondOption':
      return { type: 'respond', option: focus.option };
    case 'none':
    case 'other':
      return null;
  }
}

/** 两个动作是不是同一个：种类相同，打扫的房间、等待的分钟数、回应的选项也相同。 */
export function sameAction(a: Action, b: Action): boolean {
  switch (a.type) {
    case 'service':
      return b.type === 'service' && b.room === a.room;
    case 'wait':
      return b.type === 'wait' && b.minutes === a.minutes;
    case 'respond':
      return b.type === 'respond' && b.option === a.option;
    case 'restock':
    case 'call':
    case 'break':
    case 'finish':
      return b.type === a.type;
  }
}

/** 平面图上能点的房间方块自己处理的按键算不算点一下（文件开头第 6 条）：空格算；Enter 在正在预览的那一间上留给快捷键。 */
export function roomKeyPicks(key: string, selected: boolean): boolean {
  return key === ' ' || (key === 'Enter' && !selected);
}
