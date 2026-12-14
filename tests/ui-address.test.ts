/**
 * 网址的浏览器这一侧（src/ui/address.ts）的测试。用 tests/helpers/browser.ts 的假 BrowserHost，不改全局变量：
 * 地址栏是可变的字符串；history 的 pushState、replaceState 记下（种类、state、网址）并改地址栏；监听器按事件名分开存，
 * go 模拟前进后退（改地址栏，只派发 popstate）；剪贴板可以配成成功、拒绝、同步抛错或者没有，写进去的字记下来。
 *
 * 1. openAddress：网址已经规范时不碰历史记录；不规范时 replaceState 正好一次，state 原样传回去，不 pushState。
 *    只差大小写也算不规范（比较网址分大小写）；别的参数的原始写法（含别的编码写的）不算不规范。
 * 2. pushLink：pushState 正好一次，state 为 null，别的参数保留。
 * 3. watchAddress：只在 popstate 上挂一个监听器；前进后退时读地址栏（要改正就先改正）再回调；取消监听以后不再回调。
 * 4. copyLink：复制的是按这一班生成、只带 seed 和 tier 的链接；writeText 在函数体里同步调用；成功为 true，
 *    拒绝、同步抛错、没有剪贴板为 false，promise 都不会失败。copyChallenge 一样，只是写进去的是 compose 用这个链接拼成的字；
 *    compose 抛错也是 false。
 * 5. newSeed：用 crypto.getRandomValues 取整数。
 * 6. 和 reducer 连起来：结算页的换一局（pushLink 再 start）以后前进后退，开的是网址指向的那一班；只改 # 后面原样不动。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  copyChallenge,
  copyLink,
  newSeed,
  openAddress,
  openLanding,
  pushLink,
  replaceLink,
  watchAddress,
} from '../src/ui/address';
import { linkHref, randomSeed, type ShiftLink } from '../src/ui/link';
import { shiftReducer, startShift, type ShiftMessage, type ShiftModel } from '../src/ui/shift';
import { fakeHost, type ClipboardMode, type FakeHost } from './helpers/browser';
import { act } from './helpers/drive';

/** 一调用就让测试失败的 makeSeed。 */
function neverMakeSeed(): string {
  throw new Error('不该调用 makeSeed');
}

const BASE = 'https://example.test/housekeeping-rush/';

describe('openAddress', () => {
  it('网址已经规范：不调用任何 history 方法，返回网址里的那一班', () => {
    const fake = fakeHost(`${BASE}?seed=k7m2qx&tier=tight&lang=zh#top`);
    expect(openAddress(fake.host, neverMakeSeed)).toEqual({ seed: 'k7m2qx', tier: 'tight' });
    expect(fake.calls).toEqual([]);
  });

  it('没带种子：用 makeSeed 的结果，replaceState 正好一次，# 后面保留，state 就是原来那个对象，没有 pushState', () => {
    const fake = fakeHost(`${BASE}#top`);
    let made = 0;
    const link = openAddress(fake.host, () => {
      made++;
      return 'k7m2qx';
    });
    expect(link).toEqual({ seed: 'k7m2qx', tier: 'standard' });
    expect(made).toBe(1);
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call?.kind).toBe('replace');
    expect(call?.url).toBe(`${BASE}?seed=k7m2qx&tier=standard#top`);
    expect(call?.state).toBe(fake.marker);
    expect(fake.href()).toBe(`${BASE}?seed=k7m2qx&tier=standard#top`);
  });

  it('参数顺序不对、种子带空白、档大小写不同、参数重复：改正成规范的写法，不调用 makeSeed', () => {
    const fake = fakeHost(`${BASE}?tier=Weekend&seed=+abc+&x=1&seed=zzz`);
    expect(openAddress(fake.host, neverMakeSeed)).toEqual({ seed: 'abc', tier: 'weekend' });
    expect(fake.calls).toEqual([{ kind: 'replace', state: fake.marker, url: `${BASE}?seed=abc&tier=weekend&x=1` }]);
  });

  it('只差大小写也要改正：档写成大写，种子的百分号转义写成小写（比较网址分大小写）', () => {
    const tier = fakeHost(`${BASE}?seed=abc&tier=TIGHT`);
    expect(openAddress(tier.host, neverMakeSeed)).toEqual({ seed: 'abc', tier: 'tight' });
    expect(tier.calls).toEqual([{ kind: 'replace', state: tier.marker, url: `${BASE}?seed=abc&tier=tight` }]);
    const seed = fakeHost(`${BASE}?seed=%e5%b0%8f&tier=standard`);
    expect(openAddress(seed.host, neverMakeSeed)).toEqual({ seed: '小', tier: 'standard' });
    expect(seed.calls).toEqual([{ kind: 'replace', state: seed.marker, url: `${BASE}?seed=%E5%B0%8F&tier=standard` }]);
  });

  it('别的参数照原来的写法留着：别的编码写的 from=%D6%D0、%20、没有等号的参数都不算不规范，挪位置时也一字不改', () => {
    const canonical = fakeHost(`${BASE}?seed=abc&tier=standard&from=%D6%D0&a=%20b&c`);
    expect(openAddress(canonical.host, neverMakeSeed)).toEqual({ seed: 'abc', tier: 'standard' });
    expect(canonical.calls).toEqual([]);
    const moved = fakeHost(`${BASE}?from=%D6%D0&tier=tight&seed=abc&a=%20b`);
    openAddress(moved.host, neverMakeSeed);
    expect(moved.calls.map((call) => call.url)).toEqual([`${BASE}?seed=abc&tier=tight&from=%D6%D0&a=%20b`]);
  });

  it('档不认识：改成标准档', () => {
    const fake = fakeHost(`${BASE}?seed=abc&tier=hard`);
    expect(openAddress(fake.host, neverMakeSeed)).toEqual({ seed: 'abc', tier: 'standard' });
    expect(fake.calls.map((call) => call.url)).toEqual([`${BASE}?seed=abc&tier=standard`]);
  });

  it('改正过一次以后再读，不再改写', () => {
    const fake = fakeHost(`${BASE}?tier=tight`);
    const first = openAddress(fake.host, () => 'k7m2qx');
    const second = openAddress(fake.host, neverMakeSeed);
    expect(second).toEqual(first);
    expect(fake.calls).toHaveLength(1);
  });
});

describe('openLanding', () => {
  it('带了有效的种子：picking 为 false，这一班和 history 的改动都和 openAddress 一样', () => {
    for (const start of [`${BASE}?seed=k7m2qx&tier=tight&lang=zh#top`, `${BASE}?tier=Weekend&seed=+abc+&x=1`]) {
      const fake = fakeHost(start);
      const twin = fakeHost(start);
      expect(openLanding(fake.host, neverMakeSeed)).toEqual({ link: openAddress(twin.host, neverMakeSeed), picking: false });
      expect(fake.calls).toEqual(twin.calls);
    }
  });

  it('没带种子、种子是空的或只有空白：picking 为 true，makeSeed 调用一次，网址照 openAddress 改正（档照留）', () => {
    for (const query of ['', '?tier=weekend', '?seed=&tier=tight', '?seed=%20%20']) {
      const fake = fakeHost(`${BASE}${query}`);
      const twin = fakeHost(`${BASE}${query}`);
      let made = 0;
      const landing = openLanding(fake.host, () => {
        made++;
        return 'k7m2qx';
      });
      expect(landing.picking, query).toBe(true);
      expect(made, query).toBe(1);
      expect(landing.link, query).toEqual(openAddress(twin.host, () => 'k7m2qx'));
      expect(fake.calls, query).toEqual(twin.calls);
    }
  });

  it('看的是改正之前的网址：改正以后再打开（刷新）就带了种子，picking 为 false', () => {
    const fake = fakeHost(`${BASE}?tier=tight`);
    expect(openLanding(fake.host, () => 'k7m2qx').picking).toBe(true);
    expect(openLanding(fake.host, neverMakeSeed)).toEqual({ link: { seed: 'k7m2qx', tier: 'tight' }, picking: false });
  });
});

describe('replaceLink', () => {
  it('replaceState 正好一次，state 原样，网址是新链接的规范网址，别的参数和 # 后面保留；没有 pushState', () => {
    const fake = fakeHost(`${BASE}?seed=aaaaaa&tier=standard&lang=zh#x`);
    replaceLink({ seed: 'aaaaaa', tier: 'weekend' }, fake.host);
    expect(fake.calls).toEqual([{ kind: 'replace', state: fake.marker, url: `${BASE}?seed=aaaaaa&tier=weekend&lang=zh#x` }]);
  });

  it('防呆：链接不规范时抛错，不改写记录', () => {
    const fake = fakeHost(`${BASE}?seed=aaaaaa&tier=standard`);
    expect(() => replaceLink({ seed: ' b', tier: 'standard' }, fake.host)).toThrow();
    expect(fake.calls).toEqual([]);
  });
});

describe('pushLink', () => {
  it('pushState 正好一次，state 为 null，网址是新链接的规范网址，别的参数和 # 后面保留；没有 replaceState', () => {
    const fake = fakeHost(`${BASE}?seed=aaaaaa&tier=standard&lang=zh#x`);
    pushLink({ seed: 'bbbbbb', tier: 'weekend' }, fake.host);
    expect(fake.calls).toEqual([{ kind: 'push', state: null, url: `${BASE}?seed=bbbbbb&tier=weekend&lang=zh#x` }]);
  });

  it('防呆：链接不规范时抛错，不新增记录', () => {
    const fake = fakeHost(`${BASE}?seed=aaaaaa&tier=standard`);
    expect(() => pushLink({ seed: ' b', tier: 'standard' }, fake.host)).toThrow();
    expect(fake.calls).toEqual([]);
  });
});

describe('watchAddress', () => {
  it('只在 popstate 上挂一个监听器，别的事件（例如 hashchange）都不挂', () => {
    const fake = fakeHost(`${BASE}?seed=aaaaaa&tier=standard`);
    watchAddress(() => undefined, fake.host, neverMakeSeed);
    expect(fake.listenersOf('popstate')).toHaveLength(1);
    expect(fake.eventTypes()).toEqual(['popstate']);
  });

  it('前进后退到另一班的规范网址：回调收到那一班，history 不动', () => {
    const fake = fakeHost(`${BASE}?seed=aaaaaa&tier=standard`);
    const seen: ShiftLink[] = [];
    watchAddress((link) => seen.push(link), fake.host, neverMakeSeed);
    fake.go(`${BASE}?seed=bbbbbb&tier=tight`);
    expect(seen).toEqual([{ seed: 'bbbbbb', tier: 'tight' }]);
    expect(fake.calls).toEqual([]);
  });

  it('前进后退到不规范的网址：先 replaceState 改正（state 原样），再回调', () => {
    const fake = fakeHost(`${BASE}?seed=aaaaaa&tier=standard`);
    const order: string[] = [];
    watchAddress((link) => order.push(`回调 ${link.seed} ${link.tier} ${fake.calls.length}`), fake.host, neverMakeSeed);
    const entryState = { entry: 2 };
    fake.go(`${BASE}?tier=TIGHT&seed=bbbbbb`, entryState);
    expect(fake.calls).toEqual([{ kind: 'replace', state: entryState, url: `${BASE}?seed=bbbbbb&tier=tight` }]);
    expect(order).toEqual(['回调 bbbbbb tight 1']);
  });

  it('前进后退到没带种子的网址：makeSeed 调用一次', () => {
    const fake = fakeHost(`${BASE}?seed=aaaaaa&tier=standard`);
    let made = 0;
    const seen: ShiftLink[] = [];
    watchAddress(
      (link) => seen.push(link),
      fake.host,
      () => {
        made++;
        return 'k7m2qx';
      },
    );
    fake.go(`${BASE}?tier=weekend`);
    expect(made).toBe(1);
    expect(seen).toEqual([{ seed: 'k7m2qx', tier: 'weekend' }]);
  });

  it('取消监听以后再前进后退，回调不再被调用，popstate 上的监听器空了', () => {
    const fake = fakeHost(`${BASE}?seed=aaaaaa&tier=standard`);
    const seen: ShiftLink[] = [];
    const stop = watchAddress((link) => seen.push(link), fake.host, neverMakeSeed);
    expect(fake.listenersOf('popstate')).toHaveLength(1);
    fake.go(`${BASE}?seed=bbbbbb&tier=standard`);
    stop();
    expect(fake.listenersOf('popstate')).toEqual([]);
    fake.go(`${BASE}?seed=cccccc&tier=standard`);
    expect(seen).toEqual([{ seed: 'bbbbbb', tier: 'standard' }]);
  });
});

describe('copyLink', () => {
  it('复制的是这一班的链接：只带 seed 和 tier，来源和路径照旧，不照抄地址栏里的别的参数和 # 后面', async () => {
    const fake = fakeHost(`${BASE}?seed=a&tier=tight&seed=b&from=singlemessage#x`);
    expect(await copyLink({ seed: 'a', tier: 'tight' }, fake.host)).toBe(true);
    expect(fake.written).toEqual([`${BASE}?seed=a&tier=tight`]);
    expect(fake.calls).toEqual([]);
  });

  it('按传进来的这一班写，不看地址栏里的种子', async () => {
    const fake = fakeHost(`${BASE}?seed=other&tier=weekend`);
    await copyLink({ seed: 'k7m2qx', tier: 'standard' }, fake.host);
    expect(fake.written).toEqual([`${BASE}?seed=k7m2qx&tier=standard`]);
  });

  it('返回的 promise 还没完成时，writeText 已经收到这串字：同步调用（Safari 只认用户手势里同步发起的写入）', async () => {
    const fake = fakeHost(`${BASE}?seed=a&tier=tight`);
    const promise = copyLink({ seed: 'a', tier: 'tight' }, fake.host);
    expect(fake.written).toEqual([`${BASE}?seed=a&tier=tight`]);
    await promise;
  });

  it('成功为 true；拒绝、同步抛错、没有剪贴板为 false；promise 都不会失败', async () => {
    const results: Record<ClipboardMode, boolean> = { ok: false, reject: true, throw: true, none: true };
    for (const mode of ['ok', 'reject', 'throw', 'none'] as const) {
      const fake = fakeHost(`${BASE}?seed=a&tier=tight`, mode);
      results[mode] = await copyLink({ seed: 'a', tier: 'tight' }, fake.host);
      expect(fake.written, mode).toEqual(mode === 'none' ? [] : [`${BASE}?seed=a&tier=tight`]);
    }
    expect(results).toEqual({ ok: true, reject: false, throw: false, none: false });
  });
});

describe('copyChallenge', () => {
  /** 记下收到的链接，拼成一段话。 */
  function composer(): { readonly seen: string[]; readonly compose: (href: string) => string } {
    const seen: string[] = [];
    return { seen, compose: (href) => (seen.push(href), `挑战：${href}。`) };
  }

  it('compose 收到的是这一班的链接（只带 seed 和 tier），写进剪贴板的是它拼成的字；不碰历史记录', async () => {
    const fake = fakeHost(`${BASE}?seed=other&tier=weekend&from=singlemessage#x`);
    const { seen, compose } = composer();
    expect(await copyChallenge({ seed: 'k7m2qx', tier: 'standard' }, compose, fake.host)).toBe(true);
    expect(seen).toEqual([`${BASE}?seed=k7m2qx&tier=standard`]);
    expect(fake.written).toEqual([`挑战：${BASE}?seed=k7m2qx&tier=standard。`]);
    expect(fake.calls).toEqual([]);
  });

  it('返回的 promise 还没完成时，writeText 已经收到这段话：同步调用', async () => {
    const fake = fakeHost(`${BASE}?seed=a&tier=tight`);
    const promise = copyChallenge({ seed: 'a', tier: 'tight' }, composer().compose, fake.host);
    expect(fake.written).toEqual([`挑战：${BASE}?seed=a&tier=tight。`]);
    await promise;
  });

  it('成功为 true；拒绝、同步抛错、没有剪贴板为 false；promise 都不会失败', async () => {
    const results: Record<ClipboardMode, boolean> = { ok: false, reject: true, throw: true, none: true };
    for (const mode of ['ok', 'reject', 'throw', 'none'] as const) {
      const fake = fakeHost(`${BASE}?seed=a&tier=tight`, mode);
      results[mode] = await copyChallenge({ seed: 'a', tier: 'tight' }, composer().compose, fake.host);
      expect(fake.written, mode).toEqual(mode === 'none' ? [] : [`挑战：${BASE}?seed=a&tier=tight。`]);
    }
    expect(results).toEqual({ ok: true, reject: false, throw: false, none: false });
  });

  it('compose 抛错：false，promise 不会失败，剪贴板里什么也没写', async () => {
    const fake = fakeHost(`${BASE}?seed=a&tier=tight`);
    const throwing = (): string => {
      throw new Error('测试：拼字抛错');
    };
    expect(await copyChallenge({ seed: 'a', tier: 'tight' }, throwing, fake.host)).toBe(false);
    expect(fake.written).toEqual([]);
  });
});

describe('newSeed', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('用 Node 全局的 crypto：6 个字母表里的字符；连着取 10 次不会都一样', () => {
    const seeds = Array.from({ length: 10 }, () => newSeed());
    for (const seed of seeds) expect(seed).toMatch(/^[23456789abcdefghjkmnpqrstvwxyz]{6}$/);
    expect(new Set(seeds).size).toBeGreaterThan(1);
  });

  it('取的是 crypto.getRandomValues 给的 6 个 32 位整数，交给 randomSeed', () => {
    const words = [5, 4, 3, 2, 1, 2 ** 32 - 1];
    const spy = vi.spyOn(crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
      if (!(array instanceof Uint32Array)) throw new Error('测试：要的应当是 Uint32Array');
      array.set(words);
      return array;
    });
    expect(newSeed()).toBe(randomSeed(Uint32Array.from(words)));
    expect(newSeed()).toBe('76543h');
    expect(spy).toHaveBeenCalledTimes(2);
    const [array] = spy.mock.calls[0] ?? [];
    expect(array).toBeInstanceOf(Uint32Array);
    expect((array as Uint32Array).length).toBe(6);
  });
});

describe('和 reducer 连起来：结算页的换一局以后前进后退', () => {
  const A: ShiftLink = { seed: 'aaaaaa', tier: 'standard' };
  const B: ShiftLink = { seed: 'bbbbbb', tier: 'weekend' };

  /** 用 reducer 和 watchAddress 拼出 App 的样子：popstate 派发 open。 */
  function app(start: ShiftLink, fake: FakeHost): { readonly model: () => ShiftModel; readonly send: (message: ShiftMessage) => void } {
    let model = startShift(start.seed, start.tier);
    const send = (message: ShiftMessage): void => {
      model = shiftReducer(model, message);
    };
    watchAddress((link) => send({ type: 'open', seed: link.seed, tier: link.tier }), fake.host, neverMakeSeed);
    return { model: () => model, send };
  }

  it('在 A 做了两个动作；换一局（pushLink B 再 start B）；后退到 A 从 08:30 开始，再前进到 B 也从 08:30 开始', () => {
    const fake = fakeHost(linkHref(BASE, A));
    const shift = app(A, fake);
    shift.send({ type: 'select', action: act.call() });
    shift.send({ type: 'confirm' });
    shift.send({ type: 'select', action: act.wait(3) });
    shift.send({ type: 'confirm' });
    expect(shift.model().state.minute).toBeGreaterThan(0);

    pushLink(B, fake.host);
    shift.send({ type: 'start', seed: B.seed, tier: B.tier });
    expect(fake.calls).toEqual([{ kind: 'push', state: null, url: linkHref(BASE, B) }]);
    expect(shift.model()).toStrictEqual(startShift(B.seed, B.tier));

    fake.go(linkHref(BASE, A));
    expect(shift.model()).toStrictEqual(startShift(A.seed, A.tier));
    fake.go(linkHref(BASE, B));
    expect(shift.model()).toStrictEqual(startShift(B.seed, B.tier));
    expect(fake.calls).toHaveLength(1);
  });

  it('做过动作、正选着预览时只改了 # 后面：open 返回同一个 model，进度和预览都在', () => {
    const fake = fakeHost(linkHref(BASE, A));
    const shift = app(A, fake);
    shift.send({ type: 'select', action: act.call() });
    shift.send({ type: 'confirm' });
    shift.send({ type: 'select', action: act.wait(2) });
    const before = shift.model();
    fake.go(`${linkHref(BASE, A)}#x`);
    expect(shift.model()).toBe(before);
    expect(shift.model().selected).toEqual(act.wait(2));
  });
});
