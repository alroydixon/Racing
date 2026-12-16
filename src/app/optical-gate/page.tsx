'use client';

import { useEffect, useState } from 'react';
import { OpticalGatePanel } from '@/components/OpticalGatePanel';

const MARSHAL_PIN = '2026';

export default function ProtectedOpticalGatePage() {
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem('apex_marshal_unlocked') === 'true') {
      setUnlocked(true);
    }
  }, []);

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput === MARSHAL_PIN) {
      sessionStorage.setItem('apex_marshal_unlocked', 'true');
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
        <div className="w-12 h-12 rounded-full bg-red-600/20 text-red-500 flex items-center justify-center mx-auto font-black text-xl">
          PIN
        </div>
        <div>
          <h1 className="text-xl font-black uppercase">Optical Gate Locked</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Enter 4-digit Race Control PIN to arm Android camera beams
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
            className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 font-black uppercase tracking-wider transition"
          >
            Unlock Optical Gate
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto">
      <OpticalGatePanel />
    </div>
  );
}
