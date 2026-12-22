/**
 * 结算页左边那张纸（docs/DESIGN.md 的"成败"第二节）：上面是大钟点和两条跑道，中间一张平面图，下面是走到哪儿说的话和
 * 回放的几个控件。不带状态：放到第几分钟、在不在放、和谁比、看哪几条线都由结算页（SettlementScreen.tsx）给。
 *
 * 1. minute 不是 null：画那一分钟的样子（RaceMap.tsx），正在放或者正拖着看。minute 是 null：整天，图换成轨迹图
 *    （RouteMap.tsx，带图例），钟点停在两边都还完车的时刻，跑道后面写两边的等效下班时间；看哪几条线的切换放在进度条下面。
 *    图例和说的话占一样高的地方，一拖进度条就换成另一种，条子不会从手指下面跳开。
 * 2. 跑道（Lane）：一间房一格，做到哪儿填到哪儿，后面写做完了几间，还完车换成钟点。对手的名字就是切换：上一局（同一班重玩过
 *    才有）、老手、新手、全知。
 * 3. 正在放的时候只有一个"跳到结尾"（按 Esc 也行，SettlementScreen.tsx）；放完以后是"再放一遍"和一根能拖到任意时刻的条，
 *    拖着看的时候多一个"看整天"。前两个是同一个位置上的同一个按钮，连点两下的第二下不算（once）。看整天的按钮点了就没了，
 *    焦点交给那根条。
 * 4. 你还完车，章就盖在图上（stamp），和考勤卡上打的是同一个钟点；放完由结算页接走。
 */

import { useRef, type ReactNode, type Ref } from 'react';
import { useText } from '../content';
import { toClock, type Minute, type Params } from '../engine';
import type { FloorGeometry } from './floorGeometry';
import { raceText, replayLineText, sideName, versusText } from './format';
import { RaceMap } from './RaceMap';
import { doneBy, fillAt, lineAt, type Race, type ReplaySide } from './replay';
import type { Rival } from './route';
import type { VipRoom } from './settlement';

export interface RaceStageProps {
  readonly race: Race;
  readonly geometry: FloorGeometry;
  readonly vips: readonly VipRoom[];
  readonly params: Params;
  readonly rival: Rival;
  /** 能选的对手，从左到右。 */
  readonly rivals: readonly Rival[];
  /** 对手的等效下班时间减你的：正数是你早。 */
  readonly lead: Minute;
  /** 走到第几分钟；null 是整天。 */
  readonly minute: number | null;
  readonly playing: boolean;
  /** 你还完车以后盖在图上的章；这时候不该有就是 null。 */
  readonly stamp: ReactNode;
  /** 整天的轨迹图（RouteMap.tsx）。 */
  readonly whole: ReactNode;
  /** 看哪几条线的切换，只在看整天的时候有。 */
  readonly switches: ReactNode;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly onRival: (rival: Rival) => void;
  readonly onSkip: () => void;
  readonly onAgain: () => void;
  /** 拖到第几分钟；null 是回到整天。 */
  readonly onMinute: (minute: Minute | null) => void;
}

/** 离上一下不到这么多毫秒，算连点的第二下。 */
const DOUBLE_CLICK = 500;

export function RaceStage(props: RaceStageProps) {
  const { race, geometry, vips, params, rival, rivals, lead, minute, playing, stamp, whole, headingRef } = props;
  const t = useText();
  const scrubRef = useRef<HTMLInputElement>(null);
  const clickedAt = useRef(Number.NEGATIVE_INFINITY);
  // 连点两下的第二下不算：第一下按完，这个按钮已经是另一个意思了。手机上连点，detail 不一定是 2，所以再看隔了多久。
  const once =
    (run: () => void) =>
    ({ detail, timeStamp }: { readonly detail: number; readonly timeStamp: number }): void => {
      const second = detail > 1 || timeStamp - clickedAt.current < DOUBLE_CLICK;
      clickedAt.current = timeStamp;
      if (!second) run();
    };
  const now = minute ?? race.end;
  const said = lineAt(race.lines, now);
  const rooms = geometry.rooms.length;
  return (
    <section className="st-stage">
      <div className="race-top">
        <h2 tabIndex={-1} ref={headingRef}>
          {t.replay.title}
        </h2>
        <RivalSwitch rivals={rivals} rival={rival} onRival={props.onRival} />
      </div>
      <div className="race-head">
        <p className="race-clock">{toClock(Math.floor(now))}</p>
        <div className="race-lanes">
          <Lane name={sideName('you', t)} mark="is-you" side={race.you} rooms={rooms} minute={minute} end={race.end} />
          <Lane name={sideName(rival, t)} mark="is-rival" side={race.rival} rooms={rooms} minute={minute} end={race.end} />
        </div>
        <p className="race-gap">{now >= race.end ? versusText(lead, rival, t) : raceText(race, now, rival, t)}</p>
      </div>
      <div className="race-field">
        {minute === null ? (
          whole
        ) : (
          <RaceMap race={race} geometry={geometry} minute={minute} vips={vips} params={params} label={t.replay.mapLabel(sideName(rival, t))} />
        )}
        {stamp}
      </div>
      {minute !== null && (
        <p className="race-say">
          {said !== null && (
            <>
              <span className="mono">{toClock(said.at)}</span> {replayLineText(said, rival, t)}
            </>
          )}
        </p>
      )}
      <div className="race-controls">
        {playing ? (
          <button type="button" className="st-button race-skip" onClick={once(props.onSkip)}>
            {t.replay.skip}
          </button>
        ) : (
          <>
            <button type="button" className="st-button race-again" onClick={once(props.onAgain)}>
              {t.replay.again}
            </button>
            <input
              ref={scrubRef}
              className="race-scrub"
              type="range"
              min={0}
              max={race.end}
              step={1}
              value={Math.floor(now)}
              aria-label={t.replay.scrub}
              aria-valuetext={toClock(Math.floor(now))}
              onChange={(event) => props.onMinute(Number(event.currentTarget.value))}
            />
            {minute !== null && (
              <button
                type="button"
                className="st-button race-whole"
                onClick={() => {
                  props.onMinute(null);
                  scrubRef.current?.focus({ preventScroll: true });
                }}
              >
                {t.replay.whole}
              </button>
            )}
          </>
        )}
      </div>
      {minute === null && props.switches}
    </section>
  );
}

export interface RivalSwitchProps {
  readonly rivals: readonly Rival[];
  /** 现在的对手，那个按钮是按下的。 */
  readonly rival: Rival;
  readonly onRival: (rival: Rival) => void;
}

/** 和谁比。组名也写在按钮前面（读屏软件读组名，那几个字不再读一遍）。 */
export function RivalSwitch({ rivals, rival, onRival }: RivalSwitchProps) {
  const t = useText();
  return (
    <div className="st-rival" role="group" aria-label={t.settlement.rivalLabel}>
      <span className="st-switch-label" aria-hidden="true">
        {t.settlement.rivalLabel}
      </span>
      {rivals.map((option) => (
        <button
          key={option}
          type="button"
          className="st-button"
          data-rival={option}
          aria-pressed={rival === option}
          onClick={() => onRival(option)}
        >
          {sideName(option, t)}
        </button>
      ))}
    </div>
  );
}

interface LaneProps {
  readonly name: string;
  readonly mark: 'is-you' | 'is-rival';
  readonly side: ReplaySide;
  readonly rooms: number;
  readonly minute: number | null;
  readonly end: Minute;
}

/** 一条跑道（文件开头第 2 条）。格子按做的先后填，不按房号。 */
function Lane({ name, mark, side, rooms, minute, end }: LaneProps) {
  const t = useText();
  const now = minute ?? end;
  const order = [...new Set(side.visits.map(({ room }) => room))];
  return (
    <div className={`race-lane ${mark}`}>
      <span className="race-who">
        <i className="race-pip" />
        {name}
      </span>
      <span className="race-cells" aria-hidden="true">
        {Array.from({ length: rooms }, (_, index) => {
          const room = order[index];
          return (
            <i key={index}>
              <b style={{ width: `${(room === undefined ? 0 : fillAt(side, room, now)) * 100}%` }} />
            </i>
          );
        })}
      </span>
      <span className="race-num">
        {now >= side.back ? (
          <b className="mono">{toClock(now >= end ? side.finish : side.back)}</b>
        ) : (
          t.replay.rooms(doneBy(side, now))
        )}
      </span>
    </div>
  );
}
