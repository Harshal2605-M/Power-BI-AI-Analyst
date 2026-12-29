import type { CopilotClarification } from '../../types/powerbi';

export type ClarificationOutcome = 'READY' | 'CLARIFICATION_REQUIRED' | 'UNSUPPORTED';

/**
 * Resolves the authoritative clarification outcome from a backend AskResponse
 * or CopilotClarification payload without inferring from reason/message text.
 */
export function resolveClarificationOutcome(
  input: Pick<CopilotClarification, 'outcome' | 'status'> | { outcome?: ClarificationOutcome | 'CANCELLED'; status?: string } | null | undefined
): ClarificationOutcome {
  if (!input) return 'UNSUPPORTED';
  if (input.outcome === 'CLARIFICATION_REQUIRED') return 'CLARIFICATION_REQUIRED';
  if (input.outcome === 'UNSUPPORTED') return 'UNSUPPORTED';
  if (input.outcome === 'READY') return 'READY';
  if (input.status === 'clarification_needed') return 'CLARIFICATION_REQUIRED';
  if (input.status === 'supported') return 'READY';
  return 'UNSUPPORTED';
}
