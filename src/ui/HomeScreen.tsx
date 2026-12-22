/**
 * 首页：开工之前的那一屏（shift.ts 的 page 为 'home'）。样子是开工前领到的一张派房单（2026-12-13 用户在三个改版方向里选的
 * "派房单"，样稿在 reports/，只留本机）：游戏名居中；表头一行格子写楼层、房间、接班、下班（format.ts 的 homeFacts）和难度，
 * 最后一格是开工；下面一段开场，再下面是"怎么玩"（Guide.tsx）。印上去的用墨色，你填的用强调色：选中的难度打的勾、开工按钮。
 *
 * 1. 只拿这一班的 params、今天要赶的那班车（line，App 从开工的 View 算好的，写在下班那一格，换一档就跟着变）、能不能选难度
 *    （picking）、上次成绩（record）、考勤卡（card）和两个回调：拿不到 World、State 和种子，开工前什么隐藏信息也看不到。
 * 2. 网址没带种子（picking 为 true）：难度那一格是三档各一个单选按钮，选中的是这一班的档，下面一行写这一档的说明（format.ts
 *    的 tierNote）。换一档就调 onPick，App 改写网址、派发 pick，这一班按新的档重新生成，表头和"怎么玩"里的数字跟着变。
 * 3. 网址带了种子（别人给的链接，试玩用的也是）：难度那一格只写这一班的档名和说明，不能改，开工就是链接里的这一班。
 * 4. 开工是表单的提交按钮：在单选按钮上按回车也是开工。调 onStart，App 派发 begin。
 * 5. 首页画出来时游戏名取得焦点（tabIndex 为 -1，同主界面），从结算页回首页以后，读屏软件从这一屏的开头读起。
 * 6. 上次成绩（关口以后的第 3 批，records.ts 的 HomeRecord，App 画首页时从本机存储读）：表头下面、开场前面一句，这一班
 *    你玩过就写玩过几次、第一次和最好的一次，只在旧版本玩过就说那时的成绩不拿来比，没玩过就写上次玩完的那一班（format.ts
 *    的 homeRecordText），用强调色，像写在单子上的；考勤卡打过了就再写一句几比几（tallyText）；下面一句成绩只存在这个
 *    浏览器里，没能存下的（saved 为 false）照实说没能存下。一条记录都没有（record 为 null）时不画。
 */

import { useEffect, useRef, type FormEvent } from 'react';
import { useText } from '../content';
import type { Minute, Params, Tier } from '../engine';
import type { Card } from './card';
import { homeFacts, homeRecordText, tallyText, tierNote } from './format';
import { Guide } from './Guide';
import type { HomeRecord } from './records';

/** 三档，选难度那一组按这个顺序排。 */
export const TIERS: readonly Tier[] = ['standard', 'tight', 'weekend'];

export interface HomeScreenProps {
  /** 这一班的参数：开工就是它。picking 为 true 时它的档就是选中的那一档。 */
  readonly params: Params;
  /** 今天要赶的那班车。 */
  readonly line: Minute;
  /** 能不能选难度（文件开头第 2、3 条）。 */
  readonly picking: boolean;
  /** 上次成绩（文件开头第 6 条）；一条记录都没有时为 null。 */
  readonly record: HomeRecord | null;
  /** 考勤卡（card.ts）；一格都没打过时为 null。 */
  readonly card: Card | null;
  /** 上面两样存在浏览器里了；没能存下、只在这次打开页面里记着的为 false。 */
  readonly saved: boolean;
  /** 选了另一档。 */
  readonly onPick: (tier: Tier) => void;
  /** 开工。 */
  readonly onStart: () => void;
}

export function HomeScreen({ params, line, picking, record, card, saved, onPick, onStart }: HomeScreenProps) {
  const t = useText();
  const tally = card === null ? null : tallyText(card, params, t);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onStart();
  };

  return (
    <main className="home">
      <div className="home-sheet">
        <h1 ref={headingRef} tabIndex={-1}>
          {t.title}
        </h1>

        <form className="home-start" onSubmit={submit}>
          <dl className="home-facts">
            {homeFacts(params, line, t).map((fact) => (
              <div key={fact.term}>
                <dt>{fact.term}</dt>
                <dd className={fact.clock ? 'mono' : undefined}>{fact.text}</dd>
              </div>
            ))}
          </dl>
          {picking ? (
            <fieldset className="home-tiers">
              <legend>{t.home.pickTitle}</legend>
              {TIERS.map((tier) => (
                <label key={tier} className="home-tier">
                  <input type="radio" name="tier" value={tier} checked={tier === params.tier} onChange={() => onPick(tier)} />
                  {t.tier[tier]}
                </label>
              ))}
              <p className="home-note">{tierNote(params, t)}</p>
            </fieldset>
          ) : (
            <div className="home-tiers">
              <p className="home-label">{t.home.pickTitle}</p>
              <p className="home-value">{t.tier[params.tier]}</p>
              <p className="home-note">{tierNote(params, t)}</p>
            </div>
          )}
          <button className="home-go" type="submit">
            {t.home.start}
          </button>
        </form>

        {record !== null && (
          <div className="home-record">
            <p className="home-record-line">{homeRecordText(record, t)}</p>
            {tally !== null && <p className="home-record-line">{t.home.card(tally)}</p>}
            <p className="home-record-note">{saved ? t.records.local : t.records.notSaved}</p>
          </div>
        )}

        <p className="home-intro">{t.home.intro}</p>

        <Guide params={params} line={line} />
      </div>
    </main>
  );
}
