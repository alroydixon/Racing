'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

const STREAM_PIN = '2026';

export default function LiveStreamPage() {
  // Broadcaster Auth & Camera State
  const [showBroadcastPanel, setShowBroadcastPanel] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [fpsSetting, setFpsSetting] = useState<number>(12);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Spectator & Overlay Telemetry State
  const [liveFrameDataUrl, setLiveFrameDataUrl] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] = useState<'OFFLINE' | 'LIVE'>('OFFLINE');
  const [viewerCount, setViewerCount] = useState<number>(1);
  const [stagedCars, setStagedCars] = useState<any[]>([]);
  const [latestRun, setLatestRun] = useState<any>(null);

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

  // Load live staging & latest run for the broadcast HUD overlay
  const loadOverlayTelemetry = async () => {
    const [{ data: staged }, { data: runs }] = await Promise.all([
      supabase
        .from('race_entries')
        .select('id, permanent_number, full_name, car_make, car_model, track_status')
        .in('track_status', ['staging', 'on_track']),
      supabase
        .from('race_runs')
        .select('id, final_time_ms, trap_speed_kmh, status_note, race_entries(permanent_number, full_name)')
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
          setLiveFrameDataUrl(payload.image);
          setStreamStatus('LIVE');
          lastFrameTimeRef.current = Date.now();
        }
      })
      .on('broadcast', { event: 'stream-ended' }, () => {
        setStreamStatus('OFFLINE');
        setLiveFrameDataUrl(null);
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

    // Auto-detect if broadcaster disconnects
    const heartbeatCheck = setInterval(() => {
      if (lastFrameTimeRef.current > 0 && Date.now() - lastFrameTimeRef.current > 4000) {
        setStreamStatus('OFFLINE');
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
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 854 },
          height: { ideal: 480 },
          frameRate: { ideal: 30 },
        },
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      if ('wakeLock' in navigator) {
        (navigator as any).wakeLock.request('screen').catch(() => {});
      }

      setIsBroadcasting(true);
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

        // Stamp ZAP Timing Live Broadcast badge on outgoing frame
        ctx.fillStyle = 'rgba(9, 9, 11, 0.8)';
        ctx.fillRect(12, 12, 210, 26);
        ctx.fillStyle = '#ef4444';
        ctx.font = '900 12px sans-serif';
        ctx.fillText('ZAP TIMING • TRACK CAM', 20, 29);

        const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.58);
        setLiveFrameDataUrl(jpegDataUrl);
        lastFrameTimeRef.current = Date.now();

        channelRef.current.send({
          type: 'broadcast',
          event: 'video-frame',
          payload: { image: jpegDataUrl },
        });
      }, intervalMs);
    } catch (err: any) {
      setCameraError(err.message || 'Camera access denied. Allow camera permission in Chrome.');
    }
  };

  const stopBroadcast = async () => {
    if (broadcastTimerRef.current) {
      clearInterval(broadcastTimerRef.current);
      broadcastTimerRef.current = null;
    }
    if (videoRef.current?.srcObject) {
      const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
      tracks.forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setIsBroadcasting(false);
    setStreamStatus('OFFLINE');
    if (channelRef.current) {
      await channelRef.current.send({
        type: 'broadcast',
        event: 'stream-ended',
        payload: {},
      });
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div>
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-emerald-400">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                streamStatus === 'LIVE' ? 'bg-red-500 animate-ping' : 'bg-zinc-600'
              }`}
            />
            {streamStatus === 'LIVE' ? `ON AIR • ${viewerCount} Watching` : 'Track Camera Offline'}
          </span>
          <h1 className="text-2xl sm:text-4xl font-black uppercase mt-1">
            ZAP Timing — Live Track Stream
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setShowBroadcastPanel(!showBroadcastPanel)}
          className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-black uppercase tracking-wider text-amber-400 transition"
        >
          {showBroadcastPanel ? 'Hide Camera Controls' : 'Broadcast From Phone'}
        </button>
      </div>

      {/* PIN-Protected Broadcaster Control Panel */}
      {showBroadcastPanel && (
        <div className="bg-zinc-900 border-2 border-amber-500/40 rounded-2xl p-5">
          {!unlocked ? (
            <form onSubmit={handlePinSubmit} className="max-w-xs mx-auto text-center space-y-4 py-2">
              <h2 className="text-base font-black uppercase">Broadcaster PIN Required</h2>
              <p className="text-xs text-zinc-400">Enter 4-digit passcode to stream from this Android camera</p>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                placeholder="••••"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                className="w-full text-center text-2xl tracking-[0.5em] font-mono bg-zinc-950 border border-zinc-700 rounded-xl py-2.5"
              />
              {pinError && <p className="text-xs text-red-400 font-semibold">Incorrect PIN.</p>}
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-amber-500 text-zinc-950 font-black uppercase text-xs tracking-wider"
              >
                Unlock Camera Streamer
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-black uppercase text-amber-400">
                    Android Trackside Camera Broadcaster
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Mount this phone on a tripod overlooking the start line or finish line and tap Go Live.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    stopBroadcast();
                    sessionStorage.removeItem('zap_stream_unlocked');
                    setUnlocked(false);
                  }}
                  className="text-xs text-zinc-400 hover:text-white underline"
                >
                  Lock Broadcaster
                </button>
              </div>

              {cameraError && (
                <div className="p-3 rounded-xl bg-red-950 border border-red-500 text-red-200 text-xs">
                  {cameraError}
                </div>
              )}

              <div className="grid sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    Camera Lens
                  </label>
                  <select
                    disabled={isBroadcasting}
                    value={facingMode}
                    onChange={(e) => setFacingMode(e.target.value as 'environment' | 'user')}
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value="environment">Rear Track Camera</option>
                    <option value="user">Front Selfie / Pit Camera</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    Stream Smoothness (FPS)
                  </label>
                  <select
                    disabled={isBroadcasting}
                    value={fpsSetting}
                    onChange={(e) => setFpsSetting(Number(e.target.value))}
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value={8}>8 FPS (Low Data / 4G)</option>
                    <option value={12}>12 FPS (Balanced)</option>
                    <option value={18}>18 FPS (High Smoothness)</option>
                  </select>
                </div>

                {!isBroadcasting ? (
                  <button
                    type="button"
                    onClick={startBroadcast}
                    className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-500 font-black uppercase text-xs tracking-wider transition"
                  >
                    Go Live Now
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopBroadcast}
                    className="w-full py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-black uppercase text-xs tracking-wider transition"
                  >
                    Stop Stream
                  </button>
                )}
              </div>

              <video ref={videoRef} playsInline muted className="hidden" />
              <canvas ref={canvasRef} className="hidden" />
            </div>
          )}
        </div>
      )}

      {/* Main Live Stream Player + Live Timing Telemetry HUD */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-3xl overflow-hidden shadow-2xl">
        <div className="relative w-full aspect-video bg-zinc-950 flex items-center justify-center">
          {liveFrameDataUrl ? (
            <img
              src={liveFrameDataUrl}
              alt="ZAP Timing Live Track Feed"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="text-center p-8 space-y-2">
              <p className="text-xl sm:text-2xl font-black uppercase text-zinc-600">
                Track Livestream Standby
              </p>
              <p className="text-xs sm:text-sm text-zinc-500 max-w-md mx-auto">
                Waiting for Race Control trackside camera to go live. Live staging and run telemetry below update automatically.
              </p>
            </div>
          )}

          {/* Top-Right Live Viewer Badge */}
          <div className="absolute top-3 right-3 flex items-center gap-2">
            {streamStatus === 'LIVE' && (
              <span className="px-3 py-1 rounded-full bg-red-600 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-lg">
                <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                LIVE • {viewerCount}
              </span>
            )}
          </div>
        </div>

        {/* Lower-Third Live Timing Telemetry Bar */}
        <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-zinc-800 bg-zinc-950 border-t border-zinc-800">
          {/* Currently Staged / On Track */}
          <div className="p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                In Staging / On Track
              </p>
              {stagedCars.length > 0 ? (
                <p className="text-sm font-bold mt-0.5">
                  {stagedCars
                    .map((c) => `#${c.permanent_number} ${c.full_name} (${c.car_make})`)
                    .join('  vs  ')}
                </p>
              ) : (
                <p className="text-xs text-zinc-500 mt-0.5">Staging lane clear</p>
              )}
            </div>
          </div>

          {/* Latest Official Time */}
          <div className="p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
                Latest Official Pass
              </p>
              {latestRun ? (
                <p className="text-sm font-bold mt-0.5">
                  <span className="text-red-400 mr-1.5">
                    #{latestRun.race_entries?.permanent_number}
                  </span>
                  {latestRun.race_entries?.full_name} —{' '}
                  <span className="font-mono text-emerald-400">
                    {(latestRun.final_time_ms / 1000).toFixed(3)}s
                  </span>
                  {latestRun.trap_speed_kmh ? ` @ ${latestRun.trap_speed_kmh} km/h` : ''}
                </p>
              ) : (
                <p className="text-xs text-zinc-500 mt-0.5">Waiting for first run</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
