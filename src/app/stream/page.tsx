'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

const STREAM_PIN = '2026';

export default function LiveStreamPage() {
  const [showBroadcastPanel, setShowBroadcastPanel] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [trackStreamActive, setTrackStreamActive] = useState(false);
  const trackStreamActiveRef = useRef<boolean>(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [fpsSetting, setFpsSetting] = useState<number>(12);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [trackFrameDataUrl, setTrackFrameDataUrl] = useState<string | null>(null);
  const [driverFrameDataUrl, setDriverFrameDataUrl] = useState<string | null>(null);
  const [activeCamSource, setActiveCamSource] = useState<'AUTO' | 'TRACK' | 'DRIVER'>('AUTO');

  const [streamStatus, setStreamStatus] = useState<'OFFLINE' | 'LIVE'>('OFFLINE');
  const [viewerCount, setViewerCount] = useState<number>(1);
  const [stagedCars, setStagedCars] = useState<any[]>([]);
  const [latestRun, setLatestRun] = useState<any>(null);
  const [liveTelemetry, setLiveDragy] = useState<any>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const channelRef = useRef<any>(null);
  const broadcastTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastFrameTimeRef = useRef<number>(0);

  useEffect(() => {
    if (sessionStorage.getItem('zap_stream_unlocked') === 'true') {
      setUnlocked(true);
    }
  }, []);

  const loadOverlayTelemetry = async () => {
    const [{ data: staged }, { data: runs }] = await Promise.all([
      supabase
        .from('race_entries')
        .select('id, permanent_number, full_name, car_make, car_model, track_status')
        .in('track_status', ['staging', 'on_track']),
      supabase
        .from('race_runs')
        .select('*, race_entries(permanent_number, full_name)')
        .order('recorded_at', { ascending: false })
        .limit(1),
    ]);

    if (staged) setStagedCars(staged);
    if (runs && runs.length > 0) setLatestRun(runs[0]);
  };

  useEffect(() => {
    loadOverlayTelemetry();

    const channel = supabase.channel('zap-live-track-stream', {
      config: { presence: { key: `viewer-${Math.random().toString(36).slice(2, 8)}` } },
    });

    channel
      .on('broadcast', { event: 'video-frame' }, ({ payload }) => {
        if (payload?.image) {
          setTrackFrameDataUrl(payload.image);
          setTrackStreamActive(true);
          trackStreamActiveRef.current = true;
          setStreamStatus('LIVE');
          lastFrameTimeRef.current = Date.now();
        }
      })
      .on('broadcast', { event: 'driver-cam-frame' }, ({ payload }) => {
        if (payload?.image && trackStreamActiveRef.current) {
          setDriverFrameDataUrl(payload.image);
        }
      })
      .on('broadcast', { event: 'driver-cam-ended' }, () => {
        setDriverFrameDataUrl(null);
      })
      .on('broadcast', { event: 'zap-gps-telemetry' }, ({ payload }) => {
        if (payload) {
          setLiveDragy({ ...payload, updatedAt: Date.now() });
        }
      })
      .on('broadcast', { event: 'stream-ended' }, () => {
        setStreamStatus('OFFLINE');
        setTrackStreamActive(false);
        trackStreamActiveRef.current = false;
        setTrackFrameDataUrl(null);
        setDriverFrameDataUrl(null);
      })
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        setViewerCount(Math.max(1, Object.keys(state).length));
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({ online_at: new Date().toISOString() });
        }
      });

    channelRef.current = channel;

    const telemetrySub = supabase
      .channel('stream-telemetry-overlay')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'race_entries' }, loadOverlayTelemetry)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'race_runs' }, loadOverlayTelemetry)
      .subscribe();

    const heartbeatCheck = setInterval(() => {
      if (lastFrameTimeRef.current > 0 && Date.now() - lastFrameTimeRef.current > 4000) {
        setStreamStatus('OFFLINE');
        setTrackStreamActive(false);
        trackStreamActiveRef.current = false;
        setTrackFrameDataUrl(null);
        setDriverFrameDataUrl(null);
      }
    }, 2000);

    return () => {
      clearInterval(heartbeatCheck);
      if (broadcastTimerRef.current) clearInterval(broadcastTimerRef.current);
      supabase.removeChannel(channel);
      supabase.removeChannel(telemetrySub);
    };
  }, []);

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput === STREAM_PIN) {
      sessionStorage.setItem('zap_stream_unlocked', 'true');
      setUnlocked(true);
      setPinError(false);
    } else {
      setPinError(true);
      setPinInput('');
    }
  };

  const startBroadcast = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facingMode }, width: { ideal: 854 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      if ('wakeLock' in navigator) {
        (navigator as any).wakeLock.request('screen').catch(() => {});
      }

      setIsBroadcasting(true);
      setTrackStreamActive(true);
      trackStreamActiveRef.current = true;
      setStreamStatus('LIVE');

      const intervalMs = Math.round(1000 / fpsSetting);
      broadcastTimerRef.current = setInterval(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2 || !channelRef.current) return;

        const w = 640;
        const h = 360;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.drawImage(video, 0, 0, w, h);
        ctx.fillStyle = 'rgba(9, 9, 11, 0.8)';
        ctx.fillRect(12, 12, 210, 26);
        ctx.fillStyle = '#ef4444';
        ctx.font = '900 12px sans-serif';
        ctx.fillText('ZAP TIMING • TRACK CAM', 20, 29);

        const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.58);
        setTrackFrameDataUrl(jpegDataUrl);
        lastFrameTimeRef.current = Date.now();

        channelRef.current.send({
          type: 'broadcast',
          event: 'video-frame',
          payload: { image: jpegDataUrl },
        });
      }, intervalMs);
    } catch (err: any) {
      setCameraError(err.message || 'Camera access denied.');
    }
  };

  const stopBroadcast = async () => {
    if (broadcastTimerRef.current) {
      clearInterval(broadcastTimerRef.current);
      broadcastTimerRef.current = null;
    }
    if (videoRef.current?.srcObject) {
      (videoRef.current.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setIsBroadcasting(false);
    setTrackStreamActive(false);
    trackStreamActiveRef.current = false;
    setDriverFrameDataUrl(null);
    setStreamStatus('OFFLINE');
    if (channelRef.current) {
      await channelRef.current.send({ type: 'broadcast', event: 'stream-ended', payload: {} });
    }
  };

  const displayedFrame = !trackStreamActive
    ? null
    : activeCamSource === 'TRACK'
    ? trackFrameDataUrl
    : activeCamSource === 'DRIVER'
    ? driverFrameDataUrl
    : driverFrameDataUrl || trackFrameDataUrl;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div>
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-emerald-400">
            <span className={`w-2.5 h-2.5 rounded-full ${streamStatus === 'LIVE' ? 'bg-red-500 animate-ping' : 'bg-zinc-600'}`} />
            {streamStatus === 'LIVE' ? `ON AIR • ${viewerCount} Watching` : 'Track Camera Offline'}
          </span>
          <h1 className="text-2xl sm:text-4xl font-black uppercase mt-1">ZAP Timing — Live Stream & Telemetry HUD</h1>
        </div>

        <button
          type="button"
          onClick={() => setShowBroadcastPanel(!showBroadcastPanel)}
          className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-black uppercase tracking-wider text-amber-400 transition"
        >
          {showBroadcastPanel ? 'Hide Camera Controls' : 'Broadcast From Phone'}
        </button>
      </div>

      {showBroadcastPanel && (
        <div className="bg-zinc-900 border-2 border-amber-500/40 rounded-2xl p-5">
          {!unlocked ? (
            <form onSubmit={handlePinSubmit} className="max-w-xs mx-auto text-center space-y-4 py-2">
              <h2 className="text-base font-black uppercase">Broadcaster PIN Required</h2>
              <input type="password" inputMode="numeric" maxLength={4} placeholder="••••" value={pinInput} onChange={(e) => setPinInput(e.target.value)} className="w-full text-center text-2xl tracking-[0.5em] font-mono bg-zinc-950 border border-zinc-700 rounded-xl py-2.5" />
              {pinError && <p className="text-xs text-red-400 font-semibold">Incorrect PIN.</p>}
              <button type="submit" className="w-full py-2.5 rounded-xl bg-amber-500 text-zinc-950 font-black uppercase text-xs tracking-wider">Unlock Camera Streamer</button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-black uppercase text-amber-400">Android Trackside Camera Broadcaster</h2>
                <button type="button" onClick={() => { stopBroadcast(); sessionStorage.removeItem('zap_stream_unlocked'); setUnlocked(false); }} className="text-xs text-zinc-400 hover:text-white underline">Lock Broadcaster</button>
              </div>
              {cameraError && <div className="p-3 rounded-xl bg-red-950 border border-red-500 text-red-200 text-xs">{cameraError}</div>}
              <div className="grid sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">Camera Lens</label>
                  <select disabled={isBroadcasting} value={facingMode} onChange={(e) => setFacingMode(e.target.value as 'environment' | 'user')} className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-bold">
                    <option value="environment">Rear Track Camera</option>
                    <option value="user">Front / Pit Camera</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">Stream Smoothness</label>
                  <select disabled={isBroadcasting} value={fpsSetting} onChange={(e) => setFpsSetting(Number(e.target.value))} className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-bold">
                    <option value={8}>8 FPS (4G Low Data)</option>
                    <option value={12}>12 FPS (Balanced)</option>
                    <option value={18}>18 FPS (High Smoothness)</option>
                  </select>
                </div>
                {!isBroadcasting ? (
                  <button type="button" onClick={startBroadcast} className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-500 font-black uppercase text-xs tracking-wider transition">Go Live Now</button>
                ) : (
                  <button type="button" onClick={stopBroadcast} className="w-full py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-black uppercase text-xs tracking-wider transition">Stop Stream</button>
                )}
              </div>
              <video ref={videoRef} playsInline muted className="hidden" />
              <canvas ref={canvasRef} className="hidden" />
            </div>
          )}
        </div>
      )}

      <div className="bg-zinc-900 border border-zinc-800 rounded-3xl overflow-hidden shadow-2xl">
        <div className="relative w-full aspect-video bg-zinc-950 flex items-center justify-center">
          {displayedFrame ? (
            <img src={displayedFrame} alt="ZAP Timing Live Track Feed" className="w-full h-full object-cover" />
          ) : (
            <div className="text-center p-8 space-y-2">
              <p className="text-xl sm:text-2xl font-black uppercase text-zinc-600">Track Livestream Standby</p>
              <p className="text-xs sm:text-sm text-zinc-500 max-w-md mx-auto">
                Waiting for trackside camera or in-car driver feed. Live GPS performance splits appear automatically.
              </p>
            </div>
          )}

          {driverFrameDataUrl && trackFrameDataUrl && (
            <div className="absolute top-3 left-3 flex gap-1 bg-black/50 backdrop-blur-sm p-1 rounded-full border border-white/20 text-[10px] font-black">
              <button type="button" onClick={() => setActiveCamSource('AUTO')} className={`px-2.5 py-0.5 rounded-full ${activeCamSource === 'AUTO' ? 'bg-amber-400 text-black' : 'text-white'}`}>AUTO</button>
              <button type="button" onClick={() => setActiveCamSource('DRIVER')} className={`px-2.5 py-0.5 rounded-full ${activeCamSource === 'DRIVER' ? 'bg-red-600 text-white' : 'text-white'}`}>IN-CAR</button>
              <button type="button" onClick={() => setActiveCamSource('TRACK')} className={`px-2.5 py-0.5 rounded-full ${activeCamSource === 'TRACK' ? 'bg-emerald-500 text-black' : 'text-white'}`}>TRACK</button>
            </div>
          )}

          <div className="absolute top-3 right-3 flex items-center gap-2">
            {streamStatus === 'LIVE' && (
              <span className="px-3 py-1 rounded-full bg-red-600 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-lg">
                <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                LIVE • {viewerCount}
              </span>
            )}
          </div>

          {(liveTelemetry || latestRun) && (
            <div className="absolute bottom-3 right-3 w-56 sm:w-64 bg-zinc-950/55 backdrop-blur-md border border-white/25 rounded-2xl p-3.5 shadow-lg space-y-2 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
              <div className="flex items-center justify-between border-b border-white/20 pb-1.5">
                <span className="text-[10px] font-black uppercase tracking-widest text-red-400">
                  {liveTelemetry ? (liveTelemetry.runStatus === 'ABORTED' ? `ABORTED • #${liveTelemetry.carNumber}` : `LIVE GPS • #${liveTelemetry.carNumber}`) : `LAST PASS • #${latestRun?.race_entries?.permanent_number}`}
                </span>
                <span className="text-[10px] font-mono font-bold text-amber-400">
                  {liveTelemetry?.peakG ? `${liveTelemetry.peakG}G` : latestRun?.peak_g_force ? `${latestRun.peak_g_force}G` : 'GPS'}
                </span>
              </div>

              {liveTelemetry ? (
                <>
                  <div className="flex items-baseline justify-between">
                    <span className="text-3xl font-mono font-black text-white">{liveTelemetry.speedKmh}</span>
                    <span className="text-xs font-bold text-zinc-200">km/h • {liveTelemetry.distanceM || 0}m{liveTelemetry.rt ? ` • RT ${liveTelemetry.rt}` : ""}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono pt-1 border-t border-white/20">
                    <div>
                      <span className="text-zinc-200 block text-[9px]">0-100 km/h</span>
                      <strong className="text-emerald-400">{liveTelemetry.t0_100 || '—'}</strong>
                      {liveTelemetry.t0_60 && <span className="block text-[9px] text-zinc-300">0-60: {liveTelemetry.t0_60}</span>}
                    </div>
                    <div>
                      <span className="text-zinc-200 block text-[9px]">100-200 km/h</span>
                      <strong className="text-amber-400">{liveTelemetry.t100_200 || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-zinc-200 block text-[9px]">1/8 Mile</span>
                      <strong className="text-white">{liveTelemetry.tEighth || '—'}</strong>
                      {liveTelemetry.eighthSpeed && <span className="block text-[10px] text-sky-400">@ {liveTelemetry.eighthSpeed}</span>}
                    </div>
                    <div>
                      <span className="text-zinc-200 block text-[9px]">1/4 Mile</span>
                      <strong className="text-white">{liveTelemetry.tQuarter || '—'}</strong>
                      {liveTelemetry.trapSpeed && <span className="block text-[10px] text-emerald-400">@ {liveTelemetry.trapSpeed}</span>}
                      {liveTelemetry.slopePercent && <span className={`block text-[9px] font-bold ${liveTelemetry.slopeInvalid ? "text-red-400" : "text-zinc-200"}`}>Slope: {liveTelemetry.slopePercent} {liveTelemetry.slopeInvalid ? "(INVALID)" : ""}</span>}
                    </div>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono">
                  <div>
                    <span className="text-zinc-200 block text-[9px]">0-100 km/h</span>
                    <strong className="text-emerald-400">
                      {latestRun?.split_0_100_ms ? `${(latestRun.split_0_100_ms / 1000).toFixed(2)}s` : '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-zinc-200 block text-[9px]">100-200 km/h</span>
                    <strong className="text-amber-400">
                      {latestRun?.split_100_200_ms ? `${(latestRun.split_100_200_ms / 1000).toFixed(2)}s` : '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-zinc-200 block text-[9px]">1/8 Mile</span>
                    <strong className="text-white">
                      {latestRun?.split_eighth_ms ? `${(latestRun.split_eighth_ms / 1000).toFixed(3)}s` : '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-zinc-200 block text-[9px]">1/4 Mile ET</span>
                    <strong className="text-emerald-400">
                      {latestRun ? `${(latestRun.final_time_ms / 1000).toFixed(3)}s` : '—'}
                    </strong>
                    {latestRun?.trap_speed_kmh && <span className="block text-[10px] text-amber-400">@ {latestRun.trap_speed_kmh} km/h</span>}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-zinc-800 bg-zinc-950 border-t border-zinc-800">
          <div className="p-4">
            <p className="text-[10px] font-black uppercase tracking-wider text-amber-400">In Staging / On Track</p>
            {stagedCars.length > 0 ? (
              <p className="text-sm font-bold mt-0.5">
                {stagedCars.map((c) => `#${c.permanent_number} ${c.full_name} (${c.car_make})`).join('  vs  ')}
              </p>
            ) : (
              <p className="text-xs text-zinc-500 mt-0.5">Staging lane clear</p>
            )}
          </div>
          <div className="p-4">
            <p className="text-[10px] font-black uppercase tracking-wider text-emerald-400">Latest Official Pass</p>
            {latestRun ? (
              <p className="text-sm font-bold mt-0.5">
                <span className="text-red-400 mr-1.5">#{latestRun.race_entries?.permanent_number}</span>
                {latestRun.race_entries?.full_name} —{' '}
                <span className="font-mono text-emerald-400">{(latestRun.final_time_ms / 1000).toFixed(3)}s</span>
                {latestRun.trap_speed_kmh ? ` @ ${latestRun.trap_speed_kmh} km/h` : ''}
              </p>
            ) : (
              <p className="text-xs text-zinc-500 mt-0.5">Waiting for first run</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
