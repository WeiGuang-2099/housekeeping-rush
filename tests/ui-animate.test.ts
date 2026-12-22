/**
 * 动效在浏览器这一侧的胶水（src/ui/animate.ts）的测试：用假的 window、根元素和元素，查放了哪几段、减少动态效果时不放、
 * 抛错时跳过、点一下或按一下键就放到结束并撤掉监听、动画都放完了也撤掉监听，返回的函数调几次都一样。
 * prefersStill（系统设没设减少动态效果，问不出来当设了）和 onNextInput（下一次点或者按键时调一次，跳过慢慢开的那扇门用它）单独查。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  onNextInput,
  playMotion,
  prefersStill,
  REDUCED_MOTION,
  type MotionAnimation,
  type MotionHost,
  type MotionRoot,
  type SkipEvent,
  type SkipListener,
} from '../src/ui/animate';
import type { Track } from '../src/ui/motion';
import { deepFreeze } from './helpers/play';

/** 假的动画：记着放到结束了几次，finished 由测试来了结（放完了，或者 cancelled 为 true 时被取消、拒绝）。 */
interface FakeAnimation extends MotionAnimation {
  readonly target: string;
  readonly keyframes: Keyframe[];
  readonly options: KeyframeAnimationOptions;
  finishCalls: number;
  settle(cancelled?: boolean): void;
}

/** 假的根元素：选择器到元素个数；animate 记下放的每一段；选择器在 broken 里的抛错，元素名在 failing 里的放的时候抛错。 */
function fakeRoot(counts: Readonly<Record<string, number>>, broken: readonly string[] = [], failing: readonly string[] = []) {
  const animations: FakeAnimation[] = [];
  const root: MotionRoot = {
    querySelectorAll(selectors: string) {
      if (broken.includes(selectors)) throw new Error(`不认识 ${selectors}`);
      return Array.from({ length: counts[selectors] ?? 0 }, (_, index) => ({
        animate(keyframes: Keyframe[], options: KeyframeAnimationOptions): MotionAnimation {
          const name = `${selectors}#${index}`;
          if (failing.includes(name)) throw new Error(`放不出 ${name}`);
          let settle = (_cancelled: boolean): void => undefined;
          const finished = new Promise<unknown>((resolve, reject) => {
            settle = (cancelled) => (cancelled ? reject(new Error(`取消了 ${name}`)) : resolve(undefined));
          });
          const animation: FakeAnimation = {
            target: name,
            keyframes,
            options,
            finishCalls: 0,
            finished,
            settle: (cancelled = false) => settle(cancelled),
            finish() {
              this.finishCalls++;
              if (failing.includes(`${name}:finish`)) throw new Error(`放不到结束 ${name}`);
            },
          };
          animations.push(animation);
          return animation;
        },
      }));
    },
  };
  return { root, animations };
}

/**
 * 假的 window：系统设没设减少动态效果；document 上的监听器按事件名存，捕获阶段的才算；removed 记下每一次撤监听。
 * fire 派发一个事件，event 是交给监听器的那个对象（按键的 repeat 是自动重复，点没有这一项）。
 */
function fakeHost(reduce: boolean | 'throws' = false) {
  const listeners = new Map<SkipEvent, Set<SkipListener>>();
  const queries: string[] = [];
  const removed: SkipEvent[] = [];
  const host: MotionHost = {
    matchMedia(query: string) {
      queries.push(query);
      if (reduce === 'throws') throw new Error('没有 matchMedia');
      return { matches: reduce };
    },
    document: {
      addEventListener(type, listener, capture) {
        expect(capture).toBe(true);
        const set = listeners.get(type) ?? new Set();
        set.add(listener);
        listeners.set(type, set);
      },
      removeEventListener(type, listener, capture) {
        expect(capture).toBe(true);
        removed.push(type);
        listeners.get(type)?.delete(listener);
      },
    },
  };
  const fire = (type: SkipEvent, event: { readonly repeat?: boolean } = type === 'keydown' ? { repeat: false } : {}): void => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener(event);
  };
  const count = (): number => [...listeners.values()].reduce((sum, set) => sum + set.size, 0);
  return { host, fire, count, queries, removed };
}

/** 时间轴的指针：竖线和圆点两个元素，用一个选择器找（motion.ts）。 */
const HAND = '.tl-now, .tl-now-dot';

const TRACKS: readonly Track[] = deepFreeze([
  {
    target: '.fp-you',
    keyframes: [
      { offset: 0, transform: 'translate(-10px, 0px)' },
      { offset: 1, transform: 'translate(0px, 0px)' },
    ],
    delay: 0,
    duration: 160,
    easing: 'linear',
    fill: 'none',
  },
  {
    target: '.ab-result[data-result="opened"]',
    keyframes: [{ clipPath: 'inset(0% 100% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)' }],
    delay: 160,
    duration: 200,
    easing: 'ease-out',
    fill: 'backwards',
  },
  {
    target: HAND,
    keyframes: [
      { offset: 0, left: '0%' },
      { offset: 1, left: '3%' },
    ],
    delay: 0,
    duration: 280,
    easing: 'linear',
    fill: 'none',
  },
]);

/** 等 promise 的回调都跑完。 */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('放哪几段', () => {
  it('每一段在根元素里按选择器找，找到几个放几个，关键帧和时间原样交给 animate；找不到的不放', () => {
    const { root, animations } = fakeRoot({ '.fp-you': 1, [HAND]: 2 });
    const { host, queries } = fakeHost();
    playMotion(root, TRACKS, host);
    expect(queries).toEqual([REDUCED_MOTION]);
    expect(REDUCED_MOTION).toBe('(prefers-reduced-motion: reduce)');
    expect(animations.map((animation) => animation.target)).toEqual(['.fp-you#0', `${HAND}#0`, `${HAND}#1`]);
    const [you] = animations;
    expect(you?.keyframes).toEqual(TRACKS[0]?.keyframes);
    expect(you?.options).toEqual({ delay: 0, duration: 160, easing: 'linear', fill: 'none' });
    expect(animations[1]?.options).toEqual({ delay: 0, duration: 280, easing: 'linear', fill: 'none' });
    // 还没轮到的先藏着（backwards）也原样交过去：不然那一句一开始就在，到时候再闪一下。
    const late = fakeRoot({ '.ab-result[data-result="opened"]': 1 });
    playMotion(late.root, TRACKS, fakeHost().host);
    expect(late.animations.map((animation) => animation.options)).toEqual([{ delay: 160, duration: 200, easing: 'ease-out', fill: 'backwards' }]);
  });

  it('交出去的关键帧是新的对象（浏览器可以改它们），深度冻结的 Track 照样能放，放完原样不动', () => {
    const { root, animations } = fakeRoot({ '.fp-you': 1 });
    playMotion(root, TRACKS, fakeHost().host);
    const [you] = animations;
    expect(you?.keyframes[0]).not.toBe(TRACKS[0]?.keyframes[0]);
    expect(Object.isFrozen(you?.keyframes[0])).toBe(false);
    expect(Object.isFrozen(TRACKS[0]?.keyframes[0])).toBe(true);
  });

  it('系统设了减少动态效果：一段都不放，不挂监听；问不出来（matchMedia 抛错）也当设了', () => {
    for (const reduce of [true, 'throws'] as const) {
      const { root, animations } = fakeRoot({ '.fp-you': 1, [HAND]: 2 });
      const { host, count } = fakeHost(reduce);
      const stop = playMotion(root, TRACKS, host);
      expect(animations, String(reduce)).toEqual([]);
      expect(count()).toBe(0);
      expect(() => stop()).not.toThrow();
    }
  });

  it('没有一段、一个元素都找不到：不放，不挂监听，连减少动态效果都不用问', () => {
    const empty = fakeHost();
    playMotion(fakeRoot({}).root, [], empty.host);
    expect([empty.queries, empty.count()]).toEqual([[], 0]);
    const missing = fakeHost();
    playMotion(fakeRoot({}).root, TRACKS, missing.host);
    expect(missing.count()).toBe(0);
  });

  it('找元素抛错的那一段跳过，放的时候抛错的那个元素跳过，别的照放', () => {
    const { root, animations } = fakeRoot(
      { '.fp-you': 1, '.ab-result[data-result="opened"]': 1, [HAND]: 2 },
      ['.fp-you'],
      [`${HAND}#0`],
    );
    const { host, count } = fakeHost();
    playMotion(root, TRACKS, host);
    expect(animations.map((animation) => animation.target)).toEqual(['.ab-result[data-result="opened"]#0', `${HAND}#1`]);
    expect(count()).toBe(2);
  });
});

describe('跳到结束', () => {
  it('有动画在放时在 document 上（捕获阶段）听 pointerdown 和 keydown；点一下就把这一步的都放到结束，撤掉监听', () => {
    const { root, animations } = fakeRoot({ '.fp-you': 1, [HAND]: 2 });
    const { host, fire, count } = fakeHost();
    playMotion(root, TRACKS, host);
    expect(count()).toBe(2);
    fire('pointerdown');
    expect(animations.map((animation) => animation.finishCalls)).toEqual([1, 1, 1]);
    expect(count()).toBe(0);
    fire('keydown');
    expect(animations.map((animation) => animation.finishCalls)).toEqual([1, 1, 1]);
  });

  it('按一下键也一样；放到结束时抛错的那一个不挡别的', () => {
    const { root, animations } = fakeRoot({ [HAND]: 2 }, [], [`${HAND}#0:finish`]);
    const { host, fire, count } = fakeHost();
    playMotion(root, TRACKS, host);
    expect(() => fire('keydown')).not.toThrow();
    expect(animations.map((animation) => animation.finishCalls)).toEqual([1, 1]);
    expect(count()).toBe(0);
  });

  it('返回的函数做同一件事，调几次都一样：再调不再放到结束，监听只撤一次；放到结束以后动画了结了也不再撤', async () => {
    const { root, animations } = fakeRoot({ '.fp-you': 1 });
    const { host, count, removed } = fakeHost();
    const stop = playMotion(root, TRACKS, host);
    stop();
    expect(animations.map((animation) => animation.finishCalls)).toEqual([1]);
    expect([count(), removed]).toEqual([0, ['pointerdown', 'keydown']]);
    stop();
    animations[0]?.settle();
    await settled();
    expect(animations.map((animation) => animation.finishCalls)).toEqual([1]);
    expect(removed).toEqual(['pointerdown', 'keydown']);
  });

  it('动画都放完了（finished 都了结了）就撤掉监听，之后点一下、再调返回的函数都不再放到结束；有一个没放完就还听着', async () => {
    const { root, animations } = fakeRoot({ '.fp-you': 1, '.ab-result[data-result="opened"]': 1 });
    const { host, fire, count, removed } = fakeHost();
    const stop = playMotion(root, TRACKS, host);
    animations[0]?.settle();
    await settled();
    expect(count()).toBe(2);
    animations[1]?.settle();
    await settled();
    expect([count(), removed]).toEqual([0, ['pointerdown', 'keydown']]);
    fire('pointerdown');
    stop();
    expect(animations.map((animation) => animation.finishCalls)).toEqual([0, 0]);
    expect(removed).toEqual(['pointerdown', 'keydown']);
  });

  it('被取消的动画（finished 是拒绝的）也算放完了：都了结了就撤掉监听', async () => {
    const { root, animations } = fakeRoot({ '.fp-you': 1, '.ab-result[data-result="opened"]': 1 });
    const { host, count } = fakeHost();
    playMotion(root, TRACKS, host);
    animations[0]?.settle(true);
    animations[1]?.settle();
    await settled();
    expect(count()).toBe(0);
  });

  it('两步接连放：上一步的监听撤掉以后，下一步的照样挂上，各管各的', () => {
    const first = fakeRoot({ '.fp-you': 1 });
    const second = fakeRoot({ '.fp-you': 1 });
    const { host, fire, count } = fakeHost();
    const stop = playMotion(first.root, TRACKS, host);
    stop();
    playMotion(second.root, TRACKS, host);
    expect(count()).toBe(2);
    fire('pointerdown');
    expect([first.animations[0]?.finishCalls, second.animations[0]?.finishCalls]).toEqual([1, 1]);
  });
});

describe('prefersStill：系统设没设减少动态效果', () => {
  it('照 matchMedia 的回答，问的就是那一句媒体查询，每次都重新问（设置可以在玩的时候改）', () => {
    for (const reduce of [true, false]) {
      const { host, queries } = fakeHost(reduce);
      expect(prefersStill(host), String(reduce)).toBe(reduce);
      expect(prefersStill(host), String(reduce)).toBe(reduce);
      expect(queries).toEqual([REDUCED_MOTION, REDUCED_MOTION]);
    }
  });

  it('问不出来（matchMedia 抛错）当设了：门不慢慢开，回放直接给结论', () => {
    expect(prefersStill(fakeHost('throws').host)).toBe(true);
  });
});

describe('onNextInput：下一次点或者按键', () => {
  it.each(['pointerdown', 'keydown'] as const)('%s 来了调一次，两种事件的监听都撤掉，再点再按都不再调', (type) => {
    const { host, fire, count } = fakeHost();
    const callback = vi.fn();
    onNextInput(callback, host);
    expect([count(), callback.mock.calls.length]).toEqual([2, 0]);
    fire(type);
    expect([count(), callback.mock.calls.length]).toEqual([0, 1]);
    fire('pointerdown');
    fire('keydown');
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('按住不放的自动重复不算（确认那一下 Enter 还没松开时门不会立刻被跳过），松开再按才算；点不看这一项', () => {
    const { host, fire, count } = fakeHost();
    const callback = vi.fn();
    onNextInput(callback, host);
    fire('keydown', { repeat: true });
    fire('keydown', { repeat: true });
    expect([count(), callback.mock.calls.length]).toEqual([2, 0]);
    fire('keydown', { repeat: false });
    expect([count(), callback.mock.calls.length]).toEqual([0, 1]);
  });

  it('先撤监听再调：callback 里又听下一次，新挂上的留着，抛错也不留下旧的', () => {
    const { host, fire, count } = fakeHost();
    const second = vi.fn();
    const seen: number[] = [];
    onNextInput(() => {
      seen.push(count());
      onNextInput(second, host);
    }, host);
    fire('pointerdown');
    expect([seen, count(), second.mock.calls.length]).toEqual([[0], 2, 0]);
    fire('pointerdown');
    expect([count(), second.mock.calls.length]).toEqual([0, 1]);

    onNextInput(() => {
      throw new Error('测试：callback 抛错');
    }, host);
    expect(() => fire('keydown')).toThrow('callback 抛错');
    expect(count()).toBe(0);
  });

  it('返回的函数撤掉两种监听，之后点、按都不调；调几次、听到以后再调都不出错，也不碰别人挂的监听', () => {
    const { host, fire, count } = fakeHost();
    const callback = vi.fn();
    const other = vi.fn();
    const stop = onNextInput(callback, host);
    onNextInput(other, host);
    expect(count()).toBe(4);
    stop();
    stop();
    expect(count()).toBe(2);
    fire('keydown');
    expect([callback.mock.calls.length, other.mock.calls.length]).toEqual([0, 1]);

    const again = onNextInput(callback, host);
    fire('pointerdown');
    expect(() => again()).not.toThrow();
    expect([count(), callback.mock.calls.length]).toEqual([0, 1]);
  });
});

describe('不给 host 时用调用那一刻的 window', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('playMotion、prefersStill、onNextInput 都是', () => {
    const { host, fire, count, queries } = fakeHost();
    vi.stubGlobal('window', host);
    expect(prefersStill()).toBe(false);
    expect(queries).toEqual([REDUCED_MOTION]);
    const { root, animations } = fakeRoot({ '.fp-you': 1 });
    playMotion(root, TRACKS);
    expect([animations.length, count()]).toEqual([1, 2]);
    const callback = vi.fn();
    onNextInput(callback);
    expect(count()).toBe(4);
    fire('pointerdown');
    expect([animations[0]?.finishCalls, callback.mock.calls.length, count()]).toEqual([1, 1, 0]);
  });
});
