'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export function LiveBeamMonitor({ allowControl = false }: { allowControl?: boolean }) {
  const [beam, setBeam] = useState<any>({
    lane_1_pre_stage: false,
    lane_1_stage: false,
    lane_2_pre_stage: false,
    lane_2_stage: false,
    tree_state: 'IDLE',
    last_beam_event: 'Waiting for Trackmate hardware...',
  });

  useEffect(() => {
    supabase
      .from('track_beams')
      .select('*')
      .eq('id', 1)
      .single()
      .then(({ data }) => {
        if (data) setBeam(data);
      });

    const channel = supabase
      .channel('live-beam-telemetry')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'track_beams', filter: 'id=eq.1' },
        (payload) => {
          setBeam(payload.new);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const triggerBeam = async (patch: Record<string, any>) => {
    await supabase
      .from('track_beams')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', 1);
  };

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
          <h3 className="text-sm font-black uppercase tracking-wider">
            Trackmate Live Beam & Tree Telemetry
          </h3>
        </div>
        <span className="text-xs font-mono text-amber-400 bg-zinc-950 px-2.5 py-1 rounded border border-zinc-800">
          {beam.last_beam_event}
        </span>
      </div>

      <div className="grid sm:grid-cols-3 gap-4 items-center">
        {/* Lane 1 Beams */}
        <div className="bg-zinc-950 rounded-xl p-3.5 border border-zinc-800 space-y-2">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Lane 1 Beams</p>
          <div className="flex items-center justify-between text-xs font-bold">
            <span>PRE-STAGE</span>
            <span
              className={`px-2 py-0.5 rounded ${
                beam.lane_1_pre_stage ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-800 text-zinc-500'
              }`}
            >
              {beam.lane_1_pre_stage ? 'BROKEN (ON)' : 'CLEAR'}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs font-bold">
            <span>STAGE</span>
            <span
              className={`px-2 py-0.5 rounded ${
                beam.lane_1_stage ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-800 text-zinc-500'
              }`}
            >
              {beam.lane_1_stage ? 'STAGED (ON)' : 'CLEAR'}
            </span>
          </div>
        </div>

        {/* Christmas Tree Status */}
        <div className="bg-zinc-950 rounded-xl p-3.5 border border-zinc-800 text-center space-y-2">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Start Tree</p>
          <div className="flex justify-center gap-2">
            <span
              className={`w-6 h-6 rounded-full border ${
                beam.tree_state.startsWith('AMBER')
                  ? 'bg-amber-400 border-amber-200 shadow-lg shadow-amber-500/50'
                  : 'bg-zinc-900 border-zinc-700'
              }`}
            />
            <span
              className={`w-6 h-6 rounded-full border ${
                beam.tree_state === 'GREEN'
                  ? 'bg-emerald-500 border-emerald-200 shadow-lg shadow-emerald-500/50'
                  : 'bg-zinc-900 border-zinc-700'
              }`}
            />
            <span
              className={`w-6 h-6 rounded-full border ${
                beam.tree_state.startsWith('RED')
                  ? 'bg-red-600 border-red-300 shadow-lg shadow-red-600/50'
                  : 'bg-zinc-900 border-zinc-700'
              }`}
            />
          </div>
          <p className="text-xs font-mono font-black text-white">{beam.tree_state}</p>
        </div>

        {/* Lane 2 Beams */}
        <div className="bg-zinc-950 rounded-xl p-3.5 border border-zinc-800 space-y-2">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Lane 2 Beams</p>
          <div className="flex items-center justify-between text-xs font-bold">
            <span>PRE-STAGE</span>
            <span
              className={`px-2 py-0.5 rounded ${
                beam.lane_2_pre_stage ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-800 text-zinc-500'
              }`}
            >
              {beam.lane_2_pre_stage ? 'BROKEN (ON)' : 'CLEAR'}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs font-bold">
            <span>STAGE</span>
            <span
              className={`px-2 py-0.5 rounded ${
                beam.lane_2_stage ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-800 text-zinc-500'
              }`}
            >
              {beam.lane_2_stage ? 'STAGED (ON)' : 'CLEAR'}
            </span>
          </div>
        </div>
      </div>

      {allowControl && (
        <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-800">
          <button
            type="button"
            onClick={() =>
              triggerBeam({
                lane_1_pre_stage: !beam.lane_1_pre_stage,
                last_beam_event: !beam.lane_1_pre_stage ? 'Lane 1 Pre-Stage Beam Broken' : 'Lane 1 Pre-Stage Clear',
              })
            }
            className="px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold"
          >
            Toggle L1 Pre-Stage
          </button>
          <button
            type="button"
            onClick={() =>
              triggerBeam({
                lane_1_stage: !beam.lane_1_stage,
                last_beam_event: !beam.lane_1_stage ? 'Lane 1 Staged' : 'Lane 1 Stage Clear',
              })
            }
            className="px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold"
          >
            Toggle L1 Stage
          </button>
          <button
            type="button"
            onClick={() =>
              triggerBeam({
                lane_2_pre_stage: !beam.lane_2_pre_stage,
                last_beam_event: !beam.lane_2_pre_stage ? 'Lane 2 Pre-Stage Beam Broken' : 'Lane 2 Pre-Stage Clear',
              })
            }
            className="px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold"
          >
            Toggle L2 Pre-Stage
          </button>
          <button
            type="button"
            onClick={() =>
              triggerBeam({
                lane_2_stage: !beam.lane_2_stage,
                last_beam_event: !beam.lane_2_stage ? 'Lane 2 Staged' : 'Lane 2 Stage Clear',
              })
            }
            className="px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold"
          >
            Toggle L2 Stage
          </button>
          <button
            type="button"
            onClick={() => triggerBeam({ tree_state: 'GREEN', last_beam_event: 'GREEN LIGHT — RUN STARTED' })}
            className="px-2.5 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-xs font-bold"
          >
            Trigger Green
          </button>
          <button
            type="button"
            onClick={() => triggerBeam({ tree_state: 'RED_LANE_1', last_beam_event: 'FOUL — LANE 1 RED LIGHT' })}
            className="px-2.5 py-1.5 rounded bg-red-700 hover:bg-red-600 text-xs font-bold"
          >
            L1 Red Light
          </button>
          <button
            type="button"
            onClick={() => triggerBeam({ tree_state: 'RED_LANE_2', last_beam_event: 'FOUL — LANE 2 RED LIGHT' })}
            className="px-2.5 py-1.5 rounded bg-red-700 hover:bg-red-600 text-xs font-bold"
          >
            L2 Red Light
          </button>
          <button
            type="button"
            onClick={() =>
              triggerBeam({
                lane_1_pre_stage: false,
                lane_1_stage: false,
                lane_2_pre_stage: false,
                lane_2_stage: false,
                tree_state: 'IDLE',
                last_beam_event: 'Beams Reset (IDLE)',
              })
            }
            className="px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-400"
          >
            Reset Beams
          </button>
        </div>
      )}
    </div>
  );
}
