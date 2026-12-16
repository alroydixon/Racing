'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { DriverAvatar } from '@/components/DriverAvatar';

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
      <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
        <div>
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-400">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
            Live Staging Area Feed
          </span>
          <h1 className="text-3xl font-black uppercase mt-1">Now in Staging / On Track</h1>
        </div>
      </div>

      {stagedDrivers.length === 0 ? (
        <div className="bg-zinc-900/60 border border-dashed border-zinc-800 rounded-2xl p-16 text-center">
          <p className="text-2xl font-bold text-zinc-500 uppercase">Staging Lane Clear</p>
          <p className="text-zinc-500 text-sm mt-2">
            Waiting for Race Control to call the next driver into staging...
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-8">
          {stagedDrivers.map((driver) => (
            <div
              key={driver.id}
              className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-zinc-900 via-zinc-900 to-red-950/40 border-2 border-red-600 p-8 shadow-2xl"
            >
              <div className="flex justify-between items-start">
                <span
                  className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider ${
                    driver.track_status === 'on_track'
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'bg-amber-400 text-zinc-950'
                  }`}
                >
                  {driver.track_status === 'on_track' ? 'ON TRACK NOW' : 'IN STAGING AREA'}
                </span>
                <span className="text-5xl font-black text-red-500">#{driver.permanent_number}</span>
              </div>

              <div className="flex items-center gap-6 my-6">
                <DriverAvatar src={driver.avatar_url} name={driver.full_name} className="w-28 h-28 rounded-2xl border-2 border-zinc-700" textSize="text-4xl" />
                <div>
                  <h2 className="text-3xl font-black tracking-tight">{driver.full_name}</h2>
                  <p className="text-red-400 font-bold text-sm mt-1">
                    {driver.racing_classes?.name || 'Unassigned Class'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 bg-zinc-950/80 rounded-xl p-4 border border-zinc-800 text-center">
                <div>
                  <p className="text-[11px] uppercase text-zinc-500 font-bold">Vehicle</p>
                  <p className="text-sm font-bold truncate">
                    {driver.car_make} {driver.car_model}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase text-zinc-500 font-bold">Drivetrain</p>
                  <p className="text-sm font-black text-amber-400">{driver.drivetrain}</p>
                </div>
                <div>
                  <p className="text-[11px] uppercase text-zinc-500 font-bold">Engine</p>
                  <p className="text-sm font-bold">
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
