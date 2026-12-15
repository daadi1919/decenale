import 'server-only';
/** Vue d'une conversation renvoyée au navigateur du client : jamais de score, de note interne ni d'identifiant de collaborateur. */
import { NextResponse } from 'next/server';
import type { ChatConversation } from '@/lib/db/schema';
import { HUMAN_STATES, QUEUE_STATES, type ConversationState } from './config';
import { publicMessages } from './engine';
import { agentName } from './handoff';
import { getChatSettings } from './server';

export type PublicPhase = 'bot' | 'queue' | 'human' | 'resolved' | 'closed';

export function phaseOf(state: string): PublicPhase {
  if (QUEUE_STATES.includes(state as ConversationState)) return 'queue';
  if (state === 'assigned') return 'queue';
  if (HUMAN_STATES.includes(state as ConversationState)) return 'human';
  if (state === 'resolved') return 'resolved';
  if (state === 'closed' || state === 'archived') return 'closed';
  return 'bot';
}

export async function conversationView(conv: ChatConversation, after?: string | null) {
  const settings = await getChatSettings();
  const phase = phaseOf(conv.state);
  return {
    id: conv.id,
    reference: conv.reference,
    phase,
    agent: phase === 'human' && conv.assignedToId ? await agentName(conv.assignedToId) : null,
    botName: settings.appearance.botName,
    canUpload: conv.channel === 'client',
    satisfaction: conv.satisfaction,
    hasContact: Boolean(conv.visitorEmail || conv.visitorPhone || conv.clientId),
    messages: await publicMessages(conv.id, after),
  };
}

export const jsonError = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
