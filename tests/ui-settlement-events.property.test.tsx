/**
 * 带事件的世界上，轨迹（src/ui/route.ts）、结算（settlement.ts）、结算页（SettlementScreen.tsx）、事后看和本机成绩
 * （records.ts）的性质测试（阶段 2 事件一项的第三步，docs/specs/2026-12-19-事件的界面.md 第 5 到 7 节）。受控局面的单元测试在
 * tests/ui-settlement-events.test.tsx；没有事件的世界上的性质在 ui-route.property、ui-settlement.property、ui-hindsight.property。
 *
 * 世界有两种，三档和 ODD_PARAMS 混在一起抽（ODD_PARAMS 的事件分钟数和三档都不同）：
 * - 轨迹（第 1 条）用 tests/helpers/events.ts 的 eventWorld，一半照真实的概率掷，一半撒密的（scatterEvents，时刻到处都有，
 *   17:00 前后的也有）。
 * - 要结算的（第 2、3 条）用 generateWithEvents(seed, denseEvents(params))：概率调高、时段不变，都是 generate 掷得出来的。结算
 *   要跑老手，老手照公开的分布抽可能的世界，撒在时段以外的事件它抽不出来，会抛错。
 * 走法两种：随机合法序列（playShift 默认的挑法，回应时也随机选，会选到违规和判负的选项），或者先随机走几步、再交给新手做完
 * （policyChooser，新手按规矩回应）。
 *
 * 1. 轨迹还原（RUNS 局，每一步的状态的日志都查）：routeOf 不抛错，和日志对得上，预期的路线由 tests/helpers/events.ts 另写的
 *    walkArrivals、doorTime 推：
 *    - 走动：每条走路的日志一段一段，到达的时刻就是 walkArrivals 给的（加送毛巾停下的门位以后都往后挪），出发的时刻是上一个
 *      门位到达的时刻加在那里停下的分钟数。
 *    - 记号按日志的先后：开门的（cleaned、interrupted）各一个结，到门口没进去的（knockRefused、turnedBack）各一个叉，时刻都是
 *      doorTime（到门口的时刻）；做完的结的结束是到门口加打扫的分钟数，停下的结是日志的 end；叉的原因是 knockRefused 或者
 *      turnedBack 的 reason；回应、电话、补货、休息、收工不加记号。一间房的几个结里，前面的都是 paused，最后一个在这一刻做完了
 *      是 done（结束的时刻等于那间房的 doneAt）、没做完是 unfinished，第二个起 resumed。
 *    - 等待的分钟数之和等于日志里等待的分钟数之和；终点是最后一条日志的 to（判负的班次停在帮人开门的那间房的门位）。
 *    - 画法：每间房至多一个记号；做完的结按做完的先后编号 1 到做完的间数，虚线圈不编号。
 * 2. 结算（SETTLE_RUNS 局，两种走法的终态，各在一份另生成的世界上结算：幽灵按 world 对象存一份，换个对象才真的重算）：settle
 *    不抛错，两份里的老手、新手、全知各自相同，新手、老手的是各自做一班的 score，全知不晚于它们。判负的班次给 failed：判负的
 *    那一刻是最后一条日志的开始，房间是弹出冒充者时站的那间；步行是日志的 walk 之和，日志逐条相同。别的给 scored：你的成绩是
 *    score 的；违规的那几次正好是日志里选了不管失物的回应（时刻、房间，省的分钟数按这件失物贵不贵重从 params.events 读），
 *    有违规就不计星，没有就有星。
 *    结算页画得出来：判负的结论和章，没有回放、事后看，刚下班也直接是这一页；违规的章（不管赶没赶上）、那一句和不计星；都不是
 *    时一个"违规"都没有。有成绩的刚下班时不提前说：没有结论那一块，也没有"违规"；第一步相同的两班（一班可能违规），放的开头
 *    逐字相同。本机成绩：playResultOf 和结算一致（判负、违规），能不能当最好的一次只看有成绩、没违规；考勤卡上打的那一格是
 *    结论上的章；记进空的成绩簿、存下、读回来相同（格式 3）。
 * 3. 事后看（HINDSIGHT_RUNS 局，新手接手的那条轨迹，有成绩时）：段亏的分钟数都不是负数，加起来正好是 max(0, 遗憾值)；段开头
 *    有待回应的事件当且仅当这一段的动作是回应，选的选项在事件里，全知那时的打算是回应它的按规矩的选项；事件的选项和引擎弹出的
 *    一样，各是哪一种（按规矩、违规、判负）照选项的标志另推；每一段的说法（momentText、adviceText）都写得出来；单列的白跑正好
 *    是动作是打扫、结果是敲门被拒或者听到淋浴声的那几段，照日志另推。
 * 4. 自检（fc.sample 配固定种子）：两种世界上，随机序列的终态里判负、违规、干净的都有；第 1 条的世界上，叉的四种原因里除了
 *    来不及敲门（要加送毛巾正好把人拖过 17:00，随机序列极少碰上，受控局面查）都走到了，回来接着做完的房间、到下班也没做完的
 *    房间都走到了；要结算的世界上七种事件都发生过，第一步相同的两班里有一班违规、一班没有的。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { zhUi } from '../src/content/zh/ui';
import {
  PARAMS,
  runShift,
  score,
  type EventOption,
  type LogEntry,
  type Outcome,
  type Params,
  type Place,
  type State,
  type World,
} from '../src/engine';
import { novice } from '../src/policies/novice';
import { busResult } from '../src/ui/bus';
import { punchOf } from '../src/ui/card';
import { floorGeometry } from '../src/ui/floorGeometry';
import { adviceText, failureText, momentText, violationsText } from '../src/ui/format';
import { countsForBest, parseBook, playResultOf, RECORDS_FORMAT, serializeBook } from '../src/ui/records';
import { CROSS_CAUSES, routeDrawing, routeOf, type CrossCause, type RouteStep } from '../src/ui/route';
import {
  choiceIn,
  hindsight,
  hindsightSegments,
  settle,
  type Choice,
  type Settlement,
  type Violation,
  type WastedCause,
} from '../src/ui/settlement';
import {
  denseEvents,
  doorTime,
  eventSourceArb,
  eventWorld,
  EVENT_TYPES,
  generateWithEvents,
  towelsIn,
  walkArrivals,
  type EventSource,
} from './helpers/events';
import { ODD_PARAMS } from './helpers/params';
import { at, lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIMEOUT, type Trace } from './helpers/play';
import { NOVICE_GHOST, VETERAN_GHOST } from './helpers/settlement';
import { blockIn, blocksIn, LINE, pageHtml, paragraphsIn, playedOutcome, stampIn } from './helpers/settlementPage';

/** 结算一局要跑三个幽灵（几十毫秒），事后看要搜二十几次：这两条性质少跑几局。 */
const SETTLE_RUNS = 30;
const HINDSIGHT_RUNS = 12;
/** 自检的样本数和固定种子。 */
const SAMPLE_RUNS = 400;
const SAMPLE_SEED = 20261219;

/** 三档和 ODD_PARAMS。 */
const PARAM_SETS = {
  standard: PARAMS.standard,
  tight: PARAMS.tight,
  weekend: PARAMS.weekend,
  odd: ODD_PARAMS,
} satisfies Record<string, Params>;
type ParamSet = keyof typeof PARAM_SETS;
const SET_NAMES: readonly ParamSet[] = ['standard', 'tight', 'weekend', 'odd'];
/** 要结算的世界用的：同一套参数，事件的概率调高，时段不变（文件开头）。 */
const DENSE_SETS = {
  standard: denseEvents(PARAMS.standard),
  tight: denseEvents(PARAMS.tight),
  weekend: denseEvents(PARAMS.weekend),
  odd: denseEvents(ODD_PARAMS),
} satisfies Record<ParamSet, Params>;

/** 一局的输入：哪套参数、种子、事件怎么来、挑动作的下标，新手从第几步接手。 */
interface ShiftInput {
  readonly set: ParamSet;
  readonly seed: string;
  readonly source: EventSource;
  readonly picks: readonly number[];
  readonly takeOverAt: number;
}

const shiftArb: fc.Arbitrary<ShiftInput> = fc.record({
  set: fc.constantFrom(...SET_NAMES),
  seed: seedArb,
  source: eventSourceArb,
  picks: picksArb,
  takeOverAt: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 150 })),
});

/** 只画轨迹的世界：事件到处都有。 */
function worldOf(input: ShiftInput): World {
  return eventWorld(input.seed, PARAM_SETS[input.set], input.source);
}

/** 要结算的世界：事件都是 generate 掷得出来的。每次给一个新的对象。 */
function rolledWorldOf(input: ShiftInput): World {
  return generateWithEvents(input.seed, DENSE_SETS[input.set]);
}

/** 随机合法序列做到结束。 */
function randomTrace(world: World, input: ShiftInput): Trace {
  return playShift(world, input.picks);
}

/** 先随机走 takeOverAt 步（默认是输入里的那么多），再交给新手做到结束。 */
function noviceTrace(world: World, input: ShiftInput, takeOverAt = input.takeOverAt): Trace {
  return playShift(world, input.picks, Number.POSITIVE_INFINITY, policyChooser(novice, takeOverAt));
}

/** 第一步相同的两班的终态：随机序列；第一步照它，后面由新手接手。 */
function samePairOf(world: World, input: ShiftInput): readonly State[] {
  return [randomTrace(world, input), noviceTrace(world, input, 1)].map((trace) => lastOf(trace.states));
}

/** 失败信息里用的一局的说明。 */
function labelOf(input: ShiftInput): string {
  return `${input.set} 种子 ${JSON.stringify(input.seed)} ${input.source.kind} 第 ${input.takeOverAt} 步接手`;
}

function samePlace(a: Place, b: Place): boolean {
  return a.floor === b.floor && a.door === b.door;
}

/** 两个普通数据内容相同（JSON 相同）；不同时交给 expect 报出差别。逐个调 expect 太慢，先比 JSON。 */
function expectSame(actual: unknown, expected: unknown, label: () => string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) expect(actual, label()).toStrictEqual(expected);
}

// ---------------------------------------------------------------------------
// 1. 轨迹还原
// ---------------------------------------------------------------------------

/** 第 1 条：照日志另推的路线（走动和记号，结的收尾补好）。 */
function expectedSteps(log: readonly LogEntry[], params: Params, state: State): RouteStep[] {
  const steps: RouteStep[] = [];
  for (const entry of log) {
    const arrivals = walkArrivals(entry, params);
    const towels = towelsIn(entry);
    arrivals.forEach((arrival, index) => {
      const previous = arrivals[index - 1];
      if (previous === undefined) return;
      const stop = towels !== undefined && samePlace(towels.place, previous.place) ? towels.minutes : 0;
      steps.push({ kind: 'walk', from: previous.place, to: arrival.place, start: previous.minute + stop, end: arrival.minute });
    });
    const { outcome } = entry;
    const door = doorTime(entry);
    const place = entry.to;
    if (outcome.type === 'cleaned') {
      steps.push({ kind: 'knot', room: outcome.room, place, start: door, end: door + outcome.minutes, ending: 'done', resumed: false });
    } else if (outcome.type === 'interrupted') {
      steps.push({ kind: 'knot', room: outcome.room, place, start: door, end: entry.end, ending: 'unfinished', resumed: false });
    } else if (outcome.type === 'knockRefused') {
      steps.push({ kind: 'cross', room: outcome.room, place, at: door, cause: 'knockRefused' });
    } else if (outcome.type === 'turnedBack') {
      steps.push({ kind: 'cross', room: outcome.room, place, at: door, cause: outcome.reason });
    }
  }
  // 结的收尾：一间房的几个结里前面的停下过（paused），最后一个看这间房做完没有；第二个起是回来接着做的。
  return steps.map((step, index) => {
    if (step.kind !== 'knot') return step;
    const sameRoom = (other: RouteStep): boolean => other.kind === 'knot' && other.room === step.room;
    const earlier = steps.slice(0, index).some(sameRoom);
    const later = steps.slice(index + 1).some(sameRoom);
    const done = state.rooms.find((room) => room.id === step.room)?.doneAt ?? null;
    const ending = later ? 'paused' : done === null ? 'unfinished' : 'done';
    return { ...step, ending, resumed: earlier };
  });
}

/** 第 1 条：一个状态的日志推出的路线对不上的地方，一条一句。 */
function routeProblems(world: World, state: State): string[] {
  const { params } = world;
  const problems: string[] = [];
  const check = (ok: boolean, message: () => string): void => {
    if (!ok) problems.push(message());
  };
  const route = routeOf(state.log, params);
  const expected = expectedSteps(state.log, params, state);
  check(JSON.stringify(route.steps) === JSON.stringify(expected), () => `路线：${JSON.stringify(route.steps)} 应是 ${JSON.stringify(expected)}`);
  const lastEntry = state.log[state.log.length - 1];
  check(samePlace(route.end, lastEntry?.to ?? params.layout.servicePoint), () => `终点 ${JSON.stringify(route.end)}`);
  const waited = state.log.reduce((sum, entry) => sum + (entry.outcome.type === 'waited' ? entry.outcome.minutes : 0), 0);
  check(route.waits.reduce((sum, wait) => sum + wait.minutes, 0) === waited, () => `等待一共 ${waited} 分钟`);
  // 做完的结结束的时刻就是 doneAt；做完的房间正好是有做完的结的那几间。
  for (const room of state.rooms) {
    const done = route.steps.filter((step) => step.kind === 'knot' && step.room === room.id && step.ending === 'done');
    const expectedDone = room.doneAt === null ? [] : [room.doneAt];
    const ends = done.map((step) => (step.kind === 'knot' ? step.end : -1));
    check(JSON.stringify(ends) === JSON.stringify(expectedDone), () => `${room.id} 做完的结 ${JSON.stringify(ends)}`);
  }
  // 画法：每间房至多一个记号，做完的按先后编号 1 到 n，虚线圈不编号。
  const drawing = routeDrawing(route, floorGeometry(params), 'you');
  const rooms = drawing.knots.map((knot) => knot.room);
  check(new Set(rooms).size === rooms.length, () => `一间房有两个记号：${JSON.stringify(rooms)}`);
  const orders = drawing.knots.filter((knot) => knot.ending === 'done').map((knot) => knot.order);
  check(JSON.stringify(orders) === JSON.stringify(orders.map((_, index) => index + 1)), () => `编号 ${JSON.stringify(orders)}`);
  check(
    drawing.knots.every((knot) => (knot.ending === 'unfinished') === (knot.order === null)),
    () => '虚线圈有编号，或者做完的结没有编号',
  );
  const doneEnds = drawing.knots.filter((knot) => knot.ending === 'done').map((knot) => knot.end);
  check(
    doneEnds.every((end, index) => index === 0 || (doneEnds[index - 1] ?? end) <= end),
    () => `编号不是按做完的先后：${JSON.stringify(doneEnds)}`,
  );
  check(drawing.crosses.length === route.steps.filter((step) => step.kind === 'cross').length, () => '叉的个数');
  return problems;
}

describe('轨迹还原：带事件的日志', () => {
  it(
    '每一步的状态：routeOf 不抛错，走动、结、叉、等待和终点都和日志另推的一样（随机序列和新手接手两种轨迹）',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const world = worldOf(input);
          for (const trace of [randomTrace(world, input), noviceTrace(world, input)]) {
            const problems = trace.states.flatMap((state, step) => routeProblems(world, state).map((problem) => `第 ${step} 步：${problem}`));
            if (problems.length > 0) expect(problems.slice(0, 5), labelOf(input)).toEqual([]);
          }
        }),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});

// ---------------------------------------------------------------------------
// 2. 结算、结算页和本机成绩
// ---------------------------------------------------------------------------

/** 第 2 条：日志里选了不管失物的回应，时刻、房间和省的分钟数（按这件失物贵不贵重从 params.events 读）。 */
function expectedViolations(log: readonly LogEntry[], params: Params): Violation[] {
  const valuable = new Map<number, boolean>();
  const violations: Violation[] = [];
  for (const entry of log) {
    const { outcome } = entry;
    if (outcome.type === 'responded' && outcome.option === 'ignore') {
      const room = Number(outcome.event.split(':')[1]);
      const { minutes, valuableMinutes } = params.events.lostProperty;
      violations.push({ at: entry.start, room, event: 'lostProperty', saved: valuable.get(room) === true ? valuableMinutes : minutes });
    }
    for (const record of entry.events) if (record.type === 'lostProperty') valuable.set(record.room, record.valuable);
  }
  return violations;
}

/** 第 2 条：一条轨迹的终态上的结算和它的结算页。 */
function checkSettlement(world: World, trace: Trace, label: () => string): Settlement {
  const state = lastOf(trace.states);
  const settlement = settle(world, state);
  const { params } = world;
  const { outcome, book } = playedOutcome(settlement, params);
  const page = (fresh: boolean): string => pageHtml(settlement, params, { record: outcome, next: LINE + 20, fresh });
  const html = page(false);
  const { stamp } = busResult(settlement, LINE, params);
  if (settlement.kind === 'failed') {
    expect(state.ended, label()).toBe('failed');
    const before = at(trace.states, trace.states.length - 2);
    expectSame(settlement.failure, { at: lastOf(state.log).start, room: before.prompts[0]?.room }, label);
    expect(settlement.you.walkedMinutes, label()).toBe(state.log.reduce((sum, entry) => sum + entry.walk, 0));
    expectSame(settlement.you.log, state.log, label);
    expect(paragraphsIn(blockIn(html, 'st-result'))[0], label()).toBe(failureText(settlement.failure, zhUi));
    expect(stampIn(html), label()).toBe('<p class="rm-stamp is-failed" data-stamp="failed">判负</p>');
    for (const absent of ['race-head', 'race-controls', 'st-compare', 'st-hindsight']) {
      expect(blocksIn(html, absent), `${label()} ${absent}`).toEqual([]);
    }
    expect(page(true), label()).toBe(html);
  } else {
    expect(state.ended, label()).not.toBe('failed');
    expectSame(settlement.you.score, score(world, state), label);
    const violations = expectedViolations(state.log, params);
    expectSame(settlement.violations, violations, label);
    expect(violations.length > 0, label()).toBe(state.violation);
    expect(settlement.stars === null, label()).toBe(state.violation);
    expect(blocksIn(html, 'st-hindsight'), label()).toHaveLength(1);
    const lines = paragraphsIn(blockIn(html, 'st-result'));
    if (violations.length > 0) {
      expect(stamp, label()).toBe('violation');
      expect(lines, label()).toContain(violationsText(violations, zhUi));
      expect(lines, label()).toContain(zhUi.settlement.noStars);
      expect(stampIn(html), label()).toBe('<p class="rm-stamp is-violation" data-stamp="violation">违规</p>');
    } else {
      expect(['caught', 'missed'], label()).toContain(stamp);
      expect(html, label()).not.toContain('违规');
      expect(stampIn(html), label()).toBeNull();
    }
    const fresh = page(true);
    expect(blocksIn(fresh, 'st-result'), label()).toEqual([]);
    for (const early of ['违规', 'violation', zhUi.settlement.noStars]) expect(fresh, `${label()} ${early}`).not.toContain(early);
  }
  expect(html, label()).toContain(`<section class="st-result is-${stamp}">`);
  // 本机成绩：和结算一致，考勤卡上打的是同一个章，存下、读回来相同。
  const result = playResultOf(settlement);
  expect(result.kind === 'failed', label()).toBe(state.ended === 'failed');
  expect(countsForBest(result), label()).toBe(state.ended !== 'failed' && !state.violation);
  expectSame(outcome.result, result, label);
  expectSame(outcome.card.punches, [punchOf(busResult(settlement, LINE, params))], label);
  expect(outcome.card.punches[0]?.stamp, label()).toBe(stamp);
  expect(book.format).toBe(RECORDS_FORMAT);
  expectSame(parseBook(serializeBook(book)), book, label);
  return settlement;
}

describe('结算：带事件的世界上判负、违规和干净的班次', () => {
  it(
    'settle 不抛错，判负和违规照日志；结算页画得出来，刚下班不提前说；三个幽灵那几份不取决于你怎么玩；本机成绩记得下、读得回',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const world = rolledWorldOf(input);
          const twin = rolledWorldOf(input);
          const label = (): string => labelOf(input);
          const mine = checkSettlement(world, randomTrace(world, input), label);
          const taken = checkSettlement(twin, noviceTrace(twin, input), label);
          expectSame([mine.veteran, mine.novice, mine.oracle], [taken.veteran, taken.novice, taken.oracle], label);
          const finishOf = (ghost: typeof NOVICE_GHOST): number => score(world, runShift(world, ghost).final).equivalentFinish;
          expect(mine.novice.score.equivalentFinish, label()).toBe(finishOf(NOVICE_GHOST));
          expect(mine.veteran.score.equivalentFinish, label()).toBe(finishOf(VETERAN_GHOST));
          expect(mine.oracle.score.equivalentFinish, label()).toBeLessThanOrEqual(
            Math.min(mine.novice.score.equivalentFinish, mine.veteran.score.equivalentFinish),
          );
        }),
        { numRuns: SETTLE_RUNS },
      );
    },
    TIMEOUT,
  );

  it(
    '第一步相同、都有成绩的两班：放的开头画出来逐字相同，看不出哪一班违规',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const world = rolledWorldOf(input);
          const finals = samePairOf(world, input);
          if (finals.some((state) => state.ended === 'failed')) return;
          const pages = finals.map((state) => {
            const settlement = settle(world, state);
            const { outcome } = playedOutcome(settlement, world.params);
            return pageHtml(settlement, world.params, { record: outcome, next: LINE + 20, fresh: true });
          });
          expect(pages[0], labelOf(input)).toBe(pages[1]);
        }),
        { numRuns: SETTLE_RUNS },
      );
    },
    TIMEOUT,
  );
});

// ---------------------------------------------------------------------------
// 3. 事后看
// ---------------------------------------------------------------------------

/** 选项是哪一种，照引擎弹出的选项上的标志另推。 */
function kindOf({ violation, endsShift }: EventOption): Choice {
  if (endsShift) return 'fails';
  return violation ? 'violation' : 'proper';
}

/** 单列的白跑，照日志里的结果另推：敲门被拒、听到淋浴声；布草不够、来不及敲门的不算。 */
function causeOf(outcome: Outcome): WastedCause | null {
  if (outcome.type === 'knockRefused') return 'knockRefused';
  return outcome.type === 'turnedBack' && outcome.reason === 'showerNoise' ? 'showerNoise' : null;
}

describe('事后看：带事件的世界上有成绩的班次', () => {
  it(
    '段亏的分钟数加起来是 max(0, 遗憾值)；回应的段记着事件，全知的打算是按规矩的选项；每一段都写得出来；白跑是敲门被拒和淋浴声',
    () => {
      fc.assert(
        fc.property(shiftArb, (input) => {
          const world = rolledWorldOf(input);
          const { states } = noviceTrace(world, input);
          const state = lastOf(states);
          if (state.ended === 'failed') return;
          const label = (): string => labelOf(input);
          const settlement = settle(world, state);
          if (settlement.kind !== 'scored') throw new Error('测试：没判负的班次应当有成绩');
          const segments = hindsightSegments(world, state);
          expect(segments.every((segment) => segment.loss >= 0), label()).toBe(true);
          expect(segments.reduce((sum, segment) => sum + segment.loss, 0), label()).toBe(Math.max(0, settlement.regret));
          for (const segment of segments) {
            const { action, prompt, advice } = segment;
            expect(prompt !== null, label()).toBe(action.type === 'respond');
            if (prompt !== null && action.type === 'respond') {
              expect(() => choiceIn(prompt, action.option), label()).not.toThrow();
              expect(advice.action.type, label()).toBe('respond');
              if (advice.action.type === 'respond') expect(choiceIn(prompt, advice.action.option), label()).toBe('proper');
            }
            expect(momentText(segment, world.params, zhUi).length, label()).toBeGreaterThan(0);
            expect(adviceText(segment, zhUi).length, label()).toBeGreaterThan(0);
          }
          const wasted = segments.flatMap((segment) => {
            const cause = causeOf(segment.outcome);
            return segment.action.type === 'service' && cause !== null
              ? [{ at: segment.at, room: segment.action.room, cause, loss: segment.loss }]
              : [];
          });
          expectSame(hindsight(world, state).refusals, wasted, label);
          // 每次回应以前弹出的选项：和引擎给的一样多，一样的先后，各是哪一种。
          const offered = state.log.flatMap(({ action }, index) =>
            action.type === 'respond' ? [at(states, index).prompts[0]?.options.map((option) => [option.id, kindOf(option)])] : [],
          );
          const listed = segments.flatMap(({ prompt }) =>
            prompt === null ? [] : [prompt.choices.map(({ option, choice }) => [option, choice])],
          );
          expectSame(listed, offered, label);
        }),
        { numRuns: HINDSIGHT_RUNS },
      );
    },
    TIMEOUT,
  );
});

// ---------------------------------------------------------------------------
// 4. 自检
// ---------------------------------------------------------------------------

describe('自检：样本走到了要查的局面', () => {
  /** 终态是哪一种：判负、违规、干净。 */
  const endingOf = (state: State): string => (state.ended === 'failed' ? 'failed' : state.violation ? 'violation' : 'clean');

  it('只画轨迹的世界：随机序列的终态里判负、违规、干净的都有；叉的几种原因、回来接着做完、到下班也没做完都走到了', () => {
    const seen = new Set<string>();
    for (const input of fc.sample(shiftArb, { numRuns: SAMPLE_RUNS, seed: SAMPLE_SEED })) {
      const world = worldOf(input);
      const state = lastOf(randomTrace(world, input).states);
      seen.add(endingOf(state));
      for (const step of routeOf(state.log, world.params).steps) {
        if (step.kind === 'cross') seen.add(`cross:${step.cause}`);
        if (step.kind === 'knot' && step.resumed) seen.add(`resumed:${step.ending}`);
        if (step.kind === 'knot' && step.ending === 'unfinished') seen.add('unfinished');
      }
    }
    const causes: readonly CrossCause[] = CROSS_CAUSES.filter((cause) => cause !== 'hardStop');
    const wanted = ['failed', 'violation', 'clean', ...causes.map((cause) => `cross:${cause}`), 'resumed:done', 'unfinished'];
    expect(wanted.filter((name) => !seen.has(name))).toEqual([]);
  });

  it('要结算的世界：两种走法的终态里判负、违规、干净的都有，七种事件都发生过；第一步相同的两班里有一班违规、一班没有的', () => {
    const seen = new Set<string>();
    let told = 0;
    for (const input of fc.sample(shiftArb, { numRuns: SAMPLE_RUNS, seed: SAMPLE_SEED })) {
      const world = rolledWorldOf(input);
      for (const trace of [randomTrace(world, input), noviceTrace(world, input)]) {
        const state = lastOf(trace.states);
        seen.add(endingOf(state));
        for (const entry of state.log) for (const record of entry.events) seen.add(record.type);
        // 淋浴声记在结果里，催房记在结果里还是事件里都算。
        for (const entry of state.log) if (entry.outcome.type === 'turnedBack') seen.add(entry.outcome.reason);
        for (const entry of state.log) if (entry.outcome.type === 'interrupted') seen.add(entry.outcome.reason);
      }
      const pair = new Set(samePairOf(world, input).map(endingOf));
      if (pair.has('violation') && pair.has('clean')) told++;
    }
    expect(['failed', 'violation', 'clean', ...EVENT_TYPES].filter((name) => !seen.has(name))).toEqual([]);
    expect(told).toBeGreaterThan(0);
  });
});
