'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { DriverAvatar } from '@/components/DriverAvatar';
import { LiveBeamMonitor } from '@/components/LiveBeamMonitor';

export default function StagingScreenPage() {
  const [stagedDrivers, setStagedDrivers] = useState<any[]>([]);

  const loadStaged = async () => {
    const { data } = await supabase
      .from('race_entries')
      .select('*, racing_classes(name)')
      .in('track_status', ['staging', 'on_track'])
      .order('created_at', { ascending: false });

    if (data) setStagedDrivers(data);
  };

  useEffect(() => {
    loadStaged();

    const channel = supabase
      .channel('staging-monitor')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'race_entries' },
        () => {
          loadStaged();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="border-b border-zinc-800 pb-4">
        <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-400">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
          Live Staging Area Feed
        </span>
        <h1 className="text-2xl sm:text-3xl font-black uppercase mt-1 leading-tight">
          Now in Staging / On Track
        </h1>
      </div>

      {/* Live Read-Only Beam & Christmas Tree Telemetry */}
      <LiveBeamMonitor allowControl={false} />

      {stagedDrivers.length === 0 ? (
        <div className="bg-zinc-900/60 border border-dashed border-zinc-800 rounded-2xl p-12 sm:p-16 text-center">
          <p className="text-xl sm:text-2xl font-bold text-zinc-500 uppercase">Staging Lane Clear</p>
          <p className="text-zinc-500 text-sm mt-2">
            Waiting for Race Control to call the next driver into staging...
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-6 sm:gap-8">
          {stagedDrivers.map((driver) => (
            <div
              key={driver.id}
              className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-zinc-900 via-zinc-900 to-red-950/40 border-2 border-red-600 p-5 sm:p-8 shadow-2xl"
            >
              <div className="flex justify-between items-center gap-2">
                <span
                  className={`px-3 py-1 rounded-full text-[11px] sm:text-xs font-black uppercase tracking-wider whitespace-nowrap ${
                    driver.track_status === 'on_track'
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'bg-amber-400 text-zinc-950'
                  }`}
                >
                  {driver.track_status === 'on_track' ? 'ON TRACK NOW' : 'IN STAGING AREA'}
                </span>
                <span className="text-4xl sm:text-5xl font-black text-red-500">
                  #{driver.permanent_number}
                </span>
              </div>

              <div className="flex items-center gap-4 sm:gap-6 my-5 sm:my-6">
                <DriverAvatar
                  src={driver.avatar_url}
                  name={driver.full_name}
                  className="w-20 h-20 sm:w-28 sm:h-28 rounded-2xl border-2 border-zinc-700"
                  textSize="text-2xl sm:text-4xl"
                />
                <div className="min-w-0 flex-1">
                  <h2 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight break-words">
                    {driver.full_name}
                  </h2>
                  <p className="text-red-400 font-bold text-xs sm:text-sm mt-1 leading-snug">
                    {driver.racing_classes?.name || 'Unassigned Class'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 bg-zinc-950/80 rounded-xl p-3.5 sm:p-4 border border-zinc-800">
                <div className="flex sm:block justify-between items-center">
                  <p className="text-[11px] uppercase text-zinc-500 font-bold">Vehicle</p>
                  <p className="text-sm font-bold sm:mt-0.5">
                    {driver.car_make} {driver.car_model}
                  </p>
                </div>
                <div className="flex sm:block justify-between items-center border-t sm:border-t-0 border-zinc-800/80 pt-2 sm:pt-0">
                  <p className="text-[11px] uppercase text-zinc-500 font-bold">Drivetrain</p>
                  <p className="text-sm font-black text-amber-400 sm:mt-0.5">{driver.drivetrain}</p>
                </div>
                <div className="flex sm:block justify-between items-center border-t sm:border-t-0 border-zinc-800/80 pt-2 sm:pt-0">
                  <p className="text-[11px] uppercase text-zinc-500 font-bold">Engine</p>
                  <p className="text-sm font-bold sm:mt-0.5">
                    {driver.engine_cc}cc {driver.has_turbo_supercharger ? '(FI)' : '(NA)'}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
