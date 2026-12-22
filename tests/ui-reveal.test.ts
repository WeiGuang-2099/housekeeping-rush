/**
 * 结论露出来那一下的时间表和关键帧（src/ui/reveal.ts）的单元测试：
 *
 * 1. 盖章（stampTracks）：章从大到小打下来，一段，马上开始，STAMP_MS 毫秒。
 * 2. 结论露出来（revealTracks）：结论从章在图上的位置缩到自己的位置（两个框的中心对上、一样高），到了才打考勤卡的那一格，
 *    别的几块再依次浮上来；量不到位置时结论原地浮上来，时间不变。
 * 3. 每一段的最后一帧都是画出来的样子（不透明、不变形），开始以前停在第一帧（fill 是 backwards），所以随时能跳到结束，放完
 *    不留痕迹（同 src/ui/motion.ts 开头第 1 条）。
 *
 * 坐标和毫秒手算，写在用例里。真的放动画在 src/ui/animate.ts，接在 SettlementScreen.tsx 的 effect 里，这里只查时间表。
 */

import { describe, expect, it } from 'vitest';
import type { Track } from '../src/ui/motion';
import { revealTracks, STAMP_MS, STAMP_POP, stampTracks, type ScreenBox } from '../src/ui/reveal';

/** 章在图上：中心 (300, 200)，高 60。 */
const FROM: ScreenBox = { left: 200, top: 170, width: 200, height: 60 };
/** 结论的标题：中心 (860, 150)，高 40。 */
const TO: ScreenBox = { left: 760, top: 130, width: 200, height: 40 };
const RISING = ['.a', '.b', '.c'];

/** 一段动画的最后一帧。 */
function lastFrame(track: Track): Keyframe {
  const frame = track.keyframes.at(-1);
  if (frame === undefined) throw new Error('没有关键帧');
  return frame;
}

/** 第 index 段。 */
function trackAt(tracks: readonly Track[], index: number): Track {
  const track = tracks[index];
  if (track === undefined) throw new Error(`没有第 ${index} 段`);
  return track;
}

describe('盖章', () => {
  it('一段，给要盖的章：从大到小、从看不见到看得见，马上开始，不到 150 毫秒', () => {
    expect(stampTracks('.race-stamp')).toEqual([
      { target: '.race-stamp', keyframes: STAMP_POP, delay: 0, duration: STAMP_MS, easing: 'ease-in', fill: 'backwards' },
    ]);
    expect(STAMP_MS).toBeLessThan(150);
    const [first, last] = STAMP_POP;
    expect(first).toEqual({ opacity: 0, transform: 'scale(1.6)' });
    expect(last).toEqual({ opacity: 1, transform: 'scale(1)' });
  });
});

describe('结论露出来', () => {
  const tracks = revealTracks({ target: 'h2', from: FROM, to: TO }, '.punch', RISING);

  it('先后：结论、考勤卡的那一格、依次浮上来的几块（照给的顺序）', () => {
    expect(tracks.map(({ target }) => target)).toEqual(['h2', '.punch', '.a', '.b', '.c']);
  });

  it('结论从章的位置来：中心从 (860, 150) 挪到 (300, 200)，是左 560、下 50，高 40 放大 1.5 倍成 60；缩到自己的位置', () => {
    const [start, end] = trackAt(tracks, 0).keyframes;
    expect(start?.transform).toBe('translate(-560px, 50px) scale(1.5)');
    expect(end).toEqual({ opacity: 1, transform: 'none' });
  });

  it('两个框一样大、位置相同时不动也不缩放', () => {
    const [start] = trackAt(revealTracks({ target: 'h2', from: TO, to: TO }, '.punch', []), 0).keyframes;
    expect(start?.transform).toBe('translate(0px, 0px) scale(1)');
  });

  it('框不一样宽也照中心对：宽 100 的框，中心在左边加 50', () => {
    const from: ScreenBox = { left: 0, top: 0, width: 100, height: 20 };
    const to: ScreenBox = { left: 0, top: 0, width: 40, height: 10 };
    const [start] = trackAt(revealTracks({ target: 'h2', from, to }, '.punch', []), 0).keyframes;
    expect(start?.transform).toBe('translate(30px, 5px) scale(2)');
  });

  it('自己的位置高是 0（还没排版）时不缩放，免得除以 0', () => {
    const flat: ScreenBox = { left: 760, top: 150, width: 200, height: 0 };
    const [start] = trackAt(revealTracks({ target: 'h2', from: FROM, to: flat }, '.punch', []), 0).keyframes;
    expect(start?.transform).toBe('translate(-560px, 50px) scale(1)');
  });

  it.each([
    ['章的位置', { from: null, to: TO }],
    ['结论自己的位置', { from: FROM, to: null }],
  ])('量不到%s：结论原地浮上来，和别的几块一样；时间不变', (_name, boxes) => {
    const plain = revealTracks({ target: 'h2', ...boxes }, '.punch', RISING);
    expect(trackAt(plain, 0).keyframes).toEqual(trackAt(plain, 2).keyframes);
    expect(plain.map(({ delay, duration }) => [delay, duration])).toEqual(tracks.map(({ delay, duration }) => [delay, duration]));
  });

  it('时间：结论马上动；它一到，考勤卡的那一格就打下（和盖章一样快）；别的几块在那以后，隔一样久一块接一块', () => {
    const [heading, punch, ...rising] = tracks;
    if (heading === undefined || punch === undefined) throw new Error('少了结论或者考勤卡');
    expect(heading.delay).toBe(0);
    expect(punch.delay).toBe(heading.duration);
    expect(punch).toMatchObject({ keyframes: STAMP_POP, duration: STAMP_MS });
    const delays = rising.map(({ delay }) => delay);
    expect(delays[0]).toBeGreaterThan(punch.delay);
    const steps = delays.slice(1).map((delay, index) => delay - (delays[index] ?? 0));
    expect(new Set(steps).size).toBe(1);
    expect(steps[0]).toBeGreaterThan(0);
    // 五块（结算页最多这么多）都浮完也不到一秒半，不让人等。
    const five = revealTracks({ target: 'h2', from: FROM, to: TO }, '.punch', ['1', '2', '3', '4', '5']);
    expect(Math.max(...five.map(({ delay, duration }) => delay + duration))).toBeLessThan(1500);
  });

  it('每一段：开始以前停在第一帧（backwards），第一帧看得出还没到，最后一帧就是画出来的样子', () => {
    for (const track of [...tracks, ...stampTracks('.race-stamp')]) {
      expect(track.fill, track.target).toBe('backwards');
      expect(track.keyframes, track.target).toHaveLength(2);
      expect(Number(track.keyframes[0]?.opacity), track.target).toBeLessThan(1);
      const last = lastFrame(track);
      expect(last.opacity, track.target).toBe(1);
      expect(['none', 'scale(1)'], track.target).toContain(last.transform);
    }
  });

  it('没有要浮上来的块时只有结论和考勤卡两段；每次返回新的数组', () => {
    expect(revealTracks({ target: 'h2', from: FROM, to: TO }, '.punch', [])).toHaveLength(2);
    expect(stampTracks('.x')).not.toBe(stampTracks('.x'));
  });
});
