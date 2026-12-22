/**
 * 结算页（docs/DESIGN.md 屏幕清单的"结算"）：班次结束以后，你、新手和全知这一班的成绩和路线，离全知还差多少（遗憾值），
 * 事后看。结论照旧和新手比（阶段 1，docs/TASKS.md 结算页那一项，2026-11-25 用户定）；全知、遗憾值、事后看和轨迹图的对手
 * 是关口以后的第 2 批提前加的（2026-12-14），星级和老手等阶段 2。判负和违规是事件进界面时加的（阶段 2 事件一项的第三步，
 * docs/specs/2026-12-19-事件的界面.md 第 6 节）。
 *
 * 1. 属性只有结算数据和 params（shift.ts 的 SettlementData，由 settlementProps 给出）、事后看（hindsight，App 画完结算页
 *    以后才算好，之前是 null，算的时候抛了错是 'failed'）、本机成绩记下的这一次（record，records.ts 的 PlayOutcome，
 *    App 在画到屏幕上以前记好，之前是 null），加上六个回调：回到班次、再玩这一局、换一局、回首页（在那里换难度）、
 *    复制链接、复制挑战。拿不到 World、State 和种子，复制的是什么、换成哪一班都由 App 决定。结算页揭晓真相是允许的
 *    （新手和全知的路线、它们在哪被拒、收工时你不知道的摘牌）。
 * 2. 从上到下，也是 DOM 的顺序和 Tab 的顺序：页头（游戏名、难度档、"结算"、回到班次）；结论（图标加一句和新手比的早晚，
 *    下面是三边的等效下班时间、遗憾值、违规的话一句违规在哪儿、等效下班时间怎么算、新手是谁、全知是谁）；成绩表、表下说明、
 *    事后看、你的记录和五个按钮（再玩这一局、换一局、回首页、复制挑战、复制链接，后两个共用一行提示）；
 *    轨迹图（对手切换、显示切换、图）。宽屏上轨迹图在左、成绩表那一栏在右（index.css 的 grid-template-areas），窄屏一列，
 *    照 DOM 的顺序排。
 * 3. 结论前面一个图标（icons.tsx 的 VerdictIcon），不用颜色表示好坏。结论的 h2 挂上以后取得焦点（tabIndex 为 -1），
 *    读屏软件切屏后从这里读起。遗憾值那一句是 format.ts 的 regretText：比全知晚、一样、比全知还早（全知是近似的）。
 *    违规的班次（settlement.ts 的 violations 不空）照常比，遗憾值下面一句写每一次违规的时刻、房间和省了几分钟
 *    （violationsText）：0 分钟的违规选项让你显得早，这一句让人看得出早在哪儿。
 * 4. 成绩表三列（你、新手、全知，route.ts 的 SIDES，和轨迹图共用一份名单），行依次是：还完车（强制下班的那一格后面写明）；
 *    罚时（三边至少一边罚过的类，每类一行，格子分两行：罚多少分钟，下面一行淡色的房号；没罚过写"没有"；一类都没有时只列一行"罚时 没有 没有
 *    没有"）；等效下班时间（加粗）；步行。还完车加各行罚时正好是等效下班时间，表就是一道加法。有"没做完的房间"那一行时，
 *    表下说明请勿打扰房按真相算；你没做、到你收工时还挂着请勿打扰的房间（settlement.ts 的 hungAtQuit），表下再写一句它们
 *    不算没做完（只写你的：新手、全知的那一格自己说明了罚了哪几间）。钟点一律用 clock.ts 的 toClock，几乎什么都没做的班次里
 *    等效下班时间会过 24 点，toClock 写成 25:10 这样，照写。
 *    列宽由 colgroup 定：行头一列固定宽，三边三列等宽（index.css 用 table-layout: fixed），罚时的格子再长也只在自己那一列
 *    里换行，钟点和步行的分钟数不拆行；窄屏上表的字小一号，手机宽度也放得下。
 * 5. 判负的班次（settlement.ts 的 FailedSettlement，docs/DESIGN.md 的"违规和判负"）：结论写判负（图标是叉），下面一句写
 *    几点在哪间房帮人开了门、班次就此结束（failureText），再一句新手和全知照常的等效下班时间；不写早晚和遗憾值。成绩表里
 *    你那一列的还完车和等效下班时间写判负，罚时写不计，步行照写；罚时的行只看新手和全知（penaltyRows）。没有事后看那一块。
 *    你的记录、按钮和轨迹图照常（轨迹图画到判负的那一刻，盖判负的章）。
 * 6. 事后看那一块是 HindsightBlock.tsx，按 hindsight 画（null 时写正在算，'failed' 时写没算出来），房里多乱那一句来自 settlement.mess，一开始就有。
 * 7. 轨迹图的对手（新手或全知，默认新手）和显示哪几条线（两条都看、只看你、只看对手，默认两条都看）是这一页自己的状态，
 *    只影响画面，和班次无关，不进 reducer。切换按钮是 RivalSwitch、ShownSwitch，轨迹图是 RouteMap.tsx，三个都不带状态，
 *    按 rival、shown 画；这里只把状态接上（渲染测试才测得到各种组合）。换对手不改显示哪几条：只看对手时换了对手，
 *    看的就是新的对手。轨迹图的章（stampOf）：判负的班次盖判负，违规的班次盖违规，RouteMap 只在画了你的线时盖。
 * 8. 强调色在这一页只给对手的线（设计里对手的线用强调色，新手和全知一样），按钮和切换不用强调色（index.css）。
 * 9. 你的记录（关口以后的第 3 批，RecordBlock）：这是第几次玩完这一班、算数还是练习、和以前最好的一次比、旧版本的成绩
 *    不拿来比，判负、违规的照实说（format.ts 的 recordLines），最后一句小字成绩只存在这个浏览器里或者没能存下
 *    （recordNote）。record 为 null（还没记下）时整块不画：App 在画到屏幕上以前就记好了，用户看不到空的那一刻。
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useText } from '../content';
import { toClock, type Params } from '../engine';
import { CopyLink } from './CopyLink';
import {
  failureText,
  forcedNote,
  penaltyCell,
  recordLines,
  recordNote,
  regretText,
  shownText,
  sideName,
  verdictText,
  violationsText,
} from './format';
import { HindsightBlock } from './HindsightBlock';
import { VerdictIcon } from './icons';
import type { PlayOutcome } from './records';
import { RIVALS, ROUTE_SHOWN, SIDES, type Rival, type RouteShown, type RouteStamp, type Side } from './route';
import { RouteMap } from './RouteMap';
import { penaltyRows, verdictOf, type Hindsight, type PenaltyKind, type ScoreCard, type Settlement } from './settlement';
import type { SettlementData } from './shift';

export interface SettlementScreenProps extends SettlementData {
  /** 事后看：App 画完结算页以后才算好，之前是 null，算的时候抛了错是 'failed'（App.tsx 开头第 9 条）。判负的班次不用它。 */
  readonly hindsight: Hindsight | 'failed' | null;
  /** 本机成绩记下的这一次：App 在画到屏幕上以前记好，之前是 null（App.tsx 开头第 10 条）。 */
  readonly record: PlayOutcome | null;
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
  /** 复制挑战（一段话加这一班的链接），返回是否成功。话由 App 拼，结算页不知道种子。 */
  readonly onCopyChallenge: () => Promise<boolean>;
}

export function SettlementScreen({
  settlement,
  params,
  hindsight,
  record,
  onBack,
  onReplay,
  onNewShift,
  onHome,
  onCopyLink,
  onCopyChallenge,
}: SettlementScreenProps) {
  const t = useText();
  const [rival, setRival] = useState<Rival>('novice');
  const [shown, setShown] = useState<RouteShown>('both');
  const headingRef = useRef<HTMLHeadingElement>(null);
  // 结论挂上以后取得焦点（文件开头第 3 条）。
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  const rows = penaltyRows(settlement);
  const { you, novice, oracle } = settlement;
  const code = settlement.kind === 'failed' ? 'failed' : verdictOf(settlement.lead).code;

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

      <section className={`st-verdict is-${code}`}>
        <h2 tabIndex={-1} ref={headingRef}>
          <VerdictIcon code={code} />
          {settlement.kind === 'failed' ? t.settlement.failed : verdictText(verdictOf(settlement.lead), t)}
        </h2>
        {settlement.kind === 'failed' ? (
          <>
            <p className="st-failure">{failureText(settlement.failure, t)}</p>
            <p className="st-headline">
              {t.settlement.failedHeadline(
                toClock(novice.score.equivalentFinish),
                toClock(oracle.score.equivalentFinish),
              )}
            </p>
          </>
        ) : (
          <>
            <p className="st-headline">
              {t.settlement.headline(
                toClock(settlement.you.score.equivalentFinish),
                toClock(novice.score.equivalentFinish),
                toClock(oracle.score.equivalentFinish),
              )}
            </p>
            <p className="st-regret">{regretText(settlement.regret, t)}</p>
            <ViolationNote settlement={settlement} />
          </>
        )}
        <p className="st-formula">{t.settlement.formula}</p>
        <p className="st-about">{t.settlement.noviceAbout}</p>
        <p className="st-about">{t.settlement.oracleAbout}</p>
      </section>

      <div className="st-body">
        <aside className="st-side">
          <ScoreTable settlement={settlement} params={params} rows={rows} />
          {rows.includes('unfinished') && <p className="st-note">{t.settlement.unfinishedNote}</p>}
          {settlement.kind === 'scored' && settlement.you.hungAtQuit.length > 0 && (
            <p className="st-note">{t.settlement.hungNote(settlement.you.hungAtQuit)}</p>
          )}
          {settlement.kind === 'scored' && <HindsightBlock hindsight={hindsight} mess={settlement.mess} params={params} />}
          <RecordBlock outcome={record} />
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
            <CopyLink onCopy={onCopyLink} onCopyChallenge={onCopyChallenge} />
          </div>
        </aside>

        <section className="st-route">
          <h2>{t.settlement.routeTitle}</h2>
          <RivalSwitch rival={rival} onRival={setRival} />
          <ShownSwitch shown={shown} rival={rival} onShow={setShown} />
          <RouteMap logs={{ you: you.log, novice: novice.log, oracle: oracle.log }} params={params} shown={shown} rival={rival} stamp={stampOf(settlement)} />
        </section>
      </div>
    </main>
  );
}

/** 轨迹图的章（文件开头第 7 条）：判负的班次盖判负，违规的班次盖违规，都不是不盖。 */
export function stampOf(settlement: Settlement): RouteStamp | null {
  if (settlement.kind === 'failed') return 'failed';
  return settlement.violations.length > 0 ? 'violation' : null;
}

/** 违规的那一句（文件开头第 3 条）；没违规不画。 */
function ViolationNote({ settlement }: { readonly settlement: Extract<Settlement, { readonly kind: 'scored' }> }) {
  const t = useText();
  const note = violationsText(settlement.violations, t);
  return note === null ? null : <p className="st-violation">{note}</p>;
}

export interface RecordBlockProps {
  /** 本机成绩记下的这一次；还没记下时为 null，整块不画。 */
  readonly outcome: PlayOutcome | null;
}

/** 你的记录那一块（文件开头第 9 条）。 */
export function RecordBlock({ outcome }: RecordBlockProps) {
  const t = useText();
  if (outcome === null) return null;
  return (
    <section className="st-record">
      <h2>{t.records.title}</h2>
      {recordLines(outcome, t).map((line) => (
        <p key={line}>{line}</p>
      ))}
      <p className="st-record-note">{recordNote(outcome, t)}</p>
    </section>
  );
}

export interface RivalSwitchProps {
  /** 现在的对手，那个按钮是按下的。 */
  readonly rival: Rival;
  /** 点了一个按钮：换成它。 */
  readonly onRival: (rival: Rival) => void;
}

/** 轨迹图的对手切换：和谁比，新手、全知。组名也写在按钮前面（读屏软件读组名，那几个字不再读一遍）。不带状态。 */
export function RivalSwitch({ rival, onRival }: RivalSwitchProps) {
  const t = useText();
  return (
    <div className="st-rival" role="group" aria-label={t.settlement.rivalLabel}>
      <span className="st-switch-label" aria-hidden="true">
        {t.settlement.rivalLabel}
      </span>
      {RIVALS.map((option) => (
        <button
          key={option}
          type="button"
          className="st-button"
          data-rival={option}
          aria-pressed={rival === option}
          onClick={() => onRival(option)}
        >
          {sideName(option, t)}
        </button>
      ))}
    </div>
  );
}

export interface ShownSwitchProps {
  /** 现在显示的是哪几条线，那个按钮是按下的。 */
  readonly shown: RouteShown;
  /** 现在的对手：只看对手的那个按钮写它的名字。 */
  readonly rival: Rival;
  /** 点了一个按钮：换成它。 */
  readonly onShow: (shown: RouteShown) => void;
}

/** 轨迹图的显示切换：两条都看、只看你、只看对手（新手或全知）。不带状态。 */
export function ShownSwitch({ shown, rival, onShow }: ShownSwitchProps) {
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
          {shownText(option, rival, t)}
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

/** 一边的成绩单；判负的班次里你没有成绩单，是 null（文件开头第 5 条）。 */
function cardFor(settlement: Settlement, side: Side): ScoreCard | null {
  switch (side) {
    case 'you':
      return settlement.kind === 'failed' ? null : settlement.you;
    case 'novice':
      return settlement.novice;
    case 'oracle':
      return settlement.oracle;
  }
}

/** 成绩表，行见文件开头第 4 条；判负的班次里你那一列见第 5 条。 */
function ScoreTable({ settlement, params, rows }: ScoreTableProps) {
  const t = useText();
  const text = t.settlement;
  const row = (name: string, head: string, cell: (card: ScoreCard | null) => ReactNode) => (
    <tr key={name} className="st-row" data-row={name}>
      <th scope="row">{head}</th>
      {SIDES.map((side) => (
        <td key={side} data-side={side}>
          {cell(cardFor(settlement, side))}
        </td>
      ))}
    </tr>
  );
  // 判负的班次里你没有成绩单，步行的分钟数从日志算（settlement.ts 的 FailedCard）。
  const failedWalk = settlement.kind === 'failed' ? settlement.you.walkedMinutes : 0;
  return (
    <table className="st-table">
      <caption>{text.tableLabel}</caption>
      {/* 行头一列固定宽，三边三列平分剩下的宽度（index.css 的 table-layout: fixed）：罚得多的一边不会把别的挤窄。 */}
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
          if (card === null) return <span className="st-failed-cell">{text.failedCell}</span>;
          const note = forcedNote(card, params, t);
          return (
            <>
              <span className="mono">{toClock(card.score.finishMinute)}</span>
              {note !== null && <span className="st-forced">{note}</span>}
            </>
          );
        })}
        {rows.length === 0
          ? row('penalties', text.penalties, (card) => (card === null ? text.noScore : text.noPenalty))
          : rows.map((kind) =>
              row(kind, text.penaltyKind[kind], (card) => {
                if (card === null) return text.noScore;
                const cell = penaltyCell(card, kind, t);
                if (cell === null) return text.noPenalty;
                return (
                  <>
                    {cell.total}
                    <span className="st-pen-rooms">{cell.rooms}</span>
                  </>
                );
              }),
            )}
        {row('equivalentFinish', text.equivalentFinish, (card) =>
          card === null ? (
            <span className="st-failed-cell">{text.failedCell}</span>
          ) : (
            <span className="mono">{toClock(card.score.equivalentFinish)}</span>
          ),
        )}
        {row('walked', text.walked, (card) => text.minutes(card === null ? failedWalk : card.score.walkedMinutes))}
      </tbody>
    </table>
  );
}
