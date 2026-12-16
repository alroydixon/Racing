'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { DriverAvatar } from '@/components/DriverAvatar';

function computeTodaySast() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date());
}

export default function LiveResultsPage() {
  const [todayStr, setTodayStr] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [eventTitle, setEventTitle] = useState('Live Class Podiums');
  const [results, setResults] = useState<any[]>([]);
  const [recentRuns, setRecentRuns] = useState<any[]>([]);
  const [expandedPhotoId, setExpandedPhotoId] = useState<string | null>(null);

  useEffect(() => {
    const today = computeTodaySast();
    setTodayStr(today);
    setSelectedDate(today);
  }, []);

  const fetchLiveData = async (targetDate: string, currentToday: string) => {
    if (!targetDate) return;

    const [{ data: runsData }, { data: allDatesData }] = await Promise.all([
      supabase
        .from('race_runs')
        .select('*, race_entries(id, permanent_number, full_name, avatar_url, car_make, car_model, drivetrain, racing_classes(name))')
        .eq('event_date', targetDate)
        .order('recorded_at', { ascending: false }),
      supabase.from('race_runs').select('event_date').order('event_date', { ascending: false }),
    ]);

    if (allDatesData) {
      const uniqueDates = Array.from(
        new Set([currentToday, targetDate, ...allDatesData.map((r: any) => r.event_date)])
      ).filter(Boolean);
      setAvailableDates(uniqueDates);
    }

    if (runsData) {
      setRecentRuns(runsData);
      setEventTitle(runsData.length > 0 && runsData[0].event_name ? runsData[0].event_name : 'Live Class Podiums');

      const bestByDriver = new Map<string, any>();
      runsData
        .filter((r: any) => r.is_valid && r.race_entries)
        .sort((a: any, b: any) => a.final_time_ms - b.final_time_ms)
        .forEach((run: any) => {
          const d = run.race_entries;
          if (!bestByDriver.has(d.id)) {
            bestByDriver.set(d.id, {
              entry_id: d.id,
              class_name: d.racing_classes?.name || 'Open Class',
              permanent_number: d.permanent_number,
              full_name: d.full_name,
              avatar_url: d.avatar_url,
              vehicle: `${d.car_make} ${d.car_model}`,
              drivetrain: d.drivetrain,
              final_time_ms: run.final_time_ms,
              reaction_time_ms: run.reaction_time_ms,
              trap_speed_kmh: run.trap_speed_kmh,
              finish_photo_url: run.finish_photo_url,
            });
          }
        });

      setResults(Array.from(bestByDriver.values()).sort((a, b) => a.final_time_ms - b.final_time_ms));
    }
  };

  useEffect(() => {
    if (!selectedDate) return;
    fetchLiveData(selectedDate, todayStr);

    const channel = supabase
      .channel(`live-podium-broadcast-${selectedDate}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'race_runs' }, () => {
        fetchLiveData(selectedDate, todayStr);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedDate, todayStr]);

  const groupedByClass = results.reduce((acc: Record<string, any[]>, row) => {
    if (!acc[row.class_name]) acc[row.class_name] = [];
    acc[row.class_name].push(row);
    return acc;
  }, {});

  const isToday = Boolean(todayStr) && selectedDate === todayStr;

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-800 pb-4">
        <div>
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-red-500">
            <span className={`w-2.5 h-2.5 rounded-full ${isToday ? 'bg-red-500 animate-ping' : 'bg-zinc-500'}`} />
            {isToday ? 'Live Timing Broadcast' : `Historical Archive (${selectedDate || 'Loading...'})`}
          </span>
          <h1 className="text-2xl sm:text-4xl font-black uppercase mt-1">ZAP Timing — {eventTitle}</h1>
        </div>

        <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 rounded-xl p-2">
          <label className="text-xs font-bold uppercase text-zinc-400 pl-2">Event Date:</label>
          <select value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-mono font-bold">
            {availableDates.map((d) => (
              <option key={d} value={d}>{d === todayStr ? `${d} (Live Today)` : d}</option>
            ))}
          </select>
        </div>
      </div>

      {Object.keys(groupedByClass).length === 0 ? (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-12 text-center text-zinc-500">
          No official valid runs recorded for <strong className="text-zinc-300">{selectedDate || 'today'}</strong>.
        </div>
      ) : (
        Object.entries(groupedByClass).map(([className, drivers]) => {
          const topThree = drivers.slice(0, 3);
          return (
            <section key={className} className="space-y-4">
              <h2 className="text-xl sm:text-2xl font-black uppercase text-red-500 border-l-4 border-red-600 pl-3">{className}</h2>

              <div className="grid md:grid-cols-3 gap-4">
                {topThree.map((driver, idx) => {
                  const medals = ['1ST PLACE', '2ND PLACE', '3RD PLACE'];
                  const borders = ['border-amber-400', 'border-zinc-400', 'border-amber-700'];
                  return (
                    <div key={driver.entry_id} className={`bg-zinc-900 border-2 ${borders[idx]} rounded-2xl p-5 space-y-3`}>
                      <div className="flex items-center gap-4">
                        <DriverAvatar src={driver.avatar_url} name={driver.full_name} className="w-16 h-16 rounded-full border-2 border-zinc-700" textSize="text-xl" />
                        <div className="min-w-0 flex-1">
                          <span className="text-[11px] font-black uppercase tracking-wider text-amber-500">{medals[idx]}</span>
                          <h3 className="text-lg font-bold truncate">#{driver.permanent_number} {driver.full_name}</h3>
                          <p className="text-xs text-zinc-400 truncate">{driver.vehicle} ({driver.drivetrain})</p>
                          <div className="flex items-baseline gap-3 mt-1">
                            <p className="text-2xl font-mono font-black text-emerald-500">{(driver.final_time_ms / 1000).toFixed(3)}s</p>
                            {driver.trap_speed_kmh && <span className="text-xs font-mono text-zinc-300">@ {driver.trap_speed_kmh} km/h</span>}
                          </div>
                        </div>
                      </div>
                      {driver.finish_photo_url && (
                        <img src={driver.finish_photo_url} alt={`Photo finish #${driver.permanent_number}`} className="w-full rounded-xl border border-zinc-800 object-cover" />
                      )}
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
                        <td className="py-3 px-4 font-bold text-red-500">#{d.permanent_number}</td>
                        <td className="py-3 px-4 font-semibold">{d.full_name}</td>
                        <td className="py-3 px-4 text-zinc-400 hidden sm:table-cell">{d.vehicle} ({d.drivetrain})</td>
                        <td className="py-3 px-4 text-right font-mono text-zinc-300 hidden md:table-cell">{d.trap_speed_kmh ? `${d.trap_speed_kmh} km/h` : '—'}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-emerald-500">{(d.final_time_ms / 1000).toFixed(3)}s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })
      )}

      {recentRuns.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xl font-black uppercase text-zinc-300 border-l-4 border-zinc-600 pl-3">
            Track Runs & Photo Finish Log — {selectedDate}
          </h2>
          <div className="space-y-3">
            {recentRuns.map((run) => {
              const isExpanded = expandedPhotoId === run.id;
              return (
                <div key={run.id} className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {run.finish_photo_url && (
                        <button type="button" onClick={() => setExpandedPhotoId(isExpanded ? null : run.id)} className="shrink-0 group relative overflow-hidden rounded-lg border border-zinc-700">
                          <img src={run.finish_photo_url} alt="Photo finish" className="w-24 h-14 object-cover group-hover:scale-105 transition" />
                          <span className="absolute bottom-0 inset-x-0 bg-black/75 text-[9px] font-black uppercase text-center py-0.5 text-amber-400">
                            {isExpanded ? 'Hide' : 'Photo'}
                          </span>
                        </button>
                      )}
                      <div>
                        <p className="font-bold text-sm sm:text-base">
                          <span className="text-red-400 mr-2">#{run.race_entries?.permanent_number}</span>
                          {run.race_entries?.full_name}
                        </p>
                        <p className="text-xs text-zinc-400 font-mono">
                          RT: {(run.reaction_time_ms / 1000).toFixed(3)}s{run.trap_speed_kmh ? ` • Speed: ${run.trap_speed_kmh} km/h` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-black uppercase ${run.is_valid ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}`}>
                        {run.status_note || (run.is_valid ? 'OK' : 'INVALID')}
                      </span>
                      <span className="font-mono font-black text-lg text-emerald-400">{(run.final_time_ms / 1000).toFixed(3)}s</span>
                    </div>
                  </div>

                  {isExpanded && run.finish_photo_url && (
                    <div className="pt-2 border-t border-zinc-800 space-y-2">
                      <img src={run.finish_photo_url} alt="Cross-the-line photo" className="w-full max-w-2xl rounded-xl border border-zinc-700" />
                      <a href={run.finish_photo_url} target="_blank" rel="noreferrer" className="inline-block text-xs font-bold text-amber-400 hover:underline">
                        Open / Save Full-Size Timing Photo ↗
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
