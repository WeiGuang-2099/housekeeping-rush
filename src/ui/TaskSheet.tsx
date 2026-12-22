/**
 * 任务单（docs/DESIGN.md 的"主界面的四个部件"）：同一批房间的列表，有时限的排在前面，每行是房号、房型、线索和已知信息。
 * 顶上写最近一次打电话的时刻；还不知道摘牌的请勿打扰房那一行写最近一次确认仍挂牌的时刻（docs/DESIGN.md 的"记性"）。
 * 这两样都来自 recall（只读 View 和 params），顺序和已知信息来自 rooms.ts，文字一律从语言包取。
 *
 * 房号也是按钮：点了预览去这间房打扫，和点平面图上的房间一样（能不能点按 preview.ts 的 canPick）。预览中的那一行描成强调色。
 * 按钮带 data-room，键盘的快捷键认得焦点停在哪间房上（shortcuts.ts）：焦点在正在预览的那间房上按 Enter 就是确认。
 * 开过门的房间在已知信息那一格最后另起一行写房间描述（View 里开门前是 null）。做完的房间折成一行（FoldedFacts）：
 * 已知信息那一格只露出几点做完（details 的 summary），超了时的贵宾、催房时限也露着（罚了分，要一直看得见）；别的已知信息
 * （多乱、打扫多久，赶上了的时限）和描述收在里面，点开才看得到，颜色淡一档。做完一间，原来那一行有三四行高，手机上更高，任务单越做越长，要往下滚很远才看到
 * 还没做的（2026-12-14 GPT 试玩反馈）。开门那一刻的描述照样写在动作栏的开门看到里，平面图方块的提示文字也照样有。
 * 做完时的事件（报修了，失物登记了或者没管、记了违规）也露在 summary 里，跟在几点做完后面：报修、失物不另外留在任务单上
 * （2026-12-19 事件的界面第 3 条），这是它们留下的唯一一笔。
 * 开过门却没做完的（被 17:00 截断的，客人回来请你稍后再来的）照旧直接写描述，不折。
 * 还不知道摘牌的请勿打扰房（rooms.ts 的 hung 那一组）下面紧跟一行，横跨整张表：摘牌只在几点到几点之间
 * （params.dnd 的 liftFrom、liftTo）。这一组是空的就不写。
 */

import { Fragment, useId } from 'react';
import { useText } from '../content';
import { recall, toClock, type Action } from '../engine';
import { descriptionText, factText } from './format';
import { StatusIcon } from './icons';
import { canPick, type Preview } from './preview';
import { roomInfos, taskGroup, taskSheetOrder, type RoomFact } from './rooms';
import type { ScreenProps } from './shift';

/** 每一行的格数：图标、房号、房型、线索、已知信息。摘牌时段那一行横跨这么多格。这是表的结构，不是玩法数值。 */
const TABLE_COLUMNS = 5;

export interface TaskSheetProps extends ScreenProps {
  /** 正在预览的动作；没有为 null。 */
  readonly preview?: Preview | null;
  /** 点房号时预览去那间房打扫；不给就不能点。 */
  readonly onSelect?: (action: Action) => void;
}

export function TaskSheet({ view, params, preview = null, onSelect }: TaskSheetProps) {
  const t = useText();
  const titleId = useId();
  const memory = recall(view, params);
  const rows = taskSheetOrder(roomInfos(view, params, memory));
  const target = preview?.action.type === 'service' ? preview.action.room : null;
  // 摘牌时段那一行跟在还挂着的那一组的最后一行后面；按组排好了，这一组是连着的。没有这一组时是 -1。
  const lastHung = rows.map((info) => taskGroup(info.room)).lastIndexOf('hung');

  return (
    <section className="task-sheet" aria-labelledby={titleId}>
      <h2 id={titleId}>{t.taskSheet.title}</h2>
      <p className="ts-call">
        {memory.lastCallAt === null ? t.taskSheet.noCallYet : t.taskSheet.lastCall(toClock(memory.lastCallAt))}
      </p>
      <table className="ts-table">
        <tbody>
          {rows.map((info, index) => {
            const { room, status } = info;
            const pick: Action = { type: 'service', room: room.id };
            const select = onSelect !== undefined && canPick(view, params, pick) ? () => onSelect(pick) : null;
            const description = descriptionText(room.descriptionId, t);
            return (
              <Fragment key={room.id}>
                <tr
                  className={`ts-row is-${status} in-${taskGroup(room)}${room.id === target ? ' is-selected' : ''}`}
                  data-room={room.id}
                  data-status={status}
                >
                  <td className="ts-icon">
                    <StatusIcon status={status} />
                  </td>
                  <th scope="row" className="ts-room mono">
                    {select !== null ? (
                      <button
                        type="button"
                        className="ts-pick"
                        data-room={room.id}
                        aria-label={t.taskSheet.pick(room.id)}
                        aria-pressed={room.id === target}
                        onClick={select}
                      >
                        {room.id}
                      </button>
                    ) : (
                      room.id
                    )}
                  </th>
                  <td className="ts-kind">{t.kind[room.kind]}</td>
                  <td className="ts-clue">{t.clue[room.clue]}</td>
                  <td className="ts-facts">
                    {room.doneAt !== null ? (
                      <FoldedFacts facts={info.facts} description={description} />
                    ) : (
                      <>
                        <FactSpans facts={info.facts} />
                        {description !== null && <span className="ts-desc">{description}</span>}
                      </>
                    )}
                  </td>
                </tr>
                {index === lastHung && (
                  <tr className="ts-group-note">
                    <td colSpan={TABLE_COLUMNS} className="ts-lift">
                      {t.taskSheet.liftWindow(toClock(params.dnd.liftFrom), toClock(params.dnd.liftTo))}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** 已知信息，一条一个 span。 */
function FactSpans({ facts }: { readonly facts: readonly RoomFact[] }) {
  const t = useText();
  return (
    <>
      {facts.map((fact) => (
        <span key={fact.code} className={`ts-fact is-${fact.code}`}>
          {factText(fact, t)}
        </span>
      ))}
    </>
  );
}

interface FoldedFactsProps {
  /** 做完的房间的已知信息（rooms.ts 的 roomFacts），其中有一条几点做完。 */
  readonly facts: readonly RoomFact[];
  /** 房间描述；没有为 null。 */
  readonly description: string | null;
}

/**
 * 做完的房间折成一行（见文件开头）：summary 里是几点做完，超了时的贵宾、催房时限在它前面，做完时的事件在它后面
 * （shownWhenFolded）；别的已知信息和描述收在 details 里。做完的房间都开过门，多乱一定知道，所以收在里面的至少有一条。
 * 不给 open，由浏览器记着开没开：刚做完的那一行头一次折起来，是收着的；以后各行按 view.rooms 的顺序挪动时，
 * key 是房号，还是那个元素，点开的照样开着。
 */
function FoldedFacts({ facts, description }: FoldedFactsProps) {
  return (
    <details className="ts-more">
      <summary>
        <FactSpans facts={facts.filter(shownWhenFolded)} />
      </summary>
      <FactSpans facts={facts.filter((fact) => !shownWhenFolded(fact))} />
      {description !== null && <span className="ts-desc">{description}</span>}
    </details>
  );
}

/** 折起来以后还露在 summary 里的已知信息：几点做完，超了时的贵宾、催房时限，做完时的事件（报修、失物）。 */
function shownWhenFolded(fact: RoomFact): boolean {
  switch (fact.code) {
    case 'done':
    case 'maintenance':
    case 'lostRegistered':
    case 'lostIgnored':
      return true;
    case 'vip':
    case 'rush':
      return fact.overdue;
    default:
      return false;
  }
}
