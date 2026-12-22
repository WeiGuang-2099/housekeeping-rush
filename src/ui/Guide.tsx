/**
 * "怎么玩"：首页的主体（HomeScreen.tsx），主界面页头下面也能展开看（ShiftScreen.tsx）。内容是 2026-12-13 用户在三种样稿里
 * 选的"把一班画出来"；同一天改成派房单的样子：一张有框线的表，三行，每行左边一格竖着写这一行的标题（一班的时间、三种房间、
 * 须知），右边是内容。只读 params 和今天要赶的那班车（line，App 从开工的 View 算好的），不拿 View：开工前和班次进行中画出来
 * 一样，也不会漏出这一班的隐藏信息。
 *
 * 1. 一班的时间：画什么由 outline.ts 定。宽的时候画时间轴，像一把尺子：整点长刻度、半点短刻度；轴上面是小旗，下面是可以
 *    休息的一段、请勿打扰摘牌的时段（斜线）和 breakLatest 那条线；窄的时候画竖的时间表。两样都在页面里，index.css 按 Guide
 *    自己的宽度（容器查询）只显示一样：时间轴只画给眼睛看（aria-hidden），读屏软件读的是竖的时间表，宽的时候它只是看不见
 *    （不用 display: none）。不认识容器查询的浏览器只显示竖的时间表。
 * 2. 三种房间：画成平面图上的方块（同样的类名、大小和排版，常量来自 FloorPlan.tsx 和 floorGeometry.ts），房号取楼层里
 *    最前面的三间，只是样子。类名以 guide-sample 开头，也不带 data-room：主界面里查"每间房一个方块"的地方只认平面图的
 *    方块。退房和请勿打扰画成还不能进（虚线加锁），续住画成能去。旁边一句怎么进、打扫几分钟、用几份布草（format.ts 的
 *    guideRoomText），数字从 params 取。方块下面一行图例，样子和字同平面图下面的"还不能进"，免得虚线看着像没加载好。
 *    退房、续住那句话下面是这种房的客人类型，一种一行（2026-12-14，试玩反馈说线索的指导太模糊）：线索的名字加一句
 *    （format.ts 的 clueLines，数从 outline.ts 的 clueHints 来）。退房只说房里乱不乱；续住还说开工时客人在房里的机会、在的话
 *    几点出门。请勿打扰房用的是续住的线索，它那句话下面只写一行同续住房。那句话和客人类型包在一个 div 里：窄的时候它们
 *    一起在方块右边那一栏，宽的时候在方块下面。
 * 3. 须知：其余的规矩（format.ts 的 guideNotes）。
 */

import { Fragment } from 'react';
import { useText } from '../content';
import { toClock, type Clue, type Minute, type Params, type RoomId, type RoomKind } from '../engine';
import { ICON_INSET, ICON_SIZE, ID_BASELINE, TAG_BASELINE, TEXT_INSET } from './FloorPlan';
import { ROOM_HEIGHT, ROOM_WIDTH } from './floorGeometry';
import { clueLines, entryText, flagText, guideNotes, guideRoomText } from './format';
import { GLYPH_SIZE, StatusGlyph, StatusIcon } from './icons';
import { shiftOutline } from './outline';
import type { RoomStatus } from './rooms';
import { percentOf } from './timelineModel';

/**
 * 时间轴竖直方向的布局（像素）：每一行小旗的高度，最下面一行旗和轴的空隙，轴和第一段之间、两段之间的空隙，一段的高度，
 * 最下面那句话的高度。轴和第一段之间要让出整点刻度的长度（index.css 的 .ga-hour）。
 */
const LANE = 40;
const AXIS_GAP = 12;
const BAND_TOP = 18;
const BAND = 28;
const BAND_GAP = 6;
const LABEL_ROW = 22;

/** 方块四周留的空白（SVG 用户单位），描边画在方块的边上，一半在外面，不留就被切掉。 */
const TILE_MARGIN = 2;

/** "三种房间"里的一个方块：房型、线索（第二行的简称）和画成什么状态。 */
export interface SampleRoom {
  readonly id: RoomId;
  readonly kind: RoomKind;
  readonly clue: Clue;
  readonly status: RoomStatus;
}

/** 三个方块，房号是楼层里最前面的三间（文件开头第 2 条）。 */
export function sampleRooms(params: Params): readonly SampleRoom[] {
  const ids = params.layout.floors.flatMap((floor) => floor.rooms);
  const id = (index: number): RoomId => {
    const room = ids[index];
    if (room === undefined) throw new Error(`怎么玩：楼层里不到 ${index + 1} 间房，画不出三种房间`);
    return room;
  };
  return [
    { id: id(0), kind: 'departure', clue: 'partyOrFamily', status: 'locked' },
    { id: id(1), kind: 'stayover', clue: 'business', status: 'open' },
    { id: id(2), kind: 'dnd', clue: 'tourist', status: 'locked' },
  ];
}

export interface GuideProps {
  readonly params: Params;
  /** 今天要赶的那班车。 */
  readonly line: Minute;
}

export function Guide({ params, line }: GuideProps) {
  const t = useText();
  return (
    <div className="guide">
      <section className="guide-row">
        <h2>{t.guide.timeTitle}</h2>
        <div className="guide-body">
          <ShiftAxis params={params} line={line} />
          <ShiftList params={params} line={line} />
        </div>
      </section>

      <section className="guide-row">
        <h2>{t.guide.roomsTitle}</h2>
        <div className="guide-body">
          <ul className="guide-rooms">
            {sampleRooms(params).map((room) => (
              <li key={room.kind} className="guide-room" data-kind={room.kind}>
                <SampleTile room={room} />
                <div className="guide-room-text">
                  <p>
                    <b>{t.kind[room.kind]}</b>
                    {guideRoomText(room.kind, params, t)}
                  </p>
                  {room.kind === 'dnd' ? (
                    <p className="guide-same">{t.guide.sameClues}</p>
                  ) : (
                    <dl className="guide-clues">
                      {clueLines(room.kind, params, t).map((line) => (
                        <div key={line.term}>
                          <dt>{line.term}</dt>
                          <dd>{line.text}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <p className="guide-key">
            <span className="guide-swatch">
              <StatusIcon status="locked" />
            </span>
            {t.floorPlan.legend.locked}
          </p>
        </div>
      </section>

      <section className="guide-row">
        <h2>{t.guide.notesTitle}</h2>
        <div className="guide-body">
          <ul className="guide-notes">
            {guideNotes(params, t).map((note) => (
              <li key={note.term}>
                <b>{note.term}</b>
                {note.text}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

/** 横的时间轴，只画给眼睛看（文件开头第 1 条）。 */
function ShiftAxis({ params, line }: GuideProps) {
  const t = useText();
  const outline = shiftOutline(params, line);
  const at = (minute: Minute): string => `${percentOf(minute, outline.end)}%`;
  const width = (from: Minute, to: Minute): string => `${percentOf(to, outline.end) - percentOf(from, outline.end)}%`;
  const axisY = outline.lanes * LANE + AXIS_GAP;
  const restY = axisY + BAND_TOP;
  const liftY = restY + BAND + BAND_GAP;
  const latestTop = axisY - BAND_GAP;
  const labelY = liftY + BAND + BAND_GAP;

  return (
    <div className="guide-axis" aria-hidden="true">
      <div className="ga-track" style={{ height: labelY + LABEL_ROW }}>
        {outline.flags.map((flag, index) => {
          const top = (outline.lanes - 1 - flag.lane) * LANE;
          const poleTop = top + LANE - AXIS_GAP;
          return (
            <Fragment key={index}>
              <div className="ga-pole" data-kind={flag.kind} style={{ left: at(flag.at), top: poleTop, height: axisY - poleTop }} />
              <div className="ga-flag" data-kind={flag.kind} data-lane={flag.lane} style={{ left: at(flag.at), top }}>
                <b className="mono">{toClock(flag.at)}</b>
                {flagText(flag.kind, t)}
              </div>
            </Fragment>
          );
        })}

        <div className="ga-axis" style={{ top: axisY }} />
        {outline.hours.map((minute) => (
          <div key={minute} className="ga-hour" style={{ left: at(minute), top: axisY }} />
        ))}
        {outline.halves.map((minute) => (
          <div key={minute} className="ga-half" style={{ left: at(minute), top: axisY }} />
        ))}

        <div className="ga-band is-rest" style={{ left: at(outline.rest.from), width: width(outline.rest.from, outline.rest.to), top: restY }}>
          {t.guide.restBand(toClock(outline.rest.from), params.shift.breakMinutes)}
        </div>
        <div className="ga-band is-lift" style={{ left: at(outline.lift.from), width: width(outline.lift.from, outline.lift.to), top: liftY }}>
          <span>{t.guide.liftBand(toClock(outline.lift.from), toClock(outline.lift.to))}</span>
        </div>
        <div className="ga-latest" style={{ left: at(outline.rest.to), top: latestTop, height: labelY - latestTop }} />
        <div className="ga-latest-label" style={{ left: at(outline.rest.to), top: labelY }}>
          <span className="mono">{toClock(outline.rest.to)}</span> {t.guide.breakLatest}
        </div>
      </div>
    </div>
  );
}

/** 竖的时间表：窄的时候显示，读屏软件读的也是它（文件开头第 1 条）。 */
function ShiftList({ params, line }: GuideProps) {
  const t = useText();
  return (
    <dl className="guide-list">
      {shiftOutline(params, line).entries.map((entry) => (
        <div key={entry.at} className="gl-entry">
          <dt className="mono">{toClock(entry.at)}</dt>
          {entry.kinds.map((kind) => (
            <dd key={kind} data-kind={kind}>
              {entryText(kind, params, t)}
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
}

/** 平面图上那样的一个方块（文件开头第 2 条）。读屏软件跳过它，旁边那句话就是它的意思。 */
function SampleTile({ room }: { readonly room: SampleRoom }) {
  const t = useText();
  return (
    <svg
      className="guide-tile"
      viewBox={`${-TILE_MARGIN} ${-TILE_MARGIN} ${ROOM_WIDTH + 2 * TILE_MARGIN} ${ROOM_HEIGHT + 2 * TILE_MARGIN}`}
      aria-hidden="true"
      focusable="false"
    >
      <g className={`guide-sample fp-room is-${room.status}`}>
        <rect x={0} y={0} width={ROOM_WIDTH} height={ROOM_HEIGHT} rx={6} />
        <text className="fp-room-id" x={TEXT_INSET} y={ID_BASELINE}>
          {room.id}
        </text>
        {room.status !== 'open' && (
          <g
            className="fp-room-icon"
            transform={`translate(${ROOM_WIDTH - ICON_INSET - ICON_SIZE} ${ICON_INSET}) scale(${ICON_SIZE / GLYPH_SIZE})`}
          >
            <StatusGlyph status={room.status} />
          </g>
        )}
        <text className="fp-room-tag" x={TEXT_INSET} y={TAG_BASELINE}>
          <tspan className="fp-room-kind">{t.kindShort[room.kind]}</tspan>
          <tspan dx={6}>{t.clueShort[room.clue]}</tspan>
        </text>
      </g>
    </svg>
  );
}
