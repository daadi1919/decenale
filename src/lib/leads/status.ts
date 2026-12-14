import type { LeadStatus } from '@/lib/db/schema';

export const LEAD_STATUSES: { value: LeadStatus; label: string; tone: string }[] = [
  { value: 'new', label: 'Nouvelle', tone: 'bg-blue-100 text-blue-800' },
  { value: 'contacted', label: 'Contacté', tone: 'bg-sky-100 text-sky-800' },
  { value: 'qualifying', label: 'En qualification', tone: 'bg-indigo-100 text-indigo-800' },
  { value: 'awaiting_documents', label: 'Pièces attendues', tone: 'bg-amber-100 text-amber-800' },
  { value: 'submitted_to_partner', label: 'Transmis à un partenaire', tone: 'bg-violet-100 text-violet-800' },
  { value: 'proposal_sent', label: 'Proposition envoyée', tone: 'bg-teal-100 text-teal-800' },
  { value: 'won', label: 'Gagné', tone: 'bg-emerald-100 text-emerald-800' },
  { value: 'lost', label: 'Perdu / sans suite', tone: 'bg-slate-200 text-slate-700' },
  { value: 'spam', label: 'Spam', tone: 'bg-red-100 text-red-800' },
];

export const statusLabel = (s: LeadStatus) => LEAD_STATUSES.find((x) => x.value === s)?.label ?? s;
export const statusTone = (s: LeadStatus) => LEAD_STATUSES.find((x) => x.value === s)?.tone ?? '';

export const LEAD_TYPE_LABELS = { quote: 'Devis', callback: 'Rappel', contact: 'Contact', prospect: 'Prospect (veille)' } as const;

/** Origine commerciale : entrante (formulaires du site) ou sortante (veille et prospection). */
export const LEAD_ORIGIN_LABELS = { inbound: 'Entrant', outbound: 'Sortant (veille)' } as const;
export const LEAD_ORIGIN_TONES = { inbound: 'bg-sky-100 text-sky-800', outbound: 'bg-violet-100 text-violet-800' } as const;
