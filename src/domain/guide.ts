/** Tarnfield's appetite guide. A stand-in we wrote: the client's real guide would be loaded here, and versioned the same way. */
export type Clause = { id: string; title: string; text: string; by: 'code' | 'agent'; /** Software decides whether the clause applies at all. The agent judges it only when it does. */ when?: 'big_fire_or_water_claim' };
export type Limits = typeof LIMITS;
export type Guide = {
  version: string; effective: string; clauses: Clause[]; limits: Limits;
  /** What this version added, who published it, and the question on a file that prompted it. */
  added?: string[]; by?: string; answers?: { submissionId: string; insured: string; topic: string };
};
export const SECTIONS: Record<number, string> = { 1: 'Business', 2: 'Values', 3: 'Buildings', 4: 'Claims', 5: 'Limits', 6: 'Referrals' };

const LIMITS = { totalMax: 100_000_000, locationMax: 20_000_000, sprinklersOver: 10_000_000, oldBuilding: 1970, claimsYears: 5, claimsMaxAgeDays: 90, claimsMaxCount: 3, claimsMaxTotal: 250_000, repairsOver: 25_000, liabilityMax: 1_000_000, referClaimOver: 100_000 };

/** The version the product starts with. Always ask the database which one is in force. */
export const FIRST_GUIDE: Guide = {
  limits: LIMITS,
  version: '2026.4',
  effective: '2026-10-01',
  clauses: [
    { id: '1.1', by: 'agent', title: 'Business we want', text: 'We want commercial printing, machine shops, light manufacturing, warehousing, self storage, food processing without frying, hotels under eight storeys, and offices.' },
    { id: '1.2', by: 'agent', title: 'Business we do not want', text: 'We do not write foam or upholstery manufacturing, woodworking without dust extraction, recycling, or any storage of explosives.' },
    { id: '1.3', by: 'agent', title: 'Flammable liquids', text: 'Flammable inks, solvents and paints are acceptable when they are kept in a rated cabinet or a separate fire-rated room.' },
    { id: '2.1', by: 'code', title: 'Largest total value', text: 'Total insured value may not be more than $100,000,000.' },
    { id: '2.2', by: 'code', title: 'Largest single location', text: 'No single location may have an insured value of more than $20,000,000.' },
    { id: '3.1', by: 'code', title: 'Year built is required', text: 'We need the year built for every location before we quote.' },
    { id: '3.2', by: 'code', title: 'Older buildings', text: 'For any building built before 1970, we need the dates the roof, wiring and plumbing were last replaced.' },
    { id: '3.3', by: 'code', title: 'Sprinklers', text: 'Any location with an insured value over $10,000,000 must have sprinklers.' },
    { id: '4.1', by: 'code', title: 'Five years of claims', text: 'We need five years of claims history up to the start date, on a report dated within 90 days of the start date.' },
    { id: '4.2', by: 'code', title: 'Claims experience', text: 'We do not quote where there have been more than three claims, or more than $250,000 of claims, in five years.' },
    { id: '4.3', by: 'agent', when: 'big_fire_or_water_claim', title: 'Repairs after a loss', text: 'For any fire or water claim over $25,000, the file must say what was repaired. To quote, a statement from the broker is enough: the clause is met if there is one. An invoice or report is needed later, before cover starts, and its absence does not fail this clause.' },
    { id: '5.1', by: 'code', title: 'Liability limit', text: 'We offer general liability up to $1,000,000 for each occurrence.' },
    { id: '6.1', by: 'code', title: 'Claims that must be referred', text: 'Refer any file with a claim that is still open, or a single claim over $100,000.' },
  ],
};
