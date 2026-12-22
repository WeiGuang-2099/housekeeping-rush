/**
 * 考勤卡（card.ts，docs/DESIGN.md 的"成败"第二节）在结算页上的样子：五行，一班一行，写要赶的车、几点下班、赶没赶上；下面一句
 * 几比几。
 *
 * 1. 这一班打的那一格（punched）是最后一行，底色深一点。回放还在放的时候（waiting）只写要赶的车，几点下班空着：放完才打上去。
 * 2. 卡还没打完、下一班已经挑好（next 是它要赶的车）时，再往下一行写它，几点下班那一格写"等你来上"。
 * 3. 重玩同一班是练习，不打卡：卡照旧，下面写一句。
 */

import { useText } from '../content';
import { toClock, type Minute, type Params } from '../engine';
import { cardVerdict, type Card } from './card';
import { cardRule, punchText, tallyText } from './format';

export interface CardBlockProps {
  readonly card: Card;
  /** 这一班打了卡：card 的最后一格就是它。练习为 false。 */
  readonly punched: boolean;
  /** 回放还没放完，这一格先空着。 */
  readonly waiting: boolean;
  /** 下一班要赶的车；还没挑好为 null。 */
  readonly next: Minute | null;
  readonly params: Params;
}

export function CardBlock({ card, punched, waiting, next, params }: CardBlockProps) {
  const t = useText();
  const current = punched ? card.punches.length - 1 : -1;
  const tally = waiting && punched ? null : tallyText(card, params, t);
  const coming = !waiting && next !== null && cardVerdict(card, params) === 'open' ? card.punches.length : -1;
  return (
    <section className="st-card">
      <h2>{t.card.title}</h2>
      <p className="st-card-rule">{cardRule(card, params, t)}</p>
      <table>
        <thead>
          <tr>
            <th scope="col">{t.card.shift}</th>
            <th scope="col">{t.card.bus}</th>
            <th scope="col">{t.card.finish}</th>
            <th scope="col">{t.card.result}</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: params.bus.card.rounds }, (_, index) => {
            const punch = card.punches[index];
            const hidden = index === current && waiting;
            const state = index === current ? 'is-now' : index === coming ? 'is-next' : '';
            return (
              <tr key={index} className={state}>
                <th scope="row">{t.card.nth(index + 1)}</th>
                <td className="mono">{punch !== undefined ? toClock(punch.line) : index === coming && next !== null ? toClock(next) : ''}</td>
                <td>
                  {punch !== undefined && !hidden && punch.finish !== null && (
                    <span className="st-card-hit">{toClock(punch.finish)}</span>
                  )}
                  {index === coming && t.card.next}
                </td>
                <td>{punch !== undefined && !hidden && punchText(punch, params, t)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {tally !== null && <p className="st-card-tally">{tally}</p>}
      {!punched && <p className="st-card-practice">{t.card.practice}</p>}
    </section>
  );
}
