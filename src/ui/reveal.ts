/**
 * 回放放完、结论露出来的那一下（docs/DESIGN.md 的"成败"第二节）：盖在图上的章缩进右边的结论，考勤卡上打下这一格，别的几块
 * 依次浮上来。纯函数，只排时间和关键帧，放由 animate.ts 的 playMotion（系统设了减少动态效果就不放，点一下、按个键就跳到
 * 结束）。每一段的最后一帧都是画出来的样子（同 motion.ts 开头第 1 条）。
 */

import type { Track } from './motion';

/** 元素在屏幕上的位置，getBoundingClientRect 给的那几个数。 */
export interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** 章盖下来：从大到小，一百多毫秒。考勤卡的那一格也这样打。 */
export const STAMP_POP = [
  { opacity: 0, transform: 'scale(1.6)' },
  { opacity: 1, transform: 'scale(1)' },
] as const;
export const STAMP_MS = 120;
/** 章从图上缩进结论要多久；依次浮上来的几块，第一块等多久、每块差多久、各用多久。 */
const FLIGHT_MS = 340;
const RISE_AFTER = 420;
const RISE_EVERY = 110;
const RISE_MS = 220;

/** 盖章：target 是章的选择器。 */
export function stampTracks(target: string): Track[] {
  return [{ target, keyframes: STAMP_POP, delay: 0, duration: STAMP_MS, easing: 'ease-in', fill: 'backwards' }];
}

/**
 * 结论露出来：heading 从章原来的位置（from）缩到它自己的位置（to），punch 那一格接着打下，rising 依次浮上来。量不到位置
 * （from 或 to 为 null）时结论直接浮上来。
 */
export function revealTracks(
  heading: { readonly target: string; readonly from: ScreenBox | null; readonly to: ScreenBox | null },
  punch: string,
  rising: readonly string[],
): Track[] {
  const { target, from, to } = heading;
  const rise = [
    { opacity: 0, transform: 'translateY(6px)' },
    { opacity: 1, transform: 'none' },
  ];
  return [
    {
      target,
      keyframes:
        from === null || to === null
          ? rise
          : [
              { opacity: 0.35, transform: flight(from, to) },
              { opacity: 1, transform: 'none' },
            ],
      delay: 0,
      duration: FLIGHT_MS,
      easing: 'cubic-bezier(.5, 0, .3, 1)',
      fill: 'backwards',
    },
    { target: punch, keyframes: STAMP_POP, delay: FLIGHT_MS, duration: STAMP_MS, easing: 'ease-in', fill: 'backwards' },
    ...rising.map(
      (each, index): Track => ({
        target: each,
        keyframes: rise,
        delay: RISE_AFTER + index * RISE_EVERY,
        duration: RISE_MS,
        easing: 'ease-out',
        fill: 'backwards',
      }),
    ),
  ];
}

/** 把元素从它自己的位置（to）挪到、放大到 from 那里的变换：两个框的中心对上，一样高。 */
function flight(from: ScreenBox, to: ScreenBox): string {
  const x = from.left + from.width / 2 - (to.left + to.width / 2);
  const y = from.top + from.height / 2 - (to.top + to.height / 2);
  const scale = to.height > 0 ? from.height / to.height : 1;
  return `translate(${x}px, ${y}px) scale(${scale})`;
}
