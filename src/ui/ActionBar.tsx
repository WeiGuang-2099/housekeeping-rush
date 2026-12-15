/**
 * 动作栏：动作预览和五个动作按钮（docs/DESIGN.md 核心循环的第 2 步和"动作预览"）。贴在屏幕底部（index.css），
 * 任务单再长、在手机上看平面图时也看得见。打扫是点平面图上的房间或任务单上的房号，这里是补货、打给主管、休息、等待、收工还车。
 *
 * 点了先预览：标题和几句代价（format.ts 的 planLines），等待还能选 1 到上限之间的分钟数（硬约束 11）。
 * 合法才能确认；确认后不能撤销，确认之前可以取消或者换一个（docs/DESIGN.md 的"撤销"）。不合法的写出原因（cannotText，
 * 一般就是 illegalText）。
 * 键盘上 Enter 确认、Esc 取消（shortcuts.ts，App 在 document 上听），确认、取消按钮的提示文字（title）写着这个。
 * 等几分钟的按钮带 data-wait，五个动作按钮带 data-action，快捷键认得焦点停在哪一个上。
 * 只剩一种动作能做时（17:00 以后、14:30 起还没休息、班次结束），别的按钮不能点（preview.ts 的 canPick），
 * 没选动作时把这条原因写在预览的位置上。文字一律从语言包取。
 *
 * 上一个动作的结果（format.ts 的 resultLines）：开门那一刻玩家的视线停在刚按的确认按钮上，手机上任务单在平面图下面看不到，
 * 做完的房间还会挪到任务单最下面、淡显，所以没选动作时，先在预览的位置写一句"房号 开门看到：描述"。敲门被拒、打完电话
 * 也一样，房间的状态变了，页面上却没有一句话，所以写客人说几点以后再来、主管这次报了哪些房间。补完货、休息完也写一句
 * （几点补完、车里几份；几点休息完）：不写的话确认以后就退回提示，玩家拿不准动作做了没有（试玩反馈）。
 * 路过或停留在门口看到请勿打扰房摘了牌，任务单那一行只是悄悄改成已摘牌，所以另写一句在门口看到哪几间摘了牌；
 * 哪种动作都可能顺带看到，这一句跟在动作本身的结果后面。做完一间贵宾房赶上了时限、做完了最后一间能做的房间，也各写一句
 * （比时限早几分钟；都做完了，现在收工的话几点还完车）：做完以后一句回应都没有，玩家不知道这一下做得好不好、接下来
 * 该收工了（2026-12-14 GPT 试玩反馈）。结果最多三句（format.ts 的 resultLines）。每一句带 data-result（是哪一句，
 * rooms.ts 的 resultKinds），确认以后的动效（motion.ts）照它找到这一句，在它说的事发生的那一刻露出来。只看最后一条日志：
 * 选了动作时由预览替掉，取消预览以后又出现，做了下一个动作就没有了。不另外记状态，全由 View 推出。
 * 开门看到不写进预览：预览发生在确认之前，没开过门的房间还不知道描述；开过门又没做完的只有被 17:00 截断的，那时房间都不能点。
 *
 * 看结算：确认收工还车（含 17:00 以后的强制下班）会自动进结算页（shift.ts），结算页的"回到班次"回到这里，看结束时的
 * 主界面（什么都不能点）。这时没选动作，在"HH:MM 还完车，班次结束"后面放一个"看结算"按钮，点了回结算页。
 * 只看 View 的 ended，进行中不画；不给 onSettlement 也不画。按钮画出来时取得焦点：班次结束会自动进结算页，
 * 所以这只在从结算页回来时发生，按下去的"回到班次"已经卸载，焦点落在这里，不掉到 body 上。
 */

import { useEffect, useRef } from 'react';
import { useText, type UiText } from '../content';
import { toClock, type Action, type Params, type View } from '../engine';
import { actionTitle, cannotText, illegalText, planLines, resultLines, type ResultLine } from './format';
import { BUTTONS, buttonAction, canPick, globalReason, waitLimit, type Preview } from './preview';
import type { ScreenProps } from './shift';

export interface ActionBarProps extends ScreenProps {
  /** 正在预览的动作和它的预览；没有为 null。 */
  readonly preview: Preview | null;
  readonly onSelect: (action: Action) => void;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  /** 班次结束以后去结算页；不给就不画"看结算"（见文件开头）。 */
  readonly onSettlement?: () => void;
}

export function ActionBar({ view, params, preview, onSelect, onCancel, onConfirm, onSettlement }: ActionBarProps) {
  const t = useText();
  const limit = waitLimit(view, params);
  const selectedType = preview?.action.type ?? null;
  const ended = view.ended !== null;
  const settleRef = useRef<HTMLButtonElement>(null);
  // 从结算页回来时焦点落在"看结算"上（见文件开头）。
  useEffect(() => {
    if (ended) settleRef.current?.focus();
  }, [ended]);

  return (
    <section className="action-bar" aria-label={t.actions.label}>
      <div className="ab-preview" aria-live="polite" aria-label={t.preview.label}>
        {preview === null ? (
          <>
            <Idle notes={idleNotes(view, params, t)} />
            {ended && onSettlement !== undefined && (
              <button type="button" className="ab-settle" ref={settleRef} onClick={onSettlement}>
                {t.settlement.open}
              </button>
            )}
          </>
        ) : (
          <>
            <div className="ab-head">
              <h2 className="ab-title">{actionTitle(preview.action, t)}</h2>
              <div className="ab-decide">
                <button type="button" className="ab-cancel" title={t.shortcuts.cancel} onClick={onCancel}>
                  {t.preview.cancel}
                </button>
                <button
                  type="button"
                  className="ab-confirm"
                  title={t.shortcuts.confirm}
                  disabled={!preview.ok}
                  onClick={onConfirm}
                >
                  {t.preview.confirm}
                </button>
              </div>
            </div>
            {preview.ok ? (
              <ul className="ab-lines">
                {planLines(preview.plan, view, params, t).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : (
              <p className="ab-cannot">
                {t.preview.cannot}
                {cannotText(preview.reason, view, params, t)}
              </p>
            )}
            {preview.action.type === 'wait' && limit !== null && (
              <div className="ab-wait" role="group" aria-label={t.preview.waitPick}>
                <span className="ab-wait-label">{t.preview.waitPick}</span>
                {Array.from({ length: limit }, (_, index) => index + 1).map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    className="ab-wait-option mono"
                    data-wait={minutes}
                    aria-pressed={preview.action.type === 'wait' && preview.action.minutes === minutes}
                    onClick={() => onSelect({ type: 'wait', minutes })}
                  >
                    {minutes}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      <div className="ab-buttons">
        {BUTTONS.map((type) => {
          const action = buttonAction(type, view, params);
          return (
            <button
              key={type}
              type="button"
              className="ab-button"
              data-action={type}
              disabled={!canPick(view, params, action)}
              aria-pressed={selectedType === type}
              onClick={() => onSelect(action)}
            >
              {t.actions[type]}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** 没选动作时预览位置上的字，先写 results 再写 note，为 null 的不写。 */
interface IdleNotes {
  /**
   * 上一个动作的结果，最多三句：动作本身的结果，做完赶上时限的贵宾房，做完最后一间，在门口看到的摘牌（后两句不会一起出现，
   * 见 format.ts 的 resultLines）。没有就是空的。
   */
  readonly results: readonly ResultLine[];
  /** 一句说明：班次结束了写几点还完车；只剩一种动作能做时写原因；平常是提示，有上一个动作的结果时不写提示。 */
  readonly note: string | null;
}

/**
 * 没选动作时预览位置上的字。班次结束了只写几点还完车（还车路上看到的摘牌也不写）；有全局的原因（14:30 起只能休息、
 * 17:00 以后只能还车）时写原因，上一个动作的结果照写；都没有时，有结果就只写结果，没有就写提示。
 */
function idleNotes(view: View, params: Params, t: UiText): IdleNotes {
  if (view.ended !== null) return { results: [], note: t.preview.ended(toClock(view.minute)) };
  const results = resultLines(view, params, t);
  const reason = globalReason(view, params);
  if (reason !== null) return { results, note: illegalText(reason, t) };
  return { results, note: results.length === 0 ? t.preview.hint : null };
}

/**
 * 没选动作时预览位置上的几句：先写上一个动作的结果，再写说明。每句结果带 data-result（是哪一句），确认以后的动效照它找到
 * 这一句，在那件事发生的时刻让它出现（motion.ts）。
 */
function Idle({ notes }: { readonly notes: IdleNotes }) {
  return (
    <>
      {notes.results.map((line) => (
        <p key={line.kind} className="ab-result" data-result={line.kind}>
          {line.text}
        </p>
      ))}
      {notes.note !== null && <p className="ab-hint">{notes.note}</p>}
    </>
  );
}
