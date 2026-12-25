// The estimate document. Every number the user types is kept as the text they typed,
// so a blank field stays blank and nothing is lost to floating point.

export type Raw = string;
export type TaskMethod = 'rate' | 'full' | 'adjusted';
export type CostKind = 'equipment' | 'rental' | 'subcontractor' | 'hauling' | 'permit' | 'other' | 'overhead';
export type Basis = 'flat' | 'daily';

/** The last market lookup for one price. The price itself lives in its own field. */
export interface Market { mkt: Raw; mktLow: Raw; mktHigh: Raw; mktAt: number; mktSrc: string; mktAsOf: string; mktOk: boolean }
export const NO_MARKET: Market = { mkt: '', mktLow: '', mktHigh: '', mktAt: 0, mktSrc: '', mktAsOf: '', mktOk: false };

export interface Task {
  id: string; desc: string; method: TaskMethod;
  qty: Raw; unit: string; rate: Raw; hours: Raw;
  minCrew: Raw; maxCrew: Raw; trade: string; freshDay: boolean;
  /** Which job in the built-in list this came from, if any, and pay for this work when it differs from the crew wage. */
  job: string; wage: Raw;
}
export interface Material extends Market { drafted: boolean; id: string; desc: string; qty: Raw; unit: string; price: Raw; waste: Raw }
export interface CostLine extends Market { drafted: boolean; id: string; kind: CostKind; desc: string; basis: Basis; amount: Raw }
export interface Role extends Market {
  id: string; name: string; owner: boolean; count: Raw; wage: Raw; regHours: Raw; otHours: Raw;
  otMult: Raw; burden: Raw; fixed: Raw; minRate: Raw;
}
export interface Estimate {
  schema: 1; id: string; isSample: boolean; updatedAt: number;
  job: {
    name: string; client: string; address: string; area: string; scope: string; number: string; date: string;
    days: Raw; hoursPerDay: Raw; notes: string;
  };
  workMode: 'quick' | 'detailed'; quickHours: Raw; tasks: Task[]; productivity: Raw;
  sequence: 'any' | 'sequential';
  costMode: 'quick' | 'detailed'; quickCost: Raw; materials: Material[]; costs: CostLine[];
  contingencyMode: 'flat' | 'percent'; contingency: Raw;
  payMode: 'single' | 'mixed';
  single: Market & {
    wage: Raw; burden: Raw; crew: Raw; minCrew: Raw; payBasis: 'actual' | 'full';
    otAfter: Raw; otMult: Raw; fixed: Raw; minRate: Raw;
    ownerOn: boolean; ownerRate: Raw; ownerBurden: Raw;
  };
  roles: Role[]; solveFor: string; plannedDays: Raw;
  margin: Raw; priceMode: 'price' | 'budget'; customQuote: Raw; contractPrice: Raw;
  taxLabel: string; taxRate: Raw;
  quote: { clientContact: string; exclusions: string; terms: string; validUntil: string };
  /** The plain-words description, and what Claude assumed or asked. Lists are one item per line. */
  brief: string; briefNotes: string; briefQuestions: string; briefDeadline: '' | 'stated' | 'kept' | 'assumed'; briefWait: Raw; briefAt: number; keepRates: boolean;
  confirmed: Record<string, string>;
  baseline: Estimate | null;
}
export interface Company { name: string; contact: string; address: string; phone: string; email: string; license: string }

export const COST_KINDS: [CostKind, string][] = [
  ['equipment', 'Equipment'], ['rental', 'Rental'], ['subcontractor', 'Subcontractor'], ['hauling', 'Hauling'],
  ['permit', 'Permits'], ['other', 'Other'], ['overhead', 'Job overhead'],
];
export const UNITS = ['sq ft', 'lin ft', 'cu yd', 'square', 'each', 'sheets', 'tons', 'gallons', 'hours', 'lot'];

let seq = 0;
export const uid = () => Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 7);

export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const newTask = (p: Partial<Task> = {}): Task => ({
  id: uid(), desc: '', method: 'rate', qty: '', unit: 'sq ft', rate: '', hours: '',
  minCrew: '', maxCrew: '', trade: '', freshDay: false, job: '', wage: '', ...p,
});
export const newMaterial = (p: Partial<Material> = {}): Material =>
  ({ id: uid(), desc: '', qty: '', unit: 'each', price: '', waste: '', drafted: false, ...NO_MARKET, ...p });
export const newCost = (p: Partial<CostLine> = {}): CostLine =>
  ({ id: uid(), kind: 'equipment', desc: '', basis: 'flat', amount: '', drafted: false, ...NO_MARKET, ...p });
export const newRole = (p: Partial<Role> = {}): Role => ({
  id: uid(), name: '', owner: false, count: '1', wage: '', regHours: '', otHours: '', otMult: '',
  burden: '', fixed: '', minRate: '', ...NO_MARKET, ...p,
});

export function blankEstimate(number = ''): Estimate {
  return {
    schema: 1, id: uid(), isSample: false, updatedAt: Date.now(),
    job: { name: '', client: '', address: '', area: '', scope: '', number, date: localDate(), days: '', hoursPerDay: '8', notes: '' },
    workMode: 'quick', quickHours: '', tasks: [newTask()], productivity: '100', sequence: 'any',
    costMode: 'quick', quickCost: '', materials: [newMaterial()], costs: [], contingencyMode: 'flat', contingency: '',
    payMode: 'single',
    single: {
      wage: '', burden: '', crew: '', minCrew: '', payBasis: 'actual', otAfter: '', otMult: '', fixed: '', minRate: '',
      ownerOn: false, ownerRate: '', ownerBurden: '', ...NO_MARKET,
    },
    roles: [newRole({ name: 'Lead' }), newRole({ name: 'Helper', count: '2' })], solveFor: '', plannedDays: '',
    margin: '', priceMode: 'price', customQuote: '', contractPrice: '', taxLabel: 'Sales tax', taxRate: '',
    quote: { clientContact: '', exclusions: '', terms: '', validUntil: '' },
    brief: '', briefNotes: '', briefQuestions: '', briefDeadline: '', briefWait: '', briefAt: 0, keepRates: true, confirmed: {}, baseline: null,
  };
}

/** The opening example. Its numbers are illustrative, not local rates. */
export function sampleEstimate(): Estimate {
  const e = blankEstimate('SAMPLE-01');
  const lead = newRole({ name: 'Lead', count: '1', wage: '40', regHours: '40', burden: '25' });
  const helper = newRole({ name: 'Helper', count: '2', wage: '24', regHours: '36', otHours: '4', otMult: '1.5', burden: '20' });
  return {
    ...e, isSample: true,
    job: {
      ...e.job, name: 'Plank flooring, second floor', client: 'Sample customer', address: '100 Example Street',
      scope: 'Supply and install 2,400 sq ft of vinyl plank flooring with underlayment.\nTrim transitions and haul away debris.',
      days: '5',
    },
    workMode: 'detailed', quickHours: '120',
    tasks: [newTask({ desc: 'Install plank flooring', qty: '2400', unit: 'sq ft', rate: '20' })],
    costMode: 'detailed', quickCost: '7500',
    materials: [
      newMaterial({ desc: 'Vinyl plank', qty: '2400', unit: 'sq ft', price: '2.10', waste: '10' }),
      newMaterial({ desc: 'Underlayment', qty: '2400', unit: 'sq ft', price: '0.35', waste: '5' }),
      newMaterial({ desc: 'Transitions and adhesive', qty: '1', unit: 'lot', price: '274', waste: '' }),
    ],
    costs: [
      newCost({ kind: 'rental', desc: 'Floor saw and roller', amount: '250' }),
      newCost({ kind: 'hauling', desc: 'Debris haul-away', amount: '350' }),
      newCost({ kind: 'overhead', desc: 'Share of office and truck', amount: '200' }),
    ],
    single: { ...e.single, wage: '30', burden: '25' },
    roles: [lead, helper], solveFor: helper.id,
    margin: '25', contractPrice: '15000',
    quote: {
      clientContact: '', validUntil: '',
      exclusions: 'Subfloor repair\nMoving furniture',
      terms: 'Work starts after written acceptance. Balance due on completion.',
    },
  };
}
