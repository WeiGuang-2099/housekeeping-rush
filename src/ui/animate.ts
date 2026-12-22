/**
 * 动效在浏览器这一侧的胶水：把 motion.ts 排好的几段动画用 Web Animations（Element.animate）放出来；动的时候点哪里、
 * 按什么键都直接跳到结束（docs/DESIGN.md 美术方向的"动效"）。时间表和关键帧都在 motion.ts，这里不排时间。
 *
 * 1. 浏览器对象由参数传进来（MotionHost，只列用到的：matchMedia 和 document 上的监听，默认是 window）。默认值在调用时才求，
 *    所以在 Node 里导入这个文件不出错；测试传一个假的。src/ui 和 App.tsx 里碰浏览器全局对象的只有几个胶水文件
 *    （tests/ui-boundary.test.ts 的第 7 条），这里是动效的那一个。只在 effect 里调用（ShiftScreen.tsx），渲染时不调用。
 * 2. 系统设了减少动态效果（prefers-reduced-motion: reduce）就一段都不放；问不出来（matchMedia 抛错）也当设了，不动。
 * 3. 每一段按选择器在主界面（root）里找元素，找到几个放几个，一个都找不到就不放（开门的房间没有描述时，动作栏不写开门看到）。
 *    找元素、放动画时抛错（浏览器不认某个写法）就跳过这一段：动画只是画面，不能拖垮班次。
 * 4. 跳到结束：有动画在放时，在 document 上听 pointerdown 和 keydown（捕获阶段，比别的处理函数先跑），一来就把这一步的动画
 *    都放到结束（finish），撤掉监听。点的、按的照常生效：班次的状态在确认那一刻就变了，放到结束就是画出来的样子
 *    （motion.ts 开头第 1 条）。动画都放完了也撤掉监听。
 * 5. 返回的函数做同一件事（放到结束、撤掉监听），调几次都一样：撤掉监听以后（跳过了、都放完了）再调什么也不做。
 *    ShiftScreen 拿它当 effect 的清理，下一步确认了、换了一班、离开主界面时，上一步的动画不留到下一步。一段都没放时返回
 *    什么也不做的函数。动画被取消（finished 是拒绝的）也算放完了。
 * 6. onNextInput 单独听一次：下一次点或者按键（按住不放的自动重复不算）调一次 callback，听的地方和跳到结束一样。定成败的
 *    那扇门（ShiftScreen.tsx）用它跳过。
 */

import type { Track } from './motion';

/** 用到的那一小部分 Animation。 */
export interface MotionAnimation {
  finish(): void;
  readonly finished: Promise<unknown>;
}

/** 用到的那一小部分 Element：放一段动画。 */
export interface MotionTarget {
  animate(keyframes: Keyframe[], options: KeyframeAnimationOptions): MotionAnimation;
}

/** 主界面的根元素：按选择器找元素。 */
export interface MotionRoot {
  querySelectorAll(selectors: string): Iterable<MotionTarget>;
}

/** 跳到结束要听的两种事件。 */
export type SkipEvent = 'pointerdown' | 'keydown';

/** 听跳到结束的函数：只看按键是不是自动重复的（KeyboardEvent 的 repeat，PointerEvent 没有）。 */
export type SkipListener = (event?: { readonly repeat?: boolean }) => void;

/** 用到的那一小部分 window。 */
export interface MotionHost {
  matchMedia(query: string): { readonly matches: boolean };
  readonly document: {
    addEventListener(type: SkipEvent, listener: SkipListener, capture: boolean): void;
    removeEventListener(type: SkipEvent, listener: SkipListener, capture: boolean): void;
  };
}

/** 系统设了减少动态效果的媒体查询。 */
export const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

const SKIP_EVENTS: readonly SkipEvent[] = ['pointerdown', 'keydown'];

/** 在 root 里放 tracks 这几段动画（见文件开头），返回放到结束、撤掉监听的函数。 */
export function playMotion(root: MotionRoot, tracks: readonly Track[], host: MotionHost = window): () => void {
  if (tracks.length === 0 || prefersStill(host)) return () => undefined;
  const running = tracks.flatMap((track) => start(root, track));
  if (running.length === 0) return () => undefined;
  let listening = true;
  const quit = (): void => {
    if (!listening) return;
    listening = false;
    for (const type of SKIP_EVENTS) host.document.removeEventListener(type, skip, true);
  };
  const skip = (): void => {
    if (!listening) return;
    for (const animation of running) finish(animation);
    quit();
  };
  for (const type of SKIP_EVENTS) host.document.addEventListener(type, skip, true);
  void Promise.allSettled(running.map((animation) => animation.finished)).then(quit);
  return skip;
}

/** 下一次点或者按键时调一次 callback（文件开头第 6 条），返回不再听的函数，调几次都一样。 */
export function onNextInput(callback: () => void, host: Pick<MotionHost, 'document'> = window): () => void {
  const stop = (): void => {
    for (const type of SKIP_EVENTS) host.document.removeEventListener(type, listen, true);
  };
  const listen = (event?: { readonly repeat?: boolean }): void => {
    if (event?.repeat === true) return;
    stop();
    callback();
  };
  for (const type of SKIP_EVENTS) host.document.addEventListener(type, listen, true);
  return stop;
}

/** 系统设没设减少动态效果；问不出来当设了（文件开头第 2 条）。结算页的回放也问它，设了就直接给结论。 */
export function prefersStill(host: Pick<MotionHost, 'matchMedia'> = window): boolean {
  try {
    return host.matchMedia(REDUCED_MOTION).matches;
  } catch {
    return true;
  }
}

/** 放一段：root 里找得到的每个元素各放一个；找元素或者放的时候抛错就跳过（文件开头第 3 条）。 */
function start(root: MotionRoot, track: Track): MotionAnimation[] {
  const animations: MotionAnimation[] = [];
  try {
    for (const element of root.querySelectorAll(track.target)) {
      try {
        animations.push(
          element.animate(
            track.keyframes.map((frame) => ({ ...frame })),
            { delay: track.delay, duration: track.duration, easing: track.easing, fill: track.fill },
          ),
        );
      } catch {
        // 这个元素放不出来，别的照放。
      }
    }
  } catch {
    // 选择器找不了元素，这一段不放。
  }
  return animations;
}

/** 放到结束；已经放完的、放不到结束的（浏览器抛错）照原样。 */
function finish(animation: MotionAnimation): void {
  try {
    animation.finish();
  } catch {
    // 放不到结束就留着，它自己会放完。
  }
}
