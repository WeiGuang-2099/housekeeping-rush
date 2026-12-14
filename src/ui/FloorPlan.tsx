/**
 * 平面图（docs/DESIGN.md 的"主界面的四个部件"）：两层走廊上下叠放，左端是电梯和服务间。房间是方块，里面是房号、
 * 房型简称和一条说明（回来时间、时限或线索，见 rooms.ts），颜色和图标表示状态；你是一个实心圆点。
 * 鼠标停在方块上显示这间房的完整说明（format.ts 的 roomSummary），开过门的在最后换一行接上房间描述。
 * 位置由 floorGeometry.ts 按 params 的楼层平面算出，状态和说明由 rooms.ts 按 View 推出，文字一律从语言包取。
 *
 * 点房间就预览去那间房打扫（核心循环的第 2 步）。能不能点按 preview.ts 的 canPick：只剩一种动作能做时、做完的房间不能点；
 * 别的房间不合法也能点，预览里写原因。预览中的目标描成强调色（线框图的"预览中的目标"）；预览合法、要走路时，
 * 从你的圆点沿走廊画一条虚线到目标（walkPath 经过的门位，跨层时经过电梯）。
 * 每个方块都带 data-room（做完的、还不能进的也带）。能点的方块是 role 为 button、tabIndex 为 0 的 g，只有它们取得到
 * 焦点；键盘上的空格和 Enter 由它自己处理，算点一下；正在预览的那一间，Enter 留给键盘的快捷键去确认（shortcuts.ts 的
 * roomKeyPicks，见那个文件开头第 6 条），方块不再点一次。
 * 底图（楼层名、走廊、电梯、服务间）是 FloorBase.tsx，结算页的轨迹图也用它。
 */

import type { KeyboardEvent } from 'react';
import { useText, type UiText } from '../content';
import { recall, walkPath, type Action, type RoomId } from '../engine';
import { FloorBase } from './FloorBase';
import { roomSummary, tagText } from './format';
import { floorGeometry, placePoint, type RoomBox } from './floorGeometry';
import { GLYPH_SIZE, StatusGlyph, StatusIcon } from './icons';
import { canPick, planTarget, type Preview } from './preview';
import { roomInfos, roomTag, type RoomInfo, type RoomStatus } from './rooms';
import type { ScreenProps } from './shift';
import { roomKeyPicks } from './shortcuts';

/** 房间方块里的排版（SVG 用户单位）：字离方块左边的距离，房号和第二行的基线，状态图标的大小和离右上角的距离。 */
export const TEXT_INSET = 12;
export const ID_BASELINE = 28;
export const TAG_BASELINE = 51;
export const ICON_SIZE = 20;
export const ICON_INSET = 8;
/** 圆点的半径，以及"你"字离圆点的距离。 */
const DOT_RADIUS = 8;
const DOT_LABEL_GAP = 6;

/** 图例里列的状态，看起来能进的不列。 */
const LEGEND: readonly Exclude<RoomStatus, 'open'>[] = ['done', 'locked', 'later'];

export interface FloorPlanProps extends ScreenProps {
  /** 正在预览的动作；没有为 null。 */
  readonly preview?: Preview | null;
  /** 点房间时预览去那间房打扫；不给就不能点。 */
  readonly onSelect?: (action: Action) => void;
}

export function FloorPlan({ view, params, preview = null, onSelect }: FloorPlanProps) {
  const t = useText();
  const geometry = floorGeometry(params);
  const infos = new Map(roomInfos(view, params, recall(view, params)).map((info) => [info.room.id, info]));
  const you = placePoint(geometry, view.place);
  const target = preview?.action.type === 'service' ? preview.action.room : null;
  const destination = preview?.ok === true ? planTarget(preview.plan, view, params) : null;
  const path =
    destination === null
      ? []
      : walkPath(view.place, destination, params).map((step) => placePoint(geometry, step.place));

  return (
    <figure className="floor-plan">
      <div className="fp-scroll">
        <svg
          className="fp-svg"
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          role="group"
          aria-label={t.floorPlan.label}
        >
          <FloorBase geometry={geometry} />

          {geometry.rooms.map((box) => {
            const pick: Action = { type: 'service', room: box.id };
            return (
              <RoomBlock
                key={box.id}
                box={box}
                info={infoOf(infos, box.id)}
                t={t}
                selected={box.id === target}
                onPick={onSelect !== undefined && canPick(view, params, pick) ? () => onSelect(pick) : null}
              />
            );
          })}

          {path.length > 1 && (
            <polyline className="fp-path" points={path.map((point) => `${point.x},${point.y}`).join(' ')} />
          )}

          <g className="fp-you">
            <circle cx={you.x} cy={you.y} r={DOT_RADIUS} />
            <text x={you.x + DOT_RADIUS + DOT_LABEL_GAP} y={you.y}>
              {t.floorPlan.you}
            </text>
          </g>
        </svg>
      </div>
      <figcaption className="fp-legend">
        {LEGEND.map((status) => (
          <span key={status} className={`fp-legend-item is-${status}`}>
            <span className="fp-swatch">
              <StatusIcon status={status} />
            </span>
            {t.floorPlan.legend[status]}
          </span>
        ))}
        <span className="fp-legend-item is-target">
          <span className="fp-swatch" />
          {t.floorPlan.target}
        </span>
      </figcaption>
    </figure>
  );
}

interface RoomBlockProps {
  readonly box: RoomBox;
  readonly info: RoomInfo;
  readonly t: UiText;
  /** 是不是预览中的目标。 */
  readonly selected: boolean;
  /** 点了以后预览去这间房打扫；不能点时为 null。 */
  readonly onPick: (() => void) | null;
}

/** 一间房的方块：房号、状态图标、房型简称加一条说明，提示文字是这间房的完整说明。能点时是一个按钮。 */
function RoomBlock({ box, info, t, selected, onPick }: RoomBlockProps) {
  const { room, status } = info;
  const button =
    onPick === null
      ? {}
      : {
          role: 'button',
          tabIndex: 0,
          'aria-label': t.floorPlan.pick(room.id),
          'aria-pressed': selected,
          onClick: onPick,
          onKeyDown: (event: KeyboardEvent<SVGGElement>) => {
            if (roomKeyPicks(event.key, selected)) {
              event.preventDefault();
              onPick();
            }
          },
        };
  return (
    <g
      className={`fp-room is-${status}${selected ? ' is-selected' : ''}${onPick === null ? '' : ' is-pickable'}`}
      data-room={room.id}
      data-status={status}
      {...button}
    >
      <title>{roomSummary(info, t)}</title>
      <rect x={box.x} y={box.y} width={box.width} height={box.height} rx={6} />
      <text className="fp-room-id" x={box.x + TEXT_INSET} y={box.y + ID_BASELINE}>
        {room.id}
      </text>
      {status !== 'open' && (
        <g
          className="fp-room-icon"
          transform={`translate(${box.x + box.width - ICON_INSET - ICON_SIZE} ${box.y + ICON_INSET}) scale(${ICON_SIZE / GLYPH_SIZE})`}
        >
          <StatusGlyph status={status} />
        </g>
      )}
      <text className="fp-room-tag" x={box.x + TEXT_INSET} y={box.y + TAG_BASELINE}>
        <tspan className="fp-room-kind">{t.kindShort[room.kind]}</tspan>
        <tspan dx={6}>{tagText(roomTag(info), t)}</tspan>
      </text>
    </g>
  );
}

function infoOf(infos: ReadonlyMap<RoomId, RoomInfo>, id: RoomId): RoomInfo {
  const info = infos.get(id);
  if (info === undefined) throw new Error(`平面图：View 里没有房间 ${id}，View 和 params 的楼层对不上`);
  return info;
}
