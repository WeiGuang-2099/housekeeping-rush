/**
 * 事件进界面以后的结算（阶段 2 事件一项的第三步，docs/specs/2026-12-19-事件的界面.md 第 5 到 8 节）的单元测试：轨迹图
 * （src/ui/route.ts、RouteMap.tsx）、结算的数据和结算页（settlement.ts、SettlementScreen.tsx、shift.ts、App.tsx）、事后看的
 * 说法（format.ts），以及本机成绩、考勤卡、首页和复制挑战（records.ts、card.ts、format.ts）遇到判负和违规。局面是受控
 * 世界里写明的事件（tests/helpers/world.ts 的 controlledWorld），由 initial 加一串合法动作推出来，途中用 expect 核对关键的
 * 时刻。预期的文字从 zh/ui.ts 的表取，钟点用 toClock 换算；规则的分钟数从 params.events 读。带事件的随机世界上的性质在
 * tests/ui-settlement-events.property.test.tsx。
 *
 * 标准档的几何和数值（同 tests/events.test.ts）：12 楼 1201 到 1208 在门位 1 到 4（每两间一个门位），服务间是 12 楼门位 0，
 * 同层每个门位 1 分钟。退房房 30 分钟，续住房 15 分钟（灾难 24）。淋浴声 1 分钟、20 分钟以后再来；客人回来说请稍后再来是
 * 30 分钟以后；加送毛巾停 2 分钟、给 1 份；报修 2 分钟；失物登记 3 分钟，贵重的 5 分钟（HAND_PARAMS）；拒绝冒充者 1 分钟。0 是 08:30，
 * 510 是 17:00。没写到的房间是整班不摘牌的请勿打扰房（受控世界的约定）。
 * 事件的时刻都在 generate 会掷的时段里（加送毛巾、冒充者 30 到 450，催房 150 到 300）：结算要跑老手，老手照公开的分布抽
 * 可能的世界，掷不出来的事对不上，抽样会抛错。
 *
 * 1. 轨迹：白跑的四种原因都是叉（at 是到门口的时刻，加送毛巾停下的分钟算在里面），提示文字写原因，图例按 CROSS_CAUSES 的
 *    顺序只列画了的；加送毛巾以后的到达时刻往后挪；做到一半停下、回来接着做完的房间只有一个实心的结，编号按做完的先后；
 *    到下班也没做完的是虚线圈（提示文字写回来接着、开始），图例写"到下班也没做完"，不写 17:00；加送毛巾、报修、催房和
 *    回应不加记号；判负的班次画到开门那一刻，终点是那间房的门位。章：判负、违规各一个，只看对手时不盖。
 * 2. 结算：判负的班次（settle 不抛错，你那一边只有日志和步行，三个幽灵照常；settlementProps 不抛错，App 画得出来；
 *    hindsight、hindsightProps 抛错）和它的结算页（章和旁边的小字、判负的那一句、三个对手的那一句、成绩表里你那一列；没有
 *    回放、星级、两本账、和上一局比、事后看；轨迹图画到判负的那一刻，对手和看哪几条线照样能换；刚下班也不先放，直接给结论）；
 *    违规的班次照常计分，结论写每一次违规的时刻、房间和省了几分钟，不计星、不算赶上，盖违规的章，刚下班放的时候不提前说。
 * 3. 事后看：回应事件的那一段写事件和选的是哪一种，全知的打算写按规矩怎么做、再去哪一间；客人回来的那一段不说"到 17:00
 *    没做完"；来不及敲门的写原因；听到淋浴声单列在白跑里（换成白跑的那一句）；全知是谁的那一句提到事件；事后看的段亏的
 *    分钟数加起来还是 max(0, 遗憾值)。
 * 4. 本机成绩：playResultOf 给判负、违规；同一班先判负、再违规、再干净地玩完，第几次、算数的第一次、最好的一次（只在有成绩、
 *    没违规的里挑）、打在考勤卡上的那一格、结算页的几句、首页的那一句、存下的格式 3、复制挑战的那段话一路对得上。旧格式的读法、
 *    坏记录这些单独的规则在 tests/ui-records.test.ts、tests/ui-records.property.test.ts，句子的每种写法在 tests/ui-format.test.ts。
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AppView } from '../src/App';
import { zhUi } from '../src/content/zh/ui';
import {
  initial,
  score,
  toClock,
  type EventKey,
  type LogEntry,
  type Params,
  type ScheduledEvent,
  type State,
  type World,
} from '../src/engine';
import { busResult } from '../src/ui/bus';
import { punchOf } from '../src/ui/card';
import { CardBlock } from '../src/ui/CardBlock';
import { floorGeometry } from '../src/ui/floorGeometry';
import {
  accountsText,
  adviceText,
  busText,
  challengeText,
  didText,
  failureText,
  homeRecordText,
  penalisedText,
  recordLines,
  refusalsText,
  violationsText,
} from '../src/ui/format';
import { HindsightBlock } from '../src/ui/HindsightBlock';
import { writeMoves } from '../src/ui/moves';
import {
  parseBook,
  playResultOf,
  readHome,
  recordPlay,
  RECORDS_FORMAT,
  RECORDS_KEY,
  type FinishedPlay,
  type RecordKey,
} from '../src/ui/records';
import { RouteMap } from '../src/ui/RouteMap';
import { lanePoint, routeDrawing, routeOf, type Rival, type RouteShown, type RouteStamp, type RouteStep } from '../src/ui/route';
import {
  choiceIn,
  hindsight,
  hindsightSegments,
  penaltyRows,
  PENALTY_KINDS,
  settle,
  type FailedSettlement,
  type PromptFact,
  type Segment,
  type Settlement,
} from '../src/ui/settlement';
import { SettlementScreen, stampOf } from '../src/ui/SettlementScreen';
import { hindsightProps, settlementProps, type ShiftModel } from '../src/ui/shift';
import { act, errorOf, last, play, progress, waitUntil } from './helpers/drive';
import { memoryStore } from './helpers/language';
import { cardOf } from './helpers/race';
import { asScored, type Game } from './helpers/settlement';
import {
  afterClicks,
  blockIn,
  blocksIn,
  cellOf,
  crossesIn,
  ignore,
  knotsIn,
  legendIn,
  LINE,
  pageHtml,
  pageProps,
  paragraphsIn,
  pickFailed,
  playedOutcome,
  rawCellOf,
  scrub,
  showFailed,
  skip,
  stampIn,
  switchIn,
  wordsIn,
} from './helpers/settlementPage';
import { controlledWorld, departure, HAND_PARAMS, stayover, type RoomSetup } from './helpers/world';

const STANDARD = HAND_PARAMS.standard;
const EV = STANDARD.events;
const HARD_STOP = STANDARD.shift.hardStop;
const text = zhUi.settlement;

/** 标准档（或者 params）的受控世界，带着写明的事件。 */
function eventWorld(rooms: Record<number, RoomSetup>, events: ScheduledEvent[], params: Params = STANDARD): World {
  return controlledWorld(rooms, { params, events });
}

/** 布草车容量改成 capacity 的标准档参数。 */
function withCart(capacity: number): Params {
  return { ...STANDARD, cart: { ...STANDARD.cart, capacity } };
}

/** 开工后在服务间等到 10:30 休息，11:00（150）休息完，人还在服务间。 */
function rested(world: World): State {
  return play(world, waitUntil(world, initial(world), STANDARD.shift.breakEarliest), act.break());
}

/** 从 state 起在原地等到 119，走回服务间休息，收工还车。 */
function wrapUp(world: World, state: State): State {
  const ended = play(world, waitUntil(world, state, 119), act.break(), act.finish());
  expect(ended.ended).toBe('returned');
  return ended;
}

/** 1201 续住房掷了淋浴声：0 出发，1 到门口听到，2 结束；在门口等到 21 再去，36 做完；收工。 */
function showerGame(): Game {
  const world = eventWorld({ 1201: stayover() }, [{ type: 'showerNoise', room: 1201 }]);
  let state = play(world, initial(world), act.service(1201));
  expect(last(state)).toMatchObject({ end: 1 + EV.showerNoise.minutes, outcome: { type: 'turnedBack', room: 1201, reason: 'showerNoise' } });
  const back = 1 + EV.showerNoise.retryAfter;
  state = play(world, waitUntil(world, state, back), act.service(1201));
  expect(last(state)).toMatchObject({ start: back, end: back + 15, outcome: { type: 'cleaned', room: 1201, minutes: 15 } });
  return { world, state: wrapUp(world, state) };
}

/**
 * 车里只有 2 份：0 到 2 打电话，在服务间等到 30，去 1207 的路上门位 1 在 31 被叫住加送毛巾（给 1 份，停到 33），36 到门口，
 * 退房房要 2 份，没进门。
 */
function linenShortGame(): Game {
  const world = eventWorld({ 1207: departure() }, [{ type: 'extraTowels', at: 30 }], withCart(2));
  const state = play(world, waitUntil(world, play(world, initial(world), act.call()), 30), act.service(1207));
  expect(last(state)).toMatchObject({ start: 30, end: 36, outcome: { type: 'turnedBack', room: 1207, reason: 'linenShort' } });
  return { world, state };
}

/**
 * 休息完等到 504 去 1207：440 起有人要毛巾，你头一次路过门位 1 是 505，被叫住 2 分钟，到门口是 510，来不及在 17:00 前敲门；
 * 只能还车（强制下班）。
 */
function tooLateGame(): Game {
  const world = eventWorld({ 1207: stayover() }, [{ type: 'extraTowels', at: 440 }]);
  const state = play(world, waitUntil(world, rested(world), 504), act.service(1207));
  expect(last(state)).toMatchObject({ end: HARD_STOP, outcome: { type: 'turnedBack', room: 1207, reason: 'hardStop' } });
  const ended = play(world, state, act.finish());
  expect(ended.ended).toBe('hardStop');
  return { world, state: ended };
}

/** 在服务间等到 30，去 1207 做一间续住房；towels 为 true 时在门位 1 被叫住加送毛巾（停 2 分钟，以后的门位都晚 2 分钟）。 */
function towelsGame(towels: boolean): Game {
  const world = eventWorld({ 1207: stayover() }, towels ? [{ type: 'extraTowels', at: 30 }] : []);
  return { world, state: play(world, waitUntil(world, initial(world), 30), act.service(1207)) };
}

/**
 * 1201 的客人做到第 5 分钟回来，说请稍后再来（6 停下，36 以后再来）；先去 1203（7 到，22 做完），在门口等到 36 回 1201，
 * 37 到，接着做剩下的 10 分钟，47 做完；收工。
 */
function resumedGame(): Game {
  const world = eventWorld({ 1201: stayover(), 1203: stayover() }, [
    { type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' },
  ]);
  let state = play(world, initial(world), act.service(1201));
  expect(last(state)).toMatchObject({ end: 6, outcome: { type: 'interrupted', room: 1201, workDone: 5, reason: 'guestReturns' } });
  state = play(world, state, act.service(1203));
  expect(last(state)).toMatchObject({ start: 6, end: 22, outcome: { type: 'cleaned', room: 1203 } });
  const back = 6 + EV.guestReturns.comeBackAfter;
  state = play(world, waitUntil(world, state, back), act.service(1201));
  expect(last(state)).toMatchObject({ start: back, end: back + 1 + 10, outcome: { type: 'cleaned', room: 1201, minutes: 10 } });
  return { world, state: wrapUp(world, state) };
}

/**
 * 1201 脏乱是灾难（24 分钟）：休息完等到 460 去，461 到，客人做到第 5 分钟回来（466 停下，496 以后再来）；在门口等到 496
 * 接着做，做到 17:00 停下；还车（强制下班）。
 */
function resumedCutGame(): Game {
  const world = eventWorld({ 1201: stayover({ mess: 'disaster' }) }, [
    { type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' },
  ]);
  let state = play(world, waitUntil(world, rested(world), 460), act.service(1201));
  expect(last(state)).toMatchObject({ end: 466, outcome: { type: 'interrupted', room: 1201, reason: 'guestReturns' } });
  state = play(world, waitUntil(world, state, 466 + EV.guestReturns.comeBackAfter), act.service(1201));
  expect(last(state)).toMatchObject({
    start: 496,
    end: HARD_STOP,
    outcome: { type: 'interrupted', room: 1201, workDone: 19, reason: 'hardStop' },
  });
  const ended = play(world, state, act.finish());
  expect(ended.ended).toBe('hardStop');
  return { world, state: ended };
}

/** 1201 的客人做到第 5 分钟回来，6 停下，再也没回去；休息完等到 17:00 还车，1201 到下班也没做完。 */
function abandonedGame(): Game {
  const world = eventWorld({ 1201: stayover() }, [{ type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' }]);
  const state = play(world, waitUntil(world, play(world, initial(world), act.service(1201)), 119), act.break());
  return { world, state: play(world, waitUntil(world, state, HARD_STOP), act.finish()) };
}

/**
 * 1201 退房房掷了催房（160）、报修和失物，100 起有人要毛巾：在服务间休息到 150，150 到 152 打电话，去 1201（门位 1 在 153
 * 叫住，155 到门口，185 做完，报修到 187），登记失物（190），收工，196 还完车。
 */
function quietEventsGame(): Game {
  const world = eventWorld({ 1201: departure() }, [
    { type: 'rushRequest', room: 1201, at: 160 },
    { type: 'maintenance', room: 1201 },
    { type: 'lostProperty', room: 1201, valuable: false },
    { type: 'extraTowels', at: 100 },
  ]);
  const state = play(world, rested(world), act.call(), act.service(1201));
  expect(new Set(last(state).events.map((record) => record.type))).toEqual(
    new Set(['extraTowels', 'rushRequest', 'maintenance', 'lostProperty']),
  );
  expect(progress(state, 1201).doneAt).toBe(185);
  const ended = play(world, state, act.respond('register'), act.finish());
  expect([ended.ended, ended.minute]).toEqual(['returned', 196]);
  return { world, state: ended };
}

/**
 * 1201、1203 续住房，30 起有自称客人的人：在服务间等到 30，31 到 1201，46 做完时弹出。open 为 true 时帮人开门（判负，班次在
 * 46 结束）；否则请对方用自己的房卡开门（到 47），再去 1203（48 到，63 做完），收工。
 */
function impostorGame(open: boolean): Game {
  const world = eventWorld({ 1201: stayover(), 1203: stayover() }, [{ type: 'impostor', at: 30 }]);
  const done = play(world, waitUntil(world, initial(world), 30), act.service(1201));
  expect(done.prompts.map((prompt) => [prompt.key, prompt.at, prompt.room])).toEqual([['impostor', 46, 1201]]);
  if (open) {
    const state = play(world, done, act.respond('open'));
    expect(state.ended).toBe('failed');
    expect(state.minute).toBe(46);
    return { world, state };
  }
  return { world, state: wrapUp(world, play(world, done, act.respond('refuse'), act.service(1203))) };
}

/**
 * 1201 退房房掷了失物，1203 续住房：0 到 2 打电话，3 到 1201，33 做完时弹出；ignored 为 true 时不管（违规，0 分钟），
 * 否则登记；再做 1203，收工。
 */
function lostGame(ignored: boolean, valuable = false): Game {
  const world = eventWorld({ 1201: departure(), 1203: stayover() }, [{ type: 'lostProperty', room: 1201, valuable }]);
  const done = play(world, initial(world), act.call(), act.service(1201));
  expect(done.prompts.map((prompt) => [prompt.key, prompt.at])).toEqual([['lostProperty:1201', 33]]);
  const state = play(world, done, act.respond(ignored ? 'ignore' : 'register'), act.service(1203));
  return { world, state: wrapUp(world, state) };
}

/** 1201、1203 退房房都掷了失物，两次都不管：33 在 1201，64 在 1203（2 打完电话，3 到 1201，33 做完；34 到 1203，64 做完）。 */
function twoLostGame(): Game {
  const world = eventWorld({ 1201: departure(), 1203: departure() }, [
    { type: 'lostProperty', room: 1201, valuable: false },
    { type: 'lostProperty', room: 1203, valuable: false },
  ]);
  let state = play(world, initial(world), act.call(), act.service(1201), act.respond('ignore'), act.service(1203));
  expect(state.minute).toBe(64);
  state = play(world, state, act.respond('ignore'));
  return { world, state: wrapUp(world, state) };
}

/**
 * 1201 退房房掷了失物，30 起又有自称客人的人，1203 续住房：2 打完电话，3 到 1201，33 做完时两件一起弹出，先是失物，再是
 * 冒充者；失物不管（违规，0 分钟），请对方用自己的房卡（到 34），再做 1203，收工。
 */
function bothPromptsGame(): Game {
  const world = eventWorld({ 1201: departure(), 1203: stayover() }, [
    { type: 'lostProperty', room: 1201, valuable: false },
    { type: 'impostor', at: 30 },
  ]);
  const done = play(world, initial(world), act.call(), act.service(1201));
  expect(done.prompts.map((prompt) => [prompt.key, prompt.at])).toEqual([
    ['lostProperty:1201', 33],
    ['impostor', 33],
  ]);
  return { world, state: wrapUp(world, play(world, done, act.respond('ignore'), act.respond('refuse'), act.service(1203))) };
}

/** 只画你那条线的轨迹图（对手的日志是空的），带着章。 */
function mapOf(log: readonly LogEntry[], params: Params, stamp: RouteStamp | null = null): string {
  return renderToStaticMarkup(<RouteMap logs={{ you: log, rival: [] }} params={params} shown="you" rival="novice" stamp={stamp} />);
}

/** 路线里不是走动的几项。 */
function marksOf(steps: readonly RouteStep[]): RouteStep[] {
  return steps.filter((step) => step.kind !== 'walk');
}

/** 路线里走动的几项的起止时刻。 */
function walkTimes(steps: readonly RouteStep[]): [number, number][] {
  return steps.flatMap((step) => (step.kind === 'walk' ? [[step.start, step.end] as [number, number]] : []));
}

/** 判负的结算：收窄到 FailedSettlement，不是就抛错。 */
function asFailed(settlement: Settlement): FailedSettlement {
  if (settlement.kind !== 'failed') throw new Error('测试：这一班不是判负');
  return settlement;
}

/** 事后看里动作是 type 的那几段。 */
function segmentsOf(segments: readonly Segment[], type: Segment['action']['type']): Segment[] {
  return segments.filter((segment) => segment.action.type === type);
}

/** 事后看的段亏的分钟数之和。 */
function totalLoss(segments: readonly Segment[]): number {
  return segments.reduce((sum, segment) => sum + segment.loss, 0);
}

describe('轨迹：白跑的几种原因都是叉，提示文字写原因', () => {
  it('听到淋浴声：门口一个叉（到门口的时刻），回去做完的结也在，编号 1；图例写白跑和原因', () => {
    const { world, state } = showerGame();
    const route = routeOf(state.log, world.params);
    const door = { floor: 12, door: 1 };
    expect(marksOf(route.steps)).toEqual([
      { kind: 'cross', room: 1201, place: door, at: 1, cause: 'showerNoise' },
      { kind: 'knot', room: 1201, place: door, start: 21, end: 36, ending: 'done', resumed: false },
    ]);
    const html = mapOf(state.log, world.params);
    expect(crossesIn(html)).toEqual([
      { side: 'you', room: 1201, cause: 'showerNoise', title: text.crossTitle.showerNoise(text.you, 1201, '08:31') },
    ]);
    expect(crossesIn(html)[0]?.title).toBe('你 08:31 到 1201 门口，听到淋浴声，没进门');
    expect(knotsIn(html)).toEqual([
      { side: 'you', unfinished: false, room: 1201, title: text.knotTitle(text.you, 1201, '08:51', '09:06'), order: 1 },
    ]);
    expect(legendIn(html)).toEqual([
      ['line-you', text.line(text.you)],
      ['knot', text.knot],
      ['cross', '白跑：听到淋浴声'],
      ['wait', text.wait],
    ]);
  });

  it('布草不够：加送毛巾在门位 1 停了 2 分钟，以后的门位都晚 2 分钟，36 到门口没进门', () => {
    const { world, state } = linenShortGame();
    const route = routeOf(state.log, world.params);
    expect(walkTimes(route.steps)).toEqual([
      [30, 31],
      [33, 34],
      [34, 35],
      [35, 36],
    ]);
    expect(marksOf(route.steps)).toEqual([{ kind: 'cross', room: 1207, place: { floor: 12, door: 4 }, at: 36, cause: 'linenShort' }]);
    const html = mapOf(state.log, world.params);
    expect(crossesIn(html).map((cross) => [cross.cause, cross.title])).toEqual([
      ['linenShort', '你 09:06 到 1207 门口，车里的布草不够，没进门'],
    ]);
    expect(legendIn(html).map(([mark, words]) => (mark === 'cross' ? words : mark))).toEqual(['line-you', '白跑：布草不够', 'wait']);
  });

  it('来不及敲门：加送毛巾耽误以后 17:00 才到门口，提示文字的 17:00 从参数读', () => {
    const { world, state } = tooLateGame();
    const route = routeOf(state.log, world.params);
    expect(marksOf(route.steps)).toEqual([
      { kind: 'cross', room: 1207, place: { floor: 12, door: 4 }, at: HARD_STOP, cause: 'hardStop' },
    ]);
    const html = mapOf(state.log, world.params);
    expect(crossesIn(html).map((cross) => cross.title)).toEqual(['你 17:00 到 1207 门口，来不及在 17:00 前敲门']);
    expect(legendIn(html).find(([mark]) => mark === 'cross')).toEqual(['cross', '白跑：来不及敲门']);
  });

  it('图例按敲门被拒、听到淋浴声、布草不够、来不及敲门的顺序，只列画了的那几种；两边的叉合在一起列', () => {
    const shower = showerGame();
    const linen = linenShortGame();
    const late = tooLateGame();
    // 敲门被拒：1203 的客人 30 才出门，0 出发 2 到门口被拒。
    const refusedWorld = controlledWorld({ 1203: stayover({ availableFrom: 30 }) });
    const refused = play(refusedWorld, initial(refusedWorld), act.service(1203));
    expect(last(refused).outcome.type).toBe('knockRefused');
    const legendOf = (you: readonly LogEntry[], rival: readonly LogEntry[], which: Rival): string | undefined =>
      legendIn(
        renderToStaticMarkup(<RouteMap logs={{ you, rival }} params={STANDARD} shown="both" rival={which} stamp={null} />),
      ).find(([mark]) => mark === 'cross')?.[1];
    expect(legendOf(shower.state.log, linen.state.log, 'novice')).toBe('白跑：听到淋浴声、布草不够');
    expect(legendOf(late.state.log, refused.log, 'oracle')).toBe('白跑：敲门被拒、来不及敲门');
    expect(legendOf(linen.state.log, refused.log, 'veteran')).toBe('白跑：敲门被拒、布草不够');
    expect(legendOf(late.state.log, shower.state.log, 'last')).toBe('白跑：听到淋浴声、来不及敲门');
  });

  it('加送毛巾：停下的门位本身不挪，以后的门位到达都晚停下的分钟数，到门口和做完也晚（做完的时刻就是 doneAt）', () => {
    const plain = towelsGame(false);
    const delayed = towelsGame(true);
    const plainRoute = routeOf(plain.state.log, STANDARD);
    const delayedRoute = routeOf(delayed.state.log, STANDARD);
    const stop = EV.extraTowels.minutes;
    expect(walkTimes(plainRoute.steps)).toEqual([
      [30, 31],
      [31, 32],
      [32, 33],
      [33, 34],
    ]);
    expect(walkTimes(delayedRoute.steps)).toEqual([
      [30, 31],
      [31 + stop, 32 + stop],
      [32 + stop, 33 + stop],
      [33 + stop, 34 + stop],
    ]);
    const door = { floor: 12, door: 4 };
    expect(marksOf(plainRoute.steps)).toEqual([{ kind: 'knot', room: 1207, place: door, start: 34, end: 49, ending: 'done', resumed: false }]);
    expect(marksOf(delayedRoute.steps)).toEqual([
      { kind: 'knot', room: 1207, place: door, start: 34 + stop, end: 49 + stop, ending: 'done', resumed: false },
    ]);
    expect(progress(delayed.state, 1207).doneAt).toBe(49 + stop);
    expect(knotsIn(mapOf(delayed.state.log, STANDARD)).map((knot) => knot.title)).toEqual([
      text.knotTitle(text.you, 1207, toClock(34 + stop), toClock(49 + stop)),
    ]);
  });
});

describe('轨迹：做到一半停下、回来接着做完，结按做完的先后编号', () => {
  it('停下的那一次不画记号，回来做完的那一次是实心的结（resumed），编号数的是做完的房间：先做完的 1203 是 1，1201 是 2', () => {
    const { world, state } = resumedGame();
    const route = routeOf(state.log, world.params);
    expect(marksOf(route.steps)).toEqual([
      { kind: 'knot', room: 1201, place: { floor: 12, door: 1 }, start: 1, end: 6, ending: 'paused', resumed: false },
      { kind: 'knot', room: 1203, place: { floor: 12, door: 2 }, start: 7, end: 22, ending: 'done', resumed: false },
      { kind: 'knot', room: 1201, place: { floor: 12, door: 1 }, start: 37, end: 47, ending: 'done', resumed: true },
    ]);
    const drawing = routeDrawing(route, floorGeometry(world.params), 'you');
    expect(drawing.knots.map((knot) => [knot.room, knot.order, knot.ending, knot.resumed])).toEqual([
      [1203, 1, 'done', false],
      [1201, 2, 'done', true],
    ]);
    const html = mapOf(state.log, world.params);
    expect(knotsIn(html)).toEqual([
      { side: 'you', unfinished: false, room: 1203, title: text.knotTitle(text.you, 1203, '08:37', '08:52'), order: 1 },
      { side: 'you', unfinished: false, room: 1201, title: '你 09:07 回来接着打扫 1201，09:17 做完', order: 2 },
    ]);
    // 一间房只有一个记号；图例没有"到下班也没做完"。
    expect(legendIn(html).map(([mark]) => mark)).not.toContain('unfinished');
  });

  it('回来接着做又做到 17:00 停下：只在最后一次开门的地方画虚线圈，提示文字写回来接着、到下班也没做完；图例不写 17:00', () => {
    const { world, state } = resumedCutGame();
    const route = routeOf(state.log, world.params);
    expect(marksOf(route.steps)).toEqual([
      { kind: 'knot', room: 1201, place: { floor: 12, door: 1 }, start: 461, end: 466, ending: 'paused', resumed: false },
      { kind: 'knot', room: 1201, place: { floor: 12, door: 1 }, start: 496, end: HARD_STOP, ending: 'unfinished', resumed: true },
    ]);
    const html = mapOf(state.log, world.params);
    expect(knotsIn(html)).toEqual([
      { side: 'you', unfinished: true, room: 1201, title: '你 16:46 回来接着打扫 1201，17:00 停下，到下班也没做完', order: null },
    ]);
    expect(legendIn(html)).toEqual([
      ['line-you', text.line(text.you)],
      ['unfinished', '到下班也没做完'],
      ['wait', text.wait],
    ]);
    expect(legendIn(html).map(([, words]) => words).join('')).not.toContain('17:00');
  });

  it('客人回来以后再也没回去：虚线圈，提示文字写开始打扫、几点停下；结算里它算没做完', () => {
    const { world, state } = abandonedGame();
    const html = mapOf(state.log, world.params);
    expect(knotsIn(html)).toEqual([
      { side: 'you', unfinished: true, room: 1201, title: '你 08:31 开始打扫 1201，08:36 停下，到下班也没做完', order: null },
    ]);
    expect(legendIn(html).map(([mark]) => mark)).toEqual(['line-you', 'unfinished', 'wait']);
    const settlement = asScored(settle(world, state));
    expect(settlement.you.penaltyRooms.unfinished).toEqual([1201]);
  });

  it('没回去做完的那一间不占号：后来做完的从 1 数起', () => {
    // resumedGame 的头两步：1201 做到一半停下，1203 做完。只看这两步，1201 就是没再回去。
    const { world, state } = resumedGame();
    const drawing = routeDrawing(routeOf(state.log.slice(0, 2), world.params), floorGeometry(world.params), 'you');
    expect(drawing.knots.map((knot) => [knot.room, knot.order, knot.ending])).toEqual([
      [1201, null, 'unfinished'],
      [1203, 1, 'done'],
    ]);
  });
});

describe('轨迹：加送毛巾、报修、催房和回应不加记号', () => {
  it('一间房碰上四种事件：路线里只有走动和一个结（做完的时刻不算报修），图上没有叉；结的时刻按加送毛巾挪过', () => {
    const { world, state } = quietEventsGame();
    const route = routeOf(state.log, world.params);
    expect(route.steps.map((step) => step.kind)).toEqual(['walk', 'knot', 'walk']);
    expect(marksOf(route.steps)).toEqual([
      { kind: 'knot', room: 1201, place: { floor: 12, door: 1 }, start: 155, end: 185, ending: 'done', resumed: false },
    ]);
    expect(progress(state, 1201).doneAt).toBe(185);
    const html = mapOf(state.log, world.params);
    expect(crossesIn(html)).toEqual([]);
    expect(knotsIn(html).map((knot) => knot.title)).toEqual([text.knotTitle(text.you, 1201, '11:05', '11:35')]);
    expect(legendIn(html).map(([mark]) => mark)).toEqual(['line-you', 'knot', 'wait']);
  });
});

describe('轨迹：判负的班次画到开门那一刻，章只在画了你的线时盖', () => {
  it('判负：路线的终点是那间房的门位，不回服务间；最后一个点是门位上你的车道', () => {
    const { world, state } = impostorGame(true);
    const route = routeOf(state.log, world.params);
    const door = { floor: 12, door: 1 };
    expect(route.end).toEqual(door);
    expect(route.steps).toEqual([
      { kind: 'walk', from: STANDARD.layout.servicePoint, to: door, start: 30, end: 31 },
      { kind: 'knot', room: 1201, place: door, start: 31, end: 46, ending: 'done', resumed: false },
    ]);
    const geometry = floorGeometry(world.params);
    expect(routeDrawing(route, geometry, 'you').points.at(-1)).toEqual(lanePoint(geometry, door, 'you'));
  });

  it('章：判负、违规各一种字；只看对手时不盖，两条都看、只看你时盖；没有章时不画', () => {
    const { world, state } = impostorGame(true);
    const settlement = settle(world, state);
    const logs = { you: state.log, rival: settlement.oracle.log };
    const mapWith = (stamp: RouteStamp | null, shown: RouteShown): string =>
      renderToStaticMarkup(<RouteMap logs={logs} params={world.params} shown={shown} rival="oracle" stamp={stamp} />);
    expect(stampIn(mapWith('failed', 'both'))).toBe('<p class="rm-stamp is-failed" data-stamp="failed">判负</p>');
    expect(stampIn(mapWith('violation', 'you'))).toBe('<p class="rm-stamp is-violation" data-stamp="violation">违规</p>');
    expect(stampIn(mapWith('failed', 'rival'))).toBeNull();
    expect(stampIn(mapWith(null, 'both'))).toBeNull();
    // 章在图的上面，不在 SVG 里。
    const html = mapWith('failed', 'both');
    expect(html.indexOf('rm-stamp')).toBeLessThan(html.indexOf('<svg'));
  });

  it('stampOf：判负的班次盖判负，违规的班次盖违规，都不是不盖', () => {
    expect(stampOf(settle(impostorGame(true).world, impostorGame(true).state))).toBe('failed');
    const violation = lostGame(true);
    expect(stampOf(settle(violation.world, violation.state))).toBe('violation');
    const clean = lostGame(false);
    expect(stampOf(settle(clean.world, clean.state))).toBeNull();
  });
});

describe('结算：判负的班次', () => {
  const failed = impostorGame(true);
  const { params } = failed.world;
  const settlement = asFailed(settle(failed.world, failed.state));
  const scored = impostorGame(false);
  const scoredSettlement = asScored(settle(scored.world, scored.state));
  const html = pageHtml(settlement, params);
  const FAILED_STAMP = '<p class="rm-stamp is-failed" data-stamp="failed">判负</p>';

  it('settle 不抛错：判负的那一刻和房间，你那一边只有日志和步行；三个幽灵照常，和同一个世界上有成绩的结算一样', () => {
    expect(settlement.failure).toEqual({ at: 46, room: 1201 });
    expect(settlement.you).toEqual({ walkedMinutes: 1, log: failed.state.log });
    expect(settlement.you.log).not.toBe(failed.state.log);
    for (const side of ['veteran', 'novice', 'oracle'] as const) {
      expect(settlement[side], side).toEqual(scoredSettlement[side]);
      expect(settlement[side].score, side).toMatchObject({ failed: false, violation: false });
    }
    expect(Object.keys(settlement).sort()).toEqual(['failure', 'kind', 'novice', 'oracle', 'veteran', 'you']);
    // 罚时的行只看三个幽灵。
    expect(penaltyRows(settlement)).toEqual(
      PENALTY_KINDS.filter((kind) =>
        [settlement.veteran, settlement.novice, settlement.oracle].some((card) => card.penaltyRooms[kind].length > 0),
      ),
    );
    // score 抛错，所以不能给你算成绩。
    expect(errorOf(() => score(failed.world, failed.state))).toMatch(/判负/);
  });

  it('事后看抛错（App 不调它）；settlementProps 不抛错，hindsightProps 抛错', () => {
    const message = '事后看：判负的班次没有成绩，也就没有事后看';
    expect(errorOf(() => hindsight(failed.world, failed.state))).toBe(message);
    expect(errorOf(() => hindsightSegments(failed.world, failed.state))).toBe(message);
    const model: ShiftModel = { ...failed, before: null, selected: null, page: 'settlement', picking: false };
    expect(settlementProps(model)).toEqual({ settlement, params });
    expect(errorOf(() => hindsightProps(model))).toBe(message);
  });

  it('结论：章上写判负、旁边写不算赶上，没有几点下班；下面一句写几点在哪间房帮人开了门，再一句三个对手照常的等效下班时间', () => {
    const lines = [
      failureText(settlement.failure, zhUi),
      text.failedHeadline(
        toClock(settlement.veteran.score.equivalentFinish),
        toClock(settlement.novice.score.equivalentFinish),
        toClock(settlement.oracle.score.equivalentFinish),
      ),
    ];
    expect(blockIn(html, 'st-result')).toBe(
      `<section class="st-result is-failed"><h2 tabindex="-1"><span class="st-stamp">判负</span><span class="st-stamp-note">${zhUi.bus.failedNote}</span></h2>${lines.map((line) => `<p>${line}</p>`).join('')}</section>`,
    );
    expect(lines[0]).toBe('09:16 在 1201 做完出门时，帮自称客人的人开了门。班次就此结束，没有成绩。');
  });

  it('没有成绩就没得比：没有回放、和上一局比、事后看；给了上一局也不比，只多一个对手', () => {
    const last = cardOf(scored.world, scored.state);
    for (const page of [html, pageHtml(settlement, params, { last })]) {
      for (const absent of ['race-head', 'race-controls', 'race-say', 'st-compare', 'st-hindsight']) {
        expect(blocksIn(page, absent), absent).toEqual([]);
      }
      expect(page).toContain('<div class="st-top"><div class="st-side">');
      // 怎么算、三个对手是谁还在。
      expect(wordsIn(blockIn(page, 'st-rivals'))).toContain(text.oracleAbout);
      expect(blocksIn(page, 'st-note').map(wordsIn)).toEqual([text.formula]);
    }
    expect(switchIn(html, 'data-rival').map(([rival, pressed]) => [rival, pressed])).toEqual([
      ['veteran', true],
      ['novice', false],
      ['oracle', false],
    ]);
    expect(switchIn(pageHtml(settlement, params, { last }), 'data-rival').map(([rival, pressed]) => [rival, pressed])).toEqual([
      ['last', true],
      ['veteran', false],
      ['novice', false],
      ['oracle', false],
    ]);
  });

  it('成绩表：你那一列的还完车和等效下班时间写判负，罚时写不计，步行照写；三个对手照常', () => {
    expect(rawCellOf(html, 'returned', 'you')).toBe('<span class="st-failed-cell">判负</span>');
    expect(rawCellOf(html, 'equivalentFinish', 'you')).toBe('<span class="st-failed-cell">判负</span>');
    const rows = penaltyRows(settlement);
    for (const row of rows.length === 0 ? ['penalties'] : rows) expect(cellOf(html, row, 'you'), row).toBe(text.noScore);
    expect(cellOf(html, 'walked', 'you')).toBe(text.minutes(1));
    for (const side of ['veteran', 'novice', 'oracle'] as const) {
      const { score: own } = settlement[side];
      expect(cellOf(html, 'returned', side), side).toBe(toClock(own.finishMinute));
      expect(cellOf(html, 'equivalentFinish', side), side).toBe(toClock(own.equivalentFinish));
      expect(cellOf(html, 'walked', side), side).toBe(text.minutes(own.walkedMinutes));
    }
  });

  it('有幽灵罚过的一类时，你那一格也写不计，不写没有', () => {
    const novice = {
      ...settlement.novice,
      penaltyRooms: { ...settlement.novice.penaltyRooms, unfinished: [1203] },
      score: { ...settlement.novice.score, penalties: { ...settlement.novice.score.penalties, unfinished: 45 } },
    };
    const page = pageHtml({ ...settlement, novice }, params);
    expect(cellOf(page, 'unfinished', 'you')).toBe(text.noScore);
    expect(cellOf(page, 'unfinished', 'veteran')).toBe(text.noPenalty);
    expect(cellOf(page, 'unfinished', 'novice')).toBe(`${text.penalty(45)}1203`);
  });

  it('左边只有轨迹图：标题、和谁比、图（画到判负的那一刻，盖判负的章）、看哪几条线；换对手、换看哪几条线照样能用', () => {
    const drawn = (rival: 'veteran' | 'novice', shown: RouteShown): string =>
      renderToStaticMarkup(
        <RouteMap logs={{ you: settlement.you.log, rival: settlement[rival].log }} params={params} shown={shown} rival={rival} stamp="failed" />,
      );
    const stage = blockIn(html, 'st-stage');
    expect(stage.startsWith(`<section class="st-stage"><div class="race-top"><h2>${text.routeTitle}</h2><div class="st-rival"`)).toBe(true);
    expect(blockIn(stage, 'route-map')).toBe(drawn('veteran', 'both'));
    expect(stampIn(stage)).toBe(FAILED_STAMP);
    expect(stage.indexOf('class="route-map"')).toBeLessThan(stage.indexOf('class="st-shown"'));

    const props = pageProps(settlement, params);
    const picked = afterClicks(props, [pickFailed('novice')]);
    expect(blockIn(picked, 'route-map')).toBe(drawn('novice', 'both'));
    expect(switchIn(picked, 'data-shown').at(-1)).toEqual(['rival', false, text.shownRival(text.novice)]);
    const rivalOnly = afterClicks(props, [pickFailed('novice'), showFailed('rival')]);
    expect(blockIn(rivalOnly, 'route-map')).toBe(drawn('novice', 'rival'));
    // 只看对手时图上没有你的线，也就没有章；结论里的章还在。
    expect(stampIn(rivalOnly)).toBeNull();
    expect(blocksIn(rivalOnly, 'st-stamp')).toHaveLength(1);
  });

  it('刚下班也不先放：直接给结论，和从主界面回来看结算一样；考勤卡打上判负的一格，你的记录写第一次算判负', () => {
    const { outcome } = playedOutcome(settlement, params);
    expect(outcome.card.punches).toEqual([{ line: LINE, stamp: 'failed', finish: null }]);
    const page = pageHtml(settlement, params, { record: outcome, next: 470, fresh: true });
    expect(page).toBe(pageHtml(settlement, params, { record: outcome, next: 470 }));
    expect(blockIn(page, 'st-card')).toBe(
      renderToStaticMarkup(<CardBlock card={outcome.card} punched waiting={false} next={470} params={params} />),
    );
    expect(paragraphsIn(blockIn(page, 'st-record'))[0]).toBe(zhUi.records.firstFailed);
    expect(blocksIn(page, 'st-actions')).toHaveLength(1);
  });

  it('App 在渲染时算结算数据：判负的班次画得出来，是判负的结算页，没有事后看那一块', () => {
    const model: ShiftModel = { ...failed, before: null, selected: null, page: 'settlement', picking: false };
    const page = renderToStaticMarkup(<AppView model={model} dispatch={ignore} />);
    expect(page).toContain('<section class="st-result is-failed">');
    expect(page).not.toContain('st-hindsight');
  });
});

describe('结算：违规的班次照常计分，结论里写违规在哪儿、省了几分钟', () => {
  it('不管失物：违规一次，时刻是回应的那一刻，省的是登记的分钟数；成绩照常比，不计星，记了违规', () => {
    const { world, state } = lostGame(true);
    const settlement = asScored(settle(world, state));
    expect(settlement.violations).toEqual([{ at: 33, room: 1201, event: 'lostProperty', saved: EV.lostProperty.minutes }]);
    expect(settlement.you.score.violation).toBe(true);
    expect(settlement.you.score).toEqual(score(world, state));
    const finish = settlement.you.score.equivalentFinish;
    expect(settlement.regret).toBe(finish - settlement.oracle.score.equivalentFinish);
    expect(settlement.veteranLead).toBe(settlement.veteran.score.equivalentFinish - finish);
    expect(settlement.lead).toBe(settlement.novice.score.equivalentFinish - finish);
    expect(settlement.stars).toBeNull();
    // 没违规的同一班照样有星。
    const clean = lostGame(false);
    expect(asScored(settle(clean.world, clean.state)).stars).not.toBeNull();
  });

  it('结论：几点下班照写，章上写违规、旁边写不算赶上，早到的也不写早几班；下面多一句违规在哪儿，星级换成不计星', () => {
    const { world, state } = lostGame(true);
    const settlement = asScored(settle(world, state));
    const html = pageHtml(settlement, world.params);
    const note = violationsText(settlement.violations, zhUi);
    expect(note).toBe('这一班记了违规：09:03 在 1201 没登记失物，省了 3 分钟。');
    expect(settlement.you.score.equivalentFinish).toBeLessThan(LINE);
    const bus = busResult(settlement, LINE, world.params);
    const lines = [busText(bus, zhUi), note ?? '', text.noStars, accountsText(settlement, zhUi)];
    expect(blockIn(html, 'st-result')).toBe(
      `<section class="st-result is-violation"><h2 tabindex="-1"><span class="st-finish">${toClock(settlement.you.score.equivalentFinish)}</span><span class="st-stamp">违规</span><span class="st-stamp-note">${zhUi.bus.violationNote}</span></h2>${lines.map((line) => `<p>${line}</p>`).join('')}</section>`,
    );
    expect(stampIn(html)).toBe('<p class="rm-stamp is-violation" data-stamp="violation">违规</p>');
  });

  it('又罚时又违规：先写罚了几分钟，再写违规', () => {
    const { world, state } = lostGame(true);
    const settlement = asScored(settle(world, state));
    const you = { ...settlement.you, score: { ...settlement.you.score, equivalentFinish: settlement.you.score.finishMinute + 45 } };
    const lines = paragraphsIn(blockIn(pageHtml({ ...settlement, you }, world.params), 'st-result'));
    expect(lines.slice(1, 3)).toEqual([penalisedText(you, zhUi), violationsText(settlement.violations, zhUi)]);
  });

  it('刚下班放的时候不提前说违规：还没还完车的每一分钟都找不到，还完车盖违规的章；跳到结尾才写', () => {
    const { world, state } = lostGame(true);
    const settlement = asScored(settle(world, state));
    const { outcome } = playedOutcome(settlement, world.params);
    const props = pageProps(settlement, world.params, { record: outcome, fresh: true });
    const back = settlement.you.score.finishMinute;
    const hidden = ['违规', zhUi.bus.violationNote, text.noStars, 'violation', '失物', toClock(settlement.you.score.equivalentFinish)];
    for (let minute = 0; minute < back; minute++) {
      const html = afterClicks(props, [scrub(minute)]);
      for (const words of hidden) expect(html, `${toClock(minute)}：${words}`).not.toContain(words);
    }
    expect(wordsIn(blockIn(afterClicks(props, [scrub(back)]), 'race-stamp'))).toBe(`${toClock(settlement.you.score.equivalentFinish)}违规`);
    const told = afterClicks(props, [skip]);
    for (const words of hidden) expect(told, words).toContain(words);
    expect(told).toBe(renderToStaticMarkup(<SettlementScreen {...props} fresh={false} />));
  });

  it('贵重失物不管：省的是登记加报失的分钟数', () => {
    const { world, state } = lostGame(true, true);
    expect(asScored(settle(world, state)).violations).toEqual([
      { at: 33, room: 1201, event: 'lostProperty', saved: EV.lostProperty.valuableMinutes },
    ]);
  });

  it('两次违规：按时刻列，一句里用分号隔开', () => {
    const { world, state } = twoLostGame();
    const settlement = asScored(settle(world, state));
    expect(settlement.violations.map((violation) => [violation.at, violation.room])).toEqual([
      [33, 1201],
      [64, 1203],
    ]);
    expect(violationsText(settlement.violations, zhUi)).toBe(
      '这一班记了违规：09:03 在 1201 没登记失物，省了 3 分钟；09:34 在 1203 没登记失物，省了 3 分钟。',
    );
  });

  it('同一步弹出两件：按弹出的先后，回应一次对上一件', () => {
    const { world, state } = bothPromptsGame();
    expect(asScored(settle(world, state)).violations).toEqual([
      { at: 33, room: 1201, event: 'lostProperty', saved: EV.lostProperty.minutes },
    ]);
  });

  it('日志里的回应对不上弹出的事件时抛错：不是排在最前面的那一件，或者那一件没有这个选项，或者没弹出过事件', () => {
    const { world, state } = bothPromptsGame();
    const index = state.log.findIndex((entry) => entry.outcome.type === 'responded');
    expect(index).toBe(2);
    const changed = (change: (entry: LogEntry) => LogEntry, which: number): State => ({
      ...state,
      log: state.log.map((entry, position) => (position === which ? change(entry) : entry)),
    });
    const answered = (event: EventKey, option: string): State =>
      changed((entry) => ({ ...entry, outcome: { type: 'responded', event, option } }), index);
    const message = '结算：第 2 条日志的回应和弹出的事件对不上';
    // 原来的那一份不抛错，写坏一处就抛错。
    expect(settle(world, answered('lostProperty:1201', 'ignore')).kind).toBe('scored');
    expect(errorOf(() => settle(world, answered('impostor', 'ignore')))).toBe(message);
    expect(errorOf(() => settle(world, answered('lostProperty:1201', 'refuse')))).toBe(message);
    expect(errorOf(() => settle(world, changed((entry) => ({ ...entry, events: [] }), 1)))).toBe(message);
  });

  it('按规矩登记、请对方用自己的房卡：没有违规，不写那一句，照常计星，不盖章', () => {
    for (const { world, state } of [lostGame(false), impostorGame(false)]) {
      const settlement = asScored(settle(world, state));
      expect(settlement.violations).toEqual([]);
      const html = pageHtml(settlement, world.params);
      expect(html).not.toContain('违规');
      expect(blockIn(html, 'st-result').startsWith('<section class="st-result is-caught">')).toBe(true);
      expect(stampIn(html)).toBeNull();
    }
  });
});

describe('事后看：事件的说法', () => {
  it('choiceIn：选的是哪一种；没有这个选项时抛错，不当成按规矩的', () => {
    const prompt: PromptFact = {
      event: 'impostor',
      room: 1201,
      valuable: false,
      choices: [
        { option: 'refuse', choice: 'proper' },
        { option: 'open', choice: 'fails' },
      ],
    };
    expect(choiceIn(prompt, 'refuse')).toBe('proper');
    expect(choiceIn(prompt, 'open')).toBe('fails');
    expect(errorOf(() => choiceIn(prompt, 'register'))).toBe('结算：回应里没有选项 register');
  });

  it('回应失物（违规）：那一段记着事件和选项是哪一种，写"不管 1201 的失物"；全知的打算是装袋登记，再去做 1203', () => {
    const { world, state } = lostGame(true);
    const segments = hindsightSegments(world, state);
    const [respond] = segmentsOf(segments, 'respond');
    if (respond === undefined) throw new Error('事后看里没有回应的那一段');
    expect(respond.prompt).toEqual({
      event: 'lostProperty',
      room: 1201,
      valuable: false,
      choices: [
        { option: 'register', choice: 'proper' },
        { option: 'ignore', choice: 'violation' },
      ],
    });
    expect(respond.outcome).toEqual({ type: 'responded', event: 'lostProperty:1201', option: 'ignore' });
    expect(respond.advice).toEqual({ action: { type: 'respond', option: 'register' }, at: 33, next: 1203 });
    expect(didText(respond, world.params, zhUi)).toBe('不管 1201 的失物');
    expect(adviceText(respond, zhUi)).toBe('全知那时会装袋登记，再去做 1203');
    // 别的段没有待回应的事件。
    expect(segments.filter((segment) => segment.prompt !== null)).toEqual([respond]);
    const settlement = asScored(settle(world, state));
    expect(totalLoss(segments)).toBe(Math.max(0, settlement.regret));
  });

  it('贵重失物按规矩登记：写装袋登记、再打给主管报失物；全知的打算一样', () => {
    const { world, state } = lostGame(false, true);
    const [respond] = segmentsOf(hindsightSegments(world, state), 'respond');
    if (respond === undefined) throw new Error('事后看里没有回应的那一段');
    expect(didText(respond, world.params, zhUi)).toBe('装袋登记 1201 的贵重失物，再打给主管报失物');
    expect(adviceText(respond, zhUi)).toBe('全知那时会装袋登记、打给主管报失物，再去做 1203');
  });

  it('请自称客人的人用自己的房卡开门：那一段和全知的打算都写怎么做', () => {
    const { world, state } = impostorGame(false);
    const segments = hindsightSegments(world, state);
    const [respond] = segmentsOf(segments, 'respond');
    if (respond === undefined) throw new Error('事后看里没有回应的那一段');
    expect(respond.prompt).toEqual({
      event: 'impostor',
      room: 1201,
      valuable: false,
      choices: [
        { option: 'refuse', choice: 'proper' },
        { option: 'open', choice: 'fails' },
      ],
    });
    expect(didText(respond, world.params, zhUi)).toBe('做完 1201 出门时，请自称客人的人用自己的房卡开门');
    expect(adviceText(respond, zhUi)).toBe('全知那时会请对方用自己的房卡开门，再去做 1203');
    expect(totalLoss(segments)).toBe(Math.max(0, asScored(settle(world, state)).regret));
  });

  it('客人回来的那一段写客人回来了，不说"到 17:00 没做完"；后来做到 17:00 停下的那一段才说', () => {
    const { world, state } = resumedCutGame();
    const segments = hindsightSegments(world, state);
    const services = segmentsOf(segments, 'service');
    expect(services.map((segment) => segment.outcome)).toEqual([
      { type: 'interrupted', room: 1201, workDone: 5, reason: 'guestReturns' },
      { type: 'interrupted', room: 1201, workDone: 19, reason: 'hardStop' },
    ]);
    const [back, cut] = services.map((segment) => didText(segment, world.params, zhUi));
    expect(back).toBe('做 1201 做到一半，客人回来了');
    expect(back).not.toContain('17:00');
    expect(cut).toBe('去做 1201，到 17:00 没做完');
    expect(totalLoss(segments)).toBe(Math.max(0, asScored(settle(world, state)).regret));
  });

  it('来不及敲门：写原因；它不是单列的白跑（不是碰运气），按亏的分钟数和别的段一起挑', () => {
    const { world, state } = tooLateGame();
    const segments = hindsightSegments(world, state);
    const [late] = segmentsOf(segments, 'service');
    if (late === undefined) throw new Error('事后看里没有去 1207 的那一段');
    expect(didText(late, world.params, zhUi)).toBe('去 1207，来不及在 17:00 前敲门');
    expect(hindsight(world, state).refusals).toEqual([]);
  });

  it('听到淋浴声单列在白跑里（原因是淋浴声），那一句换成白跑；事后看那一块画出来', () => {
    const { world, state } = showerGame();
    const found = hindsight(world, state);
    expect(found.refusals.map((refusal) => [refusal.at, refusal.room, refusal.cause])).toEqual([[0, 1201, 'showerNoise']]);
    const [refusal] = found.refusals;
    if (refusal === undefined) throw new Error('没有单列的白跑');
    const sentence = refusalsText(found.refusals, zhUi);
    expect(sentence).toBe(
      `白跑是碰运气（全知事先知道客人在不在、在不在洗澡）：${text.showerTrip('08:30', 1201, refusal.loss)}。`,
    );
    const html = renderToStaticMarkup(
      <HindsightBlock hindsight={found} mess={asScored(settle(world, state)).mess} params={world.params} />,
    );
    expect(html).toContain(`<p class="st-hs-refusals">${sentence ?? ''}</p>`);
  });

  it('全知是谁的那一句提到这一班会发生的事件', () => {
    expect(text.oracleAbout).toContain('事件');
  });
});

describe('本机成绩、考勤卡、首页和复制挑战：判负和违规', () => {
  const failed = settle(impostorGame(true).world, impostorGame(true).state);
  const violation = asScored(settle(lostGame(true).world, lostGame(true).state));
  const clean = asScored(settle(lostGame(false).world, lostGame(false).state));
  const key: RecordKey = { seed: 'events', tier: 'standard', version: '1.0000abcd' };
  const href = 'https://example.test/housekeeping-rush/?seed=events&tier=standard';
  /** 玩完要记下的，和 App 一样从结算数据拼；要赶 16:00 的车，没有留言卡。 */
  const finishedOf = (settlement: Settlement): FinishedPlay => ({
    result: playResultOf(settlement),
    punch: punchOf(busResult(settlement, LINE, STANDARD)),
    moves: writeMoves(settlement.you.log),
    notes: [],
  });

  it('playResultOf：判负的只记判负，违规的照常记成绩、标上违规', () => {
    expect(playResultOf(failed)).toEqual({ kind: 'failed' });
    expect(playResultOf(violation)).toEqual({
      kind: 'scored',
      finish: violation.you.score.equivalentFinish,
      lead: violation.lead,
      regret: violation.regret,
      violation: true,
    });
    expect(playResultOf(clean)).toMatchObject({ kind: 'scored', violation: false });
  });

  it('打在考勤卡上的一格：判负的没有下班时间，违规的照写几点下班，都不算赶上', () => {
    expect(finishedOf(failed).punch).toEqual({ line: LINE, stamp: 'failed', finish: null });
    expect(finishedOf(violation).punch).toEqual({ line: LINE, stamp: 'violation', finish: violation.you.score.equivalentFinish });
    expect(finishedOf(clean).punch).toEqual({ line: LINE, stamp: 'caught', finish: clean.you.score.equivalentFinish });
  });

  it('先判负、再违规、再干净地玩完：第几次、算数的第一次、最好的一次、考勤卡和结算页、首页的几句一路对得上，存下的是格式 3', () => {
    const store = memoryStore();
    const first = recordPlay(store, key, finishedOf(failed), STANDARD);
    // 第一次玩完打了卡，是判负的那一格；以后两次是练习，卡不变。
    const card = { punches: [finishedOf(failed).punch] };
    expect(first.outcome).toMatchObject({
      play: 1,
      result: { kind: 'failed' },
      first: { kind: 'failed' },
      previousBest: null,
      stale: false,
      card,
      previousMoves: null,
      note: null,
      saved: true,
    });
    expect(recordLines(first.outcome, zhUi)).toEqual([zhUi.records.firstFailed]);
    expect(homeRecordText(readHome(store, key) ?? { kind: 'stale' }, zhUi)).toBe('你玩过这一班，判负了；再玩算练习。');

    const second = recordPlay(store, key, finishedOf(violation), STANDARD);
    expect(second.outcome).toMatchObject({
      play: 2,
      first: { kind: 'failed' },
      previousBest: null,
      card,
      previousMoves: finishedOf(failed).moves,
    });
    expect(recordLines(second.outcome, zhUi)).toEqual([
      '这是你第 2 次玩完这一班，算练习；算数的是第一次，判负了。',
      '这一次记了违规，不算最好的一次。',
    ]);
    // 违规的不算最好的一次：还没有最好的一次。
    expect(readHome(store, key)).toEqual({ kind: 'shift', plays: 2, first: { kind: 'failed' }, best: null });
    expect(homeRecordText(readHome(store, key) ?? { kind: 'stale' }, zhUi)).toBe(
      '你玩过这一班 2 次：第一次判负了，还没有一次没违规也没判负；再玩算练习。',
    );

    const third = recordPlay(store, key, finishedOf(clean), STANDARD);
    expect(third.outcome).toMatchObject({ play: 3, previousBest: null, card, previousMoves: finishedOf(violation).moves });
    expect(third.outcome.card.punches).toHaveLength(1);
    expect(recordLines(third.outcome, zhUi)).toEqual([
      '这是你第 3 次玩完这一班，算练习；算数的是第一次，判负了。',
      zhUi.records.firstBest,
    ]);
    const cleanFinish = clean.you.score.equivalentFinish;
    expect(readHome(store, key)).toEqual({
      kind: 'shift',
      plays: 3,
      first: { kind: 'failed' },
      best: { finish: cleanFinish, lead: clean.lead, regret: clean.regret, play: 3 },
    });
    expect(homeRecordText(readHome(store, key) ?? { kind: 'stale' }, zhUi)).toBe(
      `你玩过这一班 3 次：第一次判负了，最好的一次 ${toClock(cleanFinish)}；再玩算练习。`,
    );

    // 存下的是格式 3，读回来就是这一本。
    const raw = store.items.get(RECORDS_KEY) ?? '';
    expect(JSON.parse(raw)).toMatchObject({ format: RECORDS_FORMAT });
    expect(RECORDS_FORMAT).toBe(3);
    expect(parseBook(raw)?.shifts[0]).toMatchObject({
      plays: 3,
      first: { kind: 'failed' },
      last: playResultOf(clean),
      line: LINE,
      moves: finishedOf(clean).moves,
    });

    // 别的班的首页：上次玩完的是这一班的最近一次。
    const other: RecordKey = { ...key, seed: 'other' };
    expect(readHome(store, other)).toEqual({ kind: 'last', tier: 'standard', last: playResultOf(clean) });
  });

  it('复制挑战：判负的只写判负了，不写成绩；违规的写违规了、不计星，成绩照写', () => {
    const facts = (settlement: Settlement, played: number) => ({
      tier: 'standard' as const,
      settlement,
      bus: busResult(settlement, LINE, STANDARD),
      play: played,
    });
    expect(challengeText(facts(failed, 1), href, zhUi)).toBe(`客房冲刺，标准档：我赶 16:00 的车，判负了。同一班，你来试试：${href}`);
    const broken = challengeText(facts(violation, 2), href, zhUi);
    expect(broken).toContain(
      `我第 2 次玩这一班（练习），赶 16:00 的车，违规了，不算赶上。等效下班时间 ${toClock(violation.you.score.equivalentFinish)}，违规，不计星，`,
    );
    expect(broken.endsWith(href)).toBe(true);
  });
});
