'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { DriverAvatar } from '@/components/DriverAvatar';

export default function RegisterPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedEntry, setConfirmedEntry] = useState<any>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  const [form, setForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    completed_races: 0,
    car_make: '',
    car_model: '',
    car_year: 2026,
    engine_cc: 2000,
    has_turbo_supercharger: false,
    drivetrain: 'RWD',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      let uploadedAvatarUrl = '';

      if (avatarFile) {
        const fileExt = avatarFile.name.split('.').pop();
        const fileName = `${Date.now()}-${Math.random().toString(36).substring(2)}.${fileExt}`;
        const { error: uploadError } = await supabase.storage
          .from('driver-avatars')
          .upload(fileName, avatarFile);

        if (!uploadError) {
          const { data: urlData } = supabase.storage
            .from('driver-avatars')
            .getPublicUrl(fileName);
          uploadedAvatarUrl = urlData.publicUrl;
        }
      }

      const { data, error: insertError } = await supabase
        .from('race_entries')
        .insert([
          {
            ...form,
            avatar_url: uploadedAvatarUrl || null,
          },
        ])
        .select('*, racing_classes(name)')
        .single();

      if (insertError) throw insertError;
      setConfirmedEntry(data);
    } catch (err: any) {
      setError(err.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  if (confirmedEntry) {
    return (
      <div className="max-w-xl mx-auto bg-zinc-900 border border-emerald-500/50 rounded-2xl p-8 text-center space-y-6">
        <span className="inline-block bg-emerald-500/20 text-emerald-400 text-xs font-bold uppercase px-3 py-1 rounded-full">
          Registration Confirmed
        </span>
        <DriverAvatar src={confirmedEntry.avatar_url} name={confirmedEntry.full_name} className="w-28 h-28 rounded-full mx-auto border-4 border-red-600" textSize="text-4xl" />
        <div>
          <p className="text-zinc-400 text-sm uppercase font-semibold">Permanent Race Number</p>
          <p className="text-6xl font-black text-red-500">#{confirmedEntry.permanent_number}</p>
        </div>
        <div className="bg-zinc-950 rounded-xl p-4 space-y-1">
          <h2 className="text-2xl font-bold">{confirmedEntry.full_name}</h2>
          <p className="text-zinc-300">
            {confirmedEntry.car_year} {confirmedEntry.car_make} {confirmedEntry.car_model} •{' '}
            <span className="font-bold text-red-400">{confirmedEntry.drivetrain}</span>
          </p>
          <p className="text-sm text-emerald-400 font-semibold pt-2">
            Auto-Assigned Class: {confirmedEntry.racing_classes?.name || 'Open Class'}
          </p>
        </div>
        <button
          onClick={() => {
            setConfirmedEntry(null);
            setAvatarFile(null);
          }}
          className="w-full py-3 rounded-lg bg-red-600 hover:bg-red-500 font-bold transition"
        >
          Register Another Driver
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-3xl font-black uppercase mb-2">Unified Driver & Car Entry</h1>
      <p className="text-zinc-400 text-sm mb-6">
        Permanent race number, profile badge, and racing class are assigned automatically upon submission.
      </p>

      {error && (
        <div className="mb-6 p-4 rounded-lg bg-red-950 border border-red-500 text-red-200 text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6 bg-zinc-900 p-6 sm:p-8 rounded-2xl border border-zinc-800">
        <div className="space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-red-400 border-b border-zinc-800 pb-2">
            Driver Details
          </h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Full Name *</label>
              <input
                required
                type="text"
                placeholder="e.g. Jordan van der Merwe"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Email *</label>
              <input
                required
                type="email"
                placeholder="driver@example.com"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Phone Number</label>
              <input
                type="tel"
                placeholder="+27 82 000 0000"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Profile Photo (Optional — Auto-Generated if Empty)</label>
              <input
                type="file"
                accept="image/*"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-zinc-400"
                onChange={(e) => setAvatarFile(e.target.files?.[0] || null)}
              />
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-red-400 border-b border-zinc-800 pb-2">
            Vehicle & Drivetrain Specs (Class Automation)
          </h2>
          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Car Make *</label>
              <input
                required
                type="text"
                placeholder="e.g. Volkswagen"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                value={form.car_make}
                onChange={(e) => setForm({ ...form, car_make: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Car Model *</label>
              <input
                required
                type="text"
                placeholder="e.g. Golf GTI"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                value={form.car_model}
                onChange={(e) => setForm({ ...form, car_model: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Year</label>
              <input
                type="number"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                value={form.car_year}
                onChange={(e) => setForm({ ...form, car_year: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Engine Capacity (cc) *</label>
              <input
                required
                type="number"
                step="50"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                value={form.engine_cc}
                onChange={(e) => setForm({ ...form, engine_cc: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Drivetrain *</label>
              <select
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                value={form.drivetrain}
                onChange={(e) => setForm({ ...form, drivetrain: e.target.value })}
              >
                <option value="FWD">FWD (Front-Wheel Drive)</option>
                <option value="RWD">RWD (Rear-Wheel Drive)</option>
                <option value="AWD">AWD (All-Wheel Drive)</option>
              </select>
            </div>
            <label className="flex items-center gap-2 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.has_turbo_supercharger}
                onChange={(e) => setForm({ ...form, has_turbo_supercharger: e.target.checked })}
                className="accent-red-600 w-4 h-4"
              />
              <span className="text-xs font-semibold">Turbo / Supercharged</span>
            </label>
          </div>
        </div>

        <button
          disabled={loading}
          type="submit"
          className="w-full py-3.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 font-black uppercase tracking-wider transition"
        >
          {loading ? 'Allocating Number & Class...' : 'Complete Race Entry'}
        </button>
      </form>
    </div>
  );
}
