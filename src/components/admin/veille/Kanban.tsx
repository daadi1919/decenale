'use client';

import Link from 'next/link';
import { useOptimistic, useState, useTransition } from 'react';
import type { ActionResult } from '@/lib/admin/action-result';

export interface KanbanCard {
  id: string;
  reference: string;
  company: string | null;
  siren: string;
  statusId: string | null;
  priority: string | null;
  priorityColor: string | null;
  score: number | null;
  event: string | null;
  transferred: boolean;
}

/**
 * Vue Kanban des opportunités. Les colonnes sont les statuts configurés (plus « Sans statut »).
 * Déplacement par glisser-déposer, ou au clavier avec la liste déroulante de chaque carte.
 */
export function Kanban({ columns, cards, move, canEdit }: { columns: { id: string | null; label: string; color: string | null }[]; cards: KanbanCard[]; move: (id: string, statusId: string | null) => Promise<ActionResult>; canEdit: boolean }) {
  const [optimistic, apply] = useOptimistic(cards, (state, m: { id: string; statusId: string | null }) => state.map((c) => (c.id === m.id ? { ...c, statusId: m.statusId } : c)));
  const [, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const doMove = (id: string, statusId: string | null) =>
    start(async () => {
      apply({ id, statusId });
      const r = await move(id, statusId);
      setError(r.ok ? null : r.message ?? 'Déplacement impossible.');
    });

  return (
    <div>
      {error && (
        <p role="alert" className="mb-3 rounded-xl bg-red-50 px-4 py-2 text-sm text-err">
          {error}
        </p>
      )}
      <div className="flex gap-3 overflow-x-auto pb-3">
        {columns.map((col) => {
          const key = col.id ?? 'none';
          const list = optimistic.filter((c) => c.statusId === col.id);
          return (
            <section
              key={key}
              aria-label={col.label}
              className={`w-72 shrink-0 rounded-2xl border bg-white p-3 ${over === key ? 'border-navy' : 'border-line'}`}
              onDragOver={(e) => {
                if (!canEdit) return;
                e.preventDefault();
                setOver(key);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = e.dataTransfer.getData('text/plain');
                if (id) doMove(id, col.id);
              }}
            >
              <h2 className="mb-2 flex items-center justify-between text-sm font-extrabold">
                <span className="flex items-center gap-2">
                  {col.color && <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: col.color }} />}
                  {col.label}
                </span>
                <span className="text-muted">{list.length}</span>
              </h2>
              <ul className="grid gap-2">
                {list.map((c) => (
                  <li
                    key={c.id}
                    draggable={canEdit}
                    onDragStart={(e) => e.dataTransfer.setData('text/plain', c.id)}
                    className="rounded-xl border border-line bg-mist/40 p-3 text-sm"
                  >
                    <Link href={`/admin/veille/opportunites/${c.id}`} className="font-bold text-navy hover:underline">
                      {c.company ?? c.siren}
                    </Link>
                    <p className="font-mono text-xs text-muted">{c.reference}</p>
                    {c.event && <p className="mt-1 text-xs">{c.event}</p>}
                    <p className="mt-1 flex flex-wrap gap-2 text-xs">
                      {c.priority && (
                        <span className="rounded-full px-2 py-0.5 font-bold" style={{ background: c.priorityColor ?? '#e2e8f0' }}>
                          {c.priority}
                        </span>
                      )}
                      {c.score !== null && <span className="text-muted">Score {c.score}</span>}
                      {c.transferred && <span className="font-bold text-ok">Transmise</span>}
                    </p>
                    {canEdit && (
                      <label className="mt-2 grid text-xs text-muted">
                        <span className="sr-only">Déplacer vers</span>
                        <select className="field-input min-h-8 py-1 text-xs" value={c.statusId ?? ''} onChange={(e) => doMove(c.id, e.target.value || null)}>
                          {columns.map((o) => (
                            <option key={o.id ?? 'none'} value={o.id ?? ''}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
