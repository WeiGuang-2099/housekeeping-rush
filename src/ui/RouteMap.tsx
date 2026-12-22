/**
 * 轨迹图（docs/DESIGN.md 的"轨迹图"）：把你和对手这一班的路线画在同一张平面图上，对手是上一局的你、老手、新手或全知（全知的
 * 路线是结算里它照做的那一份走法，settlement.ts 开头第 3 条）。结算页（SettlementScreen.tsx）放完回放以后用它。路线和坐标由 route.ts 的纯函数
 * 从日志推出（routeOf、routeDrawing），这里只管画；文字一律从语言包取，房号和结里的数字不是语言文字。
 *
 * 1. 底图是 FloorBase.tsx（楼层名、走廊、电梯、服务间），和主界面的平面图同一份坐标（floorGeometry.ts）。房间只画方块和
 *    房号（方块左边、竖直居中），不画状态图标和说明：这是一班结束以后的图，状态没有意义。
 * 2. 只画 shown 和 rival 选的那几边（route.ts 的 shownSides）：对手的线一次只画一条。画的先后：线、等待的圆点、叉、结，
 *    记号压在线上面。
 *    - 线：你是墨色实线（is-you），对手不管是谁都是强调色虚线（is-rival，index.css），颜色之外再用线型区分。一边从没离开过服务间
 *      （折线不到两个点）就不画它的线。
 *    - 等待：两边的圆点合在一起，按半径从大到小画，半径相同时先画你的；两边同心、半透明，小的总在上面。
 *    - 叉和结：形状两边相同，颜色按边。结里写这一边第几间做完的（数的是房间，回来接着做完的房间只有一个结）；到下班也
 *      没做完的房间是虚线圈（is-unfinished），不写数字（route.ts 开头第 2 条）。叉是白跑：敲门被拒、听到淋浴声、
 *      布草不够、来不及敲门，提示文字写原因。
 *    每个记号带提示文字（<title>，format.ts 的 knotTitle、crossTitle、waitTitle）。
 * 3. 图例只列图上真画了的：画出折线的那几边各一条线（对手那条的名字跟着对手换）；有做完的结列"打扫"，有虚线圈列
 *    "没做完"；有叉列"白跑"和画了的那几种原因（按 route.ts 的 CROSS_CAUSES 的顺序），有圆点列"等待"。图例里的小样例
 *    用 rm-key 开头的类名，和图上的记号分开，渲染测试按 rm-line、rm-knot 这些类名数图上的记号。
 * 4. 图的无障碍名称写的是画出来的是谁的路线（format.ts 的 routeLabelText）：跟着对手换，也跟着显示哪几条线换。
 * 5. 章（stamp，docs/DESIGN.md 的"违规和判负"）：违规的班次在图的右上角盖"违规"，判负的班次盖"判负"。章说的是你这一班，
 *    只在画了你的线时盖（只看对手时不盖）。章是图上面的一行字（rm-stamp），不在 SVG 里，图横着滚动时它不跟着动。
 * 6. 不带状态：对手和显示哪几边由属性 rival、shown 决定，切换的状态在结算页，渲染测试才测得到各种组合。
 */

import { useText, type UiText } from '../content';
import type { LogEntry, Params } from '../engine';
import { FloorBase } from './FloorBase';
import { floorGeometry, type Point } from './floorGeometry';
import { crossCauseText, crossTitle, knotTitle, routeLabelText, sideName, stampText, waitTitle } from './format';
import {
  CROSS_ARM,
  CROSS_CAUSES,
  KNOT_RADIUS,
  routeDrawing,
  routeOf,
  shownSides,
  type Rival,
  type RouteDrawing,
  type RouteShown,
  type RouteSide,
  type RouteStamp,
  type WaitMark,
} from './route';

/** 房号的排版（SVG 用户单位）：离方块左边的距离、基线在竖直中线下面多少。 */
const ROOM_ID_INSET = 10;
const ROOM_ID_DROP = 5;

export interface RouteMapProps {
  /** 你和对手这一班的日志。 */
  readonly logs: { readonly you: readonly LogEntry[]; readonly rival: readonly LogEntry[] };
  readonly params: Params;
  /** 显示哪几条线：两条都看、只看你、只看对手。 */
  readonly shown: RouteShown;
  /** 对手是谁：图例和提示文字里的名字。 */
  readonly rival: Rival;
  /** 你这一班的章（文件开头第 5 条）：违规、判负；都不是为 null。 */
  readonly stamp: RouteStamp | null;
}

/** 一边画出来的样子。 */
interface SideDrawing {
  readonly side: RouteSide;
  readonly drawing: RouteDrawing;
}

export function RouteMap({ logs, params, shown, rival, stamp }: RouteMapProps) {
  const t = useText();
  const geometry = floorGeometry(params);
  const drawn: readonly SideDrawing[] = shownSides(shown, rival).map((side) => ({
    side,
    drawing: routeDrawing(routeOf(side === 'you' ? logs.you : logs.rival, params), geometry, side),
  }));
  const lines = drawn.filter(({ drawing }) => drawing.points.length > 1);
  const waits = drawn
    .flatMap(({ side, drawing }) => drawing.waits.map((wait) => ({ side, wait })))
    // 排序是稳定的：半径相同时照 shownSides 的先后，你在前。
    .sort((a, b) => b.wait.radius - a.wait.radius);
  const stamped = stamp !== null && drawn.some(({ side }) => side === 'you') ? stamp : null;

  return (
    <figure className="route-map">
      {stamped !== null && (
        <p className={`rm-stamp is-${stamped}`} data-stamp={stamped}>
          {stampText(stamped, t)}
        </p>
      )}
      <div className="fp-scroll">
        <svg
          className="fp-svg rm-svg"
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          role="img"
          aria-label={routeLabelText(shown, rival, t)}
        >
          <FloorBase geometry={geometry} />

          {geometry.rooms.map((box) => (
            <g key={box.id} className="rm-room" data-room={box.id}>
              <rect x={box.x} y={box.y} width={box.width} height={box.height} rx={6} />
              <text className="rm-room-id" x={box.x + ROOM_ID_INSET} y={box.y + box.height / 2 + ROOM_ID_DROP}>
                {box.id}
              </text>
            </g>
          ))}

          {lines.map(({ side, drawing }) => (
            <polyline key={side} className={`rm-line ${sideClass(side)}`} data-side={side} points={pointsText(drawing.points)}>
              <title>{t.settlement.line(sideName(side, t))}</title>
            </polyline>
          ))}

          {waits.map(({ side, wait }) => (
            <circle
              key={`${side}-${wait.center.x}-${wait.center.y}`}
              className={`rm-wait ${sideClass(side)}`}
              data-side={side}
              cx={wait.center.x}
              cy={wait.center.y}
              r={wait.radius}
            >
              <title>{waitTitle(wait, side, t)}</title>
            </circle>
          ))}

          {drawn.flatMap(({ side, drawing }) =>
            drawing.crosses.map((cross, index) => (
              <g
                key={`${side}-${index}`}
                className={`rm-cross ${sideClass(side)}`}
                data-side={side}
                data-room={cross.room}
                data-cause={cross.cause}
              >
                <title>{crossTitle(cross, side, params, t)}</title>
                <path d={crossPath(cross.center)} />
              </g>
            )),
          )}

          {drawn.flatMap(({ side, drawing }) =>
            drawing.knots.map((knot, index) => (
              <g
                key={`${side}-${index}`}
                className={`rm-knot ${sideClass(side)}${knot.ending === 'unfinished' ? ' is-unfinished' : ''}`}
                data-side={side}
                data-room={knot.room}
              >
                <title>{knotTitle(knot, side, t)}</title>
                <circle cx={knot.center.x} cy={knot.center.y} r={KNOT_RADIUS} />
                {knot.order !== null && (
                  <text className="rm-knot-order" x={knot.center.x} y={knot.center.y}>
                    {knot.order}
                  </text>
                )}
              </g>
            )),
          )}
        </svg>
      </div>
      <figcaption className="rm-legend">
        {legendOf(lines, drawn, waits, t).map((item) => (
          <span key={item.mark} className="rm-legend-item" data-mark={item.mark}>
            <svg className="rm-key" viewBox="0 0 28 16" aria-hidden="true" focusable="false">
              <KeySample mark={item.mark} />
            </svg>
            {item.text}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** 一边的记号怎么上色：你，或者对手（不管是谁，样子一样）。 */
export function sideClass(side: RouteSide): string {
  return side === 'you' ? 'is-you' : 'is-rival';
}

/** 折线的 points 属性：x,y 用空格隔开。 */
function pointsText(points: readonly Point[]): string {
  return points.map((point) => `${point.x},${point.y}`).join(' ');
}

/** 叉：两条交叉的短线，半边长 CROSS_ARM。 */
function crossPath(center: Point): string {
  const { x, y } = center;
  const a = CROSS_ARM;
  return `M${x - a} ${y - a}L${x + a} ${y + a}M${x - a} ${y + a}L${x + a} ${y - a}`;
}

/** 图例的一项：哪种记号，旁边的字。 */
type LegendMark = 'line-you' | 'line-rival' | 'knot' | 'unfinished' | 'cross' | 'wait';
interface LegendItem {
  readonly mark: LegendMark;
  readonly text: string;
}

/** 图例：只列图上真画了的记号（文件开头第 3 条）。 */
function legendOf(
  lines: readonly SideDrawing[],
  drawn: readonly SideDrawing[],
  waits: readonly { readonly side: RouteSide; readonly wait: WaitMark }[],
  t: UiText,
): LegendItem[] {
  const knots = drawn.flatMap(({ drawing }) => drawing.knots);
  const crosses = drawn.flatMap(({ drawing }) => drawing.crosses);
  const items: LegendItem[] = lines.map(({ side }) => ({
    mark: side === 'you' ? 'line-you' : 'line-rival',
    text: t.settlement.line(sideName(side, t)),
  }));
  if (knots.some((knot) => knot.ending === 'done')) items.push({ mark: 'knot', text: t.settlement.knot });
  if (knots.some((knot) => knot.ending === 'unfinished')) items.push({ mark: 'unfinished', text: t.settlement.unfinished });
  if (crosses.length > 0) {
    const causes = CROSS_CAUSES.filter((cause) => crosses.some((cross) => cross.cause === cause));
    items.push({ mark: 'cross', text: t.settlement.cross(causes.map((cause) => crossCauseText(cause, t))) });
  }
  if (waits.length > 0) items.push({ mark: 'wait', text: t.settlement.wait });
  return items;
}

/** 图例里的小样例，画在 28 × 16 的格子里。结、叉、圆点的形状两边相同，样例用中性的颜色（index.css）。 */
function KeySample({ mark }: { readonly mark: LegendMark }) {
  switch (mark) {
    case 'line-you':
      return <line className="rm-key-line is-you" x1={2} y1={8} x2={26} y2={8} />;
    case 'line-rival':
      return <line className="rm-key-line is-rival" x1={2} y1={8} x2={26} y2={8} />;
    case 'knot':
      return (
        <g className="rm-key-knot">
          <circle cx={14} cy={8} r={6.5} />
          <text className="rm-key-order" x={14} y={8}>
            1
          </text>
        </g>
      );
    case 'unfinished':
      return (
        <g className="rm-key-knot is-unfinished">
          <circle cx={14} cy={8} r={6.5} />
        </g>
      );
    case 'cross':
      return <path className="rm-key-cross" d={crossPath({ x: 14, y: 8 })} />;
    case 'wait':
      return <circle className="rm-key-wait" cx={14} cy={8} r={6} />;
  }
}
