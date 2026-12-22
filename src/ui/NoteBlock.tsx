/**
 * 客人的留言卡（notes.ts，docs/DESIGN.md 的"成败"第三节）在结算页上的样子：一张小纸片，落款、几句手写体的话；纸片下面淡一点
 * 的一句写明是为哪件事收到的。一班最多一张，没有就整块不画（SettlementScreen.tsx）。
 */

import { useText } from '../content';
import { noteFrom, noteWhy } from './format';
import type { Note } from './notes';

export function NoteBlock({ note }: { readonly note: Note }) {
  const t = useText();
  return (
    <section className="gn">
      <h2>{t.note.title}</h2>
      <blockquote className="gn-card">
        <p className="gn-text">{t.notes[note.id].text}</p>
        <footer className="gn-from">{noteFrom(note, t)}</footer>
      </blockquote>
      <p className="gn-why">{noteWhy(note.deed, t)}</p>
    </section>
  );
}
