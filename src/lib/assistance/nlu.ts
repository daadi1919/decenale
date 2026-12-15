/**
 * Compréhension des messages, sans intelligence artificielle générative : normalisation,
 * mots vides, racinisation légère du français, synonymes et expressions, correction des fautes
 * de frappe (distance d'édition sur le vocabulaire connu), similarité pondérée (IDF + trigrammes)
 * et score de confiance 0–100. Fichier pur et déterministe, testable sans base.
 *
 * Choix : la recherche est faite en mémoire sur les connaissances publiées (quelques centaines à
 * quelques milliers de formulations), ce qui évite toute dépendance aux extensions PostgreSQL
 * (pg_trgm, unaccent) dont la disponibilité varie selon l'hébergement.
 */

/* ───────────── Normalisation ───────────── */

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’`´\-_/]/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const STOPWORDS = new Set(
  (
    'a au aux avec ce ces cet cette c ca d de des du elle elles en et est etre eu il ils j je l la le les leur leurs lui m ma mais me mes moi mon n ne nos notre nous on par pas pour qu que qui s sa se ses si son sur t ta te tes toi ton tu un une vos votre vous y ' +
    'ai as avons avez ont suis es sommes etes sont etais etait ete fait faire peux peut puis pouvez veux veut voudrais voudrait souhaite souhaiterais aimerais ' +
    'comment quoi quel quelle quels quelles dois doit faut bonjour bonsoir svp stp merci plait madame monsieur alors donc bien tres plus moins aussi encore deja la ici'
  ).split(/\s+/),
);

/** Racinisation légère (suffixes courants du français) : stable et prévisible plutôt qu'exhaustive. */
export function stem(token: string): string {
  let t = token;
  if (t.length <= 3 || /^\d+$/.test(t)) return t;
  const rules: [RegExp, string][] = [
    [/issements?$/, 'iss'],
    [/ements?$/, ''],
    [/ations?$/, ''],
    [/itions?$/, 'it'],
    [/ables?$/, ''],
    [/ibles?$/, ''],
    [/euses?$/, ''],
    [/eux$/, ''],
    [/(ions|ons|iez|ez|ent|ait|aient|ais|ees|ee|es|er|ir|e|s|x)$/, ''],
  ];
  for (const [re, rep] of rules) {
    const next = t.replace(re, rep);
    if (next !== t && next.length >= 3) {
      t = next;
      break;
    }
  }
  return t;
}

/* ───────────── Synonymes et expressions ───────────── */

export interface SynonymEntry {
  /** Terme canonique. */
  term: string;
  /** Formulations équivalentes (abréviations, expressions, variantes familières). */
  equivalents: string[];
}

export interface SynonymMap {
  /** Expression normalisée → terme canonique, de la plus longue à la plus courte. */
  phrases: [string, string][];
}

export function buildSynonyms(entries: SynonymEntry[]): SynonymMap {
  const map = new Map<string, string>();
  for (const e of entries) {
    const term = normalize(e.term);
    if (!term) continue;
    for (const eq of e.equivalents) {
      const n = normalize(eq);
      if (n && n !== term && !map.has(n)) map.set(n, term);
    }
  }
  return { phrases: [...map.entries()].sort((a, b) => b[0].split(' ').length - a[0].split(' ').length || b[0].length - a[0].length) };
}

/** Remplace les expressions connues par leur terme canonique (sur texte normalisé). */
export function applySynonyms(norm: string, syn: SynonymMap): string {
  if (!syn.phrases.length || !norm) return norm;
  let out = ` ${norm} `;
  for (const [phrase, term] of syn.phrases) {
    if (out.includes(` ${phrase} `)) out = out.split(` ${phrase} `).join(` ${term} `);
  }
  return out.trim().replace(/\s+/g, ' ');
}

/* ───────────── Correction orthographique ───────────── */

/** Distance de Damerau-Levenshtein (transpositions adjacentes), bornée. */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length]![b.length]!;
}

export interface Vocabulary {
  words: Set<string>;
  byLength: Map<number, string[]>;
}

/** Corrige un mot inconnu vers le mot connu le plus proche, seulement si la correction est sans ambiguïté. */
export function correctToken(token: string, vocab: Vocabulary): string | null {
  if (token.length < 4 || vocab.words.has(token) || /\d/.test(token)) return null;
  // Distance tolérée : 1 jusqu'à 7 lettres, 2 au-delà (évite « demain » → « email »).
  const max = token.length <= 7 ? 1 : 2;
  let best: string | null = null;
  let bestD = max + 1;
  let tie = false;
  for (let len = token.length - max; len <= token.length + max; len++) {
    for (const w of vocab.byLength.get(len) ?? []) {
      const dist = editDistance(token, w, max);
      if (dist < bestD) {
        best = w;
        bestD = dist;
        tie = false;
      } else if (dist === bestD && w !== best) tie = true;
    }
  }
  return best && !tie && bestD <= max ? best : null;
}

export function buildVocabulary(texts: string[]): Vocabulary {
  const words = new Set<string>();
  for (const s of texts) for (const w of normalize(s).split(' ')) if (w.length >= 3 && !STOPWORDS.has(w)) words.add(w);
  const byLength = new Map<number, string[]>();
  for (const w of words) byLength.set(w.length, [...(byLength.get(w.length) ?? []), w]);
  return { words, byLength };
}

/* ───────────── Analyse d'un texte ───────────── */

export interface Analyzed {
  norm: string;
  /** Racines significatives (sans mots vides), après corrections et synonymes. */
  stems: string[];
  corrections: { from: string; to: string }[];
}

export function contentTokens(norm: string): string[] {
  return norm.split(' ').filter((t) => t && !STOPWORDS.has(t) && (t.length > 1 || /\d/.test(t)));
}

export function analyze(text: string, syn: SynonymMap, vocab?: Vocabulary): Analyzed {
  let norm = normalize(text);
  const corrections: { from: string; to: string }[] = [];
  if (vocab) {
    norm = norm
      .split(' ')
      .map((t) => {
        if (STOPWORDS.has(t)) return t;
        const c = correctToken(t, vocab);
        if (c) corrections.push({ from: t, to: c });
        return c ?? t;
      })
      .join(' ');
  }
  norm = applySynonyms(norm, syn);
  const stems = [...new Set(contentTokens(norm).map(stem))];
  return { norm, stems, corrections };
}

function trigrams(s: string): Set<string> {
  const p = `  ${s} `;
  const out = new Set<string>();
  for (let i = 0; i < p.length - 2; i++) out.add(p.slice(i, i + 3));
  return out;
}
function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/* ───────────── Index et correspondance ───────────── */

export interface MatchDoc {
  id: string;
  intentKey: string | null;
  category?: string | null;
  label: string;
  /** Questions principales et formulations alternatives. */
  phrases: string[];
  keywords: string[];
  /** Ajustement appris (niveau 1), déjà borné par les réglages. */
  boost?: number;
}

interface IndexedPhrase {
  stems: string[];
  tri: Set<string>;
  norm: string;
}
interface IndexedDoc {
  doc: MatchDoc;
  phrases: IndexedPhrase[];
  keywords: string[];
}

export interface MatchIndex {
  docs: IndexedDoc[];
  idf: Map<string, number>;
  /** Poids d'un mot absent de la base : faible, pour ne pas pénaliser les mots de contexte. */
  unknownWeight: number;
  syn: SynonymMap;
  vocab: Vocabulary;
}

export function buildIndex(docs: MatchDoc[], syn: SynonymMap): MatchIndex {
  const vocab = buildVocabulary([...docs.flatMap((d) => [...d.phrases, ...d.keywords, d.label]), ...syn.phrases.flat()]);
  const indexed: IndexedDoc[] = docs.map((doc) => ({
    doc,
    phrases: doc.phrases
      .map((p) => {
        const a = analyze(p, syn);
        return { stems: a.stems, tri: trigrams(a.stems.join(' ')), norm: a.norm };
      })
      .filter((p) => p.stems.length),
    keywords: [...new Set(doc.keywords.flatMap((k) => analyze(k, syn).stems))],
  }));
  // IDF par racine, calculé sur les formulations : un mot présent partout pèse peu.
  const df = new Map<string, number>();
  let n = 0;
  for (const d of indexed)
    for (const p of d.phrases) {
      n++;
      for (const s of new Set(p.stems)) df.set(s, (df.get(s) ?? 0) + 1);
    }
  const idf = new Map<string, number>();
  for (const [s, c] of df) idf.set(s, Math.log(1 + n / c));
  const values = [...idf.values()];
  const unknownWeight = values.length ? (0.35 * values.reduce((a, b) => a + b, 0)) / values.length : 0.3;
  return { docs: indexed, idf, unknownWeight, syn, vocab };
}


/** Similarité d'une requête analysée avec une formulation, entre 0 et 1. */
export function phraseSimilarity(q: { stems: string[]; norm: string }, p: IndexedPhrase, idf: Map<string, number>, unknownWeight = 0.3): number {
  const weight = (s: string) => idf.get(s) ?? unknownWeight;
  if (!q.stems.length || !p.stems.length) return 0;
  if (q.norm && q.norm === p.norm) return 1;
  const qs = new Set(q.stems);
  const ps = new Set(p.stems);
  let inter = 0;
  let wq = 0;
  let wp = 0;
  for (const s of qs) {
    const w = weight(s);
    wq += w;
    if (ps.has(s)) inter += w;
  }
  for (const s of ps) wp += weight(s);
  const dice = (2 * inter) / (wq + wp);
  const coverage = inter / wp;
  const tri = jaccard(trigrams([...qs].join(' ')), p.tri);
  return Math.min(1, 0.55 * dice + 0.25 * coverage + 0.2 * tri);
}

export interface Candidate {
  doc: MatchDoc;
  /** Score de confiance interne 0–100 (jamais montré au client). */
  score: number;
  phrase: string | null;
}

export interface MatchResult {
  analyzed: Analyzed;
  candidates: Candidate[];
}

export function match(text: string, index: MatchIndex, limit = 5, accept?: (doc: MatchDoc) => boolean): MatchResult {
  const analyzed = analyze(text, index.syn, index.vocab);
  const candidates: Candidate[] = [];
  for (const d of index.docs) {
    if (accept && !accept(d.doc)) continue;
    let best = 0;
    let bestPhrase: string | null = null;
    for (const p of d.phrases) {
      const s = phraseSimilarity(analyzed, p, index.idf, index.unknownWeight);
      if (s > best) {
        best = s;
        bestPhrase = p.norm;
      }
    }
    const kwHits = d.keywords.filter((k) => analyzed.stems.includes(k)).length;
    if (best <= 0 && !kwHits) continue;
    const raw = best + Math.min(0.2, kwHits * 0.1);
    const score = Math.max(0, Math.min(100, Math.round(raw * 100) + Math.round(d.doc.boost ?? 0)));
    if (score > 0) candidates.push({ doc: d.doc, score, phrase: bestPhrase });
  }
  candidates.sort((a, b) => b.score - a.score || a.doc.label.localeCompare(b.doc.label));
  // Une seule entrée par intention (la meilleure connaissance).
  const seen = new Set<string>();
  const unique = candidates.filter((c) => {
    const key = c.doc.intentKey ?? `k:${c.doc.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { analyzed, candidates: unique.slice(0, limit) };
}

/** Découpe un message en segments pouvant porter des intentions distinctes. */
export function splitIntents(text: string): string[] {
  const parts = text
    .split(/[?!.;\n]+|\s(?:et aussi|et puis|ensuite|par ailleurs|autre question)\s/i)
    .map((s) => s.trim())
    .filter((s) => contentTokens(normalize(s)).length >= 2);
  return parts.length > 1 ? parts.slice(0, 3) : [text];
}

/* ───────────── Règles (demande de conseiller, réclamation…) ───────────── */

export function containsPhrase(text: string, phrases: string[]): string | null {
  const n = ` ${normalize(text)} `;
  for (const p of phrases) {
    const np = normalize(p);
    if (np && n.includes(` ${np} `)) return p;
  }
  return null;
}

export type SmallTalk = 'greeting' | 'thanks' | 'bye' | 'yes' | 'no' | null;
export function smallTalk(text: string): SmallTalk {
  const n = normalize(text);
  if (!n) return null;
  if (/^(oui|ouais|yes|ok|d accord|daccord|exact|exactement|c est ca|tout a fait|volontiers|oui merci|oui svp|oui s il vous plait)$/.test(n)) return 'yes';
  if (/^(non|no|pas du tout|non merci|nan)$/.test(n)) return 'no';
  if (/^(merci|merci beaucoup|merci bien|super merci|parfait merci|top merci|genial merci|merci pour votre aide)$/.test(n)) return 'thanks';
  if (/^(au revoir|bonne journee|bonne soiree|a bientot|bye)$/.test(n)) return 'bye';
  if (/^(bonjour|bonsoir|salut|hello|coucou|bonjour madame|bonjour monsieur)$/.test(n)) return 'greeting';
  return null;
}

/* ───────────── Décision ───────────── */

export type Decision = { kind: 'answer'; candidate: Candidate } | { kind: 'clarify'; candidates: Candidate[] } | { kind: 'not_understood'; best: Candidate | null };

/** Applique les seuils : jamais de réponse choisie arbitrairement quand la confiance est insuffisante. */
export function decide(candidates: Candidate[], t: { direct: number; clarify: number; margin: number; maxChoices: number }): Decision {
  const [first, second] = candidates;
  if (!first || first.score < t.clarify) return { kind: 'not_understood', best: first ?? null };
  const close = Boolean(second && first.score - second.score < t.margin && second.score >= t.clarify);
  if (first.score >= t.direct && !close) return { kind: 'answer', candidate: first };
  return { kind: 'clarify', candidates: candidates.filter((c) => c.score >= t.clarify).slice(0, t.maxChoices) };
}
