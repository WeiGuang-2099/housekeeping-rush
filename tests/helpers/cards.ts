/**
 * 手写的考勤卡和留言卡，tests/ui-cards-render.test.tsx（两块卡片画出来的样子）和 tests/ui-language.test.tsx（用测试语言画）共用。
 *
 * 1. card：一格一格写短码的考勤卡，要赶的都是 16:10（460）那班车。
 * 2. NOTE_DEEDS、noteOf：留言卡的每件事一个例子，照 src/ui/notes.ts 的 Deed 写；给一个编号，配上它那件事的例子。
 */

import { noteTags, type NoteDeed, type NoteId } from '../../src/content';
import type { BusPace, Minute } from '../../src/engine';
import type { BusStamp } from '../../src/ui/bus';
import type { Card, Punch } from '../../src/ui/card';
import type { Deed, Note } from '../../src/ui/notes';

/** 一格：要赶 16:10（460）那班车。 */
export function punch(stamp: BusStamp, finish: Minute | null): Punch {
  return { line: 460, stamp, finish };
}

/** 一张卡：短码一个字一格，o 赶上（16:05）、x 没赶上（16:17）、v 违规（15:40）、f 判负。 */
export function card(marks: string, pace: BusPace = 'normal'): Card {
  const kinds: Readonly<Record<string, Punch>> = {
    o: punch('caught', 455),
    x: punch('missed', 467),
    v: punch('violation', 430),
    f: punch('failed', null),
  };
  const punches = [...marks].map((mark) => {
    const found = kinds[mark];
    if (found === undefined) throw new Error(`测试：不认识的短码 ${mark}`);
    return found;
  });
  return { pace, punches };
}

/** 每件事一个例子；钟点 120 是 10:30，210 是 12:00，225 是 12:15，270 是 13:00。 */
export const NOTE_DEEDS: Readonly<Record<NoteDeed, Deed>> = {
  towels: { kind: 'towels', floor: 12, minutes: 2 },
  wallet: { kind: 'wallet', room: 1201, clue: 'oneNight', minutes: 5 },
  item: { kind: 'item', room: 1202, clue: 'partyOrFamily', minutes: 3 },
  walletLeft: { kind: 'walletLeft', room: 1203, clue: 'oneNight', minutes: 5 },
  itemLeft: { kind: 'itemLeft', room: 1204, clue: 'oneNight', minutes: 3 },
  impostor: { kind: 'impostor', floor: 13, minutes: 1 },
  askedLater: { kind: 'askedLater', room: 1205, clue: 'family', doneAt: 120 },
  shower: { kind: 'shower', room: 1206, clue: 'tourist', doneAt: 210 },
  repair: { kind: 'repair', room: 1207, clue: 'longStay', minutes: 2 },
  vip: { kind: 'vip', room: 1301, clue: 'oneNight', deadline: 270, doneAt: 210 },
  rush: { kind: 'rush', room: 1302, clue: 'oneNight', deadline: 225, doneAt: 210 },
};

/** 编号是 id 的卡，配它那件事的例子。 */
export function noteOf(id: NoteId): Note {
  return { id, deed: NOTE_DEEDS[noteTags(id).deed], sent: true };
}
