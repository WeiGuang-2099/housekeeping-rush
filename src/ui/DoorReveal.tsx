/**
 * 定成败的那扇门画成的一块牌子，搭在动作栏的上沿（docs/DESIGN.md 的"成败"第一节，哪扇门、放的先后在 door.ts）。
 * DoorReveal 只画第 ms 毫秒的样子，不带状态；DoorStage 推着毫秒数往前走。
 *
 * 1. 左边是门：敲的时候晃三下，绕左边的门轴掀开，里面是几笔线，指针走得越远线越多、越歪。右边是从到门口起的钟点，
 *    整洁、普通、灾难各一个记号：几点做完、几成把握。指针用强调色，和时间轴上"现在"的那根是同一个意思。走过去的记号划掉，
 *    停住的那个反白。
 * 2. 牌子不占动作栏的地方（绝对定位，在动作栏上面），出来、收走时下面的按钮不动。它盖住平面图的下半截，只留几秒；点一下、
 *    按个键就收（ShiftScreen.tsx）。
 * 3. 读屏软件不读它（aria-hidden）：揭晓以后动作栏里有同样意思的一句（ActionBar.tsx）。
 */

import { useEffect, useRef, useState } from 'react';
import { useText } from '../content';
import { toClock, type Minute } from '../engine';
import { doorCues, doorFrame, HOLD_MS, revealAt, spotOf, type Door, type DoorSound } from './door';
import { startTicker } from './ticker';

export interface DoorRevealProps {
  readonly door: Door;
  /** 今天要赶的车。 */
  readonly line: Minute;
  /** 确认以后第几毫秒。 */
  readonly ms: number;
}

export function DoorReveal({ door, line, ms }: DoorRevealProps) {
  const t = useText();
  const text = t.bus.door;
  const frame = doorFrame(door, ms);
  const hand = `${100 * spotOf(door, frame.minute)}%`;
  return (
    <div className="dr" style={{ opacity: frame.opacity }} aria-hidden="true">
      <p className="dr-head">
        <strong className="mono">{door.room}</strong> {t.kind[door.kind]} {t.clue[door.clue]}
        <span className="dr-stake">{text.stake}</span>
        <span className="dr-legend">{text.legend(toClock(line))}</span>
      </p>
      <div className="dr-door">
        <svg className="dr-inside" viewBox={`0 0 ${WIDE} ${HIGH}`}>
          {STROKES.slice(0, strokesAt(door, frame.minute)).map(({ x1, y1, x2, y2 }, index) => (
            <line key={index} x1={x1} y1={y1} x2={x2} y2={y2} />
          ))}
        </svg>
        <div className="dr-flap" style={{ transform: `translateX(${frame.shake}px) rotateY(${-frame.swing}deg)` }}>
          <strong className="mono">{door.room}</strong>
        </div>
      </div>
      <div className="dr-line">
        {door.marks.map((mark, index) => {
          const state = frame.landed && index === door.found ? ' is-found' : index < frame.passed ? ' is-passed' : '';
          return (
            <div key={mark.mess} className={`dr-mark${state}`} data-mess={mark.mess} style={{ left: `${100 * spotOf(door, mark.at)}%` }}>
              <span className="dr-label">
                <span>{t.mess[mark.mess]}</span>
                <span className="mono">{toClock(mark.at)}</span>
                <b>{text.chance(mark.tenths)}</b>
              </span>
            </div>
          );
        })}
        <div className="dr-rail">
          <div className="dr-run" style={{ width: hand }} />
        </div>
        <div className="dr-hand" style={{ left: hand }} />
        <span className="dr-now mono" style={{ left: hand }}>
          {toClock(Math.floor(frame.minute))}
        </span>
      </div>
    </div>
  );
}

export interface DoorStageProps {
  readonly door: Door;
  readonly line: Minute;
  /** 揭晓的那一刻：页面换成这一步以后的样子。 */
  readonly onLanded: () => void;
  /** 牌子淡掉以后。 */
  readonly onEnd: () => void;
  /** 响一下。 */
  readonly onSound: (sound: DoorSound) => void;
}

/** 从头放到淡掉。换一扇门从头来；几个回调换了不重放。 */
export function DoorStage({ door, line, onLanded, onEnd, onSound }: DoorStageProps) {
  const [ms, setMs] = useState(0);
  const calls = useRef({ onLanded, onEnd, onSound });
  calls.current = { onLanded, onEnd, onSound };
  useEffect(() => {
    const cues = doorCues(door);
    const reveal = revealAt(door);
    // 放到了第几毫秒，还没开始是负的，第 0 毫秒的那一下才不漏。
    let passed = -1;
    return startTicker(
      reveal + HOLD_MS,
      (now) => {
        for (const cue of cues) if (passed < cue.at && cue.at <= now) calls.current.onSound(cue.sound);
        const lands = passed < reveal && reveal <= now;
        passed = now;
        setMs(now);
        if (lands) calls.current.onLanded();
      },
      () => calls.current.onEnd(),
    );
  }, [door]);
  return <DoorReveal door={door} line={line} ms={ms} />;
}

/** 屋里那块画布的大小（SVG 的用户单位），线离边至少几个单位。 */
const WIDE = 178;
const HIGH = 214;
const EDGE = 10;

/** 一笔线的两头。 */
interface Stroke {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** 整洁、普通、灾难各画几笔，前面的是后面的一部分。 */
const NEAT = 6;
const USUAL = 12;
const WILD = 30;

/**
 * 屋里的几笔：先是 NEAT 笔平放的，后面的越来越短、越来越歪，散得满屋都是。位置用固定的算式排，每次画的都一样
 * （不是随机数，和这一班也没有关系）。
 */
const STROKES: readonly Stroke[] = (() => {
  let seed = 77;
  const next = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: WILD }, (_, index): Stroke => {
    const neat = index < NEAT;
    const wild = Math.min(1, Math.max(0, (index - NEAT + 1) / USUAL));
    const x = neat ? WIDE / 2 : 24 + next() * 130;
    const y = neat ? 46 + index * 24 : 24 + next() * 168;
    const length = neat ? 96 : 14 + next() * 34;
    const angle = neat ? 0 : (next() - 0.5) * Math.PI * (0.35 + wild);
    const dx = (Math.cos(angle) * length) / 2;
    const dy = (Math.sin(angle) * length) / 2;
    const inside = (value: number, size: number): number => Math.round(Math.min(size - EDGE, Math.max(EDGE, value)));
    return { x1: inside(x - dx, WIDE), y1: inside(y - dy, HIGH), x2: inside(x + dx, WIDE), y2: inside(y + dy, HIGH) };
  });
})();

/**
 * 指针走到 minute 时屋里画几笔：到整洁那一档正好 NEAT 笔，到普通 USUAL 笔，到灾难全画出来。只看到真的那一档为止：快到 17:00
 * 时后面几档都停在 17:00，不能照最后一档画。
 */
function strokesAt(door: Door, minute: number): number {
  const stops = [
    { at: door.arrive, count: 0 },
    ...door.marks.slice(0, door.found + 1).map((mark, index) => ({ at: mark.at, count: [NEAT, USUAL, WILD][index] ?? WILD })),
  ];
  for (let index = stops.length - 1; index > 0; index -= 1) {
    const from = stops[index - 1];
    const to = stops[index];
    if (from === undefined || to === undefined || minute < from.at) continue;
    const part = to.at === from.at ? 1 : Math.min(1, (minute - from.at) / (to.at - from.at));
    return Math.round(from.count + (to.count - from.count) * part);
  }
  return 0;
}
