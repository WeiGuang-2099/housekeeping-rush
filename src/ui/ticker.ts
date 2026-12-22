/**
 * 下班回放和慢慢开的那扇门按时间推进（docs/DESIGN.md 的"成败"）：每一帧把放了多少毫秒交给 onFrame，放满 duration 就停下、
 * 调一次 onEnd。画什么由收到毫秒数的那一边定（回放是 replay.ts、RaceMap.tsx，门是 door.ts、DoorReveal.tsx），这里只管时间。
 *
 * 1. 浏览器对象由参数传进来（TickerHost，只列用到的两个方法，默认是 window）。默认值在调用时才求，所以在 Node 里导入这个
 *    文件不出错；测试传一个假的。src/ui 和 App.tsx 里碰浏览器全局对象的只有几个胶水文件（tests/ui-boundary.test.ts 的
 *    第 7 条），这里是逐帧的那一个。只在 effect 里调用，渲染时不调用。
 * 2. 毫秒数照帧自己的时刻（requestAnimationFrame 交来的那个）算，从第一帧起数：页面切到后台时浏览器不给帧，回来接着放，
 *    中间那一段算一帧，不补。补了就会一下跳到结尾，最后那一段悬念就没了：所以两帧隔得太久（超过 LONGEST_FRAME）只算
 *    LONGEST_FRAME。
 * 3. 返回停下的函数：不再调 onFrame、onEnd，调几次都一样。
 */

/** 用到的那一小部分 window。 */
export interface TickerHost {
  requestAnimationFrame(callback: (time: number) => void): number;
  cancelAnimationFrame(handle: number): void;
}

/** 两帧之间最多算这么多毫秒。 */
export const LONGEST_FRAME = 100;

/** 从头放 duration 毫秒（文件开头）。 */
export function startTicker(
  duration: number,
  onFrame: (ms: number) => void,
  onEnd: () => void,
  host: TickerHost = window,
): () => void {
  let stopped = false;
  let passed = 0;
  let previous: number | null = null;
  let handle = host.requestAnimationFrame(frame);
  function frame(time: number): void {
    if (stopped) return;
    if (previous !== null) passed += Math.min(LONGEST_FRAME, Math.max(0, time - previous));
    previous = time;
    onFrame(Math.min(passed, duration));
    if (stopped) return;
    if (passed >= duration) {
      stopped = true;
      onEnd();
      return;
    }
    handle = host.requestAnimationFrame(frame);
  }
  return () => {
    stopped = true;
    host.cancelAnimationFrame(handle);
  };
}
