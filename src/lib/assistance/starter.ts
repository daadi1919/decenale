import 'server-only';
/**
 * Pack de démarrage, importé uniquement à la demande d'un administrateur. Toutes les
 * connaissances arrivent « en attente de validation » et les scénarios en brouillon : rien
 * n'est utilisé par l'assistant tant qu'un collaborateur habilité ne les a pas relus et publiés.
 * Les réponses sont volontairement générales et renvoient aux pages et données du cabinet.
 * L'import est idempotent (les éléments déjà présents, repérés par leur clé, sont ignorés).
 */
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatIntents, chatKnowledge, chatScenarios, chatSynonyms } from '@/lib/db/schema';
import { recordRevision } from './knowledge';

const INTENTS = [
  { key: 'declarer_sinistre', label: 'Déclarer un sinistre', category: 'Sinistres' },
  { key: 'suivi_sinistre', label: 'Suivre un sinistre', category: 'Sinistres' },
  { key: 'attestation', label: 'Obtenir une attestation d’assurance', category: 'Contrats' },
  { key: 'mes_contrats', label: 'Consulter mes contrats', category: 'Contrats' },
  { key: 'garanties', label: 'Savoir ce que couvre mon contrat', category: 'Contrats', alwaysHuman: true },
  { key: 'resiliation', label: 'Résilier ou modifier un contrat', category: 'Contrats', alwaysHuman: true },
  { key: 'devis', label: 'Demander un devis', category: 'Commercial' },
  { key: 'contact', label: 'Contacter le cabinet', category: 'Général' },
  { key: 'espace_client', label: 'Accéder à mon espace client', category: 'Général' },
  { key: 'decennale_definition', label: 'Comprendre l’assurance décennale', category: 'Informations' },
];

type K = { intent: string; title: string; kind: string; audience: string; questions: string[]; variants?: string[]; keywords?: string[]; answer: string };
const KNOWLEDGE: K[] = [
  {
    intent: 'declarer_sinistre',
    title: 'Déclarer un sinistre',
    kind: 'procedure',
    audience: 'all',
    questions: ['Comment déclarer un sinistre ?', 'Je veux déclarer un sinistre', 'J’ai un sinistre sur un chantier'],
    variants: ['déclarer un dommage', 'faire une déclaration de sinistre', 'signaler un problème sur un chantier', 'mon client se plaint de malfaçons'],
    keywords: ['sinistre', 'declarer', 'declaration'],
    answer: 'Vous pouvez déclarer votre sinistre depuis votre espace client, avec un formulaire guidé : {{lien.declarerSinistre}}\nVos réponses sont enregistrées au fur et à mesure et vous pouvez joindre vos photos et documents. Un conseiller peut aussi vous accompagner.',
  },
  {
    intent: 'suivi_sinistre',
    title: 'Suivre un sinistre en cours',
    kind: 'procedure',
    audience: 'client',
    questions: ['Où en est mon sinistre ?', 'Quel est le statut de mon dossier ?', 'Suivi de mon sinistre'],
    variants: ['avancement de mon dossier', 'mon dossier sinistre avance', 'nouvelles de mon sinistre'],
    keywords: ['suivi', 'statut', 'dossier'],
    answer: 'Voici vos dossiers et leur dernier statut connu :\n{{sinistres.liste}}\nLe détail et les échanges sont disponibles dans « Mes sinistres » de votre espace client.',
  },
  {
    intent: 'attestation',
    title: 'Obtenir une attestation d’assurance',
    kind: 'procedure',
    audience: 'all',
    questions: ['Comment obtenir mon attestation d’assurance ?', 'Je veux mon attestation décennale', 'Où télécharger mon attestation ?'],
    variants: ['besoin d une attestation pour un chantier', 'certificat d assurance', 'justificatif d assurance'],
    keywords: ['attestation'],
    answer: 'Vos attestations disponibles sont téléchargeables dans votre espace client, rubrique « Mes attestations » ({{lien.espaceClient}}). Si l’attestation dont vous avez besoin n’y figure pas, un conseiller peut vous la faire parvenir.',
  },
  {
    intent: 'mes_contrats',
    title: 'Consulter mes contrats',
    kind: 'general',
    audience: 'client',
    questions: ['Quels sont mes contrats ?', 'Voir mes contrats', 'Quelle est la date d’échéance de mon contrat ?'],
    variants: ['liste de mes contrats', 'mes polices d assurance'],
    keywords: ['contrat', 'echeance'],
    answer: 'Voici les contrats rattachés à votre espace :\n{{contrats.liste}}',
  },
  {
    intent: 'garanties',
    title: 'Ce que couvre mon contrat',
    kind: 'contractual',
    audience: 'all',
    questions: ['Est-ce que mon contrat couvre ce sinistre ?', 'Quelles sont mes garanties ?', 'Suis-je couvert ?'],
    variants: ['est ce pris en charge', 'mon assurance va t elle payer', 'franchise de mon contrat'],
    keywords: ['garantie', 'couvert', 'franchise', 'plafond'],
    answer: 'La prise en charge d’un sinistre dépend des conditions de votre contrat et de l’analyse de l’assureur : je ne peux pas la confirmer moi-même. Je transmets votre question à un conseiller, qui vérifiera votre situation.',
  },
  {
    intent: 'resiliation',
    title: 'Résilier ou modifier un contrat',
    kind: 'contractual',
    audience: 'all',
    questions: ['Comment résilier mon contrat ?', 'Je veux modifier mon contrat', 'Changer mes activités assurées'],
    variants: ['arreter mon assurance', 'ajouter une activite', 'changer de formule'],
    keywords: ['resilier', 'resiliation', 'modifier'],
    answer: 'Une résiliation ou une modification de contrat nécessite l’examen de votre situation par un conseiller. Je lui transmets votre demande.',
  },
  {
    intent: 'devis',
    title: 'Demander un devis',
    kind: 'general',
    audience: 'all',
    questions: ['Je voudrais un devis', 'Combien coûte une assurance décennale ?', 'Faire une demande de devis'],
    variants: ['prix d une assurance', 'tarif decennale', 'cotation assurance'],
    keywords: ['devis', 'tarif', 'prix'],
    answer: 'Le tarif dépend de votre activité, de votre chiffre d’affaires et de votre expérience : il est établi par un conseiller. Vous pouvez faire votre demande ici : {{lien.devis}}',
  },
  {
    intent: 'contact',
    title: 'Contacter le cabinet',
    kind: 'general',
    audience: 'all',
    questions: ['Comment vous contacter ?', 'Quel est votre numéro de téléphone ?', 'Quelle est votre adresse e-mail ?'],
    variants: ['joindre le cabinet', 'numero de telephone', 'adresse mail'],
    keywords: ['contact', 'telephone', 'email'],
    answer: 'Vous pouvez joindre {{cabinet.nom}} par téléphone au {{cabinet.telephone}} ou par e-mail à {{cabinet.email}}. Vous pouvez aussi demander un conseiller ici même.',
  },
  {
    intent: 'espace_client',
    title: 'Accéder à mon espace client',
    kind: 'procedure',
    audience: 'all',
    questions: ['Comment accéder à mon espace client ?', 'J’ai oublié mon mot de passe', 'Je n’arrive pas à me connecter'],
    variants: ['connexion espace client', 'mot de passe perdu', 'identifiants espace client'],
    keywords: ['connexion', 'mot de passe', 'espace client'],
    answer: 'Votre espace client est accessible ici : {{lien.espaceClient}}\nVos identifiants vous ont été envoyés par e-mail. En cas d’oubli, utilisez « Mot de passe oublié » sur la page de connexion. Ne communiquez jamais votre mot de passe dans cette conversation.',
  },
  {
    intent: 'decennale_definition',
    title: 'Qu’est-ce que l’assurance décennale ?',
    kind: 'regulatory',
    audience: 'all',
    questions: ['Qu’est-ce que l’assurance décennale ?', 'À quoi sert la garantie décennale ?', 'La décennale est-elle obligatoire ?'],
    variants: ['c est quoi la decennale', 'definition decennale', 'obligation assurance decennale'],
    keywords: ['decennale'],
    answer: 'L’assurance de responsabilité civile décennale couvre, pendant dix ans après la réception des travaux, les dommages qui compromettent la solidité de l’ouvrage ou le rendent impropre à sa destination. Elle est obligatoire pour les constructeurs concernés. Votre situation précise peut être vérifiée par un conseiller.',
  },
];

const SYNONYMS = [
  { term: 'sinistre', equivalents: ['dommage', 'degat', 'degats', 'dommages', 'sinitre', 'sinistres'], kind: 'synonym' },
  { term: 'attestation', equivalents: ['certificat d assurance', 'justificatif d assurance', 'attestations'], kind: 'synonym' },
  { term: 'decennale', equivalents: ['garantie decennale', 'assurance decennale', 'rc decennale', 'rcd', 'dec'], kind: 'abbreviation' },
  { term: 'rc pro', equivalents: ['responsabilite civile professionnelle', 'rcp', 'rc professionnelle'], kind: 'abbreviation' },
  { term: 'contrat', equivalents: ['police', 'polices', 'contrats', 'police d assurance'], kind: 'synonym' },
  { term: 'devis', equivalents: ['tarif', 'cotation', 'prix', 'combien ca coute'], kind: 'expression' },
  { term: 'resilier', equivalents: ['resiliation', 'arreter mon assurance', 'annuler mon contrat'], kind: 'expression' },
];

const SCENARIOS = [
  {
    key: 'declaration_sinistre',
    title: 'Déclaration de sinistre guidée',
    intent: 'declarer_sinistre',
    audience: 'client',
    description: 'Choix du contrat, puis ouverture du formulaire de déclaration existant de l’espace client.',
    draft: {
      steps: [
        { id: 'intro', type: 'message', text: 'Je vais vous orienter vers la déclaration de sinistre. Elle se fait avec le formulaire guidé de votre espace client.' },
        { id: 'urgence', type: 'yesno', key: 'urgence', text: 'Y a-t-il un danger immédiat pour des personnes ou un risque d’aggravation rapide (fuite, effondrement, incendie) ?' },
        { id: 'branche', type: 'condition', rules: [{ var: 'urgence', op: 'eq', value: 'oui' }], then: 'urgent', else: 'contrat' },
        { id: 'urgent', type: 'handoff', text: 'Je transmets immédiatement votre demande à un conseiller. En cas de danger, contactez d’abord les secours.', reason: 'Sinistre signalé comme urgent', priority: 'urgent' },
        { id: 'contrat', type: 'contract', key: 'contrat', text: 'Quel contrat est concerné ?', onFailure: 'sans_contrat' },
        { id: 'ouvrir', type: 'service', service: 'claims.start_declaration', key: 'lien', next: 'fin' },
        { id: 'sans_contrat', type: 'handoff', text: 'Aucun contrat n’apparaît dans votre espace : un conseiller va vous aider.', reason: 'Déclaration sans contrat rattaché' },
        { id: 'fin', type: 'end', text: 'Vous pouvez revenir ici à tout moment si vous avez une question.' },
      ],
    },
  },
  {
    key: 'suivi_sinistre',
    title: 'Suivi d’un sinistre',
    intent: 'suivi_sinistre',
    audience: 'client',
    description: 'Choix du dossier, actualisation auprès de l’assureur si son connecteur le permet, sinon résumé local.',
    draft: {
      steps: [
        { id: 'dossier', type: 'claim', key: 'sinistre', text: 'Quel dossier souhaitez-vous suivre ?' },
        { id: 'actualiser', type: 'provider', operation: 'get_claim', key: 'actualisation', onFailure: 'resume' },
        { id: 'resume', type: 'service', service: 'claims.summary', key: 'resume', next: 'fin' },
        { id: 'fin', type: 'end', text: 'Le détail et les échanges de chaque dossier sont dans « Mes sinistres ».' },
      ],
    },
  },
];

export async function importStarterPack(userId: string) {
  const r = { intents: 0, knowledge: 0, synonyms: 0, scenarios: 0 };
  const intentIds = new Map<string, string>();
  for (const i of INTENTS) {
    const [existing] = await db.select({ id: chatIntents.id }).from(chatIntents).where(eq(chatIntents.key, i.key));
    if (existing) {
      intentIds.set(i.key, existing.id);
      continue;
    }
    const [row] = await db.insert(chatIntents).values({ key: i.key, label: i.label, category: i.category, alwaysHuman: i.alwaysHuman ?? false }).returning({ id: chatIntents.id });
    intentIds.set(i.key, row!.id);
    r.intents++;
  }
  for (const k of KNOWLEDGE) {
    const intentId = intentIds.get(k.intent)!;
    const [existing] = await db.select({ id: chatKnowledge.id }).from(chatKnowledge).where(eq(chatKnowledge.intentId, intentId)).limit(1);
    if (existing) continue;
    const [row] = await db
      .insert(chatKnowledge)
      .values({ intentId, title: k.title, category: INTENTS.find((i) => i.key === k.intent)!.category, kind: k.kind, audience: k.audience, questions: k.questions, variants: k.variants ?? [], keywords: k.keywords ?? [], answer: k.answer, status: 'pending', authorId: userId, source: 'Pack de démarrage (à relire)' })
      .returning();
    await recordRevision(row!, 'imported', userId);
    r.knowledge++;
  }
  for (const s of SYNONYMS) {
    const res = await db.insert(chatSynonyms).values(s).onConflictDoNothing().returning({ id: chatSynonyms.id });
    r.synonyms += res.length;
  }
  for (const s of SCENARIOS) {
    const res = await db
      .insert(chatScenarios)
      .values({ key: s.key, title: s.title, description: s.description, audience: s.audience, draft: s.draft })
      .onConflictDoNothing()
      .returning({ id: chatScenarios.id });
    if (res[0]) {
      r.scenarios++;
      const intentId = intentIds.get(s.intent);
      // Le lien intention → scénario n'a d'effet qu'une fois le scénario publié.
      if (intentId) await db.update(chatIntents).set({ scenarioId: res[0].id }).where(eq(chatIntents.id, intentId));
    }
  }
  return r;
}

export const STARTER_SCENARIOS = SCENARIOS;
