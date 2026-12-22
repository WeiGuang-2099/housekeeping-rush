/**
 * 考勤卡和留言卡在结算页上的样子（src/ui/CardBlock.tsx、src/ui/NoteBlock.tsx），和 src/ui/format.ts 里给它们写句子的几个函数
 * （cardRule、punchText、tallyText、noteFrom、noteWhy）。卡怎么打、怎么算过在 tests/ui-card.test.ts，给哪张留言卡在
 * tests/ui-notes.test.ts，两块放在结算页的哪儿、什么时候画在 tests/ui-settlement-render.test.tsx。
 *
 * 1. 考勤卡的句子：规则写几班里赶上几班、照任务单估十次里几次赶得上（从 params 读，跟着这张卡的松紧）；一格写赶上、早几班、
 *    差几分钟、违规、判负，差一分钟够一班的边界两侧都查；表下一句的几种说法，过了、没过的写下一张更紧还是更松，到头的写照旧。
 * 2. 考勤卡画出来：一班一行，行数从 params 读；这一班那一格标出来，回放还在放时只写要赶的车；没打完时下一行写下一班要赶的车；
 *    打完了没有下一行；重玩写不打卡，哪一格都不标。
 * 3. 留言卡：落款写那间房、那一层、前台、工程部；每件事各一句写明为哪件事收到的，钟点和分钟数写对；画出来是正文、落款和那一句。
 * 4. 用测试语言画，一个中文都没有。
 *
 * 手写的卡（card、punch、NOTE_DEEDS、noteOf）在 tests/helpers/cards.ts。
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NOTE_IDS, noteTags, PACKS, type NoteDeed, type NoteId } from '../src/content';
import { PARAMS, type BusPace, type Minute, type Params } from '../src/engine';
import type { BusStamp } from '../src/ui/bus';
import type { Card } from '../src/ui/card';
import { CardBlock, type CardBlockProps } from '../src/ui/CardBlock';
import { cardRule, noteFrom, noteWhy, punchText, tallyText } from '../src/ui/format';
import { NoteBlock } from '../src/ui/NoteBlock';
import { card, NOTE_DEEDS, noteOf, punch } from './helpers/cards';
import { inTestLanguage } from './helpers/language';
import { chineseIn } from './helpers/source';

const STANDARD = PARAMS.standard;
const zh = PACKS.zh.ui;

/** 参数换掉考勤卡的几班、赶上几班。 */
function withCard(rounds: number, need: number): Params {
  return { ...STANDARD, bus: { ...STANDARD.bus, card: { rounds, need } } };
}

describe('考勤卡的规则那一句（cardRule）', () => {
  it.each<readonly [BusPace, number]>([
    // 松紧四种，估的把握五成、四成、三成、两成。
    ['loose', 5],
    ['normal', 4],
    ['tight', 3],
    ['hard', 2],
  ])('%s：十次里至少 %s 次', (pace, tenths) => {
    expect(cardRule(card('', pace), STANDARD, zh)).toBe(
      `5 班里赶上 3 班就过。这张卡要赶的车，照任务单估十次里至少 ${tenths} 次赶得上。`,
    );
  });

  it('几班、赶上几班、几成都从 params 读，几成四舍五入', () => {
    const params: Params = {
      ...STANDARD,
      bus: { ...STANDARD.bus, card: { rounds: 7, need: 4 }, share: { ...STANDARD.bus.share, normal: 0.66 } },
    };
    expect(cardRule(card(''), params, zh)).toBe('7 班里赶上 4 班就过。这张卡要赶的车，照任务单估十次里至少 7 次赶得上。');
  });
});

describe('考勤卡的一格（punchText）', () => {
  it.each<readonly [BusStamp, Minute | null, string]>([
    // 要赶 460，车 20 分钟一班：踩着点、早 19 分钟都只是赶上，早 20 分钟是早一班，早 39 分钟还是早一班，早 40 分钟是早两班。
    ['caught', 460, '赶上'],
    ['caught', 441, '赶上'],
    ['caught', 440, '早 1 班'],
    ['caught', 421, '早 1 班'],
    ['caught', 420, '早 2 班'],
    ['missed', 461, '差 1 分钟'],
    ['missed', 512, '差 52 分钟'],
    // 违规的早到了也只写违规，判负的没有钟点。
    ['violation', 420, '违规'],
    ['violation', 500, '违规'],
    ['failed', null, '判负'],
  ])('%s，%s：%s', (stamp, finish, text) => {
    expect(punchText(punch(stamp, finish), STANDARD, zh)).toBe(text);
  });

  it('多久一班从 params 读', () => {
    const params: Params = { ...STANDARD, bus: { ...STANDARD.bus, every: 15 } };
    expect(punchText(punch('caught', 440), params, zh)).toBe('早 1 班');
    expect(punchText(punch('caught', 430), params, zh)).toBe('早 2 班');
    expect(punchText(punch('caught', 446), params, zh)).toBe('赶上');
  });
});

describe('考勤卡表下那一句（tallyText）', () => {
  it('一格都没打：没有', () => {
    expect(tallyText(card(''), STANDARD, zh)).toBeNull();
  });

  it.each([
    ['o', '1 比 0，还要赶上 2 班。'],
    ['x', '0 比 1，还要赶上 3 班。'],
    ['ox', '1 比 1，还要赶上 2 班。'],
    // 再赶上一班就过；再漏一班就没过；两样都是，就看最后一班。
    ['oo', '2 比 0，再赶上一班就过。'],
    ['oxo', '2 比 1，再赶上一班就过。'],
    ['xv', '0 比 2，再漏一班这张卡就没过。'],
    ['oxf', '1 比 2，再漏一班这张卡就没过。'],
    ['oxxo', '2 比 2，就看最后一班。'],
  ])('没打完："%s" 是 "%s"', (marks, text) => {
    expect(tallyText(card(marks), STANDARD, zh)).toBe(text);
  });

  it.each<readonly [string, BusPace, string]>([
    ['ooo', 'loose', '3 比 0，这张卡过了。下一张赶得紧一点。'],
    ['oxoo', 'normal', '3 比 1，这张卡过了。下一张赶得紧一点。'],
    ['oxoxo', 'tight', '3 比 2，这张卡过了。下一张赶得紧一点。'],
    // 到头了，下一张照旧。
    ['ooo', 'hard', '3 比 0，这张卡过了。下一张照旧，已经是最紧的一张了。'],
    ['xvf', 'hard', '0 比 3，这张卡没过。下一张赶得松一点。'],
    ['xoxx', 'normal', '1 比 3，这张卡没过。下一张赶得松一点。'],
    ['ooxxx', 'loose', '2 比 3，这张卡没过。下一张照旧，再来。'],
  ])('打完了："%s"（%s）是 "%s"', (marks, pace, text) => {
    expect(tallyText(card(marks, pace), STANDARD, zh)).toBe(text);
  });

  it('要赶上几班从 params 读', () => {
    expect(tallyText(card('ooo'), withCard(7, 4), zh)).toBe('3 比 0，再赶上一班就过。');
    expect(tallyText(card('xxx'), withCard(7, 4), zh)).toBe('0 比 3，再漏一班这张卡就没过。');
    expect(tallyText(card('x'), withCard(3, 3), zh)).toBe('0 比 1，这张卡没过。下一张赶得松一点。');
  });
});

/** 表里的一行：类名，和四格的字。 */
interface Row {
  readonly state: string;
  readonly cells: readonly string[];
}

/** 去掉标签，只留字。 */
function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

function cardHtml(props: Partial<CardBlockProps> & Pick<CardBlockProps, 'card'>): string {
  return renderToStaticMarkup(<CardBlock punched waiting={false} next={null} params={STANDARD} {...props} />);
}

/** tbody 里的每一行。 */
function rowsOf(html: string): Row[] {
  const body = /<tbody>(.*)<\/tbody>/s.exec(html)?.[1] ?? '';
  return [...body.matchAll(/<tr class="([^"]*)">(.*?)<\/tr>/gs)].map(([, state = '', inner = '']) => ({
    state,
    cells: [...inner.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/gs)].map(([, cell = '']) => textOf(cell)),
  }));
}

/** 类名是 name 的那一段的字；没有这一段是 null。 */
function paragraph(html: string, name: string): string | null {
  return new RegExp(`<p class="${name}">(.*?)</p>`, 's').exec(html)?.[1] ?? null;
}

const BLANK = ['', '', ''];

describe('考勤卡画出来（CardBlock）', () => {
  it('标题、规则、表头，一班一行', () => {
    const html = cardHtml({ card: card('o') });
    expect(html).toMatch(/^<section class="st-card"><h2>考勤卡<\/h2>/);
    expect(paragraph(html, 'st-card-rule')).toBe(cardRule(card('o'), STANDARD, zh));
    expect([...html.matchAll(/<th scope="col">(.*?)<\/th>/g)].map(([, text]) => text)).toEqual(['班', '要赶', '下班', '结果']);
    expect([...html.matchAll(/<th scope="row">(.*?)<\/th>/g)].map(([, text]) => text)).toEqual(['一', '二', '三', '四', '五']);
  });

  it('五格各一种结果：要赶的车、几点下班、结果；判负的没有几点下班；这一班是最后一格，标出来', () => {
    const played: Card = {
      pace: 'normal',
      punches: [
        punch('caught', 458),
        { line: 480, stamp: 'caught', finish: 455 },
        punch('missed', 467),
        punch('violation', 430),
        { line: 440, stamp: 'failed', finish: null },
      ],
    };
    const html = cardHtml({ card: played });
    expect(rowsOf(html)).toEqual([
      { state: '', cells: ['一', '16:10', '16:08', '赶上'] },
      { state: '', cells: ['二', '16:30', '16:05', '早 1 班'] },
      { state: '', cells: ['三', '16:10', '16:17', '差 7 分钟'] },
      { state: '', cells: ['四', '16:10', '15:40', '违规'] },
      { state: 'is-now', cells: ['五', '15:50', '', '判负'] },
    ]);
    // 打上去的钟点有自己的样子（像打卡钟打的），正好四个。
    expect(html.match(/<span class="st-card-hit">/g)).toHaveLength(4);
    expect(paragraph(html, 'st-card-tally')).toBe('2 比 3，这张卡没过。下一张赶得松一点。');
    expect(paragraph(html, 'st-card-practice')).toBeNull();
  });

  it('没打完：打过的后面空着', () => {
    const html = cardHtml({ card: card('ox') });
    expect(rowsOf(html)).toEqual([
      { state: '', cells: ['一', '16:10', '16:05', '赶上'] },
      { state: 'is-now', cells: ['二', '16:10', '16:17', '差 7 分钟'] },
      { state: '', cells: ['三', ...BLANK] },
      { state: '', cells: ['四', ...BLANK] },
      { state: '', cells: ['五', ...BLANK] },
    ]);
    expect(paragraph(html, 'st-card-tally')).toBe('1 比 1，还要赶上 2 班。');
  });

  it('回放还在放：这一格只写要赶的车，几点下班、结果和下面几比几先不写；前几格照写', () => {
    const html = cardHtml({ card: card('ox'), waiting: true, next: 480 });
    expect(rowsOf(html).slice(0, 3)).toEqual([
      { state: '', cells: ['一', '16:10', '16:05', '赶上'] },
      { state: 'is-now', cells: ['二', '16:10', '', ''] },
      // 下一班也要等放完才写。
      { state: '', cells: ['三', ...BLANK] },
    ]);
    expect(html.match(/st-card-hit/g)).toHaveLength(1);
    expect(paragraph(html, 'st-card-tally')).toBeNull();
    expect(html).not.toContain('is-next');
    expect(html).not.toContain('等你来上');
  });

  it('下一班挑好了，卡还没打完：下一行写它要赶的车，等你来上', () => {
    const html = cardHtml({ card: card('ox'), next: 480 });
    expect(rowsOf(html)[2]).toEqual({ state: 'is-next', cells: ['三', '16:30', '等你来上', ''] });
    expect(html.match(/is-next/g)).toHaveLength(1);
    expect(rowsOf(html)[1]?.state).toBe('is-now');
  });

  it('卡打完了：没有下一行，下一班打在新的一张上', () => {
    for (const marks of ['ooo', 'xvf', 'oxoxo']) {
      const html = cardHtml({ card: card(marks), next: 480 });
      expect(html, marks).not.toContain('is-next');
      expect(html, marks).not.toContain('等你来上');
      expect(html, marks).not.toContain('16:30');
    }
  });

  it('重玩是练习：卡照旧，哪一格都不标，写明不打卡；回放还在放也不空着', () => {
    for (const waiting of [false, true]) {
      const html = cardHtml({ card: card('ox'), punched: false, waiting });
      expect(rowsOf(html).slice(0, 2)).toEqual([
        { state: '', cells: ['一', '16:10', '16:05', '赶上'] },
        { state: '', cells: ['二', '16:10', '16:17', '差 7 分钟'] },
      ]);
      expect(paragraph(html, 'st-card-tally')).toBe('1 比 1，还要赶上 2 班。');
      expect(paragraph(html, 'st-card-practice')).toBe('重玩同一班是练习，不打卡。');
    }
  });

  it('一格都没打过就在练习（成绩清掉了又重玩）：五行空的，没有几比几', () => {
    const html = cardHtml({ card: card(''), punched: false });
    expect(rowsOf(html).map(({ state, cells }) => [state, ...cells.slice(1)])).toEqual(Array.from({ length: 5 }, () => ['', ...BLANK]));
    expect(paragraph(html, 'st-card-tally')).toBeNull();
    expect(rowsOf(cardHtml({ card: card(''), punched: false, next: 440 }))[0]).toEqual({
      state: 'is-next',
      cells: ['一', '15:50', '等你来上', ''],
    });
  });

  it('几行从 params 读；过没过、几成也是', () => {
    const params = withCard(7, 4);
    const html = cardHtml({ card: card('ooo'), next: 480, params });
    // 语言包只有一到五的写法，再多写数字。
    expect(rowsOf(html).map(({ cells }) => cells[0])).toEqual(['一', '二', '三', '四', '五', '6', '7']);
    expect(rowsOf(html)[3]).toEqual({ state: 'is-next', cells: ['四', '16:30', '等你来上', ''] });
    expect(paragraph(html, 'st-card-tally')).toBe('3 比 0，再赶上一班就过。');
    expect(paragraph(html, 'st-card-rule')).toContain('7 班里赶上 4 班就过');
  });

  it('用测试语言画没有中文，每一样字都从语言包取', () => {
    const html = renderToStaticMarkup(
      inTestLanguage(
        <>
          <CardBlock card={card('ovfo')} punched waiting={false} next={480} params={STANDARD} />
          <CardBlock card={card('xo')} punched={false} waiting={false} next={null} params={STANDARD} />
          <CardBlock card={{ pace: 'tight', punches: [punch('caught', 440), ...card('oo').punches] }} punched waiting={false} next={null} params={STANDARD} />
          <CardBlock card={card('xxx')} punched waiting={false} next={null} params={STANDARD} />
        </>,
      ),
    );
    expect(chineseIn(html)).toEqual([]);
    for (const mark of [
      '[card.title]',
      '[card.rule 5 3 4]',
      '[card.rule 5 3 3]',
      '[card.shift]',
      '[card.bus]',
      '[card.finish]',
      '[card.result]',
      '[card.nth 1]',
      '[card.nth 5]',
      '[card.caught]',
      '[card.early 1]',
      '[card.missedBy 7]',
      '[card.violation]',
      '[card.failed]',
      '[card.next]',
      '[card.tally 2 2 3]',
      '[card.tally 1 1 3]',
      '[card.passed 3 0 tighter]',
      '[card.lost 0 3 looser]',
      '[card.practice]',
    ]) {
      expect(html, mark).toContain(mark);
    }
  });
});

describe('留言卡下面那一句（noteWhy）', () => {
  it('例子各是各的那件事', () => {
    for (const [kind, deed] of Object.entries(NOTE_DEEDS)) expect(deed.kind).toBe(kind);
  });

  it.each<readonly [NoteDeed, string]>([
    ['towels', '你在 12 楼走廊停下来送了毛巾，花了 2 分钟。'],
    ['wallet', '你把 1201 捡到的钱包装袋登记，又打电话报了，花了 5 分钟。'],
    ['item', '你把 1202 捡到的东西装袋登记，花了 3 分钟。'],
    ['walletLeft', '你没管 1203 捡到的钱包，省了 5 分钟。'],
    ['itemLeft', '你没管 1204 捡到的东西，省了 3 分钟。'],
    ['impostor', '有人请你开门，你请对方用自己的房卡，花了 1 分钟。'],
    ['askedLater', '1205 的客人回来请你晚点再来，你 10:30 回去做完了。'],
    ['shower', '1206 里有淋浴声，你没敲门，12:00 才做完。'],
    ['repair', '你给 1207 报了修，花了 2 分钟。'],
    ['vip', '贵宾房 1301 的时限是 13:00，你 12:00 就做完了。'],
    ['rush', '前台催 1302，要 12:15 前做完，你 12:00 做完了。'],
  ])('%s：%s', (kind, text) => {
    expect(noteWhy(NOTE_DEEDS[kind], zh)).toBe(text);
  });
});

describe('留言卡的落款（noteFrom）', () => {
  it.each<readonly [NoteId, string]>([
    ['wallet.1', '1201'],
    ['vip.1', '1301'],
    ['repair.1', '1207'],
    ['towels.1', '12 楼的客人'],
    ['impostor.1', '13 楼的客人'],
    ['impostor.2', '前台'],
    ['repair.3', '工程部'],
  ])('%s：%s', (id, from) => {
    expect(noteFrom(noteOf(id), zh)).toBe(from);
  });

  it('目录里的每一张：落款是房间的写房号，是一层的写哪一层，前台、工程部写固定的字', () => {
    for (const id of NOTE_IDS) {
      const note = noteOf(id);
      const { from } = noteTags(id);
      const expected = {
        room: 'room' in note.deed ? String(note.deed.room) : '没有房间',
        floor: 'floor' in note.deed ? `${note.deed.floor} 楼的客人` : '不知道哪一层',
        desk: '前台',
        engineering: '工程部',
      }[from];
      expect(noteFrom(note, zh), id).toBe(expected);
    }
  });

  it('目录的落款和那件事对不上时，那件事知道哪儿就写哪儿，不空着', () => {
    expect(noteFrom({ id: 'wallet.1', deed: NOTE_DEEDS.towels, sent: true }, zh)).toBe('12 楼的客人');
    expect(noteFrom({ id: 'towels.1', deed: NOTE_DEEDS.repair, sent: true }, zh)).toBe('1207');
  });
});

describe('留言卡画出来（NoteBlock）', () => {
  it('标题、正文、落款，下面一句写明为哪件事收到的', () => {
    expect(renderToStaticMarkup(<NoteBlock note={noteOf('shower.1')} />)).toBe(
      '<section class="gn"><h2>前台转来一张卡</h2><blockquote class="gn-card">' +
        `<p class="gn-text">${zh.notes['shower.1'].text}</p><footer class="gn-from">1206</footer></blockquote>` +
        '<p class="gn-why">1206 里有淋浴声，你没敲门，12:00 才做完。</p></section>',
    );
  });

  it('每一张都画自己的正文', () => {
    for (const id of NOTE_IDS) {
      const html = renderToStaticMarkup(<NoteBlock note={noteOf(id)} />);
      expect(html, id).toContain(`<p class="gn-text">${zh.notes[id].text}</p>`);
      expect(html, id).toContain(`<footer class="gn-from">${noteFrom(noteOf(id), zh)}</footer>`);
      expect(html, id).toContain(`<p class="gn-why">${noteWhy(noteOf(id).deed, zh)}</p>`);
    }
  });

  it('用测试语言画没有中文，每一张、每件事、每种落款都从语言包取', () => {
    for (const id of NOTE_IDS) {
      const html = renderToStaticMarkup(inTestLanguage(<NoteBlock note={noteOf(id)} />));
      expect(chineseIn(html), id).toEqual([]);
      expect(html, id).toContain('[note.title]');
      expect(html, id).toContain(`[notes.${id}.text]`);
      expect(html, id).toContain(`[note.from.${noteTags(id).from}`);
      expect(html, id).toContain(`[note.why.${noteTags(id).deed} `);
    }
  });
});
