/**
 * 结算页（docs/DESIGN.md 屏幕清单的"结算"）：班次结束以后，你和新手这一班的成绩和路线。阶段 1 只和新手比
 * （docs/TASKS.md 结算页那一项，2026-11-25 用户定），星级、遗憾值、老手和全知的线等阶段 2。
 *
 * 1. 属性只有结算数据和 params（shift.ts 的 SettlementData，由 settlementProps 给出），加上五个回调：回到班次、
 *    再玩这一局、换一局、回首页（在那里换难度）、复制链接。拿不到 World、State 和种子，复制的是什么、换成哪一班都由 App 决定。结算页揭晓真相是
 *    允许的（新手的路线、它在哪被拒、收工时你不知道的摘牌）。
 * 2. 从上到下，也是 DOM 的顺序和 Tab 的顺序：页头（游戏名、难度档、"结算"、回到班次）；结论（图标加一句早晚，下面是两边的
 *    等效下班时间、等效下班时间怎么算、新手是谁）；成绩表和四个按钮；轨迹图。宽屏上轨迹图在左、成绩表在右
 *    （index.css 的 grid-template-areas），窄屏一列，照 DOM 的顺序排。
 * 3. 结论前面一个图标（icons.tsx 的 VerdictIcon），不用颜色表示好坏。结论的 h2 挂上以后取得焦点（tabIndex 为 -1），
 *    读屏软件切屏后从这里读起。
 * 4. 成绩表两列（你、新手），行依次是：还完车（强制下班的那一格后面写明）；罚时（两边至少一边罚过的类，每类一行，格子写
 *    间数、房号和分钟数，没罚过写"没有"；一类都没有时只列一行"罚时 没有 没有"）；等效下班时间（加粗）；步行。还完车加
 *    各行罚时正好是等效下班时间，表就是一道加法。有"没做完的房间"那一行时，表下说明请勿打扰房按真相算；你没做、到你收工时
 *    还挂着请勿打扰的房间（settlement.ts 的 hungAtQuit），表下再写一句它们不算没做完（只写你的：新手的那一格自己说明了
 *    它罚了哪几间）。钟点一律用 clock.ts 的 toClock，几乎什么都没做的班次里等效下班时间会过 24 点，toClock 写成 25:10
 *    这样，照写。
 *    列宽由 colgroup 定：行头一列固定宽，你、新手两列等宽（index.css 用 table-layout: fixed），罚时的格子再长也只在自己
 *    那一列里换行，钟点和步行的分钟数不拆行。
 * 5. 轨迹图显示哪几条线是这一页自己的状态（两条都看、只看你、只看新手），只影响画面，和班次无关，不进 reducer。
 *    切换按钮是 ShownSwitch，轨迹图是 RouteMap.tsx，两个都不带状态，按 shown 画；这里只把状态接上（渲染测试才测得到三种）。
 * 6. 强调色在这一页只给新手的线（设计里对手的线用强调色），按钮和切换不用强调色（index.css）。
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useText } from '../content';
import { toClock, type Params } from '../engine';
import { CopyLink } from './CopyLink';
import { forcedNote, penaltyCell, shownText, sideName, verdictText } from './format';
import { VerdictIcon } from './icons';
import { ROUTE_SHOWN, SIDES, type RouteShown } from './route';
import { RouteMap } from './RouteMap';
import { penaltyRows, verdictOf, type PenaltyKind, type ScoreCard, type Settlement } from './settlement';
import type { SettlementData } from './shift';

export interface SettlementScreenProps extends SettlementData {
  /** 回到班次结束时的主界面。 */
  readonly onBack: () => void;
  /** 再玩这一局：同一个种子和难度档，从开工重来。 */
  readonly onReplay: () => void;
  /** 换一局：新的种子，同一个难度档。 */
  readonly onNewShift: () => void;
  /** 回首页：新的种子，在首页可以换难度再开工。 */
  readonly onHome: () => void;
  /** 复制这一班的链接，返回是否成功（交给 CopyLink）。只是一个回调，结算页不知道种子。 */
  readonly onCopyLink: () => Promise<boolean>;
}

export function SettlementScreen({
  settlement,
  params,
  onBack,
  onReplay,
  onNewShift,
  onHome,
  onCopyLink,
}: SettlementScreenProps) {
  const t = useText();
  const [shown, setShown] = useState<RouteShown>('both');
  const headingRef = useRef<HTMLHeadingElement>(null);
  // 结论挂上以后取得焦点（文件开头第 3 条）。
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  const verdict = verdictOf(settlement.lead);
  const rows = penaltyRows(settlement);
  const { you, novice } = settlement;

  return (
    <main className="settlement">
      <header className="st-header">
        <h1>{t.title}</h1>
        <span className="st-tier">{t.tier[params.tier]}</span>
        <span className="st-title">{t.settlement.title}</span>
        <button type="button" className="st-back st-button" onClick={onBack}>
          {t.settlement.back}
        </button>
      </header>

      <section className={`st-verdict is-${verdict.code}`}>
        <h2 tabIndex={-1} ref={headingRef}>
          <VerdictIcon code={verdict.code} />
          {verdictText(verdict, t)}
        </h2>
        <p className="st-headline">
          {t.settlement.headline(toClock(you.score.equivalentFinish), toClock(novice.score.equivalentFinish))}
        </p>
        <p className="st-formula">{t.settlement.formula}</p>
        <p className="st-about">{t.settlement.noviceAbout}</p>
      </section>

      <div className="st-body">
        <aside className="st-side">
          <ScoreTable settlement={settlement} params={params} rows={rows} />
          {rows.includes('unfinished') && <p className="st-note">{t.settlement.unfinishedNote}</p>}
          {you.hungAtQuit.length > 0 && <p className="st-note">{t.settlement.hungNote(you.hungAtQuit)}</p>}
          <div className="st-actions">
            <button type="button" className="st-replay st-button" onClick={onReplay}>
              {t.settlement.replay}
            </button>
            <button type="button" className="st-new st-button" onClick={onNewShift}>
              {t.settlement.newShift}
            </button>
            <button type="button" className="st-home st-button" onClick={onHome}>
              {t.settlement.home}
            </button>
            <CopyLink onCopy={onCopyLink} />
          </div>
        </aside>

        <section className="st-route">
          <h2>{t.settlement.routeTitle}</h2>
          <ShownSwitch shown={shown} onShow={setShown} />
          <RouteMap logs={{ you: you.log, novice: novice.log }} params={params} shown={shown} />
        </section>
      </div>
    </main>
  );
}

export interface ShownSwitchProps {
  /** 现在显示的是哪几条线，那个按钮是按下的。 */
  readonly shown: RouteShown;
  /** 点了一个按钮：换成它。 */
  readonly onShow: (shown: RouteShown) => void;
}

/** 轨迹图的显示切换：两条都看、只看你、只看新手。不带状态。 */
export function ShownSwitch({ shown, onShow }: ShownSwitchProps) {
  const t = useText();
  return (
    <div className="st-shown" role="group" aria-label={t.settlement.shownLabel}>
      {ROUTE_SHOWN.map((option) => (
        <button
          key={option}
          type="button"
          className="st-button"
          data-shown={option}
          aria-pressed={shown === option}
          onClick={() => onShow(option)}
        >
          {shownText(option, t)}
        </button>
      ))}
    </div>
  );
}

interface ScoreTableProps {
  readonly settlement: Settlement;
  readonly params: Params;
  /** 要列的罚时（settlement.ts 的 penaltyRows）。 */
  readonly rows: readonly PenaltyKind[];
}

/** 成绩表，行见文件开头第 4 条。 */
function ScoreTable({ settlement, params, rows }: ScoreTableProps) {
  const t = useText();
  const text = t.settlement;
  const row = (name: string, head: string, cell: (card: ScoreCard) => ReactNode) => (
    <tr key={name} className="st-row" data-row={name}>
      <th scope="row">{head}</th>
      {SIDES.map((side) => (
        <td key={side} data-side={side}>
          {cell(settlement[side])}
        </td>
      ))}
    </tr>
  );
  return (
    <table className="st-table">
      <caption>{text.tableLabel}</caption>
      {/* 行头一列固定宽，你、新手两列平分剩下的宽度（index.css 的 table-layout: fixed）：罚得多的一边不会把另一边挤窄。 */}
      <colgroup>
        <col className="st-col-head" />
        {SIDES.map((side) => (
          <col key={side} className="st-col-side" />
        ))}
      </colgroup>
      <thead>
        <tr>
          <td />
          {SIDES.map((side) => (
            <th key={side} scope="col" data-side={side}>
              {sideName(side, t)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {row('returned', text.returned, (card) => {
          const note = forcedNote(card, params, t);
          return (
            <>
              <span className="mono">{toClock(card.score.finishMinute)}</span>
              {note !== null && <span className="st-forced">{note}</span>}
            </>
          );
        })}
        {rows.length === 0
          ? row('penalties', text.penalties, () => text.noPenalty)
          : rows.map((kind) => row(kind, text.penaltyKind[kind], (card) => penaltyCell(card, kind, t)))}
        {row('equivalentFinish', text.equivalentFinish, (card) => (
          <span className="mono">{toClock(card.score.equivalentFinish)}</span>
        ))}
        {row('walked', text.walked, (card) => text.minutes(card.score.walkedMinutes))}
      </tbody>
    </table>
  );
}
