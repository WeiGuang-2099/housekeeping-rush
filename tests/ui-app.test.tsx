/**
 * 网址那一项的界面：复制链接（src/ui/CopyLink.tsx）、主界面页头里的复制按钮、App 按网址给的这一班开班。
 * 在 Node 里用 react-dom/server 渲染，不套 LanguageProvider（context 的默认值是中文）；用测试语言画的在 tests/ui-language.test.tsx。
 *
 * 1. CopyLinkView：三种状态的标记；CopyLink 刚画出来和平常的样子逐字相同。
 * 2. 点了以后的逻辑（copyWithStatus、clearNoteLater）：服务端渲染不执行事件处理函数和 effect，这两个函数用假的 setStatus、
 *    假的 onCopy 和假的计时器测（已复制的提示 3 秒、失败的 8 秒以后清空，连点重新计时，卸载时取消）。
 * 3. 点击这条路：服务端渲染不输出事件处理函数，所以把组件当函数调（在一个探针组件的渲染里调，hook 才有地方挂），
 *    沿返回的元素树查：CopyLinkView 的按钮只挂了 onClick，就是传进来的 onCopy；ShiftScreen 页头里 CopyLink 收到的 onCopy
 *    就是 onCopyLink；CopyLink 交给 CopyLinkView 的处理函数一调用，就同步调用传进来的 onCopy（前面没有 await），
 *    onCopy 同步抛错也不抛出来；App 交给主界面的 onCopyLink 把这一班的分享链接写进剪贴板（window 换成假的浏览器）。
 * 4. ShiftScreen：不给 onCopyLink 时页头和加复制链接以前逐字相同；给了以后复制按钮在页头里、难度档后面。
 * 5. App：画出来的就是 initialLink 那一班的主界面（带复制按钮），三个不同的链接画出三份不同的 HTML；能在 Node 里画出来，
 *    说明渲染时不碰 window、document、location、history（Node 没有这几个）。navigator 和 crypto 在 Node 里是全局对象，
 *    渲染测试抓不到，靠 tests/ui-boundary.test.ts 的第 7 条。
 * 6. 类型：ShiftScreenProps 的键正好是这几个，多一个 seed 之类的键就过不了类型检查。
 * 7. 接线：App 订阅 popstate 并派发 open、复制链接的回调跟着这一班换，main.tsx 在渲染之前读一次网址，CopyLink 的状态从平常
 *    开始、提示由 effect 定时清空、点击交给 copyWithStatus。effect 和 useCallback 的依赖在 react-dom/server 里看不到，
 *    照源码查（去掉注释、空白和末尾的逗号再比）；自检把几种写错的样子写进源码试过，都会被抓到。
 * 测不到的留给 npm run dev 的手动检查：样式（提示绝对定位、不占布局：提示出现时按钮不挪、页头高度不变；vitest 把 .css 的
 * 导入换成空串，连样式表的写法也读不到）、真的点按钮、真的前进后退、真的过了 3 秒和 8 秒以后清空。
 */

import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import appSource from '../src/App.tsx?raw';
import mainSource from '../src/main.tsx?raw';
import copyLinkSource from '../src/ui/CopyLink.tsx?raw';
import { App } from '../src/App';
import { zhUi } from '../src/content/zh/ui';
import { initial } from '../src/engine';
import {
  clearNoteLater,
  COPIED_MS,
  CopyLink,
  CopyLinkView,
  copyWithStatus,
  FAILED_MS,
  type CopyLinkViewProps,
  type CopyStatus,
} from '../src/ui/CopyLink';
import { shareHref, type ShiftLink } from '../src/ui/link';
import { ShiftScreen, type ShiftScreenProps } from '../src/ui/ShiftScreen';
import { screenProps, startShift } from '../src/ui/shift';
import { fakeHost } from './helpers/browser';
import { stripComments } from './helpers/source';
import { controlledWorld } from './helpers/world';

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;
/** 不做任何事的复制回调。 */
const copyNothing = (): Promise<boolean> => Promise.resolve(false);

/** 平常（还没复制过）的复制链接。 */
const IDLE_COPY_LINK = `<div class="copy-link"><button type="button" class="copy-link-button" data-copy="link">${zhUi.link.copy}</button><span class="copy-link-note" role="status"></span></div>`;

describe('CopyLinkView', () => {
  it('平常：按钮的字取自语言包，说明那一行画出来、是空的', () => {
    expect(renderToStaticMarkup(<CopyLinkView status="idle" onCopy={ignore} />)).toBe(IDLE_COPY_LINK);
  });

  it('已复制、失败：说明那一行分别是两句', () => {
    const cases: readonly (readonly [CopyStatus, string])[] = [
      ['copied', zhUi.link.copied],
      ['failed', zhUi.link.copyFailed],
    ];
    for (const [status, note] of cases) {
      expect(renderToStaticMarkup(<CopyLinkView status={status} onCopy={ignore} />), status).toBe(
        `<div class="copy-link"><button type="button" class="copy-link-button" data-copy="link">${zhUi.link.copy}</button><span class="copy-link-note" role="status">${note}</span></div>`,
      );
    }
  });

  it('CopyLink 刚画出来：和平常的样子逐字相同', () => {
    expect(renderToStaticMarkup(<CopyLink onCopy={copyNothing} />)).toBe(IDLE_COPY_LINK);
  });

  it('中文的三句：按钮写"复制链接"；已复制那句说别人打开是同一个班次，失败那句说从地址栏复制，两句不同', () => {
    expect(zhUi.link.copy).toBe('复制链接');
    expect(zhUi.link.copied).toContain('同一个班次');
    expect(zhUi.link.copyFailed).toContain('地址栏');
    expect(zhUi.link.copyFailed).not.toBe(zhUi.link.copied);
  });
});

/** 记下 setStatus 收到的每个状态。 */
function statusRecorder(): { readonly seen: CopyStatus[]; readonly setStatus: (status: CopyStatus) => void } {
  const seen: CopyStatus[] = [];
  return {
    seen,
    setStatus: (status) => {
      seen.push(status);
    },
  };
}

describe('copyWithStatus：点一次复制', () => {
  it('先设回平常，在同一个调用里调用 onCopy（前面没有 await），成功以后设成已复制', async () => {
    const { seen, setStatus } = statusRecorder();
    let copies = 0;
    const done = copyWithStatus(() => {
      copies++;
      // onCopy 被调用的时候，平常已经设好了。
      expect(seen).toEqual(['idle']);
      return Promise.resolve(true);
    }, setStatus);
    expect(copies).toBe(1);
    expect(seen).toEqual(['idle']);
    await done;
    expect(seen).toEqual(['idle', 'copied']);
  });

  it('给了 false、promise 失败：设成失败', async () => {
    for (const onCopy of [() => Promise.resolve(false), () => Promise.reject(new Error('测试：复制失败'))]) {
      const { seen, setStatus } = statusRecorder();
      await copyWithStatus(onCopy, setStatus);
      expect(seen).toEqual(['idle', 'failed']);
    }
  });

  it('onCopy 同步抛错：不抛出来，照样设成失败（onCopy 仍在这次调用里同步调用）', async () => {
    const { seen, setStatus } = statusRecorder();
    let copies = 0;
    let done: Promise<void> | undefined;
    expect(() => {
      done = copyWithStatus(() => {
        copies++;
        throw new Error('测试：同步抛错');
      }, setStatus);
    }).not.toThrow();
    expect(copies).toBe(1);
    await done;
    expect(seen).toEqual(['idle', 'failed']);
  });
});

describe('clearNoteLater：提示过一会儿清空', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** 两种提示和各自留多久。 */
  const NOTES: readonly (readonly [CopyStatus, number])[] = [
    ['copied', COPIED_MS],
    ['failed', FAILED_MS],
  ];

  it.each(NOTES)('%s：%i 毫秒以后设回平常，早一毫秒都还在', (status, delay) => {
    vi.useFakeTimers();
    const { seen, setStatus } = statusRecorder();
    clearNoteLater(status, setStatus);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(delay - 1);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual(['idle']);
  });

  it('失败的提示比已复制的留得久：已复制的清空了，失败的还在，到 8 秒才清空', () => {
    vi.useFakeTimers();
    const copied = statusRecorder();
    const failed = statusRecorder();
    clearNoteLater('copied', copied.setStatus);
    clearNoteLater('failed', failed.setStatus);
    vi.advanceTimersByTime(COPIED_MS);
    expect(copied.seen).toEqual(['idle']);
    expect(failed.seen).toEqual([]);
    vi.advanceTimersByTime(FAILED_MS - COPIED_MS);
    expect(failed.seen).toEqual(['idle']);
  });

  it.each(NOTES)('%s：连点时重新计时（上一次的清理取消了旧的计时器，从再点的那一刻重新算 %i 毫秒）', (status, delay) => {
    vi.useFakeTimers();
    const { seen, setStatus } = statusRecorder();
    const cleanup = clearNoteLater(status, setStatus);
    vi.advanceTimersByTime(delay - 10);
    cleanup?.();
    clearNoteLater(status, setStatus);
    vi.advanceTimersByTime(delay - 1);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual(['idle']);
  });

  it.each(NOTES)('%s：卸载时（effect 的清理）取消计时器，以后再也不设回平常', (status, delay) => {
    vi.useFakeTimers();
    const { seen, setStatus } = statusRecorder();
    const cleanup = clearNoteLater(status, setStatus);
    vi.advanceTimersByTime(delay - 1);
    cleanup?.();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(delay * 10);
    expect(seen).toEqual([]);
  });

  it('平常：没有提示，什么也不做，不定计时器', () => {
    vi.useFakeTimers();
    const { seen, setStatus } = statusRecorder();
    expect(clearNoteLater('idle', setStatus)).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(FAILED_MS * 10);
    expect(seen).toEqual([]);
  });

  it('COPIED_MS 是 3 秒，FAILED_MS 是 8 秒', () => {
    expect(COPIED_MS).toBe(3000);
    expect(FAILED_MS).toBe(8000);
  });
});

/** 主界面的页头。 */
function headerOf(html: string): string {
  const match = /<header class="shift-header">[\s\S]*?<\/header>/.exec(html);
  if (match === null) throw new Error('主界面没有页头');
  return match[0];
}

describe('ShiftScreen 的页头', () => {
  const world = controlledWorld({}, { tier: 'tight' });
  const view = screenProps({ world, state: initial(world), selected: null }).view;

  function screen(onCopyLink?: () => Promise<boolean>): string {
    return renderToStaticMarkup(
      onCopyLink === undefined ? (
        <ShiftScreen view={view} params={world.params} selected={null} onSelect={ignore} onCancel={ignore} onConfirm={ignore} />
      ) : (
        <ShiftScreen
          view={view}
          params={world.params}
          selected={null}
          onSelect={ignore}
          onCancel={ignore}
          onConfirm={ignore}
          onCopyLink={onCopyLink}
        />
      ),
    );
  }

  it('不给 onCopyLink：页头和加复制链接以前逐字相同，全页没有复制按钮', () => {
    const html = screen();
    expect(headerOf(html)).toBe(
      `<header class="shift-header"><h1>${zhUi.title}</h1><span class="shift-tier">${zhUi.tier.tight}</span></header>`,
    );
    expect(html).not.toContain('data-copy');
  });

  it('给了 onCopyLink：复制按钮在页头里、难度档后面，全页只有这一个', () => {
    const html = screen(copyNothing);
    expect(headerOf(html)).toBe(
      `<header class="shift-header"><h1>${zhUi.title}</h1><span class="shift-tier">${zhUi.tier.tight}</span>${IDLE_COPY_LINK}</header>`,
    );
    expect(html.split('data-copy=').length - 1).toBe(1);
  });

  it('除了页头，别的部分和不给 onCopyLink 时逐字相同', () => {
    expect(screen(copyNothing).replace(IDLE_COPY_LINK, '')).toBe(screen());
  });
});

/** id、aria-labelledby、aria-describedby 的值一律换成同一个占位：useId 的具体写法随组件树的位置和 React 的版本变。 */
function withoutIds(html: string): string {
  return html.replace(/(?<![\w-])(id|aria-labelledby|aria-describedby)="[^"]*"/g, '$1="(id)"');
}

/** App 画出来应当是什么样：initialLink 那一班开工时的主界面，带复制按钮。 */
function expectedApp(link: ShiftLink): string {
  const data = screenProps(startShift(link.seed, link.tier));
  return renderToStaticMarkup(
    <ShiftScreen
      view={data.view}
      params={data.params}
      selected={data.selected}
      onSelect={ignore}
      onCancel={ignore}
      onConfirm={ignore}
      onCopyLink={copyNothing}
    />,
  );
}

describe('App', () => {
  const links: readonly ShiftLink[] = [
    { seed: 'k7m2qx', tier: 'standard' },
    { seed: '小样 1', tier: 'tight' },
    { seed: 'sim-0', tier: 'weekend' },
  ];

  it.each(links)('$seed $tier：画出来的就是这一班开工时的主界面，带复制按钮', (link) => {
    const html = renderToStaticMarkup(<App initialLink={link} />);
    expect(withoutIds(html)).toBe(withoutIds(expectedApp(link)));
    expect(headerOf(html)).toContain(IDLE_COPY_LINK);
    expect(html).toContain(zhUi.tier[link.tier]);
  });

  it('三个链接画出三份两两不同的 HTML：App 用的确实是 initialLink', () => {
    const pages = links.map((link) => withoutIds(renderToStaticMarkup(<App initialLink={link} />)));
    expect(new Set(pages).size).toBe(pages.length);
  });

  it('同一个链接画两次逐字相同；只差种子的两个链接画出来不同', () => {
    const link: ShiftLink = { seed: 'k7m2qx', tier: 'standard' };
    expect(renderToStaticMarkup(<App initialLink={link} />)).toBe(renderToStaticMarkup(<App initialLink={link} />));
    expect(withoutIds(renderToStaticMarkup(<App initialLink={{ seed: 'k7m2qy', tier: 'standard' }} />))).not.toBe(
      withoutIds(renderToStaticMarkup(<App initialLink={link} />)),
    );
  });

  it('Node 里没有 window、document、location、history：上面画得出来，说明渲染时没碰它们', () => {
    for (const name of ['window', 'document', 'location', 'history']) expect(name in globalThis, name).toBe(false);
  });
});

/**
 * 在一次服务端渲染里把 component 当函数调一次，返回它给出的元素树。在探针组件的渲染里调，component 里的 hook
 * （useText、useState、useReducer 这些）才有地方挂；返回的元素树里，子组件只是元素，没有渲染。
 */
function callInRender<P>(component: (props: P) => ReactNode, props: P): ReactNode {
  const results: ReactNode[] = [];
  function Probe() {
    results.push(component(props));
    return null;
  }
  renderToStaticMarkup(<Probe />);
  if (results.length !== 1) throw new Error(`探针渲染了 ${results.length} 次`);
  return results[0];
}

/** 元素树里的全部元素，深度优先，含 node 本身。只展开 props.children，不渲染子组件。 */
function elementsIn(node: ReactNode): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap((child: ReactNode) => elementsIn(child));
  if (!isValidElement(node)) return [];
  const { children } = node.props as { readonly children?: ReactNode };
  return [node, ...elementsIn(children)];
}

/** 元素树里唯一一个类型是 type 的元素；没有或者不止一个就让测试失败。 */
function onlyElement(node: ReactNode, type: unknown): ReactElement {
  const found = elementsIn(node).filter((element) => element.type === type);
  const [element] = found;
  if (element === undefined || found.length !== 1) throw new Error(`应当正好有一个，实际有 ${found.length} 个`);
  return element;
}

describe('点击这条路：把组件当函数调，查返回的元素树', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('CopyLinkView：按钮只挂了一个事件处理函数 onClick，就是传进来的 onCopy（删掉或改成 onDoubleClick 都会被抓到）', () => {
    const onCopy = (): void => undefined;
    for (const status of ['idle', 'copied', 'failed'] as const) {
      const button = onlyElement(callInRender(CopyLinkView, { status, onCopy }), 'button');
      const props = button.props as Readonly<Record<string, unknown>>;
      expect(Object.keys(props).filter((key) => /^on[A-Z]/.test(key)), status).toEqual(['onClick']);
      expect(props.onClick, status).toBe(onCopy);
    }
  });

  it('ShiftScreen：页头里正好一个 CopyLink，收到的 onCopy 就是 onCopyLink；不给 onCopyLink 就一个都没有', () => {
    const world = controlledWorld({}, { tier: 'tight' });
    const data = screenProps({ world, state: initial(world), selected: null });
    const base = { view: data.view, params: data.params, selected: null, onSelect: ignore, onCancel: ignore, onConfirm: ignore };
    const onCopyLink = (): Promise<boolean> => Promise.resolve(true);
    const tree = callInRender(ShiftScreen, { ...base, onCopyLink });
    const link = onlyElement(onlyElement(tree, 'header'), CopyLink);
    expect((link.props as { readonly onCopy: unknown }).onCopy).toBe(onCopyLink);
    expect(onlyElement(tree, CopyLink)).toBe(link);
    expect(elementsIn(callInRender(ShiftScreen, base)).filter((element) => element.type === CopyLink)).toEqual([]);
  });

  it('CopyLink：画的是平常的 CopyLinkView；交给它的处理函数一调用，就同步调用传进来的 onCopy 正好一次（前面没有 await）', () => {
    let copies = 0;
    const onCopy = (): Promise<boolean> => {
      copies++;
      return Promise.resolve(true);
    };
    const view = onlyElement(callInRender(CopyLink, { onCopy }), CopyLinkView);
    const props = view.props as CopyLinkViewProps;
    expect(props.status).toBe('idle');
    expect(copies).toBe(0);
    props.onCopy();
    expect(copies).toBe(1);
  });

  it('CopyLink：onCopy 同步抛错时，交给 CopyLinkView 的处理函数不抛出来', () => {
    const onCopy = (): Promise<boolean> => {
      throw new Error('测试：同步抛错');
    };
    const props = onlyElement(callInRender(CopyLink, { onCopy }), CopyLinkView).props as CopyLinkViewProps;
    expect(() => props.onCopy()).not.toThrow();
  });

  it('App：交给主界面的是 screenProps 的三样和 onCopyLink；onCopyLink 同步把这一班的分享链接写进剪贴板（window 换成假的浏览器）', async () => {
    const link: ShiftLink = { seed: 'k7m2qx', tier: 'tight' };
    const screen = onlyElement(callInRender(App, { initialLink: link }), ShiftScreen);
    const props = screen.props as ShiftScreenProps;
    const data = screenProps(startShift(link.seed, link.tier));
    expect(props.view).toStrictEqual(data.view);
    expect(props.params).toBe(data.params);
    expect(props.selected).toBeNull();
    if (props.onCopyLink === undefined) throw new Error('App 没有把复制链接的回调交给主界面');
    const address = 'https://example.test/housekeeping-rush/?seed=k7m2qx&tier=tight&from=singlemessage#y';
    const fake = fakeHost(address);
    vi.stubGlobal('window', fake.host);
    const copied = props.onCopyLink();
    expect(fake.written).toEqual([shareHref(address, link)]);
    expect(fake.written).toEqual(['https://example.test/housekeeping-rush/?seed=k7m2qx&tier=tight']);
    expect(await copied).toBe(true);
  });
});

/** ShiftScreenProps 的键正好是这几个：多一个（例如 seed）或少一个都过不了类型检查。写法同 src/content/types.ts。 */
type Exactly<A, B> = [Exclude<A, B> | Exclude<B, A>] extends [never] ? true : false;
type MustBeTrue<T extends true> = T;
export type ShiftScreenPropsAreExactlyThese = MustBeTrue<
  Exactly<keyof ShiftScreenProps, 'view' | 'params' | 'selected' | 'onSelect' | 'onCancel' | 'onConfirm' | 'onCopyLink'>
>;

/** 去掉注释、所有空白和右括号前多行写法末尾的逗号，用来比对接线，不受换行和缩进影响。 */
function compact(source: string): string {
  return stripComments(source)
    .replace(/\s+/g, '')
    .replace(/,(?=[)\]}])/g, '');
}

/** source 里缺了哪几行接线（按 compact 以后比），没有缺的是空数组。 */
function missingWiring(source: string, required: readonly (readonly [string, string])[]): string[] {
  const code = compact(source);
  return required.filter(([, snippet]) => !code.includes(compact(snippet))).map(([label]) => `缺少：${label}`);
}

const APP_WIRING: readonly (readonly [string, string])[] = [
  [
    '在 effect 里订阅 popstate，派发 open，只订阅一次',
    "useEffect(() => watchAddress((link) => dispatch({ type: 'open', seed: link.seed, tier: link.tier })), []);",
  ],
  ['复制的是正在玩的这一班，回调跟着 model 换', 'const onCopyLink = useCallback(() => copyLink(shiftLink(model)), [model]);'],
  ['把回调交给主界面', 'onCopyLink={onCopyLink}'],
];

/** App.tsx 的接线问题。另外查渲染时不读网址：App.tsx 里不出现 openAddress（它只在 main.tsx 和 watchAddress 里调用）。 */
function appWiringProblems(source: string): string[] {
  const problems = missingWiring(source, APP_WIRING);
  if (/\bopenAddress\b/.test(stripComments(source))) problems.push('App.tsx 里出现了 openAddress：渲染时不读网址');
  return problems;
}

const MAIN_WIRING: readonly (readonly [string, string])[] = [
  ['在渲染之前读一次网址', 'const initialLink = openAddress();'],
  ['把读到的这一班交给 App', '<App initialLink={initialLink} />'],
];

/** main.tsx 的接线问题：另外查读网址在 createRoot 之前。 */
function mainWiringProblems(source: string): string[] {
  const problems = missingWiring(source, MAIN_WIRING);
  const code = compact(source);
  const read = code.indexOf(compact('const initialLink = openAddress();'));
  const render = code.indexOf('createRoot(');
  if (read < 0 || render < 0 || read > render) problems.push('读网址要在 createRoot 之前');
  return problems;
}

const COPY_LINK_WIRING: readonly (readonly [string, string])[] = [
  ['状态从平常开始', "const [status, setStatus] = useState<CopyStatus>('idle');"],
  ['提示由 effect 定时清空，状态变了就重新来', 'useEffect(() => clearNoteLater(status, setStatus), [status]);'],
  ['点的时候交给 copyWithStatus', 'void copyWithStatus(onCopy, setStatus);'],
  ['按状态画，点了调 copy', '<CopyLinkView status={status} onCopy={copy} />'],
];

describe('接线（照源码查）', () => {
  it('App：订阅 popstate 派发 open，复制链接的回调跟着这一班换、交给主界面，渲染时不读网址', () => {
    expect(appWiringProblems(appSource)).toEqual([]);
  });

  it('main.tsx：在 createRoot 之前读一次网址，交给 App', () => {
    expect(mainWiringProblems(mainSource)).toEqual([]);
  });

  it('CopyLink：状态、定时清空和点击都接上了', () => {
    expect(missingWiring(copyLinkSource, COPY_LINK_WIRING)).toEqual([]);
  });

  it('compact：去掉注释、空白和末尾的逗号，换行和缩进不同的写法比得上', () => {
    expect(compact('useEffect(\n  () => f(a),\n  [],\n); // 注释')).toBe(compact('useEffect(() => f(a), []);'));
  });

  it('自检：几种写错的样子都会被抓到', () => {
    const copyLinkProblems = (source: string): string[] => missingWiring(source, COPY_LINK_WIRING);
    /** 说明、改哪个文件、查的函数、把哪一段（正好一处）换成什么。 */
    const broken: readonly (readonly [string, string, (source: string) => string[], string, string])[] = [
      [
        'App 不订阅 popstate',
        appSource,
        appWiringProblems,
        "useEffect(() => watchAddress((link) => dispatch({ type: 'open', seed: link.seed, tier: link.tier })), []);",
        '',
      ],
      ['App 的 popstate 派发 start：改一下 # 后面就丢掉进度', appSource, appWiringProblems, "type: 'open'", "type: 'start'"],
      [
        '复制链接的回调依赖写成空数组：换了一班还复制上一班',
        appSource,
        appWiringProblems,
        'copyLink(shiftLink(model)), [model]',
        'copyLink(shiftLink(model)), []',
      ],
      ['App 不把回调交给主界面', appSource, appWiringProblems, 'onCopyLink={onCopyLink}', ''],
      [
        'App 在 useReducer 的初始化函数里读网址',
        appSource,
        appWiringProblems,
        '(link: ShiftLink) => startShift(link.seed, link.tier)',
        '() => { const link = openAddress(); return startShift(link.seed, link.tier); }',
      ],
      [
        'main.tsx 写死链接',
        mainSource,
        mainWiringProblems,
        'const initialLink = openAddress();',
        "const initialLink = { seed: 'sim-0', tier: 'standard' } as const;",
      ],
      [
        'main.tsx 不把读到的链接交给 App',
        mainSource,
        mainWiringProblems,
        '<App initialLink={initialLink} />',
        "<App initialLink={{ seed: 'sim-0', tier: 'standard' }} />",
      ],
      [
        'CopyLink 不定时清空',
        copyLinkSource,
        copyLinkProblems,
        'useEffect(() => clearNoteLater(status, setStatus), [status]);',
        '',
      ],
      ['CopyLink 点了直接调 onCopy，不设状态', copyLinkSource, copyLinkProblems, 'void copyWithStatus(onCopy, setStatus);', 'void onCopy();'],
    ];
    for (const [label, source, problemsOf, search, replace] of broken) {
      expect(source.split(search).length - 1, `${label}：源码里正好有一处`).toBe(1);
      expect(problemsOf(source.split(search).join(replace)), label).not.toEqual([]);
    }
  });
});
