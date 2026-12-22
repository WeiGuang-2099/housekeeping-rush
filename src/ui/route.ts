/**
 * 轨迹图的模型和画法（docs/DESIGN.md 的"轨迹图"）：把一班的日志推成一条路线，再按平面图的坐标画出来。结算页的轨迹图
 * （RouteMap.tsx）和回放（replay.ts）用它画你和对手两条线，对手是上一局的你、老手、新手或全知（老手 2026-12-22 加的，上一局
 * 同一天）。结算页的四边（你、老手、新手、全知）也在这里（SIDES），成绩表的四列用这一份名单；上一局只当对手，不进成绩表。
 * 纯函数，只读日志、params 和 floorGeometry.ts 的坐标，不产出文字，文字由组件取。事件进界面时（阶段 2 事件一项的第三步，docs/specs/2026-12-19-事件的界面.md 第 5 节）补上了事件的画法。
 *
 * 1. 还原路线：日志条目的 from、to、start、walk、outcome 配上 walkPath，就能还原逐个门位的走动，和 recall.ts 还原
 *    门位观察是同一个办法。每条日志从 entry.from 出发，entry.start 起沿 walkPath 走到 entry.to，到每个门位的时刻是
 *    entry.start 加它的 offset。这一步里被叫住加送毛巾的（日志的 events 里的 extraTowels，记着在哪个门位、停了几分钟），
 *    那个门位以后的到达时刻都往后挪停下的分钟数（停下的门位本身不挪：先到达，再被叫住），同 recall.ts。到达终点是
 *    entry.start + entry.walk 加这一步停下的分钟数，接着是这个动作自己的事（打扫、敲门、等待……）。
 * 2. 设计的轨迹图只列四样：
 *    - 走动：同层相邻两个门位之间一段，或者乘电梯一段（两层的门位 0 之间，时长是 liftMinutes）。walkPath 怎么走就怎么画，
 *      不抄近路。
 *    - 打扫：开门进了房间（结果是 cleaned 或 interrupted），线竖着进房间再出来。start 是到门口的时刻，end 是做完的时刻
 *      （做完以后报修的分钟不算）或者停下的时刻。一间房只画一个记号（ending）：做完的那一次是实心的结（'done'），按做完的
 *      先后编号，数的是房间；做到一半停下（客人回来说请稍后再来）、后来又回去接着做的那一次不画记号（'paused'），回去做完的
 *      那个结标上 resumed；到下班也没做完的（17:00 停下，或者客人回来以后没再回去）在最后一次开门的地方画虚线圈
 *      （'unfinished'），不编号。
 *    - 白跑：到了门口没进去，门外走廊上一个小叉，at 是到门口的时刻，cause 是原因：敲门被拒（knockRefused），听到淋浴声、
 *      加送毛巾以后车里的布草不够、加送毛巾以后来不及在 17:00 前敲一次门（turnedBack 的三种 reason）。白跑以后再来做完的
 *      房间，叉和结都有。
 *    - 等待：同一个门位整班的等待合成一个圆点（waits），记一共等了多少分钟、第一次在这里等是什么时候，按第一次的先后排。
 *      静态的图上，同一个门位的几个圆点会叠在一起，小的被大的盖住；新手没事做时"打电话、等待"交替，只合并紧挨着的几次
 *      会在同一处叠出一串。合成一个以后，圆点的大小就是"在这里一共等了多久"。
 * 3. 不加记号的：
 *    - 打电话：电话不走路，它的价值在什么时候打，平面图上画不出时刻，画上去又和等待的圆点叠在一起，留给阶段 2 的回放。
 *    - 补货、休息、还车：总在服务间，走回服务间的几段就是线的一部分，回了几趟在线上看得出来；还车是线的终点。
 *    - 事件：加送毛巾（只让后面的到达时刻往后挪）、报修、前台催房和回应都不加记号，它们不是你选的停留。违规和判负由
 *      结算页在图的一角盖章（RouteMap.tsx 的 stamp），不在路线里。
 *    - 判负的班次：最后一条日志是帮自称客人的人开门的那次回应，路线画到那一刻为止，终点是那间房的门位，不回服务间。
 * 4. 日志要首尾相接：每一条的 from 是上一条的 to（第一条的 from 就是开工的位置），步行分钟等于 walkPath 终点的 offset。
 *    对不上就抛错，不画一条悄悄出错的线。
 * 5. 画法（routeDrawing）：两条线（你和对手）画在同一张平面图上，重叠的地方错开：走廊上一上一下（LANE_DY，相隔 8），
 *    电梯旁乘电梯的竖线一左一右（LIFT_DX，相隔 10），进房间的竖线、结和叉一左一右（SPUR_DX，相隔 24；结的半径是 8，
 *    两个结碰不到）。对手的线一次只画一条（shownSides），所以几个对手的车道、电梯旁、进房间的偏移都一样。
 *    等待的圆点画在门位的点上，两边同心，半径随分钟数的平方根增长，有上限。画出来的折线相邻两点不是同一条
 *    水平线就是同一条竖线，所有点都在平面图里，结在房间方块里，叉在走廊里、位于门和这一边的车道之间
 *    （tests/ui-route.property.test.ts 查）。
 * 6. 下面的长度是 SVG 的用户单位，只管画面布局，不是玩法数值，不放 params（同 floorGeometry.ts 开头第 5 条）。它们按
 *    floorGeometry 现在的尺寸定：门位间距 136，走廊宽 40，房间 120 × 64；电梯右边和门位 1 的房间之间空 32，门位 0 的点
 *    在正中。改平面图的尺寸时要一起看。
 * 7. 纯函数：不修改日志，深度冻结的日志也能用；每次返回新建的对象，不和日志共用。
 */

import { walkPath, type LogEntry, type Minute, type Outcome, type Params, type Place, type RoomId } from '../engine';
import { placePoint, type FloorGeometry, type Point, type RoomBox } from './floorGeometry';

/**
 * 一间房开门那一次怎么收尾（文件开头第 2 条）：这一次做完了（'done'）；做到一半停下、后来又回去接着做（'paused'，
 * 不画记号）；做到一半停下、到下班也没做完（'unfinished'，这间房最后一次开门的地方画虚线圈）。
 */
export type KnotEnding = 'done' | 'paused' | 'unfinished';

/** 白跑的原因：敲门被拒，或者到了门口没进去的三种（日志 turnedBack 的 reason）。 */
export type CrossCause = 'knockRefused' | Extract<Outcome, { readonly type: 'turnedBack' }>['reason'];
/** 白跑的四种原因，图例按这个顺序列。 */
export const CROSS_CAUSES = ['knockRefused', 'showerNoise', 'linenShort', 'hardStop'] as const satisfies readonly CrossCause[];

/** 轨迹上的一项，按时间顺序。 */
export type RouteStep =
  /** 走一步：同层相邻两个门位之间，或者乘电梯（两层的门位 0 之间）。 */
  | { readonly kind: 'walk'; readonly from: Place; readonly to: Place; readonly start: Minute; readonly end: Minute }
  /**
   * 开门打扫：进房间的一趟。start 是到门口的时刻，end 是做完（不算做完以后报修的分钟）或者停下的时刻；ending 见
   * KnotEnding；resumed 是这间房以前开过门、做到一半停下，这一次是回来接着做。
   */
  | {
      readonly kind: 'knot';
      readonly room: RoomId;
      readonly place: Place;
      readonly start: Minute;
      readonly end: Minute;
      readonly ending: KnotEnding;
      readonly resumed: boolean;
    }
  /** 白跑：门外的一个小叉。at 是到门口的时刻，cause 是为什么没进去。 */
  | { readonly kind: 'cross'; readonly room: RoomId; readonly place: Place; readonly at: Minute; readonly cause: CrossCause };

/** 一个门位上整班的等待：一共等了多少分钟，第一次在这里等是什么时候。 */
export interface RouteWait {
  readonly place: Place;
  readonly minutes: Minute;
  readonly first: Minute;
}

/** 一班的路线。 */
export interface Route {
  /** 开工的位置（服务间）和最后的位置（还完车也在服务间；判负的班次是帮人开门的那间房的门位）。 */
  readonly start: Place;
  readonly end: Place;
  readonly steps: readonly RouteStep[];
  /** 每个门位至多一项，按 first 的先后。 */
  readonly waits: readonly RouteWait[];
}

function copyPlace(place: Place): Place {
  return { floor: place.floor, door: place.door };
}

function samePlace(a: Place, b: Place): boolean {
  return a.floor === b.floor && a.door === b.door;
}

/** 这一步在 place 这个门位被叫住加送毛巾、停了几分钟；没停是 0（文件开头第 1 条）。 */
function stopMinutes(entry: LogEntry, place: Place): Minute {
  return entry.events.reduce(
    (sum, event) => (event.type === 'extraTowels' && samePlace(event.place, place) ? sum + event.minutes : sum),
    0,
  );
}

/** 从一班的日志推出路线，规则见文件开头第 1 到 4 条。日志不首尾相接、步行分钟和 walkPath 对不上时抛错。 */
export function routeOf(log: readonly LogEntry[], params: Params): Route {
  // 日志是空的：initial 把人放在服务间。
  const start = copyPlace(log[0]?.from ?? params.layout.servicePoint);
  const steps: RouteStep[] = [];
  const waits: { readonly place: Place; minutes: Minute; readonly first: Minute }[] = [];
  let here: Place = start;
  for (const [index, entry] of log.entries()) {
    if (!samePlace(entry.from, here)) throw new Error(`轨迹：第 ${index} 条日志的起点不是上一条的终点`);
    const path = walkPath(entry.from, entry.to, params);
    if (path[path.length - 1]?.offset !== entry.walk) {
      throw new Error(`轨迹：第 ${index} 条日志的步行分钟和 walkPath 对不上`);
    }
    // 加送毛巾停下的门位以后，到达的时刻都往后挪（文件开头第 1 条）。
    let delay = 0;
    for (const [i, step] of path.entries()) {
      const previous = path[i - 1];
      if (previous !== undefined) {
        steps.push({
          kind: 'walk',
          from: copyPlace(previous.place),
          to: copyPlace(step.place),
          start: entry.start + previous.offset + delay,
          end: entry.start + step.offset + delay,
        });
      }
      delay += stopMinutes(entry, step.place);
    }

    const arrival = entry.start + entry.walk + delay;
    const { outcome } = entry;
    switch (outcome.type) {
      case 'cleaned':
        // 到门口就开门（客人不在、没有淋浴声），做 outcome.minutes 分钟做完；做完以后报修的分钟不算在结里。
        steps.push({
          kind: 'knot',
          room: outcome.room,
          place: copyPlace(entry.to),
          start: arrival,
          end: arrival + outcome.minutes,
          ending: 'done',
          resumed: false,
        });
        break;
      case 'interrupted':
        // 先当作到下班也没做完，后面还有这间房的结时再改成 paused（withEndings）。
        steps.push({
          kind: 'knot',
          room: outcome.room,
          place: copyPlace(entry.to),
          start: arrival,
          end: entry.end,
          ending: 'unfinished',
          resumed: false,
        });
        break;
      case 'knockRefused':
        steps.push({ kind: 'cross', room: outcome.room, place: copyPlace(entry.to), at: arrival, cause: 'knockRefused' });
        break;
      case 'turnedBack':
        steps.push({ kind: 'cross', room: outcome.room, place: copyPlace(entry.to), at: arrival, cause: outcome.reason });
        break;
      case 'waited': {
        const found = waits.find((wait) => samePlace(wait.place, entry.to));
        if (found === undefined) waits.push({ place: copyPlace(entry.to), minutes: outcome.minutes, first: entry.start });
        else found.minutes += outcome.minutes;
        break;
      }
      // 不加记号（文件开头第 3 条）。
      case 'called':
      case 'restocked':
      case 'breakTaken':
      case 'finished':
      case 'responded':
        break;
    }
    here = entry.to;
  }
  return { start, end: copyPlace(here), steps: withEndings(steps), waits: waits.map((wait) => ({ ...wait })) };
}

/**
 * 补上每个结的收尾（文件开头第 2 条）：停下的结后面还有同一间房的结，它是 'paused'（不画记号）；前面有过同一间房的结，
 * 这一个是回来接着做的（resumed）。做完的房间不能再做，所以做完的结后面不会再有同一间房的结。
 */
function withEndings(steps: readonly RouteStep[]): RouteStep[] {
  const knotsOf = (room: RoomId, from: number, to: number): boolean =>
    steps.slice(from, to).some((other) => other.kind === 'knot' && other.room === room);
  return steps.map((step, index) => {
    if (step.kind !== 'knot') return step;
    const later = knotsOf(step.room, index + 1, steps.length);
    const ending: KnotEnding = step.ending === 'unfinished' && later ? 'paused' : step.ending;
    return { ...step, ending, resumed: knotsOf(step.room, 0, index) };
  });
}

/** 结算页的四边：你、老手、新手和全知。成绩表的四列按这个顺序。 */
export type Side = 'you' | 'veteran' | 'novice' | 'oracle';
export const SIDES = ['you', 'veteran', 'novice', 'oracle'] as const satisfies readonly Side[];
/**
 * 轨迹图和回放里和你对照的那一边：上一局的你（同一个种子重玩过才有）、老手、新手或全知。默认是上一局，没有就是老手。
 * 对手的线一次只画一条。
 */
export type Rival = 'last' | Exclude<Side, 'you'>;
export const RIVALS = ['last', 'veteran', 'novice', 'oracle'] as const satisfies readonly Rival[];
/** 图上的一条线是谁的：你，或者对手。 */
export type RouteSide = 'you' | Rival;
/** 轨迹图显示哪几条线：两条都看（你和对手），只看你，只看对手。 */
export type RouteShown = 'both' | 'you' | 'rival';
export const ROUTE_SHOWN = ['both', 'you', 'rival'] as const satisfies readonly RouteShown[];
/** 轨迹图一角的章（docs/DESIGN.md 的"违规和判负"）：违规的班次盖"违规"，判负的班次盖"判负"。 */
export type RouteStamp = 'violation' | 'failed';

/** 显示的是哪几边：'both' 是你和对手（你在前），'you' 只有你，'rival' 只有对手。每次返回新的数组。 */
export function shownSides(shown: RouteShown, rival: Rival): RouteSide[] {
  switch (shown) {
    case 'both':
      return ['you', rival];
    case 'you':
      return ['you'];
    case 'rival':
      return [rival];
  }
}

/**
 * 一间房的记号（文件开头第 2 条）：做完的实心结，order 是这一边第几间做完的（从 1 数）；到下班也没做完的虚线圈，order 为
 * null。start 是这一次到门口的时刻，end 是做完或者停下的时刻；resumed 是回来接着做的那一次。
 */
export interface KnotMark {
  readonly room: RoomId;
  readonly order: number | null;
  readonly center: Point;
  readonly ending: Exclude<KnotEnding, 'paused'>;
  readonly resumed: boolean;
  readonly start: Minute;
  readonly end: Minute;
}

/** 白跑的叉：中心、到门口的时刻和原因。 */
export interface CrossMark {
  readonly room: RoomId;
  readonly center: Point;
  readonly at: Minute;
  readonly cause: CrossCause;
}

/** 等待的圆点：圆心在门位的点上，半径随一共等的分钟数增长。 */
export interface WaitMark {
  readonly center: Point;
  readonly radius: number;
  readonly minutes: Minute;
}

/** 一条路线画在平面图上的样子。 */
export interface RouteDrawing {
  /** 折线的点：从开工的位置起，沿走廊和电梯走，进房间打结、到门外打叉再回到走廊，最后回到服务间（判负的停在那间房门口）。 */
  readonly points: readonly Point[];
  readonly knots: readonly KnotMark[];
  readonly crosses: readonly CrossMark[];
  readonly waits: readonly WaitMark[];
}

/** 走廊上两条线上下错开：你在上，对手（一次只画一个）在下。 */
const LANE_DY = { you: -4, rival: 4 } as const;
/** 门位 0（电梯厅）：乘电梯那一段竖线左右错开，都在电梯和门位 1 的房间之间的空隙里。 */
const LIFT_DX = { you: -5, rival: 5 } as const;
/**
 * 门位 1 起：进房间的竖线、结和叉的横坐标，从门位的点往右。房号写在方块左边，结放在右半边，你在左、对手在右；
 * 加上结的半径也不出方块（方块半宽 60）。
 */
const SPUR_DX = { you: 12, rival: 36 } as const;
/** 叉在门外走廊上，离门这么远（走廊宽 40，车道离走廊中线 4）。 */
export const CROSS_GAP = 6;
/** 结的半径。 */
export const KNOT_RADIUS = 8;
/** 叉的半边长。 */
export const CROSS_ARM = 4;
/** 等待的圆点：WAIT_MIN 加 WAIT_SCALE 乘分钟数的平方根，最大 WAIT_MAX（放得进走廊的半宽 20，也放得进电梯旁空隙的半宽 16）。 */
const WAIT_MIN = 3;
const WAIT_SCALE = 1.4;
const WAIT_MAX = 15;

/** 这一边的线经过 place 时的点：门位的点（placePoint）按边错开，见文件开头第 5 条。 */
export function lanePoint(geometry: FloorGeometry, place: Place, side: RouteSide): Point {
  const point = placePoint(geometry, place);
  const lane = side === 'you' ? 'you' : 'rival';
  return { x: point.x + (place.door === 0 ? LIFT_DX[lane] : SPUR_DX[lane]), y: point.y + LANE_DY[lane] };
}

/** 等待圆点的半径：随分钟数增长（1 分钟约 4.4，20 分钟约 9.3），约 74 分钟起封顶 WAIT_MAX。 */
export function waitRadius(minutes: Minute): number {
  return Math.min(WAIT_MAX, WAIT_MIN + WAIT_SCALE * Math.sqrt(minutes));
}

/** 房间 room 的方块。平面图里没有这间房，或者它不在 place 这个门位上时抛错（结和叉就画不进它的方块）。 */
function boxOf(geometry: FloorGeometry, room: RoomId, place: Place): RoomBox {
  const box = geometry.rooms.find((candidate) => candidate.id === room);
  if (box === undefined) throw new Error(`轨迹：平面图里没有房间 ${room}`);
  if (!samePlace(box.place, place)) throw new Error(`轨迹：房间 ${room} 不在 ${place.floor} 楼门位 ${place.door}`);
  return box;
}

/** 一条路线画在平面图上的样子，画法见文件开头第 5 条。 */
export function routeDrawing(route: Route, geometry: FloorGeometry, side: RouteSide): RouteDrawing {
  const points: Point[] = [lanePoint(geometry, route.start, side)];
  const knots: KnotMark[] = [];
  const crosses: CrossMark[] = [];
  let done = 0;
  for (const step of route.steps) {
    switch (step.kind) {
      case 'walk':
        points.push(lanePoint(geometry, step.to, side));
        break;
      case 'knot': {
        // 从车道竖着进房间，到方块的正中，再竖着出来。停下、后来又回去做的那一次只画线，不画记号（文件开头第 2 条）。
        const at = lanePoint(geometry, step.place, side);
        const box = boxOf(geometry, step.room, step.place);
        const center = { x: at.x, y: box.y + box.height / 2 };
        points.push({ ...center }, { ...at });
        if (step.ending === 'paused') break;
        if (step.ending === 'done') done += 1;
        knots.push({
          room: step.room,
          order: step.ending === 'done' ? done : null,
          center,
          ending: step.ending,
          resumed: step.resumed,
          start: step.start,
          end: step.end,
        });
        break;
      }
      case 'cross': {
        // 房间在走廊上面时门在方块的下边，叉在门下面；房间在下面时门在方块的上边，叉在门上面。
        const at = lanePoint(geometry, step.place, side);
        const box = boxOf(geometry, step.room, step.place);
        const corridorY = placePoint(geometry, step.place).y;
        const y = box.y < corridorY ? box.y + box.height + CROSS_GAP : box.y - CROSS_GAP;
        const center = { x: at.x, y };
        points.push({ ...center }, { ...at });
        crosses.push({ room: step.room, center, at: step.at, cause: step.cause });
        break;
      }
    }
  }
  const waits = route.waits.map((wait) => ({
    center: placePoint(geometry, wait.place),
    radius: waitRadius(wait.minutes),
    minutes: wait.minutes,
  }));
  return { points, knots, crosses, waits };
}
