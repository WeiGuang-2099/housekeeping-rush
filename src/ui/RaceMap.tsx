/**
 * 回放走到某一分钟时的平面图（docs/DESIGN.md 的"成败"第二节，数据在 replay.ts）：你和对手各一个圆点，照同一个钟走，后面
 * 拖着走过的线；每间房上半格是你做了多少，下半格是对手做了多少。放完以后换成 RouteMap.tsx 的轨迹图，两张图同一份坐标。
 *
 * 1. 底图是 FloorBase.tsx；房号写在左上角，贵宾房下面写"贵宾"和时限，时限到了还没做完的，右上角写那一边罚了几分钟。
 * 2. 你是墨色实心点、实线，对手是强调色空心点、虚线，和轨迹图一样，不只靠颜色分。白跑的叉只留 CROSS_STAYS 分钟，免得越攒越乱。
 * 3. 每一帧重画一次，所以只画会动的几样，提示文字留给轨迹图。
 */

import { useText } from '../content';
import { toClock, type Minute, type Params } from '../engine';
import { FloorBase } from './FloorBase';
import type { FloorGeometry, Point } from './floorGeometry';
import { fillAt, pointAt, trailAt, type Race } from './replay';
import type { VipRoom } from './settlement';

/** 房号和贵宾那一行的排版（SVG 用户单位）：离方块左边、上边的距离。 */
const TEXT_INSET = 9;
const ID_DROP = 25;
const TAG_DROP = 50;
/** 白跑的叉留多少分钟，半边长多少。 */
const CROSS_STAYS = 40;
const CROSS_ARM = 5;

export interface RaceMapProps {
  readonly race: Race;
  readonly geometry: FloorGeometry;
  /** 走到第几分钟，可以带小数。 */
  readonly minute: number;
  readonly vips: readonly VipRoom[];
  readonly params: Params;
  readonly label: string;
}

export function RaceMap({ race, geometry, minute, vips, params, label }: RaceMapProps) {
  const t = useText();
  const sides = [
    { name: 'is-rival', side: race.rival },
    { name: 'is-you', side: race.you },
  ] as const;
  return (
    <svg className="race-map" viewBox={`0 0 ${geometry.width} ${geometry.height}`} role="img" aria-label={label}>
      <FloorBase geometry={geometry} />
      {geometry.rooms.map((box) => {
        const vip = vips.find(({ room }) => room === box.id);
        const half = box.height / 2;
        return (
          <g key={box.id} className="race-room" data-room={box.id}>
            <rect className="race-fill is-you" x={box.x} y={box.y} width={box.width * fillAt(race.you, box.id, minute)} height={half} />
            <rect
              className="race-fill is-rival"
              x={box.x}
              y={box.y + half}
              width={box.width * fillAt(race.rival, box.id, minute)}
              height={half}
            />
            <rect className="race-box" x={box.x} y={box.y} width={box.width} height={box.height} rx={6} />
            <text className="race-id" x={box.x + TEXT_INSET} y={box.y + ID_DROP}>
              {box.id}
            </text>
            {vip !== undefined && (
              <>
                <text className="race-vip" x={box.x + TEXT_INSET} y={box.y + TAG_DROP}>
                  {t.replay.vip(toClock(vip.deadline))}
                </text>
                {fines(race, vip, minute).map((who) => (
                  <text
                    key={who}
                    className={`race-fine ${who}`}
                    x={box.x + box.width - TEXT_INSET}
                    y={box.y + (who === 'is-you' ? ID_DROP : TAG_DROP)}
                  >
                    {t.replay.fine(params.penalties.vipLate)}
                  </text>
                ))}
              </>
            )}
          </g>
        );
      })}
      {sides.map(({ name, side }) => (
        <polyline key={name} className={`race-trail ${name}`} points={trailAt(side, minute).map(({ x, y }) => `${x},${y}`).join(' ')} />
      ))}
      {sides.flatMap(({ name, side }) =>
        side.crosses
          .filter(({ at }) => at <= minute && minute < at + CROSS_STAYS)
          .map(({ at, point }) => <path key={`${name}-${at}`} className={`race-cross ${name}`} d={crossPath(point)} />),
      )}
      {sides.map(({ name, side }) => {
        const { x, y } = pointAt(side, minute);
        return <circle key={name} className={`race-dot ${name}`} cx={x} cy={y} r={name === 'is-you' ? 10 : 9} />;
      })}
    </svg>
  );
}

/** 时限到了还没做完这间贵宾房的几边：对手写在下半格，你写在上半格。 */
function fines(race: Race, vip: VipRoom, minute: Minute): ('is-you' | 'is-rival')[] {
  if (minute < vip.deadline) return [];
  const late = (side: Race['you']): boolean =>
    !side.visits.some((visit) => visit.room === vip.room && visit.done && visit.to <= vip.deadline);
  return [...(late(race.you) ? (['is-you'] as const) : []), ...(late(race.rival) ? (['is-rival'] as const) : [])];
}

function crossPath({ x, y }: Point): string {
  const a = CROSS_ARM;
  return `M${x - a} ${y - a}L${x + a} ${y + a}M${x - a} ${y + a}L${x + a} ${y - a}`;
}
