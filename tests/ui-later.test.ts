/**
 * src/ui/later.ts 的 afterPaint：浏览器对象换成假的 FrameHost（帧和计时器都记在表里，由测试手动让它们到点），查：
 *
 * 1. 调用时只排了一帧，没排计时器，run 没跑。
 * 2. 帧到了才在帧里排一个 0 毫秒的计时器，run 还没跑；计时器到了 run 跑一次，之后什么也不剩。
 * 3. 取消的两种时机：帧还没到（取消这一帧，之后既不排计时器也不跑 run）；帧到了、计时器还没到（取消这个计时器，run 不跑）。
 *    run 跑过以后再取消什么也不发生。两次 afterPaint 各管各的。
 * 4. 默认的 host 是 window（vi.stubGlobal 换成假的）。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterPaint, type FrameHost } from '../src/ui/later';

/** 假的帧和计时器：排上的记在表里，测试调 frame()、timers() 让它们到点；取消的从表里拿掉，调用都记在 calls 里。 */
function fakeFrames() {
  let next = 1;
  const frames = new Map<number, (time: number) => void>();
  const timers = new Map<number, { readonly callback: () => void; readonly delay: number }>();
  const calls: string[] = [];
  const host: FrameHost = {
    requestAnimationFrame(callback) {
      const handle = next++;
      frames.set(handle, callback);
      calls.push(`requestAnimationFrame ${handle}`);
      return handle;
    },
    cancelAnimationFrame(handle) {
      frames.delete(handle);
      calls.push(`cancelAnimationFrame ${handle}`);
    },
    setTimeout(callback, delay) {
      const handle = next++;
      timers.set(handle, { callback, delay });
      calls.push(`setTimeout ${handle} ${delay}`);
      return handle;
    },
    clearTimeout(handle) {
      timers.delete(handle);
      calls.push(`clearTimeout ${handle}`);
    },
  };
  return {
    host,
    calls,
    pending: () => ({ frames: frames.size, timers: [...timers.values()].map((timer) => timer.delay) }),
    /** 排上的帧都到了（按排的顺序）。 */
    frame(): void {
      const due = [...frames.entries()];
      frames.clear();
      for (const [, callback] of due) callback(16);
    },
    /** 排上的计时器都到了（按排的顺序）。 */
    timers(): void {
      const due = [...timers.entries()];
      timers.clear();
      for (const [, timer] of due) timer.callback();
    },
  };
}

describe('afterPaint', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('调用时只排了一帧：没排计时器，run 没跑', () => {
    const fake = fakeFrames();
    const run = vi.fn();
    afterPaint(run, fake.host);
    expect(fake.pending()).toEqual({ frames: 1, timers: [] });
    expect(fake.calls).toEqual(['requestAnimationFrame 1']);
    expect(run).not.toHaveBeenCalled();
  });

  it('帧到了才在帧里排一个 0 毫秒的计时器，run 还没跑；计时器到了 run 跑一次，之后什么也不剩', () => {
    const fake = fakeFrames();
    const run = vi.fn();
    afterPaint(run, fake.host);
    fake.frame();
    expect(fake.pending()).toEqual({ frames: 0, timers: [0] });
    expect(run).not.toHaveBeenCalled();
    fake.timers();
    expect(run).toHaveBeenCalledTimes(1);
    expect(fake.pending()).toEqual({ frames: 0, timers: [] });
    expect(fake.calls).toEqual(['requestAnimationFrame 1', 'setTimeout 2 0']);
  });

  it('帧还没到就取消：取消的是这一帧，之后既不排计时器也不跑 run', () => {
    const fake = fakeFrames();
    const run = vi.fn();
    const cancel = afterPaint(run, fake.host);
    cancel();
    expect(fake.calls).toEqual(['requestAnimationFrame 1', 'cancelAnimationFrame 1']);
    fake.frame();
    fake.timers();
    expect(run).not.toHaveBeenCalled();
    expect(fake.pending()).toEqual({ frames: 0, timers: [] });
  });

  it('帧到了、计时器还没到时取消：取消的是这个计时器，run 不跑', () => {
    const fake = fakeFrames();
    const run = vi.fn();
    const cancel = afterPaint(run, fake.host);
    fake.frame();
    cancel();
    expect(fake.calls).toEqual(['requestAnimationFrame 1', 'setTimeout 2 0', 'cancelAnimationFrame 1', 'clearTimeout 2']);
    fake.timers();
    expect(run).not.toHaveBeenCalled();
    expect(fake.pending()).toEqual({ frames: 0, timers: [] });
  });

  it('run 跑过以后再取消：不抛错，run 只跑过一次，也不再排什么', () => {
    const fake = fakeFrames();
    const run = vi.fn();
    const cancel = afterPaint(run, fake.host);
    fake.frame();
    fake.timers();
    expect(() => cancel()).not.toThrow();
    expect(() => cancel()).not.toThrow();
    expect(run).toHaveBeenCalledTimes(1);
    expect(fake.pending()).toEqual({ frames: 0, timers: [] });
  });

  it('两次 afterPaint 各管各的：取消第一次，第二次照样跑', () => {
    const fake = fakeFrames();
    const first = vi.fn();
    const second = vi.fn();
    const cancelFirst = afterPaint(first, fake.host);
    afterPaint(second, fake.host);
    fake.frame();
    cancelFirst();
    fake.timers();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('默认的 host 是 window：调用时才读（换成假的 window 以后用的就是它）', () => {
    const fake = fakeFrames();
    vi.stubGlobal('window', fake.host);
    const run = vi.fn();
    afterPaint(run);
    expect(fake.calls).toEqual(['requestAnimationFrame 1']);
    fake.frame();
    expect(fake.calls).toEqual(['requestAnimationFrame 1', 'setTimeout 2 0']);
    fake.timers();
    expect(run).toHaveBeenCalledTimes(1);
    const cancel = afterPaint(vi.fn());
    cancel();
    expect(fake.calls.slice(2)).toEqual(['requestAnimationFrame 3', 'cancelAnimationFrame 3']);
  });
});
