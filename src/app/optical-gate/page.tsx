'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

function computeTodaySast() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date());
}

export default function OpticalGatePage() {
  // Gate Setup State
  const [role, setRole] = useState<'START' | 'FINISH'>('START');
  const [lane, setLane] = useState<1 | 2>(1);
  const [distanceMeters, setDistanceMeters] = useState<string>('402.34');
  const [sensitivity, setSensitivity] = useState<number>(35); // Lower = more sensitive
  const [armed, setArmed] = useState<boolean>(false);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Clock Synchronization State
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [syncPingMs, setSyncPingMs] = useState<number | null>(null);

  // Database & Race State
  const [entries, setEntries] = useState<any[]>([]);
  const [gateState, setGateState] = useState<any>(null);
  const [selectedDriverId, setSelectedDriverId] = useState<string>('');
  const [liveDeltaScore, setLiveDeltaScore] = useState<number>(0);
  const [lastResultBanner, setLastResultBanner] = useState<string | null>(null);

  // Camera & Processing Refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const baselineStripRef = useRef<Uint8ClampedArray | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const armedRef = useRef<boolean>(false);
  const sensitivityRef = useRef<number>(35);
  const roleRef = useRef<'START' | 'FINISH'>('START');
  const laneRef = useRef<1 | 2>(1);
  const clockOffsetRef = useRef<number>(0);
  const gateStateRef = useRef<any>(null);
  const entriesRef = useRef<any[]>([]);
  const distanceRef = useRef<string>('402.34');

  useEffect(() => {
    armedRef.current = armed;
  }, [armed]);
  useEffect(() => {
    sensitivityRef.current = sensitivity;
  }, [sensitivity]);
  useEffect(() => {
    roleRef.current = role;
  }, [role]);
  useEffect(() => {
    laneRef.current = lane;
  }, [lane]);
  useEffect(() => {
    clockOffsetRef.current = clockOffsetMs;
  }, [clockOffsetMs]);
  useEffect(() => {
    gateStateRef.current = gateState;
  }, [gateState]);
  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);
  useEffect(() => {
    distanceRef.current = distanceMeters;
  }, [distanceMeters]);

  // 1. NTP-Style Clock Sync Handshake (5 samples, takes fastest round-trip)
  const syncClock = async () => {
    let bestRtt = Infinity;
    let bestOffset = 0;

    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      const localBefore = Date.now();
      const res = await fetch('/api/time-sync', { cache: 'no-store' });
      const data = await res.json();
      const t1 = performance.now();
      const rtt = t1 - t0;

      if (rtt < bestRtt && data.server_epoch_ms) {
        bestRtt = rtt;
        const estimatedLocalAtServer = localBefore + rtt / 2;
        bestOffset = data.server_epoch_ms - estimatedLocalAtServer;
      }
    }

    setClockOffsetMs(Math.round(bestOffset));
    setSyncPingMs(Math.round(bestRtt));
  };

  // 2. Load Registered Drivers & Subscribe to Optical Gate State
  useEffect(() => {
    syncClock();

    supabase
      .from('race_entries')
      .select('id, permanent_number, full_name, car_make, car_model')
      .order('permanent_number', { ascending: true })
      .then(({ data }) => {
        if (data) {
          setEntries(data);
          if (data.length > 0) setSelectedDriverId(data[0].id);
        }
      });

    supabase
      .from('optical_gates')
      .select('*')
      .eq('id', 1)
      .single()
      .then(({ data }) => {
        if (data) {
          setGateState(data);
          if (data.track_distance_m) setDistanceMeters(String(data.track_distance_m));
        }
      });

    const channel = supabase
      .channel('optical-gates-sync')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'optical_gates', filter: 'id=eq.1' },
        (payload) => {
          setGateState(payload.new);
        }
      )
      .subscribe();

    // Keep Android screen awake while open
    let wakeLock: any = null;
    if ('wakeLock' in navigator) {
      (navigator as any).wakeLock.request('screen').then((wl: any) => {
        wakeLock = wl;
      }).catch(() => {});
    }

    return () => {
      supabase.removeChannel(channel);
      if (wakeLock) wakeLock.release().catch(() => {});
    };
  }, []);

  // 3. Start Rear Camera at High FPS
  const startCamera = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 640 },
          height: { ideal: 360 },
          frameRate: { ideal: 60, min: 30 },
        },
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraActive(true);
        requestAnimationFrame(processVideoFrame);
      }
    } catch (err: any) {
      setCameraError(
        err.message || 'Camera permission denied. Allow camera access in Chrome settings.'
      );
    }
  };

  // 4. Calibrate Background Strip & Arm Beam
  const calibrateAndArm = () => {
    baselineStripRef.current = null; // Next frame captures fresh background baseline
    cooldownUntilRef.current = performance.now() + 800; // 0.8s settle delay
    setArmed(true);
    setLastResultBanner(null);
  };

  // 5. Handle Beam Break Event (Start or Finish)
  const handleBeamBreak = async (exactEpochMs: number) => {
    const currentRole = roleRef.current;
    const currentLane = laneRef.current;
    const gState = gateStateRef.current;

    if (currentRole === 'START') {
      const patch: Record<string, any> = {
        updated_at: new Date().toISOString(),
        track_distance_m: parseFloat(distanceRef.current) || 402.34,
      };
      if (currentLane === 1) {
        patch.lane_1_start_epoch_ms = exactEpochMs;
        patch.lane_1_status = 'RUNNING';
        patch.last_event = `OPTICAL START: Lane 1 Triggered`;
      } else {
        patch.lane_2_start_epoch_ms = exactEpochMs;
        patch.lane_2_status = 'RUNNING';
        patch.last_event = `OPTICAL START: Lane 2 Triggered`;
      }

      setLastResultBanner(`START BEAM TRIGGERED (Lane ${currentLane}) — Timer Running!`);
      await supabase.from('optical_gates').update(patch).eq('id', 1);
      await supabase
        .from('track_beams')
        .update({
          tree_state: 'GREEN',
          last_beam_event: `OPTICAL START BEAM — LANE ${currentLane}`,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);
    } else {
      // FINISH GATE: Subtract Start Epoch from Finish Epoch
      const startEpoch =
        currentLane === 1 ? gState?.lane_1_start_epoch_ms : gState?.lane_2_start_epoch_ms;
      const entryId = currentLane === 1 ? gState?.lane_1_entry_id : gState?.lane_2_entry_id;

      if (!startEpoch) {
        setLastResultBanner(
          `FINISH BEAM BROKEN (Lane ${currentLane}), but Start Gate has not triggered yet!`
        );
        return;
      }

      const elapsedMs = Math.max(100, Math.round(exactEpochMs - Number(startEpoch)));
      const elapsedSec = (elapsedMs / 1000).toFixed(3);
      const distM = parseFloat(distanceRef.current) || 402.34;
      const avgSpeedKmh = Number(((distM / (elapsedMs / 1000)) * 3.6).toFixed(1));

      const driver = entriesRef.current.find((d) => d.id === entryId);
      setLastResultBanner(
        `FINISH (Lane ${currentLane}): ${
          driver ? `#${driver.permanent_number} ${driver.full_name}` : 'Unassigned Car'
        } — ${elapsedSec}s (~${avgSpeedKmh} km/h)`
      );

      // Reset optical gate for next run
      const gatePatch: Record<string, any> = {
        updated_at: new Date().toISOString(),
        last_event: `OPTICAL FINISH (L${currentLane}): ${elapsedSec}s`,
      };
      if (currentLane === 1) {
        gatePatch.lane_1_start_epoch_ms = null;
        gatePatch.lane_1_status = 'FINISHED';
      } else {
        gatePatch.lane_2_start_epoch_ms = null;
        gatePatch.lane_2_status = 'FINISHED';
      }
      await supabase.from('optical_gates').update(gatePatch).eq('id', 1);

      // Save official run if a driver is assigned to this lane
      if (entryId) {
        await supabase.from('race_runs').insert([
          {
            entry_id: entryId,
            event_name: 'ZAP Optical Timing',
            event_date: computeTodaySast(),
            total_time_ms: elapsedMs,
            reaction_time_ms: 0,
            penalty_ms: 0,
            trap_speed_kmh: avgSpeedKmh,
            status_note: 'OK',
            is_valid: true,
          },
        ]);
        await supabase.from('race_entries').update({ track_status: 'finished' }).eq('id', entryId);
      }

      await supabase
        .from('track_beams')
        .update({
          tree_state: 'IDLE',
          last_beam_event: `OPTICAL FINISH L${currentLane}: ${elapsedSec}s`,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);
    }
  };

  // 6. Frame-by-Frame Optical Tripwire Loop
  const processVideoFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2) {
      requestAnimationFrame(processVideoFrame);
      return;
    }

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const w = 160;
    const h = 90;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;

    ctx.drawImage(video, 0, 0, w, h);

    // Sample a 4-pixel-wide vertical tripwire strip down the center of the frame
    const stripX = Math.floor(w / 2) - 2;
    const stripWidth = 4;
    const frameData = ctx.getImageData(stripX, 0, stripWidth, h).data;

    if (!baselineStripRef.current) {
      baselineStripRef.current = new Uint8ClampedArray(frameData);
    } else {
      let totalDiff = 0;
      const pixelCount = stripWidth * h;
      for (let i = 0; i < frameData.length; i += 4) {
        const dr = Math.abs(frameData[i] - baselineStripRef.current[i]);
        const dg = Math.abs(frameData[i + 1] - baselineStripRef.current[i + 1]);
        const db = Math.abs(frameData[i + 2] - baselineStripRef.current[i + 2]);
        totalDiff += (dr + dg + db) / 3;
      }

      const avgDelta = Math.round(totalDiff / pixelCount);
      setLiveDeltaScore(avgDelta);

      const nowPerf = performance.now();
      if (
        armedRef.current &&
        nowPerf > cooldownUntilRef.current &&
        avgDelta >= sensitivityRef.current
      ) {
        // Trigger! Lock out for 2.5 seconds so rear bumper doesn't double-trigger
        cooldownUntilRef.current = nowPerf + 2500;
        const exactSyncedEpochMs = Math.round(Date.now() + clockOffsetRef.current);
        handleBeamBreak(exactSyncedEpochMs);
      } else if (!armedRef.current) {
        // Gently adapt baseline when disarmed
        for (let i = 0; i < frameData.length; i++) {
          baselineStripRef.current[i] = Math.round(
            baselineStripRef.current[i] * 0.9 + frameData[i] * 0.1
          );
        }
      }
    }

    requestAnimationFrame(processVideoFrame);
  };

  const assignLaneDriver = async (targetLane: 1 | 2, entryId: string) => {
    setSelectedDriverId(entryId);
    const patch =
      targetLane === 1
        ? { lane_1_entry_id: entryId || null, updated_at: new Date().toISOString() }
        : { lane_2_entry_id: entryId || null, updated_at: new Date().toISOString() };
    await supabase.from('optical_gates').update(patch).eq('id', 1);
  };

  const activeLaneEntryId =
    lane === 1 ? gateState?.lane_1_entry_id || '' : gateState?.lane_2_entry_id || '';

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div>
          <span className="text-xs font-black uppercase tracking-widest text-amber-400">
            Android Camera Tripwire
          </span>
          <h1 className="text-2xl sm:text-3xl font-black uppercase mt-0.5">
            ZAP Optical Beam Gate
          </h1>
        </div>
        <button
          onClick={syncClock}
          className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-mono hover:border-amber-400"
        >
          Clock Sync: {clockOffsetMs >= 0 ? `+${clockOffsetMs}` : clockOffsetMs}ms
          {syncPingMs !== null ? ` (Ping ${syncPingMs}ms)` : ''}
        </button>
      </div>

      {/* Device Role, Lane & Distance Configuration */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
              1. Phone Position
            </label>
            <div className="grid grid-cols-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-black">
              <button
                type="button"
                onClick={() => setRole('START')}
                className={`py-2 rounded-lg transition ${
                  role === 'START' ? 'bg-amber-400 text-zinc-950' : 'text-zinc-400'
                }`}
              >
                START LINE
              </button>
              <button
                type="button"
                onClick={() => setRole('FINISH')}
                className={`py-2 rounded-lg transition ${
                  role === 'FINISH' ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400'
                }`}
              >
                FINISH LINE
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
              2. Track Lane
            </label>
            <div className="grid grid-cols-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-black">
              <button
                type="button"
                onClick={() => setLane(1)}
                className={`py-2 rounded-lg transition ${
                  lane === 1 ? 'bg-red-600 text-white' : 'text-zinc-400'
                }`}
              >
                LANE 1 (Main)
              </button>
              <button
                type="button"
                onClick={() => setLane(2)}
                className={`py-2 rounded-lg transition ${
                  lane === 2 ? 'bg-red-600 text-white' : 'text-zinc-400'
                }`}
              >
                LANE 2
              </button>
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
              3. Active Driver in Lane {lane}
            </label>
            <select
              value={activeLaneEntryId || selectedDriverId}
              onChange={(e) => assignLaneDriver(lane, e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-semibold"
            >
              <option value="">-- Select Driver for Lane {lane} --</option>
              {entries.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  #{entry.permanent_number} — {entry.full_name} ({entry.car_make} {entry.car_model})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
              4. Track Distance (Meters)
            </label>
            <div className="flex gap-2">
              <input
                type="number"
                step="0.01"
                value={distanceMeters}
                onChange={(e) => setDistanceMeters(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-mono font-bold"
              />
              <button
                type="button"
                onClick={() => setDistanceMeters('201.17')}
                className="px-2.5 py-2 rounded-xl bg-zinc-800 text-[11px] font-bold whitespace-nowrap"
              >
                1/8 Mi
              </button>
              <button
                type="button"
                onClick={() => setDistanceMeters('402.34')}
                className="px-2.5 py-2 rounded-xl bg-zinc-800 text-[11px] font-bold whitespace-nowrap"
              >
                1/4 Mi
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Live Camera Viewport & Laser Tripwire */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
        {cameraError && (
          <div className="p-3 rounded-xl bg-red-950 border border-red-500 text-red-200 text-xs">
            {cameraError}
          </div>
        )}

        {lastResultBanner && (
          <div className="p-4 rounded-xl bg-emerald-950 border border-emerald-500 text-emerald-300 text-sm font-black text-center">
            {lastResultBanner}
          </div>
        )}

        <div className="relative w-full aspect-video bg-zinc-950 rounded-xl overflow-hidden border-2 border-zinc-800 flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full h-full object-cover"
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* Vertical Optical Laser Line Overlay */}
          {cameraActive && (
            <>
              <div
                className={`absolute inset-y-0 left-1/2 -translate-x-1/2 w-1.5 transition-colors ${
                  armed
                    ? 'bg-red-500 shadow-[0_0_20px_rgba(239,68,68,0.95)]'
                    : 'bg-amber-400/70'
                }`}
              />
              <div className="absolute top-3 left-3 bg-zinc-950/85 px-3 py-1.5 rounded-lg text-xs font-mono border border-zinc-800">
                Motion Delta: <strong>{liveDeltaScore}</strong> / Trigger: <strong>{sensitivity}</strong>
              </div>
              <div className="absolute top-3 right-3">
                <span
                  className={`px-3 py-1 rounded-full text-xs font-black uppercase ${
                    armed ? 'bg-red-600 text-white animate-pulse' : 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {armed ? `${role} BEAM ARMED` : 'DISARMED'}
                </span>
              </div>
            </>
          )}

          {!cameraActive && (
            <button
              type="button"
              onClick={startCamera}
              className="px-6 py-3.5 rounded-xl bg-red-600 hover:bg-red-500 font-black uppercase tracking-wider text-sm transition"
            >
              Enable Rear Camera Tripwire
            </button>
          )}
        </div>

        {cameraActive && (
          <div className="space-y-4 pt-2">
            <div>
              <div className="flex justify-between text-xs text-zinc-400 mb-1">
                <span>Tripwire Threshold (Lower = More Sensitive)</span>
                <span className="font-mono font-bold text-white">{sensitivity}</span>
              </div>
              <input
                type="range"
                min="12"
                max="90"
                value={sensitivity}
                onChange={(e) => setSensitivity(Number(e.target.value))}
                className="w-full accent-red-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              {!armed ? (
                <button
                  type="button"
                  onClick={calibrateAndArm}
                  className="col-span-2 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-black uppercase tracking-wider transition"
                >
                  Calibrate Background & Arm {role} Gate
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={calibrateAndArm}
                    className="py-3 rounded-xl bg-amber-500 text-zinc-950 font-black uppercase text-xs tracking-wider"
                  >
                    Re-Calibrate Beam
                  </button>
                  <button
                    type="button"
                    onClick={() => setArmed(false)}
                    className="py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-black uppercase text-xs tracking-wider"
                  >
                    Disarm Gate
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
