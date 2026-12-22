/**
 * 声音（src/ui/sound.ts、src/ui/SoundProvider.tsx）的测试：默认不出声，选了什么记在本机，浏览器不给声音时当没有、不抛错。
 *
 * Node 里没有 Web Audio，用一个假的 AudioContext，和浏览器一样挑剔：指数滑动不能到 0，缓冲不能是空的，时刻不能早于现在。它记下
 * 每个响了的声源、什么时候响、接没接到喇叭上，所以"出了一声"是真的有声源响了，不只是没抛错。声音好不好听测不出来，要人听。
 *
 * 1. 记住开关（loadSound、saveSound）：只有记着 on 才算开，没记过、读不出、写得不对都不出声；写不进去不抛错。
 * 2. 出一声（createSpeaker）：第一次要出声时才建 AudioContext，以后共用；每次先 resume；七种声音都真的响、各不相同、每次一样
 *    （不是随机数）；没有 AudioContext、建不出来、resume 被拒绝、放到一半抛错，都不抛出来，下一声照样再试。
 * 3. 开关（SoundProvider、SoundSwitch）：默认关着，关着时不建 AudioContext；打开马上敲一声、记下来，页面重画；放到一半拨开关，
 *    手里那个 play 跟着变，重画以后也还是同一个；存储写不进、浏览器没有声音时，开关照样能拨。服务端渲染不重画，所以改状态时交来
 *    的值、play 的依赖用换过的 hook 记下来查（vi.mock）。
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PACKS } from '../src/content';
import { createSpeaker, loadSound, saveSound, SOUND_KEY, type SoundName } from '../src/ui/sound';
import { SoundProvider, SoundSwitch, useSound, type SoundState } from '../src/ui/SoundProvider';
import type { KeyValueStore } from '../src/ui/storage';
import { brokenStore, inTestLanguage, memoryStore } from './helpers/language';
import { onlyElement, propsOf } from './helpers/probe';
import { chineseIn } from './helpers/source';

/** 改状态时交来的值，按先后；每次画，useCallback 的依赖。 */
const { moved, callbacks } = vi.hoisted(() => ({ moved: [] as unknown[], callbacks: [] as (readonly unknown[])[] }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const [value] = actual.useState(initial);
      return [value, (next: unknown) => moved.push(next)];
    },
    useCallback: (run: () => unknown, deps: readonly unknown[]) => {
      callbacks.push(deps);
      return actual.useCallback(run, deps);
    },
  };
});

/** 全部的声音，少写一种类型检查就报错。 */
const ALL: Readonly<Record<SoundName, true>> = { knock: true, open: true, tick: true, land: true, punch: true, away: true, room: true };
const NAMES = Object.keys(ALL) as SoundName[];

// ---------------------------------------------------------------------------
// 假的 AudioContext
// ---------------------------------------------------------------------------

/** 一个会变的量：设成多少、滑到多少，各在什么时候。 */
class FakeParam {
  readonly steps: [how: string, value: number, at: number][] = [];
  constructor(readonly now: () => number) {}
  set value(value: number) {
    this.step('设', value, this.now());
  }
  setValueAtTime(value: number, at: number): void {
    this.step('设', value, at);
  }
  linearRampToValueAtTime(value: number, at: number): void {
    this.step('直滑', value, at);
  }
  exponentialRampToValueAtTime(value: number, at: number): void {
    if (value <= 0) throw new RangeError('指数滑动到不了 0');
    this.step('指数滑', value, at);
  }
  private step(how: string, value: number, at: number): void {
    if (!Number.isFinite(value) || !Number.isFinite(at) || at < this.now()) throw new RangeError(`不能在 ${at} ${how}到 ${value}`);
    this.steps.push([how, value, at]);
  }
}

/** 一个节点，接到哪儿去。 */
class FakeNode {
  readonly to: FakeNode[] = [];
  type = '';
  buffer: { readonly samples: Float32Array } | null = null;
  readonly frequency: FakeParam;
  readonly gain: FakeParam;
  /** 它响的那一声，还没响为 null。 */
  private sounding: Heard | null = null;
  start = (at: number): void => {
    this.sounding = this.context.begin(this, at);
  };
  stop = (at: number): void => {
    if (this.sounding === null || at < this.sounding.at) throw new RangeError('还没响就停');
    this.sounding.until = at;
  };
  constructor(
    readonly context: FakeContext,
    readonly kind: string,
  ) {
    this.frequency = new FakeParam(() => context.currentTime);
    this.gain = new FakeParam(() => context.currentTime);
  }
  connect(node: FakeNode): FakeNode {
    this.to.push(node);
    return node;
  }
  /** 从这里接出去的几个节点，到喇叭为止。 */
  chain(): FakeNode[] {
    const [next] = this.to;
    return next === undefined ? [this] : [this, ...next.chain()];
  }
}

/** 响了的一个声源：从几点响，几点停（没说停为 null），经过哪些节点，每个量怎么变，噪声是什么样。 */
interface Heard {
  readonly at: number;
  until: number | null;
  readonly path: string[];
  readonly steps: unknown;
  readonly samples: number[] | null;
}

class FakeContext {
  /** 建过的全部，按先后。 */
  static built: FakeContext[] = [];
  currentTime = 3;
  readonly sampleRate = 8000;
  readonly destination = new FakeNode(this, '喇叭');
  readonly heard: Heard[] = [];
  /** 先后做了什么：放行一次、响一声。 */
  readonly told: string[] = [];
  constructor() {
    FakeContext.built.push(this);
  }
  resume(): Promise<void> {
    this.told.push('放行');
    return Promise.resolve();
  }
  begin(source: FakeNode, at: number): Heard {
    if (at < this.currentTime) throw new RangeError('响得比现在早');
    const chain = source.chain();
    this.told.push('响');
    const heard: Heard = {
      at,
      until: null,
      path: chain.map((node) => node.kind),
      steps: chain.map((node) => [node.type, node.frequency.steps, node.gain.steps]),
      samples: source.buffer === null ? null : [...source.buffer.samples],
    };
    this.heard.push(heard);
    return heard;
  }
  createOscillator = (): FakeNode => new FakeNode(this, '振荡');
  createGain = (): FakeNode => new FakeNode(this, '音量');
  createBiquadFilter = (): FakeNode => new FakeNode(this, '滤波');
  createBufferSource = (): FakeNode => new FakeNode(this, '噪声');
  createBuffer(channels: number, length: number): { samples: Float32Array; getChannelData: () => Float32Array } {
    if (channels < 1 || length < 1) throw new RangeError('空的缓冲');
    const samples = new Float32Array(length);
    return { samples, getChannelData: () => samples };
  }
}

/** 假的 window，AudioContext 换成给的那个类。类型上当成浏览器的用，只用到上面写的那几样。 */
function hostWith(context: new () => object): { AudioContext: new () => AudioContext } {
  return { AudioContext: context as unknown as new () => AudioContext };
}

/** 建过的正好一个 AudioContext。 */
function onlyContext(): FakeContext {
  const [context] = FakeContext.built;
  if (context === undefined || FakeContext.built.length !== 1) throw new Error(`建了 ${FakeContext.built.length} 个 AudioContext`);
  return context;
}

/** 用一个新的 AudioContext 出一声，听到了什么。 */
function hear(name: SoundName): Heard[] {
  FakeContext.built = [];
  createSpeaker(hostWith(FakeContext))(name);
  return onlyContext().heard;
}

afterEach(() => {
  FakeContext.built = [];
  moved.length = 0;
  callbacks.length = 0;
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------

describe('记住开关', () => {
  it('键是 housekeeping-rush.sound，只有记着 on 才算开', () => {
    expect(SOUND_KEY).toBe('housekeeping-rush.sound');
    expect(loadSound(memoryStore({ [SOUND_KEY]: 'on' }))).toBe(true);
  });

  it.each<[string, KeyValueStore | null]>([
    ['从没选过', memoryStore()],
    ['记着 off', memoryStore({ [SOUND_KEY]: 'off' })],
    ['写得不对', memoryStore({ [SOUND_KEY]: 'ON' })],
    ['是空的', memoryStore({ [SOUND_KEY]: '' })],
    ['记的是 true', memoryStore({ [SOUND_KEY]: 'true' })],
    ['读不出', brokenStore],
    ['没有存储', null],
  ])('默认不出声：%s', (_name, store) => {
    expect(loadSound(store)).toBe(false);
  });

  it('选了什么就记什么，下次读出来一样', () => {
    const store = memoryStore();
    for (const on of [true, false, true]) {
      saveSound(store, on);
      expect(store.items.get(SOUND_KEY)).toBe(on ? 'on' : 'off');
      expect(loadSound(store)).toBe(on);
    }
  });

  it('写不进去、没有存储：不抛错', () => {
    expect(() => saveSound(brokenStore, true)).not.toThrow();
    expect(() => saveSound(null, true)).not.toThrow();
  });
});

describe('出一声（createSpeaker）', () => {
  it('第一次要出声时才建 AudioContext，以后都用同一个', () => {
    const speak = createSpeaker(hostWith(FakeContext));
    expect(FakeContext.built).toHaveLength(0);
    speak('knock');
    speak('open');
    speak('land');
    expect(FakeContext.built).toHaveLength(1);
  });

  it('每次都先放行一下再响：上次开着、这次刚打开页面的，浏览器要等玩家点过才给声音', () => {
    const speak = createSpeaker(hostWith(FakeContext));
    speak('tick');
    speak('tick');
    expect(onlyContext().told).toEqual(['放行', '响', '放行', '响']);
  });

  it.each(NAMES)('%s：真的有声源响了，接到喇叭上，音量不是 0，弱下去，不会一直响着', (name) => {
    const heard = hear(name);
    expect(heard.length).toBeGreaterThan(0);
    for (const { at, until, path, steps, samples } of heard) {
      expect(path.at(-1)).toBe('喇叭');
      expect(path).toContain('音量');
      const gains = (steps as [string, unknown, [string, number, number][]][]).flatMap(([, , gain]) => gain);
      const [, loud] = gains[0] ?? ['', 0];
      expect(loud).toBeGreaterThan(0);
      expect(loud).toBeLessThanOrEqual(1);
      if (samples === null) {
        // 振荡的不会自己停：音量滑到几乎没有，滑完就停。
        expect(gains.length).toBeGreaterThan(1);
        const [, quiet, end] = gains.at(-1) ?? ['', 1, 0];
        expect(quiet).toBeLessThan(0.01);
        expect(end).toBeGreaterThan(at);
        expect(until).toBeGreaterThanOrEqual(end);
        expect(until).toBeLessThan(end + 0.1);
      } else {
        // 一段噪声放完自己就停，里面越来越小。
        expect(loudest(samples.slice(-Math.ceil(samples.length / 10)))).toBeLessThan(loudest(samples) / 10);
      }
    }
  });

  /** 一段噪声最响的地方。 */
  function loudest(samples: readonly number[]): number {
    return Math.max(...samples.map(Math.abs));
  }

  it('七种声音各不相同', () => {
    expect(new Set(NAMES.map((name) => JSON.stringify(hear(name)))).size).toBe(NAMES.length);
  });

  it('同一种声音每次一样：噪声是固定的算式排的，不是随机数，也不超出 -1 到 1', () => {
    for (const name of NAMES) {
      const heard = hear(name);
      expect(hear(name)).toEqual(heard);
      for (const { samples } of heard) {
        if (samples === null) continue;
        expect(loudest(samples)).toBeLessThanOrEqual(1);
        expect(loudest(samples)).toBeGreaterThan(0.1);
        expect(new Set(samples).size).toBeGreaterThan(samples.length / 2);
      }
    }
  });

  it('响的时刻照 AudioContext 自己的钟算：晚 5 秒响，每一下都晚 5 秒，隔多久不变', () => {
    const speak = createSpeaker(hostWith(FakeContext));
    speak('punch');
    const context = onlyContext();
    context.currentTime += 5;
    speak('punch');
    const times = context.heard.map((one) => one.at);
    const [first, second] = [times.slice(0, times.length / 2), times.slice(times.length / 2)];
    expect(first.length).toBeGreaterThan(1);
    first.forEach((at, index) => expect(second[index]).toBeCloseTo(at + 5));
    expect(Math.min(...first)).toBe(3);
  });

  describe('浏览器不给声音：当没有，不抛错', () => {
    it('没有 AudioContext', () => {
      const speak = createSpeaker({});
      for (const name of NAMES) expect(() => speak(name)).not.toThrow();
    });

    it('建不出来：不抛错，下一声再试，能建了就响', () => {
      let refuse = true;
      class Moody extends FakeContext {
        constructor() {
          if (refuse) throw new Error('建不出来');
          super();
        }
      }
      const speak = createSpeaker(hostWith(Moody));
      expect(() => speak('knock')).not.toThrow();
      expect(FakeContext.built).toHaveLength(0);
      refuse = false;
      speak('knock');
      expect(onlyContext().heard.length).toBeGreaterThan(0);
    });

    it('放行被拒绝：照样安排这一声，拒绝有人接住，不冒到页面上', async () => {
      const refused = Promise.reject<void>(new Error('还没点过页面'));
      const caught = vi.spyOn(refused, 'catch');
      class Blocked extends FakeContext {
        override resume(): Promise<void> {
          return refused;
        }
      }
      createSpeaker(hostWith(Blocked))('knock');
      expect(caught).toHaveBeenCalledTimes(1);
      await expect(caught.mock.results[0]?.value).resolves.toBeUndefined();
      expect(onlyContext().heard.length).toBeGreaterThan(0);
    });

    it('放到一半抛错：不抛出来，下一声照样用同一个', () => {
      let broken = true;
      class Fragile extends FakeContext {
        override createGain = (): FakeNode => {
          if (broken) throw new Error('放不出来');
          return new FakeNode(this, '音量');
        };
      }
      const speak = createSpeaker(hostWith(Fragile));
      for (const name of NAMES) expect(() => speak(name)).not.toThrow();
      expect(onlyContext().heard).toHaveLength(0);
      broken = false;
      speak('knock');
      expect(onlyContext().heard.length).toBeGreaterThan(0);
    });
  });

  it('默认用 window，调用时才读', () => {
    vi.stubGlobal('window', hostWith(FakeContext));
    createSpeaker()('room');
    expect(onlyContext().heard).toHaveLength(1);
  });
});

describe('开关（SoundProvider、SoundSwitch）', () => {
  /** 套着 Provider 画一次：里面拿到的声音状态，和页头开关的那个按钮。 */
  function inside(store: KeyValueStore | null): { sound: SoundState; click: () => void; html: string } {
    const seen: { sound: SoundState; click: () => void }[] = [];
    function Probe() {
      const sound = useSound();
      const { onClick } = propsOf(onlyElement(SoundSwitch(), 'button'));
      seen.push({
        sound,
        click: () => {
          if (typeof onClick === 'function') onClick();
        },
      });
      return <SoundSwitch />;
    }
    const html = renderToStaticMarkup(
      <SoundProvider store={store}>
        <Probe />
      </SoundProvider>,
    );
    const [one] = seen;
    if (one === undefined || seen.length !== 1) throw new Error('探针应当正好画一次');
    return { ...one, html };
  }

  const zh = PACKS.zh.ui.sound;

  it('默认关着：按钮写着关，关着时要出声也不建 AudioContext', () => {
    vi.stubGlobal('window', hostWith(FakeContext));
    const { sound, html } = inside(memoryStore());
    expect(sound.on).toBe(false);
    expect(html).toBe(`<button type="button" class="sound-switch" aria-pressed="false">${zh.off}</button>`);
    for (const name of NAMES) sound.play(name);
    expect(FakeContext.built).toHaveLength(0);
  });

  it('上次开着：打开页面就是开的，还没出声以前不建 AudioContext', () => {
    vi.stubGlobal('window', hostWith(FakeContext));
    const { sound, html } = inside(memoryStore({ [SOUND_KEY]: 'on' }));
    expect(sound.on).toBe(true);
    expect(html).toBe(`<button type="button" class="sound-switch" aria-pressed="true">${zh.on}</button>`);
    expect(FakeContext.built).toHaveLength(0);
    sound.play('land');
    expect(onlyContext().heard.length).toBeGreaterThan(0);
  });

  it('按一下打开：记下来，马上敲一声，玩家听得见开了', () => {
    const knock = hear('knock');
    FakeContext.built = [];
    vi.stubGlobal('window', hostWith(FakeContext));
    const store = memoryStore();
    inside(store).click();
    expect(store.items.get(SOUND_KEY)).toBe('on');
    expect(onlyContext().heard).toEqual(knock);
    expect(moved, '页面重画成开着').toEqual([true]);
  });

  it('开着时按一下关上：记下来，不再出声，关上的那一下也不响', () => {
    vi.stubGlobal('window', hostWith(FakeContext));
    const store = memoryStore({ [SOUND_KEY]: 'on' });
    const { sound, click } = inside(store);
    click();
    expect(store.items.get(SOUND_KEY)).toBe('off');
    expect(moved, '页面重画成关着').toEqual([false]);
    sound.play('land');
    expect(FakeContext.built).toHaveLength(0);
  });

  it('play 一直是同一个函数：关着画、开着画，依赖都一样，回放和揭晓不会因为拨了开关从头来', () => {
    inside(memoryStore());
    inside(memoryStore({ [SOUND_KEY]: 'on' }));
    const [off, on] = callbacks;
    expect(callbacks).toHaveLength(2);
    expect(on).toEqual(off);
  });

  it('放到一半拨开关：手里还是原来那个 play，开了就响，关了就不响', () => {
    vi.stubGlobal('window', hostWith(FakeContext));
    const { sound } = inside(memoryStore());
    const { play, setOn } = sound;
    play('tick');
    setOn(true);
    const context = onlyContext();
    const knocked = context.heard.length;
    play('tick');
    expect(context.heard).toHaveLength(knocked + 1);
    setOn(false);
    play('tick');
    expect(context.heard).toHaveLength(knocked + 1);
  });

  it.each<[string, KeyValueStore | null]>([
    ['存储写不进', brokenStore],
    ['没有存储', null],
  ])('%s：照样能打开，这次有声音', (_name, store) => {
    vi.stubGlobal('window', hostWith(FakeContext));
    const { sound } = inside(store);
    expect(sound.on).toBe(false);
    expect(() => sound.setOn(true)).not.toThrow();
    expect(onlyContext().heard.length).toBeGreaterThan(0);
  });

  it('浏览器没有声音：开关照样能拨、照样记，不抛错', () => {
    vi.stubGlobal('window', {});
    const store = memoryStore();
    const { sound } = inside(store);
    expect(() => {
      sound.setOn(true);
      for (const name of NAMES) sound.play(name);
    }).not.toThrow();
    expect(store.items.get(SOUND_KEY)).toBe('on');
  });

  it('没套 Provider：关着，拨了、放了都没事', () => {
    const seen: SoundState[] = [];
    function Probe() {
      seen.push(useSound());
      return <SoundSwitch />;
    }
    const html = renderToStaticMarkup(<Probe />);
    expect(html).toContain('aria-pressed="false"');
    const [sound] = seen;
    expect(sound?.on).toBe(false);
    expect(() => {
      sound?.setOn(true);
      sound?.play('knock');
    }).not.toThrow();
  });

  it('用测试语言画，开着、关着都没有中文', () => {
    for (const on of ['on', 'off']) {
      const html = renderToStaticMarkup(
        inTestLanguage(
          <SoundProvider store={memoryStore({ [SOUND_KEY]: on })}>
            <SoundSwitch />
          </SoundProvider>,
        ),
      );
      expect(chineseIn(html)).toEqual([]);
      expect(html).toContain(`[sound.${on}]`);
    }
  });
});
