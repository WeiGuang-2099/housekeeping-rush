/**
 * 首页（src/ui/HomeScreen.tsx）和"怎么玩"（src/ui/Guide.tsx）画出来的样子：派房单的表头（四格、难度那一格能选和不能选
 * 两种、开工）、三档的说明、开场那一段，"怎么玩"的三行（时间轴和竖的时间表、三种房间和图例、须知），数字都从 params 读
 * （ODD_PARAMS 也跑）；点击这条路；接线。三种房间下面的客人类型（format.ts 的 clueLines）：每种房画在哪、三档和 ODD_PARAMS
 * 钉住中文、"几成"的写法两侧、用测试语言画没有中文。上次成绩（关口以后的第 3 批）：没有记录不画；这一班玩过、只在旧版本玩过、没玩过三种
 * 写在表头下面、开场前面，下面一句成绩只存在这个浏览器里；考勤卡打过了，中间再写一句几比几；用测试语言画没有中文。
 *
 * 今天要赶的车（line）由 App 交进来，这里随手给一班（LINE）：下班那一格、"怎么玩"的小旗和时间表写的都是它，别的数从参数读。
 */

import type { FormEvent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import homeSource from '../src/ui/HomeScreen.tsx?raw';
import { zhUi } from '../src/content/zh/ui';
import { PARAMS, toClock, type Minute, type Params, type RoomKind, type Tier } from '../src/engine';
import type { Card } from '../src/ui/card';
import { ICON_INSET, ICON_SIZE, ID_BASELINE, TAG_BASELINE, TEXT_INSET } from '../src/ui/FloorPlan';
import { ROOM_HEIGHT, ROOM_WIDTH } from '../src/ui/floorGeometry';
import {
  clueLines,
  entryText,
  flagText,
  guideNotes,
  guideRoomText,
  homeFacts,
  homeRecordText,
  messLeanText,
  stayClueText,
  tallyText,
  tierNote,
} from '../src/ui/format';
import { Guide, sampleRooms } from '../src/ui/Guide';
import { HomeScreen, TIERS as HOME_TIERS } from '../src/ui/HomeScreen';
import { StatusIcon } from '../src/ui/icons';
import { clueHints, shiftOutline, type MessLean } from '../src/ui/outline';
import type { HomeRecord } from '../src/ui/records';
import { percentOf } from '../src/ui/timelineModel';
import { inTestLanguage, TEST_UI } from './helpers/language';
import { ODD_PARAMS } from './helpers/params';
import { TIERS } from './helpers/play';
import { callInRender, elementsIn, missingWiring, onlyElement, propsOf, withClass } from './helpers/probe';
import { chineseIn } from './helpers/source';

const ignore = (): void => undefined;

/** 三档加 ODD_PARAMS：ODD_PARAMS 的楼层、房间数、分钟数和份数都和三档不同，查数字是不是从参数读的。 */
const PARAM_SETS = [...TIERS.map((tier) => [tier, PARAMS[tier]] as const), ['ODD_PARAMS', ODD_PARAMS] as const];

/** 今天要赶的车：15:40 的那班，和三档、ODD_PARAMS 里的每个钟点都不同，写错成别的时刻看得出来。 */
const LINE: Minute = 430;

interface HomeExtras {
  readonly record?: HomeRecord | null;
  readonly card?: Card | null;
  readonly saved?: boolean;
  readonly line?: Minute;
}

function homeHtml(
  params: Params,
  picking: boolean,
  { record = null, card = null, saved = true, line = LINE }: HomeExtras = {},
): string {
  return renderToStaticMarkup(
    <HomeScreen params={params} line={line} picking={picking} record={record} card={card} saved={saved} onPick={ignore} onStart={ignore} />,
  );
}

function guideHtml(params: Params, line: Minute = LINE): string {
  return renderToStaticMarkup(<Guide params={params} line={line} />);
}

/** 首页表头的表单（不含 form 标签本身）。 */
function formOf(html: string): string {
  const match = /<form class="home-start">([\s\S]*)<\/form>/.exec(html);
  if (match?.[1] === undefined) throw new Error('首页没有开工的表单');
  return match[1];
}

/** 表头里四格后面的部分：难度那一格和开工按钮。 */
function afterFacts(form: string): string {
  const end = form.indexOf('</dl>');
  if (end === -1) throw new Error('表头没有那四格');
  return form.slice(end + '</dl>'.length);
}

/** 照 homeFacts 写出来的四格。 */
function factsHtml(params: Params): string {
  const cells = homeFacts(params, LINE, zhUi).map(
    (fact) => `<div><dt>${fact.term}</dt><dd${fact.clock ? ' class="mono"' : ''}>${fact.text}</dd></div>`,
  );
  return `<dl class="home-facts">${cells.join('')}</dl>`;
}

describe('首页', () => {
  it('三档的顺序：标准档、紧档、周末档，正好是 PARAMS 的键', () => {
    expect(HOME_TIERS).toEqual(['standard', 'tight', 'weekend']);
    expect([...HOME_TIERS].sort()).toEqual(Object.keys(PARAMS).sort());
  });

  it.each(PARAM_SETS)(
    '%s：一张派房单，从上到下是游戏名（tabindex 为 -1）、表头的表单、开场那一段、怎么玩',
    (_name, params) => {
      for (const picking of [true, false]) {
        const html = homeHtml(params, picking);
        expect(html.startsWith(`<main class="home"><div class="home-sheet"><h1 tabindex="-1">${zhUi.title}</h1><form class="home-start">`)).toBe(
          true,
        );
        expect(html.endsWith(`</form><p class="home-intro">${zhUi.home.intro}</p>${guideHtml(params)}</div></main>`)).toBe(true);
      }
    },
  );

  it.each(PARAM_SETS)('%s：表头先是四格，照 homeFacts：楼层、房间、接班、下班；接班写开工的钟点，用等宽字', (_name, params) => {
    for (const picking of [true, false]) expect(formOf(homeHtml(params, picking)).startsWith(factsHtml(params))).toBe(true);
    const facts = homeFacts(params, LINE, zhUi);
    expect(facts.map((fact) => [fact.term, fact.clock])).toEqual([
      ['楼层', false],
      ['房间', false],
      ['接班', true],
      ['下班', false],
    ]);
    expect(facts[2]?.text).toBe(toClock(0));
  });

  it('表头四格钉住中文：标准档写 12、13 楼 15 间；ODD_PARAMS 写 3、5 楼 16 间（楼层和房间数从参数读）；下班写赶哪班车，交进来几点就写几点', () => {
    expect(homeFacts(PARAMS.standard, 450, zhUi).map((fact) => fact.text)).toEqual(['12、13', '15 间', '08:30', '赶 16:00 的车']);
    expect(homeFacts(ODD_PARAMS, 470, zhUi).map((fact) => fact.text)).toEqual(['3、5', '16 间', '08:30', '赶 16:20 的车']);
    // 画出来的也是它，三档都一样写。
    for (const tier of TIERS) {
      expect(homeHtml(PARAMS[tier], true, { line: 490 })).toContain('<div><dt>下班</dt><dd>赶 16:40 的车</dd></div></dl>');
    }
  });

  it('开场那一段钉住中文：开工时不知道什么，由你排什么，和谁比；不再写楼层和房间数（挪进了表头）', () => {
    expect(zhUi.home.intro).toBe(
      '哪间退了房、客人在不在、房里有多乱，开工时都不知道。先做哪间、什么时候打给主管、门敲不敲，都由你排。下了班，看赶没赶上车，再和新手、老手比一比。',
    );
  });

  it.each(TIERS)('能选难度（%s）：难度那一格是三档各一个单选按钮，按顺序，选中的是这一班的档；下面一行是这一档的说明；最后是开工', (tier) => {
    const cell = afterFacts(formOf(homeHtml(PARAMS[tier], true)));
    const radios = [...cell.matchAll(/<input type="radio" name="tier"( checked="")? value="(\w+)"\/>/g)];
    expect(radios.map((match) => match[2])).toEqual(['standard', 'tight', 'weekend']);
    expect(radios.filter((match) => match[1] !== undefined).map((match) => match[2])).toEqual([tier]);
    expect(cell.startsWith(`<fieldset class="home-tiers"><legend>${zhUi.home.pickTitle}</legend><label class="home-tier">`)).toBe(true);
    for (const other of TIERS) expect(cell).toContain(`value="${other}"/>${zhUi.tier[other]}</label>`);
    expect(cell.endsWith(
      `</label><p class="home-note">${tierNote(PARAMS[tier], zhUi)}</p></fieldset><button class="home-go" type="submit">${zhUi.home.start}</button>`,
    )).toBe(true);
    expect(cell).not.toContain('home-value');
  });

  it.each(TIERS)('不能选难度（%s，网址带了种子）：难度那一格没有单选按钮，只写这一班的档名和说明，再是开工', (tier) => {
    expect(afterFacts(formOf(homeHtml(PARAMS[tier], false)))).toBe(
      `<div class="home-tiers"><p class="home-label">${zhUi.home.pickTitle}</p><p class="home-value">${zhUi.tier[tier]}</p><p class="home-note">${tierNote(PARAMS[tier], zhUi)}</p></div><button class="home-go" type="submit">${zhUi.home.start}</button>`,
    );
  });

  it('三档的说明：布草车份数、贵宾间数从参数读，周末档多写客人出门晚和开工时在房里的多（钉住中文）；难度那一格的标题', () => {
    expect(tierNote(PARAMS.standard, zhUi)).toBe('布草车 8 份，2 间贵宾');
    expect(tierNote(PARAMS.tight, zhUi)).toBe('布草车 6 份，2 间贵宾');
    expect(tierNote(PARAMS.weekend, zhUi)).toBe('布草车 6 份，3 间贵宾，客人出门晚 30 分钟，开工时在房里的客人更多');
    expect(tierNote(ODD_PARAMS, zhUi)).toBe('布草车 7 份，1 间贵宾');
    expect(zhUi.home.pickTitle).toBe('难度');
  });

  it('点击这条路：单选按钮只挂 onChange，调 onPick(那一档)；表单提交先 preventDefault 再调 onStart；开工按钮不挂事件', () => {
    const picks: Tier[] = [];
    let starts = 0;
    const tree = callInRender(HomeScreen, {
      params: PARAMS.standard,
      line: LINE,
      picking: true,
      record: null,
      card: null,
      saved: true,
      onPick: (tier: Tier) => {
        picks.push(tier);
      },
      onStart: () => {
        starts++;
      },
    });
    const radios = elementsIn(tree).filter((element) => element.type === 'input');
    expect(radios).toHaveLength(3);
    for (const radio of radios) {
      expect(Object.keys(propsOf(radio)).filter((key) => /^on[A-Z]/.test(key))).toEqual(['onChange']);
      const onChange = propsOf(radio).onChange;
      if (typeof onChange !== 'function') throw new Error('单选按钮没有 onChange');
      onChange();
    }
    expect(picks).toEqual(['standard', 'tight', 'weekend']);
    expect(starts).toBe(0);

    const form = onlyElement(tree, 'form');
    expect(Object.keys(propsOf(form)).filter((key) => /^on[A-Z]/.test(key))).toEqual(['onSubmit']);
    const onSubmit = propsOf(form).onSubmit;
    if (typeof onSubmit !== 'function') throw new Error('表单没有 onSubmit');
    const order: string[] = [];
    const event = { preventDefault: () => order.push('preventDefault') } as unknown as FormEvent<HTMLFormElement>;
    const counted = starts;
    onSubmit(event);
    order.push(starts === counted + 1 ? 'onStart' : 'no onStart');
    expect(order).toEqual(['preventDefault', 'onStart']);
    expect(picks).toHaveLength(3);

    const [button, ...more] = withClass(tree, 'home-go');
    if (button === undefined || more.length > 0) throw new Error('开工按钮应当正好一个');
    expect(propsOf(button).type).toBe('submit');
    expect(Object.keys(propsOf(button)).filter((key) => /^on[A-Z]/.test(key))).toEqual([]);
  });

  it('不能选难度时元素树里没有单选按钮，也就没有地方调 onPick', () => {
    const tree = callInRender(HomeScreen, {
      params: PARAMS.weekend,
      line: LINE,
      picking: false,
      record: null,
      card: null,
      saved: true,
      onPick: ignore,
      onStart: ignore,
    });
    expect(elementsIn(tree).filter((element) => element.type === 'input' || element.type === 'fieldset')).toEqual([]);
  });

  it('上次成绩：没有记录（null）不画；有就在表头下面、开场前面写一句，下面一句成绩只存在这个浏览器里；别的部分逐字不变', () => {
    const plain = homeHtml(PARAMS.standard, true);
    expect(plain).not.toContain('home-record');
    const first = { kind: 'scored', finish: 480, lead: 0, regret: 50, violation: false } as const;
    const cases: readonly HomeRecord[] = [
      { kind: 'shift', plays: 1, first, best: { finish: 480, lead: 0, regret: 50, play: 1 } },
      { kind: 'shift', plays: 3, first, best: { finish: 455, lead: 25, regret: 25, play: 3 } },
      { kind: 'last', tier: 'weekend', last: { kind: 'scored', finish: 455, lead: -5, regret: 0, violation: false } },
      { kind: 'stale' },
      // 事件进界面以后：第一次判负、没有最好的一次，上次判负了（文字的几种在 tests/ui-settlement-events.test.tsx）。
      { kind: 'shift', plays: 2, first: { kind: 'failed' }, best: null },
      { kind: 'last', tier: 'tight', last: { kind: 'failed' } },
    ];
    for (const record of cases) {
      const html = homeHtml(PARAMS.standard, true, { record });
      const block = `<div class="home-record"><p class="home-record-line">${homeRecordText(record, zhUi)}</p><p class="home-record-note">${zhUi.records.local}</p></div>`;
      expect(html, record.kind).toContain(`</form>${block}<p class="home-intro">`);
      expect(html.replace(block, ''), record.kind).toBe(plain);
    }
    expect(homeHtml(PARAMS.standard, true, { record: cases[2] ?? null })).toContain(
      '上次（周末档）：等效下班时间 16:05，比新手晚 5 分钟，和全知一样。',
    );
    expect(homeHtml(PARAMS.standard, true, { record: { kind: 'stale' } })).toContain(zhUi.records.homeStale);
  });

  it('考勤卡：打过了就在上次成绩那一句下面再写一句几比几，别的逐字不变；一格都没打过（null）不写；没有上次成绩时整块都不画', () => {
    const record: HomeRecord = { kind: 'stale' };
    const plain = homeHtml(PARAMS.standard, true, { record });
    expect(plain).not.toContain('考勤卡：');
    const caught = { stamp: 'caught', line: 450, finish: 446 } as const;
    const missed = { stamp: 'missed', line: 450, finish: 463 } as const;
    const cards: readonly (readonly [Card, string])[] = [
      // 5 班里赶上 3 班算过：还没到就写还要赶上几班，差一班时换一句。
      [{ pace: 'normal', punches: [caught, missed] }, '考勤卡：1 比 1，还要赶上 2 班。'],
      [{ pace: 'normal', punches: [caught, caught, missed] }, '考勤卡：2 比 1，再赶上一班就过。'],
    ];
    for (const [card, line] of cards) {
      expect(zhUi.home.card(tallyText(card, PARAMS.standard, zhUi) ?? '')).toBe(line);
      const html = homeHtml(PARAMS.standard, true, { record, card });
      const extra = `<p class="home-record-line">${line}</p>`;
      expect(html).toContain(`<p class="home-record-line">${homeRecordText(record, zhUi)}</p>${extra}<p class="home-record-note">`);
      expect(html.replace(extra, '')).toBe(plain);
      expect(homeHtml(PARAMS.standard, true, { card })).toBe(homeHtml(PARAMS.standard, true));
    }
    // 考勤卡几班、要赶上几班从参数读。
    const long: Params = { ...PARAMS.standard, bus: { ...PARAMS.standard.bus, card: { rounds: 9, need: 5 } } };
    const [first] = cards[0] ?? [];
    if (first === undefined) throw new Error('没有卡');
    expect(homeHtml(long, true, { record, card: first })).toContain('考勤卡：1 比 1，还要赶上 4 班。');
  });

  it('没能存进浏览器的（saved 为 false）：下面那句小字照实说没能存下、下次打开不记得，别的逐字不变；没有上次成绩时整块都不画', () => {
    const record: HomeRecord = { kind: 'last', tier: 'tight', last: { kind: 'scored', finish: 455, lead: 12, regret: 30, violation: false } };
    const card: Card = { pace: 'normal', punches: [{ stamp: 'caught', line: 470, finish: 455 }] };
    const noteOf = (text: string): string => `<p class="home-record-note">${text}</p>`;
    for (const extras of [{ record }, { record, card }]) {
      const saved = homeHtml(PARAMS.standard, true, { ...extras, saved: true });
      const unsaved = homeHtml(PARAMS.standard, true, { ...extras, saved: false });
      expect(saved).toContain(noteOf('成绩只存在这个浏览器里，换个浏览器或者清除网站数据就没了。'));
      expect(unsaved).toContain(noteOf('这个浏览器没能存下这次的成绩，下次打开不记得。'));
      expect(unsaved.replace(noteOf(zhUi.records.notSaved), noteOf(zhUi.records.local))).toBe(saved);
    }
    expect(homeHtml(PARAMS.standard, true, { card, saved: false })).toBe(homeHtml(PARAMS.standard, true));
  });

  it('接线（照源码查）：游戏名挂上 ref、tabIndex 为 -1；画出来以后取得焦点，只在第一次', () => {
    const wiring = [
      ['游戏名挂上 ref、tabIndex 为 -1', '<h1 ref={headingRef} tabIndex={-1}>'],
      ['画出来以后取得焦点，只在第一次', 'useEffect(() => { headingRef.current?.focus(); }, []);'],
    ] as const;
    expect(missingWiring(homeSource, wiring)).toEqual([]);
    // 自检：去掉取得焦点、依赖写成每次都跑，都会被抓到。
    expect(missingWiring(homeSource.replace('headingRef.current?.focus();', ''), wiring)).not.toEqual([]);
    expect(missingWiring(homeSource.replace('focus();\n  }, []);', 'focus();\n  });'), wiring)).not.toEqual([]);
  });
});

describe('怎么玩（Guide）', () => {
  it.each(PARAM_SETS)('%s：一张三行的表，每行先是标题再是内容：一班的时间、三种房间、须知', (_name, params) => {
    const html = guideHtml(params);
    const row = (title: string): string => `<section class="guide-row"><h2>${title}</h2><div class="guide-body">`;
    expect(html.startsWith(`<div class="guide">${row(zhUi.guide.timeTitle)}<div class="guide-axis" aria-hidden="true">`)).toBe(true);
    expect(html.split('<section class="guide-row">').length - 1).toBe(3);
    const rooms = html.indexOf(row(zhUi.guide.roomsTitle));
    expect(rooms).toBeGreaterThan(html.indexOf('<dl class="guide-list">'));
    expect(html.indexOf(`</dl></div></section>${row(zhUi.guide.roomsTitle)}<ul class="guide-rooms">`)).toBeGreaterThan(-1);
    const notes = html.indexOf(`</section>${row(zhUi.guide.notesTitle)}<ul class="guide-notes">`);
    expect(notes).toBeGreaterThan(rooms);
    expect(zhUi.guide.notesTitle).toBe('须知');
  });

  it.each(PARAM_SETS)('%s：时间轴的旗照 shiftOutline：种类、行、位置（百分比）、钟点、字，按顺序；行号越大越靠上', (_name, params) => {
    const html = guideHtml(params);
    const outline = shiftOutline(params, LINE);
    const flags = [
      ...html.matchAll(/<div class="ga-flag" data-kind="(\w+)" data-lane="(\d+)" style="left:([^;"]+)%;[^"]*"><b class="mono">([^<]*)<\/b>([^<]*)<\/div>/g),
    ].map((match) => [match[1], Number(match[2]), Number(match[3]), match[4], match[5]]);
    expect(flags).toEqual(
      outline.flags.map((flag) => [flag.kind, flag.lane, percentOf(flag.at, outline.end), toClock(flag.at), flagText(flag.kind, zhUi)]),
    );
    // 竖直方向：同一行的旗一样高，行号越大越靠上，最下面一行也在轴的上面。
    const tops = [...html.matchAll(/<div class="ga-flag" data-kind="\w+" data-lane="(\d+)" style="[^"]*top:(\d+)(?:px)?"/g)].map(
      (match) => [Number(match[1]), Number(match[2])] as const,
    );
    expect(tops).toHaveLength(outline.flags.length);
    const axisTop = Number(/<div class="ga-axis" style="top:(\d+)px"/.exec(html)?.[1]);
    for (const [lane, top] of tops) {
      for (const [otherLane, otherTop] of tops) {
        if (otherLane === lane) expect(otherTop).toBe(top);
        if (otherLane > lane) expect(otherTop).toBeLessThan(top);
      }
      expect(top).toBeLessThan(axisTop);
    }
    // 每面旗一根杆，杆和旗是同一种事（要赶的车的杆用强调色）。
    const poles = [...html.matchAll(/<div class="ga-pole" data-kind="(\w+)" style="left:([^;"]+)%;/g)].map((match) => [
      match[1],
      Number(match[2]),
    ]);
    expect(poles).toEqual(outline.flags.map((flag) => [flag.kind, percentOf(flag.at, outline.end)]));
    // 像尺子：每个整点一个长刻度、每个半点一个短刻度，都从轴往下挂（top 就是轴的 top）。
    const ticks = (name: string): [number, number][] =>
      [...html.matchAll(new RegExp(`<div class="${name}" style="left:([^;"]+)%;top:(\\d+)px"`, 'g'))].map((match) => [
        Number(match[1]),
        Number(match[2]),
      ]);
    expect(ticks('ga-hour')).toEqual(outline.hours.map((minute) => [percentOf(minute, outline.end), axisTop]));
    expect(ticks('ga-half')).toEqual(outline.halves.map((minute) => [percentOf(minute, outline.end), axisTop]));
    expect(outline.halves.length).toBeGreaterThan(0);
  });

  it.each(PARAM_SETS)('%s：两段和 14:30 那条线的字从语言包取，钟点和分钟数从参数读', (_name, params) => {
    const html = guideHtml(params);
    const outline = shiftOutline(params, LINE);
    expect(html).toContain(`>${zhUi.guide.restBand(toClock(outline.rest.from), params.shift.breakMinutes)}</div>`);
    // 摘牌那一段画斜线，字垫在一个 span 里（index.css 给它纸色的底）。
    expect(html).toContain(`><span>${zhUi.guide.liftBand(toClock(outline.lift.from), toClock(outline.lift.to))}</span></div>`);
    expect(html).toContain(`<span class="mono">${toClock(outline.rest.to)}</span> ${zhUi.guide.breakLatest}</div>`);
  });

  it.each(PARAM_SETS)('%s：竖的时间表每条一个钟点，后面是这一时刻的事（字照 entryText），读屏软件读它（不带 aria-hidden）', (_name, params) => {
    const html = guideHtml(params);
    const list = /<dl class="guide-list">([\s\S]*?)<\/dl>/.exec(html)?.[1];
    if (list === undefined) throw new Error('没有竖的时间表');
    const expected = shiftOutline(params, LINE)
      .entries.map(
        (entry) =>
          `<div class="gl-entry"><dt class="mono">${toClock(entry.at)}</dt>${entry.kinds
            .map((kind) => `<dd data-kind="${kind}">${entryText(kind, params, zhUi)}</dd>`)
            .join('')}</div>`,
      )
      .join('');
    expect(list).toBe(expected);
    // 读屏软件跳过的只有时间轴、三个方块和图例里的锁。
    expect(html.split('aria-hidden="true"').length - 1).toBe(1 + 3 + 1);
  });

  it('旗上的字钉住中文（标准档）；要赶的车交进来几点就画在几点，排在它该在的先后；休息的分钟数从参数读（ODD_PARAMS 休息 20 分钟）', () => {
    const wordsOf = (line: Minute): string[] =>
      [...guideHtml(PARAMS.standard, line).matchAll(/<div class="ga-flag"[^>]*><b class="mono">([^<]*)<\/b>([^<]*)<\/div>/g)].map(
        (match) => `${match[1]} ${match[2]}`,
      );
    const before = ['08:30 接班', '12:00 延迟退房', '13:00 贵宾时限', '14:00 贵宾时限'];
    expect(wordsOf(450)).toEqual([...before, '16:00 要赶的车', '17:00 只能收工']);
    expect(wordsOf(470)).toEqual([...before, '16:20 要赶的车', '17:00 只能收工']);
    expect(wordsOf(530)).toEqual([...before, '17:00 只能收工', '17:20 要赶的车']);
    expect(entryText('restFrom', ODD_PARAMS, zhUi)).toBe('以后可以休息，每班一次，20 分钟');
    expect(guideHtml(ODD_PARAMS)).toContain('<dd data-kind="restFrom">以后可以休息，每班一次，20 分钟</dd>');
    expect(guideHtml(ODD_PARAMS)).toContain('>10:10 以后可以休息，每班一次，20 分钟</div>');
  });

  it('竖的时间表的字钉住中文（标准档）', () => {
    const texts = shiftOutline(PARAMS.standard, 450).entries.map(
      (entry) => `${toClock(entry.at)} ${entry.kinds.map((kind) => entryText(kind, PARAMS.standard, zhUi)).join('；')}`,
    );
    expect(texts).toEqual([
      '08:30 接班',
      '10:30 以后可以休息，每班一次，30 分钟',
      '11:00 请勿打扰房开始可能摘牌',
      '12:00 延迟退房的客人走',
      '13:00 贵宾时限',
      '14:00 贵宾时限；请勿打扰不会再摘牌',
      '14:30 还没休息，就只能先去休息',
      '16:00 今天要赶的车开走',
      '17:00 只能收工',
    ]);
  });

  it.each(PARAM_SETS)('%s：三种房间按退房、续住、请勿打扰排，房号是楼层里最前面的三间，旁边那句照 guideRoomText', (_name, params) => {
    const html = guideHtml(params);
    const ids = params.layout.floors.flatMap((floor) => floor.rooms).slice(0, 3);
    expect(sampleRooms(params).map((room) => room.id)).toEqual(ids);
    const items = [...html.matchAll(/<li class="guide-room" data-kind="(\w+)">([\s\S]*?)<\/li>/g)];
    expect(items.map((match) => match[1])).toEqual(['departure', 'stayover', 'dnd']);
    for (const [index, match] of items.entries()) {
      const kind = match[1] as 'departure' | 'stayover' | 'dnd';
      const body = match[2] ?? '';
      expect(body).toContain(`<text class="fp-room-id" x="${TEXT_INSET}" y="${ID_BASELINE}">${ids[index]}</text>`);
      expect(body).toContain(`<p><b>${zhUi.kind[kind]}</b>${guideRoomText(kind, params, zhUi)}</p>`);
    }
  });

  it('方块和平面图上的是同一个样子：大小、房号和第二行的位置、锁的位置来自同样的常量；退房和请勿打扰有锁、虚线，续住没有；类名以 guide-sample 开头，不带 data-room', () => {
    const html = guideHtml(PARAMS.standard);
    const tiles = [...html.matchAll(/<g class="guide-sample fp-room is-(\w+)">([\s\S]*?)<\/g><\/svg>/g)];
    expect(tiles.map((match) => match[1])).toEqual(['locked', 'open', 'locked']);
    for (const match of tiles) {
      const body = match[2] ?? '';
      expect(body).toContain(`<rect x="0" y="0" width="${ROOM_WIDTH}" height="${ROOM_HEIGHT}" rx="6"></rect>`);
      expect(body).toContain(`<text class="fp-room-tag" x="${TEXT_INSET}" y="${TAG_BASELINE}">`);
      expect(body.includes(`translate(${ROOM_WIDTH - ICON_INSET - ICON_SIZE} ${ICON_INSET})`)).toBe(match[1] === 'locked');
    }
    expect(html).toContain(`<tspan class="fp-room-kind">${zhUi.kindShort.departure}</tspan><tspan dx="6">${zhUi.clueShort.partyOrFamily}</tspan>`);
    expect(html).toContain(`<tspan class="fp-room-kind">${zhUi.kindShort.stayover}</tspan><tspan dx="6">${zhUi.clueShort.business}</tspan>`);
    expect(html).toContain(`<tspan class="fp-room-kind">${zhUi.kindShort.dnd}</tspan><tspan dx="6">${zhUi.clueShort.tourist}</tspan>`);
    expect(html).not.toContain('data-room=');
    expect(html).not.toMatch(/<g class="fp-room /);
  });

  it.each(PARAM_SETS)('%s：方块下面紧跟一行图例：虚线框里一把锁，字和平面图图例的"还不能进"相同', (_name, params) => {
    const html = guideHtml(params);
    const lock = renderToStaticMarkup(<StatusIcon status="locked" />);
    expect(html).toContain(`</li></ul><p class="guide-key"><span class="guide-swatch">${lock}</span>${zhUi.floorPlan.legend.locked}</p></div></section>`);
    expect(html.split('class="guide-key"').length - 1).toBe(1);
  });

  it('三种房间的那几句钉住中文（标准档）；ODD_PARAMS 的分钟数和份数都换了', () => {
    expect(guideRoomText('departure', PARAMS.standard, zhUi)).toBe(
      '打给主管，说退了才能进，一通电话 3 分钟。写着延迟退房的，客人 12:00 才走，过了点也要问。打扫 24 到 48 分钟，用 2 份布草。',
    );
    expect(guideRoomText('stayover', PARAMS.standard, zhUi)).toBe(
      '直接去敲门。客人在就会说几点以后再来，被拒算 1 分钟。打扫 12 到 24 分钟，用 1 份布草。',
    );
    expect(guideRoomText('dnd', PARAMS.standard, zhUi)).toBe(zhUi.guide.dnd);
    expect(guideRoomText('departure', ODD_PARAMS, zhUi)).toBe(
      zhUi.guide.departure(4, '12:00', 30, 60, 3),
    );
    expect(guideRoomText('stayover', ODD_PARAMS, zhUi)).toBe(zhUi.guide.stayover(2, 15, 30, 2));
  });

  it.each(PARAM_SETS)(
    '%s：那句话和客人类型包在 guide-room-text 里，接在方块后面；退房、续住下面是一张客人类型的表（照 clueLines），请勿打扰下面写同续住房',
    (_name, params) => {
      const html = guideHtml(params);
      const items = [...html.matchAll(/<li class="guide-room" data-kind="(\w+)">([\s\S]*?)<\/li>/g)];
      expect(items).toHaveLength(3);
      for (const match of items) {
        const kind = match[1] as RoomKind;
        const sentence = `<p><b>${zhUi.kind[kind]}</b>${guideRoomText(kind, params, zhUi)}</p>`;
        const lines = clueLines(kind, params, zhUi).map((line) => `<div><dt>${line.term}</dt><dd>${line.text}</dd></div>`);
        const below = kind === 'dnd' ? `<p class="guide-same">${zhUi.guide.sameClues}</p>` : `<dl class="guide-clues">${lines.join('')}</dl>`;
        expect((match[2] ?? '').endsWith(`</svg><div class="guide-room-text">${sentence}${below}</div>`), kind).toBe(true);
      }
      expect(clueLines('departure', params, zhUi)).toHaveLength(3);
      expect(clueLines('stayover', params, zhUi)).toHaveLength(4);
      expect(clueLines('dnd', params, zhUi)).toEqual([]);
    },
  );

  it.each(PARAM_SETS)('%s：客人类型的顺序和数照 clueHints，名字是任务单上线索的全称；续住那一句照 stayClueText', (_name, params) => {
    const hints = clueHints(params);
    expect(clueLines('stayover', params, zhUi)).toEqual(
      hints.stay.map((hint) => ({ term: zhUi.clue[hint.clue], text: stayClueText(hint, zhUi) })),
    );
    expect(clueLines('departure', params, zhUi)).toEqual(
      hints.departure.map((hint) => ({ term: zhUi.clue[hint.clue], text: zhUi.guide.departureClue(messLeanText(hint.mess, zhUi)) })),
    );
  });

  it('客人类型钉住中文（标准档）：在房里几成、在的话几点出门（从开工就开始的只说几点前）、房里乱不乱；紧档一样', () => {
    const stay = [
      { term: '商务', text: '开工时三成在房里，在的话 09:30 前出门；房里偏整洁' },
      { term: '游客', text: '开工时七成在房里，在的话 08:45 到 11:00 出门；房里偏乱' },
      { term: '家庭', text: '开工时八成多在房里，在的话 09:15 到 11:30 出门；房里常常很乱' },
      { term: '长住', text: '开工时九成在房里，在的话 11:00 到 13:00 出门；房里不太乱' },
    ];
    const departure = [
      { term: '住一晚', text: '房里不太乱' },
      { term: '住三晚以上', text: '房里偏乱' },
      { term: '聚会或家庭', text: '房里常常很乱' },
    ];
    for (const tier of ['standard', 'tight'] as const) {
      expect(clueLines('stayover', PARAMS[tier], zhUi), tier).toEqual(stay);
      expect(clueLines('departure', PARAMS[tier], zhUi), tier).toEqual(departure);
    }
  });

  it('客人类型钉住中文（周末档）：在房里的多了，家庭和长住都在，出门都晚 30 分钟；乱不乱和退房房不变', () => {
    expect(clueLines('stayover', PARAMS.weekend, zhUi)).toEqual([
      { term: '商务', text: '开工时四成多在房里，在的话 09:00 到 10:00 出门；房里偏整洁' },
      { term: '游客', text: '开工时八成多在房里，在的话 09:15 到 11:30 出门；房里偏乱' },
      { term: '家庭', text: '开工时都在房里，09:45 到 12:00 出门；房里常常很乱' },
      { term: '长住', text: '开工时都在房里，11:30 到 13:30 出门；房里不太乱' },
    ]);
    expect(clueLines('departure', PARAMS.weekend, zhUi)).toEqual(clueLines('departure', PARAMS.standard, zhUi));
  });

  it('客人类型钉住中文（ODD_PARAMS）：线索表同标准档，脏乱系数换了，乱不乱的词跟着换', () => {
    expect(clueLines('stayover', ODD_PARAMS, zhUi).map((line) => line.text)).toEqual([
      '开工时三成在房里，在的话 09:30 前出门；房里偏整洁',
      '开工时七成在房里，在的话 08:45 到 11:00 出门；房里偏整洁',
      '开工时八成多在房里，在的话 09:15 到 11:30 出门；房里偏乱',
      '开工时九成在房里，在的话 11:00 到 13:00 出门；房里偏整洁',
    ]);
    expect(clueLines('departure', ODD_PARAMS, zhUi).map((line) => line.text)).toEqual(['房里偏整洁', '房里不太乱', '房里偏乱']);
  });

  it('乱不乱四档的词各不相同，从整洁到乱：偏整洁、不太乱、偏乱、常常很乱；请勿打扰下面那一行；须知的打扫指向三种房间', () => {
    const leans: readonly MessLean[] = ['tidier', 'usual', 'messier', 'messy'];
    expect(leans.map((lean) => messLeanText(lean, zhUi))).toEqual(['偏整洁', '不太乱', '偏乱', '常常很乱']);
    expect(leans.map((lean) => messLeanText(lean, TEST_UI))).toEqual(leans.map((lean) => `[guide.messLean.${lean}]`));
    expect(zhUi.guide.sameClues).toBe('客人类型同续住房');
    expect(zhUi.guide.cleaning.text()).toBe('多久看房里多乱，开了门才知道；任务单上的客人类型能看出个大概，见三种房间。');
    expect(zhUi.guide.cleaning.text()).toContain(zhUi.guide.roomsTitle);
  });

  it('续住那一句的"几成"：整成写几成（二说两），不整写几成多，不到一成写不到一成；都在不写"在的话"，都不在不写几点出门', () => {
    const line = (inRoom: number, from: string | null = '08:45'): string => zhUi.guide.stayClue(inRoom, from, '11:00', '偏乱');
    const tail = '在房里，在的话 08:45 到 11:00 出门；房里偏乱';
    const cases: readonly (readonly [number, string])[] = [
      [1, '不到一成'],
      [9, '不到一成'],
      [10, '一成'],
      [11, '一成多'],
      [19, '一成多'],
      [20, '两成'],
      [45, '四成多'],
      [85, '八成多'],
      [90, '九成'],
      [99, '九成多'],
    ];
    for (const [inRoom, share] of cases) expect(line(inRoom), String(inRoom)).toBe(`开工时${share}${tail}`);
    const digits = [10, 20, 30, 40, 50, 60, 70, 80, 90].map((inRoom) => /^开工时(.)成在房里/.exec(line(inRoom))?.[1]);
    expect(digits).toEqual(['一', '两', '三', '四', '五', '六', '七', '八', '九']);
    expect(line(0)).toBe('开工前都已出门；房里偏乱');
    expect(line(100)).toBe('开工时都在房里，08:45 到 11:00 出门；房里偏乱');
    expect(line(30, null)).toBe('开工时三成在房里，在的话 11:00 前出门；房里偏乱');
    expect(line(100, null)).toBe('开工时都在房里，11:00 前出门；房里偏乱');
  });

  it('stayClueText：出门的时段的头不晚于开工（0 或更早）时只说几点前，晚一分钟就说几点到几点；钟点、百分数和词都传进去', () => {
    const hint = (from: number) => ({ clue: 'business', inRoom: 30, leave: { from, to: 60 }, mess: 'tidier' }) as const;
    expect(stayClueText(hint(0), TEST_UI)).toBe('[guide.stayClue 30 null 09:30 [guide.messLean.tidier]]');
    expect(stayClueText(hint(-10), TEST_UI)).toBe('[guide.stayClue 30 null 09:30 [guide.messLean.tidier]]');
    expect(stayClueText(hint(1), TEST_UI)).toBe('[guide.stayClue 30 08:31 09:30 [guide.messLean.tidier]]');
  });

  it('用测试语言画：怎么玩（三档和 ODD_PARAMS）和首页一个中文字符都没有，客人类型的标记都画出来了', () => {
    for (const [name, params] of PARAM_SETS) {
      expect(chineseIn(renderToStaticMarkup(inTestLanguage(<Guide params={params} line={LINE} />))), name).toEqual([]);
    }
    const html = renderToStaticMarkup(inTestLanguage(<Guide params={PARAMS.standard} line={LINE} />));
    const markers = [
      '<dt>[clue.business]</dt><dd>[guide.stayClue 30 null 09:30 [guide.messLean.tidier]]</dd>',
      '<dt>[clue.tourist]</dt><dd>[guide.stayClue 70 08:45 11:00 [guide.messLean.messier]]</dd>',
      '<dt>[clue.oneNight]</dt><dd>[guide.departureClue [guide.messLean.usual]]</dd>',
      '<dt>[clue.partyOrFamily]</dt><dd>[guide.departureClue [guide.messLean.messy]]</dd>',
      '<p class="guide-same">[guide.sameClues]</p>',
      '<b class="mono">15:40</b>[guide.bus]</div>',
      '<dt class="mono">15:40</dt><dd data-kind="bus">[guide.busLong]</dd>',
      '<li><b>[guide.catching.term]</b>[guide.catching.text 20 5 3]</li><li><b>[guide.spare.term]</b>[guide.spare.text]</li>',
    ];
    for (const marker of markers) expect(html, marker).toContain(marker);
    const record: HomeRecord = { kind: 'last', tier: 'tight', last: { kind: 'scored', finish: 455, lead: 12, regret: 30, violation: false } };
    const card: Card = { pace: 'tight', punches: [{ stamp: 'caught', line: 450, finish: 446 }] };
    const home = renderToStaticMarkup(
      inTestLanguage(
        <HomeScreen params={PARAMS.weekend} line={LINE} picking record={record} card={card} saved onPick={ignore} onStart={ignore} />,
      ),
    );
    expect(chineseIn(home)).toEqual([]);
    expect(home).toContain(
      '<p class="home-record-line">[records.homeLast [tier.tight] [records.playScored 16:05] [settlement.ahead [settlement.novice] 12] [settlement.regretBehind 30]]</p><p class="home-record-line">[home.card [card.tally 1 0 3]]</p><p class="home-record-note">[records.local]</p>',
    );
    expect(home).toContain('<dd>[home.facts.clockOut.text 15:40]</dd>');
    expect(home).toContain('<dt>[clue.family]</dt><dd>[guide.stayClue 100 09:45 12:00 [guide.messLean.messy]]</dd>');
  });

  it.each(PARAM_SETS)('%s：须知十行，照 guideNotes 的顺序：赶车、余量、打扫、布草、走路、服务间、意外、成绩、预览、操作；是表的最后一行', (_name, params) => {
    const notes = guideNotes(params, zhUi);
    expect(notes.map((note) => note.term)).toEqual(['赶车', '余量', '打扫', '布草', '走路', '服务间', '意外', '成绩', '预览', '操作']);
    const html = guideHtml(params);
    expect(
      html.endsWith(
        `<section class="guide-row"><h2>${zhUi.guide.notesTitle}</h2><div class="guide-body"><ul class="guide-notes">${notes
          .map((note) => `<li><b>${note.term}</b>${note.text}</li>`)
          .join('')}</ul></div></section></div>`,
      ),
    ).toBe(true);
  });

  it('其余的规矩：数字从参数读（ODD_PARAMS 12 分钟一班、7 班里赶上 4 班，车上 7 份、补货 4 分钟、电梯 3 分钟、服务间在 5 楼、罚 35、25 和 50 分钟）', () => {
    const texts = guideNotes(ODD_PARAMS, zhUi).map((note) => note.text);
    expect(texts).toEqual([
      zhUi.guide.catching.text(12, 7, 4),
      zhUi.guide.spare.text(),
      zhUi.guide.cleaning.text(),
      zhUi.guide.linen.text(7, 4),
      zhUi.guide.walking.text(3),
      zhUi.guide.servicePoint.text(5),
      zhUi.guide.events.text(),
      zhUi.guide.score.text(35, 25, 50),
      zhUi.guide.previews.text(),
      zhUi.guide.controls.text(),
    ]);
    expect(texts[3]).toBe('车上最多 7 份，不够了回服务间补，一次 4 分钟。');
    expect(texts[5]).toBe('在 5 楼电梯旁，补货、休息、还车都在这里。没休息过不能收工。');
    expect(texts[7]).toBe('还完车的时刻加罚时：贵宾房超时每间罚 35 分钟，前台催房超时每间罚 25 分钟，收工时没做完的每间罚 50 分钟。');
  });

  it('赶车、余量两行：几分钟一班、几班里赶上几班从参数读；余量写在时间轴上面，写明怎么算、什么会扣它、旁边的十次里有几次是什么', () => {
    const { standard } = PARAMS;
    const rare: Params = { ...standard, bus: { ...standard.bus, every: 25, card: { rounds: 7, need: 4 } } };
    const [catching, spare] = guideNotes(rare, zhUi);
    expect(catching).toEqual({
      term: '赶车',
      text: '25 分钟一班。今天赶哪班，开工时照任务单估，定在不一定赶得上的地方；还完车的时刻加上罚时，不晚于它就赶上。7 班里赶上 4 班，这张考勤卡就过，下一张再紧一点。',
    });
    expect(spare).toEqual({
      term: '余量',
      text: '时间轴上面写着还经得起耽误几分钟：从现在起一路不停，打扫按平均要多久算，离那班车还剩多少。等客人出门、敲门被拒、绕路、打电话，都从里面扣。旁边的十次里有几次，是照普通的做法往下做，把没揭晓的都算进去。',
    });
  });

  it('意外和预览两行：事件发生了才知道，要你选的两种（不管失物记违规，帮人开门判负）；预览按不出意外算', () => {
    expect(zhUi.guide.events.text()).toBe(
      '班次里会有意外，发生了才知道。捡到失物、有人请你开门，要你选怎么做：按规矩做慢一点；不管失物记违规，帮人开门判负。',
    );
    expect(zhUi.guide.previews.text()).toBe('预览按不出意外算；出了意外，动作栏会写明。');
  });
});
