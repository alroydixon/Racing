'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { DriverAvatar } from '@/components/DriverAvatar';
import { LiveBeamMonitor } from '@/components/LiveBeamMonitor';

const MARSHAL_PIN = '2026';

export default function RaceControlPage() {
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  const [entries, setEntries] = useState<any[]>([]);
  const [recentRuns, setRecentRuns] = useState<any[]>([]);
  const [podiumResults, setPodiumResults] = useState<any[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingEntries, setLoadingEntries] = useState(false);

  const [selectedEntryId, setSelectedEntryId] = useState('');
  const [timeSeconds, setTimeSeconds] = useState('');
  const [trapSpeed, setTrapSpeed] = useState('');
  const [reactionSeconds, setReactionSeconds] = useState('0.150');
  const [penaltySeconds, setPenaltySeconds] = useState('0');
  const [statusNote, setStatusNote] = useState('OK');
  const [saving, setSaving] = useState(false);
  const [lastBroadcastMsg, setLastBroadcastMsg] = useState<string | null>(null);

  useEffect(() => {
    if (sessionStorage.getItem('apex_marshal_unlocked') === 'true') {
      setUnlocked(true);
    }
  }, []);

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput === MARSHAL_PIN) {
      sessionStorage.setItem('apex_marshal_unlocked', 'true');
      setUnlocked(true);
      setPinError(false);
    } else {
      setPinError(true);
      setPinInput('');
    }
  };

  const fetchAll = async () => {
    setLoadingEntries(true);
    setLoadError(null);
    const [{ data: entryData, error: entryErr }, { data: runsData }, { data: podiumData }] =
      await Promise.all([
        supabase
          .from('race_entries')
          .select('*, racing_classes(name)')
          .order('permanent_number', { ascending: true }),
        supabase
          .from('race_runs')
          .select('*, race_entries(permanent_number, full_name)')
          .order('recorded_at', { ascending: false })
          .limit(8),
        supabase
          .from('live_class_podiums')
          .select('*')
          .order('final_time_ms', { ascending: true }),
      ]);

    if (entryErr) {
      setLoadError(entryErr.message);
    } else if (entryData) {
      setEntries(entryData);
      if (entryData.length > 0 && !entryData.some((d) => d.id === selectedEntryId)) {
        setSelectedEntryId(entryData[0].id);
      }
    }
    if (runsData) setRecentRuns(runsData);
    if (podiumData) setPodiumResults(podiumData);
    setLoadingEntries(false);
  };

  useEffect(() => {
    if (unlocked) fetchAll();
  }, [unlocked]);

  const updateTrackStatus = async (id: string, status: string) => {
    await supabase.from('race_entries').update({ track_status: status }).eq('id', id);
    fetchAll();
  };

  const logRunTime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntryId || !timeSeconds) return;
    setSaving(true);
    setLastBroadcastMsg(null);

    const totalMs = Math.round(parseFloat(timeSeconds) * 1000);
    const reactionMs = Math.round(parseFloat(reactionSeconds || '0') * 1000);
    const penaltyMs = Math.round(parseFloat(penaltySeconds || '0') * 1000);
    const isValid = statusNote === 'OK';

    const { error } = await supabase.from('race_runs').insert([
      {
        entry_id: selectedEntryId,
        total_time_ms: totalMs,
        reaction_time_ms: reactionMs,
        penalty_ms: penaltyMs,
        trap_speed_kmh: trapSpeed ? parseFloat(trapSpeed) : null,
        status_note: statusNote,
        is_valid: isValid,
      },
    ]);

    if (error) {
      alert('Error saving run: ' + error.message);
    } else {
      const driver = entries.find((d) => d.id === selectedEntryId);
      const finalSec = ((totalMs + penaltyMs) / 1000).toFixed(3);
      setLastBroadcastMsg(`#${driver?.permanent_number} ${driver?.full_name} — ${finalSec}s (${statusNote})`);
      await updateTrackStatus(selectedEntryId, 'finished');
      setTimeSeconds('');
      setTrapSpeed('');
      setPenaltySeconds('0');
      setStatusNote('OK');
    }
    setSaving(false);
  };

  const groupedByClass = podiumResults.reduce((acc: Record<string, any[]>, row) => {
    if (!acc[row.class_name]) acc[row.class_name] = [];
    acc[row.class_name].push(row);
    return acc;
  }, {});

  const exportToCsv = () => {
    const headers = [
      'Class',
      'Position',
      'Race Number',
      'Driver Name',
      'Vehicle',
      'Drivetrain',
      'Best Time (s)',
      'Reaction Time (s)',
      'Trap Speed (km/h)',
      'Trophy',
    ];

    const rows: string[][] = [];
    Object.entries(groupedByClass).forEach(([className, drivers]) => {
      drivers.forEach((d, idx) => {
        const trophy = idx === 0 ? '1st Place' : idx === 1 ? '2nd Place' : idx === 2 ? '3rd Place' : '';
        rows.push([
          `"${className}"`,
          String(idx + 1),
          String(d.permanent_number),
          `"${d.full_name}"`,
          `"${d.vehicle}"`,
          d.drivetrain || '',
          (d.final_time_ms / 1000).toFixed(3),
          ((d.reaction_time_ms || 0) / 1000).toFixed(3),
          d.trap_speed_kmh ? String(d.trap_speed_kmh) : '',
          trophy,
        ]);
      });
    });

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ZAP-Timing-Official-Trophy-Results.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const printTrophySheet = () => {
    window.print();
  };

  if (!unlocked) {
    return (
      <div className="max-w-sm mx-auto mt-16 bg-zinc-900 border border-zinc-800 rounded-2xl p-8 text-center space-y-5">
        <div className="w-12 h-12 rounded-full bg-red-600/20 text-red-500 flex items-center justify-center mx-auto font-black text-xl">
          PIN
        </div>
        <div>
          <h1 className="text-xl font-black uppercase">Race Control Locked</h1>
          <p className="text-xs text-zinc-400 mt-1">Enter 4-digit Marshal PIN to manage staging, timing & exports</p>
        </div>
        <form onSubmit={handlePinSubmit} className="space-y-4">
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            placeholder="••••"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            className="w-full text-center text-3xl tracking-[0.5em] font-mono bg-zinc-950 border border-zinc-700 rounded-xl py-3"
          />
          {pinError && <p className="text-xs text-red-400 font-semibold">Incorrect PIN. Try again.</p>}
          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 font-black uppercase tracking-wider transition"
          >
            Unlock Race Control
          </button>
        </form>
      </div>
    );
  }

  return (
    <>
      {/* Interactive Race Control Console (Hidden when printing Trophy PDF) */}
      <div className="no-print space-y-6">
        {/* Official Exports & Lock Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-zinc-900 border border-zinc-800 rounded-2xl px-5 py-3.5">
          <div>
            <h1 className="text-lg font-black uppercase">ZAP Race Control Console</h1>
            <p className="text-xs text-zinc-400">Official timing, staging dispatch, and end-of-day trophy exports</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={exportToCsv}
              disabled={podiumResults.length === 0}
              className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 border border-zinc-700 text-xs font-black uppercase tracking-wider transition"
            >
              Export CSV
            </button>
            <button
              onClick={printTrophySheet}
              disabled={podiumResults.length === 0}
              className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white text-xs font-black uppercase tracking-wider transition"
            >
              Print / Save Trophy PDF
            </button>
            <button
              onClick={() => {
                sessionStorage.removeItem('apex_marshal_unlocked');
                setUnlocked(false);
              }}
              className="px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-bold text-zinc-400 hover:text-white"
            >
              Lock
            </button>
          </div>
        </div>

        <LiveBeamMonitor allowControl={true} />

        <div className="grid lg:grid-cols-3 gap-8">
          <div className="space-y-6">
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-4">
              <h2 className="text-xl font-black uppercase text-red-500">Record Run Time</h2>

              {lastBroadcastMsg && (
                <div className="p-3 rounded-xl bg-emerald-950/80 border border-emerald-500/60 text-xs space-y-1">
                  <p className="font-bold text-emerald-400">Broadcasted Live: {lastBroadcastMsg}</p>
                  <Link href="/live" className="inline-block text-white underline font-semibold">
                    View on Live Results & Podiums →
                  </Link>
                </div>
              )}

              <form onSubmit={logRunTime} className="space-y-4">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Select Car / Driver</label>
                  <select
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm"
                    value={selectedEntryId}
                    onChange={(e) => setSelectedEntryId(e.target.value)}
                  >
                    {entries.length === 0 ? (
                      <option value="">No registered drivers found</option>
                    ) : (
                      entries.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          #{entry.permanent_number} — {entry.full_name} ({entry.car_make} {entry.car_model})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Elapsed Time (s) *</label>
                    <input
                      required
                      type="number"
                      step="0.001"
                      placeholder="11.482"
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-lg font-mono font-bold text-emerald-400"
                      value={timeSeconds}
                      onChange={(e) => setTimeSeconds(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Trap Speed (km/h)</label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="198.5"
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-lg font-mono font-bold"
                      value={trapSpeed}
                      onChange={(e) => setTrapSpeed(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Reaction (s)</label>
                    <input
                      type="number"
                      step="0.001"
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2 text-sm font-mono"
                      value={reactionSeconds}
                      onChange={(e) => setReactionSeconds(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Penalty (s)</label>
                    <input
                      type="number"
                      step="0.1"
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2 text-sm font-mono"
                      value={penaltySeconds}
                      onChange={(e) => setPenaltySeconds(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Run Status</label>
                    <select
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-2 text-xs font-bold"
                      value={statusNote}
                      onChange={(e) => setStatusNote(e.target.value)}
                    >
                      <option value="OK">VALID (OK)</option>
                      <option value="RED LIGHT">RED LIGHT</option>
                      <option value="DNF">DNF</option>
                    </select>
                  </div>
                </div>

                <button
                  disabled={saving || entries.length === 0}
                  type="submit"
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-black uppercase tracking-wider transition"
                >
                  {saving ? 'Broadcasting...' : 'Broadcast Official Time'}
                </button>
              </form>
            </div>

            {recentRuns.length > 0 && (
              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black uppercase tracking-wider text-zinc-400">
                    Recent Broadcasted Times
                  </h3>
                  <Link href="/live" className="text-xs font-bold text-red-400 hover:underline">
                    Open Live Podiums →
                  </Link>
                </div>
                <div className="divide-y divide-zinc-800 text-xs">
                  {recentRuns.map((run) => (
                    <div key={run.id} className="py-2 flex items-center justify-between">
                      <span>
                        <strong className="text-red-400">#{run.race_entries?.permanent_number}</strong>{' '}
                        {run.race_entries?.full_name}
                      </span>
                      <span className="font-mono font-bold text-emerald-400">
                        {(run.final_time_ms / 1000).toFixed(3)}s
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black uppercase">Driver Dispatch & Staging Control</h2>
              <button
                onClick={fetchAll}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold"
              >
                {loadingEntries ? 'Loading...' : 'Refresh List'}
              </button>
            </div>

            {loadError && (
              <div className="p-4 rounded-xl bg-red-950 border border-red-500 text-red-200 text-sm">
                Database error: {loadError}
              </div>
            )}

            <div className="space-y-3">
              {entries.map((driver) => (
                <div
                  key={driver.id}
                  className="flex flex-wrap items-center justify-between gap-4 bg-zinc-900 border border-zinc-800 rounded-xl p-4"
                >
                  <div className="flex items-center gap-3">
                    <DriverAvatar
                      src={driver.avatar_url}
                      name={driver.full_name}
                      className="w-11 h-11 rounded-full"
                      textSize="text-sm"
                    />
                    <div>
                      <p className="font-bold">
                        <span className="text-red-500 mr-2">#{driver.permanent_number}</span>
                        {driver.full_name}
                      </p>
                      <p className="text-xs text-zinc-400">
                        {driver.car_make} {driver.car_model} • {driver.drivetrain} •{' '}
                        <span className="text-zinc-200 font-semibold">{driver.racing_classes?.name}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    {(['paddock', 'staging', 'on_track'] as const).map((status) => (
                      <button
                        key={status}
                        onClick={() => updateTrackStatus(driver.id, status)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase transition ${
                          driver.track_status === status
                            ? 'bg-red-600 text-white'
                            : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                        }`}
                      >
                        {status.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Official Printable Trophy & Results Sheet (Only rendered when Print / Save Trophy PDF is clicked) */}
      <div id="trophy-print-sheet" className="hidden print:block space-y-8 text-black">
        <div className="border-b-2 border-black pb-4">
          <h1 className="text-3xl font-black uppercase">
            ZAP Timing Systems — Official Trophy & Class Results
          </h1>
          <p className="text-xs text-zinc-600 mt-1">Official Race Control Timing Sheet</p>
        </div>

        {Object.entries(groupedByClass).map(([className, drivers]) => (
          <div key={className} className="space-y-3 break-inside-avoid">
            <h2 className="text-xl font-black uppercase border-l-4 border-red-600 pl-3">
              {className}
            </h2>
            <table className="w-full text-left text-sm border border-zinc-300">
              <thead className="bg-zinc-100 uppercase text-xs border-b border-zinc-300">
                <tr>
                  <th className="py-2 px-3">Pos / Trophy</th>
                  <th className="py-2 px-3">No.</th>
                  <th className="py-2 px-3">Driver</th>
                  <th className="py-2 px-3">Vehicle / Drivetrain</th>
                  <th className="py-2 px-3 text-right">Speed</th>
                  <th className="py-2 px-3 text-right">Best Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-300">
                {drivers.map((d, i) => {
                  const trophyLabel =
                    i === 0 ? '1st (TROPHY)' : i === 1 ? '2nd (TROPHY)' : i === 2 ? '3rd (TROPHY)' : `${i + 1}`;
                  return (
                    <tr key={d.entry_id}>
                      <td className="py-2 px-3 font-black">{trophyLabel}</td>
                      <td className="py-2 px-3 font-bold">#{d.permanent_number}</td>
                      <td className="py-2 px-3 font-semibold">{d.full_name}</td>
                      <td className="py-2 px-3">
                        {d.vehicle} ({d.drivetrain})
                      </td>
                      <td className="py-2 px-3 text-right font-mono">
                        {d.trap_speed_kmh ? `${d.trap_speed_kmh} km/h` : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold">
                        {(d.final_time_ms / 1000).toFixed(3)}s
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}

        <div className="grid grid-cols-2 gap-12 pt-12 mt-12 border-t border-zinc-400 text-xs">
          <div>
            <p className="font-bold uppercase">Chief Timekeeper Signature</p>
            <div className="border-b border-zinc-500 h-8 mt-2" />
          </div>
          <div>
            <p className="font-bold uppercase">Clerk of the Course Signature</p>
            <div className="border-b border-zinc-500 h-8 mt-2" />
          </div>
        </div>
      </div>
    </>
  );
}
