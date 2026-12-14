/**
 * 先画再算：App 在结算页画到屏幕上以后再算事后看（docs/DESIGN.md 的"事后看"：逐段搜计划在桌面上中位数约 50 毫秒，
 * 手机上估计要三四倍，结算页先画出来，事后看那一块先写"正在算"）。
 *
 * 1. afterPaint 在下一帧的 requestAnimationFrame 里排一个 0 毫秒的 setTimeout，run 在计时器里跑：requestAnimationFrame
 *    的回调在浏览器画下一帧之前跑，从里面排的计时器要等这一帧画完才轮到，所以 run 跑的时候，刚提交的结算页已经画出来了。
 *    只用 setTimeout 不够：计时器可能赶在这一帧画之前跑，run 一卡，结算页就跟着晚出来。
 * 2. 返回取消的函数（App 的 effect 拿它当清理）：帧还没到就取消这一帧，帧到了、计时器还没到就取消计时器，run 不会再跑；
 *    run 跑过以后再取消什么也不发生。
 * 3. 浏览器对象由参数传进来（FrameHost，只列用到的四个方法，默认是 window）。默认值在调用时才求，所以在 Node 里导入这个
 *    文件不出错；测试传一个假的。src/ui 和 App.tsx 里碰浏览器全局对象的只有几个胶水文件（tests/ui-boundary.test.ts 的
 *    第 7 条），这里是"画完以后"的那一个。只在 effect 里调用，渲染时不调用。
 */

/** 用到的那一小部分 window。 */
export interface FrameHost {
  requestAnimationFrame(callback: (time: number) => void): number;
  cancelAnimationFrame(handle: number): void;
  setTimeout(callback: () => void, delay: number): number;
  clearTimeout(handle: number): void;
}

/** 等这一帧画完再跑 run（见文件开头第 1 条），返回取消的函数（第 2 条）。 */
export function afterPaint(run: () => void, host: FrameHost = window): () => void {
  let timer: number | null = null;
  const frame = host.requestAnimationFrame(() => {
    timer = host.setTimeout(run, 0);
  });
  return () => {
    host.cancelAnimationFrame(frame);
    if (timer !== null) host.clearTimeout(timer);
  };
}
