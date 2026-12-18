import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import {
  DEPARTMENTS,
  type CategoryKey,
  type ContestSettings,
  type Department,
  type ParticipantRecord,
  type VoteRecord,
  buildSearchPrefixes,
  isValidDepartment,
  makeParticipantKeyId,
  normalizeText,
} from '../shared/contest';
import { db } from './firebase';
import { OperationType, handleFirestoreError } from './firestoreErrors';

const DEFAULT_SETTINGS: ContestSettings = {
  registrationOpen: false,
  votingOpen: false,
  resultsRevealed: false,
  resultsPublic: false,
  voteEpoch: 1,
};

function formatTimeLabel(ts: unknown): string {
  if (ts instanceof Timestamp) {
    const d = ts.toDate();
    return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }
  return 'ahora';
}

function timestampToMs(ts: unknown): number {
  if (ts instanceof Timestamp) {
    return ts.toMillis();
  }
  return Date.now();
}

function mapParticipant(data: DocumentData): ParticipantRecord {
  const dept: Department = isValidDepartment(data.department) ? data.department : 'Transporte';
  return {
    number: Number(data.number),
    name: String(data.name || ''),
    nameNormalized: String(data.nameNormalized || ''),
    searchPrefixes: Array.isArray(data.searchPrefixes) ? data.searchPrefixes : [],
    department: dept,
    keyId: String(data.keyId || ''),
    createdAtMs: timestampToMs(data.createdAt),
    createdTimeLabel: formatTimeLabel(data.createdAt),
  };
}

export function subscribeSettings(
  onUpdate: (settings: ContestSettings, exists: boolean) => void,
  onError?: (err: unknown) => void,
): () => void {
  const ref = doc(db, 'settings', 'main');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_SETTINGS, false);
        return;
      }
      const d = snap.data();
      onUpdate(
        {
          registrationOpen: Boolean(d.registrationOpen),
          votingOpen: Boolean(d.votingOpen),
          resultsRevealed: Boolean(d.resultsRevealed),
          resultsPublic: Boolean(d.resultsPublic),
          voteEpoch:
            typeof d.voteEpoch === 'number' && Number.isInteger(d.voteEpoch) && d.voteEpoch >= 1
              ? d.voteEpoch
              : 1,
        },
        true,
      );
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.GET, 'settings/main');
    },
  );
}

export async function checkDuplicateParticipant(
  name: string,
  department: Department,
): Promise<{ duplicate: boolean; number?: number }> {
  const norm = normalizeText(name);
  if (norm.length < 3) return { duplicate: false };
  const keyId = makeParticipantKeyId(name, department);
  const path = `participantKeys/${keyId}`;
  try {
    const snap = await getDoc(doc(db, 'participantKeys', keyId));
    if (!snap.exists()) return { duplicate: false };
    return { duplicate: true, number: Number(snap.data().number) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function registerParticipant(
  rawName: string,
  department: Department,
): Promise<{ number: number; name: string; department: Department }> {
  const name = rawName.trim().replace(/\s+/g, ' ');
  const nameNormalized = normalizeText(name);
  if (nameNormalized.length < 3) {
    throw new Error('Escribe tu nombre y apellido.');
  }
  const keyId = makeParticipantKeyId(name, department);
  const prefixes = buildSearchPrefixes(name);

  try {
    const assignedNumber = await runTransaction(db, async (tx) => {
      const settingsSnap = await tx.get(doc(db, 'settings', 'main'));
      if (!settingsSnap.exists() || settingsSnap.data().registrationOpen !== true) {
        throw new Error('REGISTRATION_CLOSED');
      }

      const keyRef = doc(db, 'participantKeys', keyId);
      const keySnap = await tx.get(keyRef);
      if (keySnap.exists()) {
        throw new Error('DUPLICATE_PARTICIPANT');
      }

      const metaRef = doc(db, 'meta', 'registration');
      const metaSnap = await tx.get(metaRef);
      const takenList: number[] = metaSnap.exists() && Array.isArray(metaSnap.data().taken)
        ? metaSnap.data().taken.map((n: unknown) => Number(n)).filter((n: number) => Number.isInteger(n))
        : [];
      const takenSet = new Set<number>(takenList);

      let chosen = -1;
      for (let i = 1; i <= 300; i++) {
        if (takenSet.has(i)) continue;
        const pSnap = await tx.get(doc(db, 'participants', String(i)));
        if (!pSnap.exists()) {
          chosen = i;
          break;
        }
        takenSet.add(i);
      }

      if (chosen < 1 || chosen > 300) {
        throw new Error('NO_NUMBERS_LEFT');
      }

      const nextTaken = Array.from(new Set([...takenSet, chosen])).sort((a, b) => a - b);
      const now = serverTimestamp();

      tx.set(doc(db, 'participants', String(chosen)), {
        number: chosen,
        name,
        nameNormalized,
        searchPrefixes: prefixes,
        department,
        keyId,
        createdAt: now,
        updatedAt: now,
      });

      tx.set(keyRef, {
        number: chosen,
        nameNormalized,
        department,
        createdAt: now,
      });

      tx.set(metaRef, {
        taken: nextTaken,
        updatedAt: now,
      });

      return chosen;
    });

    return { number: assignedNumber, name, department };
  } catch (err) {
    if (err instanceof Error) {
      if (
        err.message === 'REGISTRATION_CLOSED' ||
        err.message === 'DUPLICATE_PARTICIPANT' ||
        err.message === 'NO_NUMBERS_LEFT'
      ) {
        throw err;
      }
    }
    handleFirestoreError(err, OperationType.WRITE, 'participants');
  }
}

export async function lookupParticipantByNumber(num: number): Promise<ParticipantRecord | null> {
  if (!Number.isInteger(num) || num < 0 || num > 300) return null;
  const path = `participants/${num}`;
  try {
    const snap = await getDoc(doc(db, 'participants', String(num)));
    if (!snap.exists()) return null;
    return mapParticipant(snap.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function searchParticipantsNonBiased(rawQuery: string): Promise<ParticipantRecord[]> {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];

  // Exact number search (0-300)
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (num >= 0 && num <= 300) {
      const found = await lookupParticipantByNumber(num);
      return found ? [found] : [];
    }
    return [];
  }

  // Require at least 2 letters for name search
  const norm = normalizeText(trimmed);
  const lettersOnly = norm.replace(/[^a-z0-9]/g, '');
  if (lettersOnly.length < 2) {
    return [];
  }

  const tokens = norm.split(' ').filter((t) => t.length >= 2);
  const prefixKey = norm.length <= 40 && tokens.length === 1 ? norm : tokens[0] || norm.slice(0, 2);

  try {
    const q = query(
      collection(db, 'participants'),
      where('searchPrefixes', 'array-contains', prefixKey),
      limit(30),
    );
    const snap = await getDocs(q);
    const matches = snap.docs
      .map((d) => mapParticipant(d.data()))
      .filter((p) => p.nameNormalized.includes(norm) || tokens.every((t) => p.nameNormalized.includes(t)))
      .sort((a, b) => a.nameNormalized.localeCompare(b.nameNormalized, 'es'))
      .slice(0, 5);
    return matches;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'participants');
  }
}

export async function submitPairedVote(
  deviceId: string,
  jerseyNumber: number,
  compNumber: number,
): Promise<void> {
  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.set(doc(db, 'votes', `${deviceId}_jersey`), {
    deviceId,
    category: 'jersey',
    targetNumber: jerseyNumber,
    createdAt: now,
  });

  batch.set(doc(db, 'votes', `${deviceId}_comp`), {
    deviceId,
    category: 'comp',
    targetNumber: compNumber,
    createdAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    if (msg.includes('already') || msg.includes('exists') || msg.includes('permission')) {
      throw new Error('VOTE_REJECTED_OR_ALREADY_VOTED');
    }
    handleFirestoreError(err, OperationType.WRITE, 'votes');
  }
}

export async function adminUpdateSettings(next: ContestSettings): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'main'), {
      registrationOpen: next.registrationOpen,
      votingOpen: next.votingOpen,
      resultsRevealed: next.resultsRevealed,
      resultsPublic: next.resultsPublic,
      voteEpoch:
        typeof next.voteEpoch === 'number' && Number.isInteger(next.voteEpoch) && next.voteEpoch >= 1
          ? next.voteEpoch
          : 1,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/main');
  }
}

export interface ResultsSummaryData {
  jerseySeq: number[];
  compSeq: number[];
  participants: Record<string, { name: string; department: string }>;
}

export function buildResultsSummaryData(
  participants: ParticipantRecord[],
  votes: VoteRecord[],
): ResultsSummaryData {
  const sorted = [...votes].sort(
    (a, b) => a.createdAtMs - b.createdAtMs || a.id.localeCompare(b.id),
  );
  const jerseySeq = sorted
    .filter((v) => v.category === 'jersey')
    .map((v) => v.targetNumber)
    .slice(0, 600);
  const compSeq = sorted
    .filter((v) => v.category === 'comp')
    .map((v) => v.targetNumber)
    .slice(0, 600);

  const partMap: Record<string, { name: string; department: string }> = {};
  for (const p of participants) {
    partMap[String(p.number)] = {
      name: p.name,
      department: p.department,
    };
  }

  return { jerseySeq, compSeq, participants: partMap };
}

export async function saveResultsSummary(
  participants: ParticipantRecord[],
  votes: VoteRecord[],
): Promise<ResultsSummaryData> {
  const summary = buildResultsSummaryData(participants, votes);
  try {
    await setDoc(doc(db, 'results', 'summary'), {
      jerseySeq: summary.jerseySeq,
      compSeq: summary.compSeq,
      participants: summary.participants,
      updatedAt: serverTimestamp(),
    });
    return summary;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'results/summary');
  }
}

export async function fetchPublicResultsSummary(): Promise<ResultsSummaryData | null> {
  try {
    const snap = await getDoc(doc(db, 'results', 'summary'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      jerseySeq: Array.isArray(d.jerseySeq) ? d.jerseySeq.map(Number) : [],
      compSeq: Array.isArray(d.compSeq) ? d.compSeq.map(Number) : [],
      participants:
        d.participants && typeof d.participants === 'object'
          ? (d.participants as Record<string, { name: string; department: string }>)
          : {},
    };
  } catch {
    return null;
  }
}

export function subscribeAdminDashboard(
  onData: (participants: ParticipantRecord[], votes: VoteRecord[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  let latestParticipants: ParticipantRecord[] = [];
  let latestVotes: VoteRecord[] = [];
  let gotParticipants = false;
  let gotVotes = false;

  const emit = () => {
    if (!gotParticipants || !gotVotes) return;
    onData([...latestParticipants], [...latestVotes]);
  };

  const pQuery = query(collection(db, 'participants'), limit(350));
  const vQuery = query(collection(db, 'votes'), orderBy('createdAt', 'asc'), limit(1000));

  const unsubP = onSnapshot(
    pQuery,
    (snap) => {
      latestParticipants = snap.docs
        .map((d) => mapParticipant(d.data()))
        .sort((a, b) => a.number - b.number);
      gotParticipants = true;
      emit();
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'participants');
    },
  );

  const unsubV = onSnapshot(
    vQuery,
    (snap) => {
      latestVotes = snap.docs.map((d) => {
        const data = d.data();
        const cat: CategoryKey = data.category === 'comp' ? 'comp' : 'jersey';
        return {
          id: d.id,
          deviceId: String(data.deviceId || ''),
          category: cat,
          targetNumber: Number(data.targetNumber),
          createdAtMs: timestampToMs(data.createdAt),
        };
      });
      gotVotes = true;
      emit();
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'votes');
    },
  );

  return () => {
    unsubP();
    unsubV();
  };
}

export async function adminSaveParticipant(params: {
  number: number;
  name: string;
  department: Department;
  editingNumber: number | null;
  existingParticipants: ParticipantRecord[];
}): Promise<void> {
  const { number, name, department, editingNumber, existingParticipants } = params;
  const cleanName = name.trim().replace(/\s+/g, ' ');
  const nameNormalized = normalizeText(cleanName);
  const newKeyId = makeParticipantKeyId(cleanName, department);
  const prefixes = buildSearchPrefixes(cleanName);

  const others = existingParticipants.filter((p) => p.number !== editingNumber);
  if (others.some((p) => p.number === number)) {
    throw new Error(`El número ${number} ya está asignado.`);
  }
  if (others.some((p) => p.nameNormalized === nameNormalized && p.department === department)) {
    throw new Error(
      `Ya hay alguien con ese nombre en ${department}. Si es la misma persona, usa Unificar.`,
    );
  }

  try {
    await runTransaction(db, async (tx) => {
      const metaRef = doc(db, 'meta', 'registration');
      const metaSnap = await tx.get(metaRef);
      const takenSet = new Set<number>(
        metaSnap.exists() && Array.isArray(metaSnap.data().taken)
          ? metaSnap.data().taken.map((x: unknown) => Number(x))
          : existingParticipants.map((p) => p.number),
      );

      const oldParticipant =
        editingNumber !== null
          ? existingParticipants.find((p) => p.number === editingNumber) || null
          : null;

      const now = serverTimestamp();

      if (oldParticipant && oldParticipant.number === number) {
        const pRef = doc(db, 'participants', String(number));
        if (oldParticipant.keyId && oldParticipant.keyId !== newKeyId) {
          tx.delete(doc(db, 'participantKeys', oldParticipant.keyId));
          tx.set(doc(db, 'participantKeys', newKeyId), {
            number,
            nameNormalized,
            department,
            createdAt: now,
          });
        }
        tx.update(pRef, {
          number,
          name: cleanName,
          nameNormalized,
          searchPrefixes: prefixes,
          department,
          keyId: newKeyId,
          updatedAt: now,
        });
      } else {
        if (oldParticipant) {
          tx.delete(doc(db, 'participants', String(oldParticipant.number)));
          if (oldParticipant.keyId) {
            tx.delete(doc(db, 'participantKeys', oldParticipant.keyId));
          }
          takenSet.delete(oldParticipant.number);
        }

        tx.set(doc(db, 'participants', String(number)), {
          number,
          name: cleanName,
          nameNormalized,
          searchPrefixes: prefixes,
          department,
          keyId: newKeyId,
          createdAt: now,
          updatedAt: now,
        });

        tx.set(doc(db, 'participantKeys', newKeyId), {
          number,
          nameNormalized,
          department,
          createdAt: now,
        });

        takenSet.add(number);
        tx.set(metaRef, {
          taken: Array.from(takenSet).sort((a, b) => a - b),
          updatedAt: now,
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'participants');
  }
}

export async function adminDeleteParticipant(
  target: ParticipantRecord,
  allParticipants: ParticipantRecord[],
): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'participants', String(target.number)));
  if (target.keyId) {
    batch.delete(doc(db, 'participantKeys', target.keyId));
  }
  const remaining = allParticipants
    .filter((p) => p.number !== target.number)
    .map((p) => p.number)
    .sort((a, b) => a - b);

  batch.set(doc(db, 'meta', 'registration'), {
    taken: remaining,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `participants/${target.number}`);
  }
}

export async function adminMergeParticipants(
  keepNumber: number,
  removeList: ParticipantRecord[],
  allParticipants: ParticipantRecord[],
  allVotes: VoteRecord[],
): Promise<void> {
  const removeNumbers = new Set(removeList.map((p) => p.number));
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  for (const p of removeList) {
    ops.push((b) => b.delete(doc(db, 'participants', String(p.number))));
    if (p.keyId) {
      ops.push((b) => b.delete(doc(db, 'participantKeys', p.keyId)));
    }
  }

  const remainingNumbers = allParticipants
    .filter((p) => !removeNumbers.has(p.number))
    .map((p) => p.number)
    .sort((a, b) => a - b);

  ops.push((b) =>
    b.set(doc(db, 'meta', 'registration'), {
      taken: remainingNumbers,
      updatedAt: serverTimestamp(),
    }),
  );

  for (const v of allVotes) {
    if (removeNumbers.has(v.targetNumber)) {
      ops.push((b) =>
        b.update(doc(db, 'votes', v.id), {
          targetNumber: keepNumber,
        }),
      );
    }
  }

  try {
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const fn of ops.slice(i, i + 400)) {
        fn(batch);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'participants');
  }
}

export async function adminDeleteAllVotes(voteIds: string[]): Promise<void> {
  try {
    for (let i = 0; i < voteIds.length; i += 400) {
      const batch = writeBatch(db);
      for (const id of voteIds.slice(i, i + 400)) {
        batch.delete(doc(db, 'votes', id));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'votes');
  }
}

const TEST_FIRST_NAMES = [
  'Laura', 'Javi', 'Marta', 'Pablo', 'Elena', 'Andrés', 'Nuria', 'Sergio',
  'Carla', 'Rocío', 'Iván', 'Lucía', 'Irene', 'Diego', 'Alba', 'Manuel',
  'Sofía', 'Hugo', 'Paula', 'Marcos', 'Carmen', 'Álvaro', 'Claudia', 'Raúl',
  'Daniela', 'Adrián', 'Sara', 'Mateo', 'Noa', 'David', 'Valeria', 'Óscar',
  'Inés', 'Rubén', 'Beatriz', 'Álex', 'Patricia', 'Jorge', 'Natalia', 'Miguel',
];

const TEST_LAST_NAMES = [
  'Martín', 'Ortega', 'Ruiz', 'Sanz', 'Gil', 'Molina', 'Vidal', 'López',
  'Peña', 'Navarro', 'Castro', 'Ferrer', 'Prieto', 'Romero', 'Herrero', 'Gómez',
  'Díaz', 'Torres', 'Vega', 'Ramos', 'Soto', 'Blanco', 'Méndez', 'Flores',
  'Cruz', 'Morales', 'Cortés', 'Iglesias', 'Cabrera', 'Núñez',
];

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export async function adminSeedTestData(
  existingParticipants: ParticipantRecord[],
): Promise<{ addedParticipants: number; addedVotes: number }> {
  const usedNumbers = new Set(existingParticipants.map((p) => p.number));
  const usedKeys = new Set(existingParticipants.map((p) => p.keyId));

  const freeNumbers: number[] = [];
  for (let i = 1; i <= 300 && freeNumbers.length < 50; i++) {
    if (!usedNumbers.has(i)) {
      freeNumbers.push(i);
    }
  }

  if (freeNumbers.length < 50) {
    throw new Error('No hay 50 números libres disponibles entre 1 y 300.');
  }

  const now = serverTimestamp();
  const createdParticipants: Array<{
    number: number;
    name: string;
    nameNormalized: string;
    searchPrefixes: string[];
    department: Department;
    keyId: string;
  }> = [];

  let attempts = 0;
  for (const num of freeNumbers) {
    let assigned = false;
    while (!assigned && attempts < 1000) {
      attempts++;
      const name = `${pickRandom(TEST_FIRST_NAMES)} ${pickRandom(TEST_LAST_NAMES)}`;
      const dept = pickRandom(DEPARTMENTS);
      const keyId = makeParticipantKeyId(name, dept);
      if (usedKeys.has(keyId)) continue;
      usedKeys.add(keyId);
      usedNumbers.add(num);
      createdParticipants.push({
        number: num,
        name,
        nameNormalized: normalizeText(name),
        searchPrefixes: buildSearchPrefixes(name),
        department: dept,
        keyId,
      });
      assigned = true;
    }
    if (!assigned) {
      throw new Error('No se pudieron generar 50 nombres únicos.');
    }
  }

  const batch1 = writeBatch(db);
  for (const p of createdParticipants) {
    batch1.set(doc(db, 'participants', String(p.number)), {
      number: p.number,
      name: p.name,
      nameNormalized: p.nameNormalized,
      searchPrefixes: p.searchPrefixes,
      department: p.department,
      keyId: p.keyId,
      createdAt: now,
      updatedAt: now,
    });
    batch1.set(doc(db, 'participantKeys', p.keyId), {
      number: p.number,
      nameNormalized: p.nameNormalized,
      department: p.department,
      createdAt: now,
    });
  }

  batch1.set(doc(db, 'meta', 'registration'), {
    taken: Array.from(usedNumbers).sort((a, b) => a - b),
    updatedAt: now,
  });

  // Build weighted pools from the 50 new participants (+ 1-2 unregistered numbers if free)
  const poolNums = createdParticipants.map((p) => p.number);
  const shuffledForJersey = [...poolNums].sort(() => Math.random() - 0.5);
  const shuffledForComp = [...poolNums].sort(() => Math.random() - 0.5);

  const unregisteredCandidates = [213, 150, 277].filter((n) => !usedNumbers.has(n));

  function buildWeightedTargets(topList: number[]): number[] {
    const favorites = topList.slice(0, 10);
    const others = topList.slice(10, 22);
    const targets: number[] = [];
    for (let i = 0; i < 50; i++) {
      if (i < 3 && unregisteredCandidates.length > 0 && Math.random() < 0.7) {
        targets.push(unregisteredCandidates[0]);
      } else if (i < 34) {
        // Skew towards top favorites so the live ranking animates excitingly
        const idx = Math.floor(Math.pow(Math.random(), 1.65) * favorites.length);
        targets.push(favorites[Math.min(idx, favorites.length - 1)]);
      } else {
        targets.push(pickRandom(others.length ? others : favorites));
      }
    }
    return targets.sort(() => Math.random() - 0.5);
  }

  const jerseyTargets = buildWeightedTargets(shuffledForJersey);
  const compTargets = buildWeightedTargets(shuffledForComp);

  const batch2 = writeBatch(db);
  for (let i = 0; i < 50; i++) {
    const deviceId = crypto.randomUUID();
    batch2.set(doc(db, 'votes', `${deviceId}_jersey`), {
      deviceId,
      category: 'jersey',
      targetNumber: jerseyTargets[i],
      createdAt: now,
    });
    batch2.set(doc(db, 'votes', `${deviceId}_comp`), {
      deviceId,
      category: 'comp',
      targetNumber: compTargets[i],
      createdAt: now,
    });
  }

  try {
    await batch1.commit();
    await batch2.commit();
    return { addedParticipants: createdParticipants.length, addedVotes: 100 };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'participants/votes');
  }
}

export async function adminResetAllData(
  participants: ParticipantRecord[],
  votes: VoteRecord[],
): Promise<void> {
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  for (const p of participants) {
    ops.push((b) => b.delete(doc(db, 'participants', String(p.number))));
    if (p.keyId) {
      ops.push((b) => b.delete(doc(db, 'participantKeys', p.keyId)));
    }
  }
  for (const v of votes) {
    ops.push((b) => b.delete(doc(db, 'votes', v.id)));
  }

  ops.push((b) =>
    b.set(doc(db, 'meta', 'registration'), {
      taken: [],
      updatedAt: serverTimestamp(),
    }),
  );

  try {
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const fn of ops.slice(i, i + 400)) {
        fn(batch);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'participants/votes');
  }
}
