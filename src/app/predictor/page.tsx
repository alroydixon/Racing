'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

function computeTodaySast() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date());
}

export default function LivePredictorPage() {
  const [todayStr, setTodayStr] = useState('');
  const [entries, setEntries] = useState<any[]>([]);
  const [allRuns, setAllRuns] = useState<any[]>([]);
  const [gateState, setGateState] = useState<any>(null);
  const [predictions, setPredictions] = useState<any[]>([]);

  const [fanName, setFanName] = useState('');
  const [pickFastestId, setPickFastestId] = useState('');
  const [pickTimeSec, setPickTimeSec] = useState('');
  const [pickHeatWinnerId, setPickHeatWinnerId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  const loadPredictorData = async (dateStr: string) => {
    const [{ data: eData }, { data: rData }, { data: gData }, { data: pData }] = await Promise.all([
      supabase
        .from('race_entries')
        .select('id, permanent_number, full_name, car_make, car_model, drivetrain, racing_classes(name)')
        .order('permanent_number', { ascending: true }),
      supabase
        .from('race_runs')
        .select('*')
        .eq('is_valid', true)
        .neq('event_name', 'ZAP In-Car GPS Telemetry')
        .order('final_time_ms', { ascending: true }),
      supabase.from('optical_gates').select('*').eq('id', 1).single(),
      supabase
        .from('fan_predictions')
        .select('*, fastest_entry:predicted_fastest_entry_id(permanent_number, full_name), heat_entry:predicted_heat_winner_entry_id(permanent_number, full_name)')
        .eq('event_date', dateStr)
        .order('created_at', { ascending: false }),
    ]);

    if (eData) setEntries(eData);
    if (rData) setAllRuns(rData);
    if (gData) setGateState(gData);
    if (pData) setPredictions(pData);
  };

  useEffect(() => {
    const today = computeTodaySast();
    setTodayStr(today);
    loadPredictorData(today);

    const ch = supabase
      .channel('predictor-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'race_runs' }, () => loadPredictorData(today))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'optical_gates' }, () => loadPredictorData(today))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fan_predictions' }, () => loadPredictorData(today))
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, []);

  // Build statistical ratings for each driver from historical + today's valid runs
  const driverStats = entries.map((entry) => {
    const driverRuns = allRuns.filter((r) => r.entry_id === entry.id);
    const bestMs = driverRuns.length > 0 ? Math.min(...driverRuns.map((r) => r.final_time_ms)) : null;
    const avgRtMs =
      driverRuns.length > 0
        ? Math.round(driverRuns.reduce((s, r) => s + (r.reaction_time_ms || 0), 0) / driverRuns.length)
        : 250;
    const topSpeed = driverRuns.length > 0 ? Math.max(...driverRuns.map((r) => Number(r.trap_speed_kmh || 0))) : 0;

    // Lower bestMs + quicker RT yields a higher power index
    const baseScore = bestMs ? Math.max(10, Math.round(1000000 / (bestMs + avgRtMs * 0.4))) : 45;
    return { ...entry, bestMs, avgRtMs, topSpeed, runCount: driverRuns.length, powerScore: baseScore };
  });

  const totalPower = driverStats.reduce((sum, d) => sum + d.powerScore, 0) || 1;
  const rankedContenders = [...driverStats]
    .map((d) => ({ ...d, winPct: Math.max(1, Math.round((d.powerScore / totalPower) * 100)) }))
    .sort((a, b) => b.powerScore - a.powerScore);

  // Projected Fastest Time of the Day
  const todaysValidRuns = allRuns.filter((r) => r.event_date === todayStr);
  const currentFastestTodayMs = todaysValidRuns.length > 0 ? todaysValidRuns[0].final_time_ms : null;
  const historicalBestMs = allRuns.length > 0 ? allRuns[0].final_time_ms : null;
  const projectedFastestMs = currentFastestTodayMs
    ? Math.round(currentFastestTodayMs * 0.988) // Statistical ~1.2% track-warmup improvement projection
    : historicalBestMs;

  // Head-to-Head Matchup for Lane 1 vs Lane 2
  const lane1Driver = rankedContenders.find((d) => d.id === gateState?.lane_1_entry_id);
  const lane2Driver = rankedContenders.find((d) => d.id === gateState?.lane_2_entry_id);
  let lane1Prob = 50;
  let lane2Prob = 50;
  if (lane1Driver && lane2Driver) {
    const sum = lane1Driver.powerScore + lane2Driver.powerScore;
    lane1Prob = Math.round((lane1Driver.powerScore / sum) * 100);
    lane2Prob = 100 - lane1Prob;
  }

  const handlePredictionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fanName.trim()) return;
    setSubmitting(true);
    setSubmittedMsg(null);

    const parsedTimeMs = pickTimeSec ? Math.round(parseFloat(pickTimeSec) * 1000) : null;
    const { error } = await supabase.from('fan_predictions').insert([
      {
        event_date: todayStr,
        fan_name: fanName.trim(),
        predicted_fastest_entry_id: pickFastestId || null,
        predicted_fastest_time_ms: parsedTimeMs,
        predicted_heat_winner_entry_id: pickHeatWinnerId || null,
      },
    ]);

    setSubmitting(false);
    if (!error) {
      setSubmittedMsg('Your free-to-play predictions are locked in!');
      setFanName('');
      loadPredictorData(todayStr);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div className="border-b border-zinc-800 pb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="text-xs font-black uppercase tracking-widest text-purple-400">
            Free-to-Play Telemetry Analytics &amp; Fan Pick&apos;em
          </span>
          <h1 className="text-2xl sm:text-4xl font-black uppercase mt-1">
            ZAP Live Telemetry Predictor
          </h1>
        </div>
        <span className="text-xs text-zinc-400 bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-xl">
          Entertainment &amp; Telemetry Stats Only • No Real-Money Wagering
        </span>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-zinc-900 border border-purple-500/40 rounded-2xl p-5 space-y-1">
          <span className="text-xs font-black uppercase tracking-wider text-purple-400">
            Projected Fastest Time Today
          </span>
          <p className="text-4xl font-mono font-black text-white">
            {projectedFastestMs ? `${(projectedFastestMs / 1000).toFixed(3)}s` : 'Awaiting 1st Pass'}
          </p>
          <p className="text-xs text-zinc-400">
            {currentFastestTodayMs
              ? `Current Best Today: ${(currentFastestTodayMs / 1000).toFixed(3)}s (Projected -1.2% track grip gain)`
              : 'Based on entered driver telemetry benchmarks'}
          </p>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-1">
          <span className="text-xs font-black uppercase tracking-wider text-amber-400">
            Statistical Top Contender (Overall FTD)
          </span>
          {rankedContenders.length > 0 ? (
            <>
              <p className="text-2xl font-black uppercase truncate">
                #{rankedContenders[0].permanent_number} {rankedContenders[0].full_name}
              </p>
              <p className="text-xs text-zinc-400">
                {rankedContenders[0].car_make} {rankedContenders[0].car_model} • Implied Probability:{' '}
                <strong className="text-emerald-400">{rankedContenders[0].winPct}%</strong>
              </p>
            </>
          ) : (
            <p className="text-sm text-zinc-500">No drivers entered yet</p>
          )}
        </div>
      </div>

      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
        <h2 className="text-lg font-black uppercase text-sky-400">
          Next Staged Heat Matchup Probability
        </h2>
        {lane1Driver && lane2Driver ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 items-center">
              <div className="bg-zinc-950 border border-red-500/40 rounded-xl p-4">
                <span className="text-[10px] font-black uppercase text-red-400">Lane 1</span>
                <p className="font-bold truncate">
                  #{lane1Driver.permanent_number} {lane1Driver.full_name}
                </p>
                <p className="text-xs text-zinc-400">
                  Best: {lane1Driver.bestMs ? `${(lane1Driver.bestMs / 1000).toFixed(3)}s` : 'Unset'}
                </p>
                <p className="text-2xl font-mono font-black text-red-400 mt-1">{lane1Prob}%</p>
              </div>

              <div className="bg-zinc-950 border border-amber-500/40 rounded-xl p-4 text-right">
                <span className="text-[10px] font-black uppercase text-amber-400">Lane 2</span>
                <p className="font-bold truncate">
                  #{lane2Driver.permanent_number} {lane2Driver.full_name}
                </p>
                <p className="text-xs text-zinc-400">
                  Best: {lane2Driver.bestMs ? `${(lane2Driver.bestMs / 1000).toFixed(3)}s` : 'Unset'}
                </p>
                <p className="text-2xl font-mono font-black text-amber-400 mt-1">{lane2Prob}%</p>
              </div>
            </div>

            <div className="w-full h-3 bg-zinc-950 rounded-full overflow-hidden flex">
              <div style={{ width: `${lane1Prob}%` }} className="bg-red-600 transition-all" />
              <div style={{ width: `${lane2Prob}%` }} className="bg-amber-400 transition-all" />
            </div>
          </div>
        ) : (
          <p className="text-xs text-zinc-400">
            Assign Lane 1 and Lane 2 drivers in Optical Gate to view live head-to-head telemetry odds.
          </p>
        )}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
          <div className="p-4 bg-zinc-950 border-b border-zinc-800">
            <h2 className="text-sm font-black uppercase">Overall Fastest Time of Day — Telemetry Odds</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-zinc-950/60 text-zinc-400 uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Driver</th>
                  <th className="py-3 px-4">Best ET</th>
                  <th className="py-3 px-4">Top Speed</th>
                  <th className="py-3 px-4 text-right">Implied Odds</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {rankedContenders.map((d) => (
                  <tr key={d.id} className="hover:bg-zinc-800/40">
                    <td className="py-3 px-4 font-bold">
                      <span className="text-red-400 mr-1.5">#{d.permanent_number}</span>
                      {d.full_name}
                      <span className="block text-[11px] font-normal text-zinc-400">
                        {d.car_make} {d.car_model}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono">
                      {d.bestMs ? `${(d.bestMs / 1000).toFixed(3)}s` : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-300">
                      {d.topSpeed ? `${d.topSpeed} km/h` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-black text-purple-400">
                      {d.winPct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <form onSubmit={handlePredictionSubmit} className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-black uppercase text-emerald-400">Lock In Your Free Picks</h2>

          {submittedMsg && (
            <div className="p-3 rounded-xl bg-emerald-950 border border-emerald-500 text-emerald-300 text-xs font-bold">
              {submittedMsg}
            </div>
          )}

          <div>
            <label className="block text-xs text-zinc-400 mb-1">Your Name / Nickname *</label>
            <input
              required
              value={fanName}
              onChange={(e) => setFanName(e.target.value)}
              placeholder="e.g. TurboFan_CPT"
              className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1">Overall Fastest Driver Pick</label>
            <select
              value={pickFastestId}
              onChange={(e) => setPickFastestId(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm"
            >
              <option value="">-- Select Driver --</option>
              {entries.map((d) => (
                <option key={d.id} value={d.id}>
                  #{d.permanent_number} {d.full_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1">Predicted Fastest Time Today (sec)</label>
            <input
              type="number"
              step="0.001"
              placeholder="e.g. 9.850"
              value={pickTimeSec}
              onChange={(e) => setPickTimeSec(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-mono"
            />
          </div>

          {lane1Driver && lane2Driver && (
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Next Heat Winner Pick</label>
              <select
                value={pickHeatWinnerId}
                onChange={(e) => setPickHeatWinnerId(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm"
              >
                <option value="">-- Select Heat Winner --</option>
                <option value={lane1Driver.id}>
                  Lane 1: #{lane1Driver.permanent_number} {lane1Driver.full_name}
                </option>
                <option value={lane2Driver.id}>
                  Lane 2: #{lane2Driver.permanent_number} {lane2Driver.full_name}
                </option>
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl bg-purple-600 hover:bg-purple-500 font-black uppercase text-xs tracking-wider transition"
          >
            {submitting ? 'Saving Pick...' : 'Submit Free Prediction'}
          </button>
        </form>
      </div>

      {predictions.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-black uppercase text-zinc-300 border-l-4 border-purple-500 pl-3">
            Spectator Predictions Today ({predictions.length})
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {predictions.map((p) => (
              <div key={p.id} className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 space-y-1.5">
                <p className="font-black text-sm text-purple-400">{p.fan_name}</p>
                {p.fastest_entry && (
                  <p className="text-xs text-zinc-300">
                    FTD Pick: <strong>#{p.fastest_entry.permanent_number} {p.fastest_entry.full_name}</strong>
                  </p>
                )}
                {p.predicted_fastest_time_ms && (
                  <p className="text-xs font-mono text-emerald-400">
                    Target Time: {(p.predicted_fastest_time_ms / 1000).toFixed(3)}s
                  </p>
                )}
                {p.heat_entry && (
                  <p className="text-xs text-amber-400">
                    Heat Pick: #{p.heat_entry.permanent_number} {p.heat_entry.full_name}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
