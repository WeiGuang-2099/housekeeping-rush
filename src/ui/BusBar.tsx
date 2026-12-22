/**
 * 主界面贴顶的那一条（docs/DESIGN.md 的"成败：每班赶一班车"，2026-12-22 用户定"分钟为主带几成"）：大字写余量，还经得起耽误
 * 几分钟；旁边小字写把握，十次里有几次赶得上。最左边是大字的钟点，现在几点，正在预览时下面写预览到几点。和时间轴一起贴在
 * 屏幕顶上，往下滚也看得见。
 *
 * 1. 写什么由 bus.ts 的 busBar 定（只读 View 和 params）。只在确认以后变，预览里不写：写了等于替玩家挑动作（docs/DESIGN.md 的
 *    "撤销"）。慢慢开的那扇门揭晓以前，这里还是确认以前的样子，只有钟点到了门口（ShiftScreen.tsx）。
 * 2. 数后面跟着刚才这一步让余量多了、少了几分钟（change），没变就不写：余量每一步为什么变，玩家自己对得上。大字的提示文字写
 *    "最早"是怎么加出来的（format.ts 的 earliestSum）。
 * 3. 班次结束以后（从结算页回来看）只写今天要赶的是哪班。
 */

import { useText } from '../content';
import { toClock, type Minute } from '../engine';
import type { BusBar as Bar } from './bus';
import { earliestSum, oddsText, signed, slackText } from './format';

export interface BusBarProps {
  /** 现在几点；正在预览的动作最晚做到几点，没有为 null。 */
  readonly now: Minute;
  readonly until: Minute | null;
  readonly line: Minute;
  /** 余量和把握；班次结束了为 null。 */
  readonly bar: Bar | null;
  /** 刚才这一步余量多了（正数）、少了（负数）几分钟。 */
  readonly change: Minute;
}

export function BusBar({ now, until, line, bar, change }: BusBarProps) {
  const t = useText();
  return (
    <section className="bus-bar" aria-label={t.bus.bar.label}>
      <p className="bb-clock">
        <span className="bb-now mono">{toClock(now)}</span>
        <span className={`bb-until${until === null ? '' : ' is-preview'}`}>
          {until === null ? t.timeline.now : t.timeline.previewTo(toClock(until))}
        </span>
      </p>
      {bar === null ? (
        <p className="bb-odds">{t.bus.line(toClock(line))}</p>
      ) : (
        <>
          <p className={`bb-slack${bar.slack < 0 || bar.today === 'void' ? ' is-short' : ''}`}>
            <BigNumber bar={bar} />
            {change !== 0 && bar.today !== 'void' && (
              <span className="bb-change" title={t.bus.bar.changeTitle(change)}>
                <span className="bb-just">{t.bus.bar.change} </span>
                <span className="mono">{signed(change)}</span>
              </span>
            )}
          </p>
          <p className="bb-odds">{oddsText(bar, t)}</p>
        </>
      )}
    </section>
  );
}

function BigNumber({ bar }: { readonly bar: Bar }) {
  const t = useText();
  const { which, before, number, after } = slackText(bar, t);
  const now = bar.earliest.at - Object.values(bar.earliest.parts).reduce((sum, minutes) => sum + minutes, 0);
  return (
    <span className="bb-big" title={earliestSum(now, bar.earliest, t)}>
      {which !== '' && <span className="bb-which">{which} </span>}
      {before}
      {number !== '' && <b className="mono">{number}</b>}
      {after}
    </span>
  );
}
