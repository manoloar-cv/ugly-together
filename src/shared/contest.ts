export const DEPARTMENTS = [
  'Transporte',
  'Control de Stock',
  'Tech',
  'Aduanas',
] as const;

export type Department = (typeof DEPARTMENTS)[number];

export const CATEGORIES = [
  {
    key: 'jersey' as const,
    title: 'Mejor ugly sweater',
    shortTitle: 'Mejor ugly sweater',
  },
  {
    key: 'comp' as const,
    title: 'Mejor complemento (pies y/o cabeza)',
    shortTitle: 'Mejor complemento',
  },
];

export type CategoryKey = 'jersey' | 'comp';

export interface ContestSettings {
  registrationOpen: boolean;
  votingOpen: boolean;
  resultsRevealed: boolean;
  resultsPublic: boolean;
  voteEpoch: number;
}

export interface ParticipantRecord {
  number: number;
  name: string;
  nameNormalized: string;
  searchPrefixes: string[];
  department: Department;
  keyId: string;
  createdAtMs: number;
  createdTimeLabel: string;
}

export interface VoteRecord {
  id: string;
  deviceId: string;
  category: CategoryKey;
  targetNumber: number;
  createdAtMs: number;
}

export function normalizeText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export function toKeySlug(value: string): string {
  const slug = normalizeText(value)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'x';
}

export function makeParticipantKeyId(name: string, department: Department): string {
  return `${toKeySlug(name)}|${toKeySlug(department)}`.slice(0, 160);
}

export function buildSearchPrefixes(name: string): string[] {
  const norm = normalizeText(name);
  const prefixes = new Set<string>();

  if (norm.length >= 2) {
    const fullLimit = Math.min(norm.length, 40);
    for (let i = 2; i <= fullLimit; i++) {
      const sub = norm.slice(0, i).trim();
      if (sub.length >= 2) prefixes.add(sub);
    }
  }

  for (const word of norm.split(' ')) {
    if (word.length < 2) continue;
    const wordLimit = Math.min(word.length, 25);
    for (let i = 2; i <= wordLimit; i++) {
      prefixes.add(word.slice(0, i));
    }
  }

  return Array.from(prefixes).slice(0, 80);
}

export function isValidDepartment(value: string): value is Department {
  return (DEPARTMENTS as readonly string[]).includes(value);
}
