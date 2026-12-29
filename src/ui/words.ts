import type { FactState, RuleResult } from '@/domain/types';
export const STATE_TEXT: Record<FactState, string> = { agree: 'Documents agree', single: 'One document', conflict: 'Documents disagree', missing: 'Not found', corrected: 'Broker corrected', settled: 'Settled by a person' };
export const RULE_TEXT: Record<RuleResult, string> = { met: 'Met', not_met: 'Not met', cannot_tell: 'Cannot tell', not_covered: 'Not covered' };
