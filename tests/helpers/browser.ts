/**
 * 假的浏览器（src/ui/address.ts 的 BrowserHost），网址那一项的测试用，不改全局变量（要当 window 用时由测试自己 stubGlobal）。
 *
 * - 地址栏是可变的字符串，location.href 是读它的 getter；history.state 的初值是一个独一无二的标记对象。
 * - pushState、replaceState 记下（种类、state、网址），并把地址栏改成 new URL(url, 地址栏).href。
 * - 监听器按事件名分开存：go 只派发 popstate，挂在别的事件上（例如 hashchange）的监听器不会被调用。
 * - 剪贴板可以配成成功、拒绝、同步抛错或者没有，写进去的字记下来。
 */

import type { BrowserHost } from '../../src/ui/address';

/** 一条历史记录的改动。 */
export interface HistoryCall {
  readonly kind: 'push' | 'replace';
  readonly state: unknown;
  readonly url: string;
}

/** 剪贴板的样子：成功、拒绝、同步抛错、没有。 */
export type ClipboardMode = 'ok' | 'reject' | 'throw' | 'none';

export interface FakeHost {
  readonly host: BrowserHost;
  /** 现在地址栏里的网址。 */
  readonly href: () => string;
  readonly calls: HistoryCall[];
  /** 挂在某个事件上的监听器，按挂上的顺序。 */
  readonly listenersOf: (type: string) => readonly (() => void)[];
  /** 挂过监听器的事件名（取消以后没有监听器的也算）。 */
  readonly eventTypes: () => string[];
  /** 写进剪贴板的字。 */
  readonly written: string[];
  /** history.state 的初值。 */
  readonly marker: object;
  /** 模拟前进后退到 url：地址栏换成它，state 换成 state，依次调用 popstate 的监听器。 */
  readonly go: (url: string, state?: unknown) => void;
}

export function fakeHost(start: string, clipboard: ClipboardMode = 'ok'): FakeHost {
  let current = new URL(start).href;
  const marker = { marker: 'history-state' };
  let state: unknown = marker;
  const calls: HistoryCall[] = [];
  const listeners = new Map<string, (() => void)[]>();
  const written: string[] = [];
  const record = (kind: HistoryCall['kind'], data: unknown, url: string): void => {
    calls.push({ kind, state: data, url });
    state = data;
    current = new URL(url, current).href;
  };
  const writeText = (text: string): Promise<void> => {
    written.push(text);
    if (clipboard === 'throw') throw new Error('测试：剪贴板同步抛错');
    return clipboard === 'ok' ? Promise.resolve() : Promise.reject(new Error('测试：剪贴板拒绝'));
  };
  const listenersOf = (type: string): readonly (() => void)[] => listeners.get(type) ?? [];
  const host: BrowserHost = {
    location: {
      get href() {
        return current;
      },
    },
    history: {
      get state() {
        return state;
      },
      pushState: (data, _unused, url) => record('push', data, url),
      replaceState: (data, _unused, url) => record('replace', data, url),
    },
    navigator: clipboard === 'none' ? {} : { clipboard: { writeText } },
    addEventListener: (type, listener) => {
      listeners.set(type, [...listenersOf(type), listener]);
    },
    removeEventListener: (type, listener) => {
      listeners.set(
        type,
        listenersOf(type).filter((candidate) => candidate !== listener),
      );
    },
  };
  return {
    host,
    href: () => current,
    calls,
    listenersOf,
    eventTypes: () => [...listeners.keys()],
    written,
    marker,
    go: (url, next = null) => {
      current = new URL(url, current).href;
      state = next;
      for (const listener of listenersOf('popstate')) listener();
    },
  };
}
