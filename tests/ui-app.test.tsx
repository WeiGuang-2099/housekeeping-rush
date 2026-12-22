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
 * 4. ShiftScreen：不给 onCopyLink 时页头里只有游戏名、难度档和声音开关；给了以后复制按钮在页头里、声音开关后面。
 * 5. App：画出来的就是 landing 那一班开工前的首页；能在 Node 里画出来，说明渲染时不碰 window、document、location、history
 *    （Node 没有这几个）。navigator 和 crypto 在 Node 里是全局对象，渲染测试抓不到，靠 tests/ui-boundary.test.ts 的第 7 条。
 *    首页除了要赶的那班车，别的都不看这一班：车相同的两班首页逐字相同。
 * 6. AppView（App 的画面，拿 reducer 的 model 和 dispatch）：班次进行中和结束以后回到主界面时画主界面，"看结算"派发 show；
 *    结算页的 model 画结算页，结算数据就是 settle 的结果，赶没赶上就是 busResult 的结果，事后看是 null（服务端渲染不跑
 *    effect，画出来是"正在算"）；刚下班时先放回放、不提前说结果，从主界面回来的直接是结论；回到班次派发 show，再玩这一局
 *    派发同一班的 start，再来一班先 pushState 新的一班再派发 start（pushState 抛错时不派发），复制链接写的是这一班；结算页的
 *    model 班次却没结束时抛错。
 *    - 今天要赶的车：没玩过的照开工的 View 和考勤卡现在的松紧定，玩过的还赶第一次那班；三屏拿到的是同一班，玩到一半不变。
 *    - 本机成绩：服务端渲染里结算页没有"你的记录"和考勤卡（记成绩在 layout effect 里），渲染时只读成绩那一个键、什么也不写；
 *      首页的上次成绩和考勤卡从存储里读（没玩过这一班是上一次玩完的那一班，玩过是这一班的记录），没能存下的从手里的成绩簿读、
 *      照实说没能存下。effect 里记成绩、挑下一班的那两段在服务端渲染里不跑，照接线用同样的函数走一遍（recordLikeApp），查它们
 *      合起来对：第一次打卡、第二次是练习不打卡、还赶第一次那班车、上一局的你重走得出来，"再来一班"上写的车就是开了那一班以后
 *      赶的车；没有存储时靠交回来的成绩簿。
 *    - 复制挑战写的是 challengeText 拼成的字（写明赶的是哪班），链接在最后，失败、没有剪贴板、同步抛错都是 false。
 *    dispatch 换成记下消息的函数，所以派发了什么看得见（服务端渲染里 reducer 的 dispatch 什么也不做）。
 * 7. scrollToTop 调用 window.scrollTo(0, 0)，scrollDown 按给的像素调 window.scrollBy，0 不动（window 换成假的）；声音开关
 *    （SoundProvider）：开局读记住的，按一下改过来、记下、打开时马上敲一声。
 * 8. 类型：三屏的属性的键正好是这几个，多一个 seed 之类的键就过不了类型检查。
 * 9. 接线：App 订阅 popstate 并派发 open；复制链接、再玩这一局、再来一班的回调跟着这一班换；今天要赶的车只在换了一班时算；
 *    结算数据只在 world、state 变了才重算；切屏和开新的一班以后滚到顶；再来一班先写网址再开班，开的是挑好的那一班，还没挑好
 *    才当场生成；键盘的快捷键只在主界面上听、model 一变就重新订阅、派发按键的意思，上一次按 Enter 的时刻记在 ref 里，每次订阅
 *    交进去的是同一份（watchKeys 本身和照这个接线连上 reducer 的测试在 tests/ui-keyboard.test.tsx）；事后看从 later.ts 导入
 *    afterPaint、从 shift.ts 导入 hindsightProps，结算数据变了才在 effect 里等画完再算（依赖只有结算数据，清理时取消），连同
 *    算它时的结算数据存下，渲染时只认当前这一份的，交给结算页（afterPaint 本身的测试在 tests/ui-later.test.ts）；main.tsx 在
 *    渲染之前读一次网址，声音的 Provider 套在 App 外面。
 *    本机成绩：main.tsx 把同一个存储交给语言、声音两个 Provider 和 App，App 交给 AppView；结算数据变了才在 layout effect 里记
 *    一次（ref 记着记过的那一份，严格模式下 effect 跑两次也只记一次），交进去的是成绩、打的那一格、走法和能给的留言卡，渲染时
 *    只认当前这一份的结果；记好以后等画完再挑下一班，渲染时也只认当前这一份的；首页的上次成绩和考勤卡只在首页、换了一班或
 *    存储时重读；复制挑战的回调跟着这一班、结算数据、赶没赶上、这次的结果和语言换。
 *    CopyLink 的状态从平常开始、提示由 effect 定时清空、点击交给 copyLatest（只认最后一次点击），只给 onCopy 时只画复制链接。
 *    effect、useCallback 和 useMemo 的依赖在 react-dom/server 里看不到，照源码查（去掉注释、空白和末尾的逗号再比）；自检把几种
 *    写错的样子写进源码试过，都会被抓到。
 * 测不到的留给 npm run dev 的手动检查：样式（提示绝对定位、不占布局：提示出现时按钮不挪、页头高度不变；vitest 把 .css 的
 * 导入换成空串，连样式表的写法也读不到）、真的点按钮、真的前进后退、真的过了 3 秒和 8 秒以后清空、真的滚到顶、事后看和下一班
 * 真的在结算页画完以后出现，回到班次再看结算不重算、不再放回放。
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import appSource from '../src/App.tsx?raw';
import mainSource from '../src/main.tsx?raw';
import copyLinkSource from '../src/ui/CopyLink.tsx?raw';
import soundSource from '../src/ui/SoundProvider.tsx?raw';
import { App, AppView, type AppViewProps } from '../src/App';
import { zhUi } from '../src/content/zh/ui';
import { initial, toClock, type BusPace, type Minute, type Tier } from '../src/engine';
import { busResult, todaysBus } from '../src/ui/bus';
import { FIRST_CARD, openCard, punchOf, type Card, type Punch } from '../src/ui/card';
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
import { scrollDown, scrollToTop } from '../src/ui/scroll';
import { challengeText } from '../src/ui/format';
import { writeMoves } from '../src/ui/moves';
import { notesFor } from '../src/ui/notes';
import {
  playResultOf,
  readDuty,
  readHome,
  readHomeCard,
  recordPlay,
  RECORDS_KEY,
  type FinishedPlay,
  type PlayResult,
  type RecordBook,
  type Recorded,
  type RecordKey,
} from '../src/ui/records';
import { settle } from '../src/ui/settlement';
import { SettlementScreen, type SettlementScreenProps } from '../src/ui/SettlementScreen';
import { ShiftScreen, type ShiftScreenProps } from '../src/ui/ShiftScreen';
import {
  boardProps,
  homeProps,
  lastRun,
  openHome,
  openingView,
  recordKey,
  screenProps,
  settlementProps,
  shiftLink,
  shiftReducer,
  startShift,
  type ShiftMessage,
  type ShiftModel,
} from '../src/ui/shift';
import { SOUND_KEY } from '../src/ui/sound';
import { SoundProvider, SoundSwitch, useSound, type SoundState } from '../src/ui/SoundProvider';
import type { KeyValueStore } from '../src/ui/storage';
import { fakeHost } from './helpers/browser';
import { act, errorOf } from './helpers/drive';
import { brokenStore, memoryStore } from './helpers/language';
import { callInRender, compact, elementsIn, missingWiring, onlyElement, propsOf } from './helpers/probe';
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
/** 没套 SoundProvider 时的声音开关：关着。 */
const SOUND_SWITCH = `<button type="button" class="sound-switch" aria-pressed="false">${zhUi.sound.off}</button>`;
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
  const { view, before } = boardProps({ world, state: initial(world), before: null });

  function screen(onCopyLink?: () => Promise<boolean>): string {
    const props: ShiftScreenProps = {
      view,
      before,
      params: world.params,
      selected: null,
      line: 450,
      onSelect: ignore,
      onCancel: ignore,
      onConfirm: ignore,
      ...(onCopyLink === undefined ? {} : { onCopyLink }),
    };
    return renderToStaticMarkup(<ShiftScreen {...props} />);
  }

  it('不给 onCopyLink：页头里只有游戏名（开新的一班时取得焦点，tabindex 为 -1）、难度档和声音开关，全页没有复制按钮', () => {
    const html = screen();
    expect(headerOf(html)).toBe(
      `<header class="shift-header"><h1 tabindex="-1">${zhUi.title}</h1><span class="shift-tier">${zhUi.tier.tight}</span>${SOUND_SWITCH}</header>`,
    );
    expect(html).not.toContain('data-copy');
  });

  it('给了 onCopyLink：复制按钮在页头里、声音开关后面，全页只有这一个', () => {
    const html = screen(copyNothing);
    expect(headerOf(html)).toBe(
      `<header class="shift-header"><h1 tabindex="-1">${zhUi.title}</h1><span class="shift-tier">${zhUi.tier.tight}</span>${SOUND_SWITCH}${IDLE_COPY_LINK}</header>`,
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

/** 没玩过、一张卡也没打过的人开这一班，要赶的车：照开工的 View，松紧是第一张考勤卡的。 */
function firstBus(link: ShiftLink): Minute {
  const model = startShift(link.seed, link.tier);
  return todaysBus(openingView(model), model.world.params, FIRST_CARD.pace);
}

/** App 画出来应当是什么样：landing 那一班开工前的首页。首页从这一班拿的只有 params 和要赶的车。 */
function expectedHome(landing: Landing): string {
  const data = homeProps(openHome(landing.link.seed, landing.link.tier, landing.picking));
  return renderToStaticMarkup(
    <HomeScreen
      params={data.params}
      line={firstBus(landing.link)}
      picking={data.picking}
      record={null}
      card={null}
      saved
      onPick={ignore}
      onStart={ignore}
    />,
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

  it('同一个 landing 画两次逐字相同；要赶的车相同的两班首页逐字相同（首页不看这一班别的隐藏信息），开工以后的主界面不同', () => {
    const pages = new Map<Minute, { readonly seed: string; readonly html: string }>();
    let pairs = 0;
    for (let index = 0; index < 12; index++) {
      const landing: Landing = { link: { seed: `home-${index}`, tier: 'standard' }, picking: false };
      const html = renderToStaticMarkup(<App landing={landing} />);
      expect(html).toBe(renderToStaticMarkup(<App landing={landing} />));
      const line = firstBus(landing.link);
      const same = pages.get(line);
      if (same === undefined) {
        pages.set(line, { seed: landing.link.seed, html });
        continue;
      }
      pairs++;
      expect(html, `${same.seed} ${landing.link.seed}`).toBe(same.html);
      if (pairs === 1) {
        const other: Landing = { link: { seed: same.seed, tier: 'standard' }, picking: false };
        expect(begunHtml(landing)).not.toBe(begunHtml(other));
        expect(begunHtml(landing)).toContain(IDLE_COPY_LINK);
      }
    }
    // 自检：真的有车相同的，也有车不同的，不同的首页也不同。
    expect(pairs).toBeGreaterThan(2);
    expect(pages.size).toBeGreaterThan(1);
    expect(new Set([...pages.values()].map((page) => page.html)).size).toBe(pages.size);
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
    const data = boardProps({ world, state: initial(world), before: null });
    const base = { ...data, selected: null, line: 450, onSelect: ignore, onCancel: ignore, onConfirm: ignore };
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

  it('App：把 landing 那一班停在首页的 model 和 dispatch 交给 AppView；AppView 交给首页的是 homeProps 的两样、要赶的车和两个回调', () => {
    for (const picking of [true, false]) {
      const landing: Landing = { link: { seed: 'k7m2qx', tier: 'tight' }, picking };
      const view = onlyElement(callInRender(App, { landing }), AppView).props as AppViewProps;
      expect(view.model).toStrictEqual(openHome('k7m2qx', 'tight', picking));
      expect(typeof view.dispatch).toBe('function');
      expect(view.store).toBeNull();
      const home = onlyElement(callInRender(AppView, view), HomeScreen).props as HomeScreenProps;
      expect(home.params).toBe(view.model.world.params);
      expect(home.picking).toBe(picking);
      expect(home.line).toBe(firstBus(landing.link));
      // 没给存储：不读，没有上次成绩和考勤卡。
      expect(home.record).toBeNull();
      expect(home.card).toBeNull();
      expect(typeof home.onPick).toBe('function');
      expect(typeof home.onStart).toBe('function');
    }
  });

  it('开工以后：AppView 交给主界面的是 screenProps 的四样、要赶的车和 onCopyLink；onCopyLink 同步把这一班的分享链接写进剪贴板（window 换成假的浏览器）', async () => {
    const link: ShiftLink = { seed: 'k7m2qx', tier: 'tight' };
    const model = shiftReducer(openHome(link.seed, link.tier, false), { type: 'begin' });
    const screen = onlyElement(callInRender(AppView, { model, dispatch: ignore }), ShiftScreen);
    const props = screen.props as ShiftScreenProps;
    const data = screenProps(startShift(link.seed, link.tier));
    expect(props.view).toStrictEqual(data.view);
    expect(props.before).toBeNull();
    expect(props.params).toBe(data.params);
    expect(props.selected).toBeNull();
    expect(props.line).toBe(firstBus(link));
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

/** 从主界面回来看结算：先回到班次，再看结算。 */
function returned(model: ShiftModel): ShiftModel {
  const back = shiftReducer(model, { type: 'show', page: 'shift' });
  return shiftReducer(back, { type: 'show', page: 'settlement' });
}

/** 玩完一次要记下的，只关心成绩和打的那一格时用：别的随手给。 */
function finishedPlay(result: PlayResult, punch: Punch): FinishedPlay {
  return { result, punch, moves: 'b', notes: [] };
}

/**
 * App 在 layout effect 里记成绩的那一段，照着走一遍：服务端渲染不跑 effect，源码里那一段写的就是这几个函数、这个先后，由
 * APP_WIRING 守着。
 */
function recordLikeApp(store: KeyValueStore | null, model: ShiftModel, line: Minute, pending: RecordBook | null = null): Recorded {
  const { settlement, params } = settlementProps(model);
  const finished: FinishedPlay = {
    result: playResultOf(settlement),
    punch: punchOf(busResult(settlement, line, params)),
    moves: writeMoves(settlement.you.log),
    notes: notesFor(boardProps(model).view, params, shiftLink(model).seed),
  };
  return recordPlay(store, recordKey(model), finished, params, pending);
}

/** AppView 交给这一屏的属性里的 line。 */
function lineShown(model: ShiftModel, store: KeyValueStore | null = null): Minute {
  const tree = callInRender(AppView, { model, dispatch: ignore, store });
  if (model.page === 'settlement') return (onlyElement(tree, SettlementScreen).props as SettlementScreenProps).bus.line;
  if (model.page === 'shift') return (onlyElement(tree, ShiftScreen).props as ShiftScreenProps).line;
  return (onlyElement(tree, HomeScreen).props as HomeScreenProps).line;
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
  /** 这一班刚做完：在结算页，before 还在。 */
  const ended = endedModel(link);

  /** 结束以后的 AppView 交给结算页的属性。 */
  function settlementOf(dispatch: (message: ShiftMessage) => void): SettlementScreenProps {
    return onlyElement(callInRender(AppView, { model: ended, dispatch }), SettlementScreen).props as SettlementScreenProps;
  }

  /** 首页的 AppView 交给首页的属性。 */
  function homeOf(picking: boolean, dispatch: (message: ShiftMessage) => void): HomeScreenProps {
    return onlyElement(callInRender(AppView, { model: openHome(link.seed, link.tier, picking), dispatch }), HomeScreen)
      .props as HomeScreenProps;
  }

  it('首页的上次成绩和考勤卡：给了存储就按这一班读（这一班玩过就是它，没玩过就是最近玩完的那一班），卡是现在这张，只读不写；没给存储都是 null', () => {
    const model = openHome(link.seed, link.tier, false);
    const { params } = model.world;
    const key = recordKey(model);
    const result: PlayResult = { kind: 'scored', finish: 455, lead: 12, regret: 30, violation: false };
    const earlier: PlayResult = { kind: 'scored', finish: 470, lead: -3, regret: 45, violation: false };
    const other: RecordKey = { seed: 'other', tier: 'tight', version: key.version };
    const caught: Punch = { line: 470, stamp: 'caught', finish: 455 };
    const missed: Punch = { line: 450, stamp: 'missed', finish: 470 };
    // 只有别的一班：写最近玩完的那一班。
    const store = memoryStore();
    recordPlay(store, other, finishedPlay(result, caught), params);
    const before = store.items.get(RECORDS_KEY);
    const homeWith = (s: KeyValueStore | null): HomeScreenProps =>
      onlyElement(callInRender(AppView, { model, dispatch: ignore, store: s }), HomeScreen).props as HomeScreenProps;
    expect(homeWith(store).record).toEqual({ kind: 'last', tier: 'tight', last: result });
    expect(homeWith(store).card).toEqual({ pace: 'normal', punches: [caught] });
    // 这一班也玩完过两次：写这一班的。第二次是练习，不打卡。
    recordPlay(store, key, finishedPlay(earlier, missed), params);
    recordPlay(store, key, finishedPlay(result, missed), params);
    expect(homeWith(store).record).toEqual({
      kind: 'shift',
      plays: 2,
      first: earlier,
      best: { finish: 455, lead: 12, regret: 30, play: 2 },
    });
    expect(homeWith(store).card).toEqual({ pace: 'normal', punches: [caught, missed] });
    const after = store.items.get(RECORDS_KEY);
    homeWith(store);
    expect(store.items.get(RECORDS_KEY)).toBe(after);
    expect(before).not.toBe(after);
    expect(homeWith(null).record).toBeNull();
    expect(homeWith(null).card).toBeNull();
    // 刚打开页面，手里没有没存进去的：不说没能存下。
    expect(homeWith(store).saved).toBe(true);
    expect(homeWith(null).saved).toBe(true);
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

  it('班次进行中：画主界面，属性是 screenProps 的四样加上回调；选、取消、确认、看结算各派发对应的消息', () => {
    const model = startShift(link.seed, link.tier);
    const { messages, dispatch } = messageRecorder();
    const tree = callInRender(AppView, { model, dispatch });
    expect(elementsIn(tree).filter((element) => element.type === SettlementScreen)).toEqual([]);
    const props = onlyElement(tree, ShiftScreen).props as ShiftScreenProps;
    const data = screenProps(model);
    expect(props.view).toStrictEqual(data.view);
    expect(props.before).toBeNull();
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

  it('做过一步以后：主界面拿到的 before 是那一步以前的 View，view 是现在的，selected 是正在预览的动作', () => {
    const start = startShift(link.seed, link.tier);
    const confirmed = [act.wait(5), act.call()].flatMap((action): ShiftMessage[] => [{ type: 'select', action }, { type: 'confirm' }]);
    const model = [...confirmed, { type: 'select', action: act.wait(3) } as const].reduce(shiftReducer, start);
    const props = onlyElement(callInRender(AppView, { model, dispatch: ignore }), ShiftScreen).props as ShiftScreenProps;
    expect(props.view.minute).toBe(5 + model.world.params.callMinutes);
    expect(props.before?.minute).toBe(5);
    expect(props.before?.log).toHaveLength(1);
    expect(props.selected).toEqual(act.wait(3));
    expect(props.line).toBe(firstBus(link));
  });

  it('确认收工还车以后（model 在结算页）：画结算页，结算数据就是 settle 的结果，赶没赶上就是 busResult 的结果，params 就是这一档的', () => {
    expect(ended.page).toBe('settlement');
    const tree = callInRender(AppView, { model: ended, dispatch: messageRecorder().dispatch });
    expect(elementsIn(tree).filter((element) => element.type === ShiftScreen)).toEqual([]);
    const props = onlyElement(tree, SettlementScreen).props as SettlementScreenProps;
    const { params } = ended.world;
    const settlement = settle(ended.world, ended.state);
    expect(props.settlement).toStrictEqual(settlement);
    expect(props.params).toBe(params);
    expect(props.bus).toStrictEqual(busResult(settlement, firstBus(link), params));
    // 事后看等画完以后在 effect 里算，服务端渲染不跑 effect：交给结算页的是 null。
    expect(props.hindsight).toBeNull();
    // 本机成绩在 layout effect 里记，下一班记好以后才挑，服务端渲染也都不跑：上一局的你、这一次的记录和下一班的车都还没有。
    expect(props.record).toBeNull();
    expect(props.last).toBeNull();
    expect(props.next).toBeNull();
  });

  it('刚下班：先放回放，不提前说结果；从主界面回来看结算的直接是结论，事后看写正在算，没有你的记录和考勤卡', () => {
    const freshOf = (model: ShiftModel): boolean =>
      (onlyElement(callInRender(AppView, { model, dispatch: ignore }), SettlementScreen).props as SettlementScreenProps).fresh;
    const again = returned(ended);
    expect(freshOf(ended)).toBe(true);
    expect(freshOf(again)).toBe(false);
    const pending = `<div class="st-hs-body" aria-busy="true"><p class="st-hs-pending">${zhUi.settlement.pending}</p></div>`;
    // 结论、按钮、下面的两栏。
    const conclusion = ['st-result', 'st-actions', 'st-details', pending];
    const replaying = renderToStaticMarkup(<AppView model={ended} dispatch={ignore} />);
    expect(replaying).toContain('class="settlement"');
    for (const part of conclusion) expect(replaying, part).not.toContain(part);
    const told = renderToStaticMarkup(<AppView model={again} dispatch={ignore} />);
    for (const part of conclusion) expect(told, part).toContain(part);
    for (const html of [replaying, told]) {
      expect(html).not.toContain('class="st-record"');
      expect(html).not.toContain('class="st-card"');
    }
  });

  it('渲染时只读成绩那一个键，什么也不写：首页、主界面（要查这一班赶哪班车）、结算页都是；记成绩在 layout effect 里', () => {
    const store = memoryStore();
    const used: string[] = [];
    const spy: KeyValueStore = {
      getItem: (key) => {
        used.push(key);
        return store.getItem(key);
      },
      setItem: (key) => {
        used.push(`set ${key}`);
      },
    };
    for (const model of [openHome(link.seed, link.tier, true), startShift(link.seed, link.tier), ended, returned(ended)]) {
      used.length = 0;
      renderToStaticMarkup(<AppView model={model} dispatch={ignore} store={spy} />);
      expect(new Set(used), model.page).toEqual(new Set([RECORDS_KEY]));
    }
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

  it('再来一班，还没挑好下一班时：newSeed 给的新种子、同一个难度档；先 pushState 新增一条记录（别的参数和 # 后面照留），再派发 start', () => {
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

  it('再来一班：pushState 抛错时不派发 start，班次不换，网址和班次不会对不上', () => {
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

  it('结算页的复制挑战：同步写进剪贴板一段话，按这一班的档、你的成绩和赶没赶上今天那班车拼，链接就是复制链接的那个，放在最后；还没记下成绩时当第一次', async () => {
    const fake = fakeHost(address);
    vi.stubGlobal('window', fake.host);
    const { params } = ended.world;
    const settlement = settle(ended.world, ended.state);
    const bus = busResult(settlement, firstBus(link), params);
    const copied = settlementOf(messageRecorder().dispatch).onCopyChallenge();
    const href = shareHref(address, link);
    const expected = challengeText({ tier: link.tier, settlement, bus, play: null }, href, zhUi);
    expect(fake.written).toEqual([expected]);
    expect(expected.endsWith(href)).toBe(true);
    expect(expected).toContain(zhUi.tier[link.tier]);
    // 等到 17:00 什么都没做的一班：赶不上，写的是今天要赶的那班和差几分钟。
    expect(bus.stamp).toBe('missed');
    expect(expected).toContain(zhUi.challenge.bus.missed(toClock(bus.line), (bus.finish ?? 0) - bus.line));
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
    const model = shiftReducer(ended, { type: 'show', page: 'shift' });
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

describe('今天要赶的车（AppView）', () => {
  const tier: Tier = 'standard';
  const caught: Punch = { line: 470, stamp: 'caught', finish: 455 };
  const missed: Punch = { line: 450, stamp: 'missed', finish: 470 };

  /** 存着一张打了这些格的考勤卡，都是别的班次打的。 */
  function storeWithPunches(...punches: readonly Punch[]): KeyValueStore {
    const store = memoryStore();
    const { params } = startShift('other', tier).world;
    const result: PlayResult = { kind: 'scored', finish: 455, lead: 12, regret: 30, violation: false };
    for (const [index, punch] of punches.entries()) {
      recordPlay(store, { seed: `other-${index}`, tier, version: 'v' }, finishedPlay(result, punch), params);
    }
    return store;
  }

  /** a、b 两种松紧要赶的车不同的一班，和各是几点：松紧用错了一定看得出来。 */
  function spreadShift(a: BusPace, b: BusPace): { readonly link: ShiftLink; readonly lines: readonly [Minute, Minute] } {
    for (let index = 0; index < 60; index++) {
      const link: ShiftLink = { seed: `pace-${index}`, tier };
      const model = startShift(link.seed, tier);
      const at = (pace: BusPace): Minute => todaysBus(openingView(model), model.world.params, pace);
      const lines = [at(a), at(b)] as const;
      if (lines[0] !== lines[1]) return { link, lines };
    }
    throw new Error(`找不到 ${a}、${b} 两种车不同的一班`);
  }

  it('没玩过的班次：照开工的 View 定，松紧跟着考勤卡：没打完的还是这张的，过了下一张紧一档，没过松一档；三屏拿到的是同一班', () => {
    const tighter = spreadShift('normal', 'tight');
    const looser = spreadShift('normal', 'loose');
    // 越紧越早。
    expect(tighter.lines[1]).toBeLessThan(tighter.lines[0]);
    expect(looser.lines[1]).toBeGreaterThan(looser.lines[0]);
    const cases: readonly (readonly [string, KeyValueStore | null, ShiftLink, Minute])[] = [
      ['没有存储', null, tighter.link, tighter.lines[0]],
      ['没打过卡', memoryStore(), tighter.link, tighter.lines[0]],
      ['没打完：2 比 1', storeWithPunches(caught, missed, caught), tighter.link, tighter.lines[0]],
      ['过了：3 比 1', storeWithPunches(caught, missed, caught, caught), tighter.link, tighter.lines[1]],
      ['没打完：1 比 2', storeWithPunches(caught, missed, missed), looser.link, looser.lines[0]],
      ['没过：1 比 3', storeWithPunches(caught, missed, missed, missed), looser.link, looser.lines[1]],
    ];
    for (const [name, store, link, line] of cases) {
      const home = openHome(link.seed, tier, false);
      for (const model of [home, shiftReducer(home, { type: 'begin' })]) expect(lineShown(model, store), `${name} ${model.page}`).toBe(line);
      if (store !== null) expect(lineShown(endedModel(link), store), `${name} 结算页`).toBe(line);
    }
  });

  it('这一班玩过：还赶第一次那班，后来考勤卡多紧、这几次记的是几点都不管', () => {
    const link: ShiftLink = { seed: 'k7m2qx', tier };
    const home = openHome(link.seed, tier, false);
    const { params } = home.world;
    const store = storeWithPunches(caught, caught, caught);
    // 433 不是哪一班车的钟点：看得出来是从记录里读的。
    const first: Punch = { line: 433, stamp: 'missed', finish: 470 };
    const result: PlayResult = { kind: 'scored', finish: 470, lead: 0, regret: 50, violation: false };
    recordPlay(store, recordKey(home), finishedPlay(result, first), params);
    recordPlay(store, recordKey(home), finishedPlay(result, { ...first, line: 437 }), params);
    for (const model of [home, shiftReducer(home, { type: 'begin' }), endedModel(link)]) {
      expect(lineShown(model, store), model.page).toBe(433);
    }
    // 换了一班就不是它了。
    expect(lineShown(openHome('k7m2qy', tier, false), store)).not.toBe(433);
  });

  it('玩到一半、正在预览时还是开工时定的那班', () => {
    const link: ShiftLink = { seed: 'k7m2qx', tier };
    const start = startShift(link.seed, tier);
    const messages = [act.wait(5), act.call(), act.wait(5)].flatMap((action): ShiftMessage[] => [
      { type: 'select', action },
      { type: 'confirm' },
    ]);
    let model = start;
    for (const message of messages) {
      model = shiftReducer(model, message);
      expect(lineShown(model)).toBe(firstBus(link));
    }
    expect(model.state.log).toHaveLength(3);
  });
});

describe('记成绩和挑下一班：照 effect 里的先后走一遍（recordLikeApp）', () => {
  const link: ShiftLink = { seed: 'k7m2qx', tier: 'standard' };
  const ended = endedModel(link);
  const { params } = ended.world;

  it('第一次玩完：打卡，打的是今天要赶的那班车和赶没赶上；再玩同一班是练习：不打卡，还赶那班车，上一局的你照记着的走法重走得出来', () => {
    const store = memoryStore();
    const line = lineShown(ended, store);
    const first = recordLikeApp(store, ended, line);
    const bus = busResult(settle(ended.world, ended.state), line, params);
    expect(first.pending).toBeNull();
    expect(first.outcome).toMatchObject({ play: 1, previousMoves: null, saved: true });
    expect(first.outcome.card).toEqual({ pace: 'normal', punches: [{ line, stamp: 'missed', finish: bus.finish }] });
    // 再玩这一局：同一班，车不变（卡已经打过一格也不影响）。
    const replay = endedModel(link);
    expect(lineShown(startShift(link.seed, link.tier), store)).toBe(line);
    const second = recordLikeApp(store, replay, lineShown(replay, store));
    expect(second.outcome.play).toBe(2);
    expect(second.outcome.card).toEqual(first.outcome.card);
    expect(second.outcome.note).toBeNull();
    const { previousMoves } = second.outcome;
    if (previousMoves === null) throw new Error('没有记下上一次的走法');
    const settlement = settle(replay.world, replay.state);
    if (settlement.kind !== 'scored') throw new Error('这一班有成绩');
    expect(lastRun(replay, previousMoves)).toStrictEqual(settlement.you);
  });

  it('没有存储：交回来的成绩簿接着交进去，第几次、考勤卡和要赶的车照样对', () => {
    const line = firstBus(link);
    const first = recordLikeApp(null, ended, line);
    expect(first.outcome).toMatchObject({ play: 1, saved: false });
    if (first.pending === null) throw new Error('没存进去，应当交回成绩簿');
    expect(readDuty(null, recordKey(ended), params, first.pending)).toEqual({ line, pace: 'normal' });
    const second = recordLikeApp(null, ended, line, first.pending);
    expect(second.outcome).toMatchObject({ play: 2, saved: false });
    expect(second.outcome.card).toEqual(first.outcome.card);
  });

  it('回首页：存进去了写成绩存在这个浏览器里；没有存储、读得出写不进、读不出的写没能存下，上次成绩和考勤卡照样写得出来', () => {
    const line = firstBus(link);
    const { settlement } = settlementProps(ended);
    const playResult = playResultOf(settlement);
    const punch = punchOf(busResult(settlement, line, params));
    /** 写不进：读得出以前的，写的时候抛错（存满了）。 */
    const full: KeyValueStore = { ...memoryStore(), setItem: brokenStore.setItem };
    const stores: readonly (readonly [string, KeyValueStore | null, boolean])[] = [
      ['存得进', memoryStore(), true],
      ['没有存储', null, false],
      ['存满了', full, false],
      ['读不出', brokenStore, false],
    ];
    for (const [name, store, kept] of stores) {
      const { outcome, pending } = recordLikeApp(store, ended, line);
      expect(outcome.saved, name).toBe(kept);
      // 回首页换了一颗种子：写的是上次玩完的那一班。App 交给首页的几样照接线（APP_WIRING）拿：没存进去的成绩簿就是 pending。
      const home = openHome('k7m2qy', link.tier, true);
      const record = readHome(store, recordKey(home), pending);
      const card = readHomeCard(store, pending);
      expect(record, name).toEqual({ kind: 'last', tier: link.tier, last: playResult });
      expect(card, name).toEqual({ pace: 'normal', punches: [punch] });
      const html = renderToStaticMarkup(
        <HomeScreen
          {...homeProps(home)}
          line={line}
          record={record}
          card={card}
          saved={pending === null}
          onPick={ignore}
          onStart={ignore}
        />,
      );
      expect(html.includes('成绩只存在这个浏览器里'), name).toBe(kept);
      expect(html.includes('这个浏览器没能存下这次的成绩'), name).toBe(!kept);
    }
  });

  it('下一班：照打了卡以后的松紧挑，"再来一班"上写的车就是开了那一班以后赶的车，卡没打完、这一班让它没过、打在新的一张上都是', () => {
    const next = ((): ShiftLink => {
      for (let index = 0; index < 60; index++) {
        const link: ShiftLink = { seed: `next-${index}`, tier: 'standard' };
        const opening = openingView(startShift(link.seed, link.tier));
        if (new Set((['loose', 'normal', 'tight'] as const).map((pace) => todaysBus(opening, params, pace))).size > 1) return link;
      }
      throw new Error('找不到松紧不同、车也不同的一班');
    })();
    const lines = new Set<Minute>();
    const bus = busResult(settle(ended.world, ended.state), 450, params);
    // 这一班没赶上（missed）。以前打过的格不同，这一次打完以后卡没打完、没过，或者上一张早就过了、这是新的一张。
    const histories: readonly (readonly [string, readonly Punch['stamp'][], Card['pace']])[] = [
      ['没打完', [], 'normal'],
      ['这一班让它没过', ['missed', 'missed'], 'loose'],
      ['上一张过了，这是新的一张', ['caught', 'caught', 'caught'], 'tight'],
    ];
    expect(bus.stamp).toBe('missed');
    for (const [name, stamps, pace] of histories) {
      const store = memoryStore();
      for (const [index, stamp] of stamps.entries()) {
        const result: PlayResult = { kind: 'scored', finish: 455, lead: 0, regret: 0, violation: false };
        const punch: Punch = { line: 450, stamp, finish: stamp === 'caught' ? 445 : 455 };
        recordPlay(store, { seed: `earlier-${index}`, tier: 'standard', version: 'v' }, finishedPlay(result, punch), params);
      }
      const { outcome } = recordLikeApp(store, ended, lineShown(ended, store));
      const open = openCard(outcome.card, params);
      expect(open.pace, name).toBe(pace);
      const written = todaysBus(openingView(startShift(next.seed, next.tier)), params, open.pace);
      expect(lineShown(startShift(next.seed, next.tier), store), name).toBe(written);
      lines.add(written);
    }
    // 自检：三种松紧里至少有两种车不同，写错了松紧看得出来。
    expect(lines.size).toBeGreaterThan(1);
  });
});

describe('声音开关（SoundProvider）', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** 套着 Provider 时，里面拿到的声音状态。 */
  function soundIn(store: KeyValueStore | null): SoundState {
    const states: SoundState[] = [];
    function Probe() {
      states.push(useSound());
      return null;
    }
    renderToStaticMarkup(
      <SoundProvider store={store}>
        <Probe />
      </SoundProvider>,
    );
    const [state] = states;
    if (state === undefined || states.length !== 1) throw new Error('探针应当正好渲染一次');
    return state;
  }

  const switchHtml = (store: KeyValueStore | null): string =>
    renderToStaticMarkup(
      <SoundProvider store={store}>
        <SoundSwitch />
      </SoundProvider>,
    );

  it('开局读记住的：记着 on 才开着；没记过、记着 off、没有存储、没套 Provider 都关着；开着和关着的字不同', () => {
    const on = `<button type="button" class="sound-switch" aria-pressed="true">${zhUi.sound.on}</button>`;
    expect(switchHtml(memoryStore({ [SOUND_KEY]: 'on' }))).toBe(on);
    for (const store of [memoryStore(), memoryStore({ [SOUND_KEY]: 'off' }), null]) expect(switchHtml(store)).toBe(SOUND_SWITCH);
    expect(renderToStaticMarkup(<SoundSwitch />)).toBe(SOUND_SWITCH);
    expect(zhUi.sound.on).not.toBe(zhUi.sound.off);
  });

  it('按一下：把声音改成另一个；只挂了 onClick', () => {
    // 没套 Provider 时是不出声的那一份，按了也没事。
    const button = onlyElement(callInRender(SoundSwitch, {}), 'button');
    const props = propsOf(button);
    expect(Object.keys(props).filter((key) => /^on[A-Z]/.test(key))).toEqual(['onClick']);
    if (typeof props.onClick !== 'function') throw new Error('开关没有 onClick');
    props.onClick();
    expect(missingWiring(soundSource, [['按一下改成另一个', 'onClick={() => setOn(!on)}']])).toEqual([]);
  });

  it('打开：记下 on，马上敲一声；关上：记下 off，不出声；关着时 play 什么也不做，AudioContext 要出声时才建、只建一个', () => {
    let built = 0;
    let resumed = 0;
    // 只数建了几个、要了几次声音；真的出声的那几个节点没有，放不出来当没声音（sound.ts 开头第 3 条）。
    class FakeContext {
      constructor() {
        built++;
      }
      resume(): Promise<void> {
        resumed++;
        return Promise.resolve();
      }
    }
    vi.stubGlobal('window', { AudioContext: FakeContext });
    const store = memoryStore();
    const state = soundIn(store);
    expect(state.on).toBe(false);
    state.play('punch');
    expect([built, resumed]).toEqual([0, 0]);
    state.setOn(true);
    expect(store.items.get(SOUND_KEY)).toBe('on');
    expect([built, resumed]).toEqual([1, 1]);
    // play 自己看开没开：同一个函数，拨了开关以后跟着变。
    state.play('punch');
    expect([built, resumed]).toEqual([1, 2]);
    state.setOn(false);
    expect(store.items.get(SOUND_KEY)).toBe('off');
    state.play('punch');
    expect([built, resumed]).toEqual([1, 2]);
  });
});

describe('scrollToTop、scrollDown', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('scrollDown：往下滚给的像素，负数往上，0 一次也不调；不传就用 window（换成假的）', () => {
    const calls: (readonly [number, number])[] = [];
    const host = {
      scrollBy: (x: number, y: number): void => {
        calls.push([x, y]);
      },
    };
    scrollDown(180, host);
    scrollDown(-37.5, host);
    expect(calls).toEqual([
      [0, 180],
      [0, -37.5],
    ]);
    scrollDown(0, host);
    expect(calls).toHaveLength(2);
    vi.stubGlobal('window', host);
    scrollDown(12);
    scrollDown(0);
    expect(calls.slice(2)).toEqual([[0, 12]]);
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
    'view' | 'before' | 'params' | 'selected' | 'line' | 'onSelect' | 'onCancel' | 'onConfirm' | 'onCopyLink' | 'onSettlement'
  >
>;
export type SettlementScreenPropsAreExactlyThese = MustBeTrue<
  Exactly<
    keyof SettlementScreenProps,
    | 'settlement'
    | 'params'
    | 'bus'
    | 'last'
    | 'hindsight'
    | 'record'
    | 'next'
    | 'fresh'
    | 'onBack'
    | 'onReplay'
    | 'onNewShift'
    | 'onHome'
    | 'onCopyLink'
    | 'onCopyChallenge'
  >
>;
export type HomeScreenPropsAreExactlyThese = MustBeTrue<
  Exactly<keyof HomeScreenProps, 'params' | 'line' | 'picking' | 'record' | 'card' | 'saved' | 'onPick' | 'onStart'>
>;

const APP_WIRING: readonly (readonly [string, string])[] = [
  [
    '在 effect 里订阅 popstate，派发 open，只订阅一次',
    "useEffect(() => watchAddress((link) => dispatch({ type: 'open', seed: link.seed, tier: link.tier })), []);",
  ],
  ['复制的是正在玩的这一班，回调跟着 model 换', 'const onCopyLink = useCallback(() => copyLink(shiftLink(model)), [model]);'],
  [
    '主界面的 View 只在 world、state 和 before 变了才换：选动作、取消时还是同一份',
    'const board = useMemo(() => boardProps(model), [model.world, model.state, model.before]);',
  ],
  ['主界面的数据是它加上正在预览的动作', 'const data = useMemo(() => ({ ...board, selected: model.selected }), [board, model.selected]);'],
  [
    '今天要赶的车只在换了一班时算：玩过的还赶那时那班，没玩过的照开工的 View 和考勤卡的松紧定，没存进去的成绩簿也看',
    'const line = useMemo(() => { const { params } = model.world; const duty = readDuty(store, recordKey(model), params, unsaved.current); return duty.line ?? todaysBus(openingView(model), params, duty.pace); }, [model.world, store]);',
  ],
  [
    '赶没赶上照结算数据和今天那班车算，它们不变就不重算',
    'const bus = useMemo(() => (result === null ? null : busResult(result.settlement, line, result.params)), [result, line]);',
  ],
  [
    '结算数据只在班次结束以后算，world 和 state 不变就不重算（切屏不重跑新手）',
    'const result = useMemo(() => (model.state.ended === null ? null : settlementProps(model)), [model.world, model.state]);',
  ],
  [
    '再玩这一局开的是正在看的这一班，回调跟着 model 换',
    "const onReplay = useCallback(() => dispatch({ type: 'start', ...shiftLink(model) }), [model, dispatch]);",
  ],
  [
    '再来一班：开挑好的那一班，还没挑好当场生成（新种子、同一档），先写网址再开班，回调跟着 model 和挑好的那一班换',
    "const onNewShift = useCallback(() => { const next: ShiftLink = nextShift?.link ?? { seed: newSeed(), tier: shiftLink(model).tier }; pushLink(next); dispatch({ type: 'start', ...next }); }, [model, dispatch, nextShift]);",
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
  ['存储交给 AppView', 'return <AppView model={model} dispatch={dispatch} store={store} />;'],
  ['记下的成绩连同它的结算数据存下，开始没有', 'const [played, setPlayed] = useState<PlayedFor | null>(null);'],
  ['记过的结算数据记在 ref 里', 'const recorded = useRef<SettlementData | null>(null);'],
  ['没存进去的成绩簿记在 ref 里，开始没有', 'const unsaved = useRef<RecordBook | null>(null);'],
  [
    '结算数据变了就在画到屏幕上以前记一次（layout effect，依赖只有 result），班次没结束、同一份记过的不记；记的是成绩、打在考勤卡上的一格、走法和能给的留言卡（照结束时的 View 和这一班的种子）；没存进去的成绩簿交进去、换成交回来的；上一局的你照记着的走法重走，和这一次存在一起',
    'useLayoutEffect(() => { if (result === null || bus === null || recorded.current === result) return; recorded.current = result; const { settlement, params } = result; const finished = { result: playResultOf(settlement), punch: punchOf(bus), moves: writeMoves(settlement.you.log), notes: notesFor(board.view, params, shiftLink(model).seed) }; const { outcome, pending } = recordPlay(store, recordKey(model), finished, params, unsaved.current); unsaved.current = pending; const last = outcome.previousMoves === null ? null : lastRun(model, outcome.previousMoves); setPlayed({ result, outcome, last }); }, [result]);',
  ],
  ['渲染时只认当前这一份结算数据的记录', 'const current = played !== null && played.result === result ? played : null;'],
  ['这一次的记录是它里面的', 'const outcome = current?.outcome ?? null;'],
  ['挑好的下一班连同挑它时的结算数据存下，开始没有', 'const [upcoming, setUpcoming] = useState<UpcomingFor | null>(null);'],
  [
    '记好这一次以后，等结算页画完再挑下一班（依赖只有记下的这一次，清理时取消）：新种子、同一档，松紧照打了卡以后的，要赶的车照那一班开工的 View',
    'useEffect(() => { if (played === null) return undefined; return afterPaint(() => { const { params } = played.result; const link: ShiftLink = { seed: newSeed(), tier: params.tier }; const { pace } = openCard(played.outcome.card, params); setUpcoming({ result: played.result, link, line: todaysBus(openingView(startShift(link.seed, link.tier)), params, pace) }); }); }, [played]);',
  ],
  ['渲染时只认照当前这一份结算数据挑的下一班', 'const nextShift = upcoming !== null && upcoming.result === result ? upcoming : null;'],
  [
    '首页的上次成绩：只在首页读，换了一班重新读',
    "const homeRecord = useMemo(() => (model.page === 'home' ? readHome(store, recordKey(model), unsaved.current) : null), [model.page, model.world, store]);",
  ],
  [
    '首页的考勤卡：同上',
    "const homeCard = useMemo(() => (model.page === 'home' ? readHomeCard(store, unsaved.current) : null), [model.page, model.world, store]);",
  ],
  [
    '首页拿到的：参数、今天要赶的车、能不能选难度、上次成绩、考勤卡、存没存下（手里没有没存进去的成绩簿就是存下了）和两个回调',
    '<HomeScreen params={home.params} line={line} picking={home.picking} record={homeRecord} card={homeCard} saved={unsaved.current === null} onPick={onPick} onStart={onStart} />',
  ],
  [
    '复制挑战：同一个链接拼上这一次的成绩、赶没赶上和第几次，还没有结算数据时给 false，回调跟着这一班、结算数据、赶没赶上、记录和语言换',
    'const onCopyChallenge = useCallback(() => { if (result === null || bus === null) return Promise.resolve(false); const facts = { tier: result.params.tier, settlement: result.settlement, bus, play: outcome?.play ?? null }; return copyChallenge(shiftLink(model), (href) => challengeText(facts, href, t)); }, [model, result, bus, outcome, t]);',
  ],
  [
    '结算页拿到的：结算数据、赶没赶上、上一局的你、事后看、这一次的记录、下一班的车、是不是刚下班（reducer 的 before 还在）和六个回调',
    '<SettlementScreen settlement={result.settlement} params={result.params} bus={bus} last={current?.last ?? null} hindsight={hindsight} record={outcome} next={nextShift?.line ?? null} fresh={model.before !== null} onBack={onBack} onReplay={onReplay} onNewShift={onNewShift} onHome={onHome} onCopyLink={onCopyLink} onCopyChallenge={onCopyChallenge} />',
  ],
  [
    '主界面拿到的：View、上一步的 View、参数、正在预览的动作、今天要赶的车和五个回调',
    '<ShiftScreen view={data.view} before={data.before} params={data.params} selected={data.selected} line={line} onSelect={onSelect} onCancel={onCancel} onConfirm={onConfirm} onCopyLink={onCopyLink} onSettlement={onSettlement} />',
  ],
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
  [
    '语言、声音两个 Provider 套在 App 外面，记住的语言、声音开没开都存在这里；把读到的这一班、能不能选难度和存储交给 App',
    '<LanguageProvider store={store}><SoundProvider store={store}><App landing={landing} store={store} /></SoundProvider></LanguageProvider>',
  ],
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
  it('App：打开页面先到首页；订阅 popstate 派发 open；复制链接、再玩这一局、再来一班、回首页、选难度的回调跟着这一班换；今天要赶的车只在换了一班时算；结算只在 world、state 变了才重算；记成绩只在结算数据变了以后记一次，记好了再挑下一班；事后看在结算数据变了以后等画完再算、只认当前这一份；切屏以后滚到顶（首页上换难度不滚）；键盘只在主界面上听、跟着 model 重新订阅、按 Enter 的时刻记在 ref 里；渲染时不读网址', () => {
    expect(appWiringProblems(appSource)).toEqual([]);
  });

  it('main.tsx：在 createRoot 之前读一次网址，交给 App；语言和声音的 Provider 套在外面，用同一个存储', () => {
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
      [
        '结算的依赖写成 [model]：切屏也重跑新手',
        appSource,
        appWiringProblems,
        'settlementProps(model)), [model.world, model.state]',
        'settlementProps(model)), [model]',
      ],
      [
        '主界面的 View 跟着 model 换：选一个动作就重算赶上的把握',
        appSource,
        appWiringProblems,
        '[model.world, model.state, model.before]',
        '[model]',
      ],
      ['主界面的数据漏了正在预览的动作', appSource, appWiringProblems, '[board, model.selected]', '[board]'],
      [
        '今天要赶的车跟着 state 重算：玩到一半换成别的一班（开工以后的 View 上还会抛错）',
        appSource,
        appWiringProblems,
        'duty.pace);\n  }, [model.world, store]);',
        'duty.pace);\n  }, [model.world, model.state, store]);',
      ],
      [
        '今天要赶的车照现在的 View 定，不是开工的',
        appSource,
        appWiringProblems,
        'todaysBus(openingView(model), params, duty.pace)',
        'todaysBus(board.view, params, duty.pace)',
      ],
      ['重玩同一班也重新定车：不看第一次赶的是哪班', appSource, appWiringProblems, 'return duty.line ?? todaysBus(', 'return todaysBus('],
      [
        '没存进去时要赶的车不看手里的成绩簿：没有存储时重玩换了一班车',
        appSource,
        appWiringProblems,
        'readDuty(store, recordKey(model), params, unsaved.current)',
        'readDuty(store, recordKey(model), params, null)',
      ],
      ['赶没赶上的依赖漏了 line', appSource, appWiringProblems, 'line, result.params)), [result, line]', 'line, result.params)), [result]'],
      [
        '再玩这一局的依赖漏了 model：再玩的是上一班',
        appSource,
        appWiringProblems,
        'shiftLink(model) }), [model, dispatch]',
        'shiftLink(model) }), [dispatch]',
      ],
      [
        '再来一班的依赖漏了 model：还没挑好时用的是上一班的档',
        appSource,
        appWiringProblems,
        '[model, dispatch, nextShift]',
        '[dispatch, nextShift]',
      ],
      [
        '再来一班的依赖漏了挑好的那一班：按钮上写的是一班，开的是另一班',
        appSource,
        appWiringProblems,
        '[model, dispatch, nextShift]',
        '[model, dispatch]',
      ],
      [
        '再来一班不看挑好的那一班：按钮上写的是一班，开的是另一班',
        appSource,
        appWiringProblems,
        'const next: ShiftLink = nextShift?.link ?? {',
        'const next: ShiftLink = {',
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
        '再来一班先派发再写网址：pushState 抛错时班次换了、网址没换',
        appSource,
        appWiringProblems,
        "pushLink(next);\n    dispatch({ type: 'start', ...next });",
        "dispatch({ type: 'start', ...next });\n    pushLink(next);",
      ],
      [
        '再来一班还没挑好时换成了标准档',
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
      ['首页和结算页上也听键盘', appSource, appWiringProblems, "const keyScreen = model.page === 'shift' ? data : null;", 'const keyScreen = data;'],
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
      [
        '事后看的清理不取消：换了一班还会算上一班的',
        appSource,
        appWiringProblems,
        "=== 'failed') return undefined;\n    return afterPaint(",
        "=== 'failed') return undefined;\n    afterPaint(",
      ],
      [
        '事后看同步算：结算页要等它算完才画出来',
        appSource,
        appWiringProblems,
        "=== 'failed') return undefined;\n    return afterPaint(() => {",
        "=== 'failed') return undefined;\n    return (() => {",
      ],
      [
        '挑下一班的清理不取消：换了一班还会存下上一班挑的',
        appSource,
        appWiringProblems,
        'if (played === null) return undefined;\n    return afterPaint(',
        'if (played === null) return undefined;\n    afterPaint(',
      ],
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
      ['结算页每次都放回放：从主界面回来也放', appSource, appWiringProblems, 'fresh={model.before !== null}', 'fresh={true}'],
      ['刚下班也不放回放', appSource, appWiringProblems, 'fresh={model.before !== null}', 'fresh={false}'],
      ['结算页拿不到上一局的你', appSource, appWiringProblems, 'last={current?.last ?? null}', 'last={null}'],
      ['结算页拿不到下一班的车', appSource, appWiringProblems, 'next={nextShift?.line ?? null}', 'next={null}'],
      ['主界面拿不到上一步的 View：揭晓和那一条的余量变化都没有', appSource, appWiringProblems, 'before={data.before}', 'before={null}'],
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
      ['main.tsx 不把存储交给声音的 Provider：开关不记得', mainSource, mainWiringProblems, '<SoundProvider store={store}>', '<SoundProvider>'],
      ['main.tsx 不把存储交给语言的 Provider', mainSource, mainWiringProblems, '<LanguageProvider store={store}>', '<LanguageProvider>'],
      ['App 不把存储交给 AppView', appSource, appWiringProblems, 'dispatch={dispatch} store={store} />', 'dispatch={dispatch} />'],
      [
        '记成绩用 useEffect：结算页先画出来没有你的记录，下一帧按钮又往下挪',
        appSource,
        appWiringProblems,
        'useLayoutEffect(() => {\n    if (result === null || bus === null',
        'useEffect(() => {\n    if (result === null || bus === null',
      ],
      ['同一份结算数据会记两次：不查记过没有', appSource, appWiringProblems, ' || recorded.current === result', ''],
      ['记过的结算数据不记下', appSource, appWiringProblems, '    recorded.current = result;\n', ''],
      [
        '记成绩的依赖写成 [model]：回到班次、再看结算又记一次',
        appSource,
        appWiringProblems,
        'setPlayed({ result, outcome, last });\n  }, [result]);',
        'setPlayed({ result, outcome, last });\n  }, [model]);',
      ],
      [
        '没存进去的成绩簿不交进去：没有存储时每次都写成第一次',
        appSource,
        appWiringProblems,
        'finished, params, unsaved.current);',
        'finished, params);',
      ],
      ['交回来的成绩簿不留着', appSource, appWiringProblems, '    unsaved.current = pending;\n', ''],
      [
        '打的那一格不是今天那班车的结果',
        appSource,
        appWiringProblems,
        'punch: punchOf(bus),',
        'punch: punchOf(busResult(settlement, 0, params)),',
      ],
      ['记的走法是新手的', appSource, appWiringProblems, 'writeMoves(settlement.you.log)', 'writeMoves(settlement.novice.log)'],
      ['不给留言卡', appSource, appWiringProblems, 'notes: notesFor(board.view, params, shiftLink(model).seed),', 'notes: [],'],
      [
        '上一局的你照这一次的走法重走：和上一局比总是一步都没变',
        appSource,
        appWiringProblems,
        'lastRun(model, outcome.previousMoves)',
        'lastRun(model, finished.moves)',
      ],
      ['记完以后马上挑下一班：结算页要等它算完才画出来', appSource, appWiringProblems, 'if (played === null) return undefined;\n    return afterPaint(() => {', 'if (played === null) return undefined;\n    return (() => {'],
      [
        '下一班的松紧照打卡以前的：写的车和开了以后赶的对不上',
        appSource,
        appWiringProblems,
        'const { pace } = openCard(played.outcome.card, params);',
        'const { pace } = played.outcome.card;',
      ],
      ['挑下一班的依赖写成空数组：只挑一次', appSource, appWiringProblems, '\n    });\n  }, [played]);', '\n    });\n  }, []);'],
      [
        '渲染时不比对结算数据：再来一班开的是上上次挑的那一班',
        appSource,
        appWiringProblems,
        'upcoming !== null && upcoming.result === result ?',
        'upcoming !== null ?',
      ],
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
      [
        '首页的上次成绩不跟着这一班换：选了难度还是上一班的',
        appSource,
        appWiringProblems,
        'unsaved.current) : null),\n    [model.page, model.world, store]',
        'unsaved.current) : null),\n    [model.page, store]',
      ],
      [
        '首页的考勤卡不跟着这一班换：回首页时还是上一班打卡以前的',
        appSource,
        appWiringProblems,
        'readHomeCard(store, unsaved.current) : null), [model.page, model.world, store]',
        'readHomeCard(store, unsaved.current) : null), [store]',
      ],
      ['首页的考勤卡不看没存进去的成绩簿', appSource, appWiringProblems, 'readHomeCard(store, unsaved.current)', 'readHomeCard(store, null)'],
      ['首页拿不到考勤卡', appSource, appWiringProblems, 'card={homeCard}', 'card={null}'],
      ['没能存下时首页还说存在这个浏览器里', appSource, appWiringProblems, 'saved={unsaved.current === null}', 'saved'],
      [
        '首页以外也读本机存储',
        appSource,
        appWiringProblems,
        "(model.page === 'home' ? readHome(store, recordKey(model), unsaved.current) : null)",
        'readHome(store, recordKey(model), unsaved.current)',
      ],
      ['首页拿不到上次成绩', appSource, appWiringProblems, 'record={homeRecord}', 'record={null}'],
      ['复制挑战的依赖漏了 outcome：练习写成第一次', appSource, appWiringProblems, '[model, result, bus, outcome, t]', '[model, result, bus, t]'],
      ['复制挑战的依赖漏了 bus：写的是上一班的车', appSource, appWiringProblems, '[model, result, bus, outcome, t]', '[model, result, outcome, t]'],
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
