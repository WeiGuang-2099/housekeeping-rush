/**
 * 时间轴（docs/DESIGN.md 的"主界面的四个部件"）：开工到 17:00 的一条横线，指针是现在。画什么由 timelineModel.ts 算出，
 * 这里只管画：横向位置按轴上的百分比放；字用 HTML 写，窄屏上也不缩小。文字一律从语言包取。
 *
 * 从上到下：指针上方的"现在"；时限小旗的字（可能分几行：贵宾的在下面，催房的在最上面，这一档掷得出催房就从开工起留着
 * 那一行，timelineModel.ts 开头第 5 条）；轴（浅色带、14:30 的线、刻度、休息过的那一段、小点、指针）；
 * 刻度的钟点；最下一行是说明：还没休息时 10:30 下面写"可以休息"、14:30 下面写"没休息就只能休息"，休息过了在那一段下面
 * 写"休息"；16:00、17:00 下面写"目标下班""强制下班"，窄屏上不写（index.css，同旗上的字），16:00 那句离"休息"太近时
 * 也不写（timelineModel.ts 的 targetNote）。
 * 预览一个合法的动作时，指针前方画一段虚影到最晚做完的时刻（docs/DESIGN.md）：到最早做完之前是实的虚线，
 * 最早到最晚之间（打扫时间的范围）淡一些；"现在"后面接着写"预览到"最晚的时刻。
 */

import { Fragment } from 'react';
import { useText } from '../content';
import { toClock, type Minute } from '../engine';
import { FlagIcon } from './icons';
import { planEnd, type Preview } from './preview';
import type { ScreenProps } from './shift';
import { middleOf, percentOf, timelineModel, type TickRole } from './timelineModel';

export interface TimelineProps extends ScreenProps {
  /** 正在预览的动作；没有、或者不合法时不画虚影。 */
  readonly preview?: Preview | null;
}

/**
 * 竖直方向的布局（像素）：每一行的高度，以及最下面一行旗字和轴之间的空隙。轨道一共 86 加每行旗 20 像素（至少一行），
 * 时间轴再加上下内边距和边框 6 像素：标准、紧档两行贵宾加一行催房是 152 像素，周末档三行贵宾加一行催房是 172 像素
 * （index.css 贴顶时的 scroll-margin-top 照它定）。
 */
const NOW_ROW = 24;
const LANE = 20;
const AXIS_GAP = 14;
const TICK_ROW = 20;
const NOTE_ROW = 20;

/** "现在"那行字离轴的两端不到这个百分比时，靠这一端对齐，不居中，免得伸出时间轴。 */
const EDGE = 10;

export function Timeline({ view, params, preview = null }: TimelineProps) {
  const t = useText();
  const ghost = preview?.ok === true ? planEnd(preview.plan) : null;
  const model = timelineModel(view, params, ghost?.to ?? null);
  const lanes = Math.max(model.lanes, 1);
  const axisY = NOW_ROW + lanes * LANE + AXIS_GAP;
  const tickY = axisY + 8;
  const noteY = tickY + TICK_ROW;
  const at = (minute: Minute): string => `${percentOf(minute, model.end)}%`;
  const width = (from: Minute, to: Minute): string => `${percentOf(to, model.end) - percentOf(from, model.end)}%`;
  const nowPercent = percentOf(model.now, model.end);
  const nowAlign = nowPercent < EDGE ? 'start' : nowPercent > 100 - EDGE ? 'end' : 'center';

  // 刻度下面的说明：还没休息时 10:30 和 14:30 各一句；16:00（离休息那一段的说明太近时不写）和 17:00 各一句。
  const notes: Partial<Record<TickRole, string>> = { hardStop: t.timeline.hardStop };
  if (model.breakWindow !== null) notes.breakEarliest = t.timeline.breakWindow;
  if (model.breakLatest !== null) notes.breakLatest = t.timeline.breakLatest;
  if (model.targetNote) notes.targetFinish = t.timeline.targetFinish;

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

        {model.flags.map((flag) => {
          const top = NOW_ROW + (lanes - 1 - flag.lane) * LANE;
          const poleTop = top + LANE - 4;
          const title =
            flag.kind === 'vip'
              ? t.timeline.vipTitle(flag.room, toClock(flag.at), flag.overdue)
              : t.timeline.rushTitle(flag.room, toClock(flag.at), flag.overdue);
          const state = `${flag.done ? ' is-done' : ''}${flag.overdue ? ' is-overdue' : ''}`;
          return (
            <Fragment key={`${flag.kind}-${flag.room}`}>
              <div className={`tl-pole${state}`} style={{ left: at(flag.at), top: poleTop, height: axisY - poleTop }} />
              <span
                className={`tl-flag${state}`}
                data-room={flag.room}
                data-kind={flag.kind}
                data-lane={flag.lane}
                title={title}
                style={{ left: at(flag.at), top }}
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

        <div className="tl-now" style={{ left: at(model.now), top: NOW_ROW - 4, height: axisY - NOW_ROW + 10 }} />
        <div className="tl-now-dot" style={{ left: at(model.now), top: axisY - 5 }} />
        <span className={`tl-now-label is-${nowAlign}`} style={{ left: at(model.now), top: 0 }}>
          {t.timeline.now(toClock(model.now))}
          {ghost !== null && <span className="tl-preview-label">{t.timeline.previewTo(toClock(ghost.to))}</span>}
        </span>
      </div>
    </section>
  );
}
