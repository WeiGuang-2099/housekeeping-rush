/**
 * 键盘的快捷键在浏览器这一侧的胶水：在 document 上听 keydown，读这次按键和焦点所在的元素，交给 shortcuts.ts 的纯函数判，
 * 要确认或取消就交给 onKey（App 派发 reducer 的 confirm、cancel）。规则都在 shortcuts.ts。
 *
 * 1. 浏览器对象由参数传进来（KeyHost，默认是 document）。默认值在调用时才求，所以在 Node 里导入这个文件不出错；测试传一个
 *    假的。src/ui 和 App.tsx 里碰浏览器全局对象的只有几个胶水文件（tests/ui-boundary.test.ts 的第 7 条），这里是键盘的
 *    那一个。只在 effect 里调用（App.tsx），渲染时不调用。
 * 2. 只在主界面上听：App 在主界面上交进来这一刻的 screenProps（用到 View、params 和正在预览的动作），首页和结算页上交
 *    null，这时不挂监听器。model 一变 App 就重新订阅，监听器手里的预览总是这一刻的，不会拿着上一步的预览去确认。预览在按键
 *    时照 View 和 params 算（preview.ts 的 previewAction，和主界面画出来的是同一个）。
 * 3. 听的是冒泡阶段，在 React 之后：React 的事件挂在 #root 上，组件自己的 onKeyDown（平面图上的房间方块）先跑，它拦下的
 *    按键（defaultPrevented）这里不管，只是 Enter 照样记下时刻（第 5 条）。
 * 4. 焦点在每次按键时读（document.activeElement），不在订阅时读：标签名、tabIndex、role 和四个数据属性（data-room、
 *    data-action、data-wait、data-option），交给 focusOf 认。焦点在这个动作自己的控件上确认时（claimsKey）拦下默认动作，
 *    按钮不再点一次；别的时候不拦。
 * 5. 防连按（shortcuts.ts 开头第 3 条）：每一下不是自动重复的 Enter 都把它的 timeStamp 记进 memory.lastEnter，不管
 *    keyIntent 判了什么，别的处理函数拦下的（平面图的方块自己点了）、带修饰键的也记；这一下的 sinceEnter 是它和上一次记下的
 *    时刻之差，先算再记。memory 由调用的一方持有、每次订阅原样交进来（App 用 useRef）：打开预览的那一下 Enter 正是让 model
 *    变了、要重新订阅的那一下，记在监听器自己身上，重新订阅就丢了。不在主界面上不挂监听器，也就不记。时刻只用事件自己的
 *    timeStamp，不读系统时间（tests/ui-boundary.test.ts 的第 7 条）。
 * 6. 结算页正在放回放时另听一个键（watchEscape）：Esc 跳到结尾，焦点在哪里都一样。
 */

import { previewAction } from './preview';
import type { ScreenData } from './shift';
import { claimsKey, focusOf, keyIntent, type FocusFacts, type KeyIntent, type KeyPress } from './shortcuts';

/** 用到的那一小部分 KeyboardEvent。 */
export interface KeyEvent {
  readonly key: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly isComposing: boolean;
  readonly defaultPrevented: boolean;
  /** 按下的时刻，毫秒（DOMHighResTimeStamp）：只拿来算两下 Enter 隔了多久。 */
  readonly timeStamp: number;
  preventDefault(): void;
}

/** 按键之间要记住的（文件开头第 5 条）：上一次按下 Enter（不算自动重复）的 timeStamp，还没记过为 null。 */
export interface KeyMemory {
  lastEnter: number | null;
}

/** 用到的那一小部分 Element。HTML 和 SVG 的元素都有 tabIndex，Element 的类型里没有，所以写成可选的，没有当 -1。 */
export interface FocusElement {
  readonly tagName: string;
  readonly tabIndex?: number;
  getAttribute(name: string): string | null;
}

/** 用到的那一小部分 document。 */
export interface KeyHost {
  readonly activeElement: FocusElement | null;
  addEventListener(type: 'keydown', listener: (event: KeyEvent) => void): void;
  removeEventListener(type: 'keydown', listener: (event: KeyEvent) => void): void;
}

/**
 * 在 host 上听 keydown（见文件开头）：screen 为 null（不在主界面上）时不挂，返回什么也不做的函数；否则挂一个监听器，
 * 返回取消监听的函数。上一次按 Enter 的时刻读写 memory（文件开头第 5 条）。
 */
export function watchKeys(
  screen: ScreenData | null,
  onKey: (intent: KeyIntent) => void,
  memory: KeyMemory,
  host: KeyHost = document,
): () => void {
  if (screen === null) return () => undefined;
  const { view, params, selected } = screen;
  const listener = (event: KeyEvent): void => {
    const press = pressOf(event, memory.lastEnter);
    if (press.key === 'Enter' && !press.repeat) memory.lastEnter = event.timeStamp;
    const focus = focusOf(factsOf(host.activeElement));
    const preview = selected === null ? null : previewAction(view, params, selected);
    const intent = keyIntent(press, focus, preview, view, params);
    if (intent === null) return;
    if (claimsKey(intent, focus)) event.preventDefault();
    onKey(intent);
  };
  host.addEventListener('keydown', listener);
  return () => host.removeEventListener('keydown', listener);
}

/** 在 host 上听 Esc（文件开头第 6 条），返回取消监听的函数。带修饰键的、输入法正在组字的、别的处理函数拦下的不算。 */
export function watchEscape(onEscape: () => void, host: KeyHost = document): () => void {
  const listener = (event: KeyEvent): void => {
    if (event.key !== 'Escape' || modified(event) || event.isComposing || event.defaultPrevented) return;
    onEscape();
  };
  host.addEventListener('keydown', listener);
  return () => host.removeEventListener('keydown', listener);
}

function modified(event: KeyEvent): boolean {
  return event.ctrlKey || event.altKey || event.metaKey || event.shiftKey;
}

/** 这次按键的几样（KeyPress）：四个修饰键按着哪个都算带修饰键；sinceEnter 是离 lastEnter 过了几毫秒。 */
function pressOf(event: KeyEvent, lastEnter: number | null): KeyPress {
  return {
    key: event.key,
    repeat: event.repeat,
    modifiers: modified(event),
    composing: event.isComposing,
    handled: event.defaultPrevented,
    sinceEnter: lastEnter === null ? null : event.timeStamp - lastEnter,
  };
}

/** 焦点所在元素的几样（FocusFacts），原样读出来，标签名换成小写（HTML 的标签名是大写的）。没有焦点元素为 null。 */
function factsOf(element: FocusElement | null): FocusFacts | null {
  if (element === null) return null;
  return {
    tag: element.tagName.toLowerCase(),
    tabIndex: element.tabIndex ?? -1,
    role: element.getAttribute('role'),
    room: element.getAttribute('data-room'),
    action: element.getAttribute('data-action'),
    wait: element.getAttribute('data-wait'),
    option: element.getAttribute('data-option'),
  };
}
