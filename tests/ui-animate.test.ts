/**
 * 动效在浏览器这一侧的胶水（src/ui/animate.ts）的测试：用假的 window、根元素和元素，查放了哪几段、减少动态效果时不放、
 * 抛错时跳过、点一下或按一下键就放到结束并撤掉监听、动画都放完了也撤掉监听，返回的函数调几次都一样。
 */

import { describe, expect, it } from 'vitest';
import { playMotion, REDUCED_MOTION, type MotionAnimation, type MotionHost, type MotionRoot, type SkipEvent } from '../src/ui/animate';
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

/** 假的 window：系统设没设减少动态效果；document 上的监听器按事件名存，捕获阶段的才算；removed 记下每一次撤监听。 */
function fakeHost(reduce: boolean | 'throws' = false) {
  const listeners = new Map<SkipEvent, Set<() => void>>();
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
  const fire = (type: SkipEvent): void => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener();
  };
  const count = (): number => [...listeners.values()].reduce((sum, set) => sum + set.size, 0);
  return { host, fire, count, queries, removed };
}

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
    target: '.tl-now, .tl-now-dot, .tl-now-label',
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
    const { root, animations } = fakeRoot({ '.fp-you': 1, '.tl-now, .tl-now-dot, .tl-now-label': 3 });
    const { host, queries } = fakeHost();
    playMotion(root, TRACKS, host);
    expect(queries).toEqual([REDUCED_MOTION]);
    expect(REDUCED_MOTION).toBe('(prefers-reduced-motion: reduce)');
    expect(animations.map((animation) => animation.target)).toEqual([
      '.fp-you#0',
      '.tl-now, .tl-now-dot, .tl-now-label#0',
      '.tl-now, .tl-now-dot, .tl-now-label#1',
      '.tl-now, .tl-now-dot, .tl-now-label#2',
    ]);
    const [you] = animations;
    expect(you?.keyframes).toEqual(TRACKS[0]?.keyframes);
    expect(you?.options).toEqual({ delay: 0, duration: 160, easing: 'linear', fill: 'none' });
    expect(animations[1]?.options).toEqual({ delay: 0, duration: 280, easing: 'linear', fill: 'none' });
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
      const { root, animations } = fakeRoot({ '.fp-you': 1, '.tl-now, .tl-now-dot, .tl-now-label': 3 });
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
      { '.fp-you': 1, '.ab-result[data-result="opened"]': 1, '.tl-now, .tl-now-dot, .tl-now-label': 3 },
      ['.fp-you'],
      ['.tl-now, .tl-now-dot, .tl-now-label#1'],
    );
    const { host, count } = fakeHost();
    playMotion(root, TRACKS, host);
    expect(animations.map((animation) => animation.target)).toEqual([
      '.ab-result[data-result="opened"]#0',
      '.tl-now, .tl-now-dot, .tl-now-label#0',
      '.tl-now, .tl-now-dot, .tl-now-label#2',
    ]);
    expect(count()).toBe(2);
  });
});

describe('跳到结束', () => {
  it('有动画在放时在 document 上（捕获阶段）听 pointerdown 和 keydown；点一下就把这一步的都放到结束，撤掉监听', () => {
    const { root, animations } = fakeRoot({ '.fp-you': 1, '.tl-now, .tl-now-dot, .tl-now-label': 3 });
    const { host, fire, count } = fakeHost();
    playMotion(root, TRACKS, host);
    expect(count()).toBe(2);
    fire('pointerdown');
    expect(animations.map((animation) => animation.finishCalls)).toEqual([1, 1, 1, 1]);
    expect(count()).toBe(0);
    fire('keydown');
    expect(animations.map((animation) => animation.finishCalls)).toEqual([1, 1, 1, 1]);
  });

  it('按一下键也一样；放到结束时抛错的那一个不挡别的', () => {
    const { root, animations } = fakeRoot({ '.tl-now, .tl-now-dot, .tl-now-label': 3 }, [], [
      '.tl-now, .tl-now-dot, .tl-now-label#0:finish',
    ]);
    const { host, fire, count } = fakeHost();
    playMotion(root, TRACKS, host);
    expect(() => fire('keydown')).not.toThrow();
    expect(animations.map((animation) => animation.finishCalls)).toEqual([1, 1, 1]);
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
