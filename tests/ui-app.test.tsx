/**
 * 网址那一项和结算页那一项的 App 这一层：复制链接（src/ui/CopyLink.tsx）、主界面页头里的复制按钮、App 按网址给的这一班开班，
 * AppView 按 page 画主界面或结算页、交给它们的回调派发什么，以及回到页面顶上（src/ui/scroll.ts）。
 * 在 Node 里用 react-dom/server 渲染，不套 LanguageProvider（context 的默认值是中文）；用测试语言画的在 tests/ui-language.test.tsx。
 *
 * 1. CopyLinkView：只有复制链接、复制挑战加复制链接两种按钮组，三种状态的标记（提示的字跟着点的是哪一个）；CopyLink 刚画出来
 *    和平常的样子逐字相同。
 * 2. 点了以后的逻辑（copyWithStatus、copyLatest、clearNoteLater）：服务端渲染不执行事件处理函数和 effect，这几个函数用假的
 *    setNote、假的 onCopy 和假的计时器测（已复制的提示 3 秒、失败的 8 秒以后清空，连点重新计时，卸载时取消；连着点两个按钮，
 *    先点的那一个后完成也不盖掉后点的提示）。
 * 3. 点击这条路：服务端渲染不输出事件处理函数，所以把组件当函数调（tests/helpers/probe.tsx 的探针，hook 才有地方挂），
 *    沿返回的元素树查：CopyLinkView 的按钮只挂了 onClick，就是传进来的 onCopy；ShiftScreen 页头里 CopyLink 收到的 onCopy
 *    就是 onCopyLink；CopyLink 交给 CopyLinkView 的处理函数一调用，就同步调用传进来的 onCopy（前面没有 await），
 *    onCopy 同步抛错也不抛出来；App 把 initialLink 那一班的 model 交给 AppView，AppView 交给主界面的 onCopyLink 把这一班的
 *    分享链接写进剪贴板（window 换成假的浏览器）。
 * 4. ShiftScreen：不给 onCopyLink 时页头里只有游戏名和难度档；给了以后复制按钮在页头里、难度档后面。
 * 5. App：画出来的就是 initialLink 那一班的主界面（带复制按钮），三个不同的链接画出三份不同的 HTML；能在 Node 里画出来，
 *    说明渲染时不碰 window、document、location、history（Node 没有这几个）。navigator 和 crypto 在 Node 里是全局对象，
 *    渲染测试抓不到，靠 tests/ui-boundary.test.ts 的第 7 条。
 * 6. AppView（App 的画面，拿 reducer 的 model 和 dispatch）：班次进行中和结束以后回到主界面时画主界面，"看结算"派发 show；
 *    结算页的 model 画结算页，结算数据就是 settle 的结果，事后看是 null（服务端渲染不跑 effect，画出来是"正在算"）；回到班次
 *    派发 show，再玩这一局派发同一班的 start，换一局先 pushState 新的一班再派发 start（pushState 抛错时不派发），复制链接写的
 *    是这一班；结算页的 model 班次却没结束时抛错。本机成绩（关口以后的第 3 批）：服务端渲染里结算页没有"你的记录"（记成绩在
 *    layout effect 里），也不碰存储；复制挑战写的是 challengeText 拼成的字，链接在最后，失败、没有剪贴板、同步抛错都是 false；
 *    首页的上次成绩从存储里读（没玩过这一班是上一次玩完的那一班，玩过是这一班的记录），只读不写。
 *    dispatch 换成记下消息的函数，所以派发了什么看得见（服务端渲染里 reducer 的 dispatch 什么也不做）。
 * 7. scrollToTop：调用 window.scrollTo(0, 0)（window 换成假的）。
 * 8. 类型：ShiftScreenProps 和 SettlementScreenProps 的键正好是这几个，多一个 seed 之类的键就过不了类型检查。
 * 9. 接线：App 订阅 popstate 并派发 open；复制链接、再玩这一局、换一局的回调跟着这一班换；结算数据只在 world、state 变了才重算；
 *    切屏和开新的一班以后滚到顶；换一局先写网址再开班；键盘的快捷键只在主界面上听、model 一变就重新订阅、派发按键的意思，
 *    上一次按 Enter 的时刻记在 ref 里，每次订阅交进去的是同一份（watchKeys 本身和照这个接线连上 reducer 的测试在
 *    tests/ui-keyboard.test.tsx）；事后看从 later.ts 导入 afterPaint、从 shift.ts 导入 hindsightProps，结算数据变了才在
 *    effect 里等画完再算（依赖只有结算数据，清理时取消），连同算它时的结算数据存下，渲染时只认当前这一份的，交给结算页
 *    （afterPaint 本身的测试在 tests/ui-later.test.ts）；main.tsx 在渲染之前读一次网址；
 *    本机成绩：main.tsx 把同一个存储交给 LanguageProvider 和 App，App 交给 AppView；结算数据变了才在 layout effect 里记一次
 *    （ref 记着记过的那一份，严格模式下 effect 跑两次也只记一次），渲染时只认当前这一份的结果；首页的上次成绩只在首页、
 *    换了一班或存储时重读；复制挑战的回调跟着这一班、结算数据、这次的结果和语言换。
 *    CopyLink 的状态从平常开始、提示由 effect 定时清空、点击交给 copyLatest（只认最后一次点击），只给 onCopy 时只画复制链接。effect、useCallback 和 useMemo 的依赖在
 *    react-dom/server 里看不到，照源码查（去掉注释、空白和末尾的逗号再比）；自检把几种写错的样子写进源码试过，都会被抓到。
 * 测不到的留给 npm run dev 的手动检查：样式（提示绝对定位、不占布局：提示出现时按钮不挪、页头高度不变；vitest 把 .css 的
 * 导入换成空串，连样式表的写法也读不到）、真的点按钮、真的前进后退、真的过了 3 秒和 8 秒以后清空、真的滚到顶、事后看真的
 * 在结算页画完以后出现，回到班次再看结算不重算。
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import appSource from '../src/App.tsx?raw';
import mainSource from '../src/main.tsx?raw';
import copyLinkSource from '../src/ui/CopyLink.tsx?raw';
import { App, AppView, type AppViewProps } from '../src/App';
import { zhUi } from '../src/content/zh/ui';
import { initial } from '../src/engine';
import {
  clearNoteLater,
  COPIED_MS,
  copyLatest,
  CopyLink,
  CopyLinkView,
  copyWithStatus,
  FAILED_MS,
  IDLE_NOTE,
  type CopyKind,
  type CopyLinkViewProps,
  type CopyNote,
  type CopyStatus,
} from '../src/ui/CopyLink';
import type { Landing } from '../src/ui/address';
import { HomeScreen, type HomeScreenProps } from '../src/ui/HomeScreen';
import { linkHref, randomSeed, shareHref, type ShiftLink } from '../src/ui/link';
import { scrollToTop } from '../src/ui/scroll';
import { challengeText } from '../src/ui/format';
import { playResultOf, recordPlay, RECORDS_KEY, type PlayResult, type RecordKey } from '../src/ui/records';
import { settle } from '../src/ui/settlement';
import { SettlementScreen, type SettlementScreenProps } from '../src/ui/SettlementScreen';
import { ShiftScreen, type ShiftScreenProps } from '../src/ui/ShiftScreen';
import {
  homeProps,
  openHome,
  recordKey,
  screenProps,
  shiftReducer,
  startShift,
  type ShiftMessage,
  type ShiftModel,
} from '../src/ui/shift';
import type { KeyValueStore } from '../src/ui/storage';
import { fakeHost } from './helpers/browser';
import { errorOf } from './helpers/drive';
import { memoryStore } from './helpers/language';
import { callInRender, compact, elementsIn, missingWiring, onlyElement } from './helpers/probe';
import { endingMessages } from './helpers/settlement';
import { stripComments } from './helpers/source';
import { controlledWorld } from './helpers/world';

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;
/** 不做任何事的复制回调。 */
const copyNothing = (): Promise<boolean> => Promise.resolve(false);

/** 复制链接的按钮。 */
const LINK_BUTTON = `<button type="button" class="copy-link-button" data-copy="link">${zhUi.link.copy}</button>`;
/** 复制挑战的按钮。 */
const CHALLENGE_BUTTON = `<button type="button" class="copy-link-button" data-copy="challenge">${zhUi.challenge.copy}</button>`;
/** 平常（还没复制过）的复制链接。 */
const IDLE_COPY_LINK = `<div class="copy-link">${LINK_BUTTON}<span class="copy-link-note" role="status"></span></div>`;
/** 平常的结算页那一对：先复制挑战，再复制链接，共用一行提示。 */
const IDLE_COPY_BOTH = `<div class="copy-link">${CHALLENGE_BUTTON}${LINK_BUTTON}<span class="copy-link-note" role="status"></span></div>`;

describe('CopyLinkView', () => {
  it('平常：按钮的字取自语言包，说明那一行画出来、是空的', () => {
    expect(renderToStaticMarkup(<CopyLinkView kinds={['link']} note={IDLE_NOTE} onCopy={ignore} />)).toBe(IDLE_COPY_LINK);
  });

  it('已复制、失败：说明那一行按上一次点的是哪个按钮，分别是四句；平常不管是哪个都是空的', () => {
    const cases: readonly (readonly [CopyNote, string])[] = [
      [{ kind: 'link', status: 'copied' }, zhUi.link.copied],
      [{ kind: 'link', status: 'failed' }, zhUi.link.copyFailed],
      [{ kind: 'challenge', status: 'copied' }, zhUi.challenge.copied],
      [{ kind: 'challenge', status: 'failed' }, zhUi.challenge.copyFailed],
      [{ kind: 'challenge', status: 'idle' }, ''],
    ];
    for (const [note, text] of cases) {
      expect(
        renderToStaticMarkup(<CopyLinkView kinds={['challenge', 'link']} note={note} onCopy={ignore} />),
        JSON.stringify(note),
      ).toBe(`<div class="copy-link">${CHALLENGE_BUTTON}${LINK_BUTTON}<span class="copy-link-note" role="status">${text}</span></div>`);
    }
    expect(new Set(cases.map(([, text]) => text)).size).toBe(cases.length);
  });

  it('CopyLink 刚画出来：只给 onCopy 和平常的复制链接逐字相同；再给 onCopyChallenge 就是先复制挑战、再复制链接两个按钮', () => {
    expect(renderToStaticMarkup(<CopyLink onCopy={copyNothing} />)).toBe(IDLE_COPY_LINK);
    expect(renderToStaticMarkup(<CopyLink onCopy={copyNothing} onCopyChallenge={copyNothing} />)).toBe(IDLE_COPY_BOTH);
  });

  it('中文的三句：按钮写"复制链接"；已复制那句说别人打开是同一个班次，失败那句说从地址栏复制，两句不同', () => {
    expect(zhUi.link.copy).toBe('复制链接');
    expect(zhUi.link.copied).toContain('同一个班次');
    expect(zhUi.link.copyFailed).toContain('地址栏');
    expect(zhUi.link.copyFailed).not.toBe(zhUi.link.copied);
  });

  it('复制挑战的三句：按钮写"复制挑战"；已复制那句说是挑战、打开是同一班，失败那句说从地址栏复制网址、写上成绩', () => {
    expect(zhUi.challenge.copy).toBe('复制挑战');
    expect(zhUi.challenge.copied).toContain('挑战');
    expect(zhUi.challenge.copied).toContain('同一班');
    expect(zhUi.challenge.copyFailed).toContain('地址栏');
    expect(zhUi.challenge.copyFailed).toContain('成绩');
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

/** 记下 setNote 收到的每一行提示。 */
function noteRecorder(): { readonly seen: CopyNote[]; readonly setNote: (note: CopyNote) => void } {
  const seen: CopyNote[] = [];
  return {
    seen,
    setNote: (note) => {
      seen.push(note);
    },
  };
}

describe('copyLatest：两个按钮共用一行提示，只认最后一次点的', () => {
  /** 一个手动决定结果的复制回调：调用以后由测试 settle。 */
  function deferredCopy(): { readonly onCopy: () => Promise<boolean>; readonly settle: (ok: boolean) => void; readonly calls: () => number } {
    let resolve: ((ok: boolean) => void) | undefined;
    let calls = 0;
    return {
      onCopy: () => {
        calls++;
        return new Promise<boolean>((done) => {
          resolve = done;
        });
      },
      settle: (ok) => resolve?.(ok),
      calls: () => calls,
    };
  }

  it('点一次：编号加一，先写这个按钮的平常，同一个调用里调回调，成功以后写这个按钮的已复制', async () => {
    const { seen, setNote } = noteRecorder();
    const clicks = { current: 0 };
    let copies = 0;
    const done = copyLatest(
      'challenge',
      () => {
        copies++;
        return Promise.resolve(true);
      },
      clicks,
      setNote,
    );
    expect(clicks.current).toBe(1);
    expect(copies).toBe(1);
    expect(seen).toEqual([{ kind: 'challenge', status: 'idle' }]);
    await done;
    expect(seen).toEqual([
      { kind: 'challenge', status: 'idle' },
      { kind: 'challenge', status: 'copied' },
    ]);
  });

  it('先点复制挑战、再点复制链接，挑战的结果后回来：提示是复制链接的，挑战那一次的结果不写', async () => {
    const { seen, setNote } = noteRecorder();
    const clicks = { current: 0 };
    const challenge = deferredCopy();
    const link = deferredCopy();
    const first = copyLatest('challenge', challenge.onCopy, clicks, setNote);
    const second = copyLatest('link', link.onCopy, clicks, setNote);
    expect([challenge.calls(), link.calls()]).toEqual([1, 1]);
    link.settle(false);
    await second;
    challenge.settle(true);
    await first;
    expect(seen).toEqual([
      { kind: 'challenge', status: 'idle' },
      { kind: 'link', status: 'idle' },
      { kind: 'link', status: 'failed' },
    ]);
  });

  it('两次点击的结果按点的顺序回来：只写后一次的；同一个按钮连点也一样', async () => {
    for (const kinds of [
      ['link', 'challenge'],
      ['challenge', 'challenge'],
    ] as const) {
      const { seen, setNote } = noteRecorder();
      const clicks = { current: 0 };
      const a = deferredCopy();
      const b = deferredCopy();
      const first = copyLatest(kinds[0], a.onCopy, clicks, setNote);
      const second = copyLatest(kinds[1], b.onCopy, clicks, setNote);
      a.settle(true);
      await first;
      b.settle(true);
      await second;
      expect(seen, kinds.join()).toEqual([
        { kind: kinds[0], status: 'idle' },
        { kind: kinds[1], status: 'idle' },
        { kind: kinds[1], status: 'copied' },
      ]);
    }
  });
});

describe('clearNoteLater：提示过一会儿清空', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** 两种提示和各自留多久，两种按钮都试。 */
  const NOTES: readonly (readonly [CopyStatus, number, CopyKind])[] = [
    ['copied', COPIED_MS, 'link'],
    ['failed', FAILED_MS, 'link'],
    ['copied', COPIED_MS, 'challenge'],
    ['failed', FAILED_MS, 'challenge'],
  ];

  it.each(NOTES)('%s：%i 毫秒以后设回平常（%s 那个按钮的），早一毫秒都还在', (status, delay, kind) => {
    vi.useFakeTimers();
    const { seen, setNote } = noteRecorder();
    clearNoteLater({ kind, status }, setNote);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(delay - 1);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual([{ kind, status: 'idle' }]);
  });

  it('失败的提示比已复制的留得久：已复制的清空了，失败的还在，到 8 秒才清空', () => {
    vi.useFakeTimers();
    const copied = noteRecorder();
    const failed = noteRecorder();
    clearNoteLater({ kind: 'link', status: 'copied' }, copied.setNote);
    clearNoteLater({ kind: 'link', status: 'failed' }, failed.setNote);
    vi.advanceTimersByTime(COPIED_MS);
    expect(copied.seen).toEqual([{ kind: 'link', status: 'idle' }]);
    expect(failed.seen).toEqual([]);
    vi.advanceTimersByTime(FAILED_MS - COPIED_MS);
    expect(failed.seen).toEqual([{ kind: 'link', status: 'idle' }]);
  });

  it.each(NOTES)('%s：连点时重新计时（上一次的清理取消了旧的计时器，从再点的那一刻重新算 %i 毫秒）', (status, delay, kind) => {
    vi.useFakeTimers();
    const { seen, setNote } = noteRecorder();
    const cleanup = clearNoteLater({ kind, status }, setNote);
    vi.advanceTimersByTime(delay - 10);
    cleanup?.();
    clearNoteLater({ kind, status }, setNote);
    vi.advanceTimersByTime(delay - 1);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual([{ kind, status: 'idle' }]);
  });

  it.each(NOTES)('%s：卸载时（effect 的清理）取消计时器，以后再也不设回平常', (status, delay, kind) => {
    vi.useFakeTimers();
    const { seen, setNote } = noteRecorder();
    const cleanup = clearNoteLater({ kind, status }, setNote);
    vi.advanceTimersByTime(delay - 1);
    cleanup?.();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(delay * 10);
    expect(seen).toEqual([]);
  });

  it('平常：没有提示，什么也不做，不定计时器', () => {
    vi.useFakeTimers();
    const { seen, setNote } = noteRecorder();
    expect(clearNoteLater(IDLE_NOTE, setNote)).toBeUndefined();
    expect(clearNoteLater({ kind: 'challenge', status: 'idle' }, setNote)).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(FAILED_MS * 10);
    expect(seen).toEqual([]);
  });

  it('IDLE_NOTE 是平常', () => {
    expect(IDLE_NOTE.status).toBe('idle');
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
  const view = screenProps({ world, state: initial(world), selected: null, page: 'shift', picking: false }).view;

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

  it('不给 onCopyLink：页头里只有游戏名（开新的一班时取得焦点，tabindex 为 -1）和难度档，全页没有复制按钮', () => {
    const html = screen();
    expect(headerOf(html)).toBe(
      `<header class="shift-header"><h1 tabindex="-1">${zhUi.title}</h1><span class="shift-tier">${zhUi.tier.tight}</span></header>`,
    );
    expect(html).not.toContain('data-copy');
  });

  it('给了 onCopyLink：复制按钮在页头里、难度档后面，全页只有这一个', () => {
    const html = screen(copyNothing);
    expect(headerOf(html)).toBe(
      `<header class="shift-header"><h1 tabindex="-1">${zhUi.title}</h1><span class="shift-tier">${zhUi.tier.tight}</span>${IDLE_COPY_LINK}</header>`,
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

/** App 画出来应当是什么样：landing 那一班开工前的首页。 */
function expectedHome(landing: Landing): string {
  const data = homeProps(openHome(landing.link.seed, landing.link.tier, landing.picking));
  return renderToStaticMarkup(
    <HomeScreen params={data.params} picking={data.picking} record={null} onPick={ignore} onStart={ignore} />,
  );
}

/** 停在首页的 model 开工以后，AppView 画出来的主界面。 */
function begunHtml(landing: Landing): string {
  const model = shiftReducer(openHome(landing.link.seed, landing.link.tier, landing.picking), { type: 'begin' });
  return withoutIds(renderToStaticMarkup(<AppView model={model} dispatch={ignore} />));
}

describe('App', () => {
  const landings: readonly Landing[] = [
    { link: { seed: 'k7m2qx', tier: 'standard' }, picking: true },
    { link: { seed: '小样 1', tier: 'tight' }, picking: false },
    { link: { seed: 'sim-0', tier: 'weekend' }, picking: false },
  ];

  it.each(landings)('$link.seed $link.tier，picking $picking：画出来的是这一班开工前的首页', (landing) => {
    const html = renderToStaticMarkup(<App landing={landing} />);
    expect(html).toBe(expectedHome(landing));
    expect(html).toContain('<main class="home">');
    expect(html).toContain(zhUi.tier[landing.link.tier]);
    // 能选难度才有那一组单选按钮；不能选的只在难度那一格写这一班是哪一档。
    expect(html.includes('<fieldset')).toBe(landing.picking);
    expect(html.includes(`<p class="home-value">${zhUi.tier[landing.link.tier]}</p>`)).toBe(!landing.picking);
  });

  it('三种打开方式画出三份两两不同的 HTML：App 用的确实是 landing', () => {
    const pages = landings.map((landing) => renderToStaticMarkup(<App landing={landing} />));
    expect(new Set(pages).size).toBe(pages.length);
  });

  it('同一个 landing 画两次逐字相同；只差种子的两班首页逐字相同（首页不看这一班的隐藏信息），开工以后的主界面不同', () => {
    const a: Landing = { link: { seed: 'k7m2qx', tier: 'standard' }, picking: false };
    const b: Landing = { link: { seed: 'k7m2qy', tier: 'standard' }, picking: false };
    expect(renderToStaticMarkup(<App landing={a} />)).toBe(renderToStaticMarkup(<App landing={a} />));
    expect(renderToStaticMarkup(<App landing={b} />)).toBe(renderToStaticMarkup(<App landing={a} />));
    expect(begunHtml(b)).not.toBe(begunHtml(a));
    expect(begunHtml(a)).toContain(IDLE_COPY_LINK);
  });

  it('Node 里没有 window、document、location、history：上面画得出来，说明渲染时没碰它们', () => {
    for (const name of ['window', 'document', 'location', 'history']) expect(name in globalThis, name).toBe(false);
  });
});

describe('点击这条路：把组件当函数调，查返回的元素树', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('CopyLinkView：每个按钮只挂了一个事件处理函数 onClick，一调用就同步调用 onCopy 正好一次，交的是这个按钮的种类（删掉或改成 onDoubleClick 都会被抓到）', () => {
    for (const kinds of [['link'], ['challenge', 'link']] as const) {
      for (const status of ['idle', 'copied', 'failed'] as const) {
        const seen: CopyKind[] = [];
        const onCopy = (kind: CopyKind): void => {
          seen.push(kind);
        };
        const buttons = elementsIn(callInRender(CopyLinkView, { kinds, note: { kind: 'link', status }, onCopy })).filter(
          (element) => element.type === 'button',
        );
        expect(buttons.map((button) => (button.props as { readonly 'data-copy': unknown })['data-copy'])).toEqual(kinds);
        for (const button of buttons) {
          const props = button.props as Readonly<Record<string, unknown>>;
          expect(Object.keys(props).filter((key) => /^on[A-Z]/.test(key)), status).toEqual(['onClick']);
          const click = props.onClick;
          if (typeof click !== 'function') throw new Error('按钮没有 onClick');
          click();
        }
        expect(seen, `${kinds.join()} ${status}`).toEqual(kinds);
      }
    }
  });

  it('ShiftScreen：页头里正好一个 CopyLink，收到的 onCopy 就是 onCopyLink；不给 onCopyLink 就一个都没有', () => {
    const world = controlledWorld({}, { tier: 'tight' });
    const data = screenProps({ world, state: initial(world), selected: null, page: 'shift', picking: false });
    const base = { view: data.view, params: data.params, selected: null, onSelect: ignore, onCancel: ignore, onConfirm: ignore };
    const onCopyLink = (): Promise<boolean> => Promise.resolve(true);
    const tree = callInRender(ShiftScreen, { ...base, onCopyLink });
    const link = onlyElement(onlyElement(tree, 'header'), CopyLink);
    expect((link.props as { readonly onCopy: unknown }).onCopy).toBe(onCopyLink);
    expect(onlyElement(tree, CopyLink)).toBe(link);
    expect(elementsIn(callInRender(ShiftScreen, base)).filter((element) => element.type === CopyLink)).toEqual([]);
  });

  it('CopyLink：画的是平常的 CopyLinkView，只有复制链接；交给它的处理函数一调用，就同步调用传进来的 onCopy 正好一次（前面没有 await）', () => {
    let copies = 0;
    const onCopy = (): Promise<boolean> => {
      copies++;
      return Promise.resolve(true);
    };
    const view = onlyElement(callInRender(CopyLink, { onCopy }), CopyLinkView);
    const props = view.props as CopyLinkViewProps;
    expect(props.note).toEqual(IDLE_NOTE);
    expect(props.kinds).toEqual(['link']);
    expect(copies).toBe(0);
    props.onCopy('link');
    expect(copies).toBe(1);
    // 没给复制挑战：点不到它，什么也不调。
    props.onCopy('challenge');
    expect(copies).toBe(1);
  });

  it('CopyLink：给了 onCopyChallenge，先复制挑战、再复制链接；各自的处理函数只同步调用自己的回调正好一次', () => {
    const calls: string[] = [];
    const onCopy = (): Promise<boolean> => {
      calls.push('link');
      return Promise.resolve(true);
    };
    const onCopyChallenge = (): Promise<boolean> => {
      calls.push('challenge');
      return Promise.resolve(true);
    };
    const props = onlyElement(callInRender(CopyLink, { onCopy, onCopyChallenge }), CopyLinkView).props as CopyLinkViewProps;
    expect(props.kinds).toEqual(['challenge', 'link']);
    expect(props.note).toEqual(IDLE_NOTE);
    props.onCopy('challenge');
    expect(calls).toEqual(['challenge']);
    props.onCopy('link');
    expect(calls).toEqual(['challenge', 'link']);
  });

  it('CopyLink：回调同步抛错时，交给 CopyLinkView 的处理函数不抛出来', () => {
    const onCopy = (): Promise<boolean> => {
      throw new Error('测试：同步抛错');
    };
    const props = onlyElement(callInRender(CopyLink, { onCopy, onCopyChallenge: onCopy }), CopyLinkView)
      .props as CopyLinkViewProps;
    expect(() => props.onCopy('link')).not.toThrow();
    expect(() => props.onCopy('challenge')).not.toThrow();
  });

  it('App：把 landing 那一班停在首页的 model 和 dispatch 交给 AppView；AppView 交给首页的是 homeProps 的两样和两个回调', () => {
    for (const picking of [true, false]) {
      const landing: Landing = { link: { seed: 'k7m2qx', tier: 'tight' }, picking };
      const view = onlyElement(callInRender(App, { landing }), AppView).props as AppViewProps;
      expect(view.model).toStrictEqual(openHome('k7m2qx', 'tight', picking));
      expect(typeof view.dispatch).toBe('function');
      expect(view.store).toBeNull();
      const home = onlyElement(callInRender(AppView, view), HomeScreen).props as HomeScreenProps;
      expect(home.params).toBe(view.model.world.params);
      expect(home.picking).toBe(picking);
      // 没给存储：不读，没有上次成绩。
      expect(home.record).toBeNull();
      expect(typeof home.onPick).toBe('function');
      expect(typeof home.onStart).toBe('function');
    }
  });

  it('开工以后：AppView 交给主界面的是 screenProps 的三样和 onCopyLink；onCopyLink 同步把这一班的分享链接写进剪贴板（window 换成假的浏览器）', async () => {
    const link: ShiftLink = { seed: 'k7m2qx', tier: 'tight' };
    const model = shiftReducer(openHome(link.seed, link.tier, false), { type: 'begin' });
    const screen = onlyElement(callInRender(AppView, { model, dispatch: ignore }), ShiftScreen);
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

/** 记下 dispatch 收到的每条消息。 */
function messageRecorder(): { readonly messages: ShiftMessage[]; readonly dispatch: (message: ShiftMessage) => void } {
  const messages: ShiftMessage[] = [];
  return {
    messages,
    dispatch: (message) => {
      messages.push(message);
    },
  };
}

/** 经 reducer 的消息做完一班（tests/helpers/settlement.ts 的 endingMessages），最后一次确认以后在结算页。 */
function endedModel(link: ShiftLink): ShiftModel {
  const start = startShift(link.seed, link.tier);
  return endingMessages(start.world.params).reduce(shiftReducer, start);
}

/** 让 crypto.getRandomValues 给出 words，返回 newSeed 会生成的种子。 */
function fixRandom(words: readonly number[]): string {
  vi.spyOn(crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
    if (!(array instanceof Uint32Array)) throw new Error('测试：要的应当是 Uint32Array');
    array.set(words);
    return array;
  });
  return randomSeed(Uint32Array.from(words));
}

describe('AppView：按 page 画哪一屏，回调派发什么', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const link: ShiftLink = { seed: 'k7m2qx', tier: 'weekend' };
  const address = 'https://example.test/housekeeping-rush/?seed=k7m2qx&tier=weekend&from=singlemessage#y';

  /** 结束以后的 AppView 交给结算页的属性。 */
  function settlementOf(dispatch: (message: ShiftMessage) => void): SettlementScreenProps {
    return onlyElement(callInRender(AppView, { model: endedModel(link), dispatch }), SettlementScreen).props as SettlementScreenProps;
  }

  /** 首页的 AppView 交给首页的属性。 */
  function homeOf(picking: boolean, dispatch: (message: ShiftMessage) => void): HomeScreenProps {
    return onlyElement(callInRender(AppView, { model: openHome(link.seed, link.tier, picking), dispatch }), HomeScreen)
      .props as HomeScreenProps;
  }

  it('首页的上次成绩：给了存储就按这一班读（这一班玩过就是它，没玩过就是最近玩完的那一班），只读不写；没给存储是 null', () => {
    const model = openHome(link.seed, link.tier, false);
    const key = recordKey(model);
    const result: PlayResult = { kind: 'scored', finish: 455, lead: 12, regret: 30, violation: false };
    const earlier: PlayResult = { kind: 'scored', finish: 470, lead: -3, regret: 45, violation: false };
    const other: RecordKey = { seed: 'other', tier: 'tight', version: key.version };
    // 只有别的一班：写最近玩完的那一班。
    const store = memoryStore();
    recordPlay(store, other, result);
    const before = store.items.get(RECORDS_KEY);
    const homeWith = (s: KeyValueStore | null): HomeScreenProps =>
      onlyElement(callInRender(AppView, { model, dispatch: ignore, store: s }), HomeScreen).props as HomeScreenProps;
    expect(homeWith(store).record).toEqual({ kind: 'last', tier: 'tight', last: result });
    // 这一班也玩完过两次：写这一班的。
    recordPlay(store, key, earlier);
    recordPlay(store, key, result);
    expect(homeWith(store).record).toEqual({
      kind: 'shift',
      plays: 2,
      first: earlier,
      best: { finish: 455, lead: 12, regret: 30, play: 2 },
    });
    const after = store.items.get(RECORDS_KEY);
    homeWith(store);
    expect(store.items.get(RECORDS_KEY)).toBe(after);
    expect(before).not.toBe(after);
    expect(homeWith(null).record).toBeNull();
  });

  it('首页：只画首页，属性是 homeProps 的两样加上回调；开工派发 begin，不碰网址', () => {
    const fake = fakeHost(address);
    vi.stubGlobal('window', fake.host);
    for (const picking of [true, false]) {
      const model = openHome(link.seed, link.tier, picking);
      const { messages, dispatch } = messageRecorder();
      const tree = callInRender(AppView, { model, dispatch });
      expect(elementsIn(tree).filter((element) => element.type === ShiftScreen || element.type === SettlementScreen)).toEqual([]);
      const props = onlyElement(tree, HomeScreen).props as HomeScreenProps;
      expect(props.params).toBe(model.world.params);
      expect(props.picking).toBe(picking);
      props.onStart();
      expect(messages).toEqual([{ type: 'begin' }]);
    }
    expect(fake.calls).toEqual([]);
  });

  it('首页选难度：先 replaceState 改写这一条记录（同一个种子、选的档，别的参数和 # 后面照留，history.state 原样），再派发 pick', () => {
    const fake = fakeHost(address);
    vi.stubGlobal('window', fake.host);
    const replacedWhenDispatched: number[] = [];
    const messages: ShiftMessage[] = [];
    const props = homeOf(true, (message) => {
      replacedWhenDispatched.push(fake.calls.length);
      messages.push(message);
    });
    props.onPick('tight');
    expect(fake.calls).toEqual([{ kind: 'replace', state: fake.marker, url: linkHref(address, { seed: link.seed, tier: 'tight' }) }]);
    expect(fake.href()).toBe('https://example.test/housekeeping-rush/?seed=k7m2qx&tier=tight&from=singlemessage#y');
    expect(messages).toEqual([{ type: 'pick', tier: 'tight' }]);
    expect(replacedWhenDispatched).toEqual([1]);
  });

  it('首页选难度：replaceState 抛错时不派发 pick，网址和这一班不会对不上', () => {
    const fake = fakeHost(address);
    const replaceThrows = {
      state: null,
      pushState: (): void => undefined,
      replaceState: (): void => {
        throw new Error('测试：replaceState 抛错');
      },
    };
    vi.stubGlobal('window', { ...fake.host, history: replaceThrows });
    const { messages, dispatch } = messageRecorder();
    const props = homeOf(true, dispatch);
    expect(errorOf(() => props.onPick('weekend'))).toBe('测试：replaceState 抛错');
    expect(messages).toEqual([]);
  });

  it('班次进行中：画主界面，属性是 screenProps 的三样加上回调；选、取消、确认、看结算各派发对应的消息', () => {
    const model = startShift(link.seed, link.tier);
    const { messages, dispatch } = messageRecorder();
    const tree = callInRender(AppView, { model, dispatch });
    expect(elementsIn(tree).filter((element) => element.type === SettlementScreen)).toEqual([]);
    const props = onlyElement(tree, ShiftScreen).props as ShiftScreenProps;
    const data = screenProps(model);
    expect(props.view).toStrictEqual(data.view);
    expect(props.params).toBe(data.params);
    expect(props.selected).toBeNull();
    if (props.onSettlement === undefined) throw new Error('AppView 没有把看结算的回调交给主界面');
    props.onSelect({ type: 'call' });
    props.onCancel();
    props.onConfirm();
    props.onSettlement();
    expect(messages).toEqual([
      { type: 'select', action: { type: 'call' } },
      { type: 'cancel' },
      { type: 'confirm' },
      { type: 'show', page: 'settlement' },
    ]);
  });

  it('确认收工还车以后（model 在结算页）：画结算页，结算数据就是 settle 的结果，params 就是这一档的', () => {
    const model = endedModel(link);
    expect(model.page).toBe('settlement');
    const tree = callInRender(AppView, { model, dispatch: messageRecorder().dispatch });
    expect(elementsIn(tree).filter((element) => element.type === ShiftScreen)).toEqual([]);
    const props = onlyElement(tree, SettlementScreen).props as SettlementScreenProps;
    expect(props.settlement).toStrictEqual(settle(model.world, model.state));
    expect(props.params).toBe(model.world.params);
    // 事后看等画完以后在 effect 里算，服务端渲染不跑 effect：交给结算页的是 null，画出来是"正在算"。
    expect(props.hindsight).toBeNull();
    // 本机成绩在 layout effect 里记，服务端渲染也不跑：交给结算页的是 null，"你的记录"那一块不画。
    expect(props.record).toBeNull();
    const html = renderToStaticMarkup(<AppView model={model} dispatch={messageRecorder().dispatch} />);
    expect(html).toContain(`<div class="st-hs-body" aria-busy="true"><p class="st-hs-pending">${zhUi.settlement.pending}</p></div>`);
    expect(html).not.toContain('st-record');
  });

  it('结算页给了存储也不在渲染时读写：记成绩在 layout effect 里，服务端渲染一次都不碰存储', () => {
    const store = memoryStore();
    const reads: string[] = [];
    const spy: KeyValueStore = {
      getItem: (key) => {
        reads.push(key);
        return store.getItem(key);
      },
      setItem: (key, value) => {
        reads.push(`set ${key}`);
        store.setItem(key, value);
      },
    };
    renderToStaticMarkup(<AppView model={endedModel(link)} dispatch={ignore} store={spy} />);
    expect(reads).toEqual([]);
  });

  it('结算页的回到班次派发 show shift；再玩这一局派发同一班（种子和档）的 start', () => {
    const { messages, dispatch } = messageRecorder();
    const props = settlementOf(dispatch);
    props.onBack();
    props.onReplay();
    expect(messages).toEqual([
      { type: 'show', page: 'shift' },
      { type: 'start', seed: link.seed, tier: link.tier },
    ]);
  });

  it('换一局：newSeed 给的新种子、同一个难度档；先 pushState 新增一条记录（别的参数和 # 后面照留），再派发 start', () => {
    const fake = fakeHost(address);
    vi.stubGlobal('window', fake.host);
    const next: ShiftLink = { seed: fixRandom([1, 2, 3, 4, 5, 6]), tier: link.tier };
    expect(next.seed).not.toBe(link.seed);
    const pushedWhenDispatched: number[] = [];
    const messages: ShiftMessage[] = [];
    const props = settlementOf((message) => {
      pushedWhenDispatched.push(fake.calls.length);
      messages.push(message);
    });
    props.onNewShift();
    expect(fake.calls).toEqual([{ kind: 'push', state: null, url: linkHref(address, next) }]);
    expect(messages).toEqual([{ type: 'start', seed: next.seed, tier: next.tier }]);
    expect(pushedWhenDispatched).toEqual([1]);
  });

  it('换一局：pushState 抛错时不派发 start，班次不换，网址和班次不会对不上', () => {
    const fake = fakeHost(address);
    const pushThrows = {
      state: null,
      pushState: (): void => {
        throw new Error('测试：pushState 抛错');
      },
      replaceState: (): void => undefined,
    };
    vi.stubGlobal('window', { ...fake.host, history: pushThrows });
    fixRandom([7, 7, 7, 7, 7, 7]);
    const { messages, dispatch } = messageRecorder();
    const props = settlementOf(dispatch);
    expect(errorOf(() => props.onNewShift())).toBe('测试：pushState 抛错');
    expect(messages).toEqual([]);
  });

  it('回首页：newSeed 给的新种子、同一个难度档；先 pushState 新增一条记录（别的参数和 # 后面照留），再派发 home', () => {
    const fake = fakeHost(address);
    vi.stubGlobal('window', fake.host);
    const next: ShiftLink = { seed: fixRandom([9, 8, 7, 6, 5, 4]), tier: link.tier };
    expect(next.seed).not.toBe(link.seed);
    const pushedWhenDispatched: number[] = [];
    const messages: ShiftMessage[] = [];
    const props = settlementOf((message) => {
      pushedWhenDispatched.push(fake.calls.length);
      messages.push(message);
    });
    props.onHome();
    expect(fake.calls).toEqual([{ kind: 'push', state: null, url: linkHref(address, next) }]);
    expect(messages).toEqual([{ type: 'home', seed: next.seed, tier: next.tier }]);
    expect(pushedWhenDispatched).toEqual([1]);
  });

  it('回首页：pushState 抛错时不派发 home', () => {
    const fake = fakeHost(address);
    const pushThrows = {
      state: null,
      pushState: (): void => {
        throw new Error('测试：pushState 抛错');
      },
      replaceState: (): void => undefined,
    };
    vi.stubGlobal('window', { ...fake.host, history: pushThrows });
    fixRandom([5, 5, 5, 5, 5, 5]);
    const { messages, dispatch } = messageRecorder();
    const props = settlementOf(dispatch);
    expect(errorOf(() => props.onHome())).toBe('测试：pushState 抛错');
    expect(messages).toEqual([]);
  });

  it('结算页的复制链接：同步把这一班的分享链接写进剪贴板', async () => {
    const fake = fakeHost(address);
    vi.stubGlobal('window', fake.host);
    const copied = settlementOf(messageRecorder().dispatch).onCopyLink();
    expect(fake.written).toEqual([shareHref(address, link)]);
    expect(await copied).toBe(true);
  });

  it('结算页的复制挑战：同步写进剪贴板一段话，按这一班的档和你的成绩拼，链接就是复制链接的那个，放在最后；还没记下成绩时当第一次', async () => {
    const fake = fakeHost(address);
    vi.stubGlobal('window', fake.host);
    const model = endedModel(link);
    const settlement = settle(model.world, model.state);
    const copied = settlementOf(messageRecorder().dispatch).onCopyChallenge();
    const href = shareHref(address, link);
    const expected = challengeText({ tier: link.tier, result: playResultOf(settlement), play: null }, href, zhUi);
    expect(fake.written).toEqual([expected]);
    expect(expected.endsWith(href)).toBe(true);
    expect(expected).toContain(zhUi.tier[link.tier]);
    expect(expected).not.toContain('练习');
    expect(await copied).toBe(true);
  });

  it('结算页的复制挑战：剪贴板拒绝、没有剪贴板时给 false', async () => {
    for (const mode of ['reject', 'none', 'throw'] as const) {
      const fake = fakeHost(address, mode);
      vi.stubGlobal('window', fake.host);
      expect(await settlementOf(messageRecorder().dispatch).onCopyChallenge(), mode).toBe(false);
    }
  });

  it('结束以后回到主界面（page 为 shift）：画结束时的主界面，看结算派发 show settlement', () => {
    const model = shiftReducer(endedModel(link), { type: 'show', page: 'shift' });
    const { messages, dispatch } = messageRecorder();
    const props = onlyElement(callInRender(AppView, { model, dispatch }), ShiftScreen).props as ShiftScreenProps;
    expect(props.view.ended).toBe('hardStop');
    props.onSettlement?.();
    expect(messages).toEqual([{ type: 'show', page: 'settlement' }]);
  });

  it('结算页的 model 班次却没结束：抛错，不悄悄退回主界面', () => {
    const model: ShiftModel = { ...startShift(link.seed, link.tier), page: 'settlement' };
    expect(errorOf(() => callInRender(AppView, { model, dispatch: messageRecorder().dispatch }))).toBe(
      '应用：班次还没结束，不该显示结算页',
    );
  });
});

describe('scrollToTop', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('滚到左上角：调用 scrollTo(0, 0) 正好一次；不传就用 window（换成假的）', () => {
    const calls: (readonly [number, number])[] = [];
    const host = {
      scrollTo: (x: number, y: number): void => {
        calls.push([x, y]);
      },
    };
    scrollToTop(host);
    expect(calls).toEqual([[0, 0]]);
    vi.stubGlobal('window', host);
    scrollToTop();
    expect(calls).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });
});

/** ShiftScreenProps、SettlementScreenProps、HomeScreenProps 的键正好是这几个：多一个（例如 seed）或少一个都过不了类型检查。写法同 src/content/types.ts。 */
type Exactly<A, B> = [Exclude<A, B> | Exclude<B, A>] extends [never] ? true : false;
type MustBeTrue<T extends true> = T;
export type ShiftScreenPropsAreExactlyThese = MustBeTrue<
  Exactly<
    keyof ShiftScreenProps,
    'view' | 'params' | 'selected' | 'onSelect' | 'onCancel' | 'onConfirm' | 'onCopyLink' | 'onSettlement'
  >
>;
export type SettlementScreenPropsAreExactlyThese = MustBeTrue<
  Exactly<
    keyof SettlementScreenProps,
    | 'settlement'
    | 'params'
    | 'hindsight'
    | 'record'
    | 'onBack'
    | 'onReplay'
    | 'onNewShift'
    | 'onHome'
    | 'onCopyLink'
    | 'onCopyChallenge'
  >
>;
export type HomeScreenPropsAreExactlyThese = MustBeTrue<
  Exactly<keyof HomeScreenProps, 'params' | 'picking' | 'record' | 'onPick' | 'onStart'>
>;

const APP_WIRING: readonly (readonly [string, string])[] = [
  [
    '在 effect 里订阅 popstate，派发 open，只订阅一次',
    "useEffect(() => watchAddress((link) => dispatch({ type: 'open', seed: link.seed, tier: link.tier })), []);",
  ],
  ['复制的是正在玩的这一班，回调跟着 model 换', 'const onCopyLink = useCallback(() => copyLink(shiftLink(model)), [model]);'],
  [
    '结算数据只在班次结束以后算，world 和 state 不变就不重算（切屏不重跑新手）',
    'const result = useMemo(() => (model.state.ended === null ? null : settlementProps(model)), [model.world, model.state]);',
  ],
  [
    '再玩这一局开的是正在看的这一班，回调跟着 model 换',
    "const onReplay = useCallback(() => dispatch({ type: 'start', ...shiftLink(model) }), [model, dispatch]);",
  ],
  [
    '换一局：新种子、同一档，先写网址再开班，回调跟着 model 换',
    "const onNewShift = useCallback(() => { const next: ShiftLink = { seed: newSeed(), tier: shiftLink(model).tier }; pushLink(next); dispatch({ type: 'start', ...next }); }, [model, dispatch]);",
  ],
  [
    '回首页：新种子、同一档，先写网址再回首页，回调跟着 model 换',
    "const onHome = useCallback(() => { const next: ShiftLink = { seed: newSeed(), tier: shiftLink(model).tier }; pushLink(next); dispatch({ type: 'home', ...next }); }, [model, dispatch]);",
  ],
  [
    '首页选难度：同一个种子、选的档，先改写网址再派发 pick，回调跟着 model 换',
    "const onPick = useCallback((tier: Tier) => { replaceLink({ seed: shiftLink(model).seed, tier }); dispatch({ type: 'pick', tier }); }, [model, dispatch]);",
  ],
  ['开工派发 begin', "const onStart = useCallback(() => dispatch({ type: 'begin' }), [dispatch]);"],
  [
    '打开页面先到首页：landing 那一班，能不能选难度照 landing',
    'const [model, dispatch] = useReducer(shiftReducer, landing, (first: Landing) => openHome(first.link.seed, first.link.tier, first.picking));',
  ],
  ['首页上换难度不算换屏：shown 在首页上不跟着 world 变', "const shown = model.page === 'home' ? null : model.world;"],
  ['切屏和开新的一班以后回到页面顶上', 'useEffect(() => scrollToTop(), [model.page, shown]);'],
  ['键盘只在主界面上听：首页和结算页上交 null', "const keyScreen = model.page === 'shift' ? data : null;"],
  ['上一次按 Enter 的时刻记在 ref 里：重新订阅也不丢', 'const keyMemory = useRef<KeyMemory>({ lastEnter: null });'],
  [
    '键盘的快捷键：effect 里订阅，派发按键的意思（confirm、cancel），交进去的是 ref 里那一份记性，model 一变就重新订阅',
    'useEffect(() => watchKeys(keyScreen, (intent) => dispatch({ type: intent }), keyMemory.current), [keyScreen, dispatch]);',
  ],
  ['事后看等画完再算：从 later.ts 导入 afterPaint', "import { afterPaint } from './ui/later';"],
  ['算好的事后看连同算它时的结算数据存下，开始没有', 'const [found, setFound] = useState<HindsightFor | null>(null);'],
  [
    '结算数据变了才算事后看（依赖只有 result，切屏不重算）：班次没结束、判负的班次不算，等这一帧画完再调 hindsightProps，清理时取消；抛错时记下没算出来，错照样抛出去',
    "useEffect(() => { if (result === null || result.settlement.kind === 'failed') return undefined; return afterPaint(() => { try { setFound({ result, hindsight: hindsightProps(model) }); } catch (error) { setFound({ result, hindsight: 'failed' }); throw error; } }); }, [result]);",
  ],
  ['渲染时只认当前这一份结算数据的事后看', 'const hindsight = found !== null && found.result === result ? found.hindsight : null;'],
  ['事后看交给结算页', 'hindsight={hindsight}'],
  ['存储交给 AppView', 'return <AppView model={model} dispatch={dispatch} store={store} />;'],
  ['记下的成绩连同它的结算数据存下，开始没有', 'const [played, setPlayed] = useState<PlayedFor | null>(null);'],
  ['记过的结算数据记在 ref 里', 'const recorded = useRef<SettlementData | null>(null);'],
  ['没存进去的成绩簿记在 ref 里，开始没有', 'const unsaved = useRef<RecordBook | null>(null);'],
  [
    '结算数据变了就在画到屏幕上以前记一次成绩（layout effect，依赖只有 result），班次没结束、同一份记过的不记；没存进去的成绩簿交进去、换成交回来的',
    'useLayoutEffect(() => { if (result === null || recorded.current === result) return; recorded.current = result; const play = recordPlay(store, recordKey(model), playResultOf(result.settlement), unsaved.current); unsaved.current = play.pending; setPlayed({ result, outcome: play.outcome }); }, [result]);',
  ],
  ['渲染时只认当前这一份结算数据的记录', 'const outcome = played !== null && played.result === result ? played.outcome : null;'],
  ['记录交给结算页', 'record={outcome}'],
  [
    '首页的上次成绩：只在首页读，换了一班重新读',
    "const homeRecord = useMemo(() => (model.page === 'home' ? readHome(store, recordKey(model), unsaved.current) : null), [model.page, model.world, store]);",
  ],
  ['上次成绩交给首页', 'record={homeRecord}'],
  [
    '复制挑战：同一个链接拼上这一次的成绩和第几次，回调跟着这一班、结算数据、记录和语言换',
    'const onCopyChallenge = useCallback(() => { if (result === null) return Promise.resolve(false); const facts = { tier: result.params.tier, result: playResultOf(result.settlement), play: outcome?.play ?? null }; return copyChallenge(shiftLink(model), (href) => challengeText(facts, href, t)); }, [model, result, outcome, t]);',
  ],
  ['复制挑战交给结算页', 'onCopyChallenge={onCopyChallenge}'],
];

/**
 * App.tsx 的接线问题。另外查渲染时不读网址：App.tsx 里不出现 openAddress、openLanding（它们只在 main.tsx 和 watchAddress
 * 里调用）；hindsightProps 是从 shift.ts 导入的（那一句导入有好几个名字，按名字查）。
 */
function appWiringProblems(source: string): string[] {
  const problems = missingWiring(source, APP_WIRING);
  if (/\bopen(Address|Landing)\b/.test(stripComments(source))) {
    problems.push('App.tsx 里出现了 openAddress 或 openLanding：渲染时不读网址');
  }
  const shiftImport = /import\{([^}]*)\}from'\.\/ui\/shift';/.exec(compact(source));
  if (!(shiftImport?.[1] ?? '').split(',').includes('hindsightProps')) {
    problems.push('缺少：从 shift.ts 导入 hindsightProps');
  }
  return problems;
}

const MAIN_WIRING: readonly (readonly [string, string])[] = [
  ['在渲染之前读一次网址', 'const landing = openLanding();'],
  ['浏览器的本机存储取一次', 'const store = browserStore();'],
  ['记住的语言存在这里', '<LanguageProvider store={store}>'],
  ['把读到的这一班、能不能选难度和存储交给 App', '<App landing={landing} store={store} />'],
];

/** main.tsx 的接线问题：另外查读网址在 createRoot 之前。 */
function mainWiringProblems(source: string): string[] {
  const problems = missingWiring(source, MAIN_WIRING);
  const code = compact(source);
  const read = code.indexOf(compact('const landing = openLanding();'));
  const render = code.indexOf('createRoot(');
  if (read < 0 || render < 0 || read > render) problems.push('读网址要在 createRoot 之前');
  return problems;
}

const COPY_LINK_WIRING: readonly (readonly [string, string])[] = [
  ['提示从平常开始', 'const [note, setNote] = useState<CopyNote>(IDLE_NOTE);'],
  ['点了几次记在 ref 里', 'const clicks = useRef(0);'],
  ['提示由 effect 定时清空，提示变了就重新来', 'useEffect(() => clearNoteLater(note, setNote), [note]);'],
  ['复制链接调 onCopy，复制挑战调 onCopyChallenge', "const target = kind === 'link' ? onCopy : onCopyChallenge;"],
  ['点的时候交给 copyLatest', 'if (target !== undefined) void copyLatest(kind, target, clicks, setNote);'],
  [
    '给了复制挑战才画两个按钮，按提示画，点了调 copy',
    '<CopyLinkView kinds={onCopyChallenge === undefined ? LINK_ONLY : WITH_CHALLENGE} note={note} onCopy={copy} />',
  ],
];

describe('接线（照源码查）', () => {
  it('App：打开页面先到首页；订阅 popstate 派发 open；复制链接、再玩这一局、换一局、回首页、选难度的回调跟着这一班换；结算只在 world、state 变了才重算；事后看在结算数据变了以后等画完再算、只认当前这一份；切屏以后滚到顶（首页上换难度不滚）；键盘只在主界面上听、跟着 model 重新订阅、按 Enter 的时刻记在 ref 里；渲染时不读网址', () => {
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
      ['结算的依赖写成 [model]：切屏也重跑新手', appSource, appWiringProblems, '[model.world, model.state]', '[model]'],
      [
        '再玩这一局的依赖漏了 model：再玩的是上一班',
        appSource,
        appWiringProblems,
        'shiftLink(model) }), [model, dispatch]',
        'shiftLink(model) }), [dispatch]',
      ],
      [
        '换一局的依赖漏了 model：换一局用的是上一班的档',
        appSource,
        appWiringProblems,
        "dispatch({ type: 'start', ...next });\n  }, [model, dispatch]);",
        "dispatch({ type: 'start', ...next });\n  }, [dispatch]);",
      ],
      [
        '回首页的依赖漏了 model：回首页用的是上一班的档',
        appSource,
        appWiringProblems,
        "dispatch({ type: 'home', ...next });\n  }, [model, dispatch]);",
        "dispatch({ type: 'home', ...next });\n  }, [dispatch]);",
      ],
      [
        '回首页先派发再写网址：pushState 抛错时回了首页、网址没换',
        appSource,
        appWiringProblems,
        "pushLink(next);\n    dispatch({ type: 'home', ...next });",
        "dispatch({ type: 'home', ...next });\n    pushLink(next);",
      ],
      [
        '回首页派发 start：直接开工，没到首页',
        appSource,
        appWiringProblems,
        "dispatch({ type: 'home', ...next });",
        "dispatch({ type: 'start', ...next });",
      ],
      [
        '选难度先派发再改网址：replaceState 抛错时换了档、网址没换',
        appSource,
        appWiringProblems,
        "replaceLink({ seed: shiftLink(model).seed, tier });\n      dispatch({ type: 'pick', tier });",
        "dispatch({ type: 'pick', tier });\n      replaceLink({ seed: shiftLink(model).seed, tier });",
      ],
      [
        '选难度的依赖漏了 model：改写网址用的是上一班的种子',
        appSource,
        appWiringProblems,
        "dispatch({ type: 'pick', tier });\n    },\n    [model, dispatch],",
        "dispatch({ type: 'pick', tier });\n    },\n    [dispatch],",
      ],
      ['选难度用 pushState：每换一档多一条历史记录', appSource, appWiringProblems, 'replaceLink({ seed', 'pushLink({ seed'],
      ['开工派发 start：没经过 begin', appSource, appWiringProblems, "dispatch({ type: 'begin' })", "dispatch({ type: 'start', seed: '', tier: 'standard' })"],
      [
        '首页上换难度也滚到顶：选难度在页面最下面，一选就跳走',
        appSource,
        appWiringProblems,
        "const shown = model.page === 'home' ? null : model.world;",
        'const shown = model.world;',
      ],
      [
        '换一局先派发再写网址：pushState 抛错时班次换了、网址没换',
        appSource,
        appWiringProblems,
        "pushLink(next);\n    dispatch({ type: 'start', ...next });",
        "dispatch({ type: 'start', ...next });\n    pushLink(next);",
      ],
      [
        '换一局换成了标准档',
        appSource,
        appWiringProblems,
        "tier: shiftLink(model).tier };\n    pushLink(next);\n    dispatch({ type: 'start'",
        "tier: 'standard' };\n    pushLink(next);\n    dispatch({ type: 'start'",
      ],
      [
        '回首页换成了标准档',
        appSource,
        appWiringProblems,
        "tier: shiftLink(model).tier };\n    pushLink(next);\n    dispatch({ type: 'home'",
        "tier: 'standard' };\n    pushLink(next);\n    dispatch({ type: 'home'",
      ],
      ['不滚到顶', appSource, appWiringProblems, 'useEffect(() => scrollToTop(), [model.page, shown]);', ''],
      [
        '不听键盘',
        appSource,
        appWiringProblems,
        '() => watchKeys(keyScreen, (intent) => dispatch({ type: intent }), keyMemory.current),',
        '() => undefined,',
      ],
      ['键盘的依赖漏了 keyScreen：拿着上一步的预览去确认', appSource, appWiringProblems, '[keyScreen, dispatch]', '[dispatch]'],
      [
        '每次订阅都换一份新的记性：打开预览的那一下 Enter 一重新订阅就忘了，连按的第二下照样确认',
        appSource,
        appWiringProblems,
        'keyMemory.current),',
        '{ lastEnter: null }),',
      ],
      [
        '记性不放进 ref：每次渲染都是新的一份',
        appSource,
        appWiringProblems,
        'const keyMemory = useRef<KeyMemory>({ lastEnter: null });',
        'const keyMemory = { current: { lastEnter: null } };',
      ],
      ['首页和结算页上也听键盘', appSource, appWiringProblems, "model.page === 'shift' ? data : null", 'data'],
      ['Esc 也派发确认', appSource, appWiringProblems, 'dispatch({ type: intent })', "dispatch({ type: 'confirm' })"],
      ['滚到顶的依赖漏了 page：切屏不滚', appSource, appWiringProblems, '[model.page, shown]', '[shown]'],
      [
        'App 在 useReducer 的初始化函数里读网址',
        appSource,
        appWiringProblems,
        'openHome(first.link.seed, first.link.tier, first.picking)',
        'openHome(openLanding().link.seed, first.link.tier, first.picking)',
      ],
      [
        '打开页面直接开工，不到首页',
        appSource,
        appWiringProblems,
        'openHome(first.link.seed, first.link.tier, first.picking)',
        'startShift(first.link.seed, first.link.tier)',
      ],
      ['打开页面总能选难度', appSource, appWiringProblems, 'first.link.tier, first.picking)', 'first.link.tier, true)'],
      ['事后看不从 later.ts 导入 afterPaint', appSource, appWiringProblems, "import { afterPaint } from './ui/later';", ''],
      ['事后看不从 shift.ts 导入 hindsightProps', appSource, appWiringProblems, '  hindsightProps,\n', ''],
      ['事后看的依赖写成 [model]：回到班次、再看结算也重算', appSource, appWiringProblems, '\n    });\n  }, [result]);', '\n    });\n  }, [model]);'],
      ['事后看的依赖写成空数组：只算第一班', appSource, appWiringProblems, '\n    });\n  }, [result]);', '\n    });\n  }, []);'],
      ['事后看在班次结束以前也算（hindsight 会抛错）', appSource, appWiringProblems, "if (result === null || result.settlement.kind === 'failed') return undefined;", ''],
      ['判负的班次也算事后看（hindsight 会抛错）', appSource, appWiringProblems, " || result.settlement.kind === 'failed'", ''],
      ['事后看的清理不取消：换了一班还会算上一班的', appSource, appWiringProblems, 'return afterPaint(', 'afterPaint('],
      ['事后看同步算：结算页要等它算完才画出来', appSource, appWiringProblems, 'return afterPaint(() => {', 'return (() => {'],
      ['事后看抛错时不记没算出来：那一块一直写正在算', appSource, appWiringProblems, "setFound({ result, hindsight: 'failed' });", ''],
      ['事后看抛错时把错吞掉：控制台里看不到', appSource, appWiringProblems, 'throw error;', ''],
      [
        '渲染时不比对结算数据：换了一班还显示上一班的事后看',
        appSource,
        appWiringProblems,
        'found !== null && found.result === result ?',
        'found !== null ?',
      ],
      ['结算页总是正在算', appSource, appWiringProblems, 'hindsight={hindsight}', 'hindsight={null}'],
      [
        'main.tsx 写死链接',
        mainSource,
        mainWiringProblems,
        'const landing = openLanding();',
        "const landing = { link: { seed: 'sim-0', tier: 'standard' }, picking: true } as const;",
      ],
      [
        'main.tsx 不把读到的交给 App',
        mainSource,
        mainWiringProblems,
        '<App landing={landing} store={store} />',
        "<App landing={{ link: { seed: 'sim-0', tier: 'standard' }, picking: false }} store={store} />",
      ],
      ['main.tsx 不把存储交给 App：成绩记不下来', mainSource, mainWiringProblems, '<App landing={landing} store={store} />', '<App landing={landing} />'],
      ['main.tsx 不取本机存储', mainSource, mainWiringProblems, 'const store = browserStore();', 'const store = null;'],
      ['App 不把存储交给 AppView', appSource, appWiringProblems, 'dispatch={dispatch} store={store} />', 'dispatch={dispatch} />'],
      [
        '记成绩用 useEffect：结算页先画出来没有你的记录，下一帧按钮又往下挪',
        appSource,
        appWiringProblems,
        'useLayoutEffect(() => {\n    if (result === null || recorded',
        'useEffect(() => {\n    if (result === null || recorded',
      ],
      ['同一份结算数据会记两次：不查记过没有', appSource, appWiringProblems, ' || recorded.current === result', ''],
      ['记过的结算数据不记下', appSource, appWiringProblems, '    recorded.current = result;\n', ''],
      [
        '记成绩的依赖写成 [model]：回到班次、再看结算又记一次',
        appSource,
        appWiringProblems,
        'outcome: play.outcome });\n  }, [result]);',
        'outcome: play.outcome });\n  }, [model]);',
      ],
      [
        '没存进去的成绩簿不交进去：没有存储时每次都写成第一次',
        appSource,
        appWiringProblems,
        'playResultOf(result.settlement), unsaved.current);',
        'playResultOf(result.settlement));',
      ],
      ['交回来的成绩簿不留着', appSource, appWiringProblems, '    unsaved.current = play.pending;\n', ''],
      [
        '首页不看没存进去的成绩簿：没有存储时首页的上次成绩是空的',
        appSource,
        appWiringProblems,
        'readHome(store, recordKey(model), unsaved.current)',
        'readHome(store, recordKey(model))',
      ],
      [
        '渲染时不比对结算数据：换了一班还显示上一班的记录',
        appSource,
        appWiringProblems,
        'played !== null && played.result === result ?',
        'played !== null ?',
      ],
      ['结算页拿不到记录', appSource, appWiringProblems, 'record={outcome}', 'record={null}'],
      ['首页的上次成绩不跟着这一班换：选了难度还是上一班的', appSource, appWiringProblems, '[model.page, model.world, store]', '[model.page, store]'],
      [
        '首页以外也读本机存储',
        appSource,
        appWiringProblems,
        "(model.page === 'home' ? readHome(store, recordKey(model), unsaved.current) : null)",
        'readHome(store, recordKey(model), unsaved.current)',
      ],
      ['首页拿不到上次成绩', appSource, appWiringProblems, 'record={homeRecord}', 'record={null}'],
      ['复制挑战的依赖漏了 outcome：练习写成第一次', appSource, appWiringProblems, '[model, result, outcome, t]', '[model, result, t]'],
      [
        '复制挑战复制的只是链接',
        appSource,
        appWiringProblems,
        'copyChallenge(shiftLink(model), (href) => challengeText(facts, href, t))',
        'copyLink(shiftLink(model))',
      ],
      ['结算页拿不到复制挑战', appSource, appWiringProblems, 'onCopyChallenge={onCopyChallenge}', 'onCopyChallenge={onCopyLink}'],
      ['CopyLink 不定时清空', copyLinkSource, copyLinkProblems, 'useEffect(() => clearNoteLater(note, setNote), [note]);', ''],
      [
        'CopyLink 点了直接调回调，不编号也不设提示',
        copyLinkSource,
        copyLinkProblems,
        'void copyLatest(kind, target, clicks, setNote);',
        'void target();',
      ],
      ['CopyLink 的点击编号每次渲染重来', copyLinkSource, copyLinkProblems, 'const clicks = useRef(0);', 'const clicks = { current: 0 };'],
      [
        'CopyLink 的复制挑战调的是复制链接',
        copyLinkSource,
        copyLinkProblems,
        "const target = kind === 'link' ? onCopy : onCopyChallenge;",
        'const target = onCopy;',
      ],
      [
        'CopyLink 总是画两个按钮',
        copyLinkSource,
        copyLinkProblems,
        'kinds={onCopyChallenge === undefined ? LINK_ONLY : WITH_CHALLENGE}',
        'kinds={WITH_CHALLENGE}',
      ],
    ];
    for (const [label, source, problemsOf, search, replace] of broken) {
      expect(source.split(search).length - 1, `${label}：源码里正好有一处`).toBe(1);
      expect(problemsOf(source.split(search).join(replace)), label).not.toEqual([]);
    }
  });
});
