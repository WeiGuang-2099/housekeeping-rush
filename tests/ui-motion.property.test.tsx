/**
 * 动效的时间表和关键帧（src/ui/motion.ts）的性质测试。三档和 ODD_PARAMS 都跑；世界和 App 开的班一样带通用内容包生成
 * （GENERAL_POOL），每间房都有描述，开门看到那一句一定画得出来。
 *
 * 1. 什么时候放：随机合法序列里相邻两个状态，后一个的 View 和前一个的最后一条日志交给 stepAfter，给的正好是新的那一条；
 *    和自己的最后一条比是 null。
 * 2. 时间表照最后一条日志直接核对（期望值不经 rooms.ts）：
 *    - 0 不超过到门口的时刻，到门口不超过做完，做完不超过走路和自己的事的上限之和；走了路的，到门口夹在走路的上下限之间，
 *      没走路的是 0。
 *    - 圆点：没走路时没有这一段；走了路的，从日志的起点到 View 的 place（画出来的圆点），时刻从 0 到 arrive 不减，相邻两点
 *      不是同一条走廊上相邻的门位，就是乘电梯（两层的门位 0 之间）。
 *    - 指针：起点、到门口和做完的百分比照日志和 timelineModel 的轴算；最后一帧的 left 和 Timeline.tsx 画出来的 .tl-now
 *      逐字相同，放完不跳。"现在几点"的标签不跟着滑，在做完时淡入。
 *    - 方块填色只在打扫做完时，是那一间。
 *    - 结果句：是哪几句、按什么先后，和动作栏画出来的 data-result 正好一样（每间房都有描述）；开门看到在 arrive，在门口看到的
 *      摘牌不晚于做完，别的在做完时。
 *    - 强调一下只在四种事实成立时（照日志和 View 直接推）：做完的是赶上时限的贵宾房，电话报了房间，这一步在门口看到了摘牌，
 *      做完的是最后一间能做的房间。闪的方块正好是这几种事实涉及的房间（各一次），旗正好是那间贵宾房；四种都不成立时
 *      一下都不强调（不按次数）。
 * 3. 关键帧：offset 在 0 到 1 之间不减；fill 只有 none 和 backwards；延迟不是负的，时长是正的，每一段都在上限之内。
 * 4. 选择器对得上：每一段的选择器在这一刻画出来的主界面（tests/helpers/markup.ts 照服务端渲染的结果找）里找得到元素，
 *    指针两件（竖线和圆点）、标签、圆点、方块、旗和结果句各是该有的个数。班次结束以后主界面换成结算页，不查。
 * 5. 不泄露：随机前缀结束后用 tests/helpers/hidden.ts 的 hideDifferently 造第二个世界（只改玩家到那时还不知道的隐藏信息，
 *    种子也换掉），前缀的每一步两个世界算出的动画逐字相同。
 * 6. 自检：固定种子的样本（fc.sample）里四种强调和休息、方块填色、圆点走过电梯都出现过，上面的核对没有空过。
 */

import fc from 'fast-check';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GENERAL_POOL } from '../src/content';
import {
  generate,
  observe,
  PARAMS,
  type LogEntry,
  type Params,
  type RoomId,
  type State,
  type View,
  type World,
} from '../src/engine';
import { floorGeometry, placePoint, type Point } from '../src/ui/floorGeometry';
import {
  MARK_MS,
  motionPlan,
  motionTracks,
  RIPPLE_MS,
  stepAfter,
  tracksOf,
  WALK_MAX_MS,
  WALK_MIN_MS,
  WORK_MAX_MS,
  type MotionPlan,
  type Track,
} from '../src/ui/motion';
import { screenProps } from '../src/ui/shift';
import { ShiftScreen } from '../src/ui/ShiftScreen';
import { percentOf, timelineModel } from '../src/ui/timelineModel';
import { hideDifferently } from './helpers/hidden';
import { parseMarkup, selectAll } from './helpers/markup';
import { ODD_PARAMS } from './helpers/params';
import { lastOf, picksArb, playShift, RUNS, seedArb, TIMEOUT, TIERS } from './helpers/play';

const UI_RUNS = Math.max(1, Math.floor(RUNS / 5));
const prefixArb = fc.nat({ max: 60 });
const noiseArb = fc.array(fc.nat(), { minLength: 1, maxLength: 64 });
/** 自检用的固定种子（fc.sample 的 seed）和样本数。 */
const SAMPLE_SEED = 20261215;
const SAMPLE_RUNS = UI_RUNS * 2;
/** 一段动画最晚的结束：走路、自己的事、由近到远和强调的上限之和。 */
const LATEST = WALK_MAX_MS + WORK_MAX_MS + RIPPLE_MS + MARK_MS;

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;

/** App 画出的主界面（没有预览）：经 screenProps 只拿 View 和 params。 */
function screenOf(world: World, state: State): string {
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
interface Moments {
  /** 做完的是赶上时限的贵宾房：那一间。 */
  readonly vip: RoomId | null;
  /** 这通电话新报的房间（已退的和摘牌的）。 */
  readonly news: readonly RoomId[];
  /** 这一步在门口看到摘牌的房间。 */
  readonly noticed: readonly RoomId[];
  /** 做完的是最后一间能做的房间：做完的全部房间。 */
  readonly doneAll: readonly RoomId[];
}

function momentsOf(view: View, entry: LogEntry): Moments {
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
function oneStep(a: Point, b: Point, params: Params): boolean {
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

/** 一个状态上的全部核对（文件开头第 2 到 4 条），返回时间表，没有日志时为 null。 */
function check(world: World, state: State, label: string): MotionPlan | null {
  const { params } = world;
  const view = observe(world, state);
  const plan = motionPlan(view, params);
  const entry = view.log[view.log.length - 1];
  if (entry === undefined) {
    expect(plan, label).toBeNull();
    return null;
  }
  if (plan === null) throw new Error(`${label}：有日志却没有时间表`);

  // 时间表的先后和上下限。
  expect(0, label).toBeLessThanOrEqual(plan.arrive);
  expect(plan.arrive, label).toBeLessThanOrEqual(plan.end);
  expect(plan.end, label).toBeLessThanOrEqual(WALK_MAX_MS + WORK_MAX_MS);
  if (entry.walk === 0) expect(plan.arrive, label).toBe(0);
  else expect([WALK_MIN_MS <= plan.arrive, plan.arrive <= WALK_MAX_MS], label).toEqual([true, true]);

  // 圆点。
  const geometry = floorGeometry(params);
  expect(plan.here, label).toEqual(placePoint(geometry, view.place));
  if (entry.walk === 0) {
    expect(plan.walk, label).toEqual([]);
  } else {
    expect(plan.walk[0], label).toEqual({ point: placePoint(geometry, entry.from), at: 0 });
    expect(lastOf(plan.walk), label).toEqual({ point: plan.here, at: plan.arrive });
    for (let index = 1; index < plan.walk.length; index++) {
      const before = plan.walk[index - 1];
      const after = plan.walk[index];
      if (before === undefined || after === undefined) throw new Error('越界');
      expect(before.at, label).toBeLessThanOrEqual(after.at);
      expect(oneStep(before.point, after.point, params), `${label} 第 ${index} 步`).toBe(true);
    }
  }

  // 指针：照日志和轴算；最后一帧就是画出来的位置。
  const axis = timelineModel(view, params, null).end;
  expect(plan.clock, label).toEqual({
    from: percentOf(entry.start, axis),
    arrive: percentOf(entry.start + entry.walk, axis),
    to: percentOf(view.minute, axis),
  });

  // 方块填色。
  expect(plan.filled, label).toBe(entry.outcome.type === 'cleaned' ? entry.outcome.room : null);
  expect(plan.rest, label).toBe(entry.outcome.type === 'breakTaken');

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
  for (const line of plan.lines) {
    if (line.kind === 'opened') expect(line.at, label).toBe(plan.arrive);
    else if (line.kind === 'noticed') expect(line.at, label).toBeLessThanOrEqual(plan.end);
    else expect(line.at, label).toBe(plan.end);
  }

  // 关键帧。
  const tracks = tracksOf(plan);
  for (const track of tracks) checkTrack(track, `${label} ${track.target}`);

  // 选择器对得上画出来的主界面；结果句正好是画出来的那几句。班次结束以后主界面换成结算页，不查。
  if (view.ended === null) {
    const html = screenOf(world, state);
    const root = parseMarkup(html);
    const drawnKinds = selectAll(root, '.ab-result').map((element) => element.attributes.get('data-result'));
    expect(plan.lines.map((line) => line.kind), label).toEqual(drawnKinds);
    for (const track of tracks) {
      const found = selectAll(root, track.target);
      expect(found.length, `${label} ${track.target}`).toBe(track.target === '.tl-now, .tl-now-dot' ? 2 : 1);
    }
    const clock = tracks.find((track) => track.target === '.tl-now, .tl-now-dot');
    if (clock !== undefined) expect(lastOf(clock.keyframes)['left'], label).toBe(drawnNow(html));
    // "现在几点"的标签写的是做完的钟点，不跟着滑：指针滑到头才淡入。
    const nowLabel = tracks.filter((track) => track.target === '.tl-now-label').map((track) => track.delay);
    expect(nowLabel, label).toEqual(clock === undefined ? [] : [plan.end]);
  }
  return plan;
}

/** 一段动画本身的核对（文件开头第 3 条）。 */
function checkTrack(track: Track, label: string): void {
  expect(['none', 'backwards'], label).toContain(track.fill);
  expect(track.delay, label).toBeGreaterThanOrEqual(0);
  expect(track.duration, label).toBeGreaterThan(0);
  expect(track.delay + track.duration, label).toBeLessThanOrEqual(LATEST);
  const offsets = track.keyframes.map((frame) => frame['offset']).filter((offset) => offset !== undefined);
  for (const [index, offset] of offsets.entries()) {
    expect(typeof offset, label).toBe('number');
    expect([0 <= Number(offset), Number(offset) <= 1], label).toEqual([true, true]);
    if (index > 0) expect(Number(offsets[index - 1]), label).toBeLessThanOrEqual(Number(offset));
  }
}

describe('动效：什么时候放', () => {
  it.each(PARAM_SETS)('%s：相邻两个状态，stepAfter 给的正好是新的那一条；和自己的最后一条比是 null', (_name, params) => {
    fc.assert(
      fc.property(seedArb, picksArb, (seed, picks) => {
        const world = generate(seed, params, GENERAL_POOL);
        const { states } = playShift(world, picks);
        for (let index = 1; index < states.length; index++) {
          const before = states[index - 1];
          const after = states[index];
          if (before === undefined || after === undefined) throw new Error('越界');
          const view = observe(world, after);
          const newest = view.log[view.log.length - 1] ?? null;
          expect(stepAfter(view, before.log[before.log.length - 1] ?? null)).toBe(newest);
          expect(stepAfter(view, newest)).toBeNull();
        }
      }),
      { numRuns: RUNS },
    );
  });
});

describe('动效：时间表、关键帧和选择器', () => {
  it.each(PARAM_SETS)(
    '%s：随机合法序列的每个状态，时间表照日志核对得上，强调只在四种事实成立时，选择器在画出来的主界面里找得到',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, (seed, picks) => {
          const world = generate(seed, params, GENERAL_POOL);
          for (const state of playShift(world, picks).states) check(world, state, `${seed} ${state.minute} 分钟`);
        }),
        { numRuns: UI_RUNS },
      );
    },
    TIMEOUT,
  );

  it.each(PARAM_SETS)('%s：自检，固定种子的样本里四种强调、休息、方块填色和走过电梯都出现过，这些步也照样核对', (_name, params) => {
    const seen = { vip: 0, news: 0, noticed: 0, doneAll: 0, rest: 0, filled: 0, lift: 0, quiet: 0 };
    const samples = fc.sample(fc.tuple(seedArb, picksArb), { numRuns: SAMPLE_RUNS, seed: SAMPLE_SEED });
    for (const [seed, picks] of samples) {
      const world = generate(seed, params, GENERAL_POOL);
      for (const state of playShift(world, picks).states) {
        const entry = state.log[state.log.length - 1];
        const view = observe(world, state);
        const plan = motionPlan(view, params);
        if (plan === null || entry === undefined) continue;
        const moments = momentsOf(view, entry);
        const found = {
          vip: moments.vip !== null,
          news: moments.news.length > 0,
          noticed: moments.noticed.length > 0,
          doneAll: moments.doneAll.length > 0,
          rest: plan.rest,
          filled: plan.filled !== null,
          lift: plan.walk.some((point, index) => index > 0 && point.point.x === plan.walk[index - 1]?.point.x),
          quiet: plan.filled !== null && plan.rings.length === 0,
        };
        // 少见的几样（四种强调、休息、走过电梯）照样逐项核对，要画整屏，慢；常有的方块填色和不强调的打扫只计数，
        // 上面随机的那一条每一步都核对过。
        const rare = found.vip || found.news || found.noticed || found.doneAll || found.rest || found.lift;
        if (rare) check(world, state, `${seed} ${state.minute} 分钟`);
        for (const [name, yes] of Object.entries(found)) if (yes) seen[name as keyof typeof seen]++;
      }
    }
    // 做完最后一间在随机走法里不常有，ODD_PARAMS 的楼层大，随机走做不完，只在三档上要求。
    const required = params === ODD_PARAMS ? { ...seen, doneAll: 1 } : seen;
    for (const [name, count] of Object.entries(required)) expect(count, name).toBeGreaterThan(0);
  }, TIMEOUT);
});

describe('动效：不泄露', () => {
  it.each(PARAM_SETS)(
    '%s：只差还不知道的隐藏信息、种子也不同的两个世界，前缀的每一步算出的动画逐字相同',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, picksArb, prefixArb, noiseArb, (seed, picks, prefixLength, noise) => {
          const world = generate(seed, params, GENERAL_POOL);
          const { states } = playShift(world, picks, prefixLength);
          const other = hideDifferently(world, lastOf(states), noise);
          expect(other.seed).not.toBe(world.seed);
          for (const state of states) {
            const tracks = motionTracks(observe(world, state), params);
            expect(motionTracks(observe(other, state), other.params), `${state.minute} 分钟`).toEqual(tracks);
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});
