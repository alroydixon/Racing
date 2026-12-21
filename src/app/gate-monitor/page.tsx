'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

const MONITOR_PIN = '2026';

type GateFeed = {
  image: string;
  armed: boolean;
  triggered?: boolean;
  deltaSummary: string;
  updatedAt: number;
};

export default function GateMonitorPage() {
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);
  const [feeds, setFeeds] = useState<Record<string, GateFeed>>({});
  const channelRef = useRef<any>(null);

  useEffect(() => {
    setNowMs(Date.now());
    if (sessionStorage.getItem('zap_gate_monitor_unlocked') === 'true') {
      setUnlocked(true);
    }

    const tick = setInterval(() => setNowMs(Date.now()), 1000);

    const channel = supabase.channel('zap-optical-monitor', {
      config: { broadcast: { self: true } },
    });
    channel
      .on('broadcast', { event: 'gate-preview' }, ({ payload }) => {
        if (!payload?.image) return;
        const entry: GateFeed = {
          image: payload.image,
          armed: Boolean(payload.armed),
          triggered: Boolean(payload.triggered),
          deltaSummary: payload.deltaSummary || '',
          updatedAt: Date.now(),
        };

        setFeeds((prev) => {
          const next = { ...prev };
          if (payload.format === 'DUAL') {
            next[`${payload.role}-1`] = entry;
            next[`${payload.role}-2`] = entry;
          } else {
            next[`${payload.role}-${payload.lane}`] = entry;
          }
          return next;
        });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          channelRef.current = channel;
        }
      });

    return () => {
      clearInterval(tick);
      supabase.removeChannel(channel);
    };
  }, []);

  const sendGateCommand = (role: 'START' | 'FINISH', lane: 1 | 2, action: 'ARM' | 'DISARM') => {
    if (!channelRef.current) return;
    channelRef.current.send({
      type: 'broadcast',
      event: 'gate-command',
      payload: { role, lane, action },
    });
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput === MONITOR_PIN) {
      sessionStorage.setItem('zap_gate_monitor_unlocked', 'true');
      setUnlocked(true);
      setPinError(false);
    } else {
      setPinError(true);
      setPinInput('');
    }
  };

  if (!unlocked) {
    return (
      <div className="max-w-sm mx-auto mt-16 bg-zinc-900 border border-zinc-800 rounded-2xl p-8 text-center space-y-5">
        <div className="w-12 h-12 rounded-full bg-sky-500/20 text-sky-400 flex items-center justify-center mx-auto font-black text-xl">
          PIN
        </div>
        <div>
          <h1 className="text-xl font-black uppercase">Gate Monitor Locked</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Enter 4-digit Race Control passcode to view & control all optical gate cameras
          </p>
        </div>
        <form onSubmit={handlePinSubmit} className="space-y-4">
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            placeholder="••••"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            className="w-full text-center text-3xl tracking-[0.5em] font-mono bg-zinc-950 border border-zinc-700 rounded-xl py-3"
          />
          {pinError && <p className="text-xs text-red-400 font-semibold">Incorrect PIN. Try again.</p>}
          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 font-black uppercase tracking-wider transition"
          >
            Unlock Gate Monitor
          </button>
        </form>
      </div>
    );
  }

  const slots: {
    key: string;
    role: 'START' | 'FINISH';
    lane: 1 | 2;
    title: string;
    accent: string;
  }[] = [
    { key: 'START-1', role: 'START', lane: 1, title: 'Lane 1 — Start + Tree Gate', accent: 'text-amber-400' },
    { key: 'START-2', role: 'START', lane: 2, title: 'Lane 2 — Start + Tree Gate', accent: 'text-amber-400' },
    { key: 'FINISH-1', role: 'FINISH', lane: 1, title: 'Lane 1 — Finish + Photo Trap', accent: 'text-emerald-400' },
    { key: 'FINISH-2', role: 'FINISH', lane: 2, title: 'Lane 2 — Finish + Photo Trap', accent: 'text-emerald-400' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div>
          <span className="text-xs font-black uppercase tracking-widest text-sky-400">
            ZAP Race Control Multi-View & Remote Trigger
          </span>
          <h1 className="text-2xl sm:text-3xl font-black uppercase mt-0.5">
            Optical Gate Camera Monitor (All Lanes)
          </h1>
        </div>
        <button
          type="button"
          onClick={() => {
            sessionStorage.removeItem('zap_gate_monitor_unlocked');
            setUnlocked(false);
          }}
          className="px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-zinc-600 text-xs font-bold text-zinc-400 hover:text-white"
        >
          Lock Monitor
        </button>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {slots.map((slot) => {
          const feed = feeds[slot.key];
          const isOnline = Boolean(feed && nowMs - feed.updatedAt < 4000);

          return (
            <div
              key={slot.key}
              className={`bg-zinc-900 border-2 rounded-2xl overflow-hidden flex flex-col transition-colors ${isOnline && feed?.triggered ? "border-emerald-400 shadow-lg shadow-emerald-500/20" : "border-zinc-800"}`}
            >
              <div className="px-4 py-3 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between gap-2">
                <h2 className={`text-sm font-black uppercase ${slot.accent}`}>{slot.title}</h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    !isOnline
                      ? 'bg-zinc-800 text-zinc-500'
                      : feed.triggered
                      ? 'bg-emerald-500 text-zinc-950'
                      : feed.armed
                      ? 'bg-red-600 text-white animate-pulse'
                      : 'bg-amber-500/20 text-amber-400'
                  }`}
                >
                  {!isOnline ? 'OFFLINE' : feed.triggered ? 'BEAM BROKEN!' : feed.armed ? 'BEAM ARMED' : 'DISARMED'}
                </span>
              </div>

              <div className="relative aspect-video bg-zinc-950 flex items-center justify-center">
                {isOnline ? (
                  <>
                    <img
                      src={feed.image}
                      alt={slot.title}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute bottom-2 left-2 bg-zinc-950/85 px-2.5 py-1 rounded text-[10px] font-mono border border-zinc-800">
                      Delta: <strong>{feed.deltaSummary}</strong>
                    </div>
                  </>
                ) : (
                  <div className="text-center p-6 space-y-1">
                    <p className="text-sm font-black uppercase text-zinc-600">No Camera Signal</p>
                    <p className="text-xs text-zinc-500">
                      Open Optical Gate on this tripod device to stream preview
                    </p>
                  </div>
                )}
              </div>

              {/* Remote Arm / Re-Calibrate / Disarm Controls */}
              <div className="p-3 bg-zinc-950 border-t border-zinc-800 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => sendGateCommand(slot.role, slot.lane, 'ARM')}
                  className="py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-black uppercase tracking-wider transition"
                >
                  {feed?.armed ? 'Re-Calibrate & Arm' : 'Remote Arm Gate'}
                </button>
                <button
                  type="button"
                  disabled={!isOnline || !feed?.armed}
                  onClick={() => sendGateCommand(slot.role, slot.lane, 'DISARM')}
                  className="py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-black uppercase tracking-wider transition"
                >
                  Remote Disarm
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
