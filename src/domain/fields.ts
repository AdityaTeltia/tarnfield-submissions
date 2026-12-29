export type Kind = 'money' | 'year' | 'date' | 'count' | 'yesno' | 'text' | 'name';
/** `exact`: two different wordings count as a disagreement. Otherwise free text is only compared loosely. */
type Field = { label: string; kind: Kind; required?: boolean; exact?: boolean; help: string };

export const ACCOUNT_FIELDS = {
  insured_name: { label: 'Insured', kind: 'name', required: true, help: 'legal or trading name of the business to be insured' },
  business: { label: 'Business', kind: 'text', required: true, help: 'what the business does' },
  start_date: { label: 'Cover starts', kind: 'date', required: true, help: 'requested effective date' },
  total_insured_value: { label: 'Total insured value', kind: 'money', required: true, help: 'total of all buildings, contents and business income' },
  revenue: { label: 'Annual revenue', kind: 'money', help: 'annual sales or revenue' },
  liability_limit: { label: 'Liability limit, each claim', kind: 'money', required: true, help: 'general liability limit per occurrence' },
  claims_count: { label: 'Claims reported', kind: 'count', required: true, help: 'number of claims stated for the whole history period' },
  claims_history_from: { label: 'Claims history begins', kind: 'date', required: true, help: 'earliest policy start date covered by the claims history' },
  claims_valued_at: { label: 'Claims history dated', kind: 'date', required: true, help: 'valuation date of the claims report' },
} satisfies Record<string, Field>;

export const LOCATION_FIELDS = {
  address: { label: 'Address', kind: 'text', help: 'street address' },
  building_value: { label: 'Building', kind: 'money', help: 'insured value of the building' },
  contents_value: { label: 'Contents', kind: 'money', help: 'insured value of contents, stock and equipment' },
  income_value: { label: 'Business income', kind: 'money', help: 'insured business income' },
  location_total: { label: 'Location total', kind: 'money', required: true, help: 'total insured value at this location' },
  year_built: { label: 'Year built', kind: 'year', required: true, help: 'year the building was built' },
  construction: { label: 'Construction', kind: 'text', required: true, exact: true, help: 'building construction type' },
  sprinklers: { label: 'Sprinklers', kind: 'yesno', required: true, help: 'whether the building has sprinklers' },
  storeys: { label: 'Storeys', kind: 'count', help: 'number of storeys, stories or floors' },
  area: { label: 'Floor area', kind: 'count', help: 'floor area in square feet' },
} satisfies Record<string, Field>;

export const CLAIM_FIELDS = {
  claim_date: { label: 'Date', kind: 'date', help: 'date of loss' },
  claim_cause: { label: 'Cause', kind: 'text', help: 'cause or type of loss' },
  claim_amount: { label: 'Total incurred', kind: 'money', help: 'total incurred, or paid if that is all there is' },
  claim_status: { label: 'Status', kind: 'text', help: 'open or closed' },
} satisfies Record<string, Field>;

export const SCOPES = { account: ACCOUNT_FIELDS, location: LOCATION_FIELDS, claim: CLAIM_FIELDS } as const;
export type Scope = keyof typeof SCOPES;
export const fieldOf = (scope: Scope, field: string): Field | undefined => (SCOPES[scope] as Record<string, Field>)[field];
export const ALL_FIELDS = Object.values(SCOPES).flatMap((s) => Object.keys(s));
