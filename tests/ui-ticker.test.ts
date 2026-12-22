/**
 * 按时间推进的那一个胶水文件（src/ui/ticker.ts 的 startTicker）：下班回放和慢慢开的那扇门都靠它。浏览器对象换成假的
 * TickerHost，排上的帧记在表里，由测试手动让它们在给定的时刻到。查：
 *
 * 1. 开始时只要一帧，什么也没画；第一帧是第 0 毫秒，不管那时候的钟走到几点；以后照两帧隔了多久往前走。
 * 2. 两帧隔得太久（切到后台又回来）只算 LONGEST_FRAME，倒着走的钟不往回退。
 * 3. 放满就停：最后一帧正好是 duration，接着叫一次 onEnd，不再要下一帧。
 * 4. 停下：取消正等着的那一帧，以后哪个都不叫；停几次、放完了再停、在 onFrame 里停都一样。两个各管各的。
 * 5. 默认的 host 是 window，调用时才读。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { LONGEST_FRAME, startTicker, type TickerHost } from '../src/ui/ticker';

/** 假的帧：排上的记在表里，frame(time) 让它们在 time 到点；取消的从表里拿掉，要帧、取消都记在 calls 里。 */
function fakeFrames() {
  let next = 1;
  const frames = new Map<number, (time: number) => void>();
  const calls: string[] = [];
  const host: TickerHost = {
    requestAnimationFrame(callback) {
      const handle = next++;
      frames.set(handle, callback);
      calls.push(`要 ${handle}`);
      return handle;
    },
    cancelAnimationFrame(handle) {
      frames.delete(handle);
      calls.push(`取消 ${handle}`);
    },
  };
  return {
    host,
    calls,
    waiting: () => frames.size,
    /** 排上的帧都在 time 到了（按排的顺序）。 */
    frame(...times: number[]): void {
      for (const time of times) {
        const due = [...frames.values()];
        frames.clear();
        for (const callback of due) callback(time);
      }
    },
  };
}

/** 起一个，两个回调按先后记在 told 里：一帧记毫秒数，放完记 end。 */
function started(duration: number, fake = fakeFrames()) {
  const told: (number | 'end')[] = [];
  const stop = startTicker(
    duration,
    (ms) => told.push(ms),
    () => told.push('end'),
    fake.host,
  );
  return { ...fake, told, stop };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('往前走', () => {
  it('开始时只要一帧，什么也没叫', () => {
    const { calls, told } = started(1000);
    expect(calls).toEqual(['要 1']);
    expect(told).toEqual([]);
  });

  it('第一帧是第 0 毫秒，不管那时的钟是几点；以后照两帧隔了多久加，每一帧再要下一帧', () => {
    const { calls, told, frame } = started(1000);
    frame(73_000, 73_016, 73_049, 73_050);
    expect(told).toEqual([0, 16, 49, 50]);
    expect(calls).toEqual(['要 1', '要 2', '要 3', '要 4', '要 5']);
  });

  it('两帧隔得太久只算 100 毫秒，不补；正好 100 毫秒照算', () => {
    expect(LONGEST_FRAME).toBe(100);
    const { told, frame } = started(1000);
    frame(0, 100, 201, 60_201, 60_211);
    expect(told).toEqual([0, 100, 200, 300, 310]);
  });

  it('钟往回跳：停在原地，不倒退，以后从新的时刻接着算', () => {
    const { told, frame } = started(1000);
    frame(500, 540, 300, 330);
    expect(told).toEqual([0, 40, 40, 70]);
  });
});

describe('放满', () => {
  it('最后一帧正好是 duration，不超过；接着叫一次 onEnd，不再要下一帧', () => {
    const { calls, told, frame, waiting } = started(150);
    frame(0, 90, 170, 250, 330);
    expect(told).toEqual([0, 90, 150, 'end']);
    expect(waiting()).toBe(0);
    expect(calls).toEqual(['要 1', '要 2', '要 3']);
  });

  it('差 1 毫秒还没放满，再来一帧才停', () => {
    const { told, frame } = started(91);
    frame(0, 90, 91);
    expect(told).toEqual([0, 90, 91, 'end']);
  });

  it('时长是 0：第一帧就放完', () => {
    const { told, frame } = started(0);
    frame(1234);
    expect(told).toEqual([0, 'end']);
  });
});

describe('停下', () => {
  it('第一帧还没到就停：取消的是这一帧；就算浏览器照样给了这一帧，也什么都不叫', () => {
    const { host } = fakeFrames();
    let late: ((time: number) => void) | null = null;
    const ignoring: TickerHost = {
      requestAnimationFrame: (callback) => {
        late = callback;
        return host.requestAnimationFrame(callback);
      },
      cancelAnimationFrame: host.cancelAnimationFrame,
    };
    const onFrame = vi.fn();
    const onEnd = vi.fn();
    startTicker(100, onFrame, onEnd, ignoring)();
    (late as ((time: number) => void) | null)?.(0);
    expect(onFrame).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('放到一半停：取消的是正等着的那一帧，以后不画也不结束；再停一次也没事', () => {
    const { calls, told, frame, stop, waiting } = started(1000);
    frame(0, 50);
    stop();
    expect(calls).toEqual(['要 1', '要 2', '要 3', '取消 3']);
    expect(waiting()).toBe(0);
    frame(100, 2000);
    expect(() => stop()).not.toThrow();
    expect(told).toEqual([0, 50]);
  });

  it('在 onFrame 里停（画到一半组件换掉了）：不再要下一帧；正好是最后一帧也不叫 onEnd', () => {
    for (const duration of [1000, 0]) {
      const fake = fakeFrames();
      const onEnd = vi.fn();
      const onFrame = vi.fn(() => {
        stop();
      });
      const stop = startTicker(duration, onFrame, onEnd, fake.host);
      fake.frame(0, 100, 200);
      expect(onFrame, `时长 ${duration}`).toHaveBeenCalledTimes(1);
      expect(onEnd, `时长 ${duration}`).not.toHaveBeenCalled();
      expect(fake.waiting()).toBe(0);
    }
  });

  it('放完了再停：不抛错，onEnd 还是只叫过一次', () => {
    const { told, frame, stop } = started(50);
    frame(0, 60);
    expect(() => stop()).not.toThrow();
    frame(120);
    expect(told).toEqual([0, 50, 'end']);
  });

  it('两个各管各的：停了一个，另一个照样走', () => {
    const fake = fakeFrames();
    const first = started(1000, fake);
    const second = started(1000, fake);
    fake.frame(0, 30);
    first.stop();
    fake.frame(60);
    expect(first.told).toEqual([0, 30]);
    expect(second.told).toEqual([0, 30, 60]);
  });
});

describe('默认的 host', () => {
  it('是 window，调用时才读：换成假的以后用的就是它', () => {
    const fake = fakeFrames();
    vi.stubGlobal('window', fake.host);
    const onFrame = vi.fn();
    const stop = startTicker(100, onFrame, vi.fn());
    expect(fake.calls).toEqual(['要 1']);
    fake.frame(0);
    expect(onFrame).toHaveBeenCalledExactlyOnceWith(0);
    stop();
    expect(fake.calls).toEqual(['要 1', '要 2', '取消 2']);
  });
});
