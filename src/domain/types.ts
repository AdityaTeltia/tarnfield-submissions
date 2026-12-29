export type Role = 'assistant' | 'underwriter' | 'senior' | 'chief' | 'compliance';
export type User = { id: string; name: string; role: Role; /** Largest total insured value this person may quote. null means no limit. */
  authorityUsd: number | null };

/** Position on a page as fractions of its width and height, so it holds at any zoom. */
export type Box = { x: number; y: number; w: number; h: number };
export type Piece = { text: string; box: Box };

/** One line of a PDF or email, or one spreadsheet cell. `id` is what agents cite. */
export type Line = { id: string; text: string; pieces?: Piece[]; cell?: string; context?: string };
export type Page = { n: number; label: string; width?: number; height?: number; lines: Line[] };
export type DocFormat = 'email' | 'pdf' | 'xlsx' | /** Kept, but we cannot read it. */ 'other';
export type Doc = { id: string; ordinal: number; name: string; format: DocFormat; pages: Page[]; /** The version of the file it arrived with. */ version?: number; /** Why it could not be read, or not in full. */ problem?: string | null };

/** Words that were checked to be in the document. */
export type Evidence = { docId: string; page: number; lineId: string; quote: string; boxes?: Box[]; cell?: string };

/** `corrected`: documents disagreed and the broker's later word settled it. `settled`: a person chose. */
export type FactState = 'agree' | 'single' | 'conflict' | 'missing' | 'corrected' | 'settled';
export type Mention = { value: string; norm: string; evidence: Evidence };
export type Fact = {
  key: string;
  subject: string;
  scope: 'account' | 'location' | 'claim';
  field: string;
  label: string;
  state: FactState;
  /** Set only when the documents do not disagree. */
  value: string | null;
  /** The settled value in comparable form. */
  norm?: string | null;
  mentions: Mention[];
};

/** Something that matters on this file and that no clause of the guide speaks to. */
export type Gap = { topic: string; why: string; evidence: Evidence[] };

export type RuleResult = 'met' | 'not_met' | 'cannot_tell' | 'not_covered';
export type RuleCheck = { clause: string; title: string; by: 'code' | 'agent' | 'person'; result: RuleResult; why: string; evidence: Evidence[]; factKeys: string[] };

export type OpenPoint = { id: string; title: string; why: string; kind: 'missing' | 'conflict' | 'rule' | 'gap' | 'judgement' | 'unread' | 'planted'; factKeys: string[]; evidence: Evidence[]; /** The document it is about, when there are no words to point at. */ docId?: string };

export type Outcome = 'quote' | 'decline' | 'refer';
/** Why a person did not do what the agents suggested. */
export type Differ = 'missed' | 'misread' | 'weighed' | 'outside';
export type Recommendation = { action: Outcome | 'ask_broker'; summary: string; reasons: { text: string; evidence: Evidence[] }[] };
export type BrokerDraft = { subject: string; body: string; asks: string[] } | null;

/** Who may quote this file, and why. Worked out by code. */
export type Route = { role: 'underwriter' | 'senior' | 'chief'; because: string[]; /** Facts in dispute that must be settled before anyone quotes. */ unsettled?: string[] };

/** One difference between two versions of a file. */
export type Change = { what: string; was: string; now: string; good: boolean; evidence: Evidence[] };

export type Prepared = {
  route: Route;
  facts: Fact[];
  rules: RuleCheck[];
  /** Missing on files prepared before the agents looked for them. */
  gaps?: Gap[];
  openPoints: OpenPoint[];
  /** Null when a person worked the file without the agents. */
  recommendation: Recommendation | null;
  byHand?: { name: string; note: string };
  brokerDraft: BrokerDraft;
  docKinds: Record<string, string>;
  /** Statements an agent made that could not be found in the documents, and were dropped. */
  rejected: { field: string; value: string; quote: string; reason: string }[];
};
