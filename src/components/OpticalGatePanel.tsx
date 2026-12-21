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
  const [trackFormat, setTrackFormat] = useState<'SINGLE' | 'DUAL'>('DUAL');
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
  const [lane1DriverId, setLane1DriverId] = useState<string>('');
  const [lane2DriverId, setLane2DriverId] = useState<string>('');

  const [deltaL1A, setDeltaL1A] = useState<number>(0);
  const [deltaL1B, setDeltaL1B] = useState<number>(0);
  const [deltaL2A, setDeltaL2A] = useState<number>(0);
  const [deltaL2B, setDeltaL2B] = useState<number>(0);

  const [beamL1A, setBeamL1A] = useState<boolean>(false);
  const [beamL1B, setBeamL1B] = useState<boolean>(false);
  const [beamL2A, setBeamL2A] = useState<boolean>(false);
  const [beamL2B, setBeamL2B] = useState<boolean>(false);

  const [localTreeDisplay, setLocalTreeDisplay] = useState<string>('IDLE');
  const [lastResultBanner, setLastResultBanner] = useState<string | null>(null);
  const [lastSnapshots, setLastSnapshots] = useState<{ lane: number; url: string }[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const monitorChannelRef = useRef<any>(null);
  const lastPreviewSentRef = useRef<number>(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Baselines for Lane 1 (Top half) and Lane 2 (Bottom half)
  const baseL1ARef = useRef<Uint8ClampedArray | null>(null);
  const baseL1BRef = useRef<Uint8ClampedArray | null>(null);
  const baseL2ARef = useRef<Uint8ClampedArray | null>(null);
  const baseL2BRef = useRef<Uint8ClampedArray | null>(null);

  const armedRef = useRef<boolean>(false);
  const sensitivityRef = useRef<number>(35);
  const roleRef = useRef<'START' | 'FINISH'>('START');
  const formatRef = useRef<'SINGLE' | 'DUAL'>('DUAL');
  const laneRef = useRef<1 | 2>(1);
  const treeModeRef = useRef<'SPORTSMAN' | 'PRO'>('SPORTSMAN');
  const clockOffsetRef = useRef<number>(0);
  const gateStateRef = useRef<any>(null);
  const entriesRef = useRef<any[]>([]);
  const trapSpacingRef = useRef<string>('2.00');
  const lane1DriverRef = useRef<string>('');
  const lane2DriverRef = useRef<string>('');
  const activePairIdRef = useRef<string>('');

  // Start-line sequence refs (per lane)
  const startPhaseL1Ref = useRef<'WAITING_STAGE' | 'TREE_RUNNING' | 'LAUNCHED'>('WAITING_STAGE');
  const startPhaseL2Ref = useRef<'WAITING_STAGE' | 'TREE_RUNNING' | 'LAUNCHED'>('WAITING_STAGE');
  const prevPreStageL1Ref = useRef<boolean>(false);
  const prevStageL1Ref = useRef<boolean>(false);
  const prevPreStageL2Ref = useRef<boolean>(false);
  const prevStageL2Ref = useRef<boolean>(false);
  const greenEpochRef = useRef<number | null>(null);
  const treeTimersRef = useRef<NodeJS.Timeout[]>([]);

  // Finish-line speed trap refs (independent per lane)
  const trapEntryL1Ref = useRef<number | null>(null);
  const trapEntryL2Ref = useRef<number | null>(null);
  const cooldownL1UntilRef = useRef<number>(0);
  const cooldownL2UntilRef = useRef<number>(0);

  useEffect(() => { armedRef.current = armed; }, [armed]);
  useEffect(() => { sensitivityRef.current = sensitivity; }, [sensitivity]);
  useEffect(() => { roleRef.current = role; }, [role]);
  useEffect(() => { formatRef.current = trackFormat; }, [trackFormat]);
  useEffect(() => { laneRef.current = lane; }, [lane]);
  useEffect(() => { treeModeRef.current = treeMode; }, [treeMode]);
  useEffect(() => { clockOffsetRef.current = clockOffsetMs; }, [clockOffsetMs]);
  useEffect(() => { gateStateRef.current = gateState; }, [gateState]);
  useEffect(() => { entriesRef.current = entries; }, [entries]);
  useEffect(() => { trapSpacingRef.current = trapSpacingMeters; }, [trapSpacingMeters]);
  useEffect(() => { lane1DriverRef.current = lane1DriverId; }, [lane1DriverId]);
  useEffect(() => { lane2DriverRef.current = lane2DriverId; }, [lane2DriverId]);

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
        bestOffset = data.server_epoch_ms - (localBefore + rtt / 2);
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
        if (gData.lane_1_entry_id) setLane1DriverId(gData.lane_1_entry_id);
        else if (entryList && entryList.length > 0) {
          setLane1DriverId(entryList[0].id);
          await supabase.from('optical_gates').update({ lane_1_entry_id: entryList[0].id }).eq('id', 1);
        }
        if (gData.lane_2_entry_id) setLane2DriverId(gData.lane_2_entry_id);
        else if (entryList && entryList.length > 1) {
          setLane2DriverId(entryList[1].id);
          await supabase.from('optical_gates').update({ lane_2_entry_id: entryList[1].id }).eq('id', 1);
        }
      }
    });

    const monCh = supabase.channel('zap-optical-monitor', {
      config: { broadcast: { self: true } },
    });
    monCh
      .on('broadcast', { event: 'gate-command' }, ({ payload }) => {
        if (!payload) return;
        const matchesRole = payload.role === roleRef.current;
        const matchesLane = formatRef.current === 'DUAL' || payload.lane === laneRef.current;
        if (matchesRole && matchesLane) {
          if (payload.action === 'ARM') {
            calibrateAndArm();
          } else if (payload.action === 'DISARM') {
            clearTreeTimers();
            setArmed(false);
            setLocalTreeDisplay('IDLE');
          }
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          monitorChannelRef.current = monCh;
        }
      });

    const channel = supabase
      .channel('optical-gates-sync')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'optical_gates', filter: 'id=eq.1' },
        (payload) => setGateState(payload.new)
      )
      .subscribe();

    let wakeLock: any = null;
    if ('wakeLock' in navigator) {
      (navigator as any).wakeLock.request('screen').then((wl: any) => (wakeLock = wl)).catch(() => {});
    }
    return () => {
      clearTreeTimers();
      supabase.removeChannel(channel);
      if (monitorChannelRef.current) supabase.removeChannel(monitorChannelRef.current);
      if (wakeLock) wakeLock.release().catch(() => {});
    };
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 60, min: 30 } },
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraActive(true);
        requestAnimationFrame(processVideoFrame);
      }
    } catch (err: any) {
      setCameraError(err.message || 'Camera permission denied.');
    }
  };

  const calibrateAndArm = async () => {
    clearTreeTimers();
    baseL1ARef.current = null;
    baseL1BRef.current = null;
    baseL2ARef.current = null;
    baseL2BRef.current = null;

    startPhaseL1Ref.current = 'WAITING_STAGE';
    startPhaseL2Ref.current = 'WAITING_STAGE';
    prevPreStageL1Ref.current = false;
    prevStageL1Ref.current = false;
    prevPreStageL2Ref.current = false;
    prevStageL2Ref.current = false;
    greenEpochRef.current = null;
    trapEntryL1Ref.current = null;
    trapEntryL2Ref.current = null;

    const settleUntil = performance.now() + 800;
    cooldownL1UntilRef.current = settleUntil;
    cooldownL2UntilRef.current = settleUntil;
    activePairIdRef.current = `PAIR-${Date.now()}`;

    setLocalTreeDisplay('ARMED');
    setArmed(true);
    setLastResultBanner(null);
    setLastSnapshots([]);

    await supabase
      .from('track_beams')
      .update({
        lane_1_pre_stage: false,
        lane_1_stage: false,
        lane_2_pre_stage: false,
        lane_2_stage: false,
        tree_state: 'IDLE',
        last_beam_event: `Optical Gate Armed (${formatRef.current === 'DUAL' ? '2-Lane Split' : `Lane ${laneRef.current}`})`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
  };

  const captureAndUploadFinishSnapshot = async (params: {
    targetLane: 1 | 2;
    isDual: boolean;
    driverLabel: string;
    carLabel: string;
    elapsedSec: string;
    speedKmh: number;
    rtSec: string;
    statusNote: string;
    dateStr: string;
  }): Promise<string | null> => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return null;
    try {
      const snapCanvas = document.createElement('canvas');
      const w = 960;
      const h = 540;
      snapCanvas.width = w;
      snapCanvas.height = h;
      const ctx = snapCanvas.getContext('2d');
      if (!ctx) return null;

      // 1. Cinematic GT-style contrast & saturation boost on camera frame
      ctx.save();
      ctx.filter = 'contrast(1.14) saturate(1.22) brightness(1.02)';
      ctx.drawImage(video, 0, 0, w, h);
      ctx.restore();

      // 2. Subtle horizontal speed-motion streaks across background
      ctx.save();
      ctx.globalAlpha = 0.08;
      ctx.drawImage(video, -18, 0, w + 36, h);
      ctx.restore();

      // 3. Dim inactive lane if in 2-Lane Split mode
      if (params.isDual) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
        if (params.targetLane === 1) {
          ctx.fillRect(0, Math.round(h / 2), w, Math.round(h / 2));
        } else {
          ctx.fillRect(0, 0, w, Math.round(h / 2));
        }
      }

      // 4. Studio radial vignette for console-replay depth
      const vignette = ctx.createRadialGradient(w / 2, h / 2, w * 0.28, w / 2, h / 2, w * 0.72);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(0,0,0,0.58)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, w, h);

      // 5. Glowing emerald/gold finish laser beam line
      const laserX = Math.round(w * 0.7);
      const laserGrad = ctx.createLinearGradient(laserX - 12, 0, laserX + 12, 0);
      laserGrad.addColorStop(0, 'rgba(16, 185, 129, 0)');
      laserGrad.addColorStop(0.5, 'rgba(52, 211, 153, 0.85)');
      laserGrad.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.fillStyle = laserGrad;
      ctx.fillRect(laserX - 12, 0, 24, h);

      // 6. GT-Style Top Broadcast Header Bar
      ctx.fillStyle = 'rgba(10, 12, 16, 0.78)';
      ctx.fillRect(24, 22, 340, 34);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(24, 22, 5, 34);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 13px sans-serif';
      ctx.fillText('ZAP TIMING // PHOTO FINISH REPLAY', 38, 44);

      ctx.fillStyle = 'rgba(10, 12, 16, 0.78)';
      ctx.fillRect(w - 170, 22, 146, 34);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '900 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`LANE ${params.targetLane} OFFICIAL`, w - 97, 44);
      ctx.textAlign = 'left';

      // 7. GT-Style Lower-Third Translucent Telemetry HUD
      const hudY = h - 104;
      const hudH = 82;
      const hudGrad = ctx.createLinearGradient(24, hudY, w - 24, hudY);
      hudGrad.addColorStop(0, 'rgba(9, 11, 15, 0.90)');
      hudGrad.addColorStop(0.65, 'rgba(15, 18, 24, 0.82)');
      hudGrad.addColorStop(1, 'rgba(9, 11, 15, 0.92)');
      ctx.fillStyle = hudGrad;
      ctx.fillRect(24, hudY, w - 48, hudH);

      // Sleek top metallic hairline & left gold/red accent bar
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.fillRect(24, hudY, w - 48, 1.5);
      ctx.fillStyle = params.statusNote === 'OK' ? '#fbbf24' : '#ef4444';
      ctx.fillRect(24, hudY, 6, hudH);

      // Driver Name & Car Specs (Clean GT uppercase tracking)
      ctx.fillStyle = '#ffffff';
      ctx.font = 'italic 900 24px sans-serif';
      ctx.fillText(params.driverLabel.toUpperCase(), 44, hudY + 36);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 13px monospace';
      ctx.fillText(`${params.carLabel.toUpperCase()}   |   RT +${params.rtSec}S   |   ${params.dateStr}`, 44, hudY + 62);

      // Official Elapsed Time & Trap Speed on Right
      ctx.textAlign = 'right';
      ctx.fillStyle = params.statusNote === 'OK' ? '#34d399' : '#f87171';
      ctx.font = 'italic 900 34px monospace';
      ctx.fillText(`${params.elapsedSec}s`, w - 44, hudY + 39);

      ctx.fillStyle = '#fbbf24';
      ctx.font = '800 14px monospace';
      ctx.fillText(`${params.speedKmh} KM/H   [${params.statusNote}]`, w - 44, hudY + 63);
      ctx.textAlign = 'left';

      const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.72);
      const blob: Blob | null = await new Promise((resolve) => snapCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82));
      if (blob) {
        const fileName = `finish-L${params.targetLane}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;
        const { error: uploadErr } = await supabase.storage.from('finish-photos').upload(fileName, blob, { contentType: 'image/jpeg' });
        if (!uploadErr) {
          const { data: pub } = supabase.storage.from('finish-photos').getPublicUrl(fileName);
          return pub.publicUrl;
        }
      }
      return dataUrl;
    } catch {
      return null;
    }
  };

  const startChristmasTreeSequence = (triggerLane: 1 | 2) => {
    const phaseRef = triggerLane === 1 ? startPhaseL1Ref : startPhaseL2Ref;
    if (phaseRef.current !== 'WAITING_STAGE') return;

    // If tree is already counting down from the other lane staging first, just mark this lane ready
    if (treeTimersRef.current.length > 0) {
      phaseRef.current = 'TREE_RUNNING';
      return;
    }

    startPhaseL1Ref.current = 'TREE_RUNNING';
    if (formatRef.current === 'DUAL') {
      startPhaseL2Ref.current = 'TREE_RUNNING';
    }
    greenEpochRef.current = null;
    clearTreeTimers();

    const stepDelay = treeModeRef.current === 'PRO' ? 400 : 500;
    setLastResultBanner(`STAGED (Lane ${triggerLane}) — Christmas Tree Activated!`);

    const e1 = gateStateRef.current?.lane_1_entry_id || lane1DriverRef.current;
    const e2 = gateStateRef.current?.lane_2_entry_id || lane2DriverRef.current;
    if (e1) supabase.from('race_entries').update({ track_status: 'on_track' }).eq('id', e1);
    if (formatRef.current === 'DUAL' && e2) supabase.from('race_entries').update({ track_status: 'on_track' }).eq('id', e2);

    if (treeModeRef.current === 'PRO') {
      setLocalTreeDisplay('AMBER_3');
      playTone(520, 180);
      supabase.from('track_beams').update({ tree_state: 'AMBER_3', last_beam_event: 'PRO TREE — AMBERS ON', updated_at: new Date().toISOString() }).eq('id', 1);

      const tGreen = setTimeout(() => {
        greenEpochRef.current = Math.round(Date.now() + clockOffsetRef.current);
        setLocalTreeDisplay('GREEN');
        playTone(880, 350);
        setLastResultBanner('GREEN LIGHT! — GO!');
        supabase.from('track_beams').update({ tree_state: 'GREEN', last_beam_event: 'GREEN LIGHT — GO!', updated_at: new Date().toISOString() }).eq('id', 1);
      }, stepDelay);
      treeTimersRef.current = [tGreen];
    } else {
      setLocalTreeDisplay('AMBER_1');
      playTone(440, 150);
      supabase.from('track_beams').update({ tree_state: 'AMBER_1', last_beam_event: 'TREE — AMBER 1', updated_at: new Date().toISOString() }).eq('id', 1);

      const t2 = setTimeout(() => {
        setLocalTreeDisplay('AMBER_2');
        playTone(440, 150);
        supabase.from('track_beams').update({ tree_state: 'AMBER_2', last_beam_event: 'TREE — AMBER 2', updated_at: new Date().toISOString() }).eq('id', 1);
      }, stepDelay);

      const t3 = setTimeout(() => {
        setLocalTreeDisplay('AMBER_3');
        playTone(440, 150);
        supabase.from('track_beams').update({ tree_state: 'AMBER_3', last_beam_event: 'TREE — AMBER 3', updated_at: new Date().toISOString() }).eq('id', 1);
      }, stepDelay * 2);

      const tGreen = setTimeout(() => {
        greenEpochRef.current = Math.round(Date.now() + clockOffsetRef.current);
        setLocalTreeDisplay('GREEN');
        playTone(880, 350);
        setLastResultBanner('GREEN LIGHT! — GO!');
        supabase.from('track_beams').update({ tree_state: 'GREEN', last_beam_event: 'GREEN LIGHT — GO!', updated_at: new Date().toISOString() }).eq('id', 1);
      }, stepDelay * 3);

      treeTimersRef.current = [t2, t3, tGreen];
    }
  };

  const handleVehicleLaunch = async (targetLane: 1 | 2, leaveEpochMs: number) => {
    if (targetLane === 1) startPhaseL1Ref.current = 'LAUNCHED';
    else startPhaseL2Ref.current = 'LAUNCHED';

    const greenEpoch = greenEpochRef.current;
    const isRedLight = !greenEpoch || leaveEpochMs < greenEpoch;
    const rtMs = greenEpoch ? leaveEpochMs - greenEpoch : -100;
    const rtSec = (rtMs / 1000).toFixed(3);

    if (isRedLight) {
      setLocalTreeDisplay('RED_FOUL');
      playTone(220, 500);
      setLastResultBanner(`RED LIGHT FOUL (Lane ${targetLane}) — Left ${rtSec}s early!`);

      await supabase.from('optical_gates').update({
        ...(targetLane === 1
          ? { lane_1_start_epoch_ms: leaveEpochMs, lane_1_rt_ms: rtMs, lane_1_foul: true, lane_1_status: 'RUNNING' }
          : { lane_2_start_epoch_ms: leaveEpochMs, lane_2_rt_ms: rtMs, lane_2_foul: true, lane_2_status: 'RUNNING' }),
        last_event: `RED LIGHT FOUL — LANE ${targetLane} (${rtSec}s)`,
        updated_at: new Date().toISOString(),
      }).eq('id', 1);

      await supabase.from('track_beams').update({
        ...(targetLane === 1 ? { lane_1_pre_stage: false, lane_1_stage: false } : { lane_2_pre_stage: false, lane_2_stage: false }),
        tree_state: targetLane === 1 ? 'RED_LANE_1' : 'RED_LANE_2',
        last_beam_event: `FOUL — LANE ${targetLane} RED LIGHT (${rtSec}s)`,
        updated_at: new Date().toISOString(),
      }).eq('id', 1);
    } else {
      setLastResultBanner(`LAUNCHED (Lane ${targetLane}) — RT: +${rtSec}s | Clock Running!`);

      await supabase.from('optical_gates').update({
        ...(targetLane === 1
          ? { lane_1_start_epoch_ms: leaveEpochMs, lane_1_rt_ms: rtMs, lane_1_foul: false, lane_1_status: 'RUNNING' }
          : { lane_2_start_epoch_ms: leaveEpochMs, lane_2_rt_ms: rtMs, lane_2_foul: false, lane_2_status: 'RUNNING' }),
        last_event: `LANE ${targetLane} LAUNCHED (RT ${rtSec}s)`,
        updated_at: new Date().toISOString(),
      }).eq('id', 1);

      await supabase.from('track_beams').update({
        ...(targetLane === 1 ? { lane_1_pre_stage: false, lane_1_stage: false } : { lane_2_pre_stage: false, lane_2_stage: false }),
        last_beam_event: `LANE ${targetLane} ON TRACK (RT ${rtSec}s)`,
        updated_at: new Date().toISOString(),
      }).eq('id', 1);
    }
  };

  const handleFinishSpeedTrap = async (targetLane: 1 | 2, trapEntryEpochMs: number, trapExitEpochMs: number) => {
    const gState = gateStateRef.current;
    const startEpoch = targetLane === 1 ? gState?.lane_1_start_epoch_ms : gState?.lane_2_start_epoch_ms;
    const rtMs = targetLane === 1 ? gState?.lane_1_rt_ms || 0 : gState?.lane_2_rt_ms || 0;
    const isFoul = targetLane === 1 ? Boolean(gState?.lane_1_foul) : Boolean(gState?.lane_2_foul);
    const entryId = targetLane === 1
      ? gState?.lane_1_entry_id || lane1DriverRef.current
      : gState?.lane_2_entry_id || lane2DriverRef.current;

    const trapDeltaSec = Math.max(0.008, (trapExitEpochMs - trapEntryEpochMs) / 1000);
    const spacingM = parseFloat(trapSpacingRef.current) || 2.0;
    const actualTrapSpeedKmh = Number(((spacingM / trapDeltaSec) * 3.6).toFixed(1));

    if (!startEpoch) {
      setLastResultBanner(`FINISH TRAP (Lane ${targetLane}): ${actualTrapSpeedKmh} km/h (No active start)`);
      return;
    }

    const elapsedMs = Math.max(100, Math.round(trapExitEpochMs - Number(startEpoch)));
    const elapsedSec = (elapsedMs / 1000).toFixed(3);
    const rtSec = (Math.max(0, rtMs) / 1000).toFixed(3);
    const statusNote = isFoul ? 'RED LIGHT' : 'OK';
    const todayDate = computeTodaySast();

    playTone(targetLane === 1 ? 980 : 1120, 280);
    const driver = entriesRef.current.find((d) => d.id === entryId);
    const driverLabel = driver ? `#${driver.permanent_number} ${driver.full_name}` : `Lane ${targetLane} Car`;
    const carLabel = driver ? `${driver.car_make} ${driver.car_model}` : `Lane ${targetLane}`;

    setLastResultBanner(`FINISH (Lane ${targetLane}): ${driverLabel} — ${elapsedSec}s @ ${actualTrapSpeedKmh} km/h (${statusNote})`);

    const snapshotUrl: string | null = null;
    if (snapshotUrl) {
      setLastSnapshots((prev) => [...prev.filter((s) => s.lane !== targetLane), { lane: targetLane, url: snapshotUrl }]);
    }

    const gatePatch: Record<string, any> = {
      updated_at: new Date().toISOString(),
      last_event: `FINISH L${targetLane}: ${elapsedSec}s @ ${actualTrapSpeedKmh} km/h`,
    };
    if (targetLane === 1) {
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
          event_date: todayDate,
          lane: targetLane,
          race_pair_id: formatRef.current === 'DUAL' ? activePairIdRef.current : null,
          total_time_ms: elapsedMs,
          reaction_time_ms: Math.max(0, rtMs),
          penalty_ms: 0,
          trap_speed_kmh: actualTrapSpeedKmh,
          status_note: statusNote,
          is_valid: !isFoul,
          finish_photo_url: snapshotUrl,
        },
      ]);
      await supabase.from('race_entries').update({ track_status: 'finished' }).eq('id', entryId);
      if (onRunRecorded) onRunRecorded();
    }

    await supabase.from('track_beams').update({
      tree_state: 'IDLE',
      last_beam_event: `FINISH L${targetLane}: ${elapsedSec}s @ ${actualTrapSpeedKmh} km/h`,
      updated_at: new Date().toISOString(),
    }).eq('id', 1);
  };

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

    const isDual = formatRef.current === 'DUAL';
    let d1A = 0, d1B = 0, d2A = 0, d2B = 0;
    const halfH = Math.floor(h / 2);
    const stripWidth = 4;

    // Sample Lane 1 (Top half: y=0..halfH) and Lane 2 (Bottom half: y=halfH..h)
    const dataL1A = ctx.getImageData(46, 0, stripWidth, isDual ? halfH : h).data;
    const dataL1B = ctx.getImageData(110, 0, stripWidth, isDual ? halfH : h).data;
    const dataL2A = isDual ? ctx.getImageData(46, halfH, stripWidth, halfH).data : null;
    const dataL2B = isDual ? ctx.getImageData(110, halfH, stripWidth, halfH).data : null;

    if (!baseL1ARef.current || !baseL1BRef.current || (isDual && (!baseL2ARef.current || !baseL2BRef.current))) {
      baseL1ARef.current = new Uint8ClampedArray(dataL1A);
      baseL1BRef.current = new Uint8ClampedArray(dataL1B);
      if (isDual && dataL2A && dataL2B) {
        baseL2ARef.current = new Uint8ClampedArray(dataL2A);
        baseL2BRef.current = new Uint8ClampedArray(dataL2B);
      }
    } else {
      const calcDelta = (curr: Uint8ClampedArray, base: Uint8ClampedArray) => {
        let sum = 0;
        const pixels = curr.length / 4;
        for (let i = 0; i < curr.length; i += 4) {
          sum += (Math.abs(curr[i] - base[i]) + Math.abs(curr[i + 1] - base[i + 1]) + Math.abs(curr[i + 2] - base[i + 2])) / 3;
        }
        return Math.round(sum / pixels);
      };

      d1A = calcDelta(dataL1A, baseL1ARef.current);
      d1B = calcDelta(dataL1B, baseL1BRef.current);
      setDeltaL1A(d1A);
      setDeltaL1B(d1B);

      const b1A = d1A >= sensitivityRef.current;
      const b1B = d1B >= sensitivityRef.current;
      setBeamL1A(b1A);
      setBeamL1B(b1B);

      let b2A = false;
      let b2B = false;
      if (isDual && dataL2A && dataL2B && baseL2ARef.current && baseL2BRef.current) {
        d2A = calcDelta(dataL2A, baseL2ARef.current);
        d2B = calcDelta(dataL2B, baseL2BRef.current);
        setDeltaL2A(d2A);
        setDeltaL2B(d2B);
        b2A = d2A >= sensitivityRef.current;
        b2B = d2B >= sensitivityRef.current;
        setBeamL2A(b2A);
        setBeamL2B(b2B);
      }

      const nowPerf = performance.now();
      const syncedEpoch = Math.round(Date.now() + clockOffsetRef.current);

      if (armedRef.current) {
        // Process Lane 1 (or single active lane)
        const primaryLane: 1 | 2 = isDual ? 1 : laneRef.current;
        if (nowPerf > cooldownL1UntilRef.current) {
          if (roleRef.current === 'START') {
            if (b1A !== prevPreStageL1Ref.current && startPhaseL1Ref.current === 'WAITING_STAGE') {
              prevPreStageL1Ref.current = b1A;
              supabase.from('track_beams').update({
                ...(primaryLane === 1 ? { lane_1_pre_stage: b1A } : { lane_2_pre_stage: b1A }),
                last_beam_event: b1A ? `Lane ${primaryLane} Pre-Stage Broken` : `Lane ${primaryLane} Pre-Stage Clear`,
                updated_at: new Date().toISOString(),
              }).eq('id', 1);
            }
            if (b1B !== prevStageL1Ref.current) {
              prevStageL1Ref.current = b1B;
              if (b1B && startPhaseL1Ref.current === 'WAITING_STAGE') {
                supabase.from('track_beams').update({
                  ...(primaryLane === 1 ? { lane_1_stage: true } : { lane_2_stage: true }),
                  updated_at: new Date().toISOString(),
                }).eq('id', 1);
                startChristmasTreeSequence(primaryLane);
              } else if (!b1B && startPhaseL1Ref.current === 'TREE_RUNNING') {
                handleVehicleLaunch(primaryLane, syncedEpoch);
              }
            }
          } else {
            if (b1A && !trapEntryL1Ref.current) {
              trapEntryL1Ref.current = syncedEpoch;
            } else if (b1B && trapEntryL1Ref.current) {
              const entryEpoch = trapEntryL1Ref.current;
              trapEntryL1Ref.current = null;
              cooldownL1UntilRef.current = nowPerf + 3000;
              handleFinishSpeedTrap(primaryLane, entryEpoch, syncedEpoch);
            }
          }
        }

        // Process Lane 2 (Bottom half when in 2-Lane Split Mode)
        if (isDual && nowPerf > cooldownL2UntilRef.current) {
          if (roleRef.current === 'START') {
            if (b2A !== prevPreStageL2Ref.current && startPhaseL2Ref.current === 'WAITING_STAGE') {
              prevPreStageL2Ref.current = b2A;
              supabase.from('track_beams').update({
                lane_2_pre_stage: b2A,
                last_beam_event: b2A ? 'Lane 2 Pre-Stage Broken' : 'Lane 2 Pre-Stage Clear',
                updated_at: new Date().toISOString(),
              }).eq('id', 1);
            }
            if (b2B !== prevStageL2Ref.current) {
              prevStageL2Ref.current = b2B;
              if (b2B && startPhaseL2Ref.current === 'WAITING_STAGE') {
                supabase.from('track_beams').update({ lane_2_stage: true, updated_at: new Date().toISOString() }).eq('id', 1);
                startChristmasTreeSequence(2);
              } else if (!b2B && startPhaseL2Ref.current === 'TREE_RUNNING') {
                handleVehicleLaunch(2, syncedEpoch);
              }
            }
          } else {
            if (b2A && !trapEntryL2Ref.current) {
              trapEntryL2Ref.current = syncedEpoch;
            } else if (b2B && trapEntryL2Ref.current) {
              const entryEpoch = trapEntryL2Ref.current;
              trapEntryL2Ref.current = null;
              cooldownL2UntilRef.current = nowPerf + 3000;
              handleFinishSpeedTrap(2, entryEpoch, syncedEpoch);
            }
          }
        }
      } else {
        for (let i = 0; i < dataL1A.length; i++) {
          baseL1ARef.current[i] = Math.round(baseL1ARef.current[i] * 0.9 + dataL1A[i] * 0.1);
          baseL1BRef.current[i] = Math.round(baseL1BRef.current[i] * 0.9 + dataL1B[i] * 0.1);
        }
        if (isDual && dataL2A && dataL2B && baseL2ARef.current && baseL2BRef.current) {
          for (let i = 0; i < dataL2A.length; i++) {
            baseL2ARef.current[i] = Math.round(baseL2ARef.current[i] * 0.9 + dataL2A[i] * 0.1);
            baseL2BRef.current[i] = Math.round(baseL2BRef.current[i] * 0.9 + dataL2B[i] * 0.1);
          }
        }
      }
    }
    const nowMon = performance.now();
    if (monitorChannelRef.current && nowMon - lastPreviewSentRef.current >= 400) {
      lastPreviewSentRef.current = nowMon;
      const monCanvas = document.createElement('canvas');
      monCanvas.width = 240;
      monCanvas.height = 135;
      const mCtx = monCanvas.getContext('2d');
      if (mCtx) {
        mCtx.drawImage(video, 0, 0, 240, 135);
        if (formatRef.current === 'DUAL') {
          mCtx.strokeStyle = '#fbbf24';
          mCtx.setLineDash([5, 3]);
          mCtx.beginPath();
          mCtx.moveTo(0, 67);
          mCtx.lineTo(240, 67);
          mCtx.stroke();
          mCtx.setLineDash([]);
        }
        const l1ATrig = d1A > sensitivityRef.current;
        const l1BTrig = d1B > sensitivityRef.current;
        const l2ATrig = d2A > sensitivityRef.current;
        const l2BTrig = d2B > sensitivityRef.current;
        const xA = Math.round(240 * 0.3) - 1;
        const xB = Math.round(240 * 0.7) - 1;

        if (formatRef.current === "DUAL") {
          // Top half = Lane 1 Beams A & B
          mCtx.fillStyle = l1ATrig ? "#10b981" : armedRef.current ? "#ef4444" : "#f59e0b";
          mCtx.fillRect(xA, 0, l1ATrig ? 4 : 2, 67);
          mCtx.fillStyle = l1BTrig ? "#10b981" : armedRef.current ? "#ef4444" : "#f59e0b";
          mCtx.fillRect(xB, 0, l1BTrig ? 4 : 2, 67);

          // Bottom half = Lane 2 Beams A & B
          mCtx.fillStyle = l2ATrig ? "#10b981" : armedRef.current ? "#ef4444" : "#f59e0b";
          mCtx.fillRect(xA, 68, l2ATrig ? 4 : 2, 67);
          mCtx.fillStyle = l2BTrig ? "#10b981" : armedRef.current ? "#ef4444" : "#f59e0b";
          mCtx.fillRect(xB, 68, l2BTrig ? 4 : 2, 67);
        } else {
          // Single-lane Beams A & B
          mCtx.fillStyle = l1ATrig ? "#10b981" : armedRef.current ? "#ef4444" : "#f59e0b";
          mCtx.fillRect(xA, 0, l1ATrig ? 4 : 2, 135);
          mCtx.fillStyle = l1BTrig ? "#10b981" : armedRef.current ? "#ef4444" : "#f59e0b";
          mCtx.fillRect(xB, 0, l1BTrig ? 4 : 2, 135);
        }

        monitorChannelRef.current.send({
          type: 'broadcast',
          event: 'gate-preview',
          payload: {
            role: roleRef.current,
            format: formatRef.current,
            lane: laneRef.current,
            armed: armedRef.current,
            triggered: (d1A > sensitivityRef.current || d1B > sensitivityRef.current || d2A > sensitivityRef.current || d2B > sensitivityRef.current),
            image: monCanvas.toDataURL('image/jpeg', 0.45),
            deltaSummary: formatRef.current === 'DUAL' ? `L1:${d1A}/${d1B} L2:${d2A}/${d2B}` : `A:${d1A} B:${d1B}`,
          },
        });
      }
    }

    requestAnimationFrame(processVideoFrame);
  };

  const assignLaneDriver = async (targetLane: 1 | 2, entryId: string) => {
    if (targetLane === 1) setLane1DriverId(entryId);
    else setLane2DriverId(entryId);
    const patch = targetLane === 1
      ? { lane_1_entry_id: entryId || null, updated_at: new Date().toISOString() }
      : { lane_2_entry_id: entryId || null, updated_at: new Date().toISOString() };
    await supabase.from('optical_gates').update(patch).eq('id', 1);
  };

  return (
    <div className="bg-zinc-900 border-2 border-amber-500/50 rounded-2xl p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
        <div>
          <span className="text-[11px] font-black uppercase tracking-widest text-amber-400">
            Trackmate-Style 2-Lane Optical Tree & Photo-Finish Split
          </span>
          <h3 className="text-xl font-black uppercase">ZAP Optical Beam Gate</h3>
        </div>
        <button type="button" onClick={syncClock} className="px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-700 text-xs font-mono hover:border-amber-400">
          Clock Sync: {clockOffsetMs >= 0 ? `+${clockOffsetMs}` : clockOffsetMs}ms{syncPingMs !== null ? ` (Ping ${syncPingMs}ms)` : ''}
        </button>
      </div>

      {/* Mode & Role Selectors */}
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">1. Phone Position</label>
          <div className="grid grid-cols-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-black">
            <button type="button" onClick={() => setRole('START')} className={`py-2 rounded-lg transition ${role === 'START' ? 'bg-amber-400 text-zinc-950' : 'text-zinc-400'}`}>START + TREE</button>
            <button type="button" onClick={() => setRole('FINISH')} className={`py-2 rounded-lg transition ${role === 'FINISH' ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400'}`}>FINISH + PHOTO</button>
          </div>
        </div>
        <div>
          <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">2. Camera Split Format</label>
          <div className="grid grid-cols-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-black">
            <button type="button" onClick={() => setTrackFormat('DUAL')} className={`py-2 rounded-lg transition ${trackFormat === 'DUAL' ? 'bg-red-600 text-white' : 'text-zinc-400'}`}>2-LANE SPLIT</button>
            <button type="button" onClick={() => setTrackFormat('SINGLE')} className={`py-2 rounded-lg transition ${trackFormat === 'SINGLE' ? 'bg-red-600 text-white' : 'text-zinc-400'}`}>1-LANE SOLO</button>
          </div>
        </div>
      </div>

      {/* Driver Assignment(s) */}
      {trackFormat === 'DUAL' ? (
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] font-bold uppercase text-red-400 mb-1">Lane 1 Driver (Top Split)</label>
            <select value={lane1DriverId} onChange={(e) => assignLaneDriver(1, e.target.value)} className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-semibold">
              <option value="">-- Select Lane 1 Driver --</option>
              {entries.map((entry) => (
                <option key={entry.id} value={entry.id}>#{entry.permanent_number} — {entry.full_name} ({entry.car_make} {entry.car_model})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-amber-400 mb-1">Lane 2 Driver (Bottom Split)</label>
            <select value={lane2DriverId} onChange={(e) => assignLaneDriver(2, e.target.value)} className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-semibold">
              <option value="">-- Select Lane 2 Driver --</option>
              {entries.map((entry) => (
                <option key={entry.id} value={entry.id}>#{entry.permanent_number} — {entry.full_name} ({entry.car_make} {entry.car_model})</option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">Solo Lane</label>
            <div className="grid grid-cols-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-black">
              <button type="button" onClick={() => setLane(1)} className={`py-2 rounded-lg ${lane === 1 ? 'bg-red-600 text-white' : 'text-zinc-400'}`}>LANE 1</button>
              <button type="button" onClick={() => setLane(2)} className={`py-2 rounded-lg ${lane === 2 ? 'bg-red-600 text-white' : 'text-zinc-400'}`}>LANE 2</button>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">Active Driver (Lane {lane})</label>
            <select value={lane === 1 ? lane1DriverId : lane2DriverId} onChange={(e) => assignLaneDriver(lane, e.target.value)} className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-semibold">
              <option value="">-- Select Driver --</option>
              {entries.map((entry) => (
                <option key={entry.id} value={entry.id}>#{entry.permanent_number} — {entry.full_name} ({entry.car_make} {entry.car_model})</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Tree Mode or Trap Width */}
      <div>
        {role === 'START' ? (
          <div className="grid grid-cols-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-black">
            <button type="button" onClick={() => setTreeMode('SPORTSMAN')} className={`py-2 rounded-lg transition ${treeMode === 'SPORTSMAN' ? 'bg-red-600 text-white' : 'text-zinc-400'}`}>.500 Full Tree</button>
            <button type="button" onClick={() => setTreeMode('PRO')} className={`py-2 rounded-lg transition ${treeMode === 'PRO' ? 'bg-red-600 text-white' : 'text-zinc-400'}`}>.400 Pro Tree</button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase text-zinc-400 whitespace-nowrap">Trap Width (m):</span>
            <input type="number" step="0.1" value={trapSpacingMeters} onChange={(e) => setTrapSpacingMeters(e.target.value)} className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-mono font-bold" />
            <button type="button" onClick={() => setTrapSpacingMeters('1.50')} className="px-2.5 py-2 rounded-xl bg-zinc-800 text-[11px] font-bold">1.5m</button>
            <button type="button" onClick={() => setTrapSpacingMeters('2.00')} className="px-2.5 py-2 rounded-xl bg-zinc-800 text-[11px] font-bold">2.0m</button>
          </div>
        )}
      </div>

      {role === 'START' && (
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className={`px-2 py-1 rounded ${beamL1A ? "bg-amber-400 text-zinc-950" : "bg-zinc-900 text-zinc-500"}`}>
              {trackFormat === "DUAL" ? "L1 PRE" : "PRE-STAGE"}
            </span>
            <span className={`px-2 py-1 rounded ${beamL1B ? "bg-amber-400 text-zinc-950" : "bg-zinc-900 text-zinc-500"}`}>
              {trackFormat === "DUAL" ? "L1 STAGE" : "STAGE"}
            </span>
            {trackFormat === "DUAL" && (
              <>
                <span className={`px-2 py-1 rounded ${beamL2A ? "bg-amber-400 text-zinc-950" : "bg-zinc-900 text-zinc-500"}`}>
                  L2 PRE
                </span>
                <span className={`px-2 py-1 rounded ${beamL2B ? "bg-amber-400 text-zinc-950" : "bg-zinc-900 text-zinc-500"}`}>
                  L2 STAGE
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className={`w-5 h-5 rounded-full ${localTreeDisplay === "AMBER_1" || localTreeDisplay === "AMBER_3" ? "bg-amber-400 shadow-md shadow-amber-400" : "bg-zinc-800"}`} />
            <span className={`w-5 h-5 rounded-full ${localTreeDisplay === "AMBER_2" || localTreeDisplay === "AMBER_3" ? "bg-amber-400 shadow-md shadow-amber-400" : "bg-zinc-800"}`} />
            <span className={`w-5 h-5 rounded-full ${localTreeDisplay === "AMBER_3" ? "bg-amber-400 shadow-md shadow-amber-400" : "bg-zinc-800"}`} />
            <span className={`w-6 h-6 rounded-full ${localTreeDisplay === "GREEN" ? "bg-emerald-500 shadow-md shadow-emerald-500" : "bg-zinc-800"}`} />
            <span className={`w-6 h-6 rounded-full ${localTreeDisplay === "RED_FOUL" ? "bg-red-600 shadow-md shadow-red-600" : "bg-zinc-800"}`} />
          </div>
        </div>
      )}

      {cameraError && <div className="p-3 rounded-xl bg-red-950 border border-red-500 text-red-200 text-xs">{cameraError}</div>}

      {lastResultBanner && (
        <div className="p-4 rounded-xl bg-emerald-950 border border-emerald-500 text-emerald-300 text-sm font-black text-center space-y-3">
          <p>{lastResultBanner}</p>
          {lastSnapshots.length > 0 && (
            <div className={`grid ${lastSnapshots.length > 1 ? 'sm:grid-cols-2' : 'grid-cols-1'} gap-3`}>
              {lastSnapshots.sort((a, b) => a.lane - b.lane).map((snap) => (
                <img key={snap.lane} src={snap.url} alt={`Lane ${snap.lane} finish`} className="w-full rounded-lg border border-emerald-500/50" />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Split-Lane Camera Viewport */}
      <div className="relative w-full aspect-video bg-zinc-950 rounded-xl overflow-hidden border-2 border-zinc-800 flex items-center justify-center">
        <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
        <canvas ref={canvasRef} className="hidden" />

        {cameraActive && (
          <>
            {/* Horizontal Split Divider when in 2-Lane Mode */}
            {trackFormat === 'DUAL' && (
              <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-amber-400/80 pointer-events-none flex justify-between px-2">
                <span className="bg-zinc-950/90 text-[9px] font-black text-red-400 px-1.5 py-0.5 rounded -mt-5">LANE 1 (TOP)</span>
                <span className="bg-zinc-950/90 text-[9px] font-black text-amber-400 px-1.5 py-0.5 rounded mt-1">LANE 2 (BOTTOM)</span>
              </div>
            )}

            {/* Beam A (30%) */}
            <div style={{ left: '30%' }} className={`absolute inset-y-0 -translate-x-1/2 w-1.5 transition-colors ${beamL1A || beamL2A ? 'bg-amber-400 shadow-[0_0_18px_rgba(251,191,36,0.95)]' : armed ? 'bg-red-500/80' : 'bg-zinc-500/60'}`}>
              <span className="absolute bottom-2 left-2 bg-zinc-950/90 text-[9px] font-black px-1.5 py-0.5 rounded whitespace-nowrap">{role === 'START' ? 'PRE-STAGE' : 'TRAP IN'}</span>
            </div>

            {/* Beam B (70%) */}
            <div style={{ left: '70%' }} className={`absolute inset-y-0 -translate-x-1/2 w-1.5 transition-colors ${beamL1B || beamL2B ? 'bg-emerald-400 shadow-[0_0_18px_rgba(52,211,153,0.95)]' : armed ? 'bg-red-500/80' : 'bg-zinc-500/60'}`}>
              <span className="absolute bottom-2 right-2 bg-zinc-950/90 text-[9px] font-black px-1.5 py-0.5 rounded whitespace-nowrap">{role === 'START' ? 'STAGE' : 'TRAP OUT'}</span>
            </div>

            <div className="absolute top-2.5 inset-x-2.5 flex flex-wrap items-center justify-between gap-1.5 pointer-events-none">
              <div className="bg-zinc-950/90 px-2.5 py-1 rounded-lg text-[10px] font-mono border border-zinc-800">
                L1:{deltaL1A}/{deltaL1B} {trackFormat === 'DUAL' ? `• L2:${deltaL2A}/${deltaL2B}` : ''} (Trig:{sensitivity})
              </div>
              <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${armed ? 'bg-red-600 text-white animate-pulse' : 'bg-zinc-800 text-zinc-300'}`}>
                {armed ? `${role} ARMED` : 'DISARMED'}
              </span>
            </div>
          </>
        )}

        {!cameraActive && (
          <button type="button" onClick={startCamera} className="px-6 py-3.5 rounded-xl bg-red-600 hover:bg-red-500 font-black uppercase tracking-wider text-sm transition">
            Enable Dual-Lane Camera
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
            <input type="range" min="12" max="90" value={sensitivity} onChange={(e) => setSensitivity(Number(e.target.value))} className="w-full accent-red-600" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {!armed ? (
              <button type="button" onClick={calibrateAndArm} className="col-span-2 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-black uppercase tracking-wider transition">
                Calibrate & Arm {trackFormat === 'DUAL' ? '2-Lane' : 'Solo'} {role} Gate
              </button>
            ) : (
              <>
                <button type="button" onClick={calibrateAndArm} className="py-3 rounded-xl bg-amber-500 text-zinc-950 font-black uppercase text-xs tracking-wider">Re-Calibrate Beams</button>
                <button type="button" onClick={() => { clearTreeTimers(); setArmed(false); setLocalTreeDisplay('IDLE'); }} className="py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-black uppercase text-xs tracking-wider">Disarm Gate</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
