import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AdminGate } from '../components/AdminGate';
import { KnitBanner } from '../components/KnitBanner';
import { pushAdminRecuentoSnapshot } from '../lib/adminAuth';
import {
  adminDeleteAllVotes,
  adminDeleteParticipant,
  adminMergeParticipants,
  adminResetAllData,
  adminSaveParticipant,
  adminSeedTestData,
  adminUpdateSettings,
  buildResultsSummaryData,
  saveResultsSummary,
  subscribeAdminDashboard,
} from '../lib/contestService';
import {
  CATEGORIES,
  DEPARTMENTS,
  type ContestSettings,
  type Department,
  type ParticipantRecord,
  type VoteRecord,
  normalizeText,
} from '../shared/contest';

interface AdminPageProps {
  settings: ContestSettings;
  navigate: (to: string) => void;
}

type PanelMode = null | 'add' | 'assign' | 'edit' | 'merge';

export function AdminPage({ settings, navigate }: AdminPageProps) {
  return (
    <AdminGate
      title="Panel admin"
      onNavigateHome={() => navigate('/')}
    >
      {({ logout }) => (
        <AdminDashboard settings={settings} navigate={navigate} onLogout={logout} />
      )}
    </AdminGate>
  );
}

interface AdminDashboardProps {
  settings: ContestSettings;
  navigate: (to: string) => void;
  onLogout: () => Promise<void>;
}

function AdminDashboard({ settings, navigate, onLogout }: AdminDashboardProps) {
  const [participants, setParticipants] = useState<ParticipantRecord[]>([]);
  const [votes, setVotes] = useState<VoteRecord[]>([]);
  const [dashboardLoaded, setDashboardLoaded] = useState(false);
  const [adminTab, setAdminTab] = useState<'gestion' | 'csv'>('gestion');
  const [csvDelimiter, setCsvDelimiter] = useState<';' | ','>(';');
  const [searchQ, setSearchQ] = useState('');
  const [selectedNums, setSelectedNums] = useState<number[]>([]);
  const [panel, setPanel] = useState<PanelMode>(null);
  const [form, setForm] = useState<{
    num: string;
    name: string;
    dept: Department | '';
    editing: number | null;
  }>({
    num: '',
    name: '',
    dept: '',
    editing: null,
  });
  const [formErr, setFormErr] = useState('');
  const [savingForm, setSavingForm] = useState(false);

  const [keepNum, setKeepNum] = useState<number | null>(null);
  const [merging, setMerging] = useState(false);

  const [confirmDelNum, setConfirmDelNum] = useState<number | null>(null);
  const [confirmClearVotes, setConfirmClearVotes] = useState(false);
  const [clearingVotes, setClearingVotes] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [resettingAll, setResettingAll] = useState(false);
  const [resettingDevices, setResettingDevices] = useState(false);
  const [seedingTest, setSeedingTest] = useState(false);
  const [toast, setToast] = useState('');
  const [savingPhase, setSavingPhase] = useState(false);

  useEffect(() => {
    const unsub = subscribeAdminDashboard(
      (nextParticipants, nextVotes) => {
        setParticipants(nextParticipants);
        setVotes(nextVotes);
        setDashboardLoaded(true);
      },
      (err) => {
        console.error(err);
        setToast('Error cargando datos en tiempo real.');
      },
    );
    return unsub;
  }, []);

  useEffect(() => {
    if (!dashboardLoaded) return;
    const summary = buildResultsSummaryData(participants, votes);
    pushAdminRecuentoSnapshot({
      jerseySeq: summary.jerseySeq,
      compSeq: summary.compSeq,
      participants: summary.participants,
      resultsRevealed: settings.resultsRevealed,
      resultsPublic: settings.resultsPublic,
    }).catch(() => {});

    if (settings.resultsRevealed || settings.resultsPublic) {
      saveResultsSummary(participants, votes).catch(() => {});
    }
  }, [
    dashboardLoaded,
    participants,
    votes,
    settings.resultsRevealed,
    settings.resultsPublic,
  ]);

  const stats = useMemo(() => {
    const jerseyVotes = votes.filter((v) => v.category === 'jersey');
    const compVotes = votes.filter((v) => v.category === 'comp');
    const jerseyCandidates = new Set(jerseyVotes.map((v) => v.targetNumber)).size;
    const compCandidates = new Set(compVotes.map((v) => v.targetNumber)).size;
    const devices = new Set(votes.map((v) => v.deviceId)).size;

    return [
      { label: 'Inscritos', value: String(participants.length), sub: 'de ~200 personas' },
      {
        label: 'Votos mejor ugly sweater',
        value: String(jerseyVotes.length),
        sub: `${jerseyCandidates} candidatos con votos`,
      },
      {
        label: 'Votos mejor complemento',
        value: String(compVotes.length),
        sub: `${compCandidates} candidatos con votos`,
      },
      {
        label: 'Dispositivos que han votado',
        value: String(devices),
        sub: 'máx. 1 voto por dispositivo',
      },
    ];
  }, [participants, votes]);

  const freeVotedNumbers = useMemo(() => {
    const registeredSet = new Set(participants.map((p) => p.number));
    const counts = new Map<number, number>();
    for (const v of votes) {
      if (!registeredSet.has(v.targetNumber)) {
        counts.set(v.targetNumber, (counts.get(v.targetNumber) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .map(([num, count]) => ({ num, votes: count }));
  }, [participants, votes]);

  const deptBars = useMemo(() => {
    const counts: Record<Department, number> = {
      Transporte: 0,
      'Control de Stock': 0,
      Tech: 0,
      Aduanas: 0,
    };
    for (const p of participants) {
      counts[p.department] = (counts[p.department] || 0) + 1;
    }
    const maxCount = Math.max(1, ...Object.values(counts));
    return DEPARTMENTS.map((name) => ({
      name,
      n: counts[name],
      pct: Math.round((counts[name] / maxCount) * 100),
    }));
  }, [participants]);

  const filteredParticipants = useMemo(() => {
    const q = normalizeText(searchQ);
    if (!q) return participants;
    return participants.filter(
      (p) => p.nameNormalized.includes(q) || String(p.number).startsWith(q),
    );
  }, [participants, searchQ]);

  const selectedRows = useMemo(
    () => participants.filter((p) => selectedNums.includes(p.number)),
    [participants, selectedNums],
  );

  const effectiveKeepNum =
    keepNum !== null && selectedRows.some((r) => r.number === keepNum)
      ? keepNum
      : selectedRows[0]?.number ?? null;

  function nextFreeNumber(): string {
    const used = new Set([
      ...participants.map((p) => p.number),
      ...freeVotedNumbers.map((f) => f.num),
    ]);
    for (let i = 1; i <= 300; i++) {
      if (!used.has(i)) return String(i);
    }
    return '';
  }

  type PhaseKey = 'registrationOpen' | 'votingOpen' | 'resultsRevealed' | 'resultsPublic';

  async function togglePhase(key: PhaseKey) {
    if (savingPhase) return;
    setSavingPhase(true);
    try {
      let next: ContestSettings;
      if (key === 'resultsRevealed') {
        if (!settings.resultsRevealed) {
          next = {
            ...settings,
            resultsRevealed: true,
            votingOpen: false,
          };
        } else {
          next = {
            ...settings,
            resultsRevealed: false,
            resultsPublic: false,
          };
        }
      } else if (key === 'resultsPublic') {
        if (!settings.resultsPublic) {
          next = {
            ...settings,
            resultsRevealed: true,
            resultsPublic: true,
            votingOpen: false,
          };
        } else {
          next = {
            ...settings,
            resultsPublic: false,
          };
        }
      } else {
        next = {
          ...settings,
          [key]: !settings[key],
        };
      }

      if (next.resultsRevealed || next.resultsPublic) {
        const summary = await saveResultsSummary(participants, votes);
        await pushAdminRecuentoSnapshot({
          jerseySeq: summary.jerseySeq,
          compSeq: summary.compSeq,
          participants: summary.participants,
          resultsRevealed: next.resultsRevealed,
          resultsPublic: next.resultsPublic,
        });
      }

      await adminUpdateSettings(next);
    } catch {
      setToast('No se pudo actualizar la fase en Firestore.');
    } finally {
      setSavingPhase(false);
    }
  }

  async function handleSaveForm(e: FormEvent) {
    e.preventDefault();
    setFormErr('');
    const numStr = form.num.trim();
    const n = Number(numStr);
    if (!/^\d+$/.test(numStr) || n < 0 || n > 300) {
      setFormErr('El número tiene que estar entre 0 y 300.');
      return;
    }
    if (form.name.trim().length < 3 || !form.dept) {
      setFormErr('Falta el nombre o el departamento.');
      return;
    }

    setSavingForm(true);
    try {
      const wasFree = freeVotedNumbers.some((x) => x.num === n);
      await adminSaveParticipant({
        number: n,
        name: form.name,
        department: form.dept,
        editingNumber: form.editing,
        existingParticipants: participants,
      });
      const prefix = wasFree
        ? 'Nombre añadido al #'
        : form.editing !== null
          ? 'Guardados los cambios de #'
          : 'Inscripción creada: #';
      setPanel(null);
      setToast(`${prefix}${n} · ${form.name.trim()}`);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setSavingForm(false);
    }
  }

  async function handleDelete(target: ParticipantRecord) {
    try {
      await adminDeleteParticipant(target, participants);
      setSelectedNums((prev) => prev.filter((x) => x !== target.number));
      setConfirmDelNum(null);
      setToast(`Borrada la inscripción #${target.number} · ${target.name}`);
    } catch {
      setToast('No se pudo borrar la inscripción.');
    }
  }

  async function handleMerge() {
    if (effectiveKeepNum === null || selectedRows.length < 2) return;
    const removeList = selectedRows.filter((p) => p.number !== effectiveKeepNum);
    setMerging(true);
    try {
      await adminMergeParticipants(effectiveKeepNum, removeList, participants, votes);
      const gone = removeList.map((p) => `#${p.number}`).join(', ');
      setSelectedNums([]);
      setPanel(null);
      setToast(`Unificado en #${effectiveKeepNum}. ${gone} eliminado y sus votos traspasados.`);
    } catch {
      setToast('Error al unificar inscripciones.');
    } finally {
      setMerging(false);
    }
  }

  async function handleClearVotes() {
    setClearingVotes(true);
    try {
      await adminDeleteAllVotes(votes.map((v) => v.id));
      await adminUpdateSettings({
        ...settings,
        voteEpoch: (settings.voteEpoch || 1) + 1,
      });
      setConfirmClearVotes(false);
      setToast('Votos borrados y dispositivos desbloqueados.');
    } catch {
      setToast('No se pudieron borrar todos los votos.');
    } finally {
      setClearingVotes(false);
    }
  }

  async function handleResetDevices() {
    if (resettingDevices) return;
    setResettingDevices(true);
    try {
      await adminUpdateSettings({
        ...settings,
        voteEpoch: (settings.voteEpoch || 1) + 1,
      });
      setToast('Dispositivos reseteados: ya se puede volver a votar.');
    } catch {
      setToast('No se pudo resetear el bloqueo de dispositivos.');
    } finally {
      setResettingDevices(false);
    }
  }

  async function handleSeedTest() {
    if (seedingTest) return;
    setSeedingTest(true);
    try {
      const res = await adminSeedTestData(participants);
      setToast(
        `Prueba generada: +${res.addedParticipants} participantes aleatorios y +${res.addedVotes} votos (50 por categoría).`,
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'No se pudieron generar los datos de prueba.');
    } finally {
      setSeedingTest(false);
    }
  }

  async function handleResetAll() {
    if (resettingAll) return;
    setResettingAll(true);
    try {
      await adminResetAllData(participants, votes);
      await adminUpdateSettings({
        ...settings,
        voteEpoch: (settings.voteEpoch || 1) + 1,
      });
      setSelectedNums([]);
      setConfirmResetAll(false);
      setToast('Concurso reiniciado: participantes, votos y dispositivos reseteados.');
    } catch {
      setToast('No se pudieron borrar todos los datos.');
    } finally {
      setResettingAll(false);
    }
  }

  const phases: Array<{
    key: PhaseKey;
    step: string;
    title: string;
    desc: string;
    onTxt: string;
    offTxt: string;
  }> = [
    {
      key: 'registrationOpen',
      step: 'Paso 1',
      title: 'Inscripción',
      desc: 'Permite apuntarse y obtener número.',
      onTxt: 'Abierta',
      offTxt: 'Cerrada',
    },
    {
      key: 'votingOpen',
      step: 'Paso 2',
      title: 'Votación',
      desc: 'Acepta votos (máx. 1 por dispositivo).',
      onTxt: 'Abierta',
      offTxt: 'Cerrada',
    },
    {
      key: 'resultsRevealed',
      step: 'Paso 3',
      title: 'Desvelar resultados',
      desc: 'Cierra la votación y activa el recuento.',
      onTxt: 'Desvelados',
      offTxt: 'Ocultos',
    },
    {
      key: 'resultsPublic',
      step: 'Paso 4',
      title: 'Recuento público',
      desc: 'Desbloquea el recuento para todos sin contraseña.',
      onTxt: 'Público',
      offTxt: 'Solo admin',
    },
  ];

  const panelTitle =
    panel === 'add'
      ? 'Nueva inscripción'
      : panel === 'assign'
        ? `Añadir nombre al número ${form.num}`
        : `Editar inscripción #${form.editing}`;

  const participantByNumber = useMemo(() => {
    const map = new Map<number, ParticipantRecord>();
    for (const p of participants) {
      map.set(p.number, p);
    }
    return map;
  }, [participants]);

  const csvSummaryStats = useMemo(() => {
    const jerseyVotes = votes.filter((v) => v.category === 'jersey').length;
    const compVotes = votes.filter((v) => v.category === 'comp').length;
    const devices = new Set(votes.map((v) => v.deviceId)).size;
    return {
      totalVotes: votes.length,
      jerseyVotes,
      compVotes,
      devices,
    };
  }, [votes]);

  function escapeCsvCell(value: string | number, sep: string): string {
    const str = String(value ?? '');
    if (
      str.includes('"') ||
      str.includes(sep) ||
      str.includes('\n') ||
      str.includes('\r')
    ) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function downloadCsvFile(
    filename: string,
    rows: Array<Array<string | number>>,
    sep: string,
  ) {
    const csvBody = rows
      .map((row) => row.map((cell) => escapeCsvCell(cell, sep)).join(sep))
      .join('\r\n');
    const blob = new Blob(['\uFEFF' + csvBody], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleDownloadSummaryCsv() {
    if (votes.length === 0) return;

    const rows: Array<Array<string | number>> = [
      ['Categoría', 'Puesto', 'Número', 'Nombre', 'Departamento', 'Votos'],
    ];

    const sortedVotes = [...votes].sort(
      (a, b) => a.createdAtMs - b.createdAtMs || a.id.localeCompare(b.id),
    );

    for (const cat of CATEGORIES) {
      const counts = new Map<number, number>();
      const reachedAt = new Map<number, number>();

      sortedVotes
        .filter((v) => v.category === cat.key)
        .forEach((v, idx) => {
          counts.set(v.targetNumber, (counts.get(v.targetNumber) || 0) + 1);
          reachedAt.set(v.targetNumber, idx);
        });

      const ranked = Array.from(counts.entries()).sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1];
        return (reachedAt.get(a[0]) ?? 0) - (reachedAt.get(b[0]) ?? 0);
      });

      ranked.forEach(([num, count], idx) => {
        const p = participantByNumber.get(num);
        rows.push([
          cat.shortTitle,
          idx + 1,
          num,
          p?.name ?? 'Sin inscribir',
          p?.department ?? 'Sin departamento',
          count,
        ]);
      });
    }

    const today = new Date().toISOString().slice(0, 10);
    downloadCsvFile(`ugly-sweater-resultados-${today}.csv`, rows, csvDelimiter);
    setToast('CSV de resultados por categoría descargado.');
  }

  function handleDownloadDetailCsv() {
    if (votes.length === 0) return;

    const categoryLabelByKey = new Map(
      CATEGORIES.map((c) => [c.key, c.shortTitle]),
    );

    const rows: Array<Array<string | number>> = [
      [
        'Orden',
        'Categoría',
        'Número votado',
        'Nombre',
        'Departamento',
        'Fecha',
        'Hora',
        'ID dispositivo',
      ],
    ];

    const sortedVotes = [...votes].sort(
      (a, b) =>
        a.createdAtMs - b.createdAtMs ||
        a.category.localeCompare(b.category) ||
        a.id.localeCompare(b.id),
    );

    sortedVotes.forEach((v, idx) => {
      const p = participantByNumber.get(v.targetNumber);
      const dt = new Date(v.createdAtMs || Date.now());
      const dateStr = dt.toLocaleDateString('es-ES');
      const timeStr = dt.toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      rows.push([
        idx + 1,
        categoryLabelByKey.get(v.category) ?? v.category,
        v.targetNumber,
        p?.name ?? 'Sin inscribir',
        p?.department ?? 'Sin departamento',
        dateStr,
        timeStr,
        v.deviceId,
      ]);
    });

    const today = new Date().toISOString().slice(0, 10);
    downloadCsvFile(`ugly-sweater-votos-detalle-${today}.csv`, rows, csvDelimiter);
    setToast('CSV con el registro completo de votos descargado.');
  }

  return (
    <div className="min-h-screen bg-[#124432] text-[#F6ECDC] flex flex-col">
      <KnitBanner dark />
      <div className="w-full max-w-[1200px] mx-auto px-6 pt-7 pb-12 flex flex-col gap-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <span className="font-subtitle text-[13px] tracking-[0.08em] uppercase text-[#E9B43A]">
              Mejor ugly sweater y mejor complemento
            </span>
            <h1 className="font-display text-[38px] leading-none text-[#F6ECDC] m-0">
              PANEL ADMIN
            </h1>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="h-10 px-4 rounded-none border border-[#F6ECDC]/35 bg-transparent text-[#F6ECDC] font-medium text-[14px] cursor-pointer hover:bg-[#F6ECDC]/10 transition-colors"
            >
              Portada
            </button>
            <button
              type="button"
              onClick={() => navigate('/recuento')}
              className="h-10 px-4 rounded-none border-0 bg-[#FFFDF8] text-[#124432] font-semibold text-[14px] cursor-pointer hover:bg-[#F6ECDC] transition-colors"
            >
              Recuento
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="h-10 px-4 rounded-none border border-[#F6ECDC]/35 bg-transparent text-[#F6ECDC] font-medium text-[14px] cursor-pointer hover:bg-[#F6ECDC]/10 transition-colors"
            >
              Cerrar sesión
            </button>
          </div>
        </header>

        <div
          role="tablist"
          aria-label="Secciones de administración"
          className="bg-[#0D3526] border border-[#F6ECDC]/15 p-1 rounded-none inline-flex self-start gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'gestion'}
            onClick={() => setAdminTab('gestion')}
            className={`h-9 px-4 rounded-none border-0 text-[13.5px] font-semibold cursor-pointer transition-colors ${
              adminTab === 'gestion'
                ? 'bg-[#FFFDF8] text-[#124432]'
                : 'bg-transparent text-[#F6ECDC]/80 hover:text-[#F6ECDC]'
            }`}
          >
            Gestión e inscritos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'csv'}
            onClick={() => setAdminTab('csv')}
            className={`h-9 px-4 rounded-none border-0 text-[13.5px] font-semibold cursor-pointer transition-colors ${
              adminTab === 'csv'
                ? 'bg-[#FFFDF8] text-[#124432]'
                : 'bg-transparent text-[#F6ECDC]/80 hover:text-[#F6ECDC]'
            }`}
          >
            Exportar CSV
          </button>
        </div>

        {toast && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 bg-[#FFFDF8] border border-[#E9B43A] rounded-none px-4 py-3 text-[14px] font-semibold text-[#124432]"
          >
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast('')}
              aria-label="Cerrar aviso"
              className="w-8 h-8 border-0 bg-transparent cursor-pointer flex items-center justify-center hover:bg-[#124432]/5"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M6 6l12 12M18 6L6 18"
                  stroke="#124432"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        )}

        {adminTab === 'csv' ? (
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-[#0D3526] text-[#F6ECDC] border border-[#F6ECDC]/15 rounded-none px-5 py-[18px] flex flex-col gap-1">
                <span className="text-[13.5px] text-[#F6ECDC]/75">
                  Votos mejor ugly sweater
                </span>
                <span className="font-display-num text-[38px] leading-[1.05]">
                  {csvSummaryStats.jerseyVotes}
                </span>
              </div>
              <div className="bg-[#0D3526] text-[#F6ECDC] border border-[#F6ECDC]/15 rounded-none px-5 py-[18px] flex flex-col gap-1">
                <span className="text-[13.5px] text-[#F6ECDC]/75">
                  Votos mejor complemento
                </span>
                <span className="font-display-num text-[38px] leading-[1.05]">
                  {csvSummaryStats.compVotes}
                </span>
              </div>
              <div className="bg-[#0D3526] text-[#F6ECDC] border border-[#F6ECDC]/15 rounded-none px-5 py-[18px] flex flex-col gap-1">
                <span className="text-[13.5px] text-[#F6ECDC]/75">
                  Total de votos / dispositivos
                </span>
                <span className="font-display-num text-[38px] leading-[1.05]">
                  {csvSummaryStats.totalVotes}{' '}
                  <span className="text-[16px] font-sans font-normal text-[#F6ECDC]/65">
                    ({csvSummaryStats.devices} disp.)
                  </span>
                </span>
              </div>
            </div>

            <section className="bg-[#FFFDF8] text-[#1B1B1B] rounded-none p-6 flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E3DCCB] pb-4">
                <div className="flex flex-col gap-1">
                  <h2 className="m-0 text-[20px] font-bold">
                    Descargar votaciones en CSV
                  </h2>
                  <p className="m-0 text-[14px] text-[#5B6159]">
                    Incluye las dos categorías ({CATEGORIES[0].shortTitle} y{' '}
                    {CATEGORIES[1].shortTitle}) con acentos compatibles con Excel.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-[#5B6159]">
                    Separador:
                  </span>
                  <div className="inline-flex border border-[#124432]/25 rounded-none p-0.5 bg-[#F6ECDC]">
                    <button
                      type="button"
                      onClick={() => setCsvDelimiter(';')}
                      className={`h-8 px-3 rounded-none border-0 text-[12.5px] font-semibold cursor-pointer transition-colors ${
                        csvDelimiter === ';'
                          ? 'bg-[#124432] text-[#FFFDF8]'
                          : 'bg-transparent text-[#1B1B1B]'
                      }`}
                    >
                      Punto y coma (Excel)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCsvDelimiter(',')}
                      className={`h-8 px-3 rounded-none border-0 text-[12.5px] font-semibold cursor-pointer transition-colors ${
                        csvDelimiter === ','
                          ? 'bg-[#124432] text-[#FFFDF8]'
                          : 'bg-transparent text-[#1B1B1B]'
                      }`}
                    >
                      Coma (Estándar)
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-[#E3DCCB] bg-white rounded-none p-5 flex flex-col justify-between gap-4">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#124432]">
                      Clasificación por categoría
                    </span>
                    <h3 className="m-0 text-[18px] font-bold">
                      Resumen de resultados
                    </h3>
                    <p className="m-0 text-[13.5px] leading-[1.45] text-[#5B6159]">
                      Ranking completo de ambas categorías ordenado por número de
                      votos (con el mismo criterio de desempate cronológico que el
                      recuento). Columnas: Categoría, Puesto, Número, Nombre,
                      Departamento y Votos.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={csvSummaryStats.totalVotes === 0}
                    onClick={handleDownloadSummaryCsv}
                    className="h-11 px-4 rounded-none border-0 bg-[#124432] text-[#FFFDF8] font-semibold text-[14px] cursor-pointer hover:brightness-110 transition-colors disabled:opacity-45 disabled:cursor-not-allowed self-start"
                  >
                    Descargar resumen (.csv)
                  </button>
                </div>

                <div className="border border-[#E3DCCB] bg-white rounded-none p-5 flex flex-col justify-between gap-4">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#124432]">
                      Histórico completo
                    </span>
                    <h3 className="m-0 text-[18px] font-bold">
                      Registro voto a voto
                    </h3>
                    <p className="m-0 text-[13.5px] leading-[1.45] text-[#5B6159]">
                      Cada voto individual registrado en ambas categorías por
                      orden cronológico. Columnas: Orden, Categoría, Número
                      votado, Nombre, Departamento, Fecha, Hora e ID de
                      dispositivo.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={csvSummaryStats.totalVotes === 0}
                    onClick={handleDownloadDetailCsv}
                    className="h-11 px-4 rounded-none border border-[#124432] bg-transparent text-[#124432] font-semibold text-[14px] cursor-pointer hover:bg-[#124432]/5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed self-start"
                  >
                    Descargar detalle de votos (.csv)
                  </button>
                </div>
              </div>

              {csvSummaryStats.totalVotes === 0 && (
                <p className="m-0 text-[13.5px] text-[#5B6159]">
                  Todavía no hay votos registrados para exportar.
                </p>
              )}
            </section>
          </div>
        ) : (
          <>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {phases.map((p) => {
            const active = settings[p.key];
            return (
              <div
                key={p.key}
                className={`bg-[#FFFDF8] text-[#1B1B1B] border rounded-none p-5 flex flex-col gap-3 ${
                  active ? 'border-[#E9B43A]' : 'border-transparent'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[12.5px] font-semibold text-[#5B6159]">
                      {p.step}
                    </span>
                    <h2 className="m-0 text-[19px] font-bold">{p.title}</h2>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={active}
                    aria-label={p.title}
                    disabled={savingPhase}
                    onClick={() => togglePhase(p.key)}
                    className={`w-[48px] h-[28px] rounded-none border-0 p-[3px] flex cursor-pointer shrink-0 transition-colors ${
                      active ? 'bg-[#124432] justify-end' : 'bg-[#C4BEB0] justify-start'
                    }`}
                  >
                    <span className="w-[22px] h-[22px] rounded-none bg-white block" />
                  </button>
                </div>
                <span
                  className={`text-[14px] font-semibold ${
                    active ? 'text-[#124432]' : 'text-[#5B6159]'
                  }`}
                >
                  {active ? p.onTxt : p.offTxt}
                </span>
                <p className="m-0 text-[13.5px] leading-[1.45] text-[#5B6159]">
                  {p.desc}
                </p>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {stats.map((s) => (
            <div
              key={s.label}
              className="bg-[#0D3526] text-[#F6ECDC] border border-[#F6ECDC]/15 rounded-none px-5 py-[18px] flex flex-col gap-1"
            >
              <span className="text-[13.5px] text-[#F6ECDC]/75">{s.label}</span>
              <span className="font-display-num text-[42px] leading-[1.05]">
                {s.value}
              </span>
              <span className="text-[12.5px] text-[#F6ECDC]/65">{s.sub}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-col lg:flex-row gap-6 items-start">
          <section className="w-full lg:flex-[2] min-w-0 bg-[#FFFDF8] text-[#1B1B1B] rounded-none p-5 flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="m-0 text-[20px] font-bold">
                Inscritos{' '}
                <span className="text-[#5B6159] font-medium">
                  · {participants.length}
                </span>
              </h2>
              <div className="flex flex-wrap gap-2 items-center">
                <label htmlFor="buscar-admin" className="sr-only">
                  Buscar inscrito
                </label>
                <input
                  id="buscar-admin"
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Buscar nombre o número"
                  className="h-9 w-[210px] max-w-full border border-[#B9B3A3] rounded-none px-3 text-[14px] bg-white box-border"
                />
                <button
                  type="button"
                  disabled={selectedNums.length < 2}
                  onClick={() => {
                    setKeepNum(selectedRows[0]?.number ?? null);
                    setPanel('merge');
                  }}
                  className={`h-9 px-3.5 rounded-none border border-[#124432]/35 bg-transparent text-[#124432] font-semibold text-[13.5px] ${
                    selectedNums.length < 2
                      ? 'opacity-45 cursor-not-allowed'
                      : 'cursor-pointer hover:bg-[#124432]/5'
                  }`}
                >
                  Unificar ({selectedNums.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setForm({
                      num: nextFreeNumber(),
                      name: '',
                      dept: '',
                      editing: null,
                    });
                    setFormErr('');
                    setPanel('add');
                  }}
                  className="h-9 px-3.5 rounded-none border-0 bg-[#C62828] text-white font-semibold text-[13.5px] cursor-pointer hover:brightness-110 transition-colors"
                >
                  + Nueva inscripción
                </button>
              </div>
            </div>

            {(panel === 'add' || panel === 'assign' || panel === 'edit') && (
              <form
                onSubmit={handleSaveForm}
                className="bg-[#F6ECDC] border border-[#124432]/30 rounded-none p-4 flex flex-col gap-3"
              >
                <h3 className="m-0 text-[16px] font-bold">{panelTitle}</h3>
                <div className="flex flex-wrap gap-3 items-end">
                  <div className="flex flex-col gap-1.5 w-24">
                    <label htmlFor="f-num" className="text-[13px] font-semibold">
                      Número
                    </label>
                    <input
                      id="f-num"
                      type="text"
                      inputMode="numeric"
                      maxLength={3}
                      readOnly={panel === 'assign'}
                      value={form.num}
                      onChange={(e) => {
                        setForm((prev) => ({
                          ...prev,
                          num: e.target.value.replace(/\D/g, ''),
                        }));
                        setFormErr('');
                      }}
                      className={`h-10 border border-[#B9B3A3] rounded-none px-2.5 text-[15px] font-bold box-border w-full ${
                        panel === 'assign' ? 'bg-[#F0EADC]' : 'bg-white'
                      }`}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 flex-1 min-w-[200px]">
                    <label htmlFor="f-name" className="text-[13px] font-semibold">
                      Nombre y apellido
                    </label>
                    <input
                      id="f-name"
                      type="text"
                      maxLength={100}
                      value={form.name}
                      onChange={(e) => {
                        setForm((prev) => ({ ...prev, name: e.target.value }));
                        setFormErr('');
                      }}
                      className="h-10 border border-[#B9B3A3] rounded-none px-3 text-[15px] bg-white box-border"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 flex-1 min-w-[170px]">
                    <label htmlFor="f-dept" className="text-[13px] font-semibold">
                      Departamento
                    </label>
                    <select
                      id="f-dept"
                      value={form.dept}
                      onChange={(e) => {
                        setForm((prev) => ({
                          ...prev,
                          dept: e.target.value as Department | '',
                        }));
                        setFormErr('');
                      }}
                      className="h-10 border border-[#B9B3A3] rounded-none px-2.5 text-[15px] bg-white"
                    >
                      <option value="">Elige…</option>
                      {DEPARTMENTS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {formErr && (
                  <span role="alert" className="text-[14px] font-semibold text-[#C62828]">
                    {formErr}
                  </span>
                )}
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={savingForm}
                    className="h-10 px-4 rounded-none border-0 bg-[#124432] text-white font-semibold text-[13.5px] cursor-pointer hover:brightness-110"
                  >
                    {savingForm ? 'Guardando…' : 'Guardar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanel(null)}
                    className="h-10 px-4 rounded-none border border-[#124432]/25 bg-white font-medium text-[13.5px] cursor-pointer text-[#1B1B1B] hover:bg-black/5"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            {panel === 'merge' && selectedRows.length >= 2 && (
              <div className="bg-[#F6ECDC] border border-[#124432]/30 rounded-none p-4 flex flex-col gap-3">
                <h3 className="m-0 text-[16px] font-bold">Unificar inscripciones</h3>
                <p className="m-0 text-[14px] text-[#5B6159]">
                  Elige el número que se queda. Los demás se borran y sus votos pasan a él.
                </p>
                <fieldset className="border-0 m-0 p-0 flex flex-col gap-2">
                  <legend className="sr-only">Número que se queda</legend>
                  {selectedRows.map((m) => {
                    const checked = m.number === effectiveKeepNum;
                    return (
                      <label
                        key={m.number}
                        className={`flex items-center gap-3 bg-white border rounded-none px-3 py-2.5 cursor-pointer ${
                          checked ? 'border-[#124432]' : 'border-[#E3DCCB]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="keep"
                          checked={checked}
                          onChange={() => setKeepNum(m.number)}
                          className="w-[18px] h-[18px]"
                        />
                        <span className="inline-flex w-[32px] h-[32px] items-center justify-center bg-[#E9B43A] font-display-num font-extrabold">
                          {m.number}
                        </span>
                        <span className="font-semibold">{m.name}</span>
                        <span className="text-[#5B6159]">
                          {m.department} · {m.createdTimeLabel}
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={merging}
                    onClick={handleMerge}
                    className="h-10 px-4 rounded-none border-0 bg-[#124432] text-white font-semibold text-[13.5px] cursor-pointer hover:brightness-110"
                  >
                    {merging ? 'Unificando…' : 'Unificar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanel(null)}
                    className="h-10 px-4 rounded-none border border-[#124432]/25 bg-white font-medium text-[13.5px] cursor-pointer text-[#1B1B1B] hover:bg-black/5"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[14.5px] min-w-[600px]">
                <thead>
                  <tr className="text-left text-[#5B6159] text-[12.5px]">
                    <th className="py-2 pr-1.5 pl-2.5 border-b border-[#E3DCCB] w-7">
                      <span className="sr-only">Seleccionar</span>
                    </th>
                    <th className="py-2 px-2.5 border-b border-[#E3DCCB] font-semibold">
                      Nº
                    </th>
                    <th className="py-2 px-2.5 border-b border-[#E3DCCB] font-semibold">
                      Nombre
                    </th>
                    <th className="py-2 px-2.5 border-b border-[#E3DCCB] font-semibold">
                      Departamento
                    </th>
                    <th className="py-2 px-2.5 border-b border-[#E3DCCB] font-semibold">
                      Hora
                    </th>
                    <th className="py-2 px-2.5 border-b border-[#E3DCCB] font-semibold">
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredParticipants.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-8 text-center text-sm text-[#5B6159]"
                      >
                        {participants.length === 0
                          ? 'Todavía no hay personas inscritas.'
                          : 'No hay coincidencias con esa búsqueda.'}
                      </td>
                    </tr>
                  ) : (
                    filteredParticipants.map((p) => {
                      const isSel = selectedNums.includes(p.number);
                      const confirming = confirmDelNum === p.number;
                      return (
                        <tr
                          key={p.number}
                          className={isSel ? 'bg-[#FFF3CC]' : 'bg-transparent'}
                        >
                          <td className="py-2 pr-1.5 pl-2.5 border-b border-[#F0EADC]">
                            <input
                              type="checkbox"
                              checked={isSel}
                              onChange={() =>
                                setSelectedNums((prev) =>
                                  prev.includes(p.number)
                                    ? prev.filter((x) => x !== p.number)
                                    : [...prev, p.number],
                                )
                              }
                              aria-label={`Seleccionar ${p.name}`}
                              className="w-[17px] h-[17px]"
                            />
                          </td>
                          <td className="py-2 px-2.5 border-b border-[#F0EADC]">
                            <span className="inline-flex w-8 h-8 items-center justify-center bg-[#E9B43A] font-display-num font-extrabold">
                              {p.number}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 border-b border-[#F0EADC] font-semibold">
                            {p.name}
                          </td>
                          <td className="py-2 px-2.5 border-b border-[#F0EADC]">
                            {p.department}
                          </td>
                          <td className="py-2 px-2.5 border-b border-[#F0EADC] text-[#5B6159]">
                            {p.createdTimeLabel}
                          </td>
                          <td className="py-2 px-2.5 border-b border-[#F0EADC] text-right whitespace-nowrap">
                            {!confirming ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setForm({
                                      num: String(p.number),
                                      name: p.name,
                                      dept: p.department,
                                      editing: p.number,
                                    });
                                    setFormErr('');
                                    setPanel('edit');
                                  }}
                                  className="h-8 px-2.5 rounded-none border border-[#124432]/25 bg-transparent font-medium text-[12.5px] cursor-pointer text-[#1B1B1B] hover:bg-black/5"
                                >
                                  Editar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDelNum(p.number)}
                                  className="h-8 px-2.5 ml-1.5 rounded-none border border-[#C62828]/35 bg-transparent font-medium text-[12.5px] cursor-pointer text-[#C62828] hover:bg-[#C62828]/5"
                                >
                                  Borrar
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="text-[12.5px] font-semibold text-[#C62828] mr-1.5">
                                  ¿Borrar? Sus votos quedan como número libre
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(p)}
                                  className="h-8 px-2.5 rounded-none border-0 bg-[#C62828] text-white font-semibold text-[12.5px] cursor-pointer"
                                >
                                  Sí
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDelNum(null)}
                                  className="h-8 px-2.5 ml-1.5 rounded-none border border-[#124432]/25 bg-transparent font-medium text-[12.5px] cursor-pointer text-[#1B1B1B]"
                                >
                                  No
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <span className="text-[13px] text-[#5B6159]">
              Mostrando {filteredParticipants.length} de {participants.length} · los votos por persona no se ven hasta el recuento
            </span>
          </section>

          <aside className="w-full lg:flex-1 lg:min-w-[300px] flex flex-col gap-4">
            <section className="bg-[#FFFDF8] text-[#1B1B1B] rounded-none p-5 flex flex-col gap-3">
              <h2 className="m-0 text-[18px] font-bold">
                Números votados sin inscribir
              </h2>
              <p className="m-0 text-[13.5px] text-[#5B6159]">
                Gente con post-it que no se apuntó. Ponles nombre para que salgan bien en el recuento.
              </p>
              {freeVotedNumbers.length === 0 ? (
                <span className="text-[13.5px] text-[#124432] font-semibold">
                  Todos los números votados tienen nombre.
                </span>
              ) : (
                freeVotedNumbers.map((f) => (
                  <div
                    key={f.num}
                    className="flex items-center gap-3 border-t border-[#F0EADC] pt-2.5"
                  >
                    <span className="inline-flex min-w-[40px] h-9 px-1 items-center justify-center bg-[#E9B43A] font-display-num font-extrabold">
                      {f.num}
                    </span>
                    <span className="flex-1 text-[13.5px] text-[#5B6159]">
                      {f.votes} {f.votes === 1 ? 'voto' : 'votos'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setForm({
                          num: String(f.num),
                          name: '',
                          dept: '',
                          editing: null,
                        });
                        setFormErr('');
                        setPanel('assign');
                      }}
                      className="h-8 px-2.5 rounded-none border border-[#124432]/35 bg-transparent text-[#124432] font-semibold text-[12.5px] cursor-pointer hover:bg-[#124432]/5"
                    >
                      Añadir nombre
                    </button>
                  </div>
                ))
              )}
            </section>

            <section className="bg-[#FFFDF8] text-[#1B1B1B] rounded-none p-5 flex flex-col gap-3">
              <h2 className="m-0 text-[18px] font-bold">
                Inscritos por departamento
              </h2>
              {deptBars.map((d) => (
                <div key={d.name} className="flex flex-col gap-1">
                  <div className="flex justify-between text-[13.5px]">
                    <span>{d.name}</span>
                    <span className="font-bold font-display-num">{d.n}</span>
                  </div>
                  <div className="h-2 bg-[#F0EADC] rounded-none overflow-hidden">
                    <div
                      className="h-2 bg-[#124432] rounded-none transition-all duration-300"
                      style={{ width: `${d.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </section>

            <section className="bg-[#FFFDF8] text-[#1B1B1B] rounded-none p-5 flex flex-col gap-2.5">
              <h2 className="m-0 text-[18px] font-bold text-[#124432]">
                Modo prueba
              </h2>
              <p className="m-0 text-[13px] text-[#5B6159]">
                50 participantes aleatorios y 100 votos (50 por categoría).
              </p>
              <button
                type="button"
                disabled={seedingTest}
                onClick={handleSeedTest}
                className="h-10 rounded-none border-0 bg-[#124432] text-white font-semibold text-[13.5px] cursor-pointer hover:brightness-110 disabled:opacity-50"
              >
                {seedingTest ? 'Generando datos…' : 'Generar prueba (50 + 100)'}
              </button>
            </section>

            <section className="bg-[#FFFDF8] text-[#1B1B1B] border border-[#E3B3BB] rounded-none p-5 flex flex-col gap-2.5">
              <h2 className="m-0 text-[18px] font-bold text-[#C62828]">
                Zona de peligro
              </h2>
              {!confirmClearVotes ? (
                <button
                  type="button"
                  disabled={votes.length === 0}
                  onClick={() => {
                    setConfirmResetAll(false);
                    setConfirmClearVotes(true);
                  }}
                  className="h-10 rounded-none border border-[#C62828]/45 bg-transparent text-[#C62828] font-semibold text-[13.5px] cursor-pointer hover:bg-[#C62828]/5 disabled:opacity-45"
                >
                  Borrar todos los votos ({votes.length})
                </button>
              ) : (
                <div className="flex flex-col gap-2">
                  <span className="text-[13px] font-semibold text-[#C62828]">
                    ¿Seguro? Se borrarán los {votes.length} votos emitidos.
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={clearingVotes}
                      onClick={handleClearVotes}
                      className="flex-1 h-9 rounded-none border-0 bg-[#C62828] text-white font-semibold text-[13.5px] cursor-pointer"
                    >
                      {clearingVotes ? 'Borrando…' : 'Sí, borrar todo'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearVotes(false)}
                      className="flex-1 h-9 rounded-none border border-[#124432]/25 bg-white font-medium text-[13.5px] cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={resettingDevices}
                onClick={handleResetDevices}
                className="h-10 rounded-none border border-[#124432]/35 bg-transparent text-[#124432] font-semibold text-[13.5px] cursor-pointer hover:bg-[#124432]/5 disabled:opacity-45"
              >
                {resettingDevices
                  ? 'Reseteando dispositivos…'
                  : 'Resetear votos de dispositivos'}
              </button>

              {!confirmResetAll ? (
                <button
                  type="button"
                  disabled={participants.length === 0 && votes.length === 0}
                  onClick={() => {
                    setConfirmClearVotes(false);
                    setConfirmResetAll(true);
                  }}
                  className="h-10 mt-0.5 rounded-none border border-[#E3B3BB] bg-transparent text-[#C62828] font-medium text-[13px] cursor-pointer hover:bg-[#C62828]/5 disabled:opacity-45"
                >
                  Reiniciar concurso
                </button>
              ) : (
                <div className="flex flex-col gap-2 pt-2 border-t border-[#F0EADC]">
                  <span className="text-[13px] font-semibold text-[#C62828]">
                    ¿Borrar los {participants.length} participantes y {votes.length} votos?
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={resettingAll}
                      onClick={handleResetAll}
                      className="flex-1 h-9 rounded-none border-0 bg-[#C62828] text-white font-semibold text-[13.5px] cursor-pointer"
                    >
                      {resettingAll ? 'Reiniciando…' : 'Sí, reiniciar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetAll(false)}
                      className="flex-1 h-9 rounded-none border border-[#124432]/25 bg-white font-medium text-[13.5px] cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </section>
          </aside>
        </div>
          </>
        )}
      </div>
    </div>
  );
}
