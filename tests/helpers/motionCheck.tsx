/**
 * 动效的时间表和关键帧（src/ui/motion.ts）照最后一条日志直接核对，期望值不经 rooms.ts。tests/ui-motion.property.test.tsx
 * （generate 的世界）和 tests/ui-events.property.test.tsx（带事件的世界）共用，从前者挪过来，加上了事件；2026-12-22 加上了
 * 赶车的那一条（第 9 条）和慢慢开的门（第 10 条）：
 *
 * 1. 时间表的先后和上下限：0 不超过到门口的时刻，到门口不超过打扫做完（done），打扫做完不超过做完，做完不超过走路和自己的事
 *    的上限之和。走路那一段是日志的步行分钟加上加送毛巾停下的分钟：为 0 时到门口是 0，不然夹在走路的上下限之间。
 * 2. 圆点：日志没走路时没有这一段；走了路的，从日志的起点到 View 的 place（画出来的圆点），时刻从 0 到 arrive 不减，相邻两点
 *    不是同一条走廊上相邻的门位，就是乘电梯（两层的门位 0 之间），或者是加送毛巾停下的那个门位出现两次（到达和离开），
 *    停的长短是停下的分钟照走路的比例折算；没被叫住时一次都不停。
 * 3. 指针：起点、到门口（开始加步行，再加停下的分钟）和做完的百分比照日志和 timelineModel 的轴算；最后一帧的 left 和
 *    Timeline.tsx 画出来的 .tl-now 逐字相同，放完不跳。大字的钟点（.bb-now）不跟着滑，在做完时淡入。
 * 4. 方块填色只在打扫做完时，是那一间；填到打扫做完的那一刻（做完以后报修的，早于做完；没报修的就是做完）。休息只在休息时。
 *    这一步弹出了要回应的事件（View 的 prompts 不空、班次没结束）时，动作栏里那一块在做完时淡入。
 * 5. 结果句：是哪几句、按什么先后，和动作栏画出来的 data-result 正好一样（每间房都有描述）；开门看到、听到淋浴声、布草不够、
 *    来不及敲门在到门口时，加送毛巾在圆点到那个门位时，客人回来说请继续在到门口和做完之间，在门口看到的摘牌不晚于做完，
 *    别的在做完时。整屏里定成败的门揭晓以后另有一句（data-result 是 door），排在最后，动效不管它。
 * 6. 强调一下只在四种事实成立时（照日志和 View 直接推）：做完的是赶上时限的贵宾房，电话报了房间，这一步在门口看到了摘牌，
 *    做完的是最后一间能做的房间。闪的方块正好是这几种事实涉及的房间（各一次），旗正好是那间贵宾房；四种都不成立时
 *    一下都不强调（不按次数）。事件的那几句都不强调。
 * 7. 关键帧：offset 在 0 到 1 之间不减；fill 只有 none 和 backwards；延迟不是负的，时长是正的，每一段都在上限之内。
 * 8. 选择器对得上：每一段的选择器在这一刻画出来的主界面（tests/helpers/markup.ts 照服务端渲染的结果找）里找得到元素，
 *    指针两件（竖线和圆点）、钟点、圆点、方块、旗、结果句和事件那一块各是该有的个数；大字和刚才变了几分钟照写没写出来数。
 *    班次结束以后主界面换成结算页，不查。
 * 9. 赶车的那一条：和这一步以前、以后画出来的样子比。大字的字变了，数和刚才变了几分钟才落下来；小字的字变了才淡入；时间轴上
 *    那一段的第一帧，就是把以前的余量画在现在这条轴上的样子，画出来的位置变了就一定有这一段，两边的数一样就没有。
 *    开工（没有以前）和班次结束时什么也不动。
 * 10. 慢慢开的门：去打扫的每一步，都照定成败的门那样分两段放一遍。前一段只有圆点（同整段）、指针和钟点，选择器在到了门口那一刻
 *    画出来的样子里找得到，指针停在那时画出来的 .tl-now；后一段没有圆点，指针从到门口接着滑到画出来的位置，别的每一段都是整段里的
 *    那一段，早了走路那么久（比到门口还早的，和揭晓一起）。
 *
 * 画出来的样子有两种，核对的条文一样：
 * - checkMotion 只画动效动到的几块（赶车的那一条、时间轴、平面图、动作栏），把握照 noise 编一个（madeUpBars）。余量是真的
 *   （src/ui/slack.ts 只做加减法），今天那班怎么样了、说哪一班、几成是编的，稳了、赶不上了、换一班车说都碰得到。不抽样，
 *   轨迹的每一步都查得起；撒得密的事件（时刻可能在公开的时段以外，抽样抽不出来）也能查。
 * - checkWholeScreen 画 App 会画的整屏（tests/helpers/screen.tsx），把握和定成败的门都真的抽样算（bus.ts、door.ts）。
 */

import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect } from 'vitest';
import type { LogEntry, Minute, Params, RoomId, View } from '../../src/engine';
import { ActionBar } from '../../src/ui/ActionBar';
import { busBar, type BusBar as Bar } from '../../src/ui/bus';
import { BusBar } from '../../src/ui/BusBar';
import { atDoor, doorOf } from '../../src/ui/door';
import { floorGeometry, placePoint, type Point } from '../../src/ui/floorGeometry';
import { FloorPlan } from '../../src/ui/FloorPlan';
import {
  afterDoorTracks,
  MARK_MS,
  motionPlan,
  motionTracks,
  RIPPLE_MS,
  toDoorTracks,
  tracksOf,
  WALK_MAX_MS,
  WALK_MIN_MS,
  WORK_MAX_MS,
  type BarMove,
  type MotionPlan,
  type Track,
} from '../../src/ui/motion';
import { earliestFinish, slackChange } from '../../src/ui/slack';
import { Timeline } from '../../src/ui/Timeline';
import { percentOf, timelineModel } from '../../src/ui/timelineModel';
import { doorTime, towelsIn } from './events';
import { parseMarkup, selectAll } from './markup';
import { at, lastOf } from './play';
import { appScreen, dataOf, type ScreenStep } from './screen';

/** 一段动画最晚的结束：走路、自己的事、由近到远和强调的上限之和。 */
export const LATEST = WALK_MAX_MS + WORK_MAX_MS + RIPPLE_MS + MARK_MS;

/** 指针、大字的钟点、圆点和赶车那一条的几样东西的选择器。 */
const HAND = '.tl-now, .tl-now-dot';
const CLOCK = '.bb-now';
const YOU = '.fp-you';
const GAP = '.tl-gap';
const EARLY = '.tl-early';
const NUMBERS = '.bb-big > b, .bb-change';
const ODDS = '.bb-odds';

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;

/** 赶车的那一条和时间轴，照主界面的接法（ShiftScreen.tsx）：违规了、班次结束了时间轴上不画余量。 */
function topOf(view: View, params: Params, line: Minute, bar: Bar | null, change: Minute): ReactNode {
  return (
    <>
      <BusBar now={view.minute} until={null} line={line} bar={bar} change={change} />
      <Timeline
        view={view}
        params={params}
        line={line}
        preview={null}
        gap={bar === null || bar.today === 'void' ? null : { early: bar.earliest.at, bus: bar.bus }}
      />
    </>
  );
}

/** 动效动到的几块，赶车的那一条用给的数。 */
function piecesOf(view: View, params: Params, line: Minute, bar: Bar | null, change: Minute): string {
  return renderToStaticMarkup(
    <>
      {topOf(view, params, line, bar, change)}
      <FloorPlan view={view} params={params} preview={null} onSelect={ignore} />
      <ActionBar view={view} params={params} preview={null} onSelect={ignore} onCancel={ignore} onConfirm={ignore} />
    </>,
  );
}

/**
 * 编的赶车那一条：余量照 slack.ts 真的算；今天那班怎么样了、说哪一班、几成由 noise 定，照 bus.ts 的规矩编（还说不准就说今天那班；
 * 稳了说它或者前一班，赶不上了说后一班；违规了没有几成；班次结束了没有）。noise 的数小，相邻两步常常编出一样的，没变的那种也碰得到。
 */
export function madeUpBars(params: Params, line: Minute, noise: readonly number[]): (view: View) => Bar | null {
  return (view) => {
    if (view.ended !== null) return null;
    const roll = at(noise, view.log.length % noise.length);
    const { every } = params.bus;
    const tenths = 2 + (roll % 3);
    const fates: readonly Pick<Bar, 'today' | 'bus' | 'tenths'>[] = [
      { today: 'open', bus: line, tenths },
      { today: 'safe', bus: line, tenths: 10 },
      { today: 'safe', bus: line - every, tenths },
      { today: 'lost', bus: line + every, tenths },
    ];
    const fate = view.violation ? { today: 'void' as const, bus: line, tenths: 0 } : at(fates, Math.floor(roll / 3) % fates.length);
    const earliest = earliestFinish(view, params);
    return { line, ...fate, slack: fate.bus - earliest.at, earliest };
  };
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

/** 画出来的余量那一段和"最早"那根线的位置（行内样式里的原文）；没画为 null。 */
function drawnGap(html: string): { readonly left: string; readonly width: string; readonly early: string } | null {
  const gap = /<div class="tl-gap(?: is-short)?" style="left:([^;"]+);width:([^;"]+);/.exec(html);
  const early = /<div class="tl-early"[^>]*style="left:([^;"]+);/.exec(html);
  if (gap?.[1] === undefined || gap[2] === undefined || early?.[1] === undefined) {
    if (gap !== null || early !== null) throw new Error('余量那一段和"最早"那根线只画了一样');
    return null;
  }
  return { left: gap[1], width: gap[2], early: early[1] };
}

/** 赶车的那一条写出来的大字和小字（标签去掉，不写刚才变了几分钟）。 */
function drawnWords(bar: Bar, line: Minute): { readonly big: string; readonly small: string } {
  const html = renderToStaticMarkup(<BusBar now={0} until={null} line={line} bar={bar} change={0} />);
  const wordsIn = (name: string): string => {
    const match = new RegExp(`<p class="${name}(?: is-short)?">(.*?)</p>`).exec(html);
    if (match?.[1] === undefined) throw new Error(`赶车的那一条里没有 ${name}`);
    return match[1].replace(/<[^>]*>/g, '');
  };
  return { big: wordsIn('bb-slack'), small: wordsIn('bb-odds') };
}

/** 浮点比较的容差（毫秒）。 */
const EPSILON = 1e-6;

/** 一步的全部核对（文件开头第 1 到 10 条），只画动效动到的几块，把握是编的。返回时间表，没有日志时为 null。 */
export function checkMotion(step: ScreenStep, noise: readonly number[], label: string): MotionPlan | null {
  const { view, before, params } = dataOf(step);
  const bars = madeUpBars(params, step.line, noise);
  const move: BarMove = { from: before === null ? null : bars(before), to: bars(view) };
  const html = (): string => piecesOf(view, params, step.line, move.to, slackChange(before, view, params));
  return check(step, move, html, false, label);
}

/** 一步的全部核对，画 App 会画的整屏，把握和定成败的门都真的抽样算（见文件开头）。 */
export function checkWholeScreen(step: ScreenStep, label: string): MotionPlan | null {
  const { view, before, params } = dataOf(step);
  const { line } = step;
  const move: BarMove = { from: before === null ? null : busBar(before, params, line), to: busBar(view, params, line) };
  const door = doorOf(before, view, params, line) !== null;
  const html = (): string => {
    const whole = appScreen(step);
    // 整屏顶上的两块就是照这两边的数画的：动效的第一帧、最后一帧才接得上。
    expect(whole, label).toContain(renderToStaticMarkup(topOf(view, params, line, move.to, slackChange(before, view, params))));
    return whole;
  };
  return check(step, move, html, door, label);
}

/** 文件开头第 1 到 10 条。draw 画出这一刻的样子；door 是这一步开了定成败的门（整屏的动作栏最后多一句）。 */
function check(step: ScreenStep, move: BarMove, draw: () => string, door: boolean, label: string): MotionPlan | null {
  const { line } = step;
  const { view, before, params } = dataOf(step);
  const plan = motionPlan(view, params, line, move);
  const entry = view.log[view.log.length - 1];
  if (entry === undefined) {
    expect(plan, label).toBeNull();
    expect(motionTracks(view, params, line, move), label).toEqual([]);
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
      const from = at(plan.walk, index - 1);
      const to = at(plan.walk, index);
      expect(from.at, label).toBeLessThanOrEqual(to.at + EPSILON);
      if (from.point.x === to.point.x && from.point.y === to.point.y) {
        pauses++;
        if (towels === undefined) throw new Error(`${label}：没被叫住，圆点却停了`);
        expect(to.point, label).toEqual(placePoint(geometry, towels.place));
        expect(to.at - from.at, label).toBeCloseTo(stop * scale, 6);
      } else {
        expect(oneStep(from.point, to.point, params), `${label} 第 ${index} 步`).toBe(true);
      }
    }
    expect(pauses, label).toBe(towels === undefined ? 0 : 1);
  }

  // 指针：照日志和轴算；到门口含加送毛巾停下的分钟；最后一帧就是画出来的位置。
  const axis = timelineModel(view, params, line).end;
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
  const marked = plan.lines.filter((one) => one.mark).map((one) => one.kind);
  const expectedMarks = [
    ...(moments.news.length > 0 ? ['called'] : []),
    ...(moments.vip === null ? [] : ['vipInTime']),
    ...(moments.doneAll.length > 0 ? ['doneAll'] : []),
    ...(moments.noticed.length > 0 ? ['noticed'] : []),
  ];
  expect(marked, label).toEqual(expectedMarks);

  // 每一句出现的时刻。
  for (const one of plan.lines) {
    switch (one.kind) {
      case 'opened':
      case 'shower':
      case 'linenShort':
      case 'tooLate':
        expect(one.at, `${label} ${one.kind}`).toBe(plan.arrive);
        break;
      case 'towels':
        if (towels === undefined) throw new Error(`${label}：没被叫住却有加送毛巾那一句`);
        expect(one.at, `${label} ${one.kind}`).toBeCloseTo((towels.at - entry.start) * scale, 6);
        break;
      case 'guestStays':
        expect([plan.arrive <= one.at, one.at <= plan.end], `${label} ${one.kind}`).toEqual([true, true]);
        break;
      case 'noticed':
        expect(one.at, label).toBeLessThanOrEqual(plan.end);
        break;
      default:
        expect(one.at, `${label} ${one.kind}`).toBe(plan.end);
    }
  }

  // 关键帧；方块填色那一段正好到打扫做完。motionTracks 就是照这份时间表画的，没有把意外吞掉。
  const tracks = tracksOf(plan);
  expect(motionTracks(view, params, line, move), label).toEqual(tracks);
  for (const track of tracks) checkTrack(track, `${label} ${track.target}`);
  if (filled !== null) {
    const fill = tracks.filter((track) => track.target === `.fp-room[data-room="${filled}"] > rect` && track.fill === 'backwards');
    expect(fill, label).toHaveLength(1);
    expect((fill[0]?.delay ?? 0) + (fill[0]?.duration ?? 0), label).toBeCloseTo(plan.done, 6);
  }

  // 下面都照画出来的样子查。班次结束以后主界面换成结算页，不查。
  if (view.ended !== null) {
    expect(plan.bar, label).toEqual({ gap: null, slack: false, odds: false });
    return plan;
  }
  const html = draw();
  const root = parseMarkup(html);

  // 选择器对得上；结果句正好是画出来的那几句。
  const drawnKinds = selectAll(root, '.ab-result').map((element) => element.attributes.get('data-result'));
  expect(drawnKinds, label).toEqual([...plan.lines.map((one) => one.kind), ...(door ? ['door'] : [])]);
  for (const track of tracks) checkFound(track, root, move, `${label} ${track.target}`);
  expect(selectAll(root, '.ab-prompt').length, label).toBe(plan.prompt ? 1 : 0);
  const hand = tracks.find((track) => track.target === HAND);
  if (hand !== undefined) expect(lastOf(hand.keyframes)['left'], label).toBe(drawnNow(html));
  // 大字的钟点写的是做完的时刻，不跟着滑：指针滑到头才淡入。
  expect(delaysOf(tracks, CLOCK), label).toEqual(hand === undefined ? [] : [plan.end]);
  // 事件那一块在这一步放完时淡入。
  expect(delaysOf(tracks, '.ab-prompt'), label).toEqual(plan.prompt ? [plan.end] : []);

  checkBar(step, move, plan, tracks, html, label);
  if (before !== null && entry.action.type === 'service') checkHalves(step, before, entry, move, plan, tracks, html, label);
  return plan;
}

/** 选择器是 target 的几段各延迟多久。 */
function delaysOf(tracks: readonly Track[], target: string): number[] {
  return tracks.filter((track) => track.target === target).map((track) => track.delay);
}

/** 一段的选择器在画出来的样子里找得到几个元素（文件开头第 8 条）。 */
function checkFound(track: Track, root: ReturnType<typeof parseMarkup>, move: BarMove, label: string): void {
  const found = selectAll(root, track.target).length;
  if (track.target === HAND) expect(found, label).toBe(2);
  else if (track.target === NUMBERS) expect(found, label).toBe(numbersDrawn(move));
  else expect(found, label).toBe(1);
}

/** 大字里的数和刚才变了几分钟写出来几样：正好踩着点时没有数，最早没变时没有后面那一样，违规了都没有。 */
function numbersDrawn({ from, to }: BarMove): number {
  if (from === null || to === null || to.today === 'void') return 0;
  return (to.slack === 0 ? 0 : 1) + (from.earliest.at === to.earliest.at ? 0 : 1);
}

/** 赶车的那一条变了什么（文件开头第 9 条）。 */
function checkBar(step: ScreenStep, move: BarMove, plan: MotionPlan, tracks: readonly Track[], html: string, label: string): void {
  const { line } = step;
  const { view, params } = dataOf(step);
  const targets = new Set(tracks.map((track) => track.target));
  const { from, to } = move;
  if (from === null || to === null) {
    expect([GAP, EARLY, NUMBERS, ODDS].filter((target) => targets.has(target)), label).toEqual([]);
    return;
  }
  const [old, now] = [drawnWords(from, line), drawnWords(to, line)];
  // 大字的字没变（余量没变、说的还是那一班），数就不落下来。没有数可落的（违规、正好踩着点）放不放都一样。
  if (numbersDrawn(move) > 0) expect(targets.has(NUMBERS), `${label} 大字从"${old.big}"到"${now.big}"`).toBe(old.big !== now.big);
  expect(targets.has(ODDS), `${label} 小字从"${old.small}"到"${now.small}"`).toBe(old.small !== now.small);
  // 时间轴上那一段：以前的余量画在现在这条轴上，就是第一帧；最后停在画出来的位置。
  const was = drawnGap(renderToStaticMarkup(topOf(view, params, line, from, 0)));
  const drawn = drawnGap(html);
  const gap = tracks.filter((track) => track.target === GAP).map((track) => track.keyframes);
  const early = tracks.filter((track) => track.target === EARLY).map((track) => track.keyframes);
  if (was === null || drawn === null || (from.earliest.at === to.earliest.at && from.bus === to.bus)) {
    expect([gap, early], label).toEqual([[], []]);
    return;
  }
  const moved = was.left !== drawn.left || was.width !== drawn.width || was.early !== drawn.early;
  if (moved || gap.length > 0) {
    expect(gap, label).toEqual([[{ offset: 0, left: was.left, width: was.width }]]);
    expect(early, label).toEqual([[{ offset: 0, left: was.early }]]);
  }
  for (const target of [GAP, EARLY, NUMBERS, ODDS]) {
    for (const delay of delaysOf(tracks, target)) expect(delay, `${label} ${target}`).toBe(plan.end);
  }
}

/** 照定成败的门那样分两段放（文件开头第 10 条）。 */
function checkHalves(
  step: ScreenStep,
  before: View,
  entry: LogEntry,
  move: BarMove,
  plan: MotionPlan,
  whole: readonly Track[],
  html: string,
  label: string,
): void {
  const { line } = step;
  const { view, params } = dataOf(step);
  if (entry.action.type !== 'service') return;
  const { room } = entry.action;
  // atDoor 只看到门口的时刻；三个钟点、真的是哪一档都用不上。
  const page = atDoor(before, view, { room, kind: 'departure', clue: 'oneNight', arrive: doorTime(entry), marks: [], found: 0 });
  const toDoor = toDoorTracks(view, page, params, line);
  const after = afterDoorTracks(view, params, line, move);
  const one = (tracks: readonly Track[], target: string): Track | undefined => tracks.find((track) => track.target === target);

  // 前一段：圆点、指针、钟点，别的什么都没有。
  const pageHtml = piecesOf(page, params, line, move.from, 0);
  const pageRoot = parseMarkup(pageHtml);
  expect(toDoor.map((track) => track.target), label).toEqual([...(entry.walk > 0 ? [YOU] : []), ...(plan.arrive > 0 ? [HAND, CLOCK] : [])]);
  for (const track of toDoor) {
    checkTrack(track, `${label} 到门口 ${track.target}`);
    checkFound(track, pageRoot, move, `${label} 到门口 ${track.target}`);
  }
  expect(one(toDoor, YOU), label).toEqual(one(whole, YOU));
  const pageAxis = timelineModel(page, params, line).end;
  if (plan.arrive > 0) {
    expect(one(toDoor, HAND)?.keyframes, label).toEqual([
      { offset: 0, left: `${percentOf(entry.start, pageAxis)}%` },
      { offset: 1, left: drawnNow(pageHtml) },
    ]);
    expect([one(toDoor, HAND)?.duration, one(toDoor, CLOCK)?.delay], label).toEqual([plan.arrive, plan.arrive]);
  }

  // 后一段：指针接着滑完，别的照整段的先后，都早了走路那么久。
  const work = plan.end - plan.arrive;
  expect(one(after, YOU), label).toBeUndefined();
  if (work > 0) {
    const axis = timelineModel(view, params, line).end;
    expect(one(after, HAND)?.keyframes, label).toEqual([
      { offset: 0, left: `${percentOf(doorTime(entry), axis)}%` },
      { offset: 1, left: drawnNow(html) },
    ]);
    expect(one(after, HAND)?.duration, label).toBeCloseTo(work, 6);
    expect(one(after, CLOCK)?.delay, label).toBeCloseTo(work, 6);
  } else {
    expect([one(after, HAND), one(after, CLOCK)], label).toEqual([undefined, undefined]);
  }
  const rest = (tracks: readonly Track[], earlier: number): Track[] =>
    tracks
      .filter((track) => ![YOU, HAND, CLOCK].includes(track.target))
      .map((track) => ({ ...track, delay: rounded(Math.max(0, track.delay - earlier)), duration: rounded(track.duration) }));
  expect(rest(after, 0), label).toEqual(rest(whole, plan.arrive));
  for (const track of after) checkTrack(track, `${label} 门开以后 ${track.target}`);
}

/** 毫秒数留到容差那么细，两条路算出来的一样的数比得上。 */
function rounded(ms: number): number {
  return Math.round(ms / EPSILON) * EPSILON;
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
