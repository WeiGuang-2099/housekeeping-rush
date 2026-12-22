/**
 * 画结算页的测试共用的（tests/ui-settlement-render.test.tsx、tests/ui-settlement.property.test.tsx、
 * tests/ui-settlement-events.test.tsx、tests/ui-settlement-events.property.test.tsx）：照 App 的样子给结算页拼属性，从画出来的 HTML 里读东西。
 *
 * 1. 属性（pageProps）：结算数据和 params 是一班的，别的照 App.tsx：赶没赶上由 busResult 从要赶的那班车算；六个回调什么也不做。
 *    没写明的是：要赶 LINE 那班车，没有上一局，事后看还没算好，还没记下这一次，下一班还没挑好，不是刚下班（直接给结论）。
 *    记下的这一次（playedOutcome）和 App 一样由 records.ts 的 addPlay 记进一本成绩簿，默认是空的：第一次玩完，打第一张卡的第一格。
 * 2. 读 HTML：react-dom/server 画出来的标签都成对，只有 VOID 里的几种不成对。blockIn 按标签配对取一块，成绩表、说明、事后看、切换、
 *    轨迹图上的记号各有一个函数，按出现的顺序给。轨迹图的记号类名只分你（is-you）和对手（is-rival），data-side 写是谁，两样对不上
 *    就抛错。
 * 3. 点下去（afterClicks）：服务端渲染没有事件，也不执行 effect，但组件在自己的渲染里改自己的状态时，React 会马上拿新的状态再画
 *    一遍（渲染期更新，浏览器和服务端一样）。所以在一个探针组件的渲染里把 SettlementScreen 当函数调，每画一遍点一下，全点完的
 *    那一遍就是点完以后的样子。每一下（Click）从那一刻的元素树里找到回调来调，和真的点那个按钮、拖那根条走的是同一条路。
 */

import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Minute, Params } from '../../src/engine';
import { busResult, type BusResult } from '../../src/ui/bus';
import { punchOf, type Card } from '../../src/ui/card';
import { writeMoves } from '../../src/ui/moves';
import type { Note } from '../../src/ui/notes';
import { RaceStage, RivalSwitch, type RaceStageProps, type RivalSwitchProps } from '../../src/ui/RaceStage';
import { addPlay, EMPTY_BOOK, playResultOf, type PlayOutcome, type RecordBook, type RecordKey } from '../../src/ui/records';
import type { Rival, RouteShown } from '../../src/ui/route';
import type { ScoreCard, ScoredSettlement, Settlement } from '../../src/ui/settlement';
import { SettlementScreen, ShownSwitch, type SettlementScreenProps, type ShownSwitchProps } from '../../src/ui/SettlementScreen';
import { onlyElement, propsOf } from './probe';
import { scoredSettle, type Game } from './settlement';

/** 没写明时今天要赶的车：16:00。 */
export const LINE: Minute = 450;

/** 不做任何事的回调：服务端渲染不会调用它们。 */
export const ignore = (): void => undefined;
export const copyNothing = (): Promise<boolean> => Promise.resolve(false);

/** 结算页上可以换的几样，含义和没写明时是什么见文件开头第 1 条。 */
export interface PageOptions {
  readonly line?: Minute;
  readonly last?: ScoreCard | null;
  readonly hindsight?: SettlementScreenProps['hindsight'];
  readonly record?: PlayOutcome | null;
  readonly next?: Minute | null;
  readonly fresh?: boolean;
}

/** 结算页的全部属性（文件开头第 1 条）。 */
export function pageProps(settlement: Settlement, params: Params, options: PageOptions = {}): SettlementScreenProps {
  const { line = LINE, last = null, hindsight = null, record = null, next = null, fresh = false } = options;
  return {
    settlement,
    params,
    bus: busResult(settlement, line, params),
    last,
    hindsight,
    record,
    next,
    fresh,
    onBack: ignore,
    onReplay: ignore,
    onNewShift: ignore,
    onHome: ignore,
    onCopyLink: copyNothing,
    onCopyChallenge: copyNothing,
  };
}

/** 结算数据画成结算页。 */
export function pageHtml(settlement: Settlement, params: Params, options: PageOptions = {}): string {
  return renderToStaticMarkup(<SettlementScreen {...pageProps(settlement, params, options)} />);
}

/** 一个局面的结算页：结算数据、params 和画出来的 HTML。 */
export interface Page {
  readonly settlement: ScoredSettlement;
  readonly params: Params;
  readonly html: string;
}

/** 局面结束以后的结算页。 */
export function pageOf(game: Game, options: PageOptions = {}): Page {
  const settlement = scoredSettle(game.world, game.state);
  const { params } = game.world;
  return { settlement, params, html: pageHtml(settlement, params, options) };
}

/** 记成绩时的身份：测试里都是这一班。 */
export const PLAY_KEY: RecordKey = { seed: 'settle', tier: 'standard', version: '1.0000abcd' };

/** 记下这一次时可以换的几样：要赶的车、记以前的成绩簿、能给的留言卡、存没存进去。 */
export interface PlayedOptions {
  readonly line?: Minute;
  readonly book?: RecordBook;
  readonly notes?: readonly Note[];
  readonly saved?: boolean;
}

/** 记下这一次（文件开头第 1 条）：结算页要的 outcome，和记了以后的成绩簿。 */
export function playedOutcome(
  settlement: Settlement,
  params: Params,
  { line = LINE, book = EMPTY_BOOK, notes = [], saved = true }: PlayedOptions = {},
): { readonly outcome: PlayOutcome; readonly book: RecordBook } {
  const bus: BusResult = busResult(settlement, line, params);
  const finished = { result: playResultOf(settlement), punch: punchOf(bus), moves: writeMoves(settlement.you.log), notes };
  const added = addPlay(book, PLAY_KEY, finished, params);
  return { outcome: { ...added.outcome, saved }, book: added.book };
}

/** 只有这张考勤卡的成绩簿：打过几格，还没玩过这一班。 */
export function bookWith(card: Card): RecordBook {
  return { ...EMPTY_BOOK, card };
}

// ---------------------------------------------------------------------------
// 点下去（文件开头第 3 条）
// ---------------------------------------------------------------------------

/** 点一下：从这一刻的元素树里找到那个回调，调它。 */
export type Click = (tree: ReactNode) => void;

/** 依次点下去以后的结算页，画成 HTML。一下都没改状态的（等于没点）抛错。 */
export function afterClicks(props: SettlementScreenProps, clicks: readonly Click[]): string {
  let renders = 0;
  function Probe() {
    const tree = SettlementScreen(props);
    clicks[renders]?.(tree);
    renders += 1;
    return tree;
  }
  const html = renderToStaticMarkup(<Probe />);
  if (renders !== clicks.length + 1) throw new Error(`点了 ${clicks.length} 下，只画了 ${renders} 遍`);
  return html;
}

/** 元素树里左边那张纸（RaceStage）收到的属性。判负的结算页没有它。 */
export function stageIn(tree: ReactNode): RaceStageProps {
  return propsOf(onlyElement(tree, RaceStage)) as unknown as RaceStageProps;
}

/** 跳到结尾、再放一遍、拖到第几分钟（null 是看整天）、换对手、换看哪几条线。 */
export const skip: Click = (tree) => stageIn(tree).onSkip();
export const again: Click = (tree) => stageIn(tree).onAgain();
export const scrub =
  (minute: Minute | null): Click =>
  (tree) =>
    stageIn(tree).onMinute(minute);
export const pick =
  (rival: Rival): Click =>
  (tree) =>
    stageIn(tree).onRival(rival);
export const show =
  (shown: RouteShown): Click =>
  (tree) =>
    (propsOf(onlyElement(stageIn(tree).switches, ShownSwitch)) as unknown as ShownSwitchProps).onShow(shown);

/** 判负的结算页没有 RaceStage，两排切换直接在页面上。 */
export const pickFailed =
  (rival: Rival): Click =>
  (tree) =>
    (propsOf(onlyElement(tree, RivalSwitch)) as unknown as RivalSwitchProps).onRival(rival);
export const showFailed =
  (shown: RouteShown): Click =>
  (tree) =>
    (propsOf(onlyElement(tree, ShownSwitch)) as unknown as ShownSwitchProps).onShow(shown);

// ---------------------------------------------------------------------------
// 从 HTML 里读
// ---------------------------------------------------------------------------

/** 没有结束标签的元素。 */
const VOID = new Set(['col', 'input', 'br', 'img', 'hr']);

/** html 里类名含 name 的那几块（连同自己的标签），按出现的顺序；一块套着一块时都给。 */
export function blocksIn(html: string, name: string): string[] {
  const tags = [...html.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g)];
  const blocks: string[] = [];
  tags.forEach((start, index) => {
    const [whole, closing, tag = '', attributes = '', selfClosing] = start;
    const classes = /\bclass="([^"]*)"/.exec(attributes)?.[1]?.split(' ') ?? [];
    if (closing !== '' || !classes.includes(name)) return;
    if (selfClosing === '/' || VOID.has(tag)) {
      blocks.push(whole);
      return;
    }
    let depth = 0;
    for (const each of tags.slice(index)) {
      if (each[4] === '/' || VOID.has(each[2] ?? '')) continue;
      depth += each[1] === '/' ? -1 : 1;
      if (depth === 0) {
        blocks.push(html.slice(start.index, each.index + each[0].length));
        return;
      }
    }
    throw new Error(`HTML：${whole} 没有结束`);
  });
  return blocks;
}

/** html 里唯一一块类名含 name 的；没有或者不止一块就抛错。 */
export function blockIn(html: string, name: string): string {
  const [block, ...more] = blocksIn(html, name);
  if (block === undefined || more.length > 0) throw new Error(`${name} 应当正好一块，实际有 ${block === undefined ? 0 : more.length + 1} 块`);
  return block;
}

/** 去掉标签剩下的字；标签之间不加空格。 */
export function wordsIn(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

/** 块里每个 <p> 里的 HTML，按出现的顺序。 */
export function paragraphsIn(html: string): string[] {
  return [...html.matchAll(/<p(?: [^>]*)?>([\s\S]*?)<\/p>/g)].map((match) => match[1] ?? '');
}

/** names 这几块在 html 里头一次出现的先后（按类名）；缺了哪块抛错。 */
export function orderIn(html: string, names: readonly string[]): string[] {
  const places = names.map((name) => {
    const at = html.search(new RegExp(`class="(?:[^"]* )?${name}(?: [^"]*)?"`));
    if (at < 0) throw new Error(`没有 ${name} 那一块`);
    return { name, at };
  });
  return places.sort((a, b) => a.at - b.at).map(({ name }) => name);
}

/** 成绩表一行里面的 HTML。 */
export function rowOf(html: string, name: string): string {
  const match = new RegExp(`<tr class="st-row" data-row="${name}">([\\s\\S]*?)</tr>`).exec(html);
  if (match?.[1] === undefined) throw new Error(`成绩表里没有 ${name} 那一行`);
  return match[1];
}

/** 成绩表一行里一边的那一格里面的 HTML（不去标签）。 */
export function rawCellOf(html: string, name: string, side: string): string {
  const match = new RegExp(`<td data-side="${side}">([\\s\\S]*?)</td>`).exec(rowOf(html, name));
  if (match?.[1] === undefined) throw new Error(`${name} 那一行没有 ${side} 那一格`);
  return match[1];
}

/** 成绩表一行里一边的那一格里的字。 */
export function cellOf(html: string, name: string, side: string): string {
  return wordsIn(rawCellOf(html, name, side));
}

/** 成绩表的行，按出现的顺序。 */
export function rowsIn(html: string): string[] {
  return [...html.matchAll(/<tr class="st-row" data-row="(\w+)">/g)].map((match) => match[1] ?? '');
}

/** 表下的说明，按出现的顺序。 */
export function notesIn(html: string): string[] {
  return blocksIn(html, 'st-note').map(wordsIn);
}

/** 事后看那一块里面的 HTML（不含那一块自己的标签）。 */
export function hindsightIn(html: string): string {
  return blockIn(html, 'st-hindsight').replace(/^<section class="st-hindsight">|<\/section>$/g, '');
}

/** 事后看列出的几步：每项两行的字。 */
export function momentsIn(html: string): (readonly [string, string])[] {
  const pattern = /<li class="st-moment"><span class="st-moment-did">([^<]*)<\/span><span class="st-moment-advice">([^<]*)<\/span><\/li>/g;
  return [...html.matchAll(pattern)].map((match) => [match[1] ?? '', match[2] ?? ''] as const);
}

/** 一排切换里按钮的（值、是否按下、字），按出现的顺序。 */
export function switchIn(html: string, attribute: 'data-rival' | 'data-shown'): (readonly [string, boolean, string])[] {
  const pattern = new RegExp(`<button type="button" class="st-button" ${attribute}="(\\w+)" aria-pressed="(\\w+)">([^<]*)</button>`, 'g');
  return [...html.matchAll(pattern)].map((match) => [match[1] ?? '', match[2] === 'true', match[3] ?? ''] as const);
}

/** 轨迹图上一个记号是谁的：data-side 写的，类名只分你和对手，对不上就抛错（文件开头第 2 条）。 */
function sideOf(tone: string | undefined, side: string | undefined): string {
  if (tone === undefined || side === undefined || (tone === 'you') !== (side === 'you')) {
    throw new Error(`轨迹图：类名是 ${tone ?? '没有'}，data-side 是 ${side ?? '没有'}`);
  }
  return side;
}

export interface KnotSeen {
  readonly side: string;
  /** 到下班也没做完的虚线圈（is-unfinished）。 */
  readonly unfinished: boolean;
  readonly room: number;
  readonly title: string;
  /** 结里写的数字；虚线圈不写，是 null。 */
  readonly order: number | null;
}

/** 图上的结，按出现的顺序。 */
export function knotsIn(html: string): KnotSeen[] {
  const pattern =
    /<g class="rm-knot is-(\w+)( is-unfinished)?" data-side="(\w+)" data-room="(\d+)"><title>([^<]*)<\/title><circle[^>]*><\/circle>(?:<text class="rm-knot-order"[^>]*>(\d+)<\/text>)?<\/g>/g;
  return [...html.matchAll(pattern)].map((match) => ({
    side: sideOf(match[1], match[3]),
    unfinished: match[2] !== undefined,
    room: Number(match[4]),
    title: match[5] ?? '',
    order: match[6] === undefined ? null : Number(match[6]),
  }));
}

export interface CrossSeen {
  readonly side: string;
  readonly room: number;
  readonly cause: string;
  readonly title: string;
}

/** 图上的叉：哪一边、房号、原因、提示文字。 */
export function crossesIn(html: string): CrossSeen[] {
  const pattern =
    /<g class="rm-cross is-(\w+)" data-side="(\w+)" data-room="(\d+)" data-cause="(\w+)"><title>([^<]*)<\/title><path d="[^"]*"><\/path><\/g>/g;
  return [...html.matchAll(pattern)].map((match) => ({
    side: sideOf(match[1], match[2]),
    room: Number(match[3]),
    cause: match[4] ?? '',
    title: match[5] ?? '',
  }));
}

export interface WaitSeen {
  readonly side: string;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly title: string;
}

/** 图上的等待圆点。 */
export function waitsIn(html: string): WaitSeen[] {
  const pattern =
    /<circle class="rm-wait is-(\w+)" data-side="(\w+)" cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"><title>([^<]*)<\/title><\/circle>/g;
  return [...html.matchAll(pattern)].map((match) => ({
    side: sideOf(match[1], match[2]),
    x: Number(match[3]),
    y: Number(match[4]),
    r: Number(match[5]),
    title: match[6] ?? '',
  }));
}

/** 图上的线：哪一边、points、提示文字。 */
export function linesIn(html: string): { readonly side: string; readonly points: string; readonly title: string }[] {
  const pattern = /<polyline class="rm-line is-(\w+)" data-side="(\w+)" points="([^"]*)"><title>([^<]*)<\/title><\/polyline>/g;
  return [...html.matchAll(pattern)].map((match) => ({
    side: sideOf(match[1], match[2]),
    points: match[3] ?? '',
    title: match[4] ?? '',
  }));
}

/** 图例：每一项的记号和字。 */
export function legendIn(html: string): (readonly [string, string])[] {
  return [...html.matchAll(/<span class="rm-legend-item" data-mark="([\w-]+)"><svg[\s\S]*?<\/svg>([^<]*)<\/span>/g)].map(
    (match) => [match[1] ?? '', match[2] ?? ''] as const,
  );
}

/** 轨迹图上盖的章（违规、判负）；没盖为 null。 */
export function stampIn(html: string): string | null {
  return blocksIn(html, 'rm-stamp')[0] ?? null;
}
