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

export function InCarDragyMeter({ driverProfile, onRunSaved }: { driverProfile: any; onRunSaved?: () => void }) {
  const [armed, setArmed] = useState(false);
  const [liveTrackStatus, setLiveTrackStatus] = useState<string>(driverProfile?.track_status || "paddock");
  const isClearedForTrack = liveTrackStatus === "staging" || liveTrackStatus === "on_track";
  const [simulating, setSimulating] = useState(false);
  const [cameraLens, setCameraLens] = useState<'environment' | 'user'>('environment');
  const [treeType, setTreeType] = useState<'SPORTSMAN' | 'PRO' | 'TRACK_SYNC'>('SPORTSMAN');
  const [cameraOn, setCameraOn] = useState(false);
  const [mainStreamLive, setMainStreamLive] = useState(false);
  const lastMainStreamPingRef = useRef<number>(0);

  const [speedKmh, setSpeedKmh] = useState(0);
  const [distanceM, setDistanceM] = useState(0);
  const [currentG, setCurrentG] = useState(0);
  const [peakG, setPeakG] = useState(0);
  const [gpsStatus, setGpsStatus] = useState('Standby');
  const [trackLocation, setTrackLocation] = useState<string>('');
  const [treeLight, setTreeLight] = useState<'IDLE' | 'AMBER_1' | 'AMBER_2' | 'AMBER_3' | 'GREEN' | 'RED_FOUL'>('IDLE');
  const [runStatus, setRunStatus] = useState<'STANDBY' | 'READY_TO_LAUNCH' | 'LAUNCHED' | 'COMPLETE' | 'ABORTED'>('STANDBY');

  const [splits, setSplits] = useState<{
    rtMs?: number;
    isFoul?: boolean;
    t0_60?: number;
    t0_100?: number;
    t100_200?: number;
    tEighth?: number;
    eighthSpeed?: number;
    tQuarter?: number;
    trapSpeed?: number;
    slopePercent?: number;
    slopeInvalid?: boolean;
  }>({});

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const channelRef = useRef<any>(null);
  const beamSubRef = useRef<any>(null);
  const heartbeatRef = useRef<NodeJS.Timeout | null>(null);
  const camTimerRef = useRef<NodeJS.Timeout | null>(null);
  const simTimerRef = useRef<NodeJS.Timeout | null>(null);
  const treeTimersRef = useRef<NodeJS.Timeout[]>([]);
  const motionHandlerRef = useRef<((e: DeviceMotionEvent) => void) | null>(null);

  const runStatusRef = useRef<'STANDBY' | 'READY_TO_LAUNCH' | 'LAUNCHED' | 'COMPLETE' | 'ABORTED'>('STANDBY');
  const greenEpochRef = useRef<number | null>(null);
  const launchTimeRef = useRef<number | null>(null);
  const launchCoordsRef = useRef<{ lat: number; lon: number } | null>(null);
  const launchAltRef = useRef<number | null>(null);
  const prevFixRef = useRef<{ lat: number; lon: number; time: number } | null>(null);
  const stoppedSinceRef = useRef<number | null>(null);
  const t100ReachedRef = useRef<number | null>(null);

  const speedRef = useRef<number>(0);
  const distanceRef = useRef<number>(0);
  const currentGRef = useRef<number>(0);
  const peakGRef = useRef<number>(0);
  const splitsRef = useRef<any>({});
  const locationRef = useRef<string>('');
  const geocodedOnceRef = useRef<boolean>(false);

  useEffect(() => {
    runStatusRef.current = runStatus;
  }, [runStatus]);

  const clearTreeTimers = () => {
    treeTimersRef.current.forEach((t) => clearTimeout(t));
    treeTimersRef.current = [];
  };

  useEffect(() => {
    setLiveTrackStatus(driverProfile?.track_status || "paddock");
    if (!driverProfile?.id) return;

    const statusSub = supabase
      .channel(`driver-staging-gate-${driverProfile.id}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "race_entries", filter: `id=eq.${driverProfile.id}` },
        (payload) => {
          const nextStatus = payload.new?.track_status || "paddock";
          setLiveTrackStatus(nextStatus);
          if (nextStatus !== "staging" && nextStatus !== "on_track") {
            disarmMeter();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(statusSub);
    };
  }, [driverProfile?.id, driverProfile?.track_status]);

  useEffect(() => {
    const ch = supabase.channel('zap-live-track-stream');
    ch
      .on('broadcast', { event: 'video-frame' }, () => {
        lastMainStreamPingRef.current = Date.now();
        setMainStreamLive(true);
      })
      .on('broadcast', { event: 'stream-ended' }, () => {
        lastMainStreamPingRef.current = 0;
        setMainStreamLive(false);
      })
      .subscribe();

    const liveCheck = setInterval(() => {
      if (lastMainStreamPingRef.current > 0 && Date.now() - lastMainStreamPingRef.current > 4000) {
        setMainStreamLive(false);
      }
    }, 2000);
    channelRef.current = ch;

    const beamSub = supabase
      .channel('incar-tree-sync')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'track_beams', filter: 'id=eq.1' },
        (payload) => {
          if (runStatusRef.current !== 'READY_TO_LAUNCH') return;
          const tState = payload.new?.tree_state;
          if (tState === 'AMBER_1' || tState === 'AMBER_2' || tState === 'AMBER_3') {
            setTreeLight(tState);
            playTone(440, 140);
          } else if (tState === 'GREEN') {
            greenEpochRef.current = Date.now();
            setTreeLight('GREEN');
            playTone(880, 320);
          } else if (tState === 'RED_LANE_1' || tState === 'RED_LANE_2') {
            setTreeLight('RED_FOUL');
            playTone(220, 400);
          }
        }
      )
      .subscribe();
    beamSubRef.current = beamSub;

    return () => {
      clearInterval(liveCheck);
      disarmMeter();
      supabase.removeChannel(ch);
      supabase.removeChannel(beamSub);
    };
  }, []);

  const broadcastLiveTelemetry = () => {
    if (!channelRef.current || !driverProfile) return;
    const s = splitsRef.current;
    const rtText = s.rtMs !== undefined ? `${s.rtMs >= 0 ? '+' : ''}${(s.rtMs / 1000).toFixed(3)}s` : null;

    channelRef.current.send({
      type: 'broadcast',
      event: 'zap-gps-telemetry',
      payload: {
        carNumber: driverProfile.permanent_number,
        driverName: driverProfile.full_name,
        trackLocation: locationRef.current || null,
        runStatus: runStatusRef.current,
        rt: rtText,
        isFoul: Boolean(s.isFoul),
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
        slopePercent: s.slopePercent !== undefined ? `${s.slopePercent > 0 ? "+" : ""}${s.slopePercent.toFixed(2)}%` : null,
        slopeInvalid: Boolean(s.slopeInvalid),
      },
    });
  };

  const resetToStandby = () => {
    clearTreeTimers();
    setRunStatus('STANDBY');
    runStatusRef.current = 'STANDBY';
    setTreeLight('IDLE');
    setSplits({});
    splitsRef.current = {};
    greenEpochRef.current = null;
    launchTimeRef.current = null;
    launchCoordsRef.current = null;
    launchAltRef.current = null;
    prevFixRef.current = null;
    stoppedSinceRef.current = null;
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

  const armCameraAndSensors = async () => {
    if (!isClearedForTrack) {
      setGpsStatus("Locked — Race Control must place your car in STAGING or ON TRACK first.");
      return;
    }
    setArmed(true);
    resetToStandby();
    geocodedOnceRef.current = false;
    setGpsStatus('Camera & GPS Armed — Pull to Start Line & Tap Ready');

    try {
      const DME = (window as any).DeviceMotionEvent;
      if (DME && typeof DME.requestPermission === 'function') await DME.requestPermission();
    } catch {}

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: cameraLens },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      }
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraOn(true);

        camTimerRef.current = setInterval(() => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || video.readyState < 2 || !channelRef.current || !driverProfile) return;

          canvas.width = 560;
          canvas.height = 315;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          ctx.drawImage(video, 0, 0, 560, 315);
          ctx.fillStyle = 'rgba(9, 9, 11, 0.78)';
          ctx.fillRect(12, 12, 245, 26);
          ctx.fillStyle = '#fbbf24';
          ctx.font = '900 12px sans-serif';
          ctx.fillText(`IN-CAR CAM • #${driverProfile.permanent_number} ${driverProfile.full_name}`, 20, 29);

          channelRef.current.send({
            type: 'broadcast',
            event: 'driver-cam-frame',
            payload: { image: canvas.toDataURL('image/jpeg', 0.55), carNumber: driverProfile.permanent_number, driverName: driverProfile.full_name },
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
          if (!geocodedOnceRef.current) {
            geocodedOnceRef.current = true;
            const geoApi = 'https://' + 'api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + pos.coords.latitude + '&longitude=' + pos.coords.longitude + '&localityLanguage=en';
            fetch(geoApi)
              .then((r) => r.json())
              .then((geo) => {
                const city = geo?.city || geo?.locality || '';
                const region = geo?.principalSubdivision || '';
                const formatted = [city, region].filter((v, i, arr) => v && arr.indexOf(v) === i).join(', ');
                if (formatted) {
                  locationRef.current = formatted;
                  setTrackLocation(formatted);
                  broadcastLiveTelemetry();
                }
              })
              .catch(() => {});
          }

          let kmh = pos.coords.speed !== null && pos.coords.speed >= 0 ? pos.coords.speed * 3.6 : 0;
          if (kmh === 0 && prevFixRef.current) {
            const dtSec = (now - prevFixRef.current.time) / 1000;
            if (dtSec > 0.2) {
              const stepM = haversineMeters(prevFixRef.current.lat, prevFixRef.current.lon, pos.coords.latitude, pos.coords.longitude);
              if (stepM > 1.5) kmh = (stepM / dtSec) * 3.6;
            }
          }
          prevFixRef.current = { lat: pos.coords.latitude, lon: pos.coords.longitude, time: now };

          speedRef.current = kmh;
          setSpeedKmh(Math.round(kmh));

          if (runStatusRef.current === 'LAUNCHED' && launchTimeRef.current) {
            if (kmh < 2) {
              if (!stoppedSinceRef.current) stoppedSinceRef.current = now;
              if (now - stoppedSinceRef.current >= 2500) {
                const reachedQuarter = Boolean(splitsRef.current.tQuarter);
                const stoppedDist = Math.round(distanceRef.current);
                resetToStandby();
                if (!reachedQuarter) {
                  setRunStatus('ABORTED');
                  runStatusRef.current = 'ABORTED';
                  setGpsStatus(`Aborted Run at ${stoppedDist}m (< 402m) — Tap Ready to Launch Again`);
                } else {
                  setGpsStatus('1/4 Mile Complete — Tap Ready to Launch Again');
                }
                broadcastLiveTelemetry();
                return;
              }
            } else {
              stoppedSinceRef.current = null;
            }
          }

          if (runStatusRef.current === 'READY_TO_LAUNCH' && kmh >= 3) {
            const launchEpoch = Date.now();
            const gEpoch = greenEpochRef.current;
            const isFoul = !gEpoch || launchEpoch < gEpoch;
            const rtMs = gEpoch ? launchEpoch - gEpoch : -150;

            clearTreeTimers();
            if (isFoul) {
              setTreeLight('RED_FOUL');
              playTone(220, 450);
            }

            launchTimeRef.current = now;
            launchCoordsRef.current = { lat: pos.coords.latitude, lon: pos.coords.longitude };
            launchAltRef.current = typeof pos.coords.altitude === "number" ? pos.coords.altitude : null;
            splitsRef.current = { rtMs, isFoul };
            setSplits({ rtMs, isFoul });
            setRunStatus('LAUNCHED');
            runStatusRef.current = 'LAUNCHED';
            setGpsStatus(isFoul ? `RED LIGHT FOUL (${(rtMs / 1000).toFixed(3)}s early)` : `LAUNCHED! Reaction Time: +${(rtMs / 1000).toFixed(3)}s`);
            broadcastLiveTelemetry();
          }

          if (runStatusRef.current === 'LAUNCHED' && launchTimeRef.current && launchCoordsRef.current) {
            const elapsed = Math.round(now - launchTimeRef.current);
            const distM = haversineMeters(launchCoordsRef.current.lat, launchCoordsRef.current.lon, pos.coords.latitude, pos.coords.longitude);
            distanceRef.current = distM;
            setDistanceM(Math.round(distM));

            const nextSplits = { ...splitsRef.current };
            if (kmh >= 60 && !nextSplits.t0_60) nextSplits.t0_60 = elapsed;
            if (kmh >= 100 && !nextSplits.t0_100) { nextSplits.t0_100 = elapsed; t100ReachedRef.current = now; }
            if (kmh >= 200 && t100ReachedRef.current && !nextSplits.t100_200) nextSplits.t100_200 = Math.round(now - t100ReachedRef.current);
            if (distM >= 201.17 && !nextSplits.tEighth) { nextSplits.tEighth = elapsed; nextSplits.eighthSpeed = Number(kmh.toFixed(1)); }
            if (distM >= 402.34 && !nextSplits.tQuarter) {
              nextSplits.tQuarter = elapsed;
              nextSplits.trapSpeed = Number(kmh.toFixed(1));

              let calcSlope = 0;
              if (launchAltRef.current !== null && typeof pos.coords.altitude === "number") {
                calcSlope = Number((((pos.coords.altitude - launchAltRef.current) / 402.34) * 100).toFixed(2));
              }
              const isDownhillInvalid = calcSlope <= -2.0;
              nextSplits.slopePercent = calcSlope;
              nextSplits.slopeInvalid = isDownhillInvalid;

              setRunStatus('COMPLETE');
              runStatusRef.current = 'COMPLETE';
              setGpsStatus(
                isDownhillInvalid
                  ? `INVALID RUN — Downhill Slope ${calcSlope.toFixed(2)}% (Exceeds -2.0% Limit)`
                  : `1/4 Mile Complete (Slope ${calcSlope > 0 ? "+" : ""}${calcSlope.toFixed(2)}%) — Stop to Re-Arm`
              );

              const note = nextSplits.isFoul
                ? "RED LIGHT (GPS)"
                : isDownhillInvalid
                ? `INVALID SLOPE (${calcSlope.toFixed(2)}%)`
                : "GPS PERSONAL";

              await supabase.from('race_runs').insert([
                {
                  entry_id: driverProfile.id,
                  event_name: 'ZAP In-Car GPS Telemetry',
                  track_location: locationRef.current || null,
                  event_date: computeTodaySast(),
                  total_time_ms: elapsed,
                  reaction_time_ms: Math.max(0, nextSplits.rtMs || 0),
                  penalty_ms: 0,
                  trap_speed_kmh: nextSplits.trapSpeed,
                  split_0_60_ms: nextSplits.t0_60 || null,
                  split_0_100_ms: nextSplits.t0_100 || null,
                  split_100_200_ms: nextSplits.t100_200 || null,
                  split_eighth_ms: nextSplits.tEighth || null,
                  peak_g_force: Number(peakGRef.current.toFixed(2)),
                  slope_percent: calcSlope,
                  status_note: note,
                  is_valid: false,
                },
              ]);
              if (onRunSaved) onRunSaved();
            }

            splitsRef.current = nextSplits;
            setSplits(nextSplits);
          }
        },
        (err) => setGpsStatus(`GPS Note: ${err.message}`),
        { enableHighAccuracy: true, maximumAge: 0 }
      );
    }
  };

  const pressReadyToLaunch = () => {
    resetToStandby();
    setRunStatus('READY_TO_LAUNCH');
    runStatusRef.current = 'READY_TO_LAUNCH';
    broadcastLiveTelemetry();

    if (treeType === 'TRACK_SYNC') {
      setGpsStatus('Staged — Watching Live Track Christmas Tree...');
      return;
    }

    setGpsStatus('Christmas Tree Active — Hold Brake Until GREEN!');
    const stepDelay = treeType === 'PRO' ? 400 : 500;

    if (treeType === 'PRO') {
      setTreeLight('AMBER_3');
      playTone(520, 160);
      const tGreen = setTimeout(() => {
        greenEpochRef.current = Date.now();
        setTreeLight('GREEN');
        playTone(880, 320);
        setGpsStatus('GREEN LIGHT — LAUNCH NOW!');
      }, stepDelay);
      treeTimersRef.current = [tGreen];
    } else {
      setTreeLight('AMBER_1');
      playTone(440, 140);
      const t2 = setTimeout(() => { setTreeLight('AMBER_2'); playTone(440, 140); }, stepDelay);
      const t3 = setTimeout(() => { setTreeLight('AMBER_3'); playTone(440, 140); }, stepDelay * 2);
      const tGreen = setTimeout(() => {
        greenEpochRef.current = Date.now();
        setTreeLight('GREEN');
        playTone(880, 320);
        setGpsStatus('GREEN LIGHT — LAUNCH NOW!');
      }, stepDelay * 3);
      treeTimersRef.current = [t2, t3, tGreen];
    }
  };

  const runDemoPass = () => {
    if (simTimerRef.current) clearInterval(simTimerRef.current);
    resetToStandby();
    setSimulating(true);
    setRunStatus('READY_TO_LAUNCH');
    runStatusRef.current = 'READY_TO_LAUNCH';
    setTreeLight('AMBER_1');
    playTone(440, 120);

    setTimeout(() => { setTreeLight('AMBER_2'); playTone(440, 120); }, 350);
    setTimeout(() => { setTreeLight('AMBER_3'); playTone(440, 120); }, 700);
    setTimeout(() => {
      setTreeLight('GREEN');
      playTone(880, 300);

      setTimeout(() => {
        const simRt = 138;
        splitsRef.current = { rtMs: simRt, isFoul: false };
        setSplits({ rtMs: simRt, isFoul: false });
        setRunStatus('LAUNCHED');
        runStatusRef.current = 'LAUNCHED';
        setGpsStatus('Test Launch — RT: +0.138s');

        const tStart = performance.now();
        let dist = 0;

        simTimerRef.current = setInterval(() => {
          const elapsedMs = Math.round(performance.now() - tStart);
          const tSec = elapsedMs / 1000;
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
          if (kmh >= 100 && !nextSplits.t0_100) { nextSplits.t0_100 = elapsedMs; t100ReachedRef.current = performance.now(); }
          if (kmh >= 200 && t100ReachedRef.current && !nextSplits.t100_200) nextSplits.t100_200 = Math.round(performance.now() - t100ReachedRef.current);
          if (dist >= 201.17 && !nextSplits.tEighth) { nextSplits.tEighth = elapsedMs; nextSplits.eighthSpeed = Number(kmh.toFixed(1)); }
          if (dist >= 402.34 && !nextSplits.tQuarter) {
            nextSplits.tQuarter = elapsedMs;
            nextSplits.trapSpeed = Number(kmh.toFixed(1));
            nextSplits.slopePercent = -0.35;
            nextSplits.slopeInvalid = false;
            setRunStatus('COMPLETE');
            runStatusRef.current = 'COMPLETE';
            setSimulating(false);
            if (simTimerRef.current) clearInterval(simTimerRef.current);
          }

          splitsRef.current = nextSplits;
          setSplits(nextSplits);
          broadcastLiveTelemetry();
        }, 100);
      }, 138);
    }, 1050);
  };

  const disarmMeter = () => {
    clearTreeTimers();
    if (watchIdRef.current !== null) { navigator.geolocation.clearWatch(watchIdRef.current); watchIdRef.current = null; }
    if (heartbeatRef.current) { clearInterval(heartbeatRef.current); heartbeatRef.current = null; }
    if (camTimerRef.current) { clearInterval(camTimerRef.current); camTimerRef.current = null; }
    if (simTimerRef.current) { clearInterval(simTimerRef.current); simTimerRef.current = null; }
    if (videoRef.current?.srcObject) {
      (videoRef.current.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    if (motionHandlerRef.current) { window.removeEventListener('devicemotion', motionHandlerRef.current); motionHandlerRef.current = null; }
    if (channelRef.current) { channelRef.current.send({ type: 'broadcast', event: 'driver-cam-ended', payload: {} }); }
    setSimulating(false);
    setCameraOn(false);
    setArmed(false);
  };

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-black uppercase tracking-widest text-red-400">In-Car Camera, GPS & Reaction Tree</span>
          <h3 className="text-lg font-black uppercase">ZAP GPS Performance Meter & Cockpit Cam</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!armed ? (
            isClearedForTrack ? (
              <>
                <select value={cameraLens} onChange={(e) => setCameraLens(e.target.value as 'environment' | 'user')} className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-bold">
                  <option value="environment">Windscreen Cam (Rear)</option>
                  <option value="user">Driver Cockpit Cam (Front)</option>
                </select>
                <button type="button" onClick={armCameraAndSensors} className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-black uppercase tracking-wider transition">
                  1. Arm Cam & GPS
                </button>
              </>
            ) : (
              <span className="px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-bold text-amber-400">
                Status: {liveTrackStatus.toUpperCase()} — Awaiting Race Control Staging Call
              </span>
            )
          ) : (
            <>
              <select value={treeType} onChange={(e) => setTreeType(e.target.value as 'SPORTSMAN' | 'PRO' | 'TRACK_SYNC')} className="bg-zinc-950 border border-zinc-700 rounded-xl px-2.5 py-2 text-xs font-bold">
                <option value="SPORTSMAN">.500 Solo Tree</option>
                <option value="PRO">.400 Pro Tree</option>
                <option value="TRACK_SYNC">Sync Track Tree</option>
              </select>
              <button type="button" onClick={pressReadyToLaunch} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-black uppercase tracking-wider transition">
                2. Ready to Launch
              </button>
              <button type="button" disabled={simulating} onClick={runDemoPass} className="px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-black uppercase tracking-wider transition">
                Test Pass
              </button>
              <button type="button" onClick={disarmMeter} className="px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-black uppercase tracking-wider">
                Disarm
              </button>
            </>
          )}
        </div>
      </div>

      {armed && (
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5">
            <span className="text-xs font-black uppercase text-zinc-400">
              Launch Tree ({treeType === 'TRACK_SYNC' ? 'Live Track Sync' : treeType})
            </span>
            <div className="flex items-center gap-2">
              <span className={`w-5 h-5 rounded-full ${treeLight === 'AMBER_1' || treeLight === 'AMBER_3' ? 'bg-amber-400 shadow-md shadow-amber-400' : 'bg-zinc-800'}`} />
              <span className={`w-5 h-5 rounded-full ${treeLight === 'AMBER_2' || treeLight === 'AMBER_3' ? 'bg-amber-400 shadow-md shadow-amber-400' : 'bg-zinc-800'}`} />
              <span className={`w-5 h-5 rounded-full ${treeLight === 'AMBER_3' ? 'bg-amber-400 shadow-md shadow-amber-400' : 'bg-zinc-800'}`} />
              <span className={`w-6 h-6 rounded-full ${treeLight === 'GREEN' ? 'bg-emerald-500 shadow-md shadow-emerald-500' : 'bg-zinc-800'}`} />
              <span className={`w-6 h-6 rounded-full ${treeLight === 'RED_FOUL' ? 'bg-red-600 shadow-md shadow-red-600' : 'bg-zinc-800'}`} />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 items-center">
            <div className="relative aspect-video bg-black rounded-lg overflow-hidden border border-zinc-800">
              <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
              <canvas ref={canvasRef} className="hidden" />
              <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-red-600 text-[10px] font-black uppercase">
                {!cameraOn ? 'Camera Standby' : mainStreamLive ? 'ON AIR • Live Stream Active' : 'Driver Portal Only (Live Stream Offline)'}
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between">
                <div>
                  <span className="text-4xl font-mono font-black text-white">{speedKmh}</span>
                  <span className="text-xs font-bold text-zinc-400 ml-1.5">km/h</span>
                  <span className="text-xs font-mono text-emerald-400 ml-3">{distanceM}m</span>
                </div>
                <span className={`px-2.5 py-1 rounded text-xs font-black uppercase ${runStatus === 'ABORTED' || splits.isFoul ? 'bg-red-500/20 text-red-400' : runStatus === 'READY_TO_LAUNCH' ? 'bg-amber-400/20 text-amber-400' : 'bg-emerald-500/20 text-emerald-400'}`}>
                  {runStatus.replace(/_/g, ' ')}
                </span>
              </div>
              <p className="text-xs font-mono text-amber-400">Live: {currentG.toFixed(2)} G • Peak: {peakG.toFixed(2)} G</p>
              {splits.rtMs !== undefined && (
                <p className={`text-xs font-mono font-bold ${splits.isFoul ? 'text-red-400' : 'text-emerald-400'}`}>
                  Reaction Time: {splits.rtMs >= 0 ? '+' : ''}{(splits.rtMs / 1000).toFixed(3)}s {splits.isFoul ? '(RED LIGHT)' : ''}
                </p>
              )}
              <p className="text-[11px] text-zinc-400">{gpsStatus}</p>
              {trackLocation && <p className="text-[11px] font-semibold text-sky-400">📍 {trackLocation}</p>}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs font-mono pt-3 border-t border-zinc-800">
            <div>
              <span className="text-zinc-500 block text-[10px]">Reaction</span>
              <strong className={splits.isFoul ? 'text-red-400' : 'text-emerald-400'}>
                {splits.rtMs !== undefined ? `${splits.rtMs >= 0 ? '+' : ''}${(splits.rtMs / 1000).toFixed(3)}s` : '—'}
              </strong>
            </div>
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
              {splits.eighthSpeed && <span className="block text-[10px] text-sky-400">@ {splits.eighthSpeed} km/h</span>}
            </div>
            <div>
              <span className="text-zinc-500 block text-[10px]">1/4 Mile</span>
              <strong className="text-emerald-400">{splits.tQuarter ? `${(splits.tQuarter / 1000).toFixed(3)}s` : '—'}</strong>
              {splits.trapSpeed && <span className="block text-[10px] text-emerald-400">@ {splits.trapSpeed} km/h</span>}
              {splits.slopePercent !== undefined && (
                <span className={`block text-[10px] font-bold ${splits.slopeInvalid ? "text-red-400" : "text-zinc-400"}`}>
                  Slope: {splits.slopePercent > 0 ? "+" : ""}{splits.slopePercent.toFixed(2)}% {splits.slopeInvalid ? "(INVALID)" : "(VALID)"}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
