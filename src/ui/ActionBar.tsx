/**
 * 动作栏：动作预览和五个动作按钮（docs/DESIGN.md 核心循环的第 2 步和"动作预览"）。贴在屏幕底部（index.css），
 * 任务单再长、在手机上看平面图时也看得见。打扫是点平面图上的房间或任务单上的房号，这里是补货、打给主管、休息、等待、收工还车。
 *
 * 点了先预览：标题和几句代价（format.ts 的 planLines），等待还能选 1 到上限之间的分钟数（硬约束 11）。
 * 合法才能确认；确认后不能撤销，确认之前可以取消或者换一个（docs/DESIGN.md 的"撤销"）。不合法的写出原因（cannotText，
 * 一般就是 illegalText）。
 * 键盘上 Enter 确认、Esc 取消（shortcuts.ts，App 在 document 上听），确认、取消按钮的提示文字（title）写着这个。
 * 等几分钟的按钮带 data-wait，五个动作按钮带 data-action，要回应的事件的选项按钮带 data-option，快捷键认得焦点停在哪一个上。
 * 只剩一种动作能做时（17:00 以后、14:30 起还没休息、有事件要先回应、班次结束），别的按钮不能点（preview.ts 的 canPick），
 * 没选动作时把这条原因写在预览的位置上。文字一律从语言包取。
 *
 * 上一个动作的结果（format.ts 的 resultLines）：开门那一刻玩家的视线停在刚按的确认按钮上，手机上任务单在平面图下面看不到，
 * 做完的房间还会挪到任务单最下面、淡显，所以没选动作时，先在预览的位置写一句"房号 开门看到：描述"。敲门被拒、打完电话
 * 也一样，房间的状态变了，页面上却没有一句话，所以写客人说几点以后再来、主管这次报了哪些房间。补完货、休息完也写一句
 * （几点补完、车里几份；几点休息完）：不写的话确认以后就退回提示，玩家拿不准动作做了没有（试玩反馈）。
 * 路过或停留在门口看到请勿打扰房摘了牌，任务单那一行只是悄悄改成已摘牌，所以另写一句在门口看到哪几间摘了牌；
 * 哪种动作都可能顺带看到，这一句跟在动作本身的结果后面。做完一间贵宾房赶上了时限、做完了最后一间能做的房间，也各写一句
 * （比时限早几分钟；都做完了，现在收工的话几点还完车）：做完以后一句回应都没有，玩家不知道这一下做得好不好、接下来
 * 该收工了（2026-12-14 GPT 试玩反馈）。事件（阶段 2）也写进结果句，不弹只有"知道了"的提示：听到淋浴声、客人回来请你稍后
 * 再来、加送毛巾以后没进门换掉这一步原来的那一句，加送毛巾、客人回来说请继续、前台催房、报修各加一句，回应以后也写一句。
 * 句数不定，每一句带 data-result（是哪一句，rooms.ts 的 resultKinds），按它排位置，确认以后的动效（motion.ts）照它找到
 * 这一句，在它说的事发生的那一刻露出来。只看最后一条日志：选了动作时由预览替掉，取消预览以后又出现，做了下一个动作就
 * 没有了。不另外记状态，全由 View 推出。
 * 开门看到不写进预览：预览发生在确认之前，没开过门的房间还不知道描述；开过门又没做完的那时只能接着做，预览写已经做了几分钟。
 *
 * 要回应的事件（docs/DESIGN.md 的"事件"，2026-12-19 事件的界面第 1 条）：失物和有人请你开门在一步结束时弹出，回应完才能做
 * 别的（View 的 prompts，一次回应排在第一个的）。不另开遮住屏幕的框（回应时可能正要看时间轴和任务单），放在动作栏里：
 * - 没选选项时：先是这一步的结果句和"有事件要先回应"（全局的原因：房间和五个按钮都点不了），下面是事件（PromptPanel）：
 *   两三句说明（format.ts 的 promptText），同一步弹出了不止一件时写后面还有几件，再是两个选项按钮，写做法和分钟数
 *   （optionText，分钟数是选项带的）。
 * - 选了一个选项：说明照旧，下面换成这个选项的预览（标题是选项按钮上的字，几句是几点做完和后果，违规、判负的那一句用醒目的
 *   样子），确认和取消。取消回到上一种。确认仍要按一下：帮人开门一按就判负，不能一点就生效。
 * 说明取得焦点（tabIndex 为 -1）：弹出的时候，选了一个选项、取消的时候（按下去的按钮卸掉了，焦点不掉到 body 上），读屏的人
 * 马上听到；它不是控件，焦点在它上面时 Enter 确认选中的选项（shortcuts.ts）。这一块的 aria-live 是 off：取得焦点时已经读了，
 * 不在播报区里再读一遍。确认以后的动效里它在这一步放完时才出现（motion.ts），减少动态效果时马上出现。
 *
 * 定成败的那扇门（ShiftScreen.tsx）：慢慢开着的时候（door.told 为 false）这里只写一句在敲哪间的门；揭晓以后，别的结果句后面
 * 多一句它是哪一档、要是另外两档今天那班车还有几成把握，一直留到做下一个动作。画着门的牌子（panel）搭在动作栏的上沿，不占这里的地方。
 *
 * 看结算：确认收工还车（含 17:00 以后的强制下班）会自动进结算页（shift.ts），结算页的"回到班次"回到这里，看结束时的
 * 主界面（什么都不能点）。这时没选动作，在"HH:MM 还完车，班次结束"（判负的班次写判负，没有成绩）后面放一个"看结算"按钮，
 * 点了回结算页。只看 View 的 ended，进行中不画；不给 onSettlement 也不画。按钮画出来时取得焦点：班次结束会自动进结算页，
 * 所以这只在从结算页回来时发生，按下去的"回到班次"已经卸载，焦点落在这里，不掉到 body 上。
 */

import { useEffect, useRef, type ReactNode, type Ref } from 'react';
import { useText, type UiText } from '../content';
import { toClock, type Action, type Params, type View } from '../engine';
import type { Door } from './door';
import {
  cannotText,
  doorText,
  illegalText,
  optionText,
  planLines,
  previewTitle,
  promptText,
  resultLines,
  type ResultLine,
} from './format';
import { BUTTONS, buttonAction, canPick, globalReason, waitLimit, type Preview } from './preview';
import type { PendingPrompt } from './rooms';
import type { ScreenProps } from './shift';

/** 这一步开了一扇定成败的门，和揭晓了没有。 */
export interface DoorNews extends Door {
  readonly told: boolean;
}

export interface ActionBarProps extends ScreenProps {
  /** 正在预览的动作和它的预览；没有为 null。 */
  readonly preview: Preview | null;
  /** 上一步开的是定成败的门（见文件开头）；不是、不给都没有那一句。 */
  readonly door?: DoorNews | null;
  /** 搭在上沿的牌子，没有为 null。 */
  readonly panel?: ReactNode;
  readonly onSelect: (action: Action) => void;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  /** 班次结束以后去结算页；不给就不画"看结算"（见文件开头）。 */
  readonly onSettlement?: () => void;
}

export function ActionBar({
  view,
  params,
  preview,
  door = null,
  panel = null,
  onSelect,
  onCancel,
  onConfirm,
  onSettlement,
}: ActionBarProps) {
  const t = useText();
  const limit = waitLimit(view, params);
  const selectedType = preview?.action.type ?? null;
  const ended = view.ended !== null;
  const prompt = ended ? null : (view.prompts[0] ?? null);
  const plan = preview?.ok === true ? preview.plan : null;
  // 抢快的那个选项：预览的几句用醒目的样子（见文件开头）。
  const grave = plan?.type === 'respond' && (plan.option.violation || plan.option.endsShift);
  const settleRef = useRef<HTMLButtonElement>(null);
  const promptRef = useRef<HTMLParagraphElement>(null);
  // 从结算页回来时焦点落在"看结算"上（见文件开头）。
  useEffect(() => {
    if (ended) settleRef.current?.focus();
  }, [ended]);
  // 事件的说明在弹出、选了一个选项、取消的时候取得焦点（见文件开头）。同一步弹出的几件标识不同，回应完一件，下一件也取得。
  const promptId = prompt === null ? null : `${prompt.key}@${prompt.at}`;
  const chosen = preview?.action.type === 'respond' ? preview.action.option : null;
  useEffect(() => {
    if (promptId !== null) promptRef.current?.focus();
  }, [promptId, chosen]);

  return (
    <section className="action-bar" aria-label={t.actions.label}>
      {panel}
      <div className="ab-preview" aria-live="polite" aria-label={t.preview.label}>
        {preview === null ? (
          <>
            <Idle notes={idleNotes(view, params, door, t)} />
            {prompt !== null && (
              <PromptPanel prompt={prompt} view={view} more={view.prompts.length - 1} textRef={promptRef} onSelect={onSelect} />
            )}
            {ended && onSettlement !== undefined && (
              <button type="button" className="ab-settle" ref={settleRef} onClick={onSettlement}>
                {t.settlement.open}
              </button>
            )}
          </>
        ) : (
          <>
            {prompt !== null && (
              <PromptPanel prompt={prompt} view={view} more={view.prompts.length - 1} textRef={promptRef} onSelect={null} />
            )}
            <div className="ab-head">
              <h2 className="ab-title">{previewTitle(preview.action, plan, t)}</h2>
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
              <ul className={grave ? 'ab-lines is-grave' : 'ab-lines'}>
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

/** 没选动作时预览位置上的字，先写 results，再写 door，再写 note，为 null 的不写。 */
interface IdleNotes {
  /**
   * 上一个动作的结果，句数不定：这一步自己的那一句，这一步里的事件，做完赶上时限的贵宾房，做完最后一间，在门口看到的摘牌
   * （format.ts 的 resultLines）。没有就是空的。
   */
  readonly results: readonly ResultLine[];
  /** 定成败的那扇门揭晓以后的一句（format.ts 的 doorText），写在结果的后面；没有为 null。 */
  readonly door: string | null;
  /**
   * 一句说明：班次结束了写几点还完车（判负的写判负）；只剩一种动作能做时写原因（有事件要先回应也是）；平常是提示，
   * 有上一个动作的结果时不写提示。
   */
  readonly note: string | null;
}

/**
 * 没选动作时预览位置上的字。班次结束了只写几点还完车（还车路上看到的摘牌也不写），判负的写判负（没有还车）；有全局的原因
 * （14:30 起只能休息、17:00 以后只能还车、有事件要先回应）时写原因，上一个动作的结果照写；都没有时，有结果就只写结果，
 * 没有就写提示。定成败的门还没揭晓时只写在敲哪间的门。
 */
function idleNotes(view: View, params: Params, door: DoorNews | null, t: UiText): IdleNotes {
  if (view.ended === 'failed') return { results: [], door: null, note: t.events.failed(toClock(view.minute)) };
  if (view.ended !== null) return { results: [], door: null, note: t.preview.ended(toClock(view.minute)) };
  if (door !== null && !door.told) return { results: [], door: null, note: t.bus.door.knocking(door.room) };
  const results = resultLines(view, params, t);
  const told = door === null ? null : doorText(door, t);
  const reason = globalReason(view, params);
  if (reason !== null) return { results, door: told, note: illegalText(reason, t) };
  return { results, door: told, note: results.length === 0 ? t.preview.hint : null };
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
      {notes.door !== null && (
        <p className="ab-result" data-result="door">
          {notes.door}
        </p>
      )}
      {notes.note !== null && <p className="ab-hint">{notes.note}</p>}
    </>
  );
}

interface PromptPanelProps {
  /** 要回应的事件排在第一个的那一件。 */
  readonly prompt: PendingPrompt;
  /** 主界面的 View：说明里写做完那间房的时刻（format.ts 的 promptText）。 */
  readonly view: View;
  /** 后面还排着几件（同一步弹出了不止一件）。 */
  readonly more: number;
  /** 说明那一段，取得焦点用（见文件开头）。 */
  readonly textRef: Ref<HTMLParagraphElement>;
  /** 点选项预览回应；为 null 时不画选项（已经选了一个，下面是它的预览）。 */
  readonly onSelect: ((action: Action) => void) | null;
}

/** 要回应的事件（见文件开头）：说明、后面还有几件、两个选项按钮。 */
function PromptPanel({ prompt, view, more, textRef, onSelect }: PromptPanelProps) {
  const t = useText();
  return (
    <div className="ab-prompt" data-prompt={prompt.type} role="group" aria-label={t.events.promptLabel} aria-live="off">
      <p className="ab-prompt-text" tabIndex={-1} ref={textRef}>
        {promptText(prompt, view, t)}
      </p>
      {more > 0 && <p className="ab-prompt-more">{t.events.more(more)}</p>}
      {onSelect !== null && (
        <div className="ab-options" role="group" aria-label={t.events.optionsLabel}>
          {prompt.options.map((option) => (
            <button
              key={option.id}
              type="button"
              className="ab-option"
              data-option={option.id}
              onClick={() => onSelect({ type: 'respond', option: option.id })}
            >
              {optionText(prompt, option, t)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
