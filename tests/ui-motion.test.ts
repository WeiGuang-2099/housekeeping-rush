/**
 * 动效的时间表和关键帧（src/ui/motion.ts）的单元测试，以及找元素用的测试辅助（tests/helpers/markup.ts）的自检。
 *
 * 受控世界里没写到的房间都是整班不摘牌的请勿打扰房（tests/helpers/world.ts）。起始状态一律由 initial 加一串合法动作推出来，
 * 再 observe 成 View，动效只拿 View 和 params。标准档的几何（floorGeometry.ts）：门位 0 的点 x 为 88，门位 1 到 4 是 164、
 * 300、436、572；13 楼的走廊 y 为 124，12 楼 340；服务间是 12 楼门位 0（88, 340）。同层每个门位 1 分钟，电梯 4 分钟。
 * 续住房普通 15 分钟，退房房普通 30 分钟、灾难 48 分钟；打电话 2 分钟，敲门被拒 1 分钟，补货 5 分钟，休息 30 分钟。
 * 轴的右端是 17:00（510）。毫秒按 motion.ts 的常数算：走路一分钟 40，夹在 120 到 360；自己的事一分钟 6，夹在 120 到 240。
 */

import { describe, expect, it } from 'vitest';
import { initial, observe, PARAMS, type LogEntry, type State, type View, type World } from '../src/engine';
import {
  LINE_MS,
  MARK_MS,
  motionPlan,
  motionTracks,
  REVEAL_MS,
  RIPPLE_MS,
  RING_WIDTH,
  stepAfter,
  tracksOf,
  WALK_MAX_MS,
  WALK_MIN_MS,
  WORK_MAX_MS,
  WORK_MIN_MS,
  type MotionPlan,
  type Track,
} from '../src/ui/motion';
import shiftScreenSource from '../src/ui/ShiftScreen.tsx?raw';
import { percentOf } from '../src/ui/timelineModel';
import { act, play, waitUntil } from './helpers/drive';
import { parseMarkup, selectAll } from './helpers/markup';
import { deepFreeze } from './helpers/play';
import { missingWiring } from './helpers/probe';
import { controlledWorld, departure, dnd, stayover } from './helpers/world';

/** 这一刻的 View。 */
function viewAt(world: World, state: State): View {
  return observe(world, state);
}

/** 这一刻的时间表；没有就让测试失败。 */
function planAt(world: World, state: State): MotionPlan {
  const plan = motionPlan(viewAt(world, state), world.params);
  if (plan === null) throw new Error('应当有时间表');
  return plan;
}

/** 轴上的百分比（轴的右端是 17:00）。 */
const pct = (minute: number): number => percentOf(minute, PARAMS.standard.shift.hardStop);

/** 选择器是 target 的那几段。 */
function tracksFor(tracks: readonly Track[], target: string): Track[] {
  return tracks.filter((track) => track.target === target);
}

/** 正好一段选择器是 target 的；没有或者不止一段就让测试失败。 */
function onlyTrack(tracks: readonly Track[], target: string): Track {
  const found = tracksFor(tracks, target);
  const [track] = found;
  if (track === undefined || found.length !== 1) throw new Error(`${target} 应当正好一段，实际 ${found.length} 段`);
  return track;
}

describe('stepAfter：日志正好多了一条才放', () => {
  const world = controlledWorld({ 1207: stayover() });
  const start = initial(world);
  const first = play(world, start, act.call());
  const second = play(world, first, act.service(1207));
  const lastOf = (state: State): LogEntry | null => state.log[state.log.length - 1] ?? null;

  it('开工（没有日志）、和上次看到的一样：null', () => {
    expect(stepAfter(viewAt(world, start), null)).toBeNull();
    expect(stepAfter(viewAt(world, first), lastOf(first))).toBeNull();
    expect(stepAfter(viewAt(world, second), lastOf(second))).toBeNull();
  });

  it('确认了一个动作：第一步（上次没有日志）和之后的每一步都给新的那一条', () => {
    expect(stepAfter(viewAt(world, first), null)).toBe(lastOf(first));
    expect(stepAfter(viewAt(world, second), lastOf(first))).toBe(lastOf(second));
  });

  it('一下多了两条、换了一班（日志从头来）：倒数第二条对不上，不放', () => {
    expect(stepAfter(viewAt(world, second), null)).toBeNull();
    const other = controlledWorld({ 1207: stayover() });
    const otherFirst = play(other, initial(other), act.call());
    expect(stepAfter(viewAt(other, otherFirst), lastOf(second))).toBeNull();
    expect(stepAfter(viewAt(other, initial(other)), lastOf(second))).toBeNull();
  });
});

describe('时间表：走路、指针和自己的事', () => {
  it('开工时没有日志：没有时间表，也没有动画', () => {
    const world = controlledWorld({ 1207: stayover() });
    expect(motionPlan(viewAt(world, initial(world)), world.params)).toBeNull();
    expect(motionTracks(viewAt(world, initial(world)), world.params)).toEqual([]);
  });

  it('从服务间去 1207：沿走廊逐个门位走，到每个门位的时刻按分钟摊在 160 毫秒里；打扫 15 分钟折 120 毫秒', () => {
    const world = controlledWorld({ 1207: stayover() });
    const plan = planAt(world, play(world, initial(world), act.service(1207)));
    expect(plan.walk).toEqual([
      { point: { x: 88, y: 340 }, at: 0 },
      { point: { x: 164, y: 340 }, at: 40 },
      { point: { x: 300, y: 340 }, at: 80 },
      { point: { x: 436, y: 340 }, at: 120 },
      { point: { x: 572, y: 340 }, at: 160 },
    ]);
    expect(plan.here).toEqual({ x: 572, y: 340 });
    expect([plan.arrive, plan.end]).toEqual([160, 280]);
    expect(plan.clock).toEqual({ from: pct(0), arrive: pct(4), to: pct(19) });
    expect(plan.filled).toBe(1207);
    expect(plan.rest).toBe(false);
  });

  it('跨层去 1307：先到 12 楼门位 0，乘电梯到 13 楼门位 0（4 分钟占一半），再沿 13 楼走到门位 4', () => {
    const world = controlledWorld({ 1307: stayover() });
    const plan = planAt(world, play(world, initial(world), act.service(1307)));
    expect(plan.walk).toEqual([
      { point: { x: 88, y: 340 }, at: 0 },
      { point: { x: 88, y: 124 }, at: 160 },
      { point: { x: 164, y: 124 }, at: 200 },
      { point: { x: 300, y: 124 }, at: 240 },
      { point: { x: 436, y: 124 }, at: 280 },
      { point: { x: 572, y: 124 }, at: 320 },
    ]);
    expect(plan.arrive).toBe(320);
  });

  it('上下限：走 1 个门位也有 120 毫秒；从 1307 走到 1208（12 分钟）至多 360；灾难的退房房 48 分钟至多 240', () => {
    const world = controlledWorld({ 1201: stayover(), 1202: stayover(), 1208: departure({ mess: 'disaster' }), 1307: stayover() });
    const near = play(world, initial(world), act.service(1201), act.service(1202));
    // 1201、1202 对着同一个门位：做完 1201 接着做 1202，不走路。
    expect(planAt(world, near)).toMatchObject({ walk: [], arrive: 0, end: WORK_MIN_MS });
    const one = play(world, initial(world), act.service(1201));
    expect(planAt(world, one).arrive).toBe(WALK_MIN_MS);
    const far = play(world, initial(world), act.call(), act.service(1307), act.service(1208));
    const plan = planAt(world, far);
    expect([plan.arrive, plan.end]).toEqual([WALK_MAX_MS, WALK_MAX_MS + WORK_MAX_MS]);
  });

  it('不走路的（打电话、等待）：没有圆点那一段，指针从开始滑到结束，至少 120 毫秒；"现在几点"的标签滑到头才淡入', () => {
    const world = controlledWorld({ 1201: departure() });
    const called = planAt(world, play(world, initial(world), act.call()));
    expect(called).toMatchObject({ walk: [], arrive: 0, end: WORK_MIN_MS, clock: { from: pct(0), arrive: pct(0), to: pct(2) } });
    const tracks = tracksOf(called);
    expect(tracksFor(tracks, '.fp-you')).toEqual([]);
    expect(onlyTrack(tracks, '.tl-now, .tl-now-dot')).toEqual({
      target: '.tl-now, .tl-now-dot',
      keyframes: [
        { offset: 0, left: `${pct(0)}%` },
        { offset: 1, left: `${pct(2)}%` },
      ],
      delay: 0,
      duration: WORK_MIN_MS,
      easing: 'linear',
      fill: 'none',
    });
    expect(onlyTrack(tracks, '.tl-now-label')).toEqual({
      target: '.tl-now-label',
      keyframes: [{ opacity: 0 }, { opacity: 1 }],
      delay: WORK_MIN_MS,
      duration: LINE_MS,
      easing: 'ease-out',
      fill: 'backwards',
    });
    expect(planAt(world, play(world, initial(world), act.wait(5)))).toMatchObject({ walk: [], arrive: 0, end: WORK_MIN_MS });
  });

  it('关键帧：圆点是相对终点的位移，最后一帧不动；指针到门口的那一帧落在 arrive；动画只用 none 和 backwards', () => {
    const world = controlledWorld({ 1207: stayover() });
    const tracks = tracksOf(planAt(world, play(world, initial(world), act.service(1207))));
    expect(onlyTrack(tracks, '.fp-you')).toEqual({
      target: '.fp-you',
      keyframes: [
        { offset: 0, transform: 'translate(-484px, 0px)' },
        { offset: 0.25, transform: 'translate(-408px, 0px)' },
        { offset: 0.5, transform: 'translate(-272px, 0px)' },
        { offset: 0.75, transform: 'translate(-136px, 0px)' },
        { offset: 1, transform: 'translate(0px, 0px)' },
      ],
      delay: 0,
      duration: 160,
      easing: 'linear',
      fill: 'none',
    });
    expect(onlyTrack(tracks, '.tl-now, .tl-now-dot').keyframes).toEqual([
      { offset: 0, left: `${pct(0)}%` },
      { offset: 160 / 280, left: `${pct(4)}%` },
      { offset: 1, left: `${pct(19)}%` },
    ]);
    expect(onlyTrack(tracks, '.tl-now-label')).toMatchObject({ delay: 280, duration: LINE_MS, fill: 'backwards' });
    for (const track of tracks) expect(['none', 'backwards'], track.target).toContain(track.fill);
  });

  it('算的时候出了意外（View 的位置不在平面图上）：motionPlan 抛出来，motionTracks 给空的，这一步不放', () => {
    const world = controlledWorld({ 1207: stayover() });
    const view = viewAt(world, play(world, initial(world), act.service(1207)));
    const lost: View = { ...view, place: { floor: 99, door: 0 } };
    expect(() => motionPlan(lost, world.params)).toThrow();
    expect(motionTracks(lost, world.params)).toEqual([]);
    expect(motionTracks(view, world.params).length).toBeGreaterThan(0);
  });

  it('方块填色：打扫做完的那一间从到门口填到做完，状态图标在做完时出现；做到 17:00 停下的不填', () => {
    const world = controlledWorld({ 1207: stayover(), 1307: departure() });
    const tracks = tracksOf(planAt(world, play(world, initial(world), act.service(1207))));
    expect(onlyTrack(tracks, '.fp-room[data-room="1207"] > rect')).toEqual({
      target: '.fp-room[data-room="1207"] > rect',
      keyframes: [{ fillOpacity: 0 }, { fillOpacity: 1 }],
      delay: 160,
      duration: 120,
      easing: 'ease-in',
      fill: 'backwards',
    });
    expect(onlyTrack(tracks, '.fp-room[data-room="1207"] > .fp-room-icon')).toMatchObject({
      keyframes: [{ opacity: 0 }, { opacity: 1 }],
      delay: 280,
      duration: LINE_MS,
      fill: 'backwards',
    });
    // 16:30 问到 1307 已退，过去开门，做到 17:00 停下：开门看到照样有，方块不填。
    const rested = play(world, waitUntil(world, initial(world), world.params.shift.breakEarliest), act.break());
    const cut = play(world, waitUntil(world, rested, world.params.shift.hardStop - 30), act.call(), act.service(1307));
    const plan = planAt(world, cut);
    expect(plan.filled).toBeNull();
    expect(plan.lines.map((line) => line.kind)).toEqual(['opened']);
    expect(tracksOf(plan).some((track) => track.target.includes('fp-room[data-room="1307"]'))).toBe(false);
  });

  it('休息：休息那一段从到门口起跟着指针从左往右画出来', () => {
    const world = controlledWorld({ 1207: stayover() });
    // 开工去 1207 做完，10:30 走回服务间休息：4 分钟到服务间，休息 30 分钟。
    const atDoor = waitUntil(world, play(world, initial(world), act.service(1207)), world.params.shift.breakEarliest);
    const plan = planAt(world, play(world, atDoor, act.break()));
    expect(plan).toMatchObject({ rest: true, arrive: 160, end: 160 + 180 });
    expect(onlyTrack(tracksOf(plan), '.tl-break')).toEqual({
      target: '.tl-break',
      keyframes: [{ clipPath: 'inset(0% 100% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)' }],
      delay: 160,
      duration: 180,
      easing: 'linear',
      fill: 'backwards',
    });
  });
});

describe('时间表：动作栏的结果在那件事发生的时刻出现', () => {
  it('开门看到在到门口时从左往右露出来；敲门被拒、电话、补货、休息在做完时淡入，都不强调', () => {
    const world = controlledWorld({
      1201: departure(),
      1203: stayover({ availableFrom: 100 }),
      1207: stayover({ descriptionId: 'stayover.business.normal.1' }),
    });
    const start = initial(world);
    const opened = planAt(world, play(world, start, act.service(1207)));
    expect(opened.lines).toEqual([{ kind: 'opened', at: 160, mark: false }]);
    const openedTracks = tracksFor(tracksOf(opened), '.ab-result[data-result="opened"]');
    expect(openedTracks).toEqual([
      {
        target: '.ab-result[data-result="opened"]',
        keyframes: [{ clipPath: 'inset(0% 100% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)' }],
        delay: 160,
        duration: REVEAL_MS,
        easing: 'ease-out',
        fill: 'backwards',
      },
    ]);
    // 1203（门位 2）：2 分钟到门口（120 毫秒），被拒 1 分钟（120 毫秒）。
    expect(planAt(world, play(world, start, act.service(1203))).lines).toEqual([{ kind: 'refused', at: 240, mark: false }]);
    expect(planAt(world, play(world, start, act.call(), act.call())).lines).toEqual([{ kind: 'called', at: 120, mark: false }]);
    expect(planAt(world, play(world, start, act.restock())).lines).toEqual([{ kind: 'restocked', at: 120, mark: false }]);
    const rested = planAt(world, play(world, waitUntil(world, start, world.params.shift.breakEarliest), act.break()));
    expect(rested.lines).toEqual([{ kind: 'rested', at: 180, mark: false }]);
    expect(tracksFor(tracksOf(rested), '.ab-result[data-result="rested"]')).toEqual([
      {
        target: '.ab-result[data-result="rested"]',
        keyframes: [{ opacity: 0 }, { opacity: 1 }],
        delay: 180,
        duration: LINE_MS,
        easing: 'ease-out',
        fill: 'backwards',
      },
    ]);
  });

  it('等待、收工还车：没有结果句，也就没有那几段', () => {
    const world = controlledWorld({ 1207: stayover() });
    const plan = planAt(world, play(world, initial(world), act.wait(3)));
    expect(plan.lines).toEqual([]);
    expect(tracksOf(plan).filter((track) => track.target.includes('ab-result'))).toEqual([]);
  });
});

describe('强调一下：只给决定本身做对了的那一刻', () => {
  it('贵宾房赶在时限前做完：那一间的方块、贵宾旗和那一句，都在做完时', () => {
    // 1201 是贵宾退房房，13:00 的时限，开工前已退；1203 留着，做完 1201 还不是最后一间。
    const world = controlledWorld({ 1201: departure({ vipDeadline: 270 }), 1203: stayover() });
    const plan = planAt(world, play(world, initial(world), act.call(), act.service(1201)));
    // 走 1 个门位 120 毫秒，打扫 30 分钟 180 毫秒。
    expect(plan.end).toBe(300);
    expect(plan.lines).toEqual([
      { kind: 'opened', at: 120, mark: false },
      { kind: 'vipInTime', at: 300, mark: true },
    ]);
    expect(plan.rings).toEqual([{ room: 1201, at: 300 }]);
    expect(plan.flags).toEqual([{ room: 1201, at: 300 }]);
    const tracks = tracksOf(plan);
    expect(tracksFor(tracks, '.fp-room[data-room="1201"] > rect')).toContainEqual({
      target: '.fp-room[data-room="1201"] > rect',
      keyframes: [{ offset: 0, stroke: 'var(--accent)', strokeWidth: `${RING_WIDTH}px` }],
      delay: 300,
      duration: MARK_MS,
      easing: 'ease-out',
      fill: 'none',
    });
    expect(onlyTrack(tracks, '.tl-flag[data-kind="vip"][data-room="1201"]')).toEqual({
      target: '.tl-flag[data-kind="vip"][data-room="1201"]',
      keyframes: [{ offset: 0, color: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }],
      delay: 300,
      duration: MARK_MS,
      easing: 'ease-out',
      fill: 'none',
    });
    expect(tracksFor(tracks, '.ab-result[data-result="vipInTime"]')).toContainEqual({
      target: '.ab-result[data-result="vipInTime"]',
      keyframes: [{ offset: 0, backgroundColor: 'var(--accent-soft)', boxShadow: '0 0 0 4px var(--accent-soft)' }],
      delay: 300,
      duration: MARK_MS,
      easing: 'ease-out',
      fill: 'none',
    });
  });

  it('贵宾房晚了：不强调，旗也不闪', () => {
    const world = controlledWorld({ 1201: departure({ vipDeadline: 32 }), 1203: stayover() });
    const plan = planAt(world, play(world, initial(world), act.call(), act.service(1201)));
    expect([plan.rings, plan.flags, plan.lines.filter((line) => line.mark)]).toEqual([[], [], []]);
  });

  it('打电话问出了新消息：报了的那几间和那一句在做完时强调；马上再打一次什么都没报，不强调', () => {
    // 1201、1202 开工前已退，1305 在 1 摘牌：开工打电话，三间都报了。
    const world = controlledWorld({ 1201: departure(), 1202: departure(), 1305: dnd({ dndLiftsAt: 1 }) });
    const first = play(world, initial(world), act.call());
    const plan = planAt(world, first);
    expect(plan.lines).toEqual([{ kind: 'called', at: 120, mark: true }]);
    expect(plan.rings).toEqual([
      { room: 1201, at: 120 },
      { room: 1202, at: 120 },
      { room: 1305, at: 120 },
    ]);
    const again = planAt(world, play(world, first, act.call()));
    expect([again.lines, again.rings]).toEqual([[{ kind: 'called', at: 120, mark: false }], []]);
  });

  it('一样早的几下按 view.rooms 的顺序：报了摘牌的 1201 排在报了已退的 1203 前面', () => {
    const world = controlledWorld({ 1201: dnd({ dndLiftsAt: 1 }), 1203: departure() });
    const plan = planAt(world, play(world, initial(world), act.call()));
    expect(plan.rings).toEqual([
      { room: 1201, at: 120 },
      { room: 1203, at: 120 },
    ]);
  });

  it('在门口看到摘牌：路过的那间在圆点经过它的门口时，那一句和它一样早；停在那个门口看到的在做完时', () => {
    // 1205（门位 3）在 150 摘牌。150 从服务间去 1207（门位 4）：153 经过门位 3，圆点在 120 毫秒走到那里。
    const world = controlledWorld({ 1205: dnd({ dndLiftsAt: 150 }), 1206: stayover(), 1207: stayover() });
    const passed = planAt(world, play(world, waitUntil(world, initial(world), 150), act.service(1207)));
    expect(passed.rings).toEqual([{ room: 1205, at: 120 }]);
    expect(passed.lines).toEqual([
      { kind: 'opened', at: 160, mark: false },
      { kind: 'noticed', at: 120, mark: true },
    ]);
    // 开工去 1206（门位 3），做完原地等到 150：最后一次等待里看到对门的 1205，按做完的时刻。
    const waited = planAt(world, waitUntil(world, play(world, initial(world), act.service(1206)), 150));
    expect(waited.rings).toEqual([{ room: 1205, at: waited.end }]);
    expect(waited.lines).toEqual([{ kind: 'noticed', at: waited.end, mark: true }]);
  });

  it('走到门口再停下看到的（终点那个门口）也按做完：1205 在打扫对门 1206 的时候摘牌', () => {
    // 开工去 1206（门位 3）：3 到门口，打扫到 18；1205 在 5 摘牌，停在门口的时候看到。到门口在 120 毫秒，做完在 240。
    const world = controlledWorld({ 1205: dnd({ dndLiftsAt: 5 }), 1206: stayover() });
    const plan = planAt(world, play(world, initial(world), act.service(1206)));
    expect([plan.arrive, plan.end]).toEqual([120, 240]);
    expect(plan.rings).toEqual([{ room: 1205, at: 240 }]);
    expect(plan.lines).toEqual([
      { kind: 'opened', at: 120, mark: false },
      { kind: 'noticed', at: 240, mark: true },
    ]);
  });

  it('门位看楼层：跨层去 13 楼门位 1，路上经过 12 楼门位 1 看到的 1201 按经过的时刻，不当成终点那个门口', () => {
    // 开工去 1203（门位 2），2 到门口、打扫到 17；1201 在 10 摘牌，那时在 1203 里，看不到门位 1。
    // 17 去 1301：18 经过 12 楼门位 1，19 到电梯厅，23 到 13 楼门位 0，24 到门位 1。走 7 分钟折 280 毫秒，门位 1 在 40。
    const world = controlledWorld({ 1201: dnd({ dndLiftsAt: 10 }), 1203: stayover(), 1301: stayover() });
    const plan = planAt(world, play(world, initial(world), act.service(1203), act.service(1301)));
    expect(plan.arrive).toBe(280);
    expect(plan.rings).toEqual([{ room: 1201, at: 40 }]);
    expect(plan.lines.find((line) => line.kind === 'noticed')).toEqual({ kind: 'noticed', at: 40, mark: true });
  });

  it('补货的路上看到两间：各在圆点经过它的门口时，那一句在后看到的那一间的时刻', () => {
    // 同 rules.service.test.ts：1201（门位 1）和 1205（门位 3）都在 170 摘牌。150 去 1208，169 做完，等 1 分钟到 170；
    // 回服务间补货：171 经过门位 3，173 经过门位 1，174 到服务间。走 4 分钟 160 毫秒：门位 3 在 40，门位 1 在 120。
    const world = controlledWorld({ 1201: dnd({ dndLiftsAt: 170 }), 1205: dnd({ dndLiftsAt: 170 }), 1208: stayover() });
    const state = play(world, waitUntil(world, initial(world), 150), act.service(1208), act.wait(1), act.restock());
    const plan = planAt(world, state);
    expect(plan.rings).toEqual([
      { room: 1205, at: 40 },
      { room: 1201, at: 120 },
    ]);
    expect(plan.lines).toEqual([
      { kind: 'restocked', at: plan.end, mark: false },
      { kind: 'noticed', at: 120, mark: true },
    ]);
  });

  it('做完最后一间：做完的方块从最后一间起由近到远各闪一下，最远的晚 RIPPLE_MS；贵宾房正好是最后一间时只闪一下', () => {
    const world = controlledWorld({ 1201: stayover(), 1208: stayover({ vipDeadline: 270 }), 1307: stayover() });
    const state = play(world, initial(world), act.service(1307), act.service(1201), act.service(1208));
    const plan = planAt(world, state);
    // 1208 没有描述，动作栏不写开门看到，时间表里照样有这一种（动画找不到元素就不放）。
    expect(plan.lines.map((line) => [line.kind, line.mark])).toEqual([
      ['opened', false],
      ['vipInTime', true],
      ['doneAll', true],
    ]);
    const { end } = plan;
    // 方块的左上角：1208 在 12 楼门位 4 的下排（512, 360），1201 在 12 楼门位 1 的上排（104, 256），1307 在 13 楼门位 4 的
    // 上排（512, 40）。离 1208 的中心，1201 约 421，1307 是 320：1201 最远。
    const center = (x: number, y: number) => ({ x: x + 60, y: y + 32 });
    const from = center(512, 360);
    const distance = (to: { x: number; y: number }): number => Math.hypot(to.x - from.x, to.y - from.y);
    const far = distance(center(104, 256));
    expect(distance(center(512, 40))).toBe(320);
    expect(plan.rings).toEqual([
      { room: 1208, at: end },
      { room: 1307, at: end + (RIPPLE_MS * 320) / far },
      { room: 1201, at: end + RIPPLE_MS },
    ]);
    expect(plan.flags).toEqual([{ room: 1208, at: end }]);
  });

  it('不做连击：接连做完几间普通的房间，一下都不强调', () => {
    const world = controlledWorld({ 1201: stayover(), 1202: stayover(), 1203: stayover(), 1204: stayover() });
    let state = initial(world);
    for (const room of [1201, 1202, 1203]) {
      state = play(world, state, act.service(room));
      const plan = planAt(world, state);
      expect([plan.rings, plan.flags, plan.lines.filter((line) => line.mark)], `${room}`).toEqual([[], [], []]);
    }
  });
});

describe('纯函数和上限', () => {
  it('不修改深度冻结的 View 和 params；同一个 View 算两次结果相同', () => {
    const world = controlledWorld({ 1201: departure({ vipDeadline: 270 }) });
    const view = deepFreeze(viewAt(world, play(world, initial(world), act.call(), act.service(1201))));
    const params = deepFreeze(world.params);
    expect(motionTracks(view, params)).toEqual(motionTracks(view, params));
  });

  it('一步里最晚的一段也在走路、自己的事、强调和由近到远的上限之内', () => {
    const world = controlledWorld({ 1201: stayover(), 1208: stayover({ vipDeadline: 270 }), 1307: departure({ mess: 'disaster' }) });
    const state = play(world, initial(world), act.call(), act.service(1201), act.service(1307), act.service(1208));
    const tracks = motionTracks(viewAt(world, state), world.params);
    const latest = Math.max(...tracks.map((track) => track.delay + track.duration));
    expect(latest).toBeLessThanOrEqual(WALK_MAX_MS + WORK_MAX_MS + RIPPLE_MS + MARK_MS);
  });

  it('要快（docs/DESIGN.md 美术方向）：走路至多约 0.35 秒，加上自己的事至多约 0.6 秒，强调约半秒退掉，由近到远约 0.35 秒，一步最晚约 1.5 秒放完', () => {
    expect(WALK_MAX_MS).toBeLessThanOrEqual(360);
    expect(WALK_MAX_MS + WORK_MAX_MS).toBeLessThanOrEqual(600);
    expect(MARK_MS).toBeLessThanOrEqual(600);
    expect(RIPPLE_MS).toBeLessThanOrEqual(400);
    expect(WALK_MAX_MS + WORK_MAX_MS + RIPPLE_MS + MARK_MS).toBeLessThanOrEqual(1500);
  });
});

describe('主界面的接线（照源码查：服务端渲染不跑 effect）', () => {
  const wiring = [
    ['主界面的根元素挂上 ref', '<main className="shift" ref={rootRef}>'],
    ['根元素的 ref', 'const rootRef = useRef<HTMLElement>(null);'],
    ['上次看到的最后一条日志，从画出来的那一刻记起', 'const seenRef = useRef<LogEntry | null>(view.log[view.log.length - 1] ?? null);'],
    [
      '画到屏幕上以前，日志正好多了一条才放这一步的动画；清理时放到结束',
      `useLayoutEffect(() => {
        const seen = seenRef.current;
        seenRef.current = view.log[view.log.length - 1] ?? null;
        const root = rootRef.current;
        if (root === null || stepAfter(view, seen) === null) return undefined;
        return playMotion(root, motionTracks(view, params));
      }, [view, params]);`,
    ],
  ] as const;

  it('根元素挂上 ref；layout effect 里按 stepAfter 判断放不放，放的是 motionTracks，返回 playMotion 给的清理', () => {
    expect(missingWiring(shiftScreenSource, wiring)).toEqual([]);
  });

  it('自检：改成 effect（画完才放，先闪一下结束的样子）、不判断 stepAfter、不交回清理、不记最后一条，都会被抓到', () => {
    // 换行先统一成 \n 再改（core.autocrlf 打开时检出的是 \r\n）；missingWiring 比的时候不看空白。
    const source = shiftScreenSource.replace(/\r\n/g, '\n');
    const broken = [
      source.replace('useLayoutEffect(() => {\n    const seen', 'useEffect(() => {\n    const seen'),
      source.replace(' || stepAfter(view, seen) === null', ''),
      source.replace('return playMotion(root,', 'playMotion(root,'),
      source.replace('seenRef.current = view.log[view.log.length - 1] ?? null;', ''),
      source.replace('}, [view, params]);', '}, [params]);'),
      source.replace('<main className="shift" ref={rootRef}>', '<main className="shift">'),
    ];
    for (const mutated of broken) {
      expect(mutated).not.toBe(source);
      expect(missingWiring(mutated, wiring)).not.toEqual([]);
    }
  });
});

describe('找元素的测试辅助（自检）', () => {
  const html =
    '<main class="shift"><svg><g class="fp-room is-done" data-room="1201"><title>a &amp; b</title><rect x="1"></rect>' +
    '<g class="fp-room-icon"><path d="M0"></path></g></g><g class="fp-you"><circle r="8"></circle></g></svg>' +
    '<p class="ab-result" data-result="opened">x<!-- -->y</p><input type="radio"/><br></main>';
  const root = parseMarkup(html);

  it('类名、属性、标签名和 > 都认得；逗号分开的几个合起来，按出现的顺序', () => {
    expect(selectAll(root, '.fp-room[data-room="1201"] > rect').map((element) => element.tag)).toEqual(['rect']);
    expect(selectAll(root, '.fp-room[data-room="1202"] > rect')).toEqual([]);
    expect(selectAll(root, '.fp-room > .fp-room-icon')).toHaveLength(1);
    expect(selectAll(root, '.fp-you > rect')).toEqual([]);
    expect(selectAll(root, '.ab-result[data-result="opened"]')).toHaveLength(1);
    expect(selectAll(root, '.fp-you, .fp-room').map((element) => element.attributes.get('class'))).toEqual([
      'fp-room is-done',
      'fp-you',
    ]);
    expect(selectAll(root, 'main > input')).toHaveLength(1);
    expect(selectAll(root, '.is-done.fp-room')).toHaveLength(1);
  });

  it('不认的写法抛错：后代、伪类、属性不带值', () => {
    expect(() => selectAll(root, '.shift .fp-you')).toThrow();
    expect(() => selectAll(root, '.fp-room:hover')).toThrow();
    expect(() => selectAll(root, '[data-room]')).toThrow();
  });

  it('标签不成对就抛错', () => {
    expect(() => parseMarkup('<div><p></div>')).toThrow();
    expect(() => parseMarkup('<div>')).toThrow();
  });
});
