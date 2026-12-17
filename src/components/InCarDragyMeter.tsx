'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

function computeTodaySast() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date());
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function InCarDragyMeter({ driverProfile, onRunSaved }: { driverProfile: any; onRunSaved?: () => void }) {
  const [active, setActive] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [cameraLens, setCameraLens] = useState<'environment' | 'user'>('environment');
  const [cameraOn, setCameraOn] = useState(false);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [distanceM, setDistanceM] = useState(0);
  const [currentG, setCurrentG] = useState(0);
  const [peakG, setPeakG] = useState(0);
  const [gpsStatus, setGpsStatus] = useState('Standby');
  const [trackLocation, setTrackLocation] = useState<string>('');
  const [runStatus, setRunStatus] = useState<'READY' | 'LAUNCHED' | 'COMPLETE' | 'ABORTED'>('READY');
  const [splits, setSplits] = useState<{
    t0_60?: number;
    t0_100?: number;
    t100_200?: number;
    tEighth?: number;
    eighthSpeed?: number;
    tQuarter?: number;
    trapSpeed?: number;
  }>({});

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const channelRef = useRef<any>(null);
  const heartbeatRef = useRef<NodeJS.Timeout | null>(null);
  const camTimerRef = useRef<NodeJS.Timeout | null>(null);
  const simTimerRef = useRef<NodeJS.Timeout | null>(null);
  const motionHandlerRef = useRef<((e: DeviceMotionEvent) => void) | null>(null);

  const launchTimeRef = useRef<number | null>(null);
  const launchCoordsRef = useRef<{ lat: number; lon: number } | null>(null);
  const prevFixRef = useRef<{ lat: number; lon: number; time: number } | null>(null);
  const t100ReachedRef = useRef<number | null>(null);

  const speedRef = useRef<number>(0);
  const distanceRef = useRef<number>(0);
  const currentGRef = useRef<number>(0);
  const peakGRef = useRef<number>(0);
  const splitsRef = useRef<any>({});
  const locationRef = useRef<string>('');
  const geocodedOnceRef = useRef<boolean>(false);

  useEffect(() => {
    const ch = supabase.channel('zap-live-track-stream');
    ch.subscribe();
    channelRef.current = ch;
    return () => {
      stopMeter();
      supabase.removeChannel(ch);
    };
  }, []);

  const broadcastLiveTelemetry = () => {
    if (!channelRef.current || !driverProfile) return;
    const s = splitsRef.current;
    channelRef.current.send({
      type: 'broadcast',
      event: 'zap-gps-telemetry',
      payload: {
        carNumber: driverProfile.permanent_number,
        driverName: driverProfile.full_name,
        trackLocation: locationRef.current || null,
        runStatus: splitsRef.current.tQuarter ? "COMPLETE" : launchTimeRef.current ? "LAUNCHED" : "READY",
        speedKmh: Math.round(speedRef.current),
        distanceM: Math.round(distanceRef.current),
        currentG: currentGRef.current.toFixed(2),
        peakG: peakGRef.current.toFixed(2),
        t0_60: s.t0_60 ? `${(s.t0_60 / 1000).toFixed(2)}s` : null,
        t0_100: s.t0_100 ? `${(s.t0_100 / 1000).toFixed(2)}s` : null,
        t100_200: s.t100_200 ? `${(s.t100_200 / 1000).toFixed(2)}s` : null,
        tEighth: s.tEighth ? `${(s.tEighth / 1000).toFixed(3)}s` : null,
        eighthSpeed: s.eighthSpeed ? `${s.eighthSpeed} km/h` : null,
        tQuarter: s.tQuarter ? `${(s.tQuarter / 1000).toFixed(3)}s` : null,
        trapSpeed: s.trapSpeed ? `${s.trapSpeed} km/h` : null,
      },
    });
  };

  const resetRunCounters = () => {
    setRunStatus('READY');
    setSplits({});
    splitsRef.current = {};
    launchTimeRef.current = null;
    launchCoordsRef.current = null;
    prevFixRef.current = null;
    t100ReachedRef.current = null;
    speedRef.current = 0;
    distanceRef.current = 0;
    currentGRef.current = 0;
    peakGRef.current = 0;
    setSpeedKmh(0);
    setDistanceM(0);
    setCurrentG(0);
    setPeakG(0);
  };

  const startMeter = async () => {
    setActive(true);
    resetRunCounters();
    setGpsStatus('Acquiring GPS, Motion & In-Car Cam...');
    geocodedOnceRef.current = false;

    try {
      const DME = (window as any).DeviceMotionEvent;
      if (DME && typeof DME.requestPermission === 'function') {
        await DME.requestPermission();
      }
    } catch {}

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: cameraLens }, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } },
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraOn(true);

        camTimerRef.current = setInterval(() => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || video.readyState < 2 || !channelRef.current || !driverProfile) return;

          const w = 560;
          const h = 315;
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          ctx.drawImage(video, 0, 0, w, h);
          ctx.fillStyle = 'rgba(9, 9, 11, 0.78)';
          ctx.fillRect(12, 12, 245, 26);
          ctx.fillStyle = '#fbbf24';
          ctx.font = '900 12px sans-serif';
          ctx.fillText(`IN-CAR CAM • #${driverProfile.permanent_number} ${driverProfile.full_name}`, 20, 29);

          const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.55);
          channelRef.current.send({
            type: 'broadcast',
            event: 'driver-cam-frame',
            payload: { image: jpegDataUrl, carNumber: driverProfile.permanent_number, driverName: driverProfile.full_name },
          });
        }, 100);
      }
    } catch {
      setCameraOn(false);
    }

    if ('wakeLock' in navigator) {
      (navigator as any).wakeLock.request('screen').catch(() => {});
    }

    const onMotion = (e: DeviceMotionEvent) => {
      const acc = e.acceleration || e.accelerationIncludingGravity;
      if (acc && (acc.x !== null || acc.y !== null)) {
        const rawMs2 = Math.hypot(acc.x || 0, acc.y || 0);
        const netMs2 = e.acceleration ? rawMs2 : Math.max(0, rawMs2 - 9.81);
        const gForce = Math.min(3.5, netMs2 / 9.80665);
        currentGRef.current = gForce;
        setCurrentG(Number(gForce.toFixed(2)));
        if (gForce > peakGRef.current) {
          peakGRef.current = gForce;
          setPeakG(Number(gForce.toFixed(2)));
        }
      }
    };
    motionHandlerRef.current = onMotion;
    window.addEventListener('devicemotion', onMotion);

    broadcastLiveTelemetry();
    heartbeatRef.current = setInterval(broadcastLiveTelemetry, 150);

    if ('geolocation' in navigator) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        async (pos) => {
          const now = performance.now();
          setGpsStatus(`GPS Locked (±${Math.round(pos.coords.accuracy)}m)`);
          if (!geocodedOnceRef.current) {
            geocodedOnceRef.current = true;
            const geoApi = "https://" + "api.bigdatacloud.net/data/reverse-geocode-client?latitude=" + pos.coords.latitude + "&longitude=" + pos.coords.longitude + "&localityLanguage=en";
            fetch(geoApi)
              .then((r) => r.json())
              .then((geo) => {
                const city = geo?.city || geo?.locality || "";
                const region = geo?.principalSubdivision || "";
                const formatted = [city, region].filter((v, i, arr) => v && arr.indexOf(v) === i).join(", ");
                if (formatted) {
                  locationRef.current = formatted;
                  setTrackLocation(formatted);
                  broadcastLiveTelemetry();
                }
              })
              .catch(() => {});
          }

          // Use hardware Doppler speed if available, otherwise compute from GPS coordinate delta
          let kmh = pos.coords.speed !== null && pos.coords.speed >= 0 ? pos.coords.speed * 3.6 : 0;
          if (kmh === 0 && prevFixRef.current) {
            const dtSec = (now - prevFixRef.current.time) / 1000;
            if (dtSec > 0.2) {
              const stepM = haversineMeters(
                prevFixRef.current.lat,
                prevFixRef.current.lon,
                pos.coords.latitude,
                pos.coords.longitude
              );
              // Filter out stationary GPS jitter (< 1.5m)
              if (stepM > 1.5) kmh = (stepM / dtSec) * 3.6;
            }
          }
          prevFixRef.current = { lat: pos.coords.latitude, lon: pos.coords.longitude, time: now };

          speedRef.current = kmh;
          setSpeedKmh(Math.round(kmh));

          if (!launchTimeRef.current && kmh >= 3 && kmh < 35) {
            launchTimeRef.current = now;
            launchCoordsRef.current = { lat: pos.coords.latitude, lon: pos.coords.longitude };
            setRunStatus('LAUNCHED');
          }

          if (launchTimeRef.current && launchCoordsRef.current) {
            const elapsed = Math.round(now - launchTimeRef.current);
            const distM = haversineMeters(
              launchCoordsRef.current.lat,
              launchCoordsRef.current.lon,
              pos.coords.latitude,
              pos.coords.longitude
            );
            distanceRef.current = distM;
            setDistanceM(Math.round(distM));

            const nextSplits = { ...splitsRef.current };
            if (kmh >= 60 && !nextSplits.t0_60) nextSplits.t0_60 = elapsed;
            if (kmh >= 100 && !nextSplits.t0_100) {
              nextSplits.t0_100 = elapsed;
              t100ReachedRef.current = now;
            }
            if (kmh >= 200 && t100ReachedRef.current && !nextSplits.t100_200) {
              nextSplits.t100_200 = Math.round(now - t100ReachedRef.current);
            }
            if (distM >= 201.17 && !nextSplits.tEighth) {
              nextSplits.tEighth = elapsed;
              nextSplits.eighthSpeed = Number(kmh.toFixed(1));
            }
            if (distM >= 402.34 && !nextSplits.tQuarter) {
              nextSplits.tQuarter = elapsed;
              nextSplits.trapSpeed = Number(kmh.toFixed(1));
              setRunStatus('COMPLETE');

              await supabase.from('race_runs').insert([
                {
                  entry_id: driverProfile.id,
                  event_name: 'ZAP In-Car GPS Telemetry',
                  track_location: locationRef.current || null,
                  event_date: computeTodaySast(),
                  total_time_ms: elapsed,
                  reaction_time_ms: 0,
                  penalty_ms: 0,
                  trap_speed_kmh: nextSplits.trapSpeed,
                  split_0_60_ms: nextSplits.t0_60 || null,
                  split_0_100_ms: nextSplits.t0_100 || null,
                  split_100_200_ms: nextSplits.t100_200 || null,
                  split_eighth_ms: nextSplits.tEighth || null,
                  peak_g_force: Number(peakGRef.current.toFixed(2)),
                  status_note: 'GPS PERSONAL',
                  is_valid: false,
                },
              ]);
              if (onRunSaved) onRunSaved();
            }

            splitsRef.current = nextSplits;
            setSplits(nextSplits);
          }
        },
        (err) => {
          setGpsStatus(`GPS Note: ${err.message}`);
        },
        { enableHighAccuracy: true, maximumAge: 0 }
      );
    }
  };

  // Bench Test Run: Simulates a live 0 -> 225 km/h 1/4-mile pass so you can verify live HUD updates indoors
  const runDemoPass = () => {
    if (simTimerRef.current) clearInterval(simTimerRef.current);
    resetRunCounters();
    setSimulating(true);
    setRunStatus('LAUNCHED');
    setGpsStatus('Simulated 1/4-Mile Pass Active');

    const tStart = performance.now();
    let dist = 0;

    simTimerRef.current = setInterval(() => {
      const elapsedMs = Math.round(performance.now() - tStart);
      const tSec = elapsedMs / 1000;

      // Realistic ~10.2s 1/4-mile acceleration curve
      const kmh = Math.min(228, 228 * (1 - Math.exp(-tSec / 4.2)));
      const gForce = Math.max(0.18, 0.96 * Math.exp(-tSec / 3.8));
      dist += (kmh / 3.6) * 0.1;

      speedRef.current = kmh;
      distanceRef.current = dist;
      currentGRef.current = gForce;
      if (gForce > peakGRef.current) peakGRef.current = gForce;

      setSpeedKmh(Math.round(kmh));
      setDistanceM(Math.round(dist));
      setCurrentG(Number(gForce.toFixed(2)));
      setPeakG(Number(peakGRef.current.toFixed(2)));

      const nextSplits = { ...splitsRef.current };
      if (kmh >= 60 && !nextSplits.t0_60) nextSplits.t0_60 = elapsedMs;
      if (kmh >= 100 && !nextSplits.t0_100) {
        nextSplits.t0_100 = elapsedMs;
        t100ReachedRef.current = performance.now();
      }
      if (kmh >= 200 && t100ReachedRef.current && !nextSplits.t100_200) {
        nextSplits.t100_200 = Math.round(performance.now() - t100ReachedRef.current);
      }
      if (dist >= 201.17 && !nextSplits.tEighth) { nextSplits.tEighth = elapsedMs; nextSplits.eighthSpeed = Number(kmh.toFixed(1)); }
      if (dist >= 402.34 && !nextSplits.tQuarter) {
        nextSplits.tQuarter = elapsedMs;
        nextSplits.trapSpeed = Number(kmh.toFixed(1));
        setRunStatus('COMPLETE');
        setSimulating(false);
        if (simTimerRef.current) clearInterval(simTimerRef.current);
      }

      splitsRef.current = nextSplits;
      setSplits(nextSplits);
      broadcastLiveTelemetry();
    }, 100);
  };

  const stopMeter = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (heartbeatRef.current) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
    if (camTimerRef.current) {
      clearInterval(camTimerRef.current);
      camTimerRef.current = null;
    }
    if (simTimerRef.current) {
      clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    if (videoRef.current?.srcObject) {
      (videoRef.current.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    if (motionHandlerRef.current) {
      window.removeEventListener('devicemotion', motionHandlerRef.current);
      motionHandlerRef.current = null;
    }
    if (channelRef.current) {
      channelRef.current.send({ type: 'broadcast', event: 'driver-cam-ended', payload: {} });
    }
    setSimulating(false);
    setCameraOn(false);
    setActive(false);
  };

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-black uppercase tracking-widest text-red-400">
            In-Car Camera, GPS & G-Force Box
          </span>
          <h3 className="text-lg font-black uppercase">ZAP GPS Performance Meter & Cockpit Cam</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!active && (
            <select
              value={cameraLens}
              onChange={(e) => setCameraLens(e.target.value as 'environment' | 'user')}
              className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-bold"
            >
              <option value="environment">Windscreen Cam (Rear)</option>
              <option value="user">Driver Cockpit Cam (Front)</option>
            </select>
          )}
          {!active ? (
            <button
              type="button"
              onClick={startMeter}
              className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-black uppercase tracking-wider transition"
            >
              Arm In-Car GPS & Cam
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={simulating}
                onClick={runDemoPass}
                className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-black uppercase tracking-wider transition"
              >
                {simulating ? 'Running Test...' : 'Test Pass (Indoor)'}
              </button>
              <button
                type="button"
                onClick={stopMeter}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-black uppercase tracking-wider"
              >
                Stop Meter & Cam
              </button>
            </>
          )}
        </div>
      </div>

      {active && (
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-4">
          <div className="grid sm:grid-cols-2 gap-4 items-center">
            <div className="relative aspect-video bg-black rounded-lg overflow-hidden border border-zinc-800">
              <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
              <canvas ref={canvasRef} className="hidden" />
              <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-red-600 text-[10px] font-black uppercase">
                {cameraOn ? 'Streaming Live to Track Feed' : 'Camera Standby'}
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between">
                <div>
                  <span className="text-4xl font-mono font-black text-white">{speedKmh}</span>
                  <span className="text-xs font-bold text-zinc-400 ml-1.5">km/h</span>
                  <span className="text-xs font-mono text-emerald-400 ml-3">{distanceM}m</span>
                </div>
                <span className={`px-2.5 py-1 rounded text-xs font-black uppercase ${runStatus === 'ABORTED' ? 'bg-red-500/20 text-red-400' : 'bg-emerald-500/20 text-emerald-400'}`}>
                  {runStatus}
                </span>
              </div>
              <p className="text-xs font-mono text-amber-400">
                Live: {currentG.toFixed(2)} G • Peak: {peakG.toFixed(2)} G
              </p>
              <p className="text-[11px] text-zinc-400">{gpsStatus}</p>
              {trackLocation && <p className="text-[11px] font-semibold text-sky-400">📍 {trackLocation}</p>}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono pt-3 border-t border-zinc-800">
            <div>
              <span className="text-zinc-500 block text-[10px]">0-60 km/h</span>
              <strong>{splits.t0_60 ? `${(splits.t0_60 / 1000).toFixed(2)}s` : '—'}</strong>
            </div>
            <div>
              <span className="text-zinc-500 block text-[10px]">0-100 km/h</span>
              <strong className="text-emerald-400">{splits.t0_100 ? `${(splits.t0_100 / 1000).toFixed(2)}s` : '—'}</strong>
            </div>
            <div>
              <span className="text-zinc-500 block text-[10px]">100-200 km/h</span>
              <strong className="text-amber-400">{splits.t100_200 ? `${(splits.t100_200 / 1000).toFixed(2)}s` : '—'}</strong>
            </div>
            <div>
              <span className="text-zinc-500 block text-[10px]">1/8 Mile</span>
              <strong>{splits.tEighth ? `${(splits.tEighth / 1000).toFixed(3)}s` : '—'}</strong>
            </div>
            <div>
              <span className="text-zinc-500 block text-[10px]">1/4 Mile</span>
              <strong className="text-emerald-400">{splits.tQuarter ? `${(splits.tQuarter / 1000).toFixed(3)}s` : '—'}</strong>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
