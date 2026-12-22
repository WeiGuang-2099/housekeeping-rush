/**
 * 结算页（docs/DESIGN.md 屏幕清单的"结算"和"成败"）：班次结束以后，先放一遍今天怎么跑的，再盖章：今天那班车赶上没有。下面是
 * 考勤卡、几颗星、和老手比、和全知比的两本账，和上一局比、事后看、成绩表。
 *
 * 1. 属性只有结算数据和 params（shift.ts 的 SettlementData）、赶没赶上车（bus.ts 的 BusResult）、上一局的你（重玩同一班才有）、
 *    事后看（App 画完结算页以后才算好，之前是 null，算的时候抛了错是 'failed'）、本机成绩记下的这一次（records.ts 的
 *    PlayOutcome，App 在画到屏幕上以前记好，之前是 null）、下一班要赶的车（App 挑好下一班以后才有），加上六个回调。拿不到
 *    World、State 和种子，复制的是什么、换成哪一班都由 App 决定。结算页揭晓真相是允许的。
 * 2. 两个阶段。刚下班（fresh）先放回放（playing）：只有左边那张纸在动，右边只有考勤卡，这一班的那一格空着，别的都不画，不提前
 *    说出结果。放完（或者跳过）才露出结论（told），以后随时能再放，别的不再藏。从主界面回来看结算、系统设了减少动态效果、
 *    判负的班次（没有成绩，没法比），都直接是第二个阶段。放的时候你做完一间响一下，你还完车盖章那一下按赶上没有响两种声音。
 * 3. 上半：左边是回放和轨迹图（RaceStage.tsx），右边是结论（ResultBlock：几点下班、盖的章、赶哪班车、罚时、几颗星、两本账、
 *    违规或者判负的那一句）、考勤卡（CardBlock.tsx）和按钮；这一班收到了留言卡（NoteBlock.tsx）的，压在轨迹图下面。下半两栏：
 *    和上一局比、事后看在左，成绩表、三个对手是谁、你的记录在右。窄屏一列，照 DOM 的顺序，所以上半几块的先后跟着阶段换：
 *    放的时候图在前，露出结论以后结论在前（不然手机上要往下翻一屏才看得到），留言卡跟在按钮后面；宽屏上位置不变（index.css）。
 * 4. 焦点：放的时候在左边那张纸的标题上（Esc 跳到结尾），结论露出来时移到结论的 h2 上，读屏软件从那里读起；窄屏上它也就
 *    滚进了视野。都是 tabIndex 为 -1 的标题，不画焦点框。拖进度条、看整天、再放一遍会换另一张图，手机上两张不一样高，页面
 *    跟着滚同样多（goTo），那一排控件留在原来的高度，不从手指下面跳开。
 * 5. 对手默认是上一局的你，没有上一局就是老手；换对手、看哪几条线是这一页自己的状态，不进 reducer。放的时候换对手，从头放。
 * 6. 成绩表四列（你、老手、新手、全知，route.ts 的 SIDES），行依次是：还完车（强制下班的那一格后面写明）；罚时（四边至少一边
 *    罚过的类，每类一行，格子分两行：罚多少分钟，下面一行淡色的房号；没罚过写"没有"；一类都没有时只列一行"罚时"）；等效下班
 *    时间（加粗）；步行。还完车加各行罚时正好是等效下班时间，表就是一道加法。有"没做完的房间"那一行时，表下说明请勿打扰房按
 *    真相算；到你收工时还挂着请勿打扰的房间（settlement.ts 的 hungAtQuit），表下再写一句它们不算没做完。钟点一律用 toClock，
 *    几乎什么都没做的班次会过 24 点，写成 25:10 这样，照写。列宽由 colgroup 定（index.css 的 table-layout: fixed）。
 * 7. 判负的班次（FailedSettlement，docs/DESIGN.md 的"违规和判负"）：章上写判负，下面写几点在哪间房帮人开了门、三个对手照常的
 *    等效下班时间；没有星级、两本账、和上一局比、事后看。成绩表里你那一列的还完车和等效下班时间写判负，罚时写不计，步行照写。
 *    左边只有轨迹图，画到判负的那一刻，盖判负的章。违规的班次照常比，不计星、不算赶上，写明违规在哪儿、省了几分钟。
 * 8. 强调色在这一页只给对手（线、点、填色）和"再来一班"那个按钮（index.css）。
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useText } from '../content';
import { toClock, type Minute, type Params } from '../engine';
import { playMotion, prefersStill } from './animate';
import type { BusResult } from './bus';
import { CardBlock } from './CardBlock';
import { compareRuns } from './compare';
import { CopyLink } from './CopyLink';
import { floorGeometry } from './floorGeometry';
import {
  accountsText,
  busText,
  compareLines,
  failureText,
  forcedNote,
  penalisedText,
  penaltyCell,
  recordLines,
  recordNote,
  shownText,
  sideName,
  stampNote,
  starLines,
  violationsText,
} from './format';
import { HindsightBlock } from './HindsightBlock';
import { watchEscape } from './keyboard';
import { NoteBlock } from './NoteBlock';
import { RaceStage, RivalSwitch } from './RaceStage';
import type { PlayOutcome } from './records';
import { doneBy, minuteAtMs, msAt, lightAt, raceOf } from './replay';
import { revealTracks, stampTracks, type ScreenBox } from './reveal';
import { RIVALS, ROUTE_SHOWN, SIDES, type Rival, type RouteShown, type RouteStamp, type Side } from './route';
import { RouteMap } from './RouteMap';
import { penaltyRows, type Hindsight, type PenaltyKind, type ScoreCard, type Settlement } from './settlement';
import { scrollDown } from './scroll';
import type { SettlementData } from './shift';
import { SoundSwitch, useSound } from './SoundProvider';
import { startTicker } from './ticker';

export interface SettlementScreenProps extends SettlementData {
  /** 今天那班车赶上没有。 */
  readonly bus: BusResult;
  /** 上一局的你：重玩同一班、上一局有成绩才有。 */
  readonly last: ScoreCard | null;
  /** 事后看：App 画完结算页以后才算好，之前是 null，算的时候抛了错是 'failed'（App.tsx 开头第 9 条）。判负的班次不用它。 */
  readonly hindsight: Hindsight | 'failed' | null;
  /** 本机成绩记下的这一次：App 在画到屏幕上以前记好，之前是 null（App.tsx 开头第 10 条）。 */
  readonly record: PlayOutcome | null;
  /** 下一班要赶的车；App 还没挑好下一班时是 null。 */
  readonly next: Minute | null;
  /** 刚下班：先放回放再给结论。从主界面回来看结算为 false。 */
  readonly fresh: boolean;
  /** 回到班次结束时的主界面。 */
  readonly onBack: () => void;
  /** 再玩这一局：同一个种子和难度档，从开工重来。 */
  readonly onReplay: () => void;
  /** 再来一班：新的种子，同一个难度档。 */
  readonly onNewShift: () => void;
  /** 回首页：新的种子，在首页可以换难度再开工。 */
  readonly onHome: () => void;
  /** 复制这一班的链接，返回是否成功（交给 CopyLink）。只是一个回调，结算页不知道种子。 */
  readonly onCopyLink: () => Promise<boolean>;
  /** 复制挑战（一段话加这一班的链接），返回是否成功。话由 App 拼，结算页不知道种子。 */
  readonly onCopyChallenge: () => Promise<boolean>;
}

/** 两边都还完车以后停多久才露出结论（毫秒）：看清章上的字。 */
const HOLD_MS = 900;
/** 结论露出来以后依次浮上来的几块。 */
const RISING = ['.st-result > p', '.st-card-tally', '.st-actions', '.gn', '.st-details > *'];

export function SettlementScreen(props: SettlementScreenProps) {
  const { settlement, params, bus, last, hindsight, record, next, fresh } = props;
  const t = useText();
  const { play } = useSound();
  const scored = settlement.kind === 'scored' ? settlement : null;
  const [playing, setPlaying] = useState(fresh && scored !== null);
  const [told, setTold] = useState(!playing);
  const [minute, setMinute] = useState<number | null>(playing ? 0 : null);
  const [picked, setPicked] = useState<Rival | null>(null);
  const [shown, setShown] = useState<RouteShown>('both');
  const rootRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLHeadingElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** 放完那一刻章在图上的位置；跳过去的、不必动的为 null。 */
  const landing = useRef<ScreenBox | null>(null);
  /** 换成另一张图以前，进度条那一排控件离屏幕顶上多少像素；不是那样换的为 null。 */
  const held = useRef<number | null>(null);

  const rivals = last === null ? RIVALS.filter((each) => each !== 'last') : RIVALS;
  const rival = picked ?? (last === null ? 'veteran' : 'last');
  const against = rival === 'last' ? (last ?? settlement.veteran) : settlement[rival];
  const geometry = useMemo(() => floorGeometry(params), [params]);
  const race = useMemo(
    () => (scored === null ? null : raceOf(scored.you, against, rival, scored.vips, bus.line, params, geometry)),
    [scored, against, rival, bus.line, params, geometry],
  );

  // 拖着看的时候换了对手，这一天可能变短：停在新的尽头。
  const now = minute === null || race === null ? null : Math.min(minute, race.end);

  const goTo = (next: Minute | null): void => {
    if ((next === null) !== (minute === null)) held.current = controlsTop(rootRef.current);
    setMinute(next);
  };
  const end = (skipped: boolean): void => {
    landing.current = skipped || told ? null : boxOf(rootRef.current?.querySelector('.race-stamp'));
    setPlaying(false);
    setTold(true);
    // 头一回放完，整页换个样子，焦点交给结论；再放一遍放完只换图，控件留在原来的高度。
    if (told) goTo(null);
    else setMinute(null);
  };
  // 图换成了另一张：控件留在原来的高度（文件开头第 4 条）。
  useLayoutEffect(() => {
    const before = held.current;
    const after = controlsTop(rootRef.current);
    held.current = null;
    if (before !== null && after !== null) scrollDown(after - before);
  }, [minute === null]);
  // 按时间往前放（文件开头第 2 条）；换了对手 race 跟着变，从头放。
  useLayoutEffect(() => {
    if (!playing || race === null) return undefined;
    if (!told && prefersStill()) {
      end(true);
      return undefined;
    }
    // 放到了第几分钟，还没开始是负的。
    let before = -1;
    return startTicker(
      msAt(race.table, race.end) + HOLD_MS,
      (ms) => {
        const now = minuteAtMs(race.table, ms);
        if (doneBy(race.you, now) > doneBy(race.you, before)) play('room');
        if (before < race.you.back && race.you.back <= now) play(bus.stamp === 'caught' ? 'punch' : 'away');
        before = now;
        setMinute(now);
      },
      () => end(false),
    );
  }, [playing, race]);
  // 正在放的时候按 Esc 跳到结尾，焦点在哪里都一样。
  useEffect(() => (playing ? watchEscape(() => end(true)) : undefined), [playing]);
  // 结论露出来那一下的动画（reveal.ts）；跳过去的不放。
  useLayoutEffect(() => {
    const from = landing.current;
    landing.current = null;
    if (!told || from === null || rootRef.current === null) return undefined;
    const heading = { target: '.st-result h2', from, to: boxOf(headingRef.current) };
    return playMotion(rootRef.current, revealTracks(heading, '.st-card .is-now .st-card-hit', RISING));
  }, [told]);
  // 焦点（文件开头第 4 条）。
  useEffect(() => {
    (told ? headingRef : stageRef).current?.focus();
  }, [told]);

  const rows = penaltyRows(settlement);
  const whole = (
    <RouteMap logs={{ you: settlement.you.log, rival: against.log }} params={params} shown={shown} rival={rival} stamp={stampOf(settlement)} />
  );
  const switches = <ShownSwitch shown={shown} rival={rival} onShow={setShown} />;

  const stage =
    scored === null || race === null ? (
      <section className="st-stage" key="stage">
        <div className="race-top">
          <h2>{t.settlement.routeTitle}</h2>
          <RivalSwitch rivals={rivals} rival={rival} onRival={setPicked} />
        </div>
        {whole}
        {switches}
      </section>
    ) : (
      <RaceStage
        key="stage"
        race={race}
        geometry={geometry}
        vips={scored.vips}
        params={params}
        rival={rival}
        rivals={rivals}
        lead={against.score.equivalentFinish - scored.you.score.equivalentFinish}
        minute={now}
        playing={playing}
        stamp={playing && now !== null && now >= race.you.back ? <RaceStamp bus={bus} /> : null}
        whole={whole}
        switches={switches}
        headingRef={stageRef}
        onRival={setPicked}
        onSkip={() => end(true)}
        onAgain={() => {
          goTo(0);
          setPlaying(true);
        }}
        onMinute={goTo}
      />
    );
  const side = (
    <div className="st-side" key="side">
      {told && <ResultBlock settlement={settlement} bus={bus} params={params} headingRef={headingRef} />}
      {record !== null && (
        <CardBlock card={record.card} punched={record.play === 1} waiting={!told} next={next} params={params} />
      )}
      {told && (
        <div className="st-actions">
          <button type="button" className="st-new st-button" onClick={props.onNewShift}>
            {next === null ? t.settlement.newShift : t.settlement.nextShift(toClock(next))}
          </button>
          <button type="button" className="st-replay st-button" onClick={props.onReplay}>
            {t.settlement.replay}
          </button>
          <button type="button" className="st-home st-button" onClick={props.onHome}>
            {t.settlement.home}
          </button>
          <CopyLink onCopy={props.onCopyLink} onCopyChallenge={props.onCopyChallenge} />
        </div>
      )}
    </div>
  );

  const note = record === null || record.note === null ? null : <NoteBlock key="note" note={record.note} />;

  return (
    <main className="settlement" ref={rootRef}>
      <header className="st-header">
        <h1>{t.title}</h1>
        <span className="st-tier">{t.tier[params.tier]}</span>
        <span className="st-title">{t.settlement.title}</span>
        <SoundSwitch />
        <button type="button" className="st-back st-button" onClick={props.onBack}>
          {t.settlement.back}
        </button>
      </header>

      <div className="st-top" style={race === null ? undefined : { background: lightAt(now ?? race.end) }}>
        {told ? [side, note, stage] : [stage, side]}
      </div>

      {told && (
        <div className="st-details">
          <div className="st-column">
            {scored !== null && last !== null && (
              <section className="st-compare">
                <h2>{t.compare.title}</h2>
                {compareLines(compareRuns(scored.you, last, params), t).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </section>
            )}
            {scored !== null && <HindsightBlock hindsight={hindsight} mess={scored.mess} params={params} />}
          </div>
          <div className="st-column">
            <section className="st-score">
              <ScoreTable settlement={settlement} params={params} rows={rows} />
              <p className="st-note">{t.settlement.formula}</p>
              {rows.includes('unfinished') && <p className="st-note">{t.settlement.unfinishedNote}</p>}
              {scored !== null && scored.you.hungAtQuit.length > 0 && (
                <p className="st-note">{t.settlement.hungNote(scored.you.hungAtQuit)}</p>
              )}
              <details className="st-rivals">
                <summary>{t.settlement.rivalsTitle}</summary>
                <p>{t.settlement.veteranAbout}</p>
                <p>{t.settlement.noviceAbout}</p>
                <p>{t.settlement.oracleAbout}</p>
              </details>
            </section>
            <RecordBlock outcome={record} />
          </div>
        </div>
      )}
    </main>
  );
}

/** 元素在屏幕上的位置；没有这个元素为 null。 */
function boxOf(element: Element | null | undefined): ScreenBox | null {
  return element?.getBoundingClientRect() ?? null;
}

/** 回放里你还完车，盖在图上的章：几点下班、赶上没有。放完缩进右边的结论，那里有同样的字，所以读屏软件不读它。 */
function RaceStamp({ bus }: { readonly bus: BusResult }) {
  const t = useText();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => (ref.current === null ? undefined : playMotion(ref.current, stampTracks('.race-stamp'))), []);
  return (
    <div className="race-stamp-place" ref={ref} aria-hidden="true">
      <p className="race-stamp">
        {bus.finish !== null && <b>{toClock(bus.finish)}</b>}
        <span>{t.bus.stamp[bus.stamp]}</span>
      </p>
    </div>
  );
}

interface ResultBlockProps {
  readonly settlement: Settlement;
  readonly bus: BusResult;
  readonly params: Params;
  readonly headingRef: Ref<HTMLHeadingElement>;
}

/** 结论（文件开头第 3、7 条）。 */
function ResultBlock({ settlement, bus, params, headingRef }: ResultBlockProps) {
  const t = useText();
  const note = stampNote(bus, t);
  const lines: (string | null)[] =
    settlement.kind === 'failed'
      ? [
          failureText(settlement.failure, t),
          t.settlement.failedHeadline(
            toClock(settlement.veteran.score.equivalentFinish),
            toClock(settlement.novice.score.equivalentFinish),
            toClock(settlement.oracle.score.equivalentFinish),
          ),
        ]
      : [
          busText(bus, t),
          penalisedText(settlement.you, t),
          violationsText(settlement.violations, t),
          ...starLines(settlement, params, t),
          accountsText(settlement, t),
        ];
  return (
    <section className={`st-result is-${bus.stamp}`}>
      <h2 tabIndex={-1} ref={headingRef}>
        {bus.finish !== null && <span className="st-finish">{toClock(bus.finish)}</span>}
        <span className="st-stamp">{t.bus.stamp[bus.stamp]}</span>
        {note !== null && <span className="st-stamp-note">{note}</span>}
      </h2>
      {lines.map((line) => line !== null && <p key={line}>{line}</p>)}
    </section>
  );
}

/** 轨迹图的章（文件开头第 7 条）：判负的班次盖判负，违规的班次盖违规，都不是不盖。 */
export function stampOf(settlement: Settlement): RouteStamp | null {
  if (settlement.kind === 'failed') return 'failed';
  return settlement.violations.length > 0 ? 'violation' : null;
}

export interface RecordBlockProps {
  /** 本机成绩记下的这一次；还没记下时为 null，整块不画。 */
  readonly outcome: PlayOutcome | null;
}

/** 你的记录（format.ts 的 recordLines、recordNote）：这是第几次玩完、算数还是练习、和以前最好的一次比，存没存下。 */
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

/** 进度条那一排控件离屏幕顶上多少像素。 */
function controlsTop(root: HTMLElement | null): number | null {
  return root?.querySelector('.race-controls')?.getBoundingClientRect().top ?? null;
}

export interface ShownSwitchProps {
  /** 现在显示的是哪几条线，那个按钮是按下的。 */
  readonly shown: RouteShown;
  /** 现在的对手：只看对手的那个按钮写它的名字。 */
  readonly rival: Rival;
  /** 点了一个按钮：换成它。 */
  readonly onShow: (shown: RouteShown) => void;
}

/** 轨迹图的显示切换：两条都看、只看你、只看对手。不带状态。 */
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

/** 一边的成绩单；判负的班次里你没有成绩单，是 null。 */
function cardFor(settlement: Settlement, side: Side): ScoreCard | null {
  if (side !== 'you') return settlement[side];
  return settlement.kind === 'failed' ? null : settlement.you;
}

/** 成绩表，行见文件开头第 6 条；判负的班次里你那一列见第 7 条。 */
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
      {/* 行头一列固定宽，四边四列平分剩下的宽度（index.css 的 table-layout: fixed）：罚得多的一边不会把别的挤窄。 */}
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
