/**
 * 结算页（src/ui/SettlementScreen.tsx）、事后看那一块（src/ui/HindsightBlock.tsx）和轨迹图（src/ui/RouteMap.tsx）的渲染测试：
 * 在 Node 里用 react-dom/server 渲染成 HTML 字符串。局面用 tests/helpers/settlement.ts 的，经 settle 得到结算数据，结算页的属性照
 * App 的样子拼（tests/helpers/settlementPage.tsx 的 pageProps），事后看经 hindsight 算，或者直接写一份。预期的文字从 zh/ui.ts 的表和
 * format.ts 取（句子的每种写法在 tests/ui-format.test.ts），成绩从 score 和 settle 算，坐标从 route.ts 的 routeOf、routeDrawing 和
 * floorGeometry 算，不写死。不套 LanguageProvider（中文）；用测试语言画的在 tests/ui-language.test.tsx。左边那张纸放着、拖着的样子在
 * tests/ui-race-render.test.tsx，考勤卡、留言卡自己的样子在 tests/ui-cards-render.test.tsx，判负和违规的结算页在
 * tests/ui-settlement-events.test.tsx。
 *
 * 1. 结论：页头；几点下班、盖的章和旁边的小字（踩着点、早不到一班、早一班、晚一分钟），那一块的类名跟着章；下面依次是赶哪班车、
 *    罚时（没罚就没有）、星级（下一颗，三星没有）、两本账。
 * 2. 结论旁边和下面的几块画没画、放在哪儿、收到的是什么：考勤卡（练习不打卡、下一班要赶的车）、留言卡、按钮（再来一班写不写赶哪班
 *    车）、和上一局比（没有上一局就整块不画，对手里也没有它）、你的记录；整页的先后。
 * 3. 成绩表的列（colgroup：行头一列，你、老手、新手、全知四列）、行和格子（还完车和等效下班时间分开写，每一格是那一边的成绩单，
 *    强制下班的说明挂在那一边，罚时的格子带房号，一类都没罚过时只有一行罚时）、表下的说明（怎么算；没做完的按真相算；你收工时还
 *    挂着请勿打扰的房间不算没做完，只按你的 hungAtQuit 写，空的不写）、三个对手是谁。
 * 4. 事后看的五种样子：正在算（hindsight 为 null，那一段 aria-busy）；有列出的几步（开头一句、ol、每项两行，和 format.ts 的
 *    momentText、adviceText 一致，按给的顺序）；只有敲门被拒；两样都没有；你比全知早。两样都有时开头、列表、敲门被拒依次
 *    出现。房里多乱的三种写法和界线（2、3、-2、-3），正在算时就有。真的局面（hindsight 算出来的）也各画一遍。
 * 5. 轨迹图：两条线的点就是 routeDrawing 的点；结的编号、提示文字；等待的圆点；到下班也没做完的虚线圈（不写数字）、被拒的
 *    叉（带原因）；图例只列画了的（只有虚线圈时不列"打扫"，图例不写钟点，提示文字的钟点从参数读，ODD_PARAMS 是 16:30）；
 *    对手换成谁都画那一份日志，名字、图例和 aria-label 跟着换，颜色只分你和对手；shown 为 you、rival 时只画那一边；深度冻结的
 *    结算数据照样画得出来。
 * 6. 两个阶段：刚下班先放回放，你还没还完车的每一分钟，整页的字和属性里找不到结果（几点下班、章、星级、两本账、成绩表……都没有，
 *    给了结论的页面上都找得到）；同一个世界里结局差得很远、开头第一步相同的两班，放的开头画出来逐字相同；还完车才盖章，别的还是
 *    不画。跳到结尾就是从主界面回来看结算的样子。
 * 7. 点下去（settlementPage.tsx 的 afterClicks）：跳到结尾、再放一遍（结论不再藏）、拖进度条和看整天、换对手、看哪几条线，点完以后
 *    画出来的样子；按钮和复制的回调就是传进来的那几个。
 * 8. 接线（照源码查）：按时间往前放、减少动态效果时直接跳过、章飞进结论、焦点、进度条那一排不从手指下面跳开，这些在 effect 里，
 *    服务端渲染看不到；动作栏的"看结算"和主界面的游戏名取得焦点也是。自检把几种写错的样子写进源码试过，都会被抓到。
 * 测不到的留给 npm run dev 的手动检查：样式（宽屏两栏、窄屏一列、四列在手机上的宽度、线型和颜色）、真的放一遍、真的取得焦点、
 * 事后看真的在画完以后出现。
 */

import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import actionBarSource from '../src/ui/ActionBar.tsx?raw';
import settlementSource from '../src/ui/SettlementScreen.tsx?raw';
import shiftScreenSource from '../src/ui/ShiftScreen.tsx?raw';
import { zhUi } from '../src/content/zh/ui';
import { initial, observe, toClock, type Action, type LogEntry, type Minute, type Params } from '../src/engine';
import { ActionBar } from '../src/ui/ActionBar';
import { busResult, type BusStamp } from '../src/ui/bus';
import { FIRST_CARD, type Card } from '../src/ui/card';
import { CardBlock } from '../src/ui/CardBlock';
import { compareRuns } from '../src/ui/compare';
import { CopyLink } from '../src/ui/CopyLink';
import { floorGeometry, placePoint } from '../src/ui/floorGeometry';
import {
  accountsText,
  adviceText,
  busText,
  compareLines,
  crossTitle,
  knotTitle,
  messLuckText,
  momentText,
  penalisedText,
  raceText,
  recordLines,
  recordNote,
  refusalsText,
  stampNote,
  starLines,
  versusText,
  waitTitle,
} from '../src/ui/format';
import { NoteBlock } from '../src/ui/NoteBlock';
import type { Note } from '../src/ui/notes';
import { RaceStage } from '../src/ui/RaceStage';
import type { PlayOutcome, PlayResult } from '../src/ui/records';
import { lightAt, raceOf } from '../src/ui/replay';
import { RouteMap, type RouteMapProps } from '../src/ui/RouteMap';
import {
  CROSS_ARM,
  routeDrawing,
  routeOf,
  SIDES,
  waitRadius,
  type Rival,
  type RouteShown,
  type RouteSide,
  type Side,
} from '../src/ui/route';
import {
  hindsight,
  settle,
  type Hindsight,
  type KeyMoment,
  type Refusal,
  type ScoreCard,
  type ScoredSettlement,
  type StarRating,
} from '../src/ui/settlement';
import { SettlementScreen, ShownSwitch, type SettlementScreenProps } from '../src/ui/SettlementScreen';
import { SoundSwitch } from '../src/ui/SoundProvider';
import { ShiftScreen } from '../src/ui/ShiftScreen';
import { act, play, waitUntil, withRush } from './helpers/drive';
import { parseMarkup, selectAll } from './helpers/markup';
import { deepFreeze } from './helpers/play';
import { callInRender, elementsIn, missingWiring, onlyElement, propsOf, withClass } from './helpers/probe';
import { cardOf } from './helpers/race';
import {
  behindGame,
  busyGame,
  cleanGame,
  cutGame,
  dndGame,
  evenGame,
  forcedGame,
  leadGame,
  oddCutGame,
  refusedGame,
  scoredSettle,
  type Game,
} from './helpers/settlement';
import {
  afterClicks,
  again,
  blockIn,
  blocksIn,
  bookWith,
  cellOf,
  crossesIn,
  hindsightIn,
  ignore,
  knotsIn,
  legendIn,
  LINE,
  linesIn,
  momentsIn,
  notesIn,
  orderIn,
  pageHtml,
  pageOf,
  pageProps,
  paragraphsIn,
  pick,
  playedOutcome,
  rawCellOf,
  rowOf,
  rowsIn,
  scrub,
  show,
  skip,
  switchIn,
  waitsIn,
  wordsIn,
} from './helpers/settlementPage';
import { controlledWorld, HAND_PARAMS, stayover } from './helpers/world';

const text = zhUi.settlement;
const STANDARD = HAND_PARAMS.standard;

function render(node: ReactNode): string {
  return renderToStaticMarkup(node);
}

/** 有成绩、没违规的一次（本机成绩，records.ts 的 ScoredPlay）。 */
function scoredPlay(finish: number, lead: number, regret: number): PlayResult {
  return { kind: 'scored', finish, lead, regret, violation: false };
}

/** 几句话各在一个 <p> 里。 */
function paragraphs(lines: readonly string[]): string {
  return lines.map((line) => `<p>${line}</p>`).join('');
}

/** 罚过的那一格应有的 HTML：先写罚多少分钟，房号在自己那一行（.st-pen-rooms）。 */
function penaltyHtml(rooms: readonly number[], minutes: number): string {
  return `${text.penalty(minutes)}<span class="st-pen-rooms">${text.penaltyRooms(rooms)}</span>`;
}

/** 类名含 name 的那个元素的直接子元素，按先后，各写头一个类名。 */
function childrenOf(html: string, name: string): string[] {
  const [element, ...more] = selectAll(parseMarkup(html), `.${name}`);
  if (element === undefined || more.length > 0) throw new Error(`${name} 应当正好一个`);
  return element.children.map((child) => (child.attributes.get('class') ?? child.tag).split(' ')[0] ?? '');
}

/** 一边的线照 routeDrawing 应当是的 points。 */
function expectedPoints(log: readonly LogEntry[], params: Params, side: RouteSide): string {
  return routeDrawing(routeOf(log, params), floorGeometry(params), side)
    .points.map((point) => `${point.x},${point.y}`)
    .join(' ');
}

/** 一边的记号照 routeDrawing 应当是的：结、叉（按先后）和等待的圆点。提示文字的写法在 tests/ui-format.test.ts。 */
function expectedMarks(log: readonly LogEntry[], params: Params, side: RouteSide) {
  const drawing = routeDrawing(routeOf(log, params), floorGeometry(params), side);
  return {
    knots: drawing.knots.map((knot) => ({
      side,
      unfinished: knot.ending === 'unfinished',
      room: knot.room,
      title: knotTitle(knot, side, zhUi),
      order: knot.order,
    })),
    crosses: drawing.crosses.map((cross) => ({ side, room: cross.room, cause: cross.cause, title: crossTitle(cross, side, params, zhUi) })),
    waits: drawing.waits.map((wait) => ({ side, x: wait.center.x, y: wait.center.y, r: wait.radius, title: waitTitle(wait, side, zhUi) })),
  };
}

/** 图上一边的记号；圆点照画的先后，和 routeDrawing 给的可能不一样，按提示文字排好再比。 */
function marksIn(html: string, side: RouteSide) {
  const mine = <T extends { readonly side: string }>(marks: readonly T[]): T[] => marks.filter((mark) => mark.side === side);
  return { knots: mine(knotsIn(html)), crosses: mine(crossesIn(html)), waits: byTitle(mine(waitsIn(html))) };
}

function byTitle<T extends { readonly title: string }>(marks: readonly T[]): T[] {
  return [...marks].sort((a, b) => a.title.localeCompare(b.title));
}

/** 一边的成绩单。 */
function scoredCard(settlement: ScoredSettlement, side: Side): ScoreCard {
  return settlement[side];
}

/** 你和这个对手的日志，交给轨迹图。 */
function logsOf(settlement: ScoredSettlement, rival: Exclude<Side, 'you'>): RouteMapProps['logs'] {
  return { you: settlement.you.log, rival: settlement[rival].log };
}

/** 这个对手的轨迹图。 */
function mapOf(settlement: ScoredSettlement, params: Params, shown: RouteShown, rival: Exclude<Side, 'you'>): string {
  return render(<RouteMap logs={logsOf(settlement, rival)} params={params} shown={shown} rival={rival} stamp={null} />);
}

// ---------------------------------------------------------------------------
// 1. 结论
// ---------------------------------------------------------------------------

describe('结算页：页头和结论', () => {
  const { settlement, params, html } = pageOf(leadGame());

  it('页头：游戏名、难度档、"结算"、声音的开关、回到班次', () => {
    expect(blockIn(html, 'st-header')).toBe(
      `<header class="st-header"><h1>${zhUi.title}</h1><span class="st-tier">${zhUi.tier.standard}</span><span class="st-title">${text.title}</span>${render(<SoundSwitch />)}<button type="button" class="st-back st-button">${text.back}</button></header>`,
    );
  });

  it('结论：几点下班、盖的章、早几班，那一块带章的类名；下面依次是赶哪班车、星级、两本账', () => {
    // leadGame 155 还完车，没有罚时；要赶 450（16:00）的车，早 295 分钟，每 20 分钟一班，是 14 班。
    expect([toClock(155), toClock(LINE), params.bus.every]).toEqual(['11:05', '16:00', 20]);
    const lines = [
      busText(busResult(settlement, LINE, params), zhUi),
      ...starLines(settlement, params, zhUi),
      accountsText(settlement, zhUi),
    ];
    expect(blockIn(html, 'st-result')).toBe(
      `<section class="st-result is-caught"><h2 tabindex="-1"><span class="st-finish">11:05</span><span class="st-stamp">${zhUi.bus.stamp.caught}</span><span class="st-stamp-note">${zhUi.bus.caughtEarly(14)}</span></h2>${paragraphs(lines)}</section>`,
    );
    // 和全知一样早：三星，没有下一颗。
    expect(lines).toHaveLength(3);
  });

  it('章旁边的小字：踩着点、早不到一班（没有小字）、正好早一班、晚一分钟，边界两侧；章和类名跟着换', () => {
    // 你 155 下班，换要赶的车。
    const heading = (line: Minute): string => {
      const block = blockIn(pageHtml(settlement, params, { line }), 'st-result');
      const stamp = (['caught', 'missed'] as const).filter((each) => block.startsWith(`<section class="st-result is-${each}">`));
      const [finish = '', word = '', ...note] = ['st-finish', 'st-stamp', 'st-stamp-note'].flatMap((name) => blocksIn(block, name).map(wordsIn));
      expect([finish, word]).toEqual(['11:05', zhUi.bus.stamp[stamp[0] ?? 'failed']]);
      return [...stamp, ...note].join(' ');
    };
    expect(heading(155)).toBe(`caught ${zhUi.bus.caughtJust}`);
    expect(heading(156)).toBe('caught');
    expect(heading(174)).toBe('caught');
    expect(heading(175)).toBe(`caught ${zhUi.bus.caughtEarly(1)}`);
    expect(heading(154)).toBe(`missed ${zhUi.bus.missedBy(1)}`);
  });

  it('罚过的：赶哪班车下面多一句还完车、罚几分钟、合几点；章上的钟点是合的那个', () => {
    // behindGame 291 还完车，1307 贵宾超时罚 30，合 321；300 的车差 21 分钟。
    const behind = pageOf(behindGame(), { line: 300 });
    expect(behind.settlement.you.score).toMatchObject({ finishMinute: 291, equivalentFinish: 321 });
    const block = blockIn(behind.html, 'st-result');
    expect(block).toContain(
      `is-missed"><h2 tabindex="-1"><span class="st-finish">${toClock(321)}</span><span class="st-stamp">${zhUi.bus.stamp.missed}</span><span class="st-stamp-note">${zhUi.bus.missedBy(21)}</span></h2>`,
    );
    const stars = starLines(behind.settlement, params, zhUi);
    expect(stars).toHaveLength(2);
    expect(paragraphsIn(block)).toEqual([
      busText(busResult(behind.settlement, 300, params), zhUi),
      text.penalised(toClock(291), 30, toClock(321)),
      ...stars,
      accountsText(behind.settlement, zhUi),
    ]);
    // 没罚的没有那一句。
    expect(penalisedText(settlement.you, zhUi)).toBeNull();
  });

  it('星级：几颗、凭什么、下一颗差几分钟，取结算给的 stars', () => {
    const cases: readonly StarRating[] = [
      { stars: 0, next: { stars: 1, minutes: 6 } },
      { stars: 1, next: { stars: 3, minutes: 25 } },
      { stars: 2, next: { stars: 3, minutes: 1 } },
      { stars: 3, next: null },
    ];
    for (const stars of cases) {
      const changed = { ...settlement, stars };
      const lines = starLines(changed, params, zhUi);
      expect(lines).toHaveLength(stars.next === null ? 1 : 2);
      expect(lines[0]).toContain(text.stars[stars.stars]);
      expect(paragraphsIn(blockIn(pageHtml(changed, params), 'st-result')).slice(1, -1), `${stars.stars} 星`).toEqual(lines);
    }
  });

  it('两本账是最后一句：离全知还差几分钟、一样、比全知还早几分钟（1、0、-1 两侧），后面是不知情的代价和跟老手比', () => {
    const last = (changed: Partial<ScoredSettlement>): string => {
      const whole = { ...settlement, ...changed };
      const line = paragraphsIn(blockIn(pageHtml(whole, params), 'st-result')).at(-1) ?? '';
      expect(line).toBe(accountsText(whole, zhUi));
      return line;
    };
    expect(last({ regret: 9 })).toContain(text.regretBehind(9));
    expect(last({ regret: 1 })).toContain(text.regretBehind(1));
    expect(last({ regret: 0 })).toContain(text.regretEven);
    expect(last({ regret: -1 })).toContain(text.regretAhead(1));
    expect(last({ priceOfNotKnowing: 7 })).toContain('7 分钟');
    expect(last({ veteranLead: 4 })).toContain(text.ahead(text.veteran, 4));
    expect(last({ veteranLead: -5 })).toContain(text.behind(text.veteran, 5));
  });
});

// ---------------------------------------------------------------------------
// 2. 结论旁边和下面的几块
// ---------------------------------------------------------------------------

/** 一张留言卡：贵宾房 1307 早早做完。 */
const NOTE: Note = {
  id: 'vip.1',
  deed: { kind: 'vip', room: 1307, clue: 'oneNight', deadline: 270, doneAt: 40 },
  sent: true,
};

/** 打过两格的卡：赶上一班，漏了一班。 */
const STARTED: Card = {
  pace: 'tight',
  punches: [
    { line: 440, stamp: 'caught', finish: 430 },
    { line: 460, stamp: 'missed', finish: 475 },
  ],
};

describe('结论旁边和下面的几块：画没画、放在哪儿', () => {
  const game = leadGame();
  const { settlement, params } = pageOf(game);
  /** 上一局：照新手做的那一班，等效下班时间 316。 */
  const last = cardOf(evenGame().world, evenGame().state);
  const { outcome } = playedOutcome(settlement, params, { book: bookWith(STARTED), notes: [NOTE] });

  it('什么都有的一页，从上到下：结论、考勤卡、按钮；留言卡；左边那张纸；左栏和上一局比、事后看，右栏成绩表、你的记录', () => {
    const html = pageHtml(settlement, params, { last, record: outcome, next: 470 });
    expect(childrenOf(html, 'settlement')).toEqual(['st-header', 'st-top', 'st-details']);
    expect(childrenOf(html, 'st-top')).toEqual(['st-side', 'gn', 'st-stage']);
    expect(childrenOf(html, 'st-side')).toEqual(['st-result', 'st-card', 'st-actions']);
    const [left = '', right = '', ...more] = blocksIn(html, 'st-column');
    expect(more).toEqual([]);
    expect(orderIn(left, ['st-hindsight', 'st-compare'])).toEqual(['st-compare', 'st-hindsight']);
    expect(orderIn(right, ['st-record', 'st-score'])).toEqual(['st-score', 'st-record']);
    expect(orderIn(blockIn(right, 'st-score'), ['st-rivals', 'st-note', 'st-table'])).toEqual(['st-table', 'st-note', 'st-rivals']);
  });

  it('还没记下这一次（record 为 null）：考勤卡、留言卡、你的记录三块不画，别的一样', () => {
    const bare = pageHtml(settlement, params);
    for (const name of ['st-card', 'gn', 'st-record']) expect(blocksIn(bare, name), name).toEqual([]);
    const full = pageHtml(settlement, params, { record: outcome });
    const stripped = ['st-card', 'gn', 'st-record'].reduce((html, name) => html.replace(blockIn(html, name), ''), full);
    expect(stripped).toBe(bare);
  });

  it('考勤卡：第一次玩完打了卡，最后一格是这一班，下一班要赶的车也写上；重玩是练习，不打卡', () => {
    const first = pageHtml(settlement, params, { record: outcome, next: 470 });
    expect(outcome.card.punches).toHaveLength(3);
    expect(blockIn(first, 'st-card')).toBe(
      render(<CardBlock card={outcome.card} punched waiting={false} next={470} params={params} />),
    );
    const { book } = playedOutcome(settlement, params, { book: bookWith(STARTED) });
    const again = playedOutcome(settlement, params, { book });
    expect(again.outcome.play).toBe(2);
    const practice = blockIn(pageHtml(settlement, params, { record: again.outcome }), 'st-card');
    expect(practice).toBe(render(<CardBlock card={again.outcome.card} punched={false} waiting={false} next={null} params={params} />));
    expect(practice).toContain(zhUi.card.practice);
    expect(blockIn(first, 'st-card')).not.toContain(zhUi.card.practice);
  });

  it('留言卡：收到了就压在结论那一栏和轨迹图中间，没有就不画', () => {
    expect(outcome.note).toEqual(NOTE);
    expect(blockIn(pageHtml(settlement, params, { record: outcome }), 'gn')).toBe(render(<NoteBlock note={NOTE} />));
    const without = playedOutcome(settlement, params);
    expect(without.outcome.note).toBeNull();
    expect(blocksIn(pageHtml(settlement, params, { record: without.outcome }), 'gn')).toEqual([]);
  });

  it('按钮：再来一班（挑好了下一班就写赶哪班车）、再玩这一局、回首页、复制挑战、复制链接', () => {
    const actions = (next: Minute | null): string => blockIn(pageHtml(settlement, params, { next }), 'st-actions');
    const rest = `<button type="button" class="st-replay st-button">${text.replay}</button><button type="button" class="st-home st-button">${text.home}</button><div class="copy-link"><button type="button" class="copy-link-button" data-copy="challenge">${zhUi.challenge.copy}</button><button type="button" class="copy-link-button" data-copy="link">${zhUi.link.copy}</button><span class="copy-link-note" role="status"></span></div></div>`;
    expect(actions(null)).toBe(`<div class="st-actions"><button type="button" class="st-new st-button">${text.newShift}</button>${rest}`);
    expect(actions(470)).toBe(
      `<div class="st-actions"><button type="button" class="st-new st-button">${text.nextShift(toClock(470))}</button>${rest}`,
    );
  });

  it('和上一局比：一块几句，说的是这一局比上一局；没有上一局整块不画', () => {
    const html = pageHtml(settlement, params, { last });
    const lines = compareLines(compareRuns(settlement.you, last, params), zhUi);
    expect(blockIn(html, 'st-compare')).toBe(`<section class="st-compare"><h2>${zhUi.compare.title}</h2>${paragraphs(lines)}</section>`);
    // 你 155，上一局 316：早 161 分钟，不是晚。
    expect(lines[0]).toBe(zhUi.compare.versus(true, 161));
    expect(blocksIn(pageHtml(settlement, params), 'st-compare')).toEqual([]);
  });

  it('对手：有上一局就从它开始，四个都能选；没有就从老手开始，没有上一局那个按钮；图和跑道都是那一个', () => {
    const lane = (html: string): string => wordsIn(blockIn(blockIn(html, 'race-lanes'), 'is-rival').split('<span class="race-cells"')[0] ?? '');
    const withLast = pageHtml(settlement, params, { last });
    expect(switchIn(withLast, 'data-rival')).toEqual([
      ['last', true, text.last],
      ['veteran', false, text.veteran],
      ['novice', false, text.novice],
      ['oracle', false, text.oracle],
    ]);
    expect(lane(withLast)).toBe(text.last);
    expect(blockIn(withLast, 'route-map')).toBe(
      render(<RouteMap logs={{ you: settlement.you.log, rival: last.log }} params={params} shown="both" rival="last" stamp={null} />),
    );
    expect(wordsIn(blockIn(withLast, 'race-gap'))).toBe(versusText(161, 'last', zhUi));

    const without = pageHtml(settlement, params);
    expect(switchIn(without, 'data-rival')).toEqual([
      ['veteran', true, text.veteran],
      ['novice', false, text.novice],
      ['oracle', false, text.oracle],
    ]);
    expect(lane(without)).toBe(text.veteran);
    expect(blockIn(without, 'route-map')).toBe(mapOf(settlement, params, 'both', 'veteran'));
    expect(wordsIn(blockIn(without, 'race-gap'))).toBe(versusText(settlement.veteranLead, 'veteran', zhUi));
  });

  it('看哪几条：两条都看是按下的，第三个写现在的对手；切换在进度条下面', () => {
    const html = pageHtml(settlement, params);
    expect(switchIn(html, 'data-shown')).toEqual([
      ['both', true, text.shownBoth],
      ['you', false, text.shownYou],
      ['rival', false, text.shownRival(text.veteran)],
    ]);
    expect(html).toContain(`<div class="st-shown" role="group" aria-label="${text.shownLabel}">`);
    expect(childrenOf(html, 'st-stage')).toEqual(['race-top', 'race-head', 'race-field', 'race-controls', 'st-shown']);
  });

  it('桌面的颜色是一天走完时的', () => {
    const end = Math.max(155, settlement.veteran.score.finishMinute);
    expect(pageHtml(settlement, params)).toContain(`<div class="st-top" style="background:${lightAt(end)}">`);
    expect(lightAt(end)).not.toBe(lightAt(0));
  });
});

describe('你的记录（RecordBlock）', () => {
  const { settlement, params } = pageOf(leadGame());
  const result = scoredPlay(455, 12, 30);
  const first: PlayOutcome = {
    play: 1,
    result,
    first: result,
    previousBest: null,
    stale: false,
    card: FIRST_CARD,
    previousMoves: null,
    note: null,
    saved: true,
  };
  const recordIn = (outcome: PlayOutcome): string => blockIn(pageHtml(settlement, params, { record: outcome }), 'st-record');

  it('第一次：标题、这次算数、成绩只存在这个浏览器里', () => {
    expect(recordIn(first)).toBe(
      `<section class="st-record"><h2>${zhUi.records.title}</h2><p>${zhUi.records.firstPlay}</p><p class="st-record-note">${zhUi.records.local}</p></section>`,
    );
    expect(zhUi.records.title).toBe('你的记录');
    expect(zhUi.records.firstPlay).toContain('算数');
    expect(zhUi.records.firstPlay).toContain('练习');
  });

  it('练习、旧版本、没存下：每一句都是 recordLines、recordNote 给的，按顺序', () => {
    const outcomes: readonly PlayOutcome[] = [
      { ...first, play: 2, first: scoredPlay(470, -3, 45), previousBest: { finish: 470, lead: -3, regret: 45, play: 1 } },
      { ...first, play: 4, first: scoredPlay(470, -3, 45), previousBest: { finish: 455, lead: 12, regret: 30, play: 3 }, saved: false },
      { ...first, play: 3, first: scoredPlay(440, 27, 15), previousBest: { finish: 440, lead: 27, regret: 15, play: 1 } },
      { ...first, stale: true },
    ];
    for (const outcome of outcomes) {
      expect(recordIn(outcome), JSON.stringify(outcome)).toBe(
        `<section class="st-record"><h2>${zhUi.records.title}</h2>${paragraphs(recordLines(outcome, zhUi))}<p class="st-record-note">${recordNote(outcome, zhUi)}</p></section>`,
      );
    }
    expect(recordIn(outcomes[0] ?? first)).toContain('这是你第 2 次玩完这一班，算练习；算数的是第一次，等效下班时间 16:20。');
    expect(recordIn(outcomes[2] ?? first)).toContain('你在这一班最好的是第 1 次，15:50；这次晚 15 分钟。');
  });
});

// ---------------------------------------------------------------------------
// 3. 成绩表
// ---------------------------------------------------------------------------

describe('成绩表', () => {
  const { settlement, params, html } = pageOf(leadGame());

  it('列：行头一列，你、老手、新手、全知各一列（colgroup 定宽度）；表头第一格空着，后面写四边的名字', () => {
    expect(SIDES).toEqual(['you', 'veteran', 'novice', 'oracle']);
    const heads = SIDES.map((side) => `<th scope="col" data-side="${side}">${text[side]}</th>`).join('');
    expect(blockIn(html, 'st-table')).toContain(
      `<table class="st-table"><caption>${text.tableLabel}</caption><colgroup><col class="st-col-head"/>${'<col class="st-col-side"/>'.repeat(4)}</colgroup><thead><tr><td></td>${heads}</tr></thead><tbody>`,
    );
  });

  it('行：还完车、贵宾超时（只有新手罚过）、等效下班时间、步行；行头是语言包里的字，钟点包在 .mono 里', () => {
    expect(rowsIn(html)).toEqual(['returned', 'vipLate', 'equivalentFinish', 'walked']);
    const heads: readonly (readonly [string, string])[] = [
      ['returned', text.returned],
      ['vipLate', text.penaltyKind.vipLate],
      ['equivalentFinish', text.equivalentFinish],
      ['walked', text.walked],
    ];
    for (const [row, head] of heads) expect(rowOf(html, row).startsWith(`<th scope="row">${head}</th>`), row).toBe(true);
    expect(rawCellOf(html, 'returned', 'you')).toBe('<span class="mono">11:05</span>');
    expect(rawCellOf(html, 'equivalentFinish', 'you')).toBe('<span class="mono">11:05</span>');
    // 新手 286 还完车（13:16），1307 贵宾超时罚 30，合 316（13:46）。
    expect(rawCellOf(html, 'returned', 'novice')).toBe('<span class="mono">13:16</span>');
    expect(rawCellOf(html, 'vipLate', 'novice')).toBe(penaltyHtml([1307], 30));
    expect(rawCellOf(html, 'equivalentFinish', 'novice')).toBe('<span class="mono">13:46</span>');
    for (const side of ['you', 'veteran', 'oracle']) expect(cellOf(html, 'vipLate', side), side).toBe(text.noPenalty);
    expect(cellOf(html, 'walked', 'you')).toBe(text.minutes(18));
  });

  it('每一格取自那一边自己的成绩单：四边都不一样的一局（dndGame）里没有画错列', () => {
    const { settlement: dnd, html: page } = pageOf(dndGame());
    expect(new Set(SIDES.map((side) => scoredCard(dnd, side).score.equivalentFinish)).size).toBe(4);
    for (const side of SIDES) {
      const { score } = scoredCard(dnd, side);
      expect(cellOf(page, 'returned', side), side).toBe(toClock(score.finishMinute));
      expect(cellOf(page, 'equivalentFinish', side), side).toBe(toClock(score.equivalentFinish));
      expect(cellOf(page, 'walked', side), side).toBe(text.minutes(score.walkedMinutes));
    }
  });

  it('forcedGame（ODD_PARAMS）：你还完车那一格后面写 16:30 起强制下班，对手没有；罚过两类就两行，每类各写各的房间', () => {
    const { settlement: forced, html: page } = pageOf(forcedGame());
    expect(rawCellOf(page, 'returned', 'you')).toBe(`<span class="mono">${toClock(487)}</span><span class="st-forced">${text.forced('16:30')}</span>`);
    for (const side of ['veteran', 'novice', 'oracle'] as const) {
      expect(forced[side].forced, side).toBe(false);
      expect(cellOf(page, 'returned', side), side).toBe(toClock(forced[side].score.finishMinute));
    }
    expect(rowsIn(page)).toEqual(['returned', 'vipLate', 'unfinished', 'equivalentFinish', 'walked']);
    expect(rowOf(page, 'unfinished').startsWith(`<th scope="row">${text.penaltyKind.unfinished}</th>`)).toBe(true);
    expect(rawCellOf(page, 'vipLate', 'you')).toBe(penaltyHtml([301], 35));
    expect(rawCellOf(page, 'unfinished', 'you')).toBe(penaltyHtml([301, 302], 100));
    for (const side of ['veteran', 'novice', 'oracle']) expect(cellOf(page, 'unfinished', side), side).toBe(text.noPenalty);
  });

  it('催房（leadGame 结束时 1201 带 30 的催房时限）：在贵宾超时下面多一行催房超时，你的格子是罚 20 分钟、下面一行 1201', () => {
    const game = leadGame();
    const { html: page } = pageOf({ world: game.world, state: withRush(game.state, { 1201: 30 }) });
    expect(rowsIn(page)).toEqual(['returned', 'vipLate', 'rushLate', 'equivalentFinish', 'walked']);
    expect(rowOf(page, 'rushLate').startsWith(`<th scope="row">${text.penaltyKind.rushLate}</th>`)).toBe(true);
    expect(rawCellOf(page, 'rushLate', 'you')).toBe(penaltyHtml([1201], 20));
    for (const side of ['veteran', 'novice', 'oracle']) expect(cellOf(page, 'rushLate', side), side).toBe(text.noPenalty);
  });

  it.each(['veteran', 'oracle'] as const)('只有 %s 罚过的一类也列一行，那一格写它的房号和分钟数，另三边写没有', (guilty) => {
    const { settlement: clean, params: cleanParams } = pageOf(cleanGame());
    const card: ScoreCard = {
      ...clean[guilty],
      penaltyRooms: { ...clean[guilty].penaltyRooms, unfinished: [1305] },
      score: { ...clean[guilty].score, penalties: { ...clean[guilty].score.penalties, unfinished: 45 } },
    };
    const page = pageHtml({ ...clean, [guilty]: card }, cleanParams);
    expect(rowsIn(page)).toEqual(['returned', 'unfinished', 'equivalentFinish', 'walked']);
    for (const side of SIDES) {
      expect(rawCellOf(page, 'unfinished', side), side).toBe(side === guilty ? penaltyHtml([1305], 45) : text.noPenalty);
    }
  });

  it('cleanGame：四边一类都没罚过，只有一行罚时，四格都写没有', () => {
    const page = pageOf(cleanGame()).html;
    expect(rowsIn(page)).toEqual(['returned', 'penalties', 'equivalentFinish', 'walked']);
    expect(rowOf(page, 'penalties').startsWith(`<th scope="row">${text.penalties}</th>`)).toBe(true);
    for (const side of SIDES) expect(rawCellOf(page, 'penalties', side), side).toBe(text.noPenalty);
  });

  it('表下的说明：先写怎么算；有没做完的房间那一行才写按真相算；最后写你收工时还挂着的房间', () => {
    // 没做完的那一行没有：leadGame。受控世界里没写到的房间都一直挂着牌。
    expect(settlement.you.hungAtQuit).toEqual([1202, 1203, 1204, 1205, 1206, 1207, 1208, 1301, 1302, 1303, 1304, 1305, 1306]);
    expect(notesIn(html)).toEqual([text.formula, text.hungNote(settlement.you.hungAtQuit)]);
    // 有：dndGame 的 1207 收工时已经摘了牌，你没做，罚 45；它不在还挂着的名单里。
    const { settlement: dnd, html: page } = pageOf(dndGame());
    expect(rawCellOf(page, 'unfinished', 'you')).toBe(penaltyHtml([1207], 45));
    expect(dnd.you.hungAtQuit).not.toContain(1207);
    expect(notesIn(page)).toEqual([text.formula, text.unfinishedNote, text.hungNote(dnd.you.hungAtQuit)]);
    // 对手没做完、你都做完了，那一行也在，说明也在。
    const cleanest = pageOf(cleanGame());
    const veteran = { ...cleanest.settlement.veteran, penaltyRooms: { ...cleanest.settlement.veteran.penaltyRooms, unfinished: [1305] } };
    expect(notesIn(pageHtml({ ...cleanest.settlement, veteran }, cleanest.params))).toContain(text.unfinishedNote);
  });

  it('还挂着的那一句只按你的 hungAtQuit 写：你的是空的就不写（对手的不是空的也不写），只有一间就只写那一间', () => {
    const { settlement: dnd, params: dndParams } = pageOf(dndGame());
    for (const side of ['veteran', 'novice', 'oracle'] as const) expect(dnd[side].hungAtQuit.length, side).toBeGreaterThan(0);
    const none = pageHtml({ ...dnd, you: { ...dnd.you, hungAtQuit: [] } }, dndParams);
    expect(notesIn(none)).toEqual([text.formula, text.unfinishedNote]);
    const one = pageHtml({ ...dnd, you: { ...dnd.you, hungAtQuit: [1305] } }, dndParams);
    expect(notesIn(one)).toEqual([text.formula, text.unfinishedNote, text.hungNote([1305])]);
    const empty = <T extends ScoreCard>(card: T): T => ({ ...card, hungAtQuit: [] });
    const others = { veteran: empty(dnd.veteran), novice: empty(dnd.novice), oracle: empty(dnd.oracle) };
    expect(notesIn(pageHtml({ ...dnd, ...others }, dndParams))).toEqual([
      text.formula,
      text.unfinishedNote,
      text.hungNote(dnd.you.hungAtQuit),
    ]);
  });

  it('三个对手是谁：默认收着，点开依次是老手、新手、全知各一段', () => {
    expect(blockIn(html, 'st-rivals')).toBe(
      `<details class="st-rivals"><summary>${text.rivalsTitle}</summary>${paragraphs([text.veteranAbout, text.noviceAbout, text.oracleAbout])}</details>`,
    );
  });

  it('深度冻结的结算数据、上一局和事后看照样画得出来，和没冻结时逐字相同', () => {
    const game = dndGame();
    const options = { last: cardOf(game.world, game.state), hindsight: hindsight(game.world, game.state) };
    const plain = pageHtml(settle(game.world, game.state), game.world.params, options);
    expect(pageHtml(deepFreeze(settle(game.world, game.state)), params, deepFreeze(options))).toBe(plain);
  });
});

// ---------------------------------------------------------------------------
// 4. 事后看
// ---------------------------------------------------------------------------

/** 一步：默认 10:05（95）开始等，等到 10:40，亏 12 分钟，全知那时会去做 1305（next 也是 1305）。 */
function moment(overrides: Partial<KeyMoment> = {}): KeyMoment {
  return {
    at: 95,
    until: 130,
    action: { type: 'wait', minutes: 5 },
    outcome: { type: 'waited', minutes: 5 },
    prompt: null,
    loss: 12,
    advice: { action: { type: 'service', room: 1305 }, at: 95, next: 1305 },
    ...overrides,
  };
}

/**
 * 三步：等待（全知那时会去做 1305），做到 17:00 停下（全知会等到 17:00 再收工还车），回去补货（全知那时会打给主管，
 * 再去做 1203）。
 */
const THREE_MOMENTS: readonly KeyMoment[] = [
  moment(),
  moment({
    at: 500,
    until: 510,
    action: { type: 'service', room: 1201 },
    outcome: { type: 'interrupted', room: 1201, workDone: 9, reason: 'hardStop' },
    loss: 1,
    advice: { action: { type: 'finish' }, at: 510, next: null },
  }),
  moment({
    at: 200,
    until: 210,
    action: { type: 'restock' },
    outcome: { type: 'restocked' },
    loss: 4,
    advice: { action: { type: 'call' }, at: 200, next: 1203 },
  }),
];

describe('事后看的五种样子', () => {
  const { settlement, params } = pageOf(leadGame());
  const blockOf = (found: Hindsight | 'failed' | null, changed: Partial<ScoredSettlement> = {}): string =>
    hindsightIn(pageHtml({ ...settlement, ...changed }, params, { hindsight: found }));
  const mess = `<p class="st-hs-mess">${messLuckText(settlement.mess, zhUi)}</p>`;

  it('正在算（hindsight 为 null）：标题、标 aria-busy 的一段只写正在算，最后是房里多乱；没有开头、列表、敲门被拒和挑不出', () => {
    expect(blockOf(null)).toBe(
      `<h2>${text.hindsightTitle}</h2><div class="st-hs-body" aria-busy="true"><p class="st-hs-pending">${text.pending}</p></div>${mess}`,
    );
    expect(text.hindsightTitle).toBe('事后看');
    expect(text.pending).toBe('正在算……');
  });

  it("算的时候抛了错（hindsight 为 'failed'）：那一段写没算出来，不再标 aria-busy，也不写正在算；房里多乱照写", () => {
    expect(blockOf('failed')).toBe(
      `<h2>${text.hindsightTitle}</h2><div class="st-hs-body" aria-busy="false"><p class="st-hs-failed">${text.hindsightFailed}</p></div>${mess}`,
    );
    expect(text.hindsightFailed).toBe('事后看没算出来。');
  });

  it('有列出的几步：开头一句（含运气）、ol 每项两行，照给的顺序；不写挑不出', () => {
    const block = blockOf({ moments: THREE_MOMENTS, refusals: [] });
    expect(block).toContain('<div class="st-hs-body" aria-busy="false">');
    expect(block).toContain(`<p class="st-hs-intro">${text.hindsightIntro}</p><ol class="st-moments"><li class="st-moment">`);
    expect(momentsIn(block)).toEqual(THREE_MOMENTS.map((step) => [momentText(step, params, zhUi), adviceText(step, zhUi)]));
    expect(momentsIn(block)).toEqual([
      ['10:05 等到 10:40，亏 12 分钟', '全知那时会去做 1305'],
      ['16:50 去做 1201，到 17:00 没做完，亏 1 分钟', '全知会等到 17:00 再收工还车'],
      ['11:50 回去补货，亏 4 分钟', '全知那时会打给主管，再去做 1203'],
    ]);
    expect(block).not.toContain('st-hs-none');
    expect(block).not.toContain('st-hs-refusals');
    expect(block).not.toContain(text.pending);
    expect(block.endsWith(mess)).toBe(true);
  });

  it('只有敲门被拒：只写敲门被拒那一句，不写开头、列表和挑不出', () => {
    const refusals: Refusal[] = [
      { at: 10, room: 1203, cause: 'knockRefused', loss: 4 },
      { at: 100, room: 1207, cause: 'knockRefused', loss: 0 },
    ];
    const block = blockOf({ moments: [], refusals });
    expect(block).toBe(
      `<h2>${text.hindsightTitle}</h2><div class="st-hs-body" aria-busy="false"><p class="st-hs-refusals">${refusalsText(refusals, zhUi) ?? ''}</p></div>${mess}`,
    );
    expect(block).toContain('08:40 去敲 1203（亏 4 分钟）、10:10 去敲 1207（没亏）');
  });

  it('两样都有：开头、列表在前，敲门被拒那一句在后', () => {
    const block = blockOf({ moments: THREE_MOMENTS.slice(0, 1), refusals: [{ at: 10, room: 1203, cause: 'knockRefused', loss: 4 }] });
    expect(orderIn(block, ['st-hs-refusals', 'st-moments', 'st-hs-intro'])).toEqual(['st-hs-intro', 'st-moments', 'st-hs-refusals']);
    expect(momentsIn(block)).toHaveLength(1);
    expect(block).not.toContain('st-hs-none');
  });

  it('两样都没有：只写挑不出亏的地方', () => {
    expect(blockOf({ moments: [], refusals: [] })).toBe(
      `<h2>${text.hindsightTitle}</h2><div class="st-hs-body" aria-busy="false"><p class="st-hs-none">${text.nothingToBlame}</p></div>${mess}`,
    );
  });

  it('你比全知早（regret 小于 0，moments 一定是空的）：两本账写比全知还早，事后看写挑不出；有敲门被拒时只写那一句', () => {
    const ahead = pageHtml({ ...settlement, regret: -3 }, params, { hindsight: { moments: [], refusals: [] } });
    expect(blockIn(ahead, 'st-result')).toContain(text.regretAhead(3));
    expect(hindsightIn(ahead)).toContain(`<p class="st-hs-none">${text.nothingToBlame}</p>`);
    const knocked = blockOf({ moments: [], refusals: [{ at: 100, room: 1207, cause: 'knockRefused', loss: 0 }] }, { regret: -3 });
    expect(knocked).toContain(
      `<p class="st-hs-refusals">${refusalsText([{ at: 100, room: 1207, cause: 'knockRefused', loss: 0 }], zhUi) ?? ''}</p>`,
    );
    expect(knocked).not.toContain('st-hs-none');
  });
});

describe('房里多乱那一句', () => {
  const { settlement, params } = pageOf(leadGame());
  const messIn = (diff: number, found: Hindsight | null = null): string => {
    const html = pageHtml({ ...settlement, mess: { rooms: 2, actual: 50 + diff, expected: 50 } }, params, { hindsight: found });
    return wordsIn(blockIn(html, 'st-hs-mess'));
  };

  it('多 3 分钟说乱、多打扫 3 分钟；多 2 分钟说差不多；少 2 分钟说差不多；少 3 分钟说整洁、少打扫 3 分钟', () => {
    expect(messIn(3)).toBe(text.messier(3));
    expect(messIn(2)).toBe(text.messAsUsual);
    expect(messIn(-2)).toBe(text.messAsUsual);
    expect(messIn(-3)).toBe(text.tidier(3));
  });

  it('正在算时、算好以后都写，写法一样（不等事后看）', () => {
    expect(messIn(7)).toBe(messIn(7, { moments: [], refusals: [] }));
    expect(messIn(7)).toBe(text.messier(7));
  });

  it('真的局面：cutGame 比估的乱（1201 是灾难级），写多打扫几分钟；leadGame 差不多', () => {
    const cut = pageOf(cutGame());
    const d = Math.round(cut.settlement.mess.actual - cut.settlement.mess.expected);
    expect(d).toBeGreaterThan(2);
    expect(wordsIn(blockIn(cut.html, 'st-hs-mess'))).toBe(text.messier(d));
    expect(wordsIn(blockIn(pageOf(leadGame()).html, 'st-hs-mess'))).toBe(text.messAsUsual);
  });
});

describe('事后看：真的局面（hindsight 算出来的）', () => {
  /** 局面的结算页，事后看算好了。 */
  function foundPage(game: Game): { readonly found: Hindsight; readonly params: Params; readonly block: string } {
    const { params } = game.world;
    const found = hindsight(game.world, game.state);
    return { found, params, block: hindsightIn(pageHtml(settle(game.world, game.state), params, { hindsight: found })) };
  }

  it('evenGame（照新手做）：列出的几步和 hindsight 给的一样多，每项两行照 momentText、adviceText 写', () => {
    const { found, params, block } = foundPage(evenGame());
    expect(found.moments.length).toBeGreaterThan(0);
    expect(momentsIn(block)).toEqual(found.moments.map((step) => [momentText(step, params, zhUi), adviceText(step, zhUi)]));
    expect(block).toContain(text.hindsightIntro);
  });

  it('refusedGame：敲门被拒那一句照 refusalsText 写', () => {
    const { found, block } = foundPage(refusedGame());
    expect(found.refusals.length).toBeGreaterThan(0);
    expect(block).toContain(`<p class="st-hs-refusals">${refusalsText(found.refusals, zhUi) ?? ''}</p>`);
  });

  it('leadGame（和全知一样早）：挑不出亏的地方', () => {
    const { found, block } = foundPage(leadGame());
    expect(found).toEqual({ moments: [], refusals: [] });
    expect(block).toContain(`<p class="st-hs-none">${text.nothingToBlame}</p>`);
  });

  it('cutGame、dndGame（ODD_PARAMS 的 oddCutGame、forcedGame 也是）：每一步都画得出来，列出的步数和 hindsight 的一样', () => {
    for (const game of [cutGame(), dndGame(), oddCutGame(), forcedGame()]) {
      const { found, params, block } = foundPage(game);
      expect(momentsIn(block)).toEqual(found.moments.map((step) => [momentText(step, params, zhUi), adviceText(step, zhUi)]));
    }
  });
});

// ---------------------------------------------------------------------------
// 5. 轨迹图
// ---------------------------------------------------------------------------

describe('轨迹图：leadGame，对手是新手', () => {
  const { settlement, params } = pageOf(leadGame());
  const html = mapOf(settlement, params, 'both', 'novice');
  const geometry = floorGeometry(params);

  it('两条线，points 分别是两边 routeDrawing 的点，提示文字是谁的路线；aria-label 写你和新手', () => {
    expect(linesIn(html)).toEqual([
      { side: 'you', points: expectedPoints(settlement.you.log, params, 'you'), title: text.line(text.you) },
      { side: 'novice', points: expectedPoints(settlement.novice.log, params, 'novice'), title: text.line(text.novice) },
    ]);
    expect(html).toContain(`role="img" aria-label="${text.routeLabel.both(text.novice)}"`);
    expect(text.routeLabel.both(text.novice)).toBe('轨迹图：你和新手这一班的路线');
  });

  it('你的结两个（1307 是 1，1201 是 2），新手的结两个（1201 是 1，1307 是 2）；提示文字写谁、几点到几点、哪间', () => {
    // 你先打电话再上 13 楼，10 到 40 做 1307，下来 49 到 64 做 1201；新手先做最近的 1201（1 到 16）。
    const knots = knotsIn(html);
    const seen = (side: string) => knots.filter((knot) => knot.side === side).map((knot) => [knot.room, knot.order]);
    expect(seen('you')).toEqual([
      [1307, 1],
      [1201, 2],
    ]);
    expect(seen('novice')).toEqual([
      [1201, 1],
      [1307, 2],
    ]);
    expect(knots.map((knot) => knot.title)).toContain(text.knotTitle(text.you, 1307, '08:40', '09:10'));
    expect(knots.map((knot) => knot.title)).toContain(text.knotTitle(text.novice, 1201, '08:31', '08:46'));
    expect(knots.every((knot) => !knot.unfinished)).toBe(true);
  });

  it('有你在 12 楼门位 1 一共等了 55 分钟的圆点，圆心是门位的点，半径是 waitRadius(55)', () => {
    const center = placePoint(geometry, { floor: 12, door: 1 });
    expect(waitsIn(html)).toContainEqual({
      side: 'you',
      x: center.x,
      y: center.y,
      r: waitRadius(55),
      title: text.waitTitle(text.you, 55),
    });
  });

  it('两边的等待圆点各写各的提示文字：谁、在这个门位一共等了多少分钟，个数和 routeOf 的一样', () => {
    for (const side of ['you', 'novice'] as const) {
      const expected = routeOf(settlement[side].log, params).waits.map((wait) => text.waitTitle(text[side], wait.minutes));
      expect(expected.length, side).toBeGreaterThan(0);
      const titles = waitsIn(html).filter((wait) => wait.side === side).map((wait) => wait.title);
      expect([...titles].sort(), side).toEqual([...expected].sort());
    }
  });

  it('等待的圆点按半径从大到小画（小的在上面）', () => {
    const radii = waitsIn(html).map((wait) => wait.r);
    expect(radii.length).toBeGreaterThan(1);
    expect([...radii].sort((a, b) => b - a)).toEqual(radii);
  });

  it('图例只列画了的：两条线、打扫、等待；没有没做完和白跑', () => {
    expect(legendIn(html)).toEqual([
      ['line-you', text.line(text.you)],
      ['line-rival', text.line(text.novice)],
      ['knot', text.knot],
      ['wait', text.wait],
    ]);
    expect(crossesIn(html)).toEqual([]);
  });

  it('每个房间方块里写的是它自己的房号，按平面图里房间的顺序；不画状态图标和说明', () => {
    const pattern = /<g class="rm-room" data-room="(\d+)"><rect[^>]*><\/rect><text class="rm-room-id"[^>]*>([^<]*)<\/text><\/g>/g;
    const seen = [...html.matchAll(pattern)].map((match) => [match[1], match[2]]);
    expect(seen).toEqual(geometry.rooms.map((box) => [String(box.id), String(box.id)]));
    expect(html).not.toContain('fp-room-icon');
    expect(html).not.toContain('fp-room-tag');
  });
});

describe('轨迹图：对手换成谁都一样画', () => {
  // 你是 dndGame 的那一班；上一局借 leadGame 的走法（轨迹图只认日志，哪一班的都画得出来）。
  const { settlement, params } = pageOf(dndGame());
  const last = cardOf(leadGame().world, leadGame().state);
  const logs: Readonly<Record<Rival, readonly LogEntry[]>> = {
    last: last.log,
    veteran: settlement.veteran.log,
    novice: settlement.novice.log,
    oracle: settlement.oracle.log,
  };
  const draw = (shown: RouteShown, rival: Rival): string =>
    render(<RouteMap logs={{ you: settlement.you.log, rival: logs[rival] }} params={params} shown={shown} rival={rival} stamp={null} />);
  const RIVALS: readonly Rival[] = ['last', 'veteran', 'novice', 'oracle'];

  it.each(RIVALS)('%s：你和它两条线，结、叉、圆点是它自己的，图例和提示文字写它的名字，aria-label 写你和它；颜色只分你和对手', (rival) => {
    const html = draw('both', rival);
    const who = text[rival];
    for (const [side, log] of [['you', settlement.you.log], [rival, logs[rival]]] as const) {
      const expected = expectedMarks(log, params, side);
      expect(expected.knots.length + expected.waits.length, side).toBeGreaterThan(0);
      expect(marksIn(html, side), side).toEqual({ ...expected, waits: byTitle(expected.waits) });
    }
    // 四个对手的记号都和你的不同（不然画错了人看不出来）。
    expect(expectedMarks(logs[rival], params, rival)).not.toEqual(expectedMarks(settlement.you.log, params, rival));
    expect(linesIn(html)).toEqual([
      { side: 'you', points: expectedPoints(settlement.you.log, params, 'you'), title: text.line(text.you) },
      { side: rival, points: expectedPoints(logs[rival], params, rival), title: text.line(who) },
    ]);
    expect(legendIn(html).filter(([mark]) => mark.startsWith('line-'))).toEqual([
      ['line-you', text.line(text.you)],
      ['line-rival', text.line(who)],
    ]);
    expect(html).toContain(`role="img" aria-label="${text.routeLabel.both(who)}"`);
    expect(html).not.toMatch(/is-(last|veteran|novice|oracle)\b/);
  });

  it.each(RIVALS)('只看对手（%s）：只有它的线、结和圆点，aria-label 只写它；只看你：和对手是谁无关', (rival) => {
    const html = draw('rival', rival);
    expect(new Set([...linesIn(html), ...knotsIn(html), ...waitsIn(html), ...crossesIn(html)].map((mark) => mark.side))).toEqual(new Set([rival]));
    expect(legendIn(html).filter(([mark]) => mark.startsWith('line-'))).toEqual([['line-rival', text.line(text[rival])]]);
    expect(html).toContain(`role="img" aria-label="${text.routeLabel.rival(text[rival])}"`);
    const you = draw('you', rival);
    expect(new Set([...linesIn(you), ...knotsIn(you), ...waitsIn(you), ...crossesIn(you)].map((mark) => mark.side))).toEqual(new Set(['you']));
    expect(legendIn(you).filter(([mark]) => mark.startsWith('line-'))).toEqual([['line-you', text.line(text.you)]]);
    expect(you).toContain(`role="img" aria-label="${text.routeLabel.you}"`);
    expect(you).toBe(draw('you', 'novice'));
  });

  it('两条都看等于你加对手：只看一边的记号正好都在两条都看的图里', () => {
    for (const rival of RIVALS) {
      const both = draw('both', rival);
      const only = [draw('you', rival), draw('rival', rival)];
      expect(knotsIn(both), rival).toEqual(only.flatMap(knotsIn));
      expect(crossesIn(both), rival).toEqual(only.flatMap(crossesIn));
      expect(linesIn(both), rival).toEqual(only.flatMap(linesIn));
      // 圆点照半径排，和两边接起来的先后不一样，比内容。
      expect(new Set(waitsIn(both).map((wait) => JSON.stringify(wait))), rival).toEqual(
        new Set(only.flatMap(waitsIn).map((wait) => JSON.stringify(wait))),
      );
    }
  });
});

describe('轨迹图：别的局面', () => {
  it('forcedGame（ODD_PARAMS）：底图是 5 楼和 3 楼；你一步没走，没有你的线，图例没有你的线，有你在服务间的等待圆点', () => {
    const { settlement, params } = pageOf(forcedGame());
    const html = mapOf(settlement, params, 'both', 'novice');
    expect(html).toContain(zhUi.floorPlan.floor(5));
    expect(html).toContain(zhUi.floorPlan.floor(3));
    expect(html).not.toContain(zhUi.floorPlan.floor(12));
    expect(linesIn(html).map((line) => line.side)).toEqual(['novice']);
    expect(legendIn(html).map(([mark]) => mark).filter((mark) => mark.startsWith('line-'))).toEqual(['line-rival']);
    const service = placePoint(floorGeometry(params), params.layout.servicePoint);
    expect(waitsIn(html).filter((wait) => wait.side === 'you')).toEqual([expect.objectContaining({ x: service.x, y: service.y })]);
  });

  it('cutGame：你的 1201 到下班也没做完，画虚线圈（is-unfinished），不写数字，提示文字是 unfinishedTitle；图例有没做完', () => {
    const { settlement, params } = pageOf(cutGame());
    const html = mapOf(settlement, params, 'both', 'veteran');
    expect(knotsIn(html).filter((knot) => knot.side === 'you' && knot.unfinished)).toEqual([
      { side: 'you', unfinished: true, room: 1201, title: text.unfinishedTitle(text.you, 1201, '16:51', '17:00', false), order: null },
    ]);
    expect(legendIn(html)).toContainEqual(['unfinished', text.unfinished]);
    expect(text.unfinishedTitle(text.you, 1201, '16:51', '17:00', false)).toBe('你 16:51 开始打扫 1201，17:00 停下，到下班也没做完');
  });

  it('oddCutGame（ODD_PARAMS）：虚线圈的提示文字的钟点从参数读（16:25 到 16:30 停下）；图例只写没做完，不写钟点', () => {
    const { settlement, params } = pageOf(oddCutGame());
    const html = mapOf(settlement, params, 'both', 'veteran');
    const hardStop = toClock(params.shift.hardStop);
    expect(hardStop).toBe('16:30');
    expect(knotsIn(html).filter((knot) => knot.side === 'you')).toEqual([
      { side: 'you', unfinished: true, room: 301, title: text.unfinishedTitle(text.you, 301, '16:25', hardStop, false), order: null },
    ]);
    expect(legendIn(html)).toContainEqual(['unfinished', text.unfinished]);
    expect(text.unfinished).not.toMatch(/\d/);
  });

  it('只看你、你只有到下班也没做完的房间（cutGame、oddCutGame）：图例有"没做完"，没有"打扫"', () => {
    for (const game of [cutGame(), oddCutGame()]) {
      const { settlement, params } = pageOf(game);
      const html = mapOf(settlement, params, 'you', 'novice');
      expect(knotsIn(html).every((knot) => knot.unfinished)).toBe(true);
      expect(knotsIn(html).length).toBeGreaterThan(0);
      const marks = legendIn(html).map(([mark]) => mark);
      expect(marks).toContain('unfinished');
      expect(marks).not.toContain('knot');
    }
  });

  it('只看你、你一次都没等（busyGame）：没有你的等待圆点，图例没有"等待"', () => {
    const { settlement, params } = pageOf(busyGame());
    const html = mapOf(settlement, params, 'you', 'novice');
    expect(waitsIn(html)).toEqual([]);
    expect(legendIn(html).map(([mark]) => mark)).toEqual(['line-you', 'knot']);
  });

  it('refusedGame：你在 1203 门外的叉，原因是敲门被拒，提示文字是 crossTitle.knockRefused；图例写白跑：敲门被拒', () => {
    const { settlement, params } = pageOf(refusedGame());
    const html = mapOf(settlement, params, 'both', 'veteran');
    expect(crossesIn(html).filter((cross) => cross.side === 'you')).toEqual([
      { side: 'you', room: 1203, cause: 'knockRefused', title: text.crossTitle.knockRefused(text.you, 1203, '08:32') },
    ]);
    expect(legendIn(html)).toContainEqual(['cross', text.cross([text.crossCause.knockRefused])]);
    expect(text.cross([text.crossCause.knockRefused])).toBe('白跑：敲门被拒');
  });

  it('refusedGame：叉是两条交叉的短线，交在叉的中心（routeDrawing 给的），半边长 CROSS_ARM', () => {
    const { settlement, params } = pageOf(refusedGame());
    const [cross] = routeDrawing(routeOf(settlement.you.log, params), floorGeometry(params), 'you').crosses;
    if (cross === undefined) throw new Error('你没有叉');
    const { x, y } = cross.center;
    const a = CROSS_ARM;
    expect(mapOf(settlement, params, 'both', 'veteran')).toContain(
      `<g class="rm-cross is-you" data-side="you" data-room="1203" data-cause="knockRefused"><title>${text.crossTitle.knockRefused(text.you, 1203, '08:32')}</title><path d="M${x - a} ${y - a}L${x + a} ${y + a}M${x - a} ${y + a}L${x + a} ${y - a}"></path></g>`,
    );
  });
});

// ---------------------------------------------------------------------------
// 6. 两个阶段
// ---------------------------------------------------------------------------

/** 刚下班的一页要不提前说的局面：结局各不相同，要赶的车都和下班的钟点不同（考勤卡上写着要赶哪班，那不是结果）。 */
interface FreshCase {
  readonly label: string;
  readonly game: Game;
  readonly line: Minute;
  readonly stamp: BusStamp;
}
const FRESH_CASES: readonly FreshCase[] = [
  { label: '早两班', game: leadGame(), line: 195, stamp: 'caught' },
  { label: '早不到一班', game: leadGame(), line: 160, stamp: 'caught' },
  { label: '晚五分钟', game: leadGame(), line: 150, stamp: 'missed' },
  { label: '贵宾超时，罚三十分钟', game: behindGame(), line: 300, stamp: 'missed' },
  { label: '有没做完的、不知道摘了牌的', game: dndGame(), line: 260, stamp: 'caught' },
  { label: '强制下班', game: forcedGame(), line: 500, stamp: 'missed' },
];

describe('两个阶段：先放一遍，放完才给结论', () => {
  /** 刚下班那一页的属性：什么都有（上一局、打过两格的考勤卡、留言卡、下一班、事后看），凡是能漏结果的都给。 */
  function freshProps({ game, line }: FreshCase, fresh: boolean): SettlementScreenProps {
    const settlement = scoredSettle(game.world, game.state);
    const { params } = game.world;
    const { outcome } = playedOutcome(settlement, params, { line, book: bookWith(STARTED), notes: [NOTE] });
    const last = cardOf(evenGame().world, evenGame().state);
    const found = hindsight(game.world, game.state);
    return pageProps(settlement, params, { line, last: params === STANDARD ? last : null, hindsight: found, record: outcome, next: line + 20, fresh });
  }

  /** 说出结果的字：几点下班、章和旁边的小字、赶哪班车那句、罚时、星级、两本账、考勤卡的比分。 */
  function resultWords(props: SettlementScreenProps): string[] {
    const { settlement, params, bus, record } = props;
    if (settlement.kind === 'failed' || record === null) throw new Error('判负的班次没有这些');
    return [
      toClock(settlement.you.score.equivalentFinish),
      zhUi.bus.stamp[bus.stamp],
      stampNote(bus, zhUi),
      busText(bus, zhUi),
      penalisedText(settlement.you, zhUi),
      ...starLines(settlement, params, zhUi),
      accountsText(settlement, zhUi),
      ...recordLines(record, zhUi),
      ...paragraphsIn(render(<CardBlock card={record.card} punched waiting={false} next={props.next} params={params} />)).slice(1).map(wordsIn),
      wordsIn(render(<NoteBlock note={NOTE} />)),
      text.newShift,
      text.tableLabel,
      zhUi.compare.title,
      text.hindsightTitle,
    ].filter((words): words is string => words !== null && words !== '');
  }

  /** 只有给了结论才有的几块，和说出赶上没有的类名。 */
  const TOLD_CLASSES = ['st-result', 'st-actions', 'st-details', 'st-score', 'st-record', 'st-hindsight', 'gn', 'st-card-tally', 'is-next'];

  it('这几局的章和说的一样；放完以后（自检）上面的字和那几块在页面上都找得到', () => {
    for (const each of FRESH_CASES) {
      const props = freshProps(each, false);
      expect(props.bus.stamp, each.label).toBe(each.stamp);
      const html = render(<SettlementScreen {...props} />);
      const words = wordsIn(html);
      for (const found of resultWords(props)) {
        // 没有上一局就没有和上一局比。
        if (found === zhUi.compare.title && props.last === null) continue;
        expect(words, `${each.label}：${found}`).toContain(found);
      }
      for (const name of TOLD_CLASSES) expect(blocksIn(html, name).length, `${each.label}：${name}`).toBeGreaterThan(0);
      expect(html, each.label).toContain(`is-${each.stamp}`);
    }
  });

  it.each(FRESH_CASES.map((each) => [each.label, each] as const))(
    '刚下班（%s）：你还没还完车的每一分钟，整页的字和属性里都找不到结果；只有左边那张纸和考勤卡，考勤卡这一班空着',
    (_label, each) => {
      const props = freshProps(each, true);
      const { params, bus, record, settlement } = props;
      if (record === null || settlement.kind === 'failed') throw new Error('这一局应当有成绩、记下了');
      const back = settlement.you.score.finishMinute;
      const hidden = resultWords(props);
      const card = render(<CardBlock card={record.card} punched waiting next={props.next} params={params} />);
      const minutes = Array.from({ length: Math.ceil(back / 3) }, (_, index) => index * 3).concat(back - 1);
      for (const minute of minutes) {
        const html = afterClicks(props, [scrub(minute)]);
        for (const words of hidden) expect(html, `${toClock(minute)}：${words}`).not.toContain(words);
        for (const name of [...TOLD_CLASSES, 'race-stamp', `is-${bus.stamp}`]) expect(blocksIn(html, name), `${toClock(minute)}：${name}`).toEqual([]);
        expect(childrenOf(html, 'settlement')).toEqual(['st-header', 'st-top']);
        expect(childrenOf(html, 'st-top')).toEqual(['st-stage', 'st-side']);
        expect(blockIn(html, 'st-side')).toBe(`<div class="st-side">${card}</div>`);
      }
      // 考勤卡这一班那一行只有要赶哪班车，几点下班、结果两格空着；也不提前写下一班。
      expect(blockIn(card, 'is-now')).toContain(`<td class="mono">${toClock(each.line)}</td><td></td><td></td></tr>`);
      expect(card).not.toContain(toClock(each.line + 20));
    },
    20_000,
  );

  it('同一班、第一步相同的两种结局：放的开头画出来逐字相同（赶上没有、几点下班、几颗星都不影响）', () => {
    const { world, state } = leadGame();
    const [first] = state.log;
    if (first === undefined) throw new Error('这一局是空的');
    // 另一种走法：头一步照样，后面什么都不做，等到强制下班。
    const start = play(world, initial(world), first.action);
    const rested = play(world, waitUntil(world, start, 120), act.break());
    const idle = play(world, waitUntil(world, rested, world.params.shift.hardStop), act.finish());
    const pages = [state, idle].map((final) => {
      const settlement = scoredSettle(world, final);
      const { outcome } = playedOutcome(settlement, world.params, { line: 200, book: bookWith(STARTED), notes: [NOTE] });
      const props = pageProps(settlement, world.params, { line: 200, record: outcome, next: 220, fresh: true });
      return { stamp: props.bus.stamp, fresh: render(<SettlementScreen {...props} />), told: afterClicks(props, [skip]) };
    });
    expect(pages.map(({ stamp }) => stamp)).toEqual(['caught', 'missed']);
    expect(pages[0]?.fresh).toBe(pages[1]?.fresh);
    expect(pages[0]?.told).not.toBe(pages[1]?.told);
  });

  it('你还完车的那一分钟盖章（几点下班、赶上没有，读屏软件不读），前一分钟还没有；结论还是不露出来', () => {
    for (const each of FRESH_CASES) {
      const props = freshProps(each, true);
      if (props.settlement.kind === 'failed') throw new Error('这一局应当有成绩');
      const { finishMinute: back, equivalentFinish } = props.settlement.you.score;
      expect(blocksIn(afterClicks(props, [scrub(back - 1)]), 'race-stamp')).toEqual([]);
      const html = afterClicks(props, [scrub(back)]);
      expect(blockIn(html, 'race-stamp-place'), each.label).toBe(
        `<div class="race-stamp-place" aria-hidden="true"><p class="race-stamp"><b>${toClock(equivalentFinish)}</b><span>${zhUi.bus.stamp[each.stamp]}</span></p></div>`,
      );
      expect(childrenOf(html, 'race-field').at(-1), each.label).toBe('race-stamp-place');
      for (const name of TOLD_CLASSES) expect(blocksIn(html, name), name).toEqual([]);
      // 考勤卡上还是只有前两班打过的格子。
      expect(blocksIn(html, 'st-card-hit').map(wordsIn), each.label).toEqual(STARTED.punches.map((punch) => toClock(punch.finish ?? 0)));
    }
  });

  it('桌面的颜色跟着放到的那一分钟；还没记下这一次时右边是空的', () => {
    const { settlement, params } = pageOf(leadGame());
    const props = pageProps(settlement, params, { fresh: true });
    const start = render(<SettlementScreen {...props} />);
    expect(start).toContain(`<div class="st-top" style="background:${lightAt(0)}">`);
    expect(blockIn(start, 'st-side')).toBe('<div class="st-side"></div>');
    expect(afterClicks(props, [scrub(90)])).toContain(`<div class="st-top" style="background:${lightAt(90)}">`);
    expect(lightAt(90)).not.toBe(lightAt(0));
  });

  it('跳到结尾就给结论，和从主界面回来看结算画出来的一样', () => {
    for (const each of FRESH_CASES) {
      expect(afterClicks(freshProps(each, true), [skip]), each.label).toBe(render(<SettlementScreen {...freshProps(each, false)} />));
    }
  });
});

// ---------------------------------------------------------------------------
// 7. 点下去
// ---------------------------------------------------------------------------

describe('点下去', () => {
  const game = dndGame();
  const settlement = scoredSettle(game.world, game.state);
  const { params } = game.world;
  const last = cardOf(evenGame().world, evenGame().state);
  const { outcome } = playedOutcome(settlement, params, { line: 240, notes: [NOTE] });
  const props = pageProps(settlement, params, { line: 240, last, record: outcome, next: 260 });
  const whole = render(<SettlementScreen {...props} />);
  const stageOf = (html: string): string => blockIn(html, 'st-stage');
  /** 去掉左边那张纸和桌面的颜色，剩下的整页。 */
  const rest = (html: string): string => html.replace(stageOf(html), '').replace(/ style="background:[^"]*"/, '');

  it('再放一遍：从 08:30 放起，只剩跳到结尾那个按钮；结论、考勤卡、按钮和下面几块照旧，不再藏', () => {
    const html = afterClicks(props, [again]);
    expect(wordsIn(blockIn(html, 'race-clock'))).toBe('08:30');
    expect(wordsIn(blockIn(html, 'race-controls'))).toBe(zhUi.replay.skip);
    expect(blocksIn(html, 'route-map')).toEqual([]);
    expect(rest(html)).toBe(rest(whole));
    // 再跳到结尾，回到原来的样子。
    expect(afterClicks(props, [again, skip])).toBe(whole);
  });

  it('再放一遍放到你还完车，章照样盖一次；拖着看的时候不盖', () => {
    const back = settlement.you.score.finishMinute;
    expect(blocksIn(afterClicks(props, [again, scrub(back)]), 'race-stamp')).toHaveLength(1);
    expect(blocksIn(afterClicks(props, [again, scrub(back - 1)]), 'race-stamp')).toEqual([]);
    expect(blocksIn(afterClicks(props, [scrub(back)]), 'race-stamp')).toEqual([]);
  });

  it('拖进度条：图换成那一分钟的，钟、桌面颜色跟着，多一个看整天的按钮，没有看哪几条线的切换；看整天就回到原来的样子', () => {
    const html = afterClicks(props, [scrub(60)]);
    expect(wordsIn(blockIn(html, 'race-clock'))).toBe('09:30');
    expect(html).toContain(`<div class="st-top" style="background:${lightAt(60)}">`);
    expect(blockIn(html, 'race-scrub')).toContain('value="60"');
    expect(wordsIn(blockIn(html, 'race-whole'))).toBe(zhUi.replay.whole);
    expect(blocksIn(html, 'st-shown')).toEqual([]);
    expect(blocksIn(html, 'route-map')).toEqual([]);
    expect(rest(html)).toBe(rest(whole));
    expect(afterClicks(props, [scrub(60), scrub(null)])).toBe(whole);
  });

  it.each(['last', 'veteran', 'novice', 'oracle'] as const)('换对手（%s）：按钮、跑道、差几分钟、轨迹图和只看谁都换成它；别的不动', (rival) => {
    const html = afterClicks(props, [pick(rival)]);
    const card = rival === 'last' ? last : settlement[rival];
    expect(switchIn(html, 'data-rival').filter(([, pressed]) => pressed)).toEqual([[rival, true, text[rival]]]);
    expect(wordsIn(blockIn(html, 'race-gap'))).toBe(
      versusText(card.score.equivalentFinish - settlement.you.score.equivalentFinish, rival, zhUi),
    );
    expect(blockIn(html, 'route-map')).toBe(
      render(<RouteMap logs={{ you: settlement.you.log, rival: card.log }} params={params} shown="both" rival={rival} stamp={null} />),
    );
    expect(switchIn(html, 'data-shown').at(-1)).toEqual(['rival', false, text.shownRival(text[rival])]);
    expect(rest(html)).toBe(rest(whole));
  });

  it('拖到头再换成下班早的对手：这一天变短了，停在新的尽头，和换了再拖过去画的一样；放着的时候也是', () => {
    // 和上一局比放到 286（13:16，它还完车）；老手 157 就还完了车，和它比放到你还完车的 205（11:55）。你罚了 45 分钟，合 12:40。
    const { finishMinute, equivalentFinish } = settlement.you.score;
    expect([finishMinute, equivalentFinish]).toEqual([205, 250]);
    expect([last.score.finishMinute, settlement.veteran.score.finishMinute]).toEqual([286, 157]);
    const far = afterClicks(props, [scrub(286)]);
    expect(wordsIn(blockIn(far, 'race-clock'))).toBe('13:16');
    const html = afterClicks(props, [scrub(286), pick('veteran')]);
    expect(wordsIn(blockIn(html, 'race-clock'))).toBe('11:55');
    const bar = blockIn(html, 'race-scrub');
    for (const part of ['max="205"', 'value="205"', 'aria-valuetext="11:55"']) expect(bar).toContain(part);
    expect(blocksIn(html, 'race-num').map(wordsIn)).toEqual(['12:40', '11:07']);
    expect(html).toContain(`<div class="st-top" style="background:${lightAt(205)}">`);
    expect(html).toBe(afterClicks(props, [pick('veteran'), scrub(205)]));
    const fresh = { ...props, fresh: true };
    expect(afterClicks(fresh, [scrub(286), pick('veteran')])).toBe(afterClicks(fresh, [pick('veteran'), scrub(205)]));
  });

  it('放着的时候换对手：图上的对手、写的话都换成它，还是在放，结论还是不露出来', () => {
    const fresh = { ...props, fresh: true };
    const html = afterClicks(fresh, [scrub(60), pick('novice')]);
    const race = raceOf(settlement.you, settlement.novice, 'novice', settlement.vips, 240, params, floorGeometry(params));
    expect(wordsIn(blockIn(html, 'race-gap'))).toBe(raceText(race, 60, 'novice', zhUi));
    expect(html).toContain(`aria-label="${zhUi.replay.mapLabel(text.novice)}"`);
    expect(blocksIn(html, 'race-skip')).toHaveLength(1);
    expect(blocksIn(html, 'st-result')).toEqual([]);
  });

  it.each(['both', 'you', 'rival'] as const)('看哪几条线（%s）：轨迹图照它画，按钮按下；换了对手也留着', (shown) => {
    // 从两条都看点起，先换成别的，点"两条都看"才看得出变化。
    const before = shown === 'both' ? [show('you')] : [];
    const html = afterClicks(props, [...before, show(shown)]);
    const drawn = (rival: 'last' | 'oracle'): string =>
      render(
        <RouteMap
          logs={{ you: settlement.you.log, rival: rival === 'last' ? last.log : settlement.oracle.log }}
          params={params}
          shown={shown}
          rival={rival}
          stamp={null}
        />,
      );
    expect(blockIn(html, 'route-map')).toBe(drawn('last'));
    expect(switchIn(html, 'data-shown').filter(([, pressed]) => pressed).map(([value]) => value)).toEqual([shown]);
    expect(blockIn(afterClicks(props, [...before, show(shown), pick('oracle')]), 'route-map')).toBe(drawn('oracle'));
    expect(rest(html)).toBe(rest(whole));
  });

  it('回到班次、再来一班、再玩这一局、回首页的按钮只挂了 onClick，就是传进来的回调；复制链接收到 onCopyLink、复制挑战收到 onCopyChallenge', () => {
    const mine: SettlementScreenProps = {
      ...props,
      onBack: () => undefined,
      onReplay: () => undefined,
      onNewShift: () => undefined,
      onHome: () => undefined,
      onCopyLink: () => Promise.resolve(true),
      onCopyChallenge: () => Promise.resolve(false),
    };
    const tree = callInRender(SettlementScreen, mine);
    const cases = [
      ['st-back', mine.onBack],
      ['st-replay', mine.onReplay],
      ['st-new', mine.onNewShift],
      ['st-home', mine.onHome],
    ] as const;
    for (const [name, callback] of cases) {
      const [button, ...more] = withClass(tree, name);
      if (button === undefined || more.length > 0) throw new Error(`${name} 应当正好一个`);
      expect(Object.keys(propsOf(button)).filter((key) => /^on[A-Z]/.test(key)), name).toEqual(['onClick']);
      expect(propsOf(button).onClick, name).toBe(callback);
    }
    expect(propsOf(onlyElement(tree, CopyLink)).onCopy).toBe(mine.onCopyLink);
    expect(propsOf(onlyElement(tree, CopyLink)).onCopyChallenge).toBe(mine.onCopyChallenge);
  });

  it('结论的标题和左边那张纸的标题都挂了 ref，tabIndex 为 -1：放的时候、露出结论时焦点落在它们上面', () => {
    const tree = callInRender(SettlementScreen, props);
    expect(propsOf(onlyElement(tree, RaceStage)).headingRef).toEqual({ current: null });
    expect(blockIn(whole, 'st-result')).toContain('"><h2 tabindex="-1">');
    expect(blockIn(whole, 'race-top')).toContain(`<h2 tabindex="-1">${zhUi.replay.title}</h2>`);
    // 放着的时候整页只有左边那张纸的标题和考勤卡的标题。
    const fresh = render(<SettlementScreen {...props} fresh />);
    expect([...fresh.matchAll(/<h2[^>]*>/g)].map(([tag]) => tag)).toEqual(['<h2 tabindex="-1">', '<h2>']);
  });
});

describe('看哪几条线的切换（ShownSwitch）', () => {
  it.each(['both', 'you', 'rival'] as const)('shown 为 %s 时那个按钮按下，别的没按下', (shown) => {
    const html = render(<ShownSwitch shown={shown} rival="novice" onShow={ignore} />);
    expect(switchIn(html, 'data-shown').map(([value, pressed]) => [value, pressed])).toEqual([
      ['both', shown === 'both'],
      ['you', shown === 'you'],
      ['rival', shown === 'rival'],
    ]);
  });

  it('只看对手的那个按钮写对手的名字，另两个不变', () => {
    const texts = (rival: Rival): string[] =>
      switchIn(render(<ShownSwitch shown="both" rival={rival} onShow={ignore} />), 'data-shown').map(([, , label]) => label);
    expect(texts('last')).toEqual([text.shownBoth, text.shownYou, '只看上一局']);
    expect(texts('veteran')).toEqual([text.shownBoth, text.shownYou, '只看老手']);
    expect(texts('novice')).toEqual([text.shownBoth, text.shownYou, '只看新手']);
    expect(texts('oracle')).toEqual([text.shownBoth, text.shownYou, '只看全知']);
  });

  it('每个按钮只挂了 onClick，一调用就把它那个值交给 onShow，正好一次', () => {
    for (const option of ['both', 'you', 'rival'] as const) {
      const shown: RouteShown[] = [];
      const tree = callInRender(ShownSwitch, { shown: 'both', rival: 'novice', onShow: (value: RouteShown) => shown.push(value) });
      const button = elementsIn(tree).find((element) => element.type === 'button' && propsOf(element)['data-shown'] === option);
      if (button === undefined) throw new Error(`没有 ${option} 那个按钮`);
      expect(Object.keys(propsOf(button)).filter((key) => /^on[A-Z]/.test(key))).toEqual(['onClick']);
      const onClick = propsOf(button).onClick;
      if (typeof onClick !== 'function') throw new Error('onClick 不是函数');
      onClick();
      expect(shown).toEqual([option]);
    }
  });
});

// ---------------------------------------------------------------------------
// 8. 接线：焦点、放回放、动画，服务端渲染看不到
// ---------------------------------------------------------------------------

describe('去结算页的按钮和开新的一班', () => {
  it('动作栏：班次结束以后"看结算"只挂了 onClick，就是 onSettlement，还挂了 ref；主界面把 onSettlement 原样交给动作栏', () => {
    const world = controlledWorld({ 1201: stayover() });
    const ended = play(world, waitUntil(world, play(world, waitUntil(world, initial(world), 120), act.break()), 510), act.finish());
    const view = observe(world, ended);
    const onSettlement = (): void => undefined;
    const base = { view, params: world.params, onSelect: (_action: Action) => undefined, onCancel: ignore, onConfirm: ignore };
    const [button, ...more] = withClass(callInRender(ActionBar, { ...base, preview: null, onSettlement }), 'ab-settle');
    if (button === undefined || more.length > 0) throw new Error('"看结算"应当正好一个');
    expect(Object.keys(propsOf(button)).filter((key) => /^on[A-Z]/.test(key))).toEqual(['onClick']);
    expect(propsOf(button).onClick).toBe(onSettlement);
    expect(propsOf(button).ref).toEqual({ current: null });
    const screen = callInRender(ShiftScreen, { ...base, before: null, line: LINE, selected: null, onSettlement });
    expect(propsOf(onlyElement(screen, ActionBar)).onSettlement).toBe(onSettlement);
  });

  it('主界面的游戏名挂了 ref、tabIndex 为 -1（开新的一班时取得焦点）；画出来是 <h1 tabindex="-1">', () => {
    const world = controlledWorld({ 1201: stayover() });
    const props = {
      view: observe(world, initial(world)),
      before: null,
      params: world.params,
      selected: null,
      line: LINE,
      onSelect: (_action: Action) => undefined,
      onCancel: ignore,
      onConfirm: ignore,
    };
    const heading = propsOf(onlyElement(callInRender(ShiftScreen, props), 'h1'));
    expect(heading.tabIndex).toBe(-1);
    expect(heading.ref).toEqual({ current: null });
    expect(render(<ShiftScreen {...props} />)).toContain(`<h1 tabindex="-1">${zhUi.title}</h1>`);
  });
});

const SETTLEMENT_WIRING: readonly (readonly [string, string])[] = [
  ['有成绩、刚下班才先放', 'useState(fresh && scored !== null);'],
  ['不放的一开始就给结论', 'const [told, setTold] = useState(!playing);'],
  ['放的从 0 分钟起，不放的看整天', 'useState<number | null>(playing ? 0 : null);'],
  ['没在放就不走时间', 'if (!playing || race === null) return undefined;'],
  ['头一遍、系统设了减少动态效果就直接给结论', 'if (!told && prefersStill()) { end(true); return undefined; }'],
  ['从头放，放完停一会儿', 'let before = -1; return startTicker(msAt(race.table, race.end) + HOLD_MS, (ms) => { const now = minuteAtMs(race.table, ms);'],
  ['你做完一间响一下', "if (doneBy(race.you, now) > doneBy(race.you, before)) play('room');"],
  ['盖章那一下按赶上没有响两种声音', "if (before < race.you.back && race.you.back <= now) play(bus.stamp === 'caught' ? 'punch' : 'away');"],
  ['每一帧记住放到哪儿，画那一分钟', 'before = now; setMinute(now); }, () => end(false)); }, [playing, race]);'],
  [
    '放完：记下章的位置（跳过的、再放一遍的不记），停下，给结论，看整天；再放一遍放完的留住控件的高度',
    "landing.current = skipped || told ? null : boxOf(rootRef.current?.querySelector('.race-stamp')); setPlaying(false); setTold(true); if (told) goTo(null); else setMinute(null);",
  ],
  ['正在放的时候按 Esc 跳到结尾，放完不听', 'useEffect(() => (playing ? watchEscape(() => end(true)) : undefined), [playing]);'],
  [
    '章从图上飞进结论，考勤卡打上这一格，下面几块浮上来；没有章的位置就不放',
    "const from = landing.current; landing.current = null; if (!told || from === null || rootRef.current === null) return undefined; const heading = { target: '.st-result h2', from, to: boxOf(headingRef.current) }; return playMotion(rootRef.current, revealTracks(heading, '.st-card .is-now .st-card-hit', RISING)); }, [told]);",
  ],
  ['焦点：放的时候在左边那张纸的标题上，露出结论移到结论上', 'useEffect(() => { (told ? headingRef : stageRef).current?.focus(); }, [told]);'],
  ['结论的标题挂上 ref', '<ResultBlock settlement={settlement} bus={bus} params={params} headingRef={headingRef} />'],
  ['左边那张纸的标题挂上 ref', 'headingRef={stageRef}'],
  ['章盖上去的动画', "playMotion(ref.current, stampTracks('.race-stamp'))"],
  ['章的那一块挂上 ref', '<div className="race-stamp-place" ref={ref} aria-hidden="true">'],
  ['换成另一张图以前记下控件的高度', 'if ((next === null) !== (minute === null)) held.current = controlsTop(rootRef.current); setMinute(next);'],
  [
    '换了图以后页面跟着滚同样多',
    'const before = held.current; const after = controlsTop(rootRef.current); held.current = null; if (before !== null && after !== null) scrollDown(after - before); }, [minute === null]);',
  ],
  ['控件那一排的高度', "return root?.querySelector('.race-controls')?.getBoundingClientRect().top ?? null;"],
  ['拖进度条、看整天走 goTo', 'onMinute={goTo}'],
  ['再放一遍也走 goTo', 'onAgain={() => { goTo(0); setPlaying(true); }}'],
  ['整页挂上 ref', '<main className="settlement" ref={rootRef}>'],
];

const ACTION_BAR_WIRING: readonly (readonly [string, string])[] = [
  ['从结算页回来时焦点落在"看结算"上', 'useEffect(() => { if (ended) settleRef.current?.focus(); }, [ended]);'],
  ['"看结算"挂上 ref', 'ref={settleRef}'],
];

const SHIFT_SCREEN_WIRING: readonly (readonly [string, string])[] = [
  ['刚开的一班：日志是空的', 'const fresh = view.log.length === 0;'],
  ['开新的一班时焦点落在游戏名上', 'useEffect(() => { if (fresh) headingRef.current?.focus(); }, [fresh]);'],
  ['游戏名挂上 ref，能取得焦点', '<h1 tabIndex={-1} ref={headingRef}>'],
];

describe('接线（照源码查）', () => {
  it('结算页：先放一遍、放完给结论、章飞进去、焦点、控件的高度都接上了', () => {
    expect(missingWiring(settlementSource, SETTLEMENT_WIRING)).toEqual([]);
  });

  it('动作栏："看结算"画出来时取得焦点', () => {
    expect(missingWiring(actionBarSource, ACTION_BAR_WIRING)).toEqual([]);
  });

  it('主界面：开新的一班时游戏名取得焦点', () => {
    expect(missingWiring(shiftScreenSource, SHIFT_SCREEN_WIRING)).toEqual([]);
  });

  it('自检：几种写错的样子都会被抓到', () => {
    const settlementProblems = (source: string): string[] => missingWiring(source, SETTLEMENT_WIRING);
    const actionBarProblems = (source: string): string[] => missingWiring(source, ACTION_BAR_WIRING);
    const shiftScreenProblems = (source: string): string[] => missingWiring(source, SHIFT_SCREEN_WIRING);
    /** 说明、改哪个文件、查的函数、把哪一段（正好一处）换成什么。 */
    const broken: readonly (readonly [string, string, (source: string) => string[], string, string])[] = [
      ['从主界面回来也先放', settlementSource, settlementProblems, 'useState(fresh && scored !== null)', 'useState(scored !== null)'],
      ['放着就给结论', settlementSource, settlementProblems, 'useState(!playing)', 'useState(true)'],
      ['不理减少动态效果', settlementSource, settlementProblems, 'if (!told && prefersStill()) {', 'if (false) {'],
      ['再放一遍在减少动态效果时也直接跳过', settlementSource, settlementProblems, 'if (!told && prefersStill()) {', 'if (prefersStill()) {'],
      ['放完不停', settlementSource, settlementProblems, 'msAt(race.table, race.end) + HOLD_MS', 'msAt(race.table, race.end)'],
      ['换了对手不从头放', settlementSource, settlementProblems, '}, [playing, race]);', '}, [playing]);'],
      ['开工那一分钟做完的不响', settlementSource, settlementProblems, 'let before = -1;', 'let before = 0;'],
      ['响的是对手做完一间', settlementSource, settlementProblems, 'if (doneBy(race.you, now) > doneBy(race.you, before))', 'if (doneBy(race.rival, now) > doneBy(race.rival, before))'],
      ['没赶上也响打卡的声音', settlementSource, settlementProblems, "bus.stamp === 'caught' ? 'punch' : 'away'", "'punch'"],
      ['每一帧都响盖章的声音', settlementSource, settlementProblems, 'before < race.you.back && race.you.back <= now', 'race.you.back <= now'],
      ['放完当成跳过', settlementSource, settlementProblems, '() => end(false)', '() => end(true)'],
      ['跳过的也放飞进去的动画', settlementSource, settlementProblems, 'landing.current = skipped || told ? null :', 'landing.current = told ? null :'],
      ['放完不停在整天', settlementSource, settlementProblems, 'else setMinute(null);', ''],
      ['再放一遍放完不留住控件的高度', settlementSource, settlementProblems, 'if (told) goTo(null);', 'if (told) setMinute(null);'],
      ['放完了还听 Esc', settlementSource, settlementProblems, '(playing ? watchEscape(() => end(true)) : undefined)', 'watchEscape(() => end(true))'],
      ['Esc 只在头一次画出来时听一次', settlementSource, settlementProblems, ': undefined), [playing]);', ': undefined), []);'],
      ['焦点总在结论上', settlementSource, settlementProblems, '(told ? headingRef : stageRef).current?.focus();', 'headingRef.current?.focus();'],
      ['左边那张纸的标题没挂 ref', settlementSource, settlementProblems, 'headingRef={stageRef}', 'headingRef={null}'],
      ['拖进度条不留住控件的高度', settlementSource, settlementProblems, 'onMinute={goTo}', 'onMinute={setMinute}'],
      ['再放一遍不留住控件的高度', settlementSource, settlementProblems, 'goTo(0);', 'setMinute(0);'],
      ['每拖一下都滚一次', settlementSource, settlementProblems, '}, [minute === null]);', '}, [minute]);'],
      ['滚反了方向', settlementSource, settlementProblems, 'scrollDown(after - before)', 'scrollDown(before - after)'],
      ['回来时不取得焦点', actionBarSource, actionBarProblems, 'if (ended) settleRef.current?.focus();', ''],
      ['取得焦点的依赖写成空数组', actionBarSource, actionBarProblems, '}, [ended]);', '}, []);'],
      ['"看结算"没挂 ref', actionBarSource, actionBarProblems, 'ref={settleRef}', ''],
      ['开新的一班时不取得焦点', shiftScreenSource, shiftScreenProblems, 'if (fresh) headingRef.current?.focus();', ''],
      ['每画一次都取得焦点（依赖写错）', shiftScreenSource, shiftScreenProblems, '}, [fresh]);', '});'],
      ['做过动作也算刚开的一班', shiftScreenSource, shiftScreenProblems, 'view.log.length === 0', 'view.log.length >= 0'],
      ['游戏名没挂 ref', shiftScreenSource, shiftScreenProblems, '<h1 tabIndex={-1} ref={headingRef}>', '<h1 tabIndex={-1}>'],
    ];
    for (const [label, source, problemsOf, search, replace] of broken) {
      expect(source.split(search).length - 1, `${label}：源码里正好有一处`).toBe(1);
      expect(problemsOf(source.split(search).join(replace)), label).not.toEqual([]);
    }
  });
});
