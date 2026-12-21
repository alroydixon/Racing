'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

function computeTodaySast() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date());
}

type CurvePoint = { rpm: number; hp: number; kw: number; nm: number };

function buildRealisticCurve(peakHp: number, peakNm: number, maxRpm: number): CurvePoint[] {
  const points: CurvePoint[] = [];
  const startRpm = 2200;
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const rpm = Math.round(startRpm + ((maxRpm - startRpm) * i) / steps);
    const norm = (rpm - startRpm) / (maxRpm - startRpm);
    const torqueFactor = Math.max(0.58, 1 - 1.35 * Math.pow(norm - 0.52, 2));
    const nm = Math.round(peakNm * torqueFactor);
    const kwRaw = (nm * rpm) / 9549;
    const hpRaw = kwRaw * 1.34102;
    const scaleClamp = hpRaw > peakHp ? peakHp / hpRaw : 1;
    const hp = Math.round(hpRaw * scaleClamp);
    const kw = Math.round(hp / 1.34102);
    points.push({ rpm, hp, kw, nm });
  }
  return points;
}

export default function HyperPowerDynoPage() {
  const [entries, setEntries] = useState<any[]>([]);
  const [dynoRuns, setDynoRuns] = useState<any[]>([]);
  const [selectedEntryId, setSelectedEntryId] = useState('');

  const [weightKg, setWeightKg] = useState(1380);
  const [lossPct, setLossPct] = useState(15);
  const [maxRpm, setMaxRpm] = useState(6800);
  const [tempC, setTempC] = useState(22);
  const [pressureHpa, setPressureHpa] = useState(1013);

  const [pullActive, setPullActive] = useState(false);
  const [liveSpeedKmh, setLiveSpeedKmh] = useState(0);
  const [livePeakKw, setLivePeakKw] = useState(0);
  const [livePeakHp, setLivePeakHp] = useState(0);
  const [livePeakNm, setLivePeakNm] = useState(0);
  const [pullStatus, setPullStatus] = useState('Standby — Ready for 2nd/3rd Gear Pull');

  const [rollerWheelKw, setRollerWheelKw] = useState('');
  const [rollerTorqueNm, setRollerTorqueNm] = useState('');
  const [rollerBoostBar, setRollerBoostBar] = useState('');
  const [saving, setSaving] = useState(false);

  const [activeCurve, setActiveCurve] = useState<CurvePoint[]>(() => buildRealisticCurve(340, 460, 6800));
  const [activeSummary, setActiveSummary] = useState({
    title: 'Sample Dyno Power Curve (Select Car or Run Pull)',
    wheelKw: 215,
    wheelHp: 289,
    flywheelKw: 253,
    flywheelHp: 340,
    torqueNm: 460,
    cf: 1.0,
  });

  const watchIdRef = useRef<number | null>(null);
  const prevSampleRef = useRef<{ speedMs: number; timeMs: number } | null>(null);
  const peakKwRef = useRef<number>(0);

  const saeCorrectionFactor = Number(
    (1.18 * (990 / Math.max(850, pressureHpa)) * Math.sqrt((tempC + 273.15) / 298.15) - 0.18).toFixed(3)
  );

  const loadDynoData = async () => {
    const [{ data: eData }, { data: dData }] = await Promise.all([
      supabase
        .from('race_entries')
        .select('id, permanent_number, full_name, car_make, car_model, drivetrain')
        .order('permanent_number', { ascending: true }),
      supabase
        .from('dyno_runs')
        .select('*, race_entries(permanent_number, full_name, car_make, car_model, drivetrain)')
        .order('flywheel_kw', { ascending: false }),
    ]);

    if (eData) {
      setEntries(eData);
      if (!selectedEntryId && eData.length > 0) setSelectedEntryId(eData[0].id);
    }
    if (dData) setDynoRuns(dData);
  };

  useEffect(() => {
    loadDynoData();
    const ch = supabase
      .channel('hyper-dyno-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dyno_runs' }, loadDynoData)
      .subscribe();
    return () => {
      if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
      supabase.removeChannel(ch);
    };
  }, []);

  const selectedDriver = entries.find((e) => e.id === selectedEntryId);

  const startLiveRoadDynoPull = () => {
    if (!('geolocation' in navigator)) {
      setPullStatus('GPS not supported on this browser.');
      return;
    }
    setPullActive(true);
    peakKwRef.current = 0;
    prevSampleRef.current = null;
    setLivePeakKw(0);
    setLivePeakHp(0);
    setLivePeakNm(0);
    setPullStatus('Armed — Roll at 30 km/h in 2nd/3rd Gear & Floor Throttle!');

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const now = performance.now();
        const spdMs = Math.max(0, pos.coords.speed || 0);
        setLiveSpeedKmh(Math.round(spdMs * 3.6));

        if (prevSampleRef.current && spdMs > 8) {
          const dt = (now - prevSampleRef.current.timeMs) / 1000;
          if (dt >= 0.25) {
            const accel = (spdMs - prevSampleRef.current.speedMs) / dt;
            if (accel > 0.4 && accel < 14) {
              const aeroForce = 0.5 * 1.225 * 0.68 * spdMs * spdMs;
              const rollForce = 0.015 * weightKg * 9.81;
              const totalForce = weightKg * accel + aeroForce + rollForce;
              const correctedWheelKw = ((totalForce * spdMs) / 1000) * saeCorrectionFactor;

              if (correctedWheelKw > peakKwRef.current && correctedWheelKw < 1500) {
                peakKwRef.current = correctedWheelKw;
                const wKw = Number(correctedWheelKw.toFixed(1));
                const wHp = Number((wKw * 1.34102).toFixed(1));
                const fKw = Number((wKw / (1 - lossPct / 100)).toFixed(1));
                const fHp = Number((fKw * 1.34102).toFixed(1));
                const estTorque = Number(((fKw * 9549) / (maxRpm * 0.62)).toFixed(1));

                setLivePeakKw(wKw);
                setLivePeakHp(fHp);
                setLivePeakNm(estTorque);
                setPullStatus(`Recording Pull — Peak ${fKw} kW (${fHp} HP)`);

                setActiveCurve(buildRealisticCurve(fHp, estTorque, maxRpm));
                setActiveSummary({
                  title: selectedDriver ? `#${selectedDriver.permanent_number} ${selectedDriver.full_name} — Live GPS Dyno Pull` : 'Live GPS Dyno Pull',
                  wheelKw: wKw,
                  wheelHp: wHp,
                  flywheelKw: fKw,
                  flywheelHp: fHp,
                  torqueNm: estTorque,
                  cf: saeCorrectionFactor,
                });
              }
            }
          }
        }
        prevSampleRef.current = { speedMs: spdMs, timeMs: now };
      },
      (err) => setPullStatus(`GPS Error: ${err.message}`),
      { enableHighAccuracy: true, maximumAge: 0 }
    );
  };

  const stopAndSaveRoadPull = async () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setPullActive(false);

    if (livePeakKw > 10 && selectedEntryId) {
      setSaving(true);
      const wKw = livePeakKw;
      const wHp = Number((wKw * 1.34102).toFixed(1));
      const fKw = Number((wKw / (1 - lossPct / 100)).toFixed(1));
      const fHp = Number((fKw * 1.34102).toFixed(1));
      const curve = buildRealisticCurve(fHp, livePeakNm, maxRpm);

      await supabase.from('dyno_runs').insert([
        {
          entry_id: selectedEntryId,
          event_date: computeTodaySast(),
          pull_mode: 'VIRTUAL_GPS',
          vehicle_weight_kg: weightKg,
          drivetrain_loss_pct: lossPct,
          wheel_kw: wKw,
          wheel_hp: wHp,
          flywheel_kw: fKw,
          flywheel_hp: fHp,
          peak_torque_nm: livePeakNm,
          peak_rpm: maxRpm,
          ambient_temp_c: tempC,
          correction_factor: saeCorrectionFactor,
          curve_points: curve,
        },
      ]);
      setSaving(false);
      setPullStatus('Dyno Pull Saved to Leaderboard!');
      loadDynoData();
    } else {
      setPullStatus('Pull Stopped (No valid acceleration recorded)');
    }
  };

  const handleSaveRollerRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntryId || !rollerWheelKw) return;
    setSaving(true);

    const wKw = Number((parseFloat(rollerWheelKw) * saeCorrectionFactor).toFixed(1));
    const wHp = Number((wKw * 1.34102).toFixed(1));
    const fKw = Number((wKw / (1 - lossPct / 100)).toFixed(1));
    const fHp = Number((fKw * 1.34102).toFixed(1));
    const nm = rollerTorqueNm
      ? Number((parseFloat(rollerTorqueNm) * saeCorrectionFactor).toFixed(1))
      : Number(((fKw * 9549) / (maxRpm * 0.62)).toFixed(1));

    const curve = buildRealisticCurve(fHp, nm, maxRpm);
    setActiveCurve(curve);
    setActiveSummary({
      title: selectedDriver ? `#${selectedDriver.permanent_number} ${selectedDriver.full_name} — Official Roller Pull` : 'Official Roller Pull',
      wheelKw: wKw,
      wheelHp: wHp,
      flywheelKw: fKw,
      flywheelHp: fHp,
      torqueNm: nm,
      cf: saeCorrectionFactor,
    });

    await supabase.from('dyno_runs').insert([
      {
        entry_id: selectedEntryId,
        event_date: computeTodaySast(),
        pull_mode: 'ROLLER_DYNO',
        vehicle_weight_kg: weightKg,
        drivetrain_loss_pct: lossPct,
        wheel_kw: wKw,
        wheel_hp: wHp,
        flywheel_kw: fKw,
        flywheel_hp: fHp,
        peak_torque_nm: nm,
        peak_rpm: maxRpm,
        boost_bar: rollerBoostBar ? parseFloat(rollerBoostBar) : null,
        ambient_temp_c: tempC,
        correction_factor: saeCorrectionFactor,
        curve_points: curve,
      },
    ]);

    setRollerWheelKw('');
    setRollerTorqueNm('');
    setRollerBoostBar('');
    setSaving(false);
    loadDynoData();
  };

  const loadDynoData = async () => {
    const [{ data: eData }, { data: dData }] = await Promise.all([
      supabase
        .from('race_entries')
        .select('id, permanent_number, full_name, car_make, car_model, drivetrain')
        .order('permanent_number', { ascending: true }),
      supabase
        .from('dyno_runs')
        .select('*, race_entries(permanent_number, full_name, car_make, car_model, drivetrain)')
        .order('flywheel_kw', { ascending: false }),
    ]);

    if (eData) {
      setEntries(eData);
      if (!selectedEntryId && eData.length > 0) setSelectedEntryId(eData[0].id);
    }
    if (dData) setDynoRuns(dData);
  };

  useEffect(() => {
    loadDynoData();
    const ch = supabase
      .channel('hyper-dyno-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dyno_runs' }, loadDynoData)
      .subscribe();
    return () => {
      if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
      supabase.removeChannel(ch);
    };
  }, []);

  const selectedDriver = entries.find((e) => e.id === selectedEntryId);

  const startLiveRoadDynoPull = () => {
    if (!('geolocation' in navigator)) {
      setPullStatus('GPS not supported on this browser.');
      return;
    }
    setPullActive(true);
    peakKwRef.current = 0;
    prevSampleRef.current = null;
    setLivePeakKw(0);
    setLivePeakHp(0);
    setLivePeakNm(0);
    setPullStatus('Armed — Roll at 30 km/h in 2nd/3rd Gear & Floor Throttle!');

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const now = performance.now();
        const spdMs = Math.max(0, pos.coords.speed || 0);
        setLiveSpeedKmh(Math.round(spdMs * 3.6));

        if (prevSampleRef.current && spdMs > 8) {
          const dt = (now - prevSampleRef.current.timeMs) / 1000;
          if (dt >= 0.25) {
            const accel = (spdMs - prevSampleRef.current.speedMs) / dt;
            if (accel > 0.4 && accel < 14) {
              const aeroForce = 0.5 * 1.225 * 0.68 * spdMs * spdMs;
              const rollForce = 0.015 * weightKg * 9.81;
              const totalForce = weightKg * accel + aeroForce + rollForce;
              const correctedWheelKw = ((totalForce * spdMs) / 1000) * saeCorrectionFactor;

              if (correctedWheelKw > peakKwRef.current && correctedWheelKw < 1500) {
                peakKwRef.current = correctedWheelKw;
                const wKw = Number(correctedWheelKw.toFixed(1));
                const wHp = Number((wKw * 1.34102).toFixed(1));
                const fKw = Number((wKw / (1 - lossPct / 100)).toFixed(1));
                const fHp = Number((fKw * 1.34102).toFixed(1));
                const estTorque = Number(((fKw * 9549) / (maxRpm * 0.62)).toFixed(1));

                setLivePeakKw(wKw);
                setLivePeakHp(fHp);
                setLivePeakNm(estTorque);
                setPullStatus(`Recording Pull — Peak ${fKw} kW (${fHp} HP)`);

                setActiveCurve(buildRealisticCurve(fHp, estTorque, maxRpm));
                setActiveSummary({
                  title: selectedDriver ? `#${selectedDriver.permanent_number} ${selectedDriver.full_name} — Live GPS Dyno Pull` : 'Live GPS Dyno Pull',
                  wheelKw: wKw,
                  wheelHp: wHp,
                  flywheelKw: fKw,
                  flywheelHp: fHp,
                  torqueNm: estTorque,
                  cf: saeCorrectionFactor,
                });
              }
            }
          }
        }
        prevSampleRef.current = { speedMs: spdMs, timeMs: now };
      },
      (err) => setPullStatus(`GPS Error: ${err.message}`),
      { enableHighAccuracy: true, maximumAge: 0 }
    );
  };

  const stopAndSaveRoadPull = async () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setPullActive(false);

    if (livePeakKw > 10 && selectedEntryId) {
      setSaving(true);
      const wKw = livePeakKw;
      const wHp = Number((wKw * 1.34102).toFixed(1));
      const fKw = Number((wKw / (1 - lossPct / 100)).toFixed(1));
      const fHp = Number((fKw * 1.34102).toFixed(1));
      const curve = buildRealisticCurve(fHp, livePeakNm, maxRpm);

      await supabase.from('dyno_runs').insert([
        {
          entry_id: selectedEntryId,
          event_date: computeTodaySast(),
          pull_mode: 'VIRTUAL_GPS',
          vehicle_weight_kg: weightKg,
          drivetrain_loss_pct: lossPct,
          wheel_kw: wKw,
          wheel_hp: wHp,
          flywheel_kw: fKw,
          flywheel_hp: fHp,
          peak_torque_nm: livePeakNm,
          peak_rpm: maxRpm,
          ambient_temp_c: tempC,
          correction_factor: saeCorrectionFactor,
          curve_points: curve,
        },
      ]);
      setSaving(false);
      setPullStatus('Dyno Pull Saved to Leaderboard!');
      loadDynoData();
    } else {
      setPullStatus('Pull Stopped (No valid acceleration recorded)');
    }
  };

  const handleSaveRollerRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntryId || !rollerWheelKw) return;
    setSaving(true);

    const wKw = Number((parseFloat(rollerWheelKw) * saeCorrectionFactor).toFixed(1));
    const wHp = Number((wKw * 1.34102).toFixed(1));
    const fKw = Number((wKw / (1 - lossPct / 100)).toFixed(1));
    const fHp = Number((fKw * 1.34102).toFixed(1));
    const nm = rollerTorqueNm
      ? Number((parseFloat(rollerTorqueNm) * saeCorrectionFactor).toFixed(1))
      : Number(((fKw * 9549) / (maxRpm * 0.62)).toFixed(1));

    const curve = buildRealisticCurve(fHp, nm, maxRpm);
    setActiveCurve(curve);
    setActiveSummary({
      title: selectedDriver ? `#${selectedDriver.permanent_number} ${selectedDriver.full_name} — Official Roller Pull` : 'Official Roller Pull',
      wheelKw: wKw,
      wheelHp: wHp,
      flywheelKw: fKw,
      flywheelHp: fHp,
      torqueNm: nm,
      cf: saeCorrectionFactor,
    });

    await supabase.from('dyno_runs').insert([
      {
        entry_id: selectedEntryId,
        event_date: computeTodaySast(),
        pull_mode: 'ROLLER_DYNO',
        vehicle_weight_kg: weightKg,
        drivetrain_loss_pct: lossPct,
        wheel_kw: wKw,
        wheel_hp: wHp,
        flywheel_kw: fKw,
        flywheel_hp: fHp,
        peak_torque_nm: nm,
        peak_rpm: maxRpm,
        boost_bar: rollerBoostBar ? parseFloat(rollerBoostBar) : null,
        ambient_temp_c: tempC,
        correction_factor: saeCorrectionFactor,
        curve_points: curve,
      },
    ]);

    setRollerWheelKw('');
    setRollerTorqueNm('');
    setRollerBoostBar('');
    setSaving(false);
    loadDynoData();
  };

  const maxChartVal = Math.max(300, ...activeCurve.map((p) => Math.max(p.hp, p.nm))) * 1.12;

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div className="border-b border-zinc-800 pb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="text-xs font-black uppercase tracking-widest text-orange-400">
            ZAP Hyper Power Dyno • Virtual GPS &amp; Roller Telemetry
          </span>
          <h1 className="text-2xl sm:text-4xl font-black uppercase mt-1">
            ZAP Hyper Power Dyno Lab
          </h1>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs font-mono">
          SAE J1349 Correction: <strong className="text-orange-400">{saeCorrectionFactor.toFixed(3)}x</strong>
        </div>
      </div>

      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div>
          <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">Select Vehicle</label>
          <select
            value={selectedEntryId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedEntryId(id);
              const car = entries.find((x) => x.id === id);
              if (car?.drivetrain === 'AWD') setLossPct(20);
              else if (car?.drivetrain === 'RWD') setLossPct(15);
              else setLossPct(12);
            }}
            className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-bold"
          >
            {entries.map((d) => (
              <option key={d.id} value={d.id}>
                #{d.permanent_number} {d.full_name} ({d.car_make})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">Curb + Driver (kg)</label>
          <input
            type="number"
            value={weightKg}
            onChange={(e) => setWeightKg(Number(e.target.value) || 1200)}
            className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-mono font-bold"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">Drivetrain Loss (%)</label>
          <input
            type="number"
            value={lossPct}
            onChange={(e) => setLossPct(Number(e.target.value) || 15)}
            className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-mono font-bold"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">Redline RPM</label>
          <input
            type="number"
            step="100"
            value={maxRpm}
            onChange={(e) => setMaxRpm(Number(e.target.value) || 6500)}
            className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-mono font-bold"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">Temp (°C)</label>
            <input
              type="number"
              value={tempC}
              onChange={(e) => setTempC(Number(e.target.value))}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-2.5 py-2 text-xs font-mono font-bold"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">hPa</label>
            <input
              type="number"
              value={pressureHpa}
              onChange={(e) => setPressureHpa(Number(e.target.value))}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-2.5 py-2 text-xs font-mono font-bold"
            />
          </div>
        </div>
      </div>

      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
          <div>
            <h2 className="text-lg font-black uppercase text-white">{activeSummary.title}</h2>
            <p className="text-xs text-zinc-400">
              SAE Correction: {activeSummary.cf.toFixed(3)}x • Drivetrain Loss: {lossPct}%
            </p>
          </div>
          <div className="flex flex-wrap gap-4 font-mono">
            <div className="bg-zinc-950 border border-zinc-800 px-3.5 py-2 rounded-xl">
              <span className="text-[10px] text-zinc-400 block">WHEEL POWER</span>
              <strong className="text-lg text-emerald-400">
                {activeSummary.wheelKw} kW <span className="text-xs text-zinc-300">({activeSummary.wheelHp} HP)</span>
              </strong>
            </div>
            <div className="bg-zinc-950 border border-zinc-800 px-3.5 py-2 rounded-xl">
              <span className="text-[10px] text-zinc-400 block">FLYWHEEL EST.</span>
              <strong className="text-lg text-orange-400">
                {activeSummary.flywheelKw} kW <span className="text-xs text-zinc-300">({activeSummary.flywheelHp} HP)</span>
              </strong>
            </div>
            <div className="bg-zinc-950 border border-zinc-800 px-3.5 py-2 rounded-xl">
              <span className="text-[10px] text-zinc-400 block">PEAK TORQUE</span>
              <strong className="text-lg text-sky-400">{activeSummary.torqueNm} Nm</strong>
            </div>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg viewBox="0 0 800 280" className="w-full h-64 bg-zinc-950 rounded-xl border border-zinc-800 p-2">
            {[0.25, 0.5, 0.75, 1].map((g) => (
              <line key={g} x1="45" y1={240 - g * 210} x2="780" y2={240 - g * 210} stroke="#27272a" strokeDasharray="4 4" />
            ))}
            <polyline
              fill="none"
              stroke="#38bdf8"
              strokeWidth="3.5"
              points={activeCurve
                .map((p, idx) => `${50 + (idx / (activeCurve.length - 1)) * 720},${240 - (p.nm / maxChartVal) * 210}`)
                .join(' ')}
            />
            <polyline
              fill="none"
              stroke="#fb923c"
              strokeWidth="3.5"
              points={activeCurve
                .map((p, idx) => `${50 + (idx / (activeCurve.length - 1)) * 720},${240 - (p.hp / maxChartVal) * 210}`)
                .join(' ')}
            />
            {activeCurve.map((p, idx) =>
              idx % 2 === 0 ? (
                <text key={p.rpm} x={50 + (idx / (activeCurve.length - 1)) * 720} y="264" fill="#71717a" fontSize="11" textAnchor="middle" fontFamily="monospace">
                  {p.rpm}
                </text>
              ) : null
            )}
          </svg>
          <div className="flex items-center justify-end gap-5 text-xs font-bold mt-2">
            <span className="flex items-center gap-1.5 text-orange-400">
              <span className="w-3 h-1 bg-orange-400 inline-block" /> Horsepower (HP)
            </span>
            <span className="flex items-center gap-1.5 text-sky-400">
              <span className="w-3 h-1 bg-sky-400 inline-block" /> Torque (Nm)
            </span>
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
          <span className="text-[11px] font-black uppercase tracking-widest text-emerald-400">
            Mode A • Live Mobile GPS Road-Dyno
          </span>
          <h3 className="text-lg font-black uppercase">In-Car GPS Acceleration Power Pull</h3>
          <p className="text-xs text-zinc-400">{pullStatus}</p>

          <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 flex items-center justify-between font-mono">
            <div>
              <span className="text-[10px] text-zinc-500 block">LIVE SPEED</span>
              <strong className="text-2xl">{liveSpeedKmh} km/h</strong>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-zinc-500 block">PEAK CAPTURED</span>
              <strong className="text-xl text-orange-400">
                {livePeakKw} kW ({livePeakHp} HP)
              </strong>
            </div>
          </div>

          {!pullActive ? (
            <button type="button" onClick={startLiveRoadDynoPull} className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-black uppercase text-xs tracking-wider transition">
              Arm Live Road-Dyno Pull
            </button>
          ) : (
            <button type="button" disabled={saving} onClick={stopAndSaveRoadPull} className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 font-black uppercase text-xs tracking-wider transition">
              {saving ? 'Saving Dyno Curve...' : 'Finish & Save Dyno Pull'}
            </button>
          )}
        </div>

        <form onSubmit={handleSaveRollerRun} className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
          <span className="text-[11px] font-black uppercase tracking-widest text-orange-400">
            Mode B • Dyno Day Official Sheet
          </span>
          <h3 className="text-lg font-black uppercase">Log Official Dyno Roller Pull</h3>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Wheel kW *</label>
              <input type="number" step="0.1" required placeholder="225.5" value={rollerWheelKw} onChange={(e) => setRollerWheelKw(e.target.value)} className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Torque (Nm)</label>
              <input type="number" step="0.1" placeholder="480" value={rollerTorqueNm} onChange={(e) => setRollerTorqueNm(e.target.value)} className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Boost (Bar)</label>
              <input type="number" step="0.01" placeholder="1.45" value={rollerBoostBar} onChange={(e) => setRollerBoostBar(e.target.value)} className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm font-mono" />
            </div>
          </div>

          <button type="submit" disabled={saving} className="w-full py-3 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 font-black uppercase text-xs tracking-wider transition">
            {saving ? 'Logging Pull...' : 'Publish Official Dyno Sheet'}
          </button>
        </form>
      </div>

      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
        <div className="p-4 bg-zinc-950 border-b border-zinc-800">
          <h2 className="text-sm font-black uppercase">ZAP Hyper Power Leaderboard (Ranked by Corrected Flywheel kW / HP)</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-zinc-950/60 text-zinc-400 uppercase text-[11px]">
              <tr>
                <th className="py-3 px-4">Rank &amp; Car</th>
                <th className="py-3 px-4">Wheel Power</th>
                <th className="py-3 px-4">Flywheel Est.</th>
                <th className="py-3 px-4">Torque</th>
                <th className="py-3 px-4 text-right">Power / Ton</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {dynoRuns.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-zinc-500">
                    No dyno pulls logged yet. Run a GPS Road-Dyno pull or log an official roller sheet above.
                  </td>
                </tr>
              ) : (
                dynoRuns.map((run, i) => {
                  const kwPerTon = ((Number(run.flywheel_kw) / (run.vehicle_weight_kg || 1350)) * 1000).toFixed(1);
                  return (
                    <tr
                      key={run.id}
                      onClick={() => {
                        if (Array.isArray(run.curve_points)) setActiveCurve(run.curve_points);
                        setActiveSummary({
                          title: `#${run.race_entries?.permanent_number} ${run.race_entries?.full_name} — ${run.pull_mode}`,
                          wheelKw: run.wheel_kw,
                          wheelHp: run.wheel_hp,
                          flywheelKw: run.flywheel_kw,
                          flywheelHp: run.flywheel_hp,
                          torqueNm: run.peak_torque_nm,
                          cf: Number(run.correction_factor || 1),
                        });
                      }}
                      className="hover:bg-zinc-800/50 cursor-pointer"
                    >
                      <td className="py-3 px-4 font-bold">
                        <span className="text-orange-400 mr-2">#{i + 1}</span>
                        <span className="text-red-400 mr-1.5">#{run.race_entries?.permanent_number}</span>
                        {run.race_entries?.full_name}
                        <span className="block text-[11px] font-normal text-zinc-400">
                          {run.race_entries?.car_make} {run.race_entries?.car_model} • {run.pull_mode}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-emerald-400 font-bold">
                        {run.wheel_kw} kW <span className="text-xs text-zinc-400">({run.wheel_hp} HP)</span>
                      </td>
                      <td className="py-3 px-4 font-mono text-orange-400 font-bold">
                        {run.flywheel_kw} kW <span className="text-xs text-zinc-400">({run.flywheel_hp} HP)</span>
                      </td>
                      <td className="py-3 px-4 font-mono text-sky-400">{run.peak_torque_nm} Nm</td>
                      <td className="py-3 px-4 text-right font-mono font-black">{kwPerTon} kW/t</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
