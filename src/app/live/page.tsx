'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export default function LiveResultsPage() {
  const [results, setResults] = useState<any[]>([]);
  const [recentRuns, setRecentRuns] = useState<any[]>([]);

  const fetchLiveData = async () => {
    const [{ data: podiumData }, { data: runsData }] = await Promise.all([
      supabase
        .from('live_class_podiums')
        .select('*')
        .order('final_time_ms', { ascending: true }),
      supabase
        .from('race_runs')
        .select('*, race_entries(permanent_number, full_name, car_make, car_model, drivetrain)')
        .order('recorded_at', { ascending: false })
        .limit(15),
    ]);

    if (podiumData) setResults(podiumData);
    if (runsData) setRecentRuns(runsData);
  };

  useEffect(() => {
    fetchLiveData();

    const channel = supabase
      .channel('live-podium-broadcast')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'race_runs' },
        () => {
          fetchLiveData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const groupedByClass = results.reduce((acc: Record<string, any[]>, row) => {
    if (!acc[row.class_name]) acc[row.class_name] = [];
    acc[row.class_name].push(row);
    return acc;
  }, {});

  return (
    <div className="space-y-12">
      <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
        <div>
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-red-500">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
            Live Timing Broadcast
          </span>
          <h1 className="text-3xl sm:text-4xl font-black uppercase mt-1">
            Live Class Podiums & Standings
          </h1>
        </div>
      </div>

      {Object.keys(groupedByClass).length === 0 ? (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-12 text-center text-zinc-500">
          No official valid runs recorded yet. Live podiums will appear automatically as cars cross the line.
        </div>
      ) : (
        Object.entries(groupedByClass).map(([className, drivers]) => {
          const topThree = drivers.slice(0, 3);
          return (
            <section key={className} className="space-y-4">
              <h2 className="text-2xl font-black uppercase text-red-400 border-l-4 border-red-600 pl-3">
                {className}
              </h2>

              <div className="grid md:grid-cols-3 gap-4">
                {topThree.map((driver, idx) => {
                  const medals = ['1ST PLACE', '2ND PLACE', '3RD PLACE'];
                  const borders = ['border-amber-400', 'border-zinc-400', 'border-amber-700'];
                  return (
                    <div
                      key={driver.entry_id}
                      className={`bg-zinc-900 border-2 ${borders[idx]} rounded-2xl p-5 flex items-center gap-4`}
                    >
                      <img
                        src={driver.avatar_url}
                        alt={driver.full_name}
                        className="w-16 h-16 rounded-full object-cover border-2 border-zinc-700"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="text-[11px] font-black uppercase tracking-wider text-amber-400">
                          {medals[idx]}
                        </span>
                        <h3 className="text-lg font-bold truncate">
                          #{driver.permanent_number} {driver.full_name}
                        </h3>
                        <p className="text-xs text-zinc-400 truncate">
                          {driver.vehicle} ({driver.drivetrain})
                        </p>
                        <div className="flex items-baseline gap-3 mt-1">
                          <p className="text-2xl font-mono font-black text-emerald-400">
                            {(driver.final_time_ms / 1000).toFixed(3)}s
                          </p>
                          {driver.trap_speed_kmh && (
                            <span className="text-xs font-mono text-zinc-300">
                              @ {driver.trap_speed_kmh} km/h
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
                <table className="w-full text-left text-sm">
                  <thead className="bg-zinc-950 text-zinc-400 uppercase text-xs">
                    <tr>
                      <th className="py-3 px-4">Pos</th>
                      <th className="py-3 px-4">No.</th>
                      <th className="py-3 px-4">Driver</th>
                      <th className="py-3 px-4 hidden sm:table-cell">Vehicle / Drivetrain</th>
                      <th className="py-3 px-4 text-right hidden md:table-cell">Trap Speed</th>
                      <th className="py-3 px-4 text-right">Best Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800">
                    {drivers.map((d, i) => (
                      <tr key={d.entry_id} className="hover:bg-zinc-800/50">
                        <td className="py-3 px-4 font-black">{i + 1}</td>
                        <td className="py-3 px-4 font-bold text-red-400">#{d.permanent_number}</td>
                        <td className="py-3 px-4 font-semibold">{d.full_name}</td>
                        <td className="py-3 px-4 text-zinc-400 hidden sm:table-cell">
                          {d.vehicle} ({d.drivetrain})
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-zinc-300 hidden md:table-cell">
                          {d.trap_speed_kmh ? `${d.trap_speed_kmh} km/h` : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400">
                          {(d.final_time_ms / 1000).toFixed(3)}s
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })
      )}

      {/* Latest Run Feed (All Runs incl. Red Light / DNF) */}
      {recentRuns.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xl font-black uppercase text-zinc-300 border-l-4 border-zinc-600 pl-3">
            Latest Track Runs Log
          </h2>
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-950 text-zinc-400 uppercase text-xs">
                <tr>
                  <th className="py-3 px-4">Car / Driver</th>
                  <th className="py-3 px-4">RT</th>
                  <th className="py-3 px-4">Speed</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Final Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {recentRuns.map((run) => (
                  <tr key={run.id}>
                    <td className="py-3 px-4 font-semibold">
                      <span className="text-red-400 font-bold mr-2">
                        #{run.race_entries?.permanent_number}
                      </span>
                      {run.race_entries?.full_name}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-400">
                      {(run.reaction_time_ms / 1000).toFixed(3)}s
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-300">
                      {run.trap_speed_kmh ? `${run.trap_speed_kmh} km/h` : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-black uppercase ${
                          run.is_valid
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : 'bg-red-500/20 text-red-400'
                        }`}
                      >
                        {run.status_note || (run.is_valid ? 'OK' : 'INVALID')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold">
                      {(run.final_time_ms / 1000).toFixed(3)}s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
