'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

function computeTodaySast() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date());
}

function playTone(freq: number, durationMs: number) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.value = 0.25;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close();
    }, durationMs);
  } catch {}
}

export function OpticalGatePanel({ onRunRecorded }: { onRunRecorded?: () => void }) {
  const [role, setRole] = useState<'START' | 'FINISH'>('START');
  const [lane, setLane] = useState<1 | 2>(1);
  const [treeMode, setTreeMode] = useState<'SPORTSMAN' | 'PRO'>('SPORTSMAN');
  const [trapSpacingMeters, setTrapSpacingMeters] = useState<string>('2.00');
  const [sensitivity, setSensitivity] = useState<number>(35);
  const [armed, setArmed] = useState<boolean>(false);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [syncPingMs, setSyncPingMs] = useState<number | null>(null);

  const [entries, setEntries] = useState<any[]>([]);
  const [gateState, setGateState] = useState<any>(null);
  const [selectedDriverId, setSelectedDriverId] = useState<string>('');
  const [deltaA, setDeltaA] = useState<number>(0);
  const [deltaB, setDeltaB] = useState<number>(0);
  const [beamAState, setBeamAState] = useState<boolean>(false);
  const [beamBState, setBeamBState] = useState<boolean>(false);
  const [localTreeDisplay, setLocalTreeDisplay] = useState<string>('IDLE');
  const [lastResultBanner, setLastResultBanner] = useState<string | null>(null);

  // Refs for 60fps loop
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseStripARef = useRef<Uint8ClampedArray | null>(null);
  const baseStripBRef = useRef<Uint8ClampedArray | null>(null);

  const armedRef = useRef<boolean>(false);
  const sensitivityRef = useRef<number>(35);
  const roleRef = useRef<'START' | 'FINISH'>('START');
  const laneRef = useRef<1 | 2>(1);
  const treeModeRef = useRef<'SPORTSMAN' | 'PRO'>('SPORTSMAN');
  const clockOffsetRef = useRef<number>(0);
  const gateStateRef = useRef<any>(null);
  const entriesRef = useRef<any[]>([]);
  const trapSpacingRef = useRef<string>('2.00');
  const selectedDriverRef = useRef<string>('');

  // Start-line sequence state refs
  const startPhaseRef = useRef<'WAITING_STAGE' | 'TREE_RUNNING' | 'LAUNCHED' | 'COOLDOWN'>('WAITING_STAGE');
  const prevPreStageBrokenRef = useRef<boolean>(false);
  const prevStageBrokenRef = useRef<boolean>(false);
  const greenEpochRef = useRef<number | null>(null);
  const treeTimersRef = useRef<NodeJS.Timeout[]>([]);

  // Finish-line speed trap refs
  const finishTrapEntryEpochRef = useRef<number | null>(null);
  const finishCooldownUntilRef = useRef<number>(0);

  useEffect(() => { armedRef.current = armed; }, [armed]);
  useEffect(() => { sensitivityRef.current = sensitivity; }, [sensitivity]);
  useEffect(() => { roleRef.current = role; }, [role]);
  useEffect(() => { laneRef.current = lane; }, [lane]);
  useEffect(() => { treeModeRef.current = treeMode; }, [treeMode]);
  useEffect(() => { clockOffsetRef.current = clockOffsetMs; }, [clockOffsetMs]);
  useEffect(() => { gateStateRef.current = gateState; }, [gateState]);
  useEffect(() => { entriesRef.current = entries; }, [entries]);
  useEffect(() => { trapSpacingRef.current = trapSpacingMeters; }, [trapSpacingMeters]);
  useEffect(() => { selectedDriverRef.current = selectedDriverId; }, [selectedDriverId]);

  const clearTreeTimers = () => {
    treeTimersRef.current.forEach((t) => clearTimeout(t));
    treeTimersRef.current = [];
  };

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

  useEffect(() => {
    syncClock();

    Promise.all([
      supabase
        .from('race_entries')
        .select('id, permanent_number, full_name, car_make, car_model')
        .order('permanent_number', { ascending: true }),
      supabase.from('optical_gates').select('*').eq('id', 1).single(),
    ]).then(async ([{ data: entryList }, { data: gData }]) => {
      if (entryList) setEntries(entryList);
      if (gData) {
        setGateState(gData);
        if (gData.trap_spacing_m) setTrapSpacingMeters(String(gData.trap_spacing_m));

        if (!gData.lane_1_entry_id && entryList && entryList.length > 0) {
          const defaultId = entryList[0].id;
          setSelectedDriverId(defaultId);
          await supabase
            .from('optical_gates')
            .update({ lane_1_entry_id: defaultId, updated_at: new Date().toISOString() })
            .eq('id', 1);
        } else if (gData.lane_1_entry_id) {
          setSelectedDriverId(gData.lane_1_entry_id);
        }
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

    let wakeLock: any = null;
    if ('wakeLock' in navigator) {
      (navigator as any).wakeLock.request('screen').then((wl: any) => {
        wakeLock = wl;
      }).catch(() => {});
    }

    return () => {
      clearTreeTimers();
      supabase.removeChannel(channel);
      if (wakeLock) wakeLock.release().catch(() => {});
    };
  }, []);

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

  const calibrateAndArm = async () => {
    clearTreeTimers();
    baseStripARef.current = null;
    baseStripBRef.current = null;
    startPhaseRef.current = 'WAITING_STAGE';
    prevPreStageBrokenRef.current = false;
    prevStageBrokenRef.current = false;
    greenEpochRef.current = null;
    finishTrapEntryEpochRef.current = null;
    finishCooldownUntilRef.current = performance.now() + 800;

    setLocalTreeDisplay('ARMED');
    setArmed(true);
    setLastResultBanner(null);

    const currentLane = laneRef.current;
    await supabase
      .from('track_beams')
      .update({
        ...(currentLane === 1
          ? { lane_1_pre_stage: false, lane_1_stage: false }
          : { lane_2_pre_stage: false, lane_2_stage: false }),
        tree_state: 'IDLE',
        last_beam_event: `Optical Gate Armed — Waiting for Lane ${currentLane} Stage`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
  };

  // Automatic Christmas Tree Sequence once car breaks STAGE beam
  const startChristmasTreeSequence = () => {
    if (startPhaseRef.current !== 'WAITING_STAGE') return;
    startPhaseRef.current = 'TREE_RUNNING';
    greenEpochRef.current = null;
    clearTreeTimers();

    const currentLane = laneRef.current;
    const stepDelay = treeModeRef.current === 'PRO' ? 400 : 500;

    setLastResultBanner(`STAGED (Lane ${currentLane}) — Christmas Tree Activated!`);

    // Set driver status to 'on_track'
    const entryId =
      (currentLane === 1 ? gateStateRef.current?.lane_1_entry_id : gateStateRef.current?.lane_2_entry_id) ||
      selectedDriverRef.current;
    if (entryId) {
      supabase.from('race_entries').update({ track_status: 'on_track' }).eq('id', entryId);
    }

    if (treeModeRef.current === 'PRO') {
      // Pro Tree: All 3 ambers flash simultaneously, then 0.400s to Green
      setLocalTreeDisplay('AMBER_3');
      playTone(520, 180);
      supabase
        .from('track_beams')
        .update({ tree_state: 'AMBER_3', last_beam_event: 'PRO TREE — AMBERS ON', updated_at: new Date().toISOString() })
        .eq('id', 1);

      const tGreen = setTimeout(() => {
        const exactGreenEpoch = Math.round(Date.now() + clockOffsetRef.current);
        greenEpochRef.current = exactGreenEpoch;
        setLocalTreeDisplay('GREEN');
        playTone(880, 350);
        setLastResultBanner(`GREEN LIGHT! (Lane ${currentLane}) — GO!`);
        supabase
          .from('track_beams')
          .update({ tree_state: 'GREEN', last_beam_event: 'GREEN LIGHT — GO!', updated_at: new Date().toISOString() })
          .eq('id', 1);
      }, stepDelay);

      treeTimersRef.current = [tGreen];
    } else {
      // Sportsman Tree: Amber 1 -> Amber 2 -> Amber 3 -> Green (0.500s intervals)
      setLocalTreeDisplay('AMBER_1');
      playTone(440, 150);
      supabase
        .from('track_beams')
        .update({ tree_state: 'AMBER_1', last_beam_event: 'TREE — AMBER 1', updated_at: new Date().toISOString() })
        .eq('id', 1);

      const t2 = setTimeout(() => {
        setLocalTreeDisplay('AMBER_2');
        playTone(440, 150);
        supabase
          .from('track_beams')
          .update({ tree_state: 'AMBER_2', last_beam_event: 'TREE — AMBER 2', updated_at: new Date().toISOString() })
          .eq('id', 1);
      }, stepDelay);

      const t3 = setTimeout(() => {
        setLocalTreeDisplay('AMBER_3');
        playTone(440, 150);
        supabase
          .from('track_beams')
          .update({ tree_state: 'AMBER_3', last_beam_event: 'TREE — AMBER 3', updated_at: new Date().toISOString() })
          .eq('id', 1);
      }, stepDelay * 2);

      const tGreen = setTimeout(() => {
        const exactGreenEpoch = Math.round(Date.now() + clockOffsetRef.current);
        greenEpochRef.current = exactGreenEpoch;
        setLocalTreeDisplay('GREEN');
        playTone(880, 350);
        setLastResultBanner(`GREEN LIGHT! (Lane ${currentLane}) — GO!`);
        supabase
          .from('track_beams')
          .update({ tree_state: 'GREEN', last_beam_event: 'GREEN LIGHT — GO!', updated_at: new Date().toISOString() })
          .eq('id', 1);
      }, stepDelay * 3);

      treeTimersRef.current = [t2, t3, tGreen];
    }
  };

  // Called when car leaves the STAGE beam after tree starts
  const handleVehicleLaunch = async (leaveEpochMs: number) => {
    startPhaseRef.current = 'LAUNCHED';
    const currentLane = laneRef.current;
    const greenEpoch = greenEpochRef.current;

    // Red Light Foul if vehicle leaves STAGE before Green Light illuminates
    const isRedLight = !greenEpoch || leaveEpochMs < greenEpoch;
    const rtMs = greenEpoch ? leaveEpochMs - greenEpoch : -100;
    const rtSec = (rtMs / 1000).toFixed(3);

    if (isRedLight) {
      clearTreeTimers();
      setLocalTreeDisplay('RED_FOUL');
      playTone(220, 500);
      setLastResultBanner(`RED LIGHT FOUL (Lane ${currentLane}) — Left ${rtSec}s early!`);

      await supabase
        .from('optical_gates')
        .update({
          ...(currentLane === 1
            ? {
                lane_1_start_epoch_ms: leaveEpochMs,
                lane_1_rt_ms: rtMs,
                lane_1_foul: true,
                lane_1_status: 'RUNNING',
              }
            : {
                lane_2_start_epoch_ms: leaveEpochMs,
                lane_2_rt_ms: rtMs,
                lane_2_foul: true,
                lane_2_status: 'RUNNING',
              }),
          last_event: `RED LIGHT FOUL — LANE ${currentLane} (${rtSec}s)`,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);

      await supabase
        .from('track_beams')
        .update({
          ...(currentLane === 1
            ? { lane_1_pre_stage: false, lane_1_stage: false }
            : { lane_2_pre_stage: false, lane_2_stage: false }),
          tree_state: currentLane === 1 ? 'RED_LANE_1' : 'RED_LANE_2',
          last_beam_event: `FOUL — LANE ${currentLane} RED LIGHT (${rtSec}s)`,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);
    } else {
      setLastResultBanner(`LAUNCHED (Lane ${currentLane}) — RT: +${rtSec}s | Clock Running!`);

      await supabase
        .from('optical_gates')
        .update({
          ...(currentLane === 1
            ? {
                lane_1_start_epoch_ms: leaveEpochMs,
                lane_1_rt_ms: rtMs,
                lane_1_foul: false,
                lane_1_status: 'RUNNING',
              }
            : {
                lane_2_start_epoch_ms: leaveEpochMs,
                lane_2_rt_ms: rtMs,
                lane_2_foul: false,
                lane_2_status: 'RUNNING',
              }),
          last_event: `LANE ${currentLane} LAUNCHED (RT ${rtSec}s)`,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);

      await supabase
        .from('track_beams')
        .update({
          ...(currentLane === 1
            ? { lane_1_pre_stage: false, lane_1_stage: false }
            : { lane_2_pre_stage: false, lane_2_stage: false }),
          last_beam_event: `LANE ${currentLane} ON TRACK (RT ${rtSec}s)`,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);
    }
  };

  // Called on Finish Phone when car crosses Trap Beam B after Trap Beam A
  const handleFinishSpeedTrap = async (trapEntryEpochMs: number, trapExitEpochMs: number) => {
    const currentLane = laneRef.current;
    const gState = gateStateRef.current;

    const startEpoch =
      currentLane === 1 ? gState?.lane_1_start_epoch_ms : gState?.lane_2_start_epoch_ms;
    const rtMs = currentLane === 1 ? gState?.lane_1_rt_ms || 0 : gState?.lane_2_rt_ms || 0;
    const isFoul = currentLane === 1 ? Boolean(gState?.lane_1_foul) : Boolean(gState?.lane_2_foul);
    const entryId =
      (currentLane === 1 ? gState?.lane_1_entry_id : gState?.lane_2_entry_id) ||
      selectedDriverRef.current;

    // Actual finish-line trap speed across the 2 optical beams
    const trapDeltaSec = Math.max(0.008, (trapExitEpochMs - trapEntryEpochMs) / 1000);
    const spacingM = parseFloat(trapSpacingRef.current) || 2.0;
    const actualTrapSpeedKmh = Number(((spacingM / trapDeltaSec) * 3.6).toFixed(1));

    if (!startEpoch) {
      setLastResultBanner(
        `FINISH TRAP SPEED (Lane ${currentLane}): ${actualTrapSpeedKmh} km/h (Start Gate had no active run)`
      );
      return;
    }

    const elapsedMs = Math.max(100, Math.round(trapExitEpochMs - Number(startEpoch)));
    const elapsedSec = (elapsedMs / 1000).toFixed(3);
    const statusNote = isFoul ? 'RED LIGHT' : 'OK';

    playTone(980, 300);
    const driver = entriesRef.current.find((d) => d.id === entryId);
    setLastResultBanner(
      `FINISH (Lane ${currentLane}): ${
        driver ? `#${driver.permanent_number} ${driver.full_name}` : 'Car'
      } — ${elapsedSec}s @ ${actualTrapSpeedKmh} km/h (${statusNote})`
    );

    const gatePatch: Record<string, any> = {
      updated_at: new Date().toISOString(),
      last_event: `FINISH L${currentLane}: ${elapsedSec}s @ ${actualTrapSpeedKmh} km/h`,
    };
    if (currentLane === 1) {
      gatePatch.lane_1_start_epoch_ms = null;
      gatePatch.lane_1_foul = false;
      gatePatch.lane_1_status = 'FINISHED';
    } else {
      gatePatch.lane_2_start_epoch_ms = null;
      gatePatch.lane_2_foul = false;
      gatePatch.lane_2_status = 'FINISHED';
    }
    await supabase.from('optical_gates').update(gatePatch).eq('id', 1);

    if (entryId) {
      await supabase.from('race_runs').insert([
        {
          entry_id: entryId,
          event_name: 'ZAP Optical Timing',
          event_date: computeTodaySast(),
          total_time_ms: elapsedMs,
          reaction_time_ms: Math.max(0, rtMs),
          penalty_ms: 0,
          trap_speed_kmh: actualTrapSpeedKmh,
          status_note: statusNote,
          is_valid: !isFoul,
        },
      ]);
      await supabase.from('race_entries').update({ track_status: 'finished' }).eq('id', entryId);
      if (onRunRecorded) onRunRecorded();
    }

    await supabase
      .from('track_beams')
      .update({
        tree_state: 'IDLE',
        last_beam_event: `FINISH L${currentLane}: ${elapsedSec}s @ ${actualTrapSpeedKmh} km/h`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
  };

  // Dual-Beam 60FPS Frame Processor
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

    // Beam A at 30% width (x=48), Beam B at 70% width (x=112)
    const stripWidth = 4;
    const dataA = ctx.getImageData(46, 0, stripWidth, h).data;
    const dataB = ctx.getImageData(110, 0, stripWidth, h).data;

    if (!baseStripARef.current || !baseStripBRef.current) {
      baseStripARef.current = new Uint8ClampedArray(dataA);
      baseStripBRef.current = new Uint8ClampedArray(dataB);
    } else {
      const calcDelta = (curr: Uint8ClampedArray, base: Uint8ClampedArray) => {
        let sum = 0;
        const pixels = stripWidth * h;
        for (let i = 0; i < curr.length; i += 4) {
          sum +=
            (Math.abs(curr[i] - base[i]) +
              Math.abs(curr[i + 1] - base[i + 1]) +
              Math.abs(curr[i + 2] - base[i + 2])) /
            3;
        }
        return Math.round(sum / pixels);
      };

      const dA = calcDelta(dataA, baseStripARef.current);
      const dB = calcDelta(dataB, baseStripBRef.current);
      setDeltaA(dA);
      setDeltaB(dB);

      const brokenA = dA >= sensitivityRef.current;
      const brokenB = dB >= sensitivityRef.current;
      setBeamAState(brokenA);
      setBeamBState(brokenB);

      const nowPerf = performance.now();
      const syncedEpoch = Math.round(Date.now() + clockOffsetRef.current);

      if (armedRef.current && nowPerf > finishCooldownUntilRef.current) {
        if (roleRef.current === 'START') {
          const currentLane = laneRef.current;

          // Update Pre-Stage beam telemetry when Beam A changes
          if (brokenA !== prevPreStageBrokenRef.current && startPhaseRef.current === 'WAITING_STAGE') {
            prevPreStageBrokenRef.current = brokenA;
            supabase
              .from('track_beams')
              .update({
                ...(currentLane === 1
                  ? { lane_1_pre_stage: brokenA }
                  : { lane_2_pre_stage: brokenA }),
                last_beam_event: brokenA
                  ? `Lane ${currentLane} Pre-Stage Broken`
                  : `Lane ${currentLane} Pre-Stage Clear`,
                updated_at: new Date().toISOString(),
              })
              .eq('id', 1);
          }

          // Stage beam (Beam B) transitions
          if (brokenB !== prevStageBrokenRef.current) {
            prevStageBrokenRef.current = brokenB;

            if (brokenB && startPhaseRef.current === 'WAITING_STAGE') {
              // Car entered STAGE beam -> Light Stage & Start Christmas Tree
              supabase
                .from('track_beams')
                .update({
                  ...(currentLane === 1
                    ? { lane_1_stage: true }
                    : { lane_2_stage: true }),
                  updated_at: new Date().toISOString(),
                })
                .eq('id', 1);
              startChristmasTreeSequence();
            } else if (!brokenB && startPhaseRef.current === 'TREE_RUNNING') {
              // Car left STAGE beam -> Launch (either valid RT after Green or Red Light Foul!)
              handleVehicleLaunch(syncedEpoch);
            }
          }
        } else {
          // FINISH LINE PHONE: Dual-Beam True Trap Speed Measurement
          if (brokenA && !finishTrapEntryEpochRef.current) {
            finishTrapEntryEpochRef.current = syncedEpoch;
          } else if (brokenB && finishTrapEntryEpochRef.current) {
            const entryEpoch = finishTrapEntryEpochRef.current;
            finishTrapEntryEpochRef.current = null;
            finishCooldownUntilRef.current = nowPerf + 3000;
            handleFinishSpeedTrap(entryEpoch, syncedEpoch);
          }
        }
      } else if (!armedRef.current) {
        for (let i = 0; i < dataA.length; i++) {
          baseStripARef.current[i] = Math.round(baseStripARef.current[i] * 0.9 + dataA[i] * 0.1);
          baseStripBRef.current[i] = Math.round(baseStripBRef.current[i] * 0.9 + dataB[i] * 0.1);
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
    <div className="bg-zinc-900 border-2 border-amber-500/50 rounded-2xl p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
        <div>
          <span className="text-[11px] font-black uppercase tracking-widest text-amber-400">
            Trackmate-Style Optical Staging, Tree & Speed Trap
          </span>
          <h3 className="text-xl font-black uppercase">ZAP Optical Beam Gate</h3>
        </div>
        <button
          type="button"
          onClick={syncClock}
          className="px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-700 text-xs font-mono hover:border-amber-400"
        >
          Clock Sync: {clockOffsetMs >= 0 ? `+${clockOffsetMs}` : clockOffsetMs}ms
          {syncPingMs !== null ? ` (Ping ${syncPingMs}ms)` : ''}
        </button>
      </div>

      {/* Role & Lane Selection */}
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
              START + TREE
            </button>
            <button
              type="button"
              onClick={() => setRole('FINISH')}
              className={`py-2 rounded-lg transition ${
                role === 'FINISH' ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400'
              }`}
            >
              FINISH TRAP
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
              LANE 1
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

      {/* Driver Assignment & Tree/Trap Configuration */}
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

        {role === 'START' ? (
          <div>
            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
              4. Auto-Tree Countdown Mode
            </label>
            <div className="grid grid-cols-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-black">
              <button
                type="button"
                onClick={() => setTreeMode('SPORTSMAN')}
                className={`py-2 rounded-lg transition ${
                  treeMode === 'SPORTSMAN' ? 'bg-red-600 text-white' : 'text-zinc-400'
                }`}
              >
                .500 Full Tree
              </button>
              <button
                type="button"
                onClick={() => setTreeMode('PRO')}
                className={`py-2 rounded-lg transition ${
                  treeMode === 'PRO' ? 'bg-red-600 text-white' : 'text-zinc-400'
                }`}
              >
                .400 Pro Tree
              </button>
            </div>
          </div>
        ) : (
          <div>
            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
              4. Finish Speed Trap Width (Meters)
            </label>
            <div className="flex gap-2">
              <input
                type="number"
                step="0.1"
                value={trapSpacingMeters}
                onChange={(e) => setTrapSpacingMeters(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-mono font-bold"
              />
              <button
                type="button"
                onClick={() => setTrapSpacingMeters('1.50')}
                className="px-2.5 py-2 rounded-xl bg-zinc-800 text-[11px] font-bold"
              >
                1.5m
              </button>
              <button
                type="button"
                onClick={() => setTrapSpacingMeters('2.00')}
                className="px-2.5 py-2 rounded-xl bg-zinc-800 text-[11px] font-bold"
              >
                2.0m
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Live Visual Christmas Tree Display (Shown on Start Phone) */}
      {role === 'START' && (
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold">
            <span
              className={`px-2 py-1 rounded ${
                beamAState ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-900 text-zinc-500'
              }`}
            >
              PRE-STAGE
            </span>
            <span
              className={`px-2 py-1 rounded ${
                beamBState ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-900 text-zinc-500'
              }`}
            >
              STAGE
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`w-5 h-5 rounded-full ${
                localTreeDisplay === 'AMBER_1' || localTreeDisplay === 'AMBER_3'
                  ? 'bg-amber-400 shadow-md shadow-amber-400'
                  : 'bg-zinc-800'
              }`}
            />
            <span
              className={`w-5 h-5 rounded-full ${
                localTreeDisplay === 'AMBER_2' || localTreeDisplay === 'AMBER_3'
                  ? 'bg-amber-400 shadow-md shadow-amber-400'
                  : 'bg-zinc-800'
              }`}
            />
            <span
              className={`w-5 h-5 rounded-full ${
                localTreeDisplay === 'AMBER_3' ? 'bg-amber-400 shadow-md shadow-amber-400' : 'bg-zinc-800'
              }`}
            />
            <span
              className={`w-6 h-6 rounded-full ${
                localTreeDisplay === 'GREEN' ? 'bg-emerald-500 shadow-md shadow-emerald-500' : 'bg-zinc-800'
              }`}
            />
            <span
              className={`w-6 h-6 rounded-full ${
                localTreeDisplay === 'RED_FOUL' ? 'bg-red-600 shadow-md shadow-red-600' : 'bg-zinc-800'
              }`}
            />
          </div>
        </div>
      )}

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

      {/* Dual-Beam Camera Tripwire Viewport */}
      <div className="relative w-full aspect-video bg-zinc-950 rounded-xl overflow-hidden border-2 border-zinc-800 flex items-center justify-center">
        <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
        <canvas ref={canvasRef} className="hidden" />

        {cameraActive && (
          <>
            {/* Beam A (Left: Pre-Stage or Speed Trap Entry) */}
            <div
              style={{ left: '30%' }}
              className={`absolute inset-y-0 -translate-x-1/2 w-1.5 transition-colors ${
                beamAState
                  ? 'bg-amber-400 shadow-[0_0_18px_rgba(251,191,36,0.95)]'
                  : armed
                  ? 'bg-red-500/80'
                  : 'bg-zinc-500/60'
              }`}
            >
              <span className="absolute bottom-2 left-2 bg-zinc-950/90 text-[9px] font-black px-1.5 py-0.5 rounded whitespace-nowrap">
                {role === 'START' ? 'PRE-STAGE' : 'TRAP IN'}
              </span>
            </div>

            {/* Beam B (Right: Stage or Speed Trap Exit) */}
            <div
              style={{ left: '70%' }}
              className={`absolute inset-y-0 -translate-x-1/2 w-1.5 transition-colors ${
                beamBState
                  ? 'bg-emerald-400 shadow-[0_0_18px_rgba(52,211,153,0.95)]'
                  : armed
                  ? 'bg-red-500/80'
                  : 'bg-zinc-500/60'
              }`}
            >
              <span className="absolute bottom-2 right-2 bg-zinc-950/90 text-[9px] font-black px-1.5 py-0.5 rounded whitespace-nowrap">
                {role === 'START' ? 'STAGE' : 'TRAP OUT'}
              </span>
            </div>

            <div className="absolute top-2.5 inset-x-2.5 flex flex-wrap items-center justify-between gap-1.5 pointer-events-none">
              <div className="bg-zinc-950/90 px-2.5 py-1 rounded-lg text-[10px] font-mono border border-zinc-800">
                A:<strong>{deltaA}</strong> B:<strong>{deltaB}</strong> (Trig:{sensitivity})
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                  armed ? 'bg-red-600 text-white animate-pulse' : 'bg-zinc-800 text-zinc-300'
                }`}
              >
                {armed ? `${role} ARMED` : 'DISARMED'}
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
            Enable Dual-Beam Camera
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
                Calibrate & Arm {role} Gate
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={calibrateAndArm}
                  className="py-3 rounded-xl bg-amber-500 text-zinc-950 font-black uppercase text-xs tracking-wider"
                >
                  Re-Calibrate Beams
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearTreeTimers();
                    setArmed(false);
                    setLocalTreeDisplay('IDLE');
                  }}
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
  );
}
