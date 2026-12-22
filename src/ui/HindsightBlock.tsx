/**
 * 结算页的"事后看"那一块（docs/DESIGN.md 的"事后看"）：拿全知那时的打算比，你这一班亏得最多的几步；白跑（敲门被拒、
 * 听到淋浴声）单列；最后一句是这一班房里比按线索估的乱多少。结算页（SettlementScreen.tsx）把它放在成绩表和表下说明的
 * 后面、你的记录和按钮的前面。判负的班次没有成绩，也就没有这一块（SettlementScreen.tsx 开头第 5 条）。
 *
 * 1. 属性：事后看（settlement.ts 的 Hindsight，App 画完结算页以后才算好，之前是 null）、房里多乱（Settlement 的 mess，
 *    结算一开始就有）和 params。拿不到 World、State 和种子。不带状态。
 * 2. 还没算好（null）：写"正在算"，那一段标 aria-busy。算的时候抛了错（'failed'，App.tsx 开头第 9 条）：写"没算出来"，
 *    不再标 aria-busy。房里多乱那一句不等事后看，一开始就写。
 * 3. 算好以后，按这个顺序：
 *    - 有列出的几步（moments）时，先一句开头（拿全知比、含运气），再列成 ol，按时刻（settlement.ts 已排好）。每项两行：
 *      几点、你做了什么、亏几分钟（format.ts 的 momentText；回应事件的一步写明是什么事件、选了哪一种，到了门口没进去的
 *      写明原因）；全知那时的打算（adviceText，打算回应事件时写明按规矩怎么做）。不显示序号（index.css），
 *      免得读成"第一亏"：排的是时刻，不是亏得多少。
 *    - 有白跑（refusals：敲门被拒、听到淋浴声）时一句，写明是碰运气（refusalsText）。
 *    - 两样都没有时一句：挑不出亏的地方。你比全知还早时 moments 一定是空的，也走这一句或者只有敲门被拒那一句。
 * 4. 文字都从语言包取（useText），句子由 format.ts 拼。
 */

import { useText } from '../content';
import type { Params } from '../engine';
import { adviceText, messLuckText, momentText, refusalsText } from './format';
import type { Hindsight, MessLuck } from './settlement';

export interface HindsightBlockProps {
  /** 事后看；App 还没算好时是 null，算的时候抛了错是 'failed'。 */
  readonly hindsight: Hindsight | 'failed' | null;
  /** 这一班房里多乱：最后一句，不等事后看。 */
  readonly mess: MessLuck;
  readonly params: Params;
}

/** 事后看那一块，内容见文件开头。 */
export function HindsightBlock({ hindsight, mess, params }: HindsightBlockProps) {
  const t = useText();
  const text = t.settlement;
  return (
    <section className="st-hindsight">
      <h2>{text.hindsightTitle}</h2>
      <div className="st-hs-body" aria-busy={hindsight === null}>
        {hindsight === null ? (
          <p className="st-hs-pending">{text.pending}</p>
        ) : hindsight === 'failed' ? (
          <p className="st-hs-failed">{text.hindsightFailed}</p>
        ) : (
          <HindsightFound hindsight={hindsight} params={params} />
        )}
      </div>
      <p className="st-hs-mess">{messLuckText(mess, t)}</p>
    </section>
  );
}

/** 算好以后的样子（文件开头第 3 条）。 */
function HindsightFound({ hindsight, params }: { readonly hindsight: Hindsight; readonly params: Params }) {
  const t = useText();
  const text = t.settlement;
  const { moments } = hindsight;
  const refusals = refusalsText(hindsight.refusals, t);
  if (moments.length === 0 && refusals === null) return <p className="st-hs-none">{text.nothingToBlame}</p>;
  return (
    <>
      {moments.length > 0 && (
        <>
          <p className="st-hs-intro">{text.hindsightIntro}</p>
          <ol className="st-moments">
            {moments.map((moment, index) => (
              <li key={index} className="st-moment">
                <span className="st-moment-did">{momentText(moment, params, t)}</span>
                <span className="st-moment-advice">{adviceText(moment, t)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      {refusals !== null && <p className="st-hs-refusals">{refusals}</p>}
    </>
  );
}
