'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export default function RaceControlPage() {
  const [entries, setEntries] = useState<any[]>([]);
  const [selectedEntryId, setSelectedEntryId] = useState('');
  const [timeSeconds, setTimeSeconds] = useState('');
  const [reactionSeconds, setReactionSeconds] = useState('0.150');
  const [penaltySeconds, setPenaltySeconds] = useState('0');
  const [saving, setSaving] = useState(false);

  const fetchEntries = async () => {
    const { data } = await supabase
      .from('race_entries')
      .select('*, racing_classes(name)')
      .order('permanent_number', { ascending: true });
    if (data) {
      setEntries(data);
      if (!selectedEntryId && data.length > 0) setSelectedEntryId(data[0].id);
    }
  };

  useEffect(() => {
    fetchEntries();
  }, []);

  const updateTrackStatus = async (id: string, status: string) => {
    await supabase.from('race_entries').update({ track_status: status }).eq('id', id);
    fetchEntries();
  };

  const logRunTime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntryId || !timeSeconds) return;
    setSaving(true);

    const totalMs = Math.round(parseFloat(timeSeconds) * 1000);
    const reactionMs = Math.round(parseFloat(reactionSeconds || '0') * 1000);
    const penaltyMs = Math.round(parseFloat(penaltySeconds || '0') * 1000);

    await supabase.from('race_runs').insert([
      {
        entry_id: selectedEntryId,
        total_time_ms: totalMs,
        reaction_time_ms: reactionMs,
        penalty_ms: penaltyMs,
        is_valid: true,
      },
    ]);

    await updateTrackStatus(selectedEntryId, 'finished');
    setTimeSeconds('');
    setPenaltySeconds('0');
    setSaving(false);
  };

  return (
    <div className="grid lg:grid-cols-3 gap-8">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 h-fit space-y-4">
        <h2 className="text-xl font-black uppercase text-red-500">Record Run Time</h2>
        <form onSubmit={logRunTime} className="space-y-4">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Select Car / Driver</label>
            <select
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm"
              value={selectedEntryId}
              onChange={(e) => setSelectedEntryId(e.target.value)}
            >
              {entries.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  #{entry.permanent_number} — {entry.full_name} ({entry.car_make} {entry.car_model})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1">Elapsed Time (Seconds) *</label>
            <input
              required
              type="number"
              step="0.001"
              placeholder="e.g. 11.482"
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-lg font-mono font-bold text-emerald-400"
              value={timeSeconds}
              onChange={(e) => setTimeSeconds(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Reaction (s)</label>
              <input
                type="number"
                step="0.001"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm font-mono"
                value={reactionSeconds}
                onChange={(e) => setReactionSeconds(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Penalty (s)</label>
              <input
                type="number"
                step="0.1"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm font-mono"
                value={penaltySeconds}
                onChange={(e) => setPenaltySeconds(e.target.value)}
              />
            </div>
          </div>

          <button
            disabled={saving}
            type="submit"
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-black uppercase tracking-wider transition"
          >
            {saving ? 'Broadcasting...' : 'Broadcast Official Time'}
          </button>
        </form>
      </div>

      <div className="lg:col-span-2 space-y-4">
        <h2 className="text-xl font-black uppercase">Driver Dispatch & Staging Control</h2>
        <div className="space-y-3">
          {entries.map((driver) => (
            <div
              key={driver.id}
              className="flex flex-wrap items-center justify-between gap-4 bg-zinc-900 border border-zinc-800 rounded-xl p-4"
            >
              <div className="flex items-center gap-3">
                <img src={driver.avatar_url} alt="" className="w-11 h-11 rounded-full object-cover" />
                <div>
                  <p className="font-bold">
                    <span className="text-red-500 mr-2">#{driver.permanent_number}</span>
                    {driver.full_name}
                  </p>
                  <p className="text-xs text-zinc-400">
                    {driver.car_make} {driver.car_model} • {driver.drivetrain} •{' '}
                    {driver.racing_classes?.name}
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
  );
}
