/**
 * 动效的时间表和关键帧（src/ui/motion.ts）照最后一条日志直接核对，期望值不经 rooms.ts。tests/ui-motion.property.test.tsx
 * （generate 的世界）和 tests/ui-events.property.test.tsx（带事件的世界）共用，从前者挪过来，加上了事件：
 *
 * 1. 时间表的先后和上下限：0 不超过到门口的时刻，到门口不超过打扫做完（done），打扫做完不超过做完，做完不超过走路和自己的事
 *    的上限之和。走路那一段是日志的步行分钟加上加送毛巾停下的分钟：为 0 时到门口是 0，不然夹在走路的上下限之间。
 * 2. 圆点：日志没走路时没有这一段；走了路的，从日志的起点到 View 的 place（画出来的圆点），时刻从 0 到 arrive 不减，相邻两点
 *    不是同一条走廊上相邻的门位，就是乘电梯（两层的门位 0 之间），或者是加送毛巾停下的那个门位出现两次（到达和离开），
 *    停的长短是停下的分钟照走路的比例折算；没被叫住时一次都不停。
 * 3. 指针：起点、到门口（开始加步行，再加停下的分钟）和做完的百分比照日志和 timelineModel 的轴算；最后一帧的 left 和
 *    Timeline.tsx 画出来的 .tl-now 逐字相同，放完不跳。"现在几点"的标签不跟着滑，在做完时淡入。
 * 4. 方块填色只在打扫做完时，是那一间；填到打扫做完的那一刻（做完以后报修的，早于做完；没报修的就是做完）。休息只在休息时。
 *    这一步弹出了要回应的事件（View 的 prompts 不空、班次没结束）时，动作栏里那一块在做完时淡入。
 * 5. 结果句：是哪几句、按什么先后，和动作栏画出来的 data-result 正好一样（每间房都有描述）；开门看到、听到淋浴声、布草不够、
 *    来不及敲门在到门口时，加送毛巾在圆点到那个门位时，客人回来说请继续在到门口和做完之间，在门口看到的摘牌不晚于做完，
 *    别的在做完时。
 * 6. 强调一下只在四种事实成立时（照日志和 View 直接推）：做完的是赶上时限的贵宾房，电话报了房间，这一步在门口看到了摘牌，
 *    做完的是最后一间能做的房间。闪的方块正好是这几种事实涉及的房间（各一次），旗正好是那间贵宾房；四种都不成立时
 *    一下都不强调（不按次数）。事件的那几句都不强调。
 * 7. 关键帧：offset 在 0 到 1 之间不减；fill 只有 none 和 backwards；延迟不是负的，时长是正的，每一段都在上限之内。
 * 8. 选择器对得上：每一段的选择器在这一刻画出来的主界面（tests/helpers/markup.ts 照服务端渲染的结果找）里找得到元素，
 *    指针两件（竖线和圆点）、标签、圆点、方块、旗、结果句和事件那一块各是该有的个数。班次结束以后主界面换成结算页，不查。
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { expect } from 'vitest';
import { observe, type LogEntry, type Params, type RoomId, type State, type View, type World } from '../../src/engine';
import { floorGeometry, placePoint, type Point } from '../../src/ui/floorGeometry';
import { MARK_MS, motionPlan, RIPPLE_MS, tracksOf, WALK_MAX_MS, WALK_MIN_MS, WORK_MAX_MS, type MotionPlan, type Track } from '../../src/ui/motion';
import { screenProps } from '../../src/ui/shift';
import { ShiftScreen } from '../../src/ui/ShiftScreen';
import { percentOf, timelineModel } from '../../src/ui/timelineModel';
import { doorTime, towelsIn } from './events';
import { parseMarkup, selectAll } from './markup';
import { lastOf } from './play';

/** 一段动画最晚的结束：走路、自己的事、由近到远和强调的上限之和。 */
export const LATEST = WALK_MAX_MS + WORK_MAX_MS + RIPPLE_MS + MARK_MS;

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;

/** App 画出的主界面（没有预览）：经 screenProps 只拿 View 和 params。 */
export function motionScreenOf(world: World, state: State): string {
  const props = screenProps({ world, state, selected: null, page: 'shift', picking: false });
  return renderToStaticMarkup(
    <ShiftScreen
      view={props.view}
      params={props.params}
      selected={null}
      onSelect={ignore}
      onCancel={ignore}
      onConfirm={ignore}
      onSettlement={ignore}
    />,
  );
}

/** 这一步的四种事实，照最后一条日志和 View 直接推，不经 rooms.ts。 */
export interface Moments {
  /** 做完的是赶上时限的贵宾房：那一间。 */
  readonly vip: RoomId | null;
  /** 这通电话新报的房间（已退的和摘牌的）。 */
  readonly news: readonly RoomId[];
  /** 这一步在门口看到摘牌的房间。 */
  readonly noticed: readonly RoomId[];
  /** 做完的是最后一间能做的房间：做完的全部房间。 */
  readonly doneAll: readonly RoomId[];
}

export function momentsOf(view: View, entry: LogEntry): Moments {
  const { outcome } = entry;
  const cleaned = outcome.type === 'cleaned' ? view.rooms.find((room) => room.id === outcome.room) : undefined;
  const vip =
    cleaned !== undefined && cleaned.vipDeadline !== null && cleaned.doneAt !== null && cleaned.doneAt <= cleaned.vipDeadline
      ? cleaned.id
      : null;
  const news = outcome.type === 'called' ? [...outcome.newlyDeparted, ...outcome.newlyLifted] : [];
  const left = view.rooms.filter((room) => room.doneAt === null);
  const allDone = cleaned !== undefined && left.every((room) => room.kind === 'dnd' && !room.dndLifted);
  const doneAll = allDone ? view.rooms.filter((room) => room.doneAt !== null).map((room) => room.id) : [];
  return { vip, news, noticed: entry.noticedLifted, doneAll };
}

/** 两点是不是走一步能到的：同一条走廊上相邻的门位，或者两层的门位 0 之间（电梯）。 */
export function oneStep(a: Point, b: Point, params: Params): boolean {
  const geometry = floorGeometry(params);
  const places = geometry.floors.flatMap((band) =>
    Array.from({ length: band.doors + 1 }, (_, door) => ({ floor: band.floor, door, point: placePoint(geometry, { floor: band.floor, door }) })),
  );
  const from = places.find((place) => place.point.x === a.x && place.point.y === a.y);
  const to = places.find((place) => place.point.x === b.x && place.point.y === b.y);
  if (from === undefined || to === undefined) return false;
  if (from.floor === to.floor) return Math.abs(from.door - to.door) === 1;
  return from.door === 0 && to.door === 0;
}

/** Timeline.tsx 画出来的 .tl-now 的 left（行内样式里的原文）。 */
function drawnNow(html: string): string {
  const match = /<div class="tl-now" style="left:([^;"]+)/.exec(html);
  if (match?.[1] === undefined) throw new Error('主界面里没有 .tl-now');
  return match[1];
}

/** 浮点比较的容差（毫秒）。 */
const EPSILON = 1e-6;

/** 一个状态上的全部核对（文件开头第 1 到 8 条），返回时间表，没有日志时为 null。 */
export function checkMotion(world: World, state: State, label: string): MotionPlan | null {
  const { params } = world;
  const view = observe(world, state);
  const plan = motionPlan(view, params);
  const entry = view.log[view.log.length - 1];
  if (entry === undefined) {
    expect(plan, label).toBeNull();
    return null;
  }
  if (plan === null) throw new Error(`${label}：有日志却没有时间表`);
  const towels = towelsIn(entry);
  const stop = towels?.minutes ?? 0;
  const walking = entry.walk + stop;
  const scale = walking === 0 ? 0 : plan.arrive / walking;

  // 时间表的先后和上下限。
  expect(0, label).toBeLessThanOrEqual(plan.arrive);
  expect(plan.arrive, label).toBeLessThanOrEqual(plan.done + EPSILON);
  expect(plan.done, label).toBeLessThanOrEqual(plan.end + EPSILON);
  expect(plan.end, label).toBeLessThanOrEqual(WALK_MAX_MS + WORK_MAX_MS);
  if (walking === 0) expect(plan.arrive, label).toBe(0);
  else expect([WALK_MIN_MS <= plan.arrive, plan.arrive <= WALK_MAX_MS], label).toEqual([true, true]);

  // 圆点：加送毛巾的那个门位出现两次，别的相邻两点走一步能到。
  const geometry = floorGeometry(params);
  expect(plan.here, label).toEqual(placePoint(geometry, view.place));
  if (entry.walk === 0) {
    expect(plan.walk, label).toEqual([]);
  } else {
    expect(plan.walk[0], label).toEqual({ point: placePoint(geometry, entry.from), at: 0 });
    expect(lastOf(plan.walk).point, label).toEqual(plan.here);
    expect(lastOf(plan.walk).at, label).toBeCloseTo(plan.arrive, 6);
    let pauses = 0;
    for (let index = 1; index < plan.walk.length; index++) {
      const before = plan.walk[index - 1];
      const after = plan.walk[index];
      if (before === undefined || after === undefined) throw new Error('越界');
      expect(before.at, label).toBeLessThanOrEqual(after.at + EPSILON);
      if (before.point.x === after.point.x && before.point.y === after.point.y) {
        pauses++;
        if (towels === undefined) throw new Error(`${label}：没被叫住，圆点却停了`);
        expect(after.point, label).toEqual(placePoint(geometry, towels.place));
        expect(after.at - before.at, label).toBeCloseTo(stop * scale, 6);
      } else {
        expect(oneStep(before.point, after.point, params), `${label} 第 ${index} 步`).toBe(true);
      }
    }
    expect(pauses, label).toBe(towels === undefined ? 0 : 1);
  }

  // 指针：照日志和轴算；到门口含加送毛巾停下的分钟；最后一帧就是画出来的位置。
  const axis = timelineModel(view, params, null).end;
  expect(plan.clock, label).toEqual({
    from: percentOf(entry.start, axis),
    arrive: percentOf(doorTime(entry), axis),
    to: percentOf(view.minute, axis),
  });

  // 方块填色、打扫做完的时刻、休息、事件那一块。
  const filled = entry.outcome.type === 'cleaned' ? entry.outcome.room : null;
  expect(plan.filled, label).toBe(filled);
  expect(plan.rest, label).toBe(entry.outcome.type === 'breakTaken');
  const repaired = entry.events.some((record) => record.type === 'maintenance');
  if (filled === null || !repaired) expect(plan.done, label).toBeCloseTo(plan.end, 6);
  else expect(plan.done, label).toBeLessThan(plan.end);
  expect(plan.prompt, label).toBe(view.ended === null && view.prompts.length > 0);

  // 强调一下只在四种事实成立时。
  const moments = momentsOf(view, entry);
  const ringRooms = new Set([...(moments.vip === null ? [] : [moments.vip]), ...moments.news, ...moments.noticed, ...moments.doneAll]);
  expect(plan.rings.map((ring) => ring.room).sort(), label).toEqual([...ringRooms].sort());
  expect(plan.flags.map((flag) => flag.room), label).toEqual(moments.vip === null ? [] : [moments.vip]);
  const marked = plan.lines.filter((line) => line.mark).map((line) => line.kind);
  const expectedMarks = [
    ...(moments.news.length > 0 ? ['called'] : []),
    ...(moments.vip === null ? [] : ['vipInTime']),
    ...(moments.doneAll.length > 0 ? ['doneAll'] : []),
    ...(moments.noticed.length > 0 ? ['noticed'] : []),
  ];
  expect(marked, label).toEqual(expectedMarks);

  // 每一句出现的时刻。
  for (const line of plan.lines) {
    switch (line.kind) {
      case 'opened':
      case 'shower':
      case 'linenShort':
      case 'tooLate':
        expect(line.at, `${label} ${line.kind}`).toBe(plan.arrive);
        break;
      case 'towels':
        if (towels === undefined) throw new Error(`${label}：没被叫住却有加送毛巾那一句`);
        expect(line.at, `${label} ${line.kind}`).toBeCloseTo((towels.at - entry.start) * scale, 6);
        break;
      case 'guestStays':
        expect([plan.arrive <= line.at, line.at <= plan.end], `${label} ${line.kind}`).toEqual([true, true]);
        break;
      case 'noticed':
        expect(line.at, label).toBeLessThanOrEqual(plan.end);
        break;
      default:
        expect(line.at, `${label} ${line.kind}`).toBe(plan.end);
    }
  }

  // 关键帧；方块填色那一段正好到打扫做完。
  const tracks = tracksOf(plan);
  for (const track of tracks) checkTrack(track, `${label} ${track.target}`);
  if (filled !== null) {
    const fill = tracks.filter((track) => track.target === `.fp-room[data-room="${filled}"] > rect` && track.fill === 'backwards');
    expect(fill, label).toHaveLength(1);
    expect((fill[0]?.delay ?? 0) + (fill[0]?.duration ?? 0), label).toBeCloseTo(plan.done, 6);
  }

  // 选择器对得上画出来的主界面；结果句正好是画出来的那几句。班次结束以后主界面换成结算页，不查。
  if (view.ended === null) {
    const html = motionScreenOf(world, state);
    const root = parseMarkup(html);
    const drawnKinds = selectAll(root, '.ab-result').map((element) => element.attributes.get('data-result'));
    expect(plan.lines.map((line) => line.kind), label).toEqual(drawnKinds);
    for (const track of tracks) {
      const found = selectAll(root, track.target);
      expect(found.length, `${label} ${track.target}`).toBe(track.target === '.tl-now, .tl-now-dot' ? 2 : 1);
    }
    expect(selectAll(root, '.ab-prompt').length, label).toBe(plan.prompt ? 1 : 0);
    const clock = tracks.find((track) => track.target === '.tl-now, .tl-now-dot');
    if (clock !== undefined) expect(lastOf(clock.keyframes)['left'], label).toBe(drawnNow(html));
    // "现在几点"的标签写的是做完的钟点，不跟着滑：指针滑到头才淡入。
    const nowLabel = tracks.filter((track) => track.target === '.tl-now-label').map((track) => track.delay);
    expect(nowLabel, label).toEqual(clock === undefined ? [] : [plan.end]);
    // 事件那一块在这一步放完时淡入。
    const prompt = tracks.filter((track) => track.target === '.ab-prompt').map((track) => track.delay);
    expect(prompt, label).toEqual(plan.prompt ? [plan.end] : []);
  }
  return plan;
}

/** 一段动画本身的核对（文件开头第 7 条）。 */
export function checkTrack(track: Track, label: string): void {
  expect(['none', 'backwards'], label).toContain(track.fill);
  expect(track.delay, label).toBeGreaterThanOrEqual(0);
  expect(track.duration, label).toBeGreaterThan(0);
  expect(track.delay + track.duration, label).toBeLessThanOrEqual(LATEST + EPSILON);
  const offsets = track.keyframes.map((frame) => frame['offset']).filter((offset) => offset !== undefined);
  for (const [index, offset] of offsets.entries()) {
    expect(typeof offset, label).toBe('number');
    expect([0 <= Number(offset), Number(offset) <= 1], label).toEqual([true, true]);
    if (index > 0) expect(Number(offsets[index - 1]), label).toBeLessThanOrEqual(Number(offset));
  }
}
