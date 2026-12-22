/**
 * 语言切换的结构（"语言包结构"那一项）：注册表、记住选择的存储、切换、context 的默认值和 Provider，
 * 以及组件真的从 context 取字。在 Node 里用 react-dom/server 渲染，不需要浏览器环境；react-dom/server 不执行 effect，
 * 也不执行状态更新，所以切换这一步由 languageState 的单元测试查，开局用哪种语言由渲染查，Provider 把它们接起来的几行
 * 照源码查（第 10 条）。测试语言包、测试注册表和假存储在 tests/helpers/language.tsx。
 *
 * 1. 注册表：正式的自洽，index.html 的 lang 是默认语言包的；测试注册表自洽。
 * 2. resolveLanguage：单元和性质。
 * 3. 存储：键名钉住；读、写、往返（切换以后重新打开页面还记得）；拿不到存储、读写抛错时照样能用。
 * 4. languageState：切换写存储、调 setCurrent；不认识的编号什么也不做；写不进存储也照样切换。
 * 5. 没套 Provider：中文，不能切换。
 * 6. Provider 开局的语言：存储里记着认识的语言就用它，否则用默认；渲染不写存储。
 * 7. 用测试语言画主界面的几种情形（页头带声音开关和复制链接，上面是赶车的那一条，班次结束时动作栏带"看结算"，没选动作时
 *    上一个动作的各种结果），以及复制链接的三种状态、App、结算页（八个局面，含强制下班、截断、被拒、请勿打扰按真相算、一类都没
 *    罚过；事后看正在算和算好了各画一遍，另有一份写好的事后看，每种动作、两种打算、敲门被拒、比全知还早、房里整洁都有）、
 *    四种对手只看一边的轨迹图和结算页那一屏的 AppView，HTML 里一个中文字符都没有，测试语言的标记确实出现了。
 * 8. 赶车的几块（docs/DESIGN.md 的"成败"）：主界面那一条、慢开的门、下班回放、考勤卡、留言卡、和上一局比、结算页的新句子、
 *    声音开关，每种写法都用测试语言画一遍，一个中文字符都没有。语言包里这几节的每个叶子都至少画出来一次：以后加了字、没有画到，
 *    这里会报；真的画不出来的列在例外名单里，写明为什么。
 * 9. 测试语言包的自检。
 * 10. 入口的接线：src/main.tsx 把 App 套在 LanguageProvider 里（中间还有 SoundProvider），存储是 browserStore()（App 的属性
 *    和读网址的接线在 tests/ui-app.test.tsx 查）。LanguageProvider 的三行接线
 *    （开局读存储、切换以后换 context 的值、<html lang> 跟着语言包、渲染时不写存储）照源码查；自检把几种写错的样子
 *    写进源码试过，都会被抓到。要在真的 DOM 里查切换，得加一个 DOM 测试环境的开发依赖，现在没加。
 */

import fc from 'fast-check';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import indexHtml from '../index.html?raw';
import mainSource from '../src/main.tsx?raw';
import providerSource from '../src/ui/LanguageProvider.tsx?raw';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_REGISTRY,
  LANGUAGES,
  NOTE_IDS,
  PACKS,
  packOf,
  resolveLanguage,
  useLanguage,
  useText,
  type LanguageRegistry,
  type LanguageState,
  type UiText,
} from '../src/content';
import { zhUi } from '../src/content/zh/ui';
import { App, AppView } from '../src/App';
import { initial, observe, type Action, type Params, type State, type World } from '../src/engine';
import { ActionBar } from '../src/ui/ActionBar';
import { busResult, type BusBar as Bar, type BusResult } from '../src/ui/bus';
import { BusBar, type BusBarProps } from '../src/ui/BusBar';
import { CardBlock } from '../src/ui/CardBlock';
import { CopyLinkView, type CopyStatus } from '../src/ui/CopyLink';
import { doorOf, revealAt } from '../src/ui/door';
import { DoorReveal } from '../src/ui/DoorReveal';
import { floorGeometry } from '../src/ui/floorGeometry';
import { chooseLanguage, LANGUAGE_KEY, languageState, loadLanguage, setDocumentLanguage } from '../src/ui/language';
import { LanguageProvider } from '../src/ui/LanguageProvider';
import { NoteBlock } from '../src/ui/NoteBlock';
import { RaceStage } from '../src/ui/RaceStage';
import { EMPTY_BOOK, RECORDS_KEY, serializeBook, type PlayOutcome, type ShiftRecord } from '../src/ui/records';
import { raceOf, type Race, type ReplayLine } from '../src/ui/replay';
import { RIVALS, type Rival } from '../src/ui/route';
import { RouteMap } from '../src/ui/RouteMap';
import {
  hindsight,
  settle,
  type Hindsight,
  type KeyMoment,
  type PromptFact,
  type ScoredSettlement,
  type Settlement,
} from '../src/ui/settlement';
import { SettlementScreen, type SettlementScreenProps } from '../src/ui/SettlementScreen';
import { ShiftScreen } from '../src/ui/ShiftScreen';
import { shiftReducer, startShift } from '../src/ui/shift';
import type { Earliest } from '../src/ui/slack';
import { SOUND_KEY } from '../src/ui/sound';
import { SoundProvider, SoundSwitch } from '../src/ui/SoundProvider';
import { browserStore, readItem, tryReadItem, writeItem, type KeyValueStore } from '../src/ui/storage';
import { quietWorld } from './helpers/bus';
import { card, noteOf, punch } from './helpers/cards';
import { act, errorOf, play, waitUntil } from './helpers/drive';
import {
  brokenStore,
  inTestLanguage,
  memoryStore,
  storeWith,
  TEST_PACK,
  TEST_REGISTRY,
  TEST_UI,
} from './helpers/language';
import { deepFreeze } from './helpers/play';
import { cardOf } from './helpers/race';
import {
  behindGame,
  cleanGame,
  cutGame,
  dndGame,
  endingMessages,
  evenGame,
  forcedGame,
  leadGame,
  refusedGame,
  scoredSettle,
  type Game,
} from './helpers/settlement';
import { chineseIn, stripComments } from './helpers/source';
import { controlledWorld, departure, dnd, HAND_PARAMS, stayover } from './helpers/world';

/** 存储现在记着的全部内容。 */
function contentsOf(store: ReturnType<typeof memoryStore>): Record<string, string> {
  return Object.fromEntries(store.items);
}

describe('注册表', () => {
  it('正式的注册表：编号不重复，每种语言正好一个语言包，默认语言在里面；LANGUAGE_REGISTRY 就是这三样', () => {
    expect(new Set(LANGUAGES).size).toBe(LANGUAGES.length);
    expect(Object.keys(PACKS).sort()).toEqual([...LANGUAGES].sort());
    expect(LANGUAGES).toContain(DEFAULT_LANGUAGE);
    expect(LANGUAGE_REGISTRY.order).toBe(LANGUAGES);
    expect(LANGUAGE_REGISTRY.packs).toBe(PACKS);
    expect(LANGUAGE_REGISTRY.fallback).toBe(DEFAULT_LANGUAGE);
  });

  it('每个语言包的 htmlLang 都不为空，两两不同；中文的语言包就是中文的表', () => {
    const tags = LANGUAGES.map((language) => PACKS[language].htmlLang);
    for (const tag of tags) expect(tag.length).toBeGreaterThan(0);
    expect(new Set(tags).size).toBe(tags.length);
    expect(PACKS.zh).toEqual({ htmlLang: 'zh-CN', ui: zhUi });
  });

  it('index.html 的 <html lang> 是默认语言包的 htmlLang：Provider 改它之前的样子也对', () => {
    const lang = /<html\b[^>]*\blang="([^"]*)"/.exec(indexHtml)?.[1];
    expect(lang).toBe(PACKS[DEFAULT_LANGUAGE].htmlLang);
  });

  it('测试注册表自洽：order 里每个编号正好有一个语言包，fallback 在 order 里，测试语言的 htmlLang 和正式的都不同', () => {
    expect(Object.keys(TEST_REGISTRY.packs).sort()).toEqual([...TEST_REGISTRY.order].sort());
    expect(TEST_REGISTRY.order).toContain(TEST_REGISTRY.fallback);
    expect(TEST_REGISTRY.packs.test).toBe(TEST_PACK);
    expect(LANGUAGES.map((language) => PACKS[language].htmlLang)).not.toContain(TEST_PACK.htmlLang);
  });

  it('packOf：注册表里的编号给它的语言包；没有的编号抛错，原型链上的名字（toString）也算没有', () => {
    expect(packOf(TEST_REGISTRY, 'test')).toBe(TEST_PACK);
    expect(packOf(LANGUAGE_REGISTRY, 'zh')).toBe(PACKS.zh);
    expect(errorOf(() => packOf(LANGUAGE_REGISTRY, 'test'))).toContain('test');
    expect(errorOf(() => packOf(LANGUAGE_REGISTRY, 'toString'))).toContain('toString');
  });
});

describe('resolveLanguage', () => {
  it('order 里的字符串原样返回；别的值（null、undefined、空串、不认识的、大小写不同、数、对象、原型链上的名字）都给 fallback', () => {
    expect(resolveLanguage(LANGUAGE_REGISTRY, 'zh')).toBe('zh');
    const others: readonly unknown[] = [null, undefined, '', 'en', 'ZH', 'test', 42, { language: 'zh' }, ['zh'], 'toString'];
    for (const value of others) expect(resolveLanguage(LANGUAGE_REGISTRY, value), JSON.stringify(value)).toBe('zh');
    expect(resolveLanguage(TEST_REGISTRY, 'test')).toBe('test');
    expect(resolveLanguage(TEST_REGISTRY, 'zh')).toBe('zh');
    expect(resolveLanguage(TEST_REGISTRY, 'en')).toBe('zh');
  });

  it('性质：结果一定在 order 里；输入是 order 里的字符串时结果就是输入，否则是 fallback', () => {
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.constantFrom(...TEST_REGISTRY.order)), (value) => {
        const result = resolveLanguage(TEST_REGISTRY, value);
        expect(TEST_REGISTRY.order).toContain(result);
        const known = typeof value === 'string' && TEST_REGISTRY.order.includes(value);
        expect(result).toBe(known ? value : TEST_REGISTRY.fallback);
      }),
    );
  });
});

describe('记住选择的存储', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('键名钉住：改名会让玩家记住的选择失效', () => {
    expect(LANGUAGE_KEY).toBe('housekeeping-rush.language');
  });

  it('loadLanguage：存的是认识的语言就用它；没有存储、没存、存了不认识的值或空串、读的时候抛错，都给默认；不改存储', () => {
    expect(loadLanguage(TEST_REGISTRY, null)).toBe('zh');
    expect(loadLanguage(TEST_REGISTRY, memoryStore())).toBe('zh');
    expect(loadLanguage(TEST_REGISTRY, brokenStore)).toBe('zh');
    const cases: readonly (readonly [string, string])[] = [
      ['test', 'test'],
      ['zh', 'zh'],
      ['en', 'zh'],
      ['', 'zh'],
      ['TEST', 'zh'],
    ];
    for (const [stored, expected] of cases) {
      const store = storeWith(stored);
      expect(loadLanguage(TEST_REGISTRY, store), stored).toBe(expected);
      expect(contentsOf(store)).toEqual({ [LANGUAGE_KEY]: stored });
    }
    // 正式的注册表不认识测试语言。
    expect(loadLanguage(LANGUAGE_REGISTRY, storeWith('test'))).toBe('zh');
  });

  it('chooseLanguage：认识的编号写进存储并返回它；不认识的返回 null，存储不变；写不进存储、没有存储也照样返回编号', () => {
    const store = memoryStore();
    expect(chooseLanguage(TEST_REGISTRY, store, 'test')).toBe('test');
    expect(contentsOf(store)).toEqual({ [LANGUAGE_KEY]: 'test' });
    expect(chooseLanguage(TEST_REGISTRY, store, 'en')).toBeNull();
    expect(chooseLanguage(LANGUAGE_REGISTRY, store, 'test')).toBeNull();
    expect(contentsOf(store)).toEqual({ [LANGUAGE_KEY]: 'test' });
    expect(chooseLanguage(TEST_REGISTRY, store, 'zh')).toBe('zh');
    expect(contentsOf(store)).toEqual({ [LANGUAGE_KEY]: 'zh' });
    expect(chooseLanguage(TEST_REGISTRY, brokenStore, 'test')).toBe('test');
    expect(chooseLanguage(TEST_REGISTRY, null, 'test')).toBe('test');
  });

  it('性质：往返：切换到任意一种语言以后，用同一个存储重新开局，读回同一种（相当于切换以后重新打开页面）', () => {
    const beforeArb = fc.option(fc.constantFrom(...TEST_REGISTRY.order, 'en', ''), { nil: null });
    fc.assert(
      fc.property(fc.constantFrom(...TEST_REGISTRY.order), beforeArb, (next, before) => {
        const store = before === null ? memoryStore() : storeWith(before);
        expect(chooseLanguage(TEST_REGISTRY, store, next)).toBe(next);
        expect(loadLanguage(TEST_REGISTRY, store)).toBe(next);
      }),
    );
  });

  it('readItem、writeItem：有存储时照常读写；没有存储、读写抛错时读给 null、写给 false，不抛错', () => {
    const store = memoryStore();
    expect(writeItem(store, 'k', 'v')).toBe(true);
    expect(readItem(store, 'k')).toBe('v');
    expect(readItem(store, 'missing')).toBeNull();
    expect(readItem(null, 'k')).toBeNull();
    expect(writeItem(null, 'k', 'v')).toBe(false);
    expect(readItem(brokenStore, 'k')).toBeNull();
    expect(writeItem(brokenStore, 'k', 'v')).toBe(false);
  });

  it('tryReadItem：分得清没有和读不出：没有这个键给 null，没有存储、读的时候抛错给 undefined；读得出照常给值', () => {
    const store = memoryStore({ k: 'v' });
    expect(tryReadItem(store, 'k')).toBe('v');
    expect(tryReadItem(store, 'missing')).toBeNull();
    expect(tryReadItem(null, 'k')).toBeUndefined();
    expect(tryReadItem(brokenStore, 'k')).toBeUndefined();
  });

  it('browserStore：Node 里不抛错；全局的 localStorage 没有方法时给 null，有方法时给它本身，一访问就抛错时给 null', () => {
    const found = browserStore();
    if (found !== null) {
      expect(typeof found.getItem).toBe('function');
      expect(typeof found.setItem).toBe('function');
    }
    vi.stubGlobal('localStorage', {});
    expect(browserStore()).toBeNull();
    vi.stubGlobal('localStorage', { getItem: () => null });
    expect(browserStore()).toBeNull();
    const store: KeyValueStore = memoryStore();
    vi.stubGlobal('localStorage', store);
    expect(browserStore()).toBe(store);
    vi.unstubAllGlobals();

    // lib.dom 把 localStorage 声明成必有的全局，不能直接 delete；用完把原来的样子放回去。
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      get() {
        throw new Error('测试：禁用了存储');
      },
      configurable: true,
    });
    try {
      expect(browserStore()).toBeNull();
    } finally {
      if (original === undefined) Reflect.deleteProperty(globalThis, 'localStorage');
      else Object.defineProperty(globalThis, 'localStorage', original);
    }
  });

  it('setDocumentLanguage：<html lang> 跟着当前语言包', () => {
    const root = { lang: '' };
    setDocumentLanguage(root, TEST_PACK);
    expect(root.lang).toBe('x-test');
    setDocumentLanguage(root, PACKS.zh);
    expect(root.lang).toBe('zh-CN');
  });
});

/** 记下每次调用的假 setCurrent。 */
function recorder(): { readonly calls: string[]; readonly setCurrent: (language: string) => void } {
  const calls: string[] = [];
  return {
    calls,
    setCurrent: (language) => {
      calls.push(language);
    },
  };
}

describe('languageState：切换这一步', () => {
  it('language 就是传入的值，languages 是注册表的 order，pack 是 packOf 给的同一个对象', () => {
    for (const language of TEST_REGISTRY.order) {
      const state = languageState(TEST_REGISTRY, memoryStore(), language, () => undefined);
      expect(state.language).toBe(language);
      expect(state.languages).toEqual(['zh', 'test']);
      expect(state.pack).toBe(packOf(TEST_REGISTRY, language));
    }
    expect(languageState(TEST_REGISTRY, null, 'test', () => undefined).pack.ui).toBe(TEST_UI);
  });

  it('setLanguage 认识的编号：setCurrent 收到一次，存储记下它', () => {
    const store = memoryStore();
    const { calls, setCurrent } = recorder();
    languageState(TEST_REGISTRY, store, 'zh', setCurrent).setLanguage('test');
    expect(calls).toEqual(['test']);
    expect(contentsOf(store)).toEqual({ [LANGUAGE_KEY]: 'test' });
  });

  it('setLanguage 不认识的编号：不调 setCurrent，存储不变', () => {
    const store = storeWith('zh');
    const { calls, setCurrent } = recorder();
    const state = languageState(TEST_REGISTRY, store, 'zh', setCurrent);
    state.setLanguage('en');
    state.setLanguage('toString');
    expect(calls).toEqual([]);
    expect(contentsOf(store)).toEqual({ [LANGUAGE_KEY]: 'zh' });
  });

  it('存储写不进、或者没有存储：照样调 setCurrent，不抛错', () => {
    for (const store of [brokenStore, null]) {
      const { calls, setCurrent } = recorder();
      expect(() => languageState(TEST_REGISTRY, store, 'zh', setCurrent).setLanguage('test')).not.toThrow();
      expect(calls).toEqual(['test']);
    }
  });

  it('当前语言不在注册表里时抛错：注册表写错了', () => {
    expect(errorOf(() => languageState(LANGUAGE_REGISTRY, null, 'test', () => undefined))).toContain('test');
  });
});

/** 探针在渲染时看到的 useText() 和 useLanguage()。 */
interface Seen {
  readonly text: UiText;
  readonly language: LanguageState;
}

/** 渲染一个探针，wrap 给它套上外层（例如 Provider），返回它看到的东西。 */
function probe(wrap: (child: ReactElement) => ReactElement = (child) => child): Seen {
  const seen: Seen[] = [];
  function Probe() {
    seen.push({ text: useText(), language: useLanguage() });
    return null;
  }
  renderToStaticMarkup(wrap(<Probe />));
  const first = seen[0];
  if (first === undefined) throw new Error('探针没有渲染');
  return first;
}

/** 用 registry 和 store 的 Provider 套上 child；store 为 undefined 时不传（Provider 的默认是不记）。 */
function provided(registry: LanguageRegistry, store?: KeyValueStore | null): (child: ReactElement) => ReactElement {
  return (child) =>
    store === undefined ? (
      <LanguageProvider registry={registry}>{child}</LanguageProvider>
    ) : (
      <LanguageProvider registry={registry} store={store}>
        {child}
      </LanguageProvider>
    );
}

describe('context 的默认值', () => {
  it('没套 Provider：useText 就是中文的表，只有默认语言，setLanguage 不抛错', () => {
    const { text, language } = probe();
    expect(text).toBe(zhUi);
    expect(language.language).toBe(DEFAULT_LANGUAGE);
    expect(language.languages).toEqual(['zh']);
    expect(language.pack).toBe(PACKS.zh);
    expect(() => language.setLanguage('test')).not.toThrow();
  });
});

describe('Provider 开局的语言', () => {
  it('测试注册表，存储里记着 test：开局就是测试语言，渲染不写存储', () => {
    const store = storeWith('test');
    const { text, language } = probe(provided(TEST_REGISTRY, store));
    expect(text).toBe(TEST_UI);
    expect(language.language).toBe('test');
    expect(language.languages).toEqual(['zh', 'test']);
    expect(contentsOf(store)).toEqual({ [LANGUAGE_KEY]: 'test' });
  });

  it('存储里记着中文、记着不认识的语言、没记：开局都是中文；渲染不写存储', () => {
    const stores: readonly (readonly [string, ReturnType<typeof memoryStore>])[] = [
      ['中文', storeWith('zh')],
      ['不认识的语言', storeWith('en')],
      ['没记', memoryStore()],
    ];
    for (const [label, store] of stores) {
      const before = contentsOf(store);
      const { text, language } = probe(provided(TEST_REGISTRY, store));
      expect(text, label).toBe(zhUi);
      expect(language.language, label).toBe('zh');
      expect(contentsOf(store), label).toEqual(before);
    }
  });

  it('读的时候抛错、存储是 null、不给存储：开局都是中文，不抛错', () => {
    const stores: readonly (readonly [string, KeyValueStore | null | undefined])[] = [
      ['读的时候抛错', brokenStore],
      ['存储是 null', null],
      ['不给存储', undefined],
    ];
    for (const [label, store] of stores) {
      const { text, language } = probe(provided(TEST_REGISTRY, store));
      expect(text, label).toBe(zhUi);
      expect(language.language, label).toBe('zh');
    }
  });

  it('正式的注册表不认识测试语言：存储里记着 test 也是中文', () => {
    const { text, language } = probe(provided(LANGUAGE_REGISTRY, storeWith('test')));
    expect(text).toBe(zhUi);
    expect(language.languages).toEqual(['zh']);
  });
});

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;
/** 不做任何事的复制回调。 */
const copyNothing = (): Promise<boolean> => Promise.resolve(false);

/** 今天要赶的车：16:00。 */
const BUS = 450;

/** 用测试语言画 element。 */
function draw(element: ReactElement): string {
  return renderToStaticMarkup(inTestLanguage(element));
}

/**
 * 用测试语言画 world 这一刻的主界面（和 App 一样带复制链接和看结算），selected 是正在预览的动作，before 是上一步以前的状态，
 * 不给就和刚打开页面一样，不写刚才变了多少。
 */
function testScreen(world: World, state: State, selected: Action | null = null, before: State | null = null): string {
  return draw(
    <ShiftScreen
      view={deepFreeze(observe(world, state))}
      before={before === null ? null : deepFreeze(observe(world, before))}
      params={world.params}
      selected={selected}
      line={BUS}
      onSelect={ignore}
      onCancel={ignore}
      onConfirm={ignore}
      onCopyLink={copyNothing}
      onSettlement={ignore}
    />,
  );
}

describe('组件从 context 取字：用测试语言画主界面，一个中文字符都没有', () => {
  const world = controlledWorld({
    1201: departure(),
    1202: departure({ vipDeadline: 270 }),
    // 游客在的话 08:45 到 11:00 出门，这一位 10:10。
    1203: stayover({ clue: 'tourist', availableFrom: 100 }),
    1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
  });
  const { breakEarliest, breakLatest, hardStop } = world.params.shift;
  const start = initial(world);
  const opened = play(world, start, act.service(1207));
  const refused = play(world, opened, act.service(1203));
  const late = waitUntil(world, play(world, waitUntil(world, start, breakEarliest), act.break()), hardStop);
  const cases: readonly (readonly [string, State, Action | null])[] = [
    ['开工', start, null],
    ['预览合法的打扫', start, act.service(1207)],
    ['预览不合法的打扫', start, act.service(1201)],
    ['预览还不知道摘牌的请勿打扰房', start, act.service(1205)],
    ['预览等待', start, act.wait(3)],
    ['开过门的房间，不预览', opened, null],
    ['敲门被拒以后', refused, null],
    ['打完电话以后', play(world, start, act.call()), null],
    ['预览休息', waitUntil(world, start, breakEarliest), act.break()],
    ['预览打扫，14:30 前结束不了', waitUntil(world, start, breakLatest - 3), act.service(1207)],
    ['14:30 起只能休息', waitUntil(world, start, breakLatest), null],
    ['17:00 以后', late, null],
    ['17:00 以后预览还车', late, act.finish()],
    ['班次结束', play(world, late, act.finish()), null],
  ];

  it.each(cases)('%s', (_label, state, selected) => {
    expect(chineseIn(testScreen(world, state, selected))).toEqual([]);
  });

  it('测试语言的标记确实画出来了：游戏名、目标和计分、赶车的那一条、时间轴的说明、声音开关、复制链接、任务单的摘牌时段、上一个动作的三种结果、预览里的新句子和挂牌的原因、房间描述、提示文字里的描述，免得空过', () => {
    const html = cases.map(([, state, selected]) => testScreen(world, state, selected)).join('\n');
    const markers = [
      '[title]',
      '[tier.standard]',
      `<p class="shift-goal">[goal 16:00 ${world.params.penalties.vipLate} ${world.params.penalties.rushLate} ${world.params.penalties.unfinished}]</p>`,
      '<section class="bus-bar" aria-label="[bus.bar.label]">',
      '>[timeline.now]<',
      // 去 1207：4 到门口，灾难的续住房 24 分钟，28 是 08:58。
      '>[timeline.previewTo 08:58]<',
      '[bus.bar.spare.before]',
      '[bus.bar.short.before]',
      '<p class="bb-odds">[bus.bar.lost 16:00 ',
      // 班次结束以后只写今天要赶哪班。
      '<p class="bb-odds">[bus.line 16:00]</p>',
      '>[timeline.breakWindow]<',
      '>[timeline.breakLatest]<',
      '>[timeline.hardStop]<',
      '[timeline.busTitle 16:00 false]',
      '[timeline.busTitle 16:00 true]',
      '[timeline.earliest ',
      '>[sound.off]</button>',
      '[link.copy]',
      '[preview.opened 1207 [descriptions.',
      '<p class="ab-result" data-result="refused">[preview.refused 1203 10:15]</p>',
      '<p class="ab-result" data-result="called">[preview.called 1201,1202 ]</p>',
      '[preview.breakRule]',
      '[preview.breakNextSure 14:30]',
      '[preview.finishHung ',
      '[taskSheet.summary',
      '<td colSpan="5" class="ts-lift">[taskSheet.liftWindow 11:00 14:00]</td>',
      '[illegal.dndNotLifted 1205]',
      '[illegal.',
      '<button type="button" class="ab-settle">[settlement.open]</button>',
    ];
    for (const marker of markers) {
      expect(html, marker).toContain(marker);
    }
    expect(testScreen(world, opened)).toContain(
      '<span class="ts-desc">[descriptions.stayover.business.normal.1.text]</span>',
    );
  });

  it('上一步以前的样子也给它：写刚才余量变了多少，也没有中文；不给就不写', () => {
    const html = testScreen(world, refused, null, opened);
    expect(chineseIn(html)).toEqual([]);
    expect(html).toContain('title="[bus.bar.changeTitle ');
    expect(html).toContain('[bus.bar.change]');
    expect(testScreen(world, refused)).not.toContain('[bus.bar.change');
  });
});

describe('补完货、休息完、在门口看到摘牌这几句结果也从 context 取字', () => {
  // 1205（门位 3）在 150 摘牌，1207 有描述；没写到的房间整班不摘牌。
  const world = controlledWorld({
    1205: dnd({ dndLiftsAt: 150 }),
    1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
  });
  const start = initial(world);
  // 开工去 1207，19 做完，车里剩 7 份；走回服务间 4 分钟，补货 5 分钟，28（08:58）补完。
  const restocked = play(world, start, act.service(1207), act.restock());
  // 10:30 在服务间休息，11:00 休息完；接着去 1207，153 经过门位 3 看到 1205 摘牌了，169 做完。
  const rested = play(world, waitUntil(world, start, world.params.shift.breakEarliest), act.break());
  const noticed = play(world, rested, act.service(1207));
  const cases: readonly (readonly [string, State, string])[] = [
    ['补完货以后', restocked, '<p class="ab-result" data-result="restocked">[preview.restocked 08:58 8]</p>'],
    ['休息完以后', rested, '<p class="ab-result" data-result="rested">[preview.rested 11:00]</p>'],
    [
      '开门看到、又在门口看到摘牌以后',
      noticed,
      '<p class="ab-result" data-result="opened">[preview.opened 1207 [descriptions.stayover.business.normal.1.text]]</p>' +
        '<p class="ab-result" data-result="noticed">[preview.noticed 1205]</p>',
    ],
  ];

  it.each(cases)('%s：一个中文字符都没有，结果是测试语言的标记', (_label, state, marker) => {
    const html = testScreen(world, state);
    expect(chineseIn(html)).toEqual([]);
    expect(html).toContain(marker);
  });
});

/** 练习的一次：和以前最好的一次比早了，没存进去；考勤卡一比一，不打卡，也没有留言卡。 */
const PRACTICE: PlayOutcome = {
  play: 3,
  result: { kind: 'scored', finish: 455, lead: 12, regret: 30, violation: false },
  first: { kind: 'scored', finish: 480, lead: 0, regret: 50, violation: false },
  previousBest: { finish: 461, lead: 6, regret: 36, play: 2 },
  previousMoves: null,
  stale: false,
  saved: false,
  card: card('ox'),
  note: null,
};

/** 结算页的属性里每个用例会换的几样。 */
type Shown = Partial<Pick<SettlementScreenProps, 'bus' | 'last' | 'hindsight' | 'record' | 'next' | 'fresh'>>;

/**
 * 用测试语言画结算页。默认从主界面回来看（不放回放），要赶 16:00 的车，事后看还没算好，没有上一局，下一班还没挑好，记下的是
 * 练习的那一次；要换的写在 shown 里。
 */
function screenIn(settlement: Settlement, params: Params, shown: Shown = {}): string {
  return draw(
    <SettlementScreen
      settlement={settlement}
      params={params}
      bus={busResult(settlement, BUS, params)}
      last={null}
      hindsight={null}
      record={PRACTICE}
      next={null}
      fresh={false}
      onBack={ignore}
      onReplay={ignore}
      onNewShift={ignore}
      onHome={ignore}
      onCopyLink={copyNothing}
      onCopyChallenge={copyNothing}
      {...shown}
    />,
  );
}

describe('结算页也从 context 取字：用测试语言画结算页和轨迹图，一个中文字符都没有', () => {
  const games: readonly (readonly [string, Game])[] = [
    ['你比新手早', leadGame()],
    ['和新手一样', evenGame()],
    ['比新手晚', behindGame()],
    ['强制下班（ODD_PARAMS）', forcedGame()],
    ['做到 17:00 停下', cutGame()],
    ['敲门被拒', refusedGame()],
    ['请勿打扰按真相算', dndGame()],
    ['一类都没罚过', cleanGame()],
  ];

  /** 用测试语言画一个局面的结算页：事后看还没算好、算好了各一份。 */
  function settlementPages(game: Game): readonly [string, string] {
    const settlement = scoredSettle(game.world, game.state);
    const { params } = game.world;
    return [screenIn(settlement, params), screenIn(settlement, params, { hindsight: hindsight(game.world, game.state) })];
  }

  /** 待回应的事件：1207 的贵重失物（选项照 rules.ts 的 eventPrompt）。 */
  const LOST: PromptFact = {
    event: 'lostProperty',
    room: 1207,
    valuable: true,
    choices: [
      { option: 'register', choice: 'proper' },
      { option: 'ignore', choice: 'violation' },
    ],
  };
  /** 待回应的事件：做完 1207 出门时自称客人的人。 */
  const IMPOSTOR: PromptFact = {
    event: 'impostor',
    room: 1207,
    valuable: false,
    choices: [
      { option: 'refuse', choice: 'proper' },
      { option: 'open', choice: 'fails' },
    ],
  };

  /**
   * 写好的事后看：每种动作（打扫的七种结果、补货、电话、休息、等待、收工、回应事件的四种）、几种打算（含回应事件的两种），
   * 加上白跑（敲门被拒、听到淋浴声）。
   */
  function everyStep(): Hindsight {
    const step = (at: number, action: KeyMoment['action'], outcome: KeyMoment['outcome'], adviceAt: number): KeyMoment => ({
      at,
      until: at + 5,
      action,
      outcome,
      prompt: null,
      loss: 3,
      advice: { action: { type: 'service', room: 1305 }, at: adviceAt, next: 1305 },
    });
    const room = { type: 'service', room: 1201 } as const;
    const called = { type: 'called', newlyDeparted: [], newlyLifted: [] } as const;
    const respond = (at: number, option: string, prompt: PromptFact): KeyMoment => ({
      ...step(at, { type: 'respond', option }, { type: 'responded', event: prompt.event === 'impostor' ? 'impostor' : 'lostProperty:1207', option }, at),
      prompt,
    });
    return {
      moments: [
        step(10, room, { type: 'cleaned', room: 1201, minutes: 15 }, 10),
        step(20, room, { type: 'interrupted', room: 1201, workDone: 9, reason: 'hardStop' }, 25),
        step(30, room, { type: 'knockRefused', room: 1201, comeBackAt: 60 }, 30),
        step(32, room, { type: 'interrupted', room: 1201, workDone: 4, reason: 'guestReturns' }, 32),
        step(34, room, { type: 'turnedBack', room: 1201, reason: 'showerNoise' }, 34),
        step(36, room, { type: 'turnedBack', room: 1201, reason: 'linenShort' }, 36),
        step(38, room, { type: 'turnedBack', room: 1201, reason: 'hardStop' }, 38),
        step(40, { type: 'restock' }, { type: 'restocked' }, 40),
        step(50, { type: 'call' }, called, 40),
        step(60, { type: 'break' }, { type: 'breakTaken' }, 60),
        step(70, { type: 'wait', minutes: 5 }, { type: 'waited', minutes: 5 }, 70),
        step(80, { type: 'finish' }, { type: 'finished' }, 80),
        respond(90, 'register', LOST),
        respond(92, 'ignore', LOST),
        respond(94, 'refuse', IMPOSTOR),
        respond(96, 'open', IMPOSTOR),
        { ...step(100, { type: 'call' }, called, 100), advice: { action: { type: 'restock' }, at: 100, next: 1301 } },
        { ...step(110, { type: 'call' }, called, 110), advice: { action: { type: 'call' }, at: 110, next: null } },
        { ...step(120, { type: 'call' }, called, 120), advice: { action: { type: 'break' }, at: 120, next: 1203 } },
        { ...step(130, { type: 'call' }, called, 130), advice: { action: { type: 'finish' }, at: 130, next: null } },
        { ...respond(140, 'ignore', LOST), advice: { action: { type: 'respond', option: 'register' }, at: 140, next: 1205 } },
        { ...respond(150, 'open', IMPOSTOR), advice: { action: { type: 'respond', option: 'refuse' }, at: 150, next: null } },
      ],
      refusals: [
        { at: 5, room: 1203, cause: 'knockRefused', loss: 2 },
        { at: 15, room: 1207, cause: 'showerNoise', loss: 0 },
      ],
    };
  }

  it.each(games)('%s：事后看正在算、算好了都没有中文', (_label, game) => {
    for (const html of settlementPages(game)) expect(chineseIn(html)).toEqual([]);
  });

  it('写好的事后看（每种动作、几种打算、白跑）、比全知还早、房里比估的整洁：没有中文，每种的标记都在', () => {
    const game = leadGame();
    const settlement = scoredSettle(game.world, game.state);
    const html = screenIn({ ...settlement, regret: -3, mess: { rooms: 2, actual: 40, expected: 49.6 } }, game.world.params, {
      hindsight: everyStep(),
    });
    expect(chineseIn(html)).toEqual([]);
    const markers = [
      '[settlement.regretAhead 3]',
      '[settlement.hindsightIntro]',
      '[settlement.did.cleaned 1201]',
      '[settlement.did.interrupted 1201 17:00]',
      '[settlement.did.knocked 1201]',
      '[settlement.did.restock]',
      '[settlement.did.call]',
      '[settlement.did.break]',
      '[settlement.did.wait 09:45]',
      '[settlement.did.finish]',
      '[settlement.did.guestBack 1201]',
      '[settlement.did.shower 1201]',
      '[settlement.did.linenShort 1201]',
      '[settlement.did.tooLate 1201 17:00]',
      '[settlement.did.lostRegister 1207 true]',
      '[settlement.did.lostIgnore 1207]',
      '[settlement.did.impostorRefuse 1207]',
      '[settlement.did.impostorOpen 1207]',
      '[settlement.adviceNow [settlement.would.service 1305] null]',
      '[settlement.adviceLater 08:55 [settlement.would.service 1305] null]',
      '[settlement.adviceNow [settlement.would.restock] 1301]',
      '[settlement.adviceNow [settlement.would.call] null]',
      '[settlement.adviceNow [settlement.would.break] 1203]',
      '[settlement.adviceNow [settlement.would.finish] null]',
      '[settlement.adviceNow [settlement.would.lostRegister true] 1205]',
      '[settlement.adviceNow [settlement.would.impostorRefuse] null]',
      '[settlement.moment 08:40 [settlement.did.cleaned 1201] 3]',
      '[settlement.refusals [settlement.refusal 08:35 1203 2],[settlement.showerTrip 08:45 1207 0] true]',
      '[settlement.tidier 10]',
    ];
    for (const marker of markers) expect(html, marker).toContain(marker);
  });

  it('你的记录：练习的几句、第一次、存下了，都没有中文，标记都在；复制挑战的按钮也是', () => {
    const game = leadGame();
    const settlement = scoredSettle(game.world, game.state);
    const { params } = game.world;
    const practice = screenIn(settlement, params);
    expect(chineseIn(practice)).toEqual([]);
    for (const marker of [
      '<h2>[records.title]</h2>',
      '<p>[records.practice 3 [records.playScored 16:30]]</p>',
      '<p>[records.newBest 16:11 2 6]</p>',
      '<p class="st-record-note">[records.notSaved]</p>',
      'data-copy="challenge">[challenge.copy]</button>',
      'data-copy="link">[link.copy]</button>',
    ]) {
      expect(practice, marker).toContain(marker);
    }
    const first: PlayOutcome = { ...PRACTICE, play: 1, first: PRACTICE.result, previousBest: null, stale: false, saved: true };
    const firstPage = screenIn(settlement, params, { record: first });
    expect(chineseIn(firstPage)).toEqual([]);
    expect(firstPage).toContain('<p>[records.firstPlay]</p><p class="st-record-note">[records.local]</p>');
    const stalePage = screenIn(settlement, params, { record: { ...first, stale: true } });
    expect(chineseIn(stalePage)).toEqual([]);
    expect(stalePage).toContain('<p>[records.staleFirst]</p><p class="st-record-note">[records.local]</p>');
    expect(screenIn(settlement, params, { record: null })).not.toContain('[records.title]');
  });

  it('事后看算的时候抛了错：没有中文，写没算出来的标记，不再写正在算', () => {
    const game = leadGame();
    const html = screenIn(settle(game.world, game.state), game.world.params, { hindsight: 'failed' });
    expect(chineseIn(html)).toEqual([]);
    expect(html).toContain('[settlement.hindsightFailed]');
    expect(html).not.toContain('[settlement.pending]');
  });

  it('四种对手只看你、只看对手的轨迹图', () => {
    const game = refusedGame();
    const settlement = settle(game.world, game.state);
    for (const rival of RIVALS) {
      // 上一局的你没有另外的走法，拿你这一局的代替：这里只看写的是谁。
      const logs = { you: settlement.you.log, rival: rival === 'last' ? settlement.you.log : settlement[rival].log };
      for (const [shown, side] of [
        ['you', 'you'],
        ['rival', rival],
      ] as const) {
        const html = draw(<RouteMap logs={logs} params={game.world.params} shown={shown} rival={rival} stamp="violation" />);
        const label = `${rival} ${shown}`;
        expect(chineseIn(html), label).toEqual([]);
        expect(html, label).toContain(`[settlement.line [settlement.${side}]]`);
        expect(html, label).toContain(shown === 'you' ? '[settlement.routeLabel.you]' : `[settlement.routeLabel.rival [settlement.${rival}]]`);
        // 章说的是你这一班：只看你时盖，只看对手时不盖。
        if (shown === 'you') expect(html, label).toContain('[settlement.stamp.violation]');
        else expect(html, label).not.toContain('[settlement.stamp.');
      }
    }
  });

  it('结算页那一屏的 AppView（经 reducer 做完一班）', () => {
    const start = startShift('小样 1', 'tight');
    const model = endingMessages(start.world.params).reduce(shiftReducer, start);
    expect(model.page).toBe('settlement');
    const html = renderToStaticMarkup(inTestLanguage(<AppView model={model} dispatch={ignore} />));
    expect(chineseIn(html)).toEqual([]);
    expect(html).toContain('[settlement.title]');
  });

  it('测试语言的标记确实画出来了：页头、章、结论下面几句、成绩表、罚时的格子、强制下班、表下的说明、三个对手是谁、事后看、按钮、两排切换、图例和记号的提示文字', () => {
    const html = games.flatMap(([, game]) => settlementPages(game)).join(' ');
    const markers = [
      '[title]',
      '[settlement.title]',
      '>[sound.off]</button>',
      '[settlement.back]',
      '<span class="st-stamp">[bus.stamp.caught]</span>',
      '<span class="st-stamp">[bus.stamp.missed]</span>',
      '[bus.line 16:00][bus.veteran ',
      '[settlement.penalised ',
      '[settlement.rating [settlement.stars.',
      '[settlement.accounts [settlement.regret',
      '[settlement.formula]',
      '[settlement.rivalsTitle]',
      '[settlement.veteranAbout]',
      '[settlement.noviceAbout]',
      '[settlement.oracleAbout]',
      '[settlement.tableLabel]',
      '[settlement.you]',
      '[settlement.veteran]',
      '[settlement.novice]',
      '[settlement.oracle]',
      '[settlement.hindsightTitle]',
      '[settlement.pending]',
      '[settlement.hindsightIntro]',
      '[settlement.moment ',
      '[settlement.did.wait ',
      '[settlement.did.interrupted ',
      '[settlement.adviceNow [settlement.would.',
      '[settlement.adviceLater ',
      '[settlement.refusals [settlement.refusal ',
      '[settlement.nothingToBlame]',
      '[settlement.messier ',
      '[settlement.messAsUsual]',
      '[settlement.rivalLabel]',
      '[settlement.returned]',
      '[settlement.forced 16:30]',
      '[settlement.penaltyKind.vipLate]',
      '[settlement.penaltyKind.unfinished]',
      '[settlement.penalty 100]',
      '[settlement.penaltyRooms 301,302]',
      '[settlement.noPenalty]',
      '[settlement.penalties]',
      '[settlement.unfinishedNote]',
      '<p class="st-note">[settlement.hungNote ',
      '[settlement.equivalentFinish]',
      '[settlement.walked]',
      '[settlement.minutes ',
      '[settlement.replay]',
      '[settlement.newShift]',
      '[link.copy]',
      '[replay.title]',
      '[settlement.routeLabel.both [settlement.veteran]]',
      '[settlement.shownLabel]',
      '[settlement.shownBoth]',
      '[settlement.shownYou]',
      '[settlement.shownRival [settlement.veteran]]',
      '[settlement.line [settlement.you]]',
      '[settlement.knot]',
      '[settlement.unfinished]',
      '[settlement.cross [settlement.crossCause.knockRefused]]',
      '[settlement.wait]',
      '[settlement.knotTitle [settlement.you] ',
      '[settlement.unfinishedTitle [settlement.you] 1201 16:51 17:00 false]',
      '[settlement.crossTitle.knockRefused [settlement.you] 1203 08:32]',
      '[settlement.waitTitle ',
      '[floorPlan.floor 13]',
      '[floorPlan.lift]',
      '[floorPlan.servicePoint]',
    ];
    for (const marker of markers) expect(html, marker).toContain(marker);
  });
});

/** 判负的一班：1201 续住房，20 出发，21 到门口，36 做完出门时有人自称客人请你开门，你开了。 */
function failedGame(): Game {
  const world = controlledWorld({ 1201: stayover() }, { events: [{ type: 'impostor', at: 30 }] });
  const state = play(world, waitUntil(world, initial(world), 20), act.service(1201), act.respond('open'));
  expect(state.ended).toBe('failed');
  return { world, state };
}

/** 一页：说明和 HTML。 */
type Page = readonly [string, string];

describe('赶车的几块也从 context 取字：主界面那一条、慢开的门、回放、考勤卡、留言卡、和上一局比、结算页的新句子、声音开关', () => {
  const STANDARD = HAND_PARAMS.standard;

  /** 主界面那一条的每种写法，数是手写的。 */
  function barPages(): Page[] {
    const earliest: Earliest = { at: 446, parts: { clean: 60, walk: 12, rest: 30, restock: 5, back: 5, wait: 4, fine: 30 } };
    const bar = (changes: Partial<Bar> = {}): Bar => ({ line: BUS, today: 'open', bus: BUS, tenths: 4, slack: 4, earliest, ...changes });
    const rows: readonly (readonly [string, Partial<BusBarProps>])[] = [
      ['说不准，正在预览，刚才省出几分钟', { until: 332, bar: bar(), change: 6 }],
      ['照预想要晚，刚才耽误了', { bar: bar({ slack: -16 }), change: -18 }],
      ['正好', { bar: bar({ slack: 0 }) }],
      ['稳了', { bar: bar({ today: 'safe', tenths: 10 }) }],
      ['稳了，说前一班', { bar: bar({ today: 'safe', bus: 430, tenths: 6, slack: -16 }) }],
      ['赶不上了', { bar: bar({ today: 'lost', bus: 470, tenths: 7, slack: 24 }) }],
      ['违规了', { bar: bar({ today: 'void', tenths: 0 }) }],
      ['班次结束', { bar: null }],
    ];
    return rows.map(([label, props]) => [
      `那一条：${label}`,
      draw(<BusBar now={300} until={null} line={BUS} bar={null} change={0} {...props} />),
    ]);
  }

  /**
   * 慢开的门：两间续住房先做完了，只剩 1201 一间灾难级的退房房，休息过、问过已退，410 从服务间去。整洁的 441、普通的 447
   * 还完车，赶得上 450 的车，灾难的 465，赶不上（tests/helpers/bus.ts 的手算）。
   */
  function doorPages(): Page[] {
    const world = quietWorld({ 1201: departure({ mess: 'disaster' }), 1202: stayover(), 1203: stayover() });
    const cleaned = play(world, initial(world), act.service(1202), act.service(1203));
    const rested = play(world, waitUntil(world, cleaned, world.params.shift.breakEarliest), act.break(), act.call());
    const ready = waitUntil(world, rested, 410);
    const opened = play(world, ready, act.service(1201));
    const view = observe(world, opened);
    const door = doorOf(observe(world, ready), view, world.params, BUS);
    if (door === null) throw new Error('测试：这扇门应当定成败');
    const actionBar = (told: boolean): string =>
      draw(
        <ActionBar
          view={view}
          params={world.params}
          preview={null}
          door={{ ...door, told }}
          onSelect={ignore}
          onCancel={ignore}
          onConfirm={ignore}
        />,
      );
    return [
      ['慢开的门：在敲门', draw(<DoorReveal door={door} line={BUS} ms={0} />)],
      ['慢开的门：揭晓了', draw(<DoorReveal door={door} line={BUS} ms={revealAt(door)} />)],
      ['慢开的门：动作栏，揭晓以前', actionBar(false)],
      ['慢开的门：动作栏，揭晓以后', actionBar(true)],
      ['慢开的门：主界面', testScreen(world, opened, null, ready)],
    ];
  }

  /** 回放里说的每种话，写在第 0 分钟；两边各做什么、谁怎么样都换着写。 */
  const LINES: readonly ReplayLine[] = [
    { kind: 'start', at: 0, you: { type: 'call' }, rival: null },
    { kind: 'start', at: 0, you: { type: 'service', room: 1201 }, rival: { type: 'restock' } },
    { kind: 'split', at: 0, you: { type: 'break' }, rival: { type: 'wait', minutes: 5 } },
    { kind: 'split', at: 0, you: { type: 'finish' }, rival: { type: 'call' } },
    { kind: 'onTime', at: 0, who: 'both', room: 1307, deadline: 'vip', spare: 0 },
    { kind: 'late', at: 0, who: 'rival', room: 1202, deadline: 'rush', minutes: 20 },
    { kind: 'ahead', at: 0, who: 'you', until: null },
    { kind: 'level', at: 0, who: 'rival', until: null },
    { kind: 'bus', at: 0, line: BUS, spare: 30, left: 2 },
    { kind: 'gone', at: 0 },
    { kind: 'wasted', at: 0, who: 'you', room: 1203, cause: 'knockRefused' },
    { kind: 'wasted', at: 0, who: 'rival', room: 1205, cause: 'showerNoise' },
    { kind: 'waited', at: 0, who: 'rival', minutes: 12 },
    { kind: 'last', at: 0, who: 'you', also: false },
    { kind: 'last', at: 0, who: 'both', also: false },
  ];

  /**
   * 下班回放。你早的一场：1307 你 40 做完、对手 57，1201 你 64、对手 16，你 155 下班、对手 286（tests/ui-race-render.test.tsx
   * 的算法），所以 0 是同时开工，20 落后，45 一样多，200 你下班了；换过来的一场，20 领先，200 对手下班了。
   */
  function replayPages(): Page[] {
    const [early, late] = [leadGame(), evenGame()];
    const geometry = floorGeometry(STANDARD);
    const vips = [{ room: 1307, deadline: 40 }];
    const race = (you: Game, against: Game): Race =>
      raceOf(cardOf(you.world, you.state), cardOf(against.world, against.state), 'novice', vips, BUS, STANDARD, geometry);
    const stage = (label: string, shown: Race, rival: Rival, minute: number | null, playing = false): Page => [
      `回放：${label}`,
      draw(
        <RaceStage
          race={shown}
          geometry={geometry}
          vips={vips}
          params={STANDARD}
          rival={rival}
          rivals={RIVALS}
          lead={0}
          minute={minute}
          playing={playing}
          stamp={null}
          whole={null}
          switches={null}
          headingRef={{ current: null }}
          onRival={ignore}
          onSkip={ignore}
          onAgain={ignore}
          onMinute={ignore}
        />,
      ),
    ];
    const [winning, losing] = [race(early, late), race(late, early)];
    return [
      stage('正在放', winning, 'novice', 0, true),
      ...[20, 45, 200].map((minute) => stage(`你早，${minute}`, winning, 'novice', minute)),
      ...[20, 200].map((minute) => stage(`你晚，${minute}`, losing, 'veteran', minute)),
      stage('看整天', winning, 'last', null),
      ...LINES.map((line) => stage(`说的话，${line.kind}`, { ...winning, lines: [line] }, 'oracle', 0)),
    ];
  }

  /** 考勤卡：每种结果、下一行、过了、没过、练习。 */
  function cardPages(): Page[] {
    const early = { pace: 'tight', punches: [punch('caught', 440), ...card('vf').punches] } as const;
    return [
      ['考勤卡：早一班、违规、判负，下一行等你来上', draw(<CardBlock card={early} punched waiting={false} next={480} params={STANDARD} />)],
      ['考勤卡：赶上、没赶上，练习', draw(<CardBlock card={card('ox')} punched={false} waiting={false} next={null} params={STANDARD} />)],
      ['考勤卡：过了', draw(<CardBlock card={card('ooo')} punched waiting={false} next={null} params={STANDARD} />)],
      ['考勤卡：没过', draw(<CardBlock card={card('xxx')} punched waiting={false} next={null} params={STANDARD} />)],
    ];
  }

  /**
   * 和上一局比，经结算页画。第一对几乎每一项都不一样：1201 续住房（要报修）、1203 游客 10:10 才出门；这一局 1201 做完去敲 1203
   * 被拒，休息，补货，做完 1203，打电话，收工；上一局什么都没做，休息过，等到 17:00。第二对只差回应失物。第三对先等几分钟
   * 不一样，下班一样早。第四对一步都没变。
   */
  function comparePages(): Page[] {
    const page = (label: string, world: World, now: State, last: State): Page => [
      `和上一局比：${label}`,
      screenIn(scoredSettle(world, now), world.params, { last: cardOf(world, last) }),
    ];
    const busy = controlledWorld(
      { 1201: stayover(), 1203: stayover({ clue: 'tourist', availableFrom: 100 }) },
      { events: [{ type: 'maintenance', room: 1201 }] },
    );
    const { breakEarliest, hardStop } = busy.params.shift;
    const knocked = play(busy, initial(busy), act.service(1201), act.service(1203));
    const tidied = play(busy, waitUntil(busy, knocked, breakEarliest), act.break(), act.restock(), act.service(1203), act.call(), act.finish());
    const rested = play(busy, waitUntil(busy, initial(busy), breakEarliest), act.break());
    const idle = play(busy, waitUntil(busy, rested, hardStop), act.finish());

    const found = controlledWorld({ 1201: departure() }, { events: [{ type: 'lostProperty', room: 1201, valuable: false }] });
    const answered = (option: string): State => {
      const state = play(found, initial(found), act.call(), act.service(1201), act.respond(option));
      return play(found, waitUntil(found, state, breakEarliest), act.break(), act.finish());
    };

    const calm = controlledWorld({ 1201: stayover() });
    const waited = (first: number, second: number): State => {
      const state = play(calm, initial(calm), act.wait(first), act.wait(second), act.service(1201));
      return play(calm, waitUntil(calm, state, breakEarliest), act.break(), act.finish());
    };
    return [
      page('几乎每一项都不一样', busy, tidied, idle),
      page('回应失物不一样', found, answered('register'), answered('ignore')),
      page('只差先等几分钟', calm, waited(3, 5), waited(5, 3)),
      page('一步都没变', calm, waited(3, 5), waited(3, 5)),
    ];
  }

  /** 结算页的新句子：章的几种、几颗星、几本账、罚过时、违规、判负、刚下班、下一班要赶的车。数改在 leadGame 真的结算上。 */
  function resultPages(): Page[] {
    const { world, state } = leadGame();
    const { params } = world;
    const settlement = scoredSettle(world, state);
    const bus = busResult(settlement, BUS, params);
    const page = (label: string, changes: Partial<ScoredSettlement>, result: Partial<BusResult> = {}, shown: Shown = {}): Page => [
      `结算页：${label}`,
      screenIn({ ...settlement, ...changes }, params, { bus: { ...bus, ...result }, ...shown }),
    ];
    const { score } = settlement.you;
    const failed = failedGame();
    return [
      page('踩着点，三星，和全知一样', { regret: 0, stars: { stars: 3, next: null } }, { margin: 0, busesEarly: 0 }),
      page('早了两班，二星，再早几分钟就是三星', { veteranLead: 8, stars: { stars: 2, next: { stars: 3, minutes: 2 } } }, { margin: 45, busesEarly: 2 }, { next: 460 }),
      page('没赶上，一星', { veteranLead: -20, stars: { stars: 1, next: { stars: 2, minutes: 21 } } }, { stamp: 'missed', margin: -5, busesEarly: 0 }),
      page('没有星，和老手一样，比全知还早', { regret: -3, veteranLead: 0, stars: { stars: 0, next: { stars: 1, minutes: 4 } } }),
      page('罚过时', { you: { ...settlement.you, score: { ...score, equivalentFinish: score.finishMinute + 30 } } }),
      page(
        '违规',
        {
          stars: null,
          violations: [
            { at: 113, room: 1207, event: 'lostProperty', saved: 3 },
            { at: 200, room: 1301, event: 'impostor', saved: 1 },
          ],
        },
        { stamp: 'violation', busesEarly: 0 },
      ),
      ['结算页：判负', screenIn(settle(failed.world, failed.state), failed.world.params)],
      page('刚下班，回放从头放起', {}, {}, { fresh: true }),
      page('留言卡', {}, {}, { record: { ...PRACTICE, play: 1, previousBest: null, note: noteOf('shower.1') } }),
    ];
  }

  /** 声音开关：开着、关着。主界面和结算页的页头用的是同一个。 */
  function soundPages(): Page[] {
    return (['on', 'off'] as const).map((sound) => [
      `声音：${sound}`,
      draw(
        <SoundProvider store={memoryStore({ [SOUND_KEY]: sound })}>
          <SoundSwitch />
        </SoundProvider>,
      ),
    ]);
  }

  /** 画过的页，几条用例共用，只画一次。 */
  let drawn: readonly Page[] | null = null;
  function pages(): readonly Page[] {
    drawn ??= [
      ...barPages(),
      ...doorPages(),
      ...replayPages(),
      ...cardPages(),
      ...NOTE_IDS.map((id): Page => [`留言卡：${id}`, draw(<NoteBlock note={noteOf(id)} />)]),
      ...comparePages(),
      ...resultPages(),
      ...soundPages(),
    ];
    return drawn;
  }

  it('每一页都没有中文', () => {
    for (const [label, html] of pages()) expect(chineseIn(html), label).toEqual([]);
  });

  /** 语言包里专给这几块的几节，每个叶子都要画到。 */
  const SECTIONS = ['bus', 'replay', 'card', 'compare', 'note', 'notes', 'sound'];
  /** 结算页一节里跟着赶车新加、换过的几句；别的（事后看、轨迹图的图例）在上面"结算页也从 context 取字"里查。 */
  const RESULT_TEXTS = [
    'last',
    'veteran',
    'ahead',
    'behind',
    'even',
    'penalised',
    'stars',
    'rating',
    'threeStarWhy',
    'nextStar',
    'noStars',
    'regretBehind',
    'regretEven',
    'regretAhead',
    'accounts',
    'violation',
    'violations',
    'failure',
    'failedHeadline',
    'failedCell',
    'noScore',
    'rivalsTitle',
    'veteranAbout',
    'stamp',
    'newShift',
    'nextShift',
  ];
  /** 画不出来的：每一班正好休息一次、还车一次，分钟数是固定的，两局不会差在这两项。这两个词由 tests/ui-format.test.ts 查。 */
  const NEVER_DRAWN = ['compare.part.break', 'compare.part.finish'];

  it('这几节的每个叶子都画出来过：少画了一种写法，或者加了字没有画，这里会报', () => {
    const html = pages()
      .map(([, page]) => page)
      .join('\n');
    const wanted = leavesOf(TEST_UI).flatMap(([path, leaf]) => {
      const [section = '', name = ''] = path.split('.');
      const ours = SECTIONS.includes(section) || (section === 'settlement' && RESULT_TEXTS.includes(name));
      return ours && typeof leaf !== 'boolean' ? [path] : [];
    });
    // 名单里每一样都真的有，写错了名字不会空过。
    for (const section of SECTIONS) expect(wanted.some((path) => path.startsWith(`${section}.`)), section).toBe(true);
    for (const name of RESULT_TEXTS) {
      expect(wanted.some((path) => path === `settlement.${name}` || path.startsWith(`settlement.${name}.`)), name).toBe(true);
    }
    expect(wanted.filter((path) => !html.includes(`[${path}]`) && !html.includes(`[${path} `))).toEqual(NEVER_DRAWN);
  });
});

describe('复制链接和 App 也从 context 取字', () => {
  it('复制链接、复制挑战的三种状态：一个中文字符都没有，按钮和说明的标记都在', () => {
    for (const kind of ['link', 'challenge'] as const) {
      const notes: Readonly<Record<CopyStatus, string>> = { idle: '', copied: `[${kind}.copied]`, failed: `[${kind}.copyFailed]` };
      for (const status of ['idle', 'copied', 'failed'] as const) {
        const html = renderToStaticMarkup(
          inTestLanguage(<CopyLinkView kinds={['challenge', 'link']} note={{ kind, status }} onCopy={ignore} />),
        );
        expect(chineseIn(html), `${kind} ${status}`).toEqual([]);
        expect(html, status).toContain('[link.copy]');
        expect(html, status).toContain('[challenge.copy]');
        expect(html, status).toContain(`<span class="copy-link-note" role="status">${notes[status]}</span>`);
      }
    }
  });

  it('App：用测试语言画出来一个中文字符都没有（种子是中文也只在网址里，首页不画种子），能选难度和不能选的首页都是', () => {
    // 本机存着上次玩完的一班和一张一比一的考勤卡，首页各写一句。
    const result = { kind: 'scored', finish: 455, lead: 12, regret: 30, violation: false } as const;
    const last: ShiftRecord = {
      seed: 'k7m2qx',
      tier: 'standard',
      version: '1.00000000',
      plays: 1,
      first: result,
      best: { finish: 455, lead: 12, regret: 30, play: 1 },
      last: result,
      line: 460,
      moves: null,
    };
    const store = memoryStore({ [RECORDS_KEY]: serializeBook({ ...EMPTY_BOOK, shifts: [last], card: card('ox') }) });
    for (const picking of [true, false]) {
      const html = draw(<App landing={{ link: { seed: '小样 1', tier: 'weekend' }, picking }} store={store} />);
      expect(chineseIn(html), String(picking)).toEqual([]);
      const markers = [
        '[title]',
        '[tier.weekend]',
        '[home.start]',
        '[home.pickTitle]',
        '[home.intro]',
        '[home.facts.floors.term]',
        // 要赶哪班照任务单估，写成几点几十分。
        '[home.facts.clockOut.text 1',
        '[records.homeLast [tier.standard] ',
        '[home.card [card.tally 1 1 3]]',
        '[guide.timeTitle]',
        '[guide.bus]',
        '[guide.roomsTitle]',
        '[guide.notesTitle]',
        '[floorPlan.legend.locked]',
      ];
      for (const marker of markers) expect(html, marker).toContain(marker);
      // 难度那一格的标题两种首页都有；单选按钮只有能选的才有。
      expect(html.includes('<fieldset'), String(picking)).toBe(picking);
    }
  });
});

/** 表里每个叶子的路径和值，路径的键用点连起来。 */
function leavesOf(value: unknown, path = ''): [string, unknown][] {
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, child]) => leavesOf(child, path === '' ? key : `${path}.${key}`));
  }
  return [[path, value]];
}

/** 表的形状：字符串写成 'string'，函数写成 'function'，布尔值原样，对象逐层展开。 */
function shapeOf(value: unknown): unknown {
  if (typeof value === 'string') return 'string';
  if (typeof value === 'function') return 'function';
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, shapeOf(child)]));
  }
  return value;
}

describe('测试语言包自检', () => {
  it('键和中文的表逐层相同，布尔值（描述的 draft）和中文的表相同', () => {
    expect(shapeOf(TEST_UI)).toEqual(shapeOf(zhUi));
  });

  it('每个字符串叶子是 [路径]，没有中文；每个函数叶子用几组样例参数调用，结果是 [路径 参数...]，没有中文', () => {
    const samples: readonly (readonly unknown[])[] = [
      [],
      [1207],
      ['08:30', 3],
      [1207, '08:30', true],
      [[1201, 1305]],
      [1207, '[kind.stayover]', '[clue.business]', ['[a]', '[b]'], null],
    ];
    const leaves = leavesOf(TEST_UI);
    expect(leaves.length).toBeGreaterThan(100);
    let functions = 0;
    for (const [path, leaf] of leaves) {
      if (typeof leaf === 'string') {
        expect(leaf).toBe(`[${path}]`);
        expect(chineseIn(leaf), path).toEqual([]);
      } else if (typeof leaf === 'function') {
        functions++;
        for (const args of samples) {
          const result: unknown = Reflect.apply(leaf, undefined, args);
          if (typeof result !== 'string') throw new Error(`${path} 返回的不是字符串`);
          expect(result.startsWith(`[${path}`), `${path} ${result}`).toBe(true);
          expect(chineseIn(result), path).toEqual([]);
        }
      } else {
        expect(typeof leaf, path).toBe('boolean');
      }
    }
    expect(functions).toBeGreaterThan(30);
    expect(TEST_UI.preview.opened(1207, '[x]')).toBe('[preview.opened 1207 [x]]');
    expect(TEST_UI.illegal.roomsLeft([1201, 1305])).toBe('[illegal.roomsLeft 1201,1305]');
  });

  it('中文的表确实有中文：上面的对照不是因为两张表都没有中文', () => {
    expect(chineseIn(zhUi.title).length).toBeGreaterThan(0);
    expect(chineseIn(zhUi.preview.opened(1207, zhUi.descriptions['stayover.business.normal.1'].text)).length).toBeGreaterThan(0);
  });
});

/**
 * LanguageProvider 的接线有什么毛病，没有毛病是空数组。react-dom/server 不执行 effect，也不处理状态更新，渲染测试看不到
 * 切换以后的样子，所以照着源码查这几行：开局用 loadLanguage 读存储；context 的值由 languageState 造，交给它的是 useState 的
 * setter，当前语言变了就重新造（useMemo 的依赖正好是 registry、store、language）；effect 让 <html lang> 跟着 context 值里的
 * 语言包；提供的就是这个值。只用这三个 hook，各一次；渲染时不写存储（不出现 setItem、writeItem、chooseLanguage），
 * 也不自己去拿 localStorage（存储由 main.tsx 传进来）。允许空白、换行和多行写法末尾的逗号。
 */
function providerWiringProblems(source: string): string[] {
  const code = stripComments(source);
  const required: readonly (readonly [string, RegExp])[] = [
    [
      '开局用 loadLanguage 读存储，useState 的 setter 叫 setCurrent',
      /const\s*\[\s*language\s*,\s*setCurrent\s*\]\s*=\s*useState\(\s*\(\)\s*=>\s*loadLanguage\(\s*registry\s*,\s*store\s*\)\s*,?\s*\)/,
    ],
    [
      'context 的值由 languageState 造，交给它 setCurrent，依赖正好是 registry、store、language',
      /const\s+value\s*=\s*useMemo\(\s*\(\)\s*=>\s*languageState\(\s*registry\s*,\s*store\s*,\s*language\s*,\s*setCurrent\s*,?\s*\)\s*,\s*\[\s*registry\s*,\s*store\s*,\s*language\s*,?\s*\]\s*,?\s*\)/,
    ],
    [
      'effect 让 <html lang> 跟着 context 值里的语言包',
      /useEffect\(\s*\(\)\s*=>\s*setDocumentLanguage\(\s*document\.documentElement\s*,\s*value\.pack\s*,?\s*\)\s*,\s*\[\s*value\.pack\s*,?\s*\]\s*,?\s*\)/,
    ],
    ['提供的就是这个值', /<LanguageContext\s+value=\{\s*value\s*\}\s*>\s*\{\s*children\s*\}\s*<\/LanguageContext>/],
  ];
  const problems = required.filter(([, pattern]) => !pattern.test(code)).map(([label]) => `缺少：${label}`);
  const hooks = [...code.matchAll(/\buse[A-Z]\w*(?=\s*\()/g)].map((match) => match[0]).sort();
  if (hooks.join() !== 'useEffect,useMemo,useState') {
    problems.push(`hook 不是 useState、useMemo、useEffect 各一次：${hooks.join('、')}`);
  }
  for (const name of ['setItem', 'writeItem', 'chooseLanguage', 'localStorage']) {
    if (new RegExp(`\\b${name}\\b`).test(code)) problems.push(`出现了 ${name}：渲染时不写存储，存储由 main.tsx 传进来`);
  }
  return problems;
}

describe('入口的接线', () => {
  it('src/main.tsx 把 App 套在 LanguageProvider 里，存储是 browserStore() 取的那一个；SoundProvider 在中间，用同一个（App 的属性在 tests/ui-app.test.tsx 查）', () => {
    const code = stripComments(mainSource);
    expect(code).toMatch(/\bconst\s+store\s*=\s*browserStore\(\)\s*;/);
    expect(code).toMatch(
      /<LanguageProvider\s+store=\{\s*store\s*\}\s*>\s*<SoundProvider\s+store=\{\s*store\s*\}\s*>\s*<App\b[^<>]*\/>\s*<\/SoundProvider>\s*<\/LanguageProvider>/,
    );
  });

  it('LanguageProvider 的接线：开局读存储；切换走 languageState、交给它 useState 的 setter，当前语言变了就换 context 的值；<html lang> 跟着；渲染时不写存储', () => {
    expect(providerWiringProblems(providerSource)).toEqual([]);
  });

  it('自检：接线写错的几种样子都会被抓到（依赖漏了当前语言、setter 换成空函数、没有设 <html lang> 的 effect、挂载时写存储、开局不读存储）', () => {
    const effect = 'useEffect(() => setDocumentLanguage(document.documentElement, value.pack), [value.pack]);';
    const broken: readonly (readonly [string, string, string])[] = [
      ['依赖漏了当前语言：切换以后 context 的值不变', '[registry, store, language]', '[registry, store]'],
      [
        'setter 换成空函数：切换只写存储，界面不变',
        'languageState(registry, store, language, setCurrent)',
        'languageState(registry, store, language, () => undefined)',
      ],
      ['没有设 <html lang> 的 effect', effect, ''],
      ['挂载时把当前语言写进存储', effect, `${effect}\n  useEffect(() => { store?.setItem(LANGUAGE_KEY, language); }, [store, language]);`],
      ['开局不读存储', 'loadLanguage(registry, store)', 'registry.fallback'],
    ];
    for (const [label, search, replace] of broken) {
      expect(providerSource.split(search).length - 1, `${label}：源码里正好有一处`).toBe(1);
      expect(providerWiringProblems(providerSource.split(search).join(replace)), label).not.toEqual([]);
    }
  });
});
