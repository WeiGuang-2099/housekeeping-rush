/**
 * 时间轴（docs/DESIGN.md 的"主界面的四个部件"）：开工到 17:00 的一条横线，指针是现在，几点写在它上面那一条里
 * （BusBar.tsx）。画什么由 timelineModel.ts 算出，这里只管画：横向位置按轴上的百分比放；字用 HTML 写，窄屏上也不缩小。
 * 文字一律从语言包取。
 *
 * 从上到下：时限小旗的字（可能分几行：贵宾的和今天要赶的车在下面，催房的在最上面，这一档掷得出催房就从
 * 开工起留着那一行，timelineModel.ts 开头第 5 条）；轴（浅色带、14:30 的线、刻度、休息过的那一段、小点、指针）；
 * 刻度的钟点；最下一行是说明：还没休息时 10:30 下面写"可以休息"、14:30 下面写"没休息就只能休息"，休息过了在那一段下面
 * 写"休息"；17:00 下面写"强制下班"，窄屏上不写（index.css，同旗上的字）。
 * 今天要赶的车是一根粗线，上面一个小车的图标和它的钟点；过了钟点就淡下去、划掉。余量是"最早几点还完车"那根短粗线到那班车
 * 之间的一段框（gap）：够的时候框在车的左边，越做越窄；照预想要晚的时候在车的右边，画斜线。只在确认以后变，预览不动它。
 * 预览一个合法的动作时，指针前方画一段虚影到最晚做完的时刻（docs/DESIGN.md）：到最早做完之前是实的虚线，
 * 最早到最晚之间（打扫时间的范围）淡一些；那一刻几点写在上面那一条的钟点下面。
 */

import { Fragment } from 'react';
import { useText } from '../content';
import { toClock, type Minute } from '../engine';
import { BusIcon, FlagIcon } from './icons';
import { planEnd, type Preview } from './preview';
import type { ScreenProps } from './shift';
import { gapOf, middleOf, percentOf, timelineModel, type TickRole } from './timelineModel';

export interface TimelineProps extends ScreenProps {
  /** 今天要赶的那班车（bus.ts 的 todaysBus）。 */
  readonly line: Minute;
  /** 正在预览的动作；没有、或者不合法时不画虚影。 */
  readonly preview?: Preview | null;
  /** 余量那一段：最早几点还完车，说的是哪班车（bus.ts 的 busBar）；违规了、班次结束了没有，不画。 */
  readonly gap?: { readonly early: Minute; readonly bus: Minute } | null;
}

/**
 * 竖直方向的布局（像素）：顶上的空隙，每一行的高度，最下面一行旗字和轴之间的空隙。轨道一共 66 加每行旗 20 像素（至少一行）：
 * 标准、紧档三行旗（贵宾、车、催房）是 126 像素，周末档四行是 146 像素（index.css 贴顶时的 scroll-margin-top 照它加上面那一条
 * 的高度定）。
 */
const TOP = 4;
const LANE = 20;
const AXIS_GAP = 14;
const TICK_ROW = 20;
const NOTE_ROW = 20;
/** 车离轴的尽头不到这么多分钟，窄屏上旗要往里挪（index.css）。 */
const EDGE_SPAN = 30;

export function Timeline({ view, params, line, preview = null, gap = null }: TimelineProps) {
  const t = useText();
  const ghost = preview?.ok === true ? planEnd(preview.plan) : null;
  const model = timelineModel(view, params, line, ghost?.to ?? null);
  const lanes = Math.max(model.lanes, 1);
  const axisY = TOP + lanes * LANE + AXIS_GAP;
  const tickY = axisY + 8;
  const noteY = tickY + TICK_ROW;
  const at = (minute: Minute): string => `${percentOf(minute, model.end)}%`;
  const width = (from: Minute, to: Minute): string => `${percentOf(to, model.end) - percentOf(from, model.end)}%`;
  const slack = gap === null ? null : gapOf(gap.early, gap.bus, model.end);
  const flagTop = (lane: number): number => TOP + (lanes - 1 - lane) * LANE;
  const poleTop = (lane: number): number => flagTop(lane) + LANE - 4;
  const busTop = poleTop(model.bus.lane);
  const busState = model.bus.gone ? ' is-gone' : '';

  // 刻度下面的说明：还没休息时 10:30 和 14:30 各一句，17:00 一句。
  const notes: Partial<Record<TickRole, string>> = { hardStop: t.timeline.hardStop };
  if (model.breakWindow !== null) notes.breakEarliest = t.timeline.breakWindow;
  if (model.breakLatest !== null) notes.breakLatest = t.timeline.breakLatest;

  return (
    <section className="timeline" aria-label={t.timeline.label}>
      <div className="tl-track" style={{ height: noteY + NOTE_ROW }}>
        {model.breakWindow !== null && (
          <div
            className="tl-band"
            style={{ left: at(model.breakWindow.from), width: width(model.breakWindow.from, model.breakWindow.to), top: axisY - 7 }}
          />
        )}
        {model.breakLatest !== null && <div className="tl-latest" style={{ left: at(model.breakLatest), top: axisY - 12 }} />}

        <div className="tl-axis" style={{ top: axisY }} />
        {model.hours.map((minute) => (
          <div key={minute} className="tl-hour" style={{ left: at(minute), top: axisY - 3 }} />
        ))}
        {model.ticks.map((tick) => (
          <Fragment key={tick.role}>
            <div className="tl-tick" data-role={tick.role} style={{ left: at(tick.at), top: axisY - 6 }} />
            <span className="tl-tick-label mono" style={{ left: at(tick.at), top: tickY }}>
              {toClock(tick.at)}
            </span>
            {notes[tick.role] !== undefined && (
              <span className="tl-note" data-role={tick.role} style={{ left: at(tick.at), top: noteY }}>
                {notes[tick.role]}
              </span>
            )}
          </Fragment>
        ))}

        {model.breakTaken !== null && (
          <>
            <div
              className="tl-break"
              style={{ left: at(model.breakTaken.from), width: width(model.breakTaken.from, model.breakTaken.to), top: axisY - 4 }}
            />
            <span
              className="tl-note"
              data-role="breakTaken"
              style={{ left: at(middleOf(model.breakTaken)), top: noteY }}
            >
              {t.timeline.breakTaken}
            </span>
          </>
        )}

        <div className={`tl-pole is-bus${busState}`} style={{ left: at(model.bus.at), top: busTop, height: axisY - busTop + 7 }} />
        <span
          className={`tl-flag is-bus${busState}`}
          data-lane={model.bus.lane}
          data-edge={model.end - model.bus.at < EDGE_SPAN ? 'end' : undefined}
          title={t.timeline.busTitle(toClock(model.bus.at), model.bus.gone)}
          style={{ left: at(model.bus.at), top: flagTop(model.bus.lane) }}
        >
          <BusIcon />
          <span className="mono">{toClock(model.bus.at)}</span>
        </span>

        {model.flags.map((flag) => {
          const top = poleTop(flag.lane);
          const title =
            flag.kind === 'vip'
              ? t.timeline.vipTitle(flag.room, toClock(flag.at), flag.overdue)
              : t.timeline.rushTitle(flag.room, toClock(flag.at), flag.overdue);
          const state = `${flag.done ? ' is-done' : ''}${flag.overdue ? ' is-overdue' : ''}`;
          return (
            <Fragment key={`${flag.kind}-${flag.room}`}>
              <div className={`tl-pole${state}`} style={{ left: at(flag.at), top, height: axisY - top }} />
              <span
                className={`tl-flag${state}`}
                data-room={flag.room}
                data-kind={flag.kind}
                data-lane={flag.lane}
                title={title}
                style={{ left: at(flag.at), top: flagTop(flag.lane) }}
              >
                <FlagIcon />
                <span className="mono">{flag.room}</span>
                <span className="tl-flag-word">{flag.kind === 'vip' ? t.timeline.vip : t.timeline.rush}</span>
              </span>
            </Fragment>
          );
        })}

        {model.comeBacks.map((comeBack) => (
          <span
            key={comeBack.room}
            className="tl-dot"
            data-room={comeBack.room}
            data-cause={comeBack.cause}
            title={t.timeline.comeBackTitle[comeBack.cause](comeBack.room, toClock(comeBack.at))}
            style={{ left: at(comeBack.at), top: axisY - 4 }}
          />
        ))}

        {slack !== null && gap !== null && (
          <>
            <div
              className={`tl-gap${slack.short ? ' is-short' : ''}`}
              style={{ left: `${slack.left}%`, width: `${slack.width}%`, top: axisY - 8 }}
            />
            <div
              className="tl-early"
              title={t.timeline.earliest(toClock(gap.early))}
              style={{ left: `${slack.early}%`, top: axisY - 12 }}
            />
          </>
        )}

        {ghost !== null && (
          <>
            <div className="tl-ghost" style={{ left: at(model.now), width: width(model.now, ghost.from), top: axisY - 2 }} />
            {ghost.to > ghost.from && (
              <div
                className="tl-ghost-range"
                style={{ left: at(ghost.from), width: width(ghost.from, ghost.to), top: axisY - 2 }}
              />
            )}
            <div className="tl-ghost-end" style={{ left: at(ghost.to), top: axisY - 6 }} />
          </>
        )}

        <div className="tl-now" style={{ left: at(model.now), top: 0, height: axisY + 6 }} />
        <div className="tl-now-dot" style={{ left: at(model.now), top: axisY - 5 }} />
      </div>
    </section>
  );
}
