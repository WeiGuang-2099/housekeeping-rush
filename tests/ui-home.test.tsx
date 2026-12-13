/**
 * 首页（src/ui/HomeScreen.tsx）和"怎么玩"（src/ui/Guide.tsx）画出来的样子：派房单的表头（四格、难度那一格能选和不能选
 * 两种、开工）、三档的说明、开场那一段，"怎么玩"的三行（时间轴和竖的时间表、三种房间和图例、须知），数字都从 params 读
 * （ODD_PARAMS 也跑）；点击这条路；接线。
 */

import type { FormEvent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import homeSource from '../src/ui/HomeScreen.tsx?raw';
import { zhUi } from '../src/content/zh/ui';
import { PARAMS, toClock, type Params, type Tier } from '../src/engine';
import { ICON_INSET, ICON_SIZE, ID_BASELINE, TAG_BASELINE, TEXT_INSET } from '../src/ui/FloorPlan';
import { ROOM_HEIGHT, ROOM_WIDTH } from '../src/ui/floorGeometry';
import { entryText, flagText, guideNotes, guideRoomText, homeFacts, tierNote } from '../src/ui/format';
import { Guide, sampleRooms } from '../src/ui/Guide';
import { HomeScreen, TIERS as HOME_TIERS } from '../src/ui/HomeScreen';
import { StatusIcon } from '../src/ui/icons';
import { shiftOutline } from '../src/ui/outline';
import { percentOf } from '../src/ui/timelineModel';
import { ODD_PARAMS } from './helpers/params';
import { TIERS } from './helpers/play';
import { callInRender, elementsIn, missingWiring, onlyElement, propsOf, withClass } from './helpers/probe';

const ignore = (): void => undefined;

/** 三档加 ODD_PARAMS：ODD_PARAMS 的楼层、房间数、分钟数和份数都和三档不同，查数字是不是从参数读的。 */
const PARAM_SETS = [...TIERS.map((tier) => [tier, PARAMS[tier]] as const), ['ODD_PARAMS', ODD_PARAMS] as const];

function homeHtml(params: Params, picking: boolean): string {
  return renderToStaticMarkup(<HomeScreen params={params} picking={picking} onPick={ignore} onStart={ignore} />);
}

function guideHtml(params: Params): string {
  return renderToStaticMarkup(<Guide params={params} />);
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
  const cells = homeFacts(params, zhUi).map(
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
    const facts = homeFacts(params, zhUi);
    expect(facts.map((fact) => [fact.term, fact.clock])).toEqual([
      ['楼层', false],
      ['房间', false],
      ['接班', true],
      ['下班', false],
    ]);
    expect(facts[2]?.text).toBe(toClock(0));
  });

  it('表头四格钉住中文：标准档写 12、13 楼 15 间；ODD_PARAMS 写 3、5 楼 16 间（楼层和房间数从参数读）', () => {
    expect(homeFacts(PARAMS.standard, zhUi).map((fact) => fact.text)).toEqual(['12、13', '15 间', '08:30', '推车回服务间']);
    expect(homeFacts(ODD_PARAMS, zhUi).map((fact) => fact.text)).toEqual(['3、5', '16 间', '08:30', '推车回服务间']);
  });

  it('开场那一段钉住中文：开工时不知道什么，由你排什么，和谁比；不再写楼层和房间数（挪进了表头）', () => {
    expect(zhUi.home.intro).toBe(
      '哪间退了房、客人在不在、房里有多乱，开工时都不知道。先做哪间、什么时候打给主管、门敲不敲，都由你排。下了班，拿成绩和一个只挑最近房间的新手比。',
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
      picking: true,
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
    const tree = callInRender(HomeScreen, { params: PARAMS.weekend, picking: false, onPick: ignore, onStart: ignore });
    expect(elementsIn(tree).filter((element) => element.type === 'input' || element.type === 'fieldset')).toEqual([]);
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
    const outline = shiftOutline(params);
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
    // 每面旗一根杆，杆和旗是同一种事（目标下班的杆用强调色）。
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
    const outline = shiftOutline(params);
    expect(html).toContain(`>${zhUi.guide.restBand(toClock(outline.rest.from), params.shift.breakMinutes)}</div>`);
    // 摘牌那一段画斜线，字垫在一个 span 里（index.css 给它纸色的底）。
    expect(html).toContain(`><span>${zhUi.guide.liftBand(toClock(outline.lift.from), toClock(outline.lift.to))}</span></div>`);
    expect(html).toContain(`<span class="mono">${toClock(outline.rest.to)}</span> ${zhUi.guide.breakLatest}</div>`);
  });

  it.each(PARAM_SETS)('%s：竖的时间表每条一个钟点，后面是这一时刻的事（字照 entryText），读屏软件读它（不带 aria-hidden）', (_name, params) => {
    const html = guideHtml(params);
    const list = /<dl class="guide-list">([\s\S]*?)<\/dl>/.exec(html)?.[1];
    if (list === undefined) throw new Error('没有竖的时间表');
    const expected = shiftOutline(params)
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

  it('旗上的字钉住中文（标准档）；休息的分钟数从参数读（ODD_PARAMS 休息 20 分钟）', () => {
    const words = [
      ...guideHtml(PARAMS.standard).matchAll(/<div class="ga-flag"[^>]*><b class="mono">([^<]*)<\/b>([^<]*)<\/div>/g),
    ].map((match) => `${match[1]} ${match[2]}`);
    expect(words).toEqual(['08:30 接班', '12:00 延迟退房', '13:00 贵宾时限', '14:00 贵宾时限', '16:00 目标下班', '17:00 只能收工']);
    expect(entryText('restFrom', ODD_PARAMS, zhUi)).toBe('以后可以休息，每班一次，20 分钟');
    expect(guideHtml(ODD_PARAMS)).toContain('<dd data-kind="restFrom">以后可以休息，每班一次，20 分钟</dd>');
    expect(guideHtml(ODD_PARAMS)).toContain('>10:10 以后可以休息，每班一次，20 分钟</div>');
  });

  it('竖的时间表的字钉住中文（标准档）', () => {
    const texts = shiftOutline(PARAMS.standard).entries.map(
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
      '16:00 目标下班',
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
      '打给主管，说退了才能进，一通电话 2 分钟。写着延迟退房的，客人 12:00 才走，过了点也要问。打扫 24 到 48 分钟，用 2 份布草。',
    );
    expect(guideRoomText('stayover', PARAMS.standard, zhUi)).toBe(
      '直接去敲门。客人在就会说几点以后再来，被拒算 1 分钟。打扫 12 到 24 分钟，用 1 份布草。',
    );
    expect(guideRoomText('dnd', PARAMS.standard, zhUi)).toBe(zhUi.guide.dnd);
    expect(guideRoomText('departure', ODD_PARAMS, zhUi)).toBe(
      zhUi.guide.departure(3, '12:00', 30, 60, 3),
    );
    expect(guideRoomText('stayover', ODD_PARAMS, zhUi)).toBe(zhUi.guide.stayover(2, 15, 30, 2));
  });

  it.each(PARAM_SETS)('%s：须知六行，照 guideNotes 的顺序：打扫、布草、走路、服务间、成绩、操作；是表的最后一行', (_name, params) => {
    const notes = guideNotes(params, zhUi);
    expect(notes.map((note) => note.term)).toEqual(['打扫', '布草', '走路', '服务间', '成绩', '操作']);
    const html = guideHtml(params);
    expect(
      html.endsWith(
        `<section class="guide-row"><h2>${zhUi.guide.notesTitle}</h2><div class="guide-body"><ul class="guide-notes">${notes
          .map((note) => `<li><b>${note.term}</b>${note.text}</li>`)
          .join('')}</ul></div></section></div>`,
      ),
    ).toBe(true);
  });

  it('其余的规矩：数字从参数读（ODD_PARAMS 车上 7 份、补货 4 分钟、电梯 3 分钟、服务间在 5 楼、罚 35 和 50 分钟）', () => {
    const texts = guideNotes(ODD_PARAMS, zhUi).map((note) => note.text);
    expect(texts).toEqual([
      zhUi.guide.cleaning.text(),
      zhUi.guide.linen.text(7, 4),
      zhUi.guide.walking.text(3),
      zhUi.guide.servicePoint.text(5),
      zhUi.guide.score.text(35, 50),
      zhUi.guide.controls.text(),
    ]);
    expect(texts[1]).toBe('车上最多 7 份，不够了回服务间补，一次 4 分钟。');
    expect(texts[3]).toBe('在 5 楼电梯旁，补货、休息、还车都在这里。没休息过不能收工。');
  });
});
