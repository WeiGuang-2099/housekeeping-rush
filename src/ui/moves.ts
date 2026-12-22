/**
 * 一班的走法写成一小段字：存进本机成绩（records.ts），下次重玩同一班时照着再走一遍，就是"上一局的你"。
 *
 * 1. 一步写一项，中间用空格隔开：去打扫是 s 加房号，补货 r，打电话 c，休息 b，等 w 加分钟数，收工 f，回应事件是 o 加选项的
 *    编号。二三十步一百来个字节，两百班也只有几十 KB。
 * 2. 只存走法，不存结果：结果由世界和走法定，照 apply 重走一遍就有（settlement.ts 的 lastRunOf）。规则改了，记录的版本标记就
 *    变了，旧的走法不会拿来用；万一走不通，apply 会抛错，那就当没有上一局。
 * 3. 读（readMoves）：有一项认不出就整段不要，给 null。
 */

import type { Action, LogEntry } from '../engine';

/** 日志里的动作，写成一小段字。 */
export function writeMoves(log: readonly LogEntry[]): string {
  return log.map(({ action }) => moveOf(action)).join(' ');
}

function moveOf(action: Action): string {
  switch (action.type) {
    case 'service':
      return `s${action.room}`;
    case 'restock':
      return 'r';
    case 'call':
      return 'c';
    case 'break':
      return 'b';
    case 'wait':
      return `w${action.minutes}`;
    case 'finish':
      return 'f';
    case 'respond':
      return `o${action.option}`;
  }
}

/** 读回来的动作（文件开头第 3 条）。 */
export function readMoves(text: string): Action[] | null {
  const actions: Action[] = [];
  for (const move of text.split(' ')) {
    const action = actionOf(move.slice(0, 1), move.slice(1));
    if (action === null) return null;
    actions.push(action);
  }
  return actions;
}

/** 不带前导零的正整数：房号、分钟数。 */
const WHOLE = /^[1-9]\d{0,5}$/;

function actionOf(code: string, rest: string): Action | null {
  switch (code) {
    case 's':
      return WHOLE.test(rest) ? { type: 'service', room: Number(rest) } : null;
    case 'o':
      return rest === '' ? null : { type: 'respond', option: rest };
    case 'w':
      return WHOLE.test(rest) ? { type: 'wait', minutes: Number(rest) } : null;
    case 'r':
      return rest === '' ? { type: 'restock' } : null;
    case 'c':
      return rest === '' ? { type: 'call' } : null;
    case 'b':
      return rest === '' ? { type: 'break' } : null;
    case 'f':
      return rest === '' ? { type: 'finish' } : null;
    default:
      return null;
  }
}
