'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { DriverAvatar } from '@/components/DriverAvatar';
import { shareOrDownloadStoryScorecard, shareScorecardToWhatsApp } from '@/lib/storyScorecard';
import { InCarDragyMeter } from '@/components/InCarDragyMeter';

export default function DriverPortalPage() {
  const [authMode, setAuthMode] = useState<'login' | 'activate' | 'forgot' | 'recovery'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMessage, setAuthMessage] = useState<string | null>(null);

  const [sessionUser, setSessionUser] = useState<any>(null);
  const [driverProfile, setDriverProfile] = useState<any>(null);
  const [myRuns, setMyRuns] = useState<any[]>([]);
  const [loadingPortal, setLoadingPortal] = useState(true);

  // Garage / Profile Editor State
  const [editingGarage, setEditingGarage] = useState(false);
  const [savingGarage, setSavingGarage] = useState(false);
  const [garageMsg, setGarageMsg] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [carPhotoFile, setCarPhotoFile] = useState<File | null>(null);
  const [carPhotoPreview, setCarPhotoPreview] = useState<string | null>(null);
  const [garageForm, setGarageForm] = useState({
    phone: '',
    car_make: '',
    car_model: '',
    car_year: 2026,
    engine_cc: 2000,
    drivetrain: 'RWD',
    has_turbo_supercharger: false,
  });

  // Event Filter & Head-to-Head State
  const [selectedEventDate, setSelectedEventDate] = useState('');
  const [eventAllRuns, setEventAllRuns] = useState<any[]>([]);
  const [rivalEntryId, setRivalEntryId] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const user = data.session?.user ?? null;
      setSessionUser(user);
      if (user) {
        loadDriverData(user);
      } else {
        setLoadingPortal(false);
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      const user = session?.user ?? null;
      setSessionUser(user);

      if (event === 'PASSWORD_RECOVERY') {
        setAuthMode('recovery');
        setLoadingPortal(false);
        return;
      }

      if (user) {
        loadDriverData(user);
      } else {
        setDriverProfile(null);
        setMyRuns([]);
        setLoadingPortal(false);
      }
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  const loadDriverData = async (user: any) => {
    setLoadingPortal(true);
    const userEmail = (user.email || '').trim().toLowerCase();

    const { data: entry } = await supabase
      .from('race_entries')
      .select('*, racing_classes(name)')
      .ilike('email', userEmail)
      .single();

    if (entry) {
      if (!entry.user_id) {
        await supabase.from('race_entries').update({ user_id: user.id }).eq('id', entry.id);
      }
      setDriverProfile(entry);
      setGarageForm({
        phone: entry.phone || '',
        car_make: entry.car_make || '',
        car_model: entry.car_model || '',
        car_year: entry.car_year || 2026,
        engine_cc: entry.engine_cc || 2000,
        drivetrain: entry.drivetrain || 'RWD',
        has_turbo_supercharger: Boolean(entry.has_turbo_supercharger),
      });

      const { data: runs } = await supabase
        .from('race_runs')
        .select('*')
        .eq('entry_id', entry.id)
        .order('recorded_at', { ascending: false });

      if (runs) {
        setMyRuns(runs);
        if (runs.length > 0 && !selectedEventDate) {
          setSelectedEventDate(runs[0].event_date);
        }
      }
    }
    setLoadingPortal(false);
  };

  useEffect(() => {
    if (!selectedEventDate || !driverProfile) return;

    supabase
      .from('public_event_comparison_runs')
      .select('*')
      .eq('event_date', selectedEventDate)
      .order('final_time_ms', { ascending: true })
      .then(({ data }) => {
        if (data) {
          setEventAllRuns(data);
          const otherDrivers = Array.from(
            new Map(
              data
                .filter((r: any) => r.entry_id !== driverProfile.id)
                .map((r: any) => [r.entry_id, r])
            ).values()
          );
          if (otherDrivers.length > 0 && !otherDrivers.some((d: any) => d.entry_id === rivalEntryId)) {
            setRivalEntryId(otherDrivers[0].entry_id);
          } else if (otherDrivers.length === 0) {
            setRivalEntryId('');
          }
        }
      });
  }, [selectedEventDate, driverProfile]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    setAuthMessage(null);

    const cleanEmail = email.trim().toLowerCase();

    try {
      if (authMode === 'forgot') {
        const redirectTo =
          typeof window !== 'undefined' ? `${window.location.origin}/driver` : undefined;
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo,
        });
        if (error) throw error;
        setAuthMessage(
          'Password reset link sent! Check your email inbox and click the link to set a new password.'
        );
      } else if (authMode === 'activate') {
        const { data: existingEntry } = await supabase
          .from('race_entries')
          .select('id')
          .ilike('email', cleanEmail)
          .single();

        if (!existingEntry) {
          throw new Error(
            'No race entry found with this email. Please register on the Entry Form first using this exact email.'
          );
        }

        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
        });

        if (error) throw error;
        if (!data.session) {
          setAuthMessage('Account created! Sign in with your new password.');
          setAuthMode('login');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) throw error;
      }
    } catch (err: any) {
      setAuthError(err.message || 'Authentication failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);

    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      setAuthMode('login');
      if (sessionUser) {
        loadDriverData(sessionUser);
      }
    } catch (err: any) {
      setAuthError(err.message || 'Failed to update password');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGarageSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driverProfile) return;
    setSavingGarage(true);
    setGarageMsg(null);

    try {
      let avatarUrl = driverProfile.avatar_url;

      if (avatarFile) {
        const fileExt = avatarFile.name.split('.').pop();
        const fileName = `${driverProfile.id}-${Date.now()}.${fileExt}`;
        const { error: uploadError } = await supabase.storage
          .from('driver-avatars')
          .upload(fileName, avatarFile, { upsert: true });

        if (uploadError) {
          throw new Error(
            `Photo upload failed: ${uploadError.message}. Ensure a public 'driver-avatars' bucket exists in Supabase Storage.`
          );
        }

        const { data: urlData } = supabase.storage
          .from('driver-avatars')
          .getPublicUrl(fileName);
        avatarUrl = urlData.publicUrl;
      }

      const { data: updated, error: updateError } = await supabase
        .from('race_entries')
        .update({
          phone: garageForm.phone,
          car_make: garageForm.car_make,
          car_model: garageForm.car_model,
          car_year: Number(garageForm.car_year),
          engine_cc: Number(garageForm.engine_cc),
          drivetrain: garageForm.drivetrain,
          has_turbo_supercharger: garageForm.has_turbo_supercharger,
          avatar_url: avatarUrl,
        })
        .eq('id', driverProfile.id)
        .select('*, racing_classes(name)')
        .single();

      if (updateError) throw updateError;

      setDriverProfile(updated);
      setAvatarFile(null);
      setGarageMsg(
        `Garage updated! Assigned class: ${updated.racing_classes?.name || 'Open Class'}`
      );
      setEditingGarage(false);
    } catch (err: any) {
      alert(err.message || 'Could not save garage updates');
    } finally {
      setSavingGarage(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
  };

  if (loadingPortal) {
    return (
      <div className="max-w-md mx-auto mt-16 text-center text-zinc-400 font-semibold">
        Loading Driver Portal...
      </div>
    );
  }

  // Password Recovery Screen (After clicking email reset link)
  if (authMode === 'recovery') {
    return (
      <div className="max-w-md mx-auto mt-8 bg-zinc-900 border border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-1">
          <span className="text-xs font-black uppercase tracking-widest text-amber-400">
            ZAP Racers Portal
          </span>
          <h1 className="text-2xl font-black uppercase">Set New Password</h1>
          <p className="text-xs text-zinc-400">Enter your new Driver Portal password below.</p>
        </div>

        {authError && (
          <div className="p-3 rounded-xl bg-red-950 border border-red-500 text-red-200 text-xs">
            {authError}
          </div>
        )}

        <form onSubmit={handlePasswordUpdate} className="space-y-4">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">New Password (min 6 chars) *</label>
            <input
              required
              type="password"
              minLength={6}
              placeholder="••••••"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm"
            />
          </div>
          <button
            disabled={authLoading}
            type="submit"
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-black uppercase tracking-wider transition"
          >
            {authLoading ? 'Updating...' : 'Save New Password & Enter'}
          </button>
        </form>
      </div>
    );
  }

  // Login / First-Time Setup / Forgot Password Gate
  if (!sessionUser) {
    return (
      <div className="max-w-md mx-auto mt-8 bg-zinc-900 border border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-1">
          <span className="text-xs font-black uppercase tracking-widest text-amber-400">
            ZAP Racers Portal
          </span>
          <h1 className="text-2xl font-black uppercase">
            {authMode === 'login'
              ? 'Driver Sign In'
              : authMode === 'activate'
              ? 'Activate Driver Password'
              : 'Reset Portal Password'}
          </h1>
          <p className="text-xs text-zinc-400">
            {authMode === 'forgot'
              ? 'Enter your registration email to receive a password reset link.'
              : 'Use the exact email address from your race registration to view your private telemetry & head-to-head stats.'}
          </p>
        </div>

        {authMode !== 'forgot' && (
          <div className="grid grid-cols-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
                setAuthMessage(null);
              }}
              className={`py-2 rounded-lg transition ${
                authMode === 'login' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('activate');
                setAuthError(null);
                setAuthMessage(null);
              }}
              className={`py-2 rounded-lg transition ${
                authMode === 'activate' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              First-Time Setup
            </button>
          </div>
        )}

        {authError && (
          <div className="p-3 rounded-xl bg-red-950 border border-red-500 text-red-200 text-xs">
            {authError}
          </div>
        )}

        {authMessage && (
          <div className="p-3 rounded-xl bg-emerald-950 border border-emerald-500 text-emerald-200 text-xs">
            {authMessage}
          </div>
        )}

        <form onSubmit={handleAuthSubmit} className="space-y-4">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Registration Email *</label>
            <input
              required
              type="email"
              placeholder="driver@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm"
            />
          </div>

          {authMode !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs text-zinc-400">
                  {authMode === 'login' ? 'Password *' : 'Create Portal Password (min 6 chars) *'}
                </label>
                {authMode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('forgot');
                      setAuthError(null);
                      setAuthMessage(null);
                    }}
                    className="text-xs font-semibold text-amber-400 hover:underline"
                  >
                    Forgot Password?
                  </button>
                )}
              </div>
              <input
                required
                type="password"
                minLength={6}
                placeholder="••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm"
              />
            </div>
          )}

          <button
            disabled={authLoading}
            type="submit"
            className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 font-black uppercase tracking-wider transition"
          >
            {authLoading
              ? 'Please wait...'
              : authMode === 'login'
              ? 'Enter Driver Portal'
              : authMode === 'activate'
              ? 'Set Password & Enter'
              : 'Send Password Reset Link'}
          </button>

          {authMode === 'forgot' && (
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
                setAuthMessage(null);
              }}
              className="w-full py-2 text-xs font-bold text-zinc-400 hover:text-white"
            >
              ← Back to Sign In
            </button>
          )}
        </form>

        <p className="text-center text-xs text-zinc-500">
          Haven&apos;t registered your car yet?{' '}
          <Link href="/register" className="text-red-400 underline font-semibold">
            Complete Entry Form
          </Link>
        </p>
      </div>
    );
  }

  if (!driverProfile) {
    return (
      <div className="max-w-md mx-auto mt-12 bg-zinc-900 border border-zinc-800 rounded-2xl p-8 text-center space-y-4">
        <h2 className="text-xl font-black uppercase">No Driver Profile Linked</h2>
        <p className="text-xs text-zinc-400">
          Signed in as <strong>{sessionUser.email}</strong>, but no race entry matches this email yet.
        </p>
        <div className="flex justify-center gap-3">
          <Link href="/register" className="px-4 py-2 rounded-lg bg-red-600 text-xs font-black uppercase">
            Register Car
          </Link>
          <button onClick={handleSignOut} className="px-4 py-2 rounded-lg bg-zinc-800 text-xs font-bold">
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // Personal Career Stats
  const validMyRuns = myRuns.filter((r) => r.is_valid);
  const personalBestMs =
    validMyRuns.length > 0 ? Math.min(...validMyRuns.map((r) => r.final_time_ms)) : null;
  const topSpeedKmh =
    validMyRuns.some((r) => r.trap_speed_kmh)
      ? Math.max(...validMyRuns.map((r) => Number(r.trap_speed_kmh || 0)))
      : null;
  const bestReactionMs =
    validMyRuns.length > 0 ? Math.min(...validMyRuns.map((r) => r.reaction_time_ms || 9999)) : null;

  const myEventMap = new Map<string, string>();
  myRuns.forEach((r) => {
    if (!myEventMap.has(r.event_date)) {
      myEventMap.set(r.event_date, r.event_name || 'ZAP Race Event');
    }
  });
  const myEvents = Array.from(myEventMap.entries());

  const myRunsAtSelectedEvent = myRuns.filter((r) => r.event_date === selectedEventDate);
  const myValidAtEvent = myRunsAtSelectedEvent.filter((r) => r.is_valid);
  const myEventBestMs =
    myValidAtEvent.length > 0 ? Math.min(...myValidAtEvent.map((r) => r.final_time_ms)) : null;
  const myEventTopSpeed =
    myValidAtEvent.some((r) => r.trap_speed_kmh)
      ? Math.max(...myValidAtEvent.map((r) => Number(r.trap_speed_kmh || 0)))
      : null;
  const myEventBestRt =
    myValidAtEvent.length > 0
      ? Math.min(...myValidAtEvent.map((r) => r.reaction_time_ms || 9999))
      : null;

  const rivalMap = new Map<string, any>();
  eventAllRuns
    .filter((r) => r.entry_id !== driverProfile.id)
    .forEach((r) => {
      if (!rivalMap.has(r.entry_id)) {
        rivalMap.set(r.entry_id, {
          entry_id: r.entry_id,
          permanent_number: r.permanent_number,
          full_name: r.full_name,
          avatar_url: r.avatar_url,
          vehicle: `${r.car_make} ${r.car_model}`,
          drivetrain: r.drivetrain,
          class_name: r.class_name,
          runs: [],
        });
      }
      rivalMap.get(r.entry_id).runs.push(r);
    });
  const rivalsAtEvent = Array.from(rivalMap.values());
  const selectedRival = rivalsAtEvent.find((r) => r.entry_id === rivalEntryId) || null;

  const rivalValidRuns = selectedRival ? selectedRival.runs.filter((r: any) => r.is_valid) : [];
  const rivalEventBestMs =
    rivalValidRuns.length > 0 ? Math.min(...rivalValidRuns.map((r: any) => r.final_time_ms)) : null;
  const rivalEventTopSpeed =
    rivalValidRuns.some((r: any) => r.trap_speed_kmh)
      ? Math.max(...rivalValidRuns.map((r: any) => Number(r.trap_speed_kmh || 0)))
      : null;
  const rivalEventBestRt =
    rivalValidRuns.length > 0
      ? Math.min(...rivalValidRuns.map((r: any) => r.reaction_time_ms || 9999))
      : null;

  const etDeltaSeconds =
    myEventBestMs !== null && rivalEventBestMs !== null
      ? (myEventBestMs - rivalEventBestMs) / 1000
      : null;

  return (
    <div className="space-y-8">
      {/* Driver Profile Header + Edit Garage Toggle */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <DriverAvatar
              src={driverProfile.avatar_url}
              name={driverProfile.full_name}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border-2 border-red-600"
              textSize="text-2xl sm:text-3xl"
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-red-600 text-white text-xs font-black">
                  #{driverProfile.permanent_number}
                </span>
                <span className="text-xs font-bold uppercase text-amber-400">Private Driver Portal</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black mt-1">{driverProfile.full_name}</h1>
              <p className="text-xs sm:text-sm text-zinc-400">
                {driverProfile.car_year} {driverProfile.car_make} {driverProfile.car_model} •{' '}
                <strong className="text-zinc-200">{driverProfile.drivetrain}</strong> •{' '}
                <span className="text-red-400 font-semibold">{driverProfile.racing_classes?.name}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={() => {
                setEditingGarage(!editingGarage);
                setGarageMsg(null);
              }}
              className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-black uppercase tracking-wider transition"
            >
              {editingGarage ? 'Close Garage Editor' : 'Edit Vehicle & Photo'}
            </button>
            <button
              onClick={handleSignOut}
              className="px-4 py-2 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-600 text-xs font-bold text-zinc-300"
            >
              Sign Out
            </button>
          </div>
        </div>

        {garageMsg && (
          <div className="p-3 rounded-xl bg-emerald-950 border border-emerald-500/60 text-emerald-300 text-xs font-semibold">
            {garageMsg}
          </div>
        )}

        {/* Self-Service Vehicle & Profile Photo Editor */}
        {editingGarage && (
          <form
            onSubmit={handleGarageSave}
            className="pt-5 border-t border-zinc-800 space-y-4"
          >
            <h2 className="text-sm font-black uppercase text-red-400">
              Update Vehicle Specs & Profile Photo (Class Updates Automatically)
            </h2>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Profile Photo</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setAvatarFile(e.target.files?.[0] || null)}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-zinc-300"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Phone Number</label>
                <input
                  type="tel"
                  value={garageForm.phone}
                  onChange={(e) => setGarageForm({ ...garageForm, phone: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-zinc-400 mb-1">Race Car Photo</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setCarPhotoFile(f);
                    if (f) setCarPhotoPreview(URL.createObjectURL(f));
                  }}
                  className="w-full text-xs text-zinc-400 bg-zinc-950 border border-zinc-700 rounded-lg p-2"
                />
                {carPhotoPreview && (
                  <img src={carPhotoPreview} alt="Car Preview" className="mt-2 w-32 h-20 rounded-lg object-cover border border-zinc-700" />
                )}
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Car Make *</label>
                <input
                  required
                  type="text"
                  value={garageForm.car_make}
                  onChange={(e) => setGarageForm({ ...garageForm, car_make: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Car Model *</label>
                <input
                  required
                  type="text"
                  value={garageForm.car_model}
                  onChange={(e) => setGarageForm({ ...garageForm, car_model: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Year</label>
                <input
                  type="number"
                  value={garageForm.car_year}
                  onChange={(e) => setGarageForm({ ...garageForm, car_year: Number(e.target.value) })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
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
                  value={garageForm.engine_cc}
                  onChange={(e) => setGarageForm({ ...garageForm, engine_cc: Number(e.target.value) })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Drivetrain *</label>
                <select
                  value={garageForm.drivetrain}
                  onChange={(e) => setGarageForm({ ...garageForm, drivetrain: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="FWD">FWD (Front-Wheel Drive)</option>
                  <option value="RWD">RWD (Rear-Wheel Drive)</option>
                  <option value="AWD">AWD (All-Wheel Drive)</option>
                </select>
              </div>
              <label className="flex items-center gap-2 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={garageForm.has_turbo_supercharger}
                  onChange={(e) =>
                    setGarageForm({ ...garageForm, has_turbo_supercharger: e.target.checked })
                  }
                  className="accent-red-600 w-4 h-4"
                />
                <span className="text-xs font-semibold">Turbo / Supercharged</span>
              </label>
            </div>

            <button
              disabled={savingGarage}
              type="submit"
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-black uppercase tracking-wider transition"
            >
              {savingGarage ? 'Saving Changes...' : 'Save Garage & Profile'}
            </button>
          </form>
        )}
      </div>

      <InCarDragyMeter driverProfile={driverProfile} onRunSaved={() => sessionUser && loadDriverData(sessionUser)} />

      {driverProfile?.car_photo_url && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
          <img
            src={driverProfile.car_photo_url}
            alt={`#${driverProfile.permanent_number} ${driverProfile.car_make} ${driverProfile.car_model}`}
            className="w-full max-h-64 object-cover"
          />
        </div>
      )}

      {driverProfile?.car_photo_url && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
          <img
            src={driverProfile.car_photo_url}
            alt={`#${driverProfile.permanent_number} ${driverProfile.car_make} ${driverProfile.car_model}`}
            className="w-full max-h-64 object-cover"
          />
        </div>
      )}

      {/* Personal Career Progress KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Personal Best ET</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-emerald-400 mt-1">
            {personalBestMs ? `${(personalBestMs / 1000).toFixed(3)}s` : '—'}
          </p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Top Trap Speed</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-white mt-1">
            {topSpeedKmh ? `${topSpeedKmh} km/h` : '—'}
          </p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Best Reaction Time</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-amber-400 mt-1">
            {bestReactionMs !== null && bestReactionMs < 9999
              ? `${(bestReactionMs / 1000).toFixed(3)}s`
              : '—'}
          </p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Events / Total Runs</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-red-400 mt-1">
            {myEvents.length} / {myRuns.length}
          </p>
        </div>
      </div>

      {/* Event Filter & Head-to-Head Comparison */}
      {myEvents.length === 0 ? (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-10 text-center text-zinc-400 text-sm">
          You have no recorded track runs yet. Once you complete a pass, your event history and head-to-head comparisons will appear here.
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-black uppercase">Event Results & Head-to-Head Analysis</h2>
              <p className="text-xs text-zinc-400">
                Showing only events where #{driverProfile.permanent_number} {driverProfile.full_name} competed
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold uppercase text-zinc-400">Select Your Event:</label>
              <select
                value={selectedEventDate}
                onChange={(e) => setSelectedEventDate(e.target.value)}
                className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono font-bold"
              >
                {myEvents.map(([date, name]) => (
                  <option key={date} value={date}>
                    {date} — {name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
              <div>
                <span className="text-xs font-black uppercase tracking-wider text-red-500">
                  Head-to-Head Event Comparison
                </span>
                <h3 className="text-xl font-black uppercase mt-0.5">
                  Compare Against Another Driver at {selectedEventDate}
                </h3>
              </div>

              {rivalsAtEvent.length > 0 ? (
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold uppercase text-zinc-400">Compare vs:</label>
                  <select
                    value={rivalEntryId}
                    onChange={(e) => setRivalEntryId(e.target.value)}
                    className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold"
                  >
                    {rivalsAtEvent.map((rival: any) => (
                      <option key={rival.entry_id} value={rival.entry_id}>
                        #{rival.permanent_number} {rival.full_name} ({rival.vehicle} • {rival.class_name})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <span className="text-xs text-zinc-500">
                  No other drivers recorded runs at this event yet.
                </span>
              )}
            </div>

            {selectedRival ? (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                  <div className="bg-zinc-950 border border-red-600/60 rounded-2xl p-4 flex items-center gap-3">
                    <DriverAvatar
                      src={driverProfile.avatar_url}
                      name={driverProfile.full_name}
                      className="w-14 h-14 rounded-full"
                    />
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase text-red-400">
                        YOU • #{driverProfile.permanent_number}
                      </span>
                      <p className="font-bold truncate">{driverProfile.full_name}</p>
                      <p className="text-xs text-zinc-400 truncate">
                        {driverProfile.car_make} {driverProfile.car_model} ({driverProfile.drivetrain})
                      </p>
                    </div>
                  </div>

                  <div className="text-center bg-zinc-950 border border-zinc-800 rounded-2xl p-4">
                    <p className="text-[11px] font-bold uppercase text-zinc-400">Best ET Differential</p>
                    {etDeltaSeconds !== null ? (
                      <>
                        <p
                          className={`text-2xl font-mono font-black mt-1 ${
                            etDeltaSeconds < 0
                              ? 'text-emerald-400'
                              : etDeltaSeconds > 0
                              ? 'text-red-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {etDeltaSeconds === 0
                            ? 'DEAD EVEN (0.000s)'
                            : `${etDeltaSeconds > 0 ? '+' : ''}${etDeltaSeconds.toFixed(3)}s`}
                        </p>
                        <p className="text-[11px] font-semibold text-zinc-400 mt-0.5">
                          {etDeltaSeconds < 0
                            ? `You were ${Math.abs(etDeltaSeconds).toFixed(3)}s FASTER`
                            : etDeltaSeconds > 0
                            ? `Rival was ${etDeltaSeconds.toFixed(3)}s faster`
                            : 'Identical best time'}
                        </p>
                      </>
                    ) : (
                      <p className="text-sm text-zinc-500 mt-1">Need valid runs from both drivers</p>
                    )}
                  </div>

                  <div className="bg-zinc-950 border border-zinc-700 rounded-2xl p-4 flex items-center gap-3">
                    <DriverAvatar
                      src={selectedRival.avatar_url}
                      name={selectedRival.full_name}
                      className="w-14 h-14 rounded-full"
                    />
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase text-amber-400">
                        RIVAL • #{selectedRival.permanent_number}
                      </span>
                      <p className="font-bold truncate">{selectedRival.full_name}</p>
                      <p className="text-xs text-zinc-400 truncate">
                        {selectedRival.vehicle} ({selectedRival.drivetrain})
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-zinc-900 text-zinc-400 uppercase text-xs">
                      <tr>
                        <th className="py-2.5 px-2.5 sm:px-4 text-left">Metric</th>
                        <th className="py-2.5 px-2.5 sm:px-4 text-right text-red-400">
                          #{driverProfile.permanent_number} (You)
                        </th>
                        <th className="py-2.5 px-2.5 sm:px-4 text-right text-amber-400">
                          #{selectedRival.permanent_number} (Rival)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800 font-mono">
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Best Elapsed Time</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold text-emerald-400">
                          {myEventBestMs ? `${(myEventBestMs / 1000).toFixed(3)}s` : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold">
                          {rivalEventBestMs ? `${(rivalEventBestMs / 1000).toFixed(3)}s` : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Top Trap Speed</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold">
                          {myEventTopSpeed ? `${myEventTopSpeed} km/h` : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold">
                          {rivalEventTopSpeed ? `${rivalEventTopSpeed} km/h` : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Best Reaction Time</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">
                          {myEventBestRt !== null && myEventBestRt < 9999
                            ? `${(myEventBestRt / 1000).toFixed(3)}s`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">
                          {rivalEventBestRt !== null && rivalEventBestRt < 9999
                            ? `${(rivalEventBestRt / 1000).toFixed(3)}s`
                            : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Valid Passes</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">{myValidAtEvent.length}</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">{rivalValidRuns.length}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="text-base font-black uppercase">
                Your Run Progression — {selectedEventDate}
              </h3>
              <span className="text-xs text-zinc-400">
                {myRunsAtSelectedEvent.length} pass(es) recorded
              </span>
            </div>
            <div className="overflow-x-auto w-full"><table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-zinc-950 text-zinc-400 uppercase text-xs">
                <tr>
                  <th className="py-2.5 px-2.5 sm:px-4">Pass #</th>
                  <th className="py-2.5 px-2.5 sm:px-4">Reaction</th>
                  <th className="py-2.5 px-2.5 sm:px-4">Trap Speed</th>
                  <th className="py-2.5 px-2.5 sm:px-4">Status</th>
                  <th className="py-2.5 px-2.5 sm:px-4 text-right">Final Time</th>
                    <th className="py-2.5 px-2.5 sm:px-4 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {[...myRunsAtSelectedEvent].reverse().map((run, idx) => (
                  <tr key={run.id}>
                    <td className="py-2.5 px-2.5 sm:px-4 font-bold">Pass {idx + 1}</td>
                    <td className="py-2.5 px-2.5 sm:px-4 font-mono text-zinc-400">
                      {(run.reaction_time_ms / 1000).toFixed(3)}s
                    </td>
                    <td className="py-2.5 px-2.5 sm:px-4 font-mono text-zinc-300">
                      {run.trap_speed_kmh ? `${run.trap_speed_kmh} km/h` : '—'}
                        {run.slope_percent !== null && run.slope_percent !== undefined && (
                          <span className={`block text-[10px] font-mono ${Number(run.slope_percent) <= -2.0 ? "text-red-400 font-bold" : "text-zinc-400"}`}>
                            Slope: {Number(run.slope_percent) > 0 ? "+" : ""}{Number(run.slope_percent).toFixed(2)}%
                          </span>
                        )}
                    </td>
                    <td className="py-2.5 px-2.5 sm:px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-black uppercase ${
                          run.is_valid
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : 'bg-red-500/20 text-red-400'
                        }`}
                      >
                        {run.status_note || (run.is_valid ? 'OK' : 'INVALID')}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 sm:px-4 text-right font-mono font-bold text-emerald-400">
                      {(run.final_time_ms / 1000).toFixed(3)}s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </div>
      )}
    </div>
  );
}const compressImageFile = (file: File, maxDim: number): Promise<string> =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const img = new Image();
            img.onload = () => {
              const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
              const c = document.createElement("canvas");
              c.width = Math.round(img.width * scale);
              c.height = Math.round(img.height * scale);
              const ctx = c.getContext("2d");
              if (ctx) ctx.drawImage(img, 0, 0, c.width, c.height);
              resolve(c.toDataURL("image/jpeg", 0.78));
            };
            img.src = reader.result as string;
          };
          reader.readAsDataURL(file);
        });

      let finalAvatarUrl = driverProfile.avatar_url;
      if (avatarFile) {
        const ext = avatarFile.name.split(".").pop() || "jpg";
        const fileName = `driver-${driverProfile.id}-${Date.now()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("driver-avatars")
          .upload(fileName, avatarFile, { upsert: true });

        if (!uploadError) {
          const { data: pub } = supabase.storage.from("driver-avatars").getPublicUrl(fileName);
          finalAvatarUrl = pub.publicUrl;
        } else {
          finalAvatarUrl = await compressImageFile(avatarFile, 480);
        }
      }

      let finalCarPhotoUrl = driverProfile.car_photo_url || null;
      if (carPhotoFile) {
        const ext = carPhotoFile.name.split(".").pop() || "jpg";
        const carFileName = `car-${driverProfile.id}-${Date.now()}.${ext}`;
        const { error: carUploadError } = await supabase.storage
          .from("driver-avatars")
          .upload(carFileName, carPhotoFile, { upsert: true });

        if (!carUploadError) {
          const { data: pubCar } = supabase.storage.from("driver-avatars").getPublicUrl(carFileName);
          finalCarPhotoUrl = pubCar.publicUrl;
        } else {
          finalCarPhotoUrl = await compressImageFile(carPhotoFile, 800);
        }
      }

      const { data: classesData } = await supabase.from("racing_classes").select("id, name");
      const cc = Number(garageForm.engine_cc) || 0;
      const dt = garageForm.drivetrain;
      const turbo = garageForm.is_forced_induction;

      let matchedClass = classesData?.find((c: any) =>
        dt === "AWD"
          ? c.name.includes("AWD")
          : dt === "RWD"
          ? turbo
            ? c.name.includes("RWD-T")
            : c.name.includes("RWD-NA")
          : turbo
          ? c.name.includes("FWD-T")
          : c.name.includes("FWD-NA")
      );
      if (!matchedClass && classesData && classesData.length > 0) {
        matchedClass = classesData[0];
      }

      const { error: updateError } = await supabase
        .from("race_entries")
        .update({
          phone: garageForm.phone,
          car_make: garageForm.car_make,
          car_model: garageForm.car_model,
          car_year: Number(garageForm.car_year) || null,
          engine_cc: cc,
          drivetrain: dt,
          is_forced_induction: turbo,
          class_id: matchedClass ? matchedClass.id : driverProfile.class_id,
          avatar_url: finalAvatarUrl,
          car_photo_url: finalCarPhotoUrl,
        })
        .eq("id", driverProfile.id);

      if (updateError) throw updateError;
      if (sessionUser) await loadDriverData(sessionUser);
      setEditingGarage(false);
    } catch (err: any) {
      alert(err.message || 'Could not save garage updates');
    } finally {
      setSavingGarage(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
  };

  if (loadingPortal) {
    return (
      <div className="max-w-md mx-auto mt-16 text-center text-zinc-400 font-semibold">
        Loading Driver Portal...
      </div>
    );
  }

  // Password Recovery Screen (After clicking email reset link)
  if (authMode === 'recovery') {
    return (
      <div className="max-w-md mx-auto mt-8 bg-zinc-900 border border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-1">
          <span className="text-xs font-black uppercase tracking-widest text-amber-400">
            ZAP Racers Portal
          </span>
          <h1 className="text-2xl font-black uppercase">Set New Password</h1>
          <p className="text-xs text-zinc-400">Enter your new Driver Portal password below.</p>
        </div>

        {authError && (
          <div className="p-3 rounded-xl bg-red-950 border border-red-500 text-red-200 text-xs">
            {authError}
          </div>
        )}

        <form onSubmit={handlePasswordUpdate} className="space-y-4">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">New Password (min 6 chars) *</label>
            <input
              required
              type="password"
              minLength={6}
              placeholder="••••••"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm"
            />
          </div>
          <button
            disabled={authLoading}
            type="submit"
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-black uppercase tracking-wider transition"
          >
            {authLoading ? 'Updating...' : 'Save New Password & Enter'}
          </button>
        </form>
      </div>
    );
  }

  // Login / First-Time Setup / Forgot Password Gate
  if (!sessionUser) {
    return (
      <div className="max-w-md mx-auto mt-8 bg-zinc-900 border border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-1">
          <span className="text-xs font-black uppercase tracking-widest text-amber-400">
            ZAP Racers Portal
          </span>
          <h1 className="text-2xl font-black uppercase">
            {authMode === 'login'
              ? 'Driver Sign In'
              : authMode === 'activate'
              ? 'Activate Driver Password'
              : 'Reset Portal Password'}
          </h1>
          <p className="text-xs text-zinc-400">
            {authMode === 'forgot'
              ? 'Enter your registration email to receive a password reset link.'
              : 'Use the exact email address from your race registration to view your private telemetry & head-to-head stats.'}
          </p>
        </div>

        {authMode !== 'forgot' && (
          <div className="grid grid-cols-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
                setAuthMessage(null);
              }}
              className={`py-2 rounded-lg transition ${
                authMode === 'login' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('activate');
                setAuthError(null);
                setAuthMessage(null);
              }}
              className={`py-2 rounded-lg transition ${
                authMode === 'activate' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              First-Time Setup
            </button>
          </div>
        )}

        {authError && (
          <div className="p-3 rounded-xl bg-red-950 border border-red-500 text-red-200 text-xs">
            {authError}
          </div>
        )}

        {authMessage && (
          <div className="p-3 rounded-xl bg-emerald-950 border border-emerald-500 text-emerald-200 text-xs">
            {authMessage}
          </div>
        )}

        <form onSubmit={handleAuthSubmit} className="space-y-4">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Registration Email *</label>
            <input
              required
              type="email"
              placeholder="driver@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm"
            />
          </div>

          {authMode !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs text-zinc-400">
                  {authMode === 'login' ? 'Password *' : 'Create Portal Password (min 6 chars) *'}
                </label>
                {authMode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('forgot');
                      setAuthError(null);
                      setAuthMessage(null);
                    }}
                    className="text-xs font-semibold text-amber-400 hover:underline"
                  >
                    Forgot Password?
                  </button>
                )}
              </div>
              <input
                required
                type="password"
                minLength={6}
                placeholder="••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm"
              />
            </div>
          )}

          <button
            disabled={authLoading}
            type="submit"
            className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 font-black uppercase tracking-wider transition"
          >
            {authLoading
              ? 'Please wait...'
              : authMode === 'login'
              ? 'Enter Driver Portal'
              : authMode === 'activate'
              ? 'Set Password & Enter'
              : 'Send Password Reset Link'}
          </button>

          {authMode === 'forgot' && (
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
                setAuthMessage(null);
              }}
              className="w-full py-2 text-xs font-bold text-zinc-400 hover:text-white"
            >
              ← Back to Sign In
            </button>
          )}
        </form>

        <p className="text-center text-xs text-zinc-500">
          Haven&apos;t registered your car yet?{' '}
          <Link href="/register" className="text-red-400 underline font-semibold">
            Complete Entry Form
          </Link>
        </p>
      </div>
    );
  }

  if (!driverProfile) {
    return (
      <div className="max-w-md mx-auto mt-12 bg-zinc-900 border border-zinc-800 rounded-2xl p-8 text-center space-y-4">
        <h2 className="text-xl font-black uppercase">No Driver Profile Linked</h2>
        <p className="text-xs text-zinc-400">
          Signed in as <strong>{sessionUser.email}</strong>, but no race entry matches this email yet.
        </p>
        <div className="flex justify-center gap-3">
          <Link href="/register" className="px-4 py-2 rounded-lg bg-red-600 text-xs font-black uppercase">
            Register Car
          </Link>
          <button onClick={handleSignOut} className="px-4 py-2 rounded-lg bg-zinc-800 text-xs font-bold">
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // Personal Career Stats
  const validMyRuns = myRuns.filter((r) => r.is_valid);
  const personalBestMs =
    validMyRuns.length > 0 ? Math.min(...validMyRuns.map((r) => r.final_time_ms)) : null;
  const topSpeedKmh =
    validMyRuns.some((r) => r.trap_speed_kmh)
      ? Math.max(...validMyRuns.map((r) => Number(r.trap_speed_kmh || 0)))
      : null;
  const bestReactionMs =
    validMyRuns.length > 0 ? Math.min(...validMyRuns.map((r) => r.reaction_time_ms || 9999)) : null;

  const myEventMap = new Map<string, string>();
  myRuns.forEach((r) => {
    if (!myEventMap.has(r.event_date)) {
      myEventMap.set(r.event_date, r.event_name || 'ZAP Race Event');
    }
  });
  const myEvents = Array.from(myEventMap.entries());

  const myRunsAtSelectedEvent = myRuns.filter((r) => r.event_date === selectedEventDate);
  const myValidAtEvent = myRunsAtSelectedEvent.filter((r) => r.is_valid);
  const myEventBestMs =
    myValidAtEvent.length > 0 ? Math.min(...myValidAtEvent.map((r) => r.final_time_ms)) : null;
  const myEventTopSpeed =
    myValidAtEvent.some((r) => r.trap_speed_kmh)
      ? Math.max(...myValidAtEvent.map((r) => Number(r.trap_speed_kmh || 0)))
      : null;
  const myEventBestRt =
    myValidAtEvent.length > 0
      ? Math.min(...myValidAtEvent.map((r) => r.reaction_time_ms || 9999))
      : null;

  const rivalMap = new Map<string, any>();
  eventAllRuns
    .filter((r) => r.entry_id !== driverProfile.id)
    .forEach((r) => {
      if (!rivalMap.has(r.entry_id)) {
        rivalMap.set(r.entry_id, {
          entry_id: r.entry_id,
          permanent_number: r.permanent_number,
          full_name: r.full_name,
          avatar_url: r.avatar_url,
          vehicle: `${r.car_make} ${r.car_model}`,
          drivetrain: r.drivetrain,
          class_name: r.class_name,
          runs: [],
        });
      }
      rivalMap.get(r.entry_id).runs.push(r);
    });
  const rivalsAtEvent = Array.from(rivalMap.values());
  const selectedRival = rivalsAtEvent.find((r) => r.entry_id === rivalEntryId) || null;

  const rivalValidRuns = selectedRival ? selectedRival.runs.filter((r: any) => r.is_valid) : [];
  const rivalEventBestMs =
    rivalValidRuns.length > 0 ? Math.min(...rivalValidRuns.map((r: any) => r.final_time_ms)) : null;
  const rivalEventTopSpeed =
    rivalValidRuns.some((r: any) => r.trap_speed_kmh)
      ? Math.max(...rivalValidRuns.map((r: any) => Number(r.trap_speed_kmh || 0)))
      : null;
  const rivalEventBestRt =
    rivalValidRuns.length > 0
      ? Math.min(...rivalValidRuns.map((r: any) => r.reaction_time_ms || 9999))
      : null;

  const etDeltaSeconds =
    myEventBestMs !== null && rivalEventBestMs !== null
      ? (myEventBestMs - rivalEventBestMs) / 1000
      : null;

  return (
    <div className="space-y-8">
      {/* Driver Profile Header + Edit Garage Toggle */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <DriverAvatar
              src={driverProfile.avatar_url}
              name={driverProfile.full_name}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border-2 border-red-600"
              textSize="text-2xl sm:text-3xl"
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-red-600 text-white text-xs font-black">
                  #{driverProfile.permanent_number}
                </span>
                <span className="text-xs font-bold uppercase text-amber-400">Private Driver Portal</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black mt-1">{driverProfile.full_name}</h1>
              <p className="text-xs sm:text-sm text-zinc-400">
                {driverProfile.car_year} {driverProfile.car_make} {driverProfile.car_model} •{' '}
                <strong className="text-zinc-200">{driverProfile.drivetrain}</strong> •{' '}
                <span className="text-red-400 font-semibold">{driverProfile.racing_classes?.name}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={() => {
                setEditingGarage(!editingGarage);
                setGarageMsg(null);
              }}
              className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-black uppercase tracking-wider transition"
            >
              {editingGarage ? 'Close Garage Editor' : 'Edit Vehicle & Photo'}
            </button>
            <button
              onClick={handleSignOut}
              className="px-4 py-2 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-600 text-xs font-bold text-zinc-300"
            >
              Sign Out
            </button>
          </div>
        </div>

        {garageMsg && (
          <div className="p-3 rounded-xl bg-emerald-950 border border-emerald-500/60 text-emerald-300 text-xs font-semibold">
            {garageMsg}
          </div>
        )}

        {/* Self-Service Vehicle & Profile Photo Editor */}
        {editingGarage && (
          <form
            onSubmit={handleGarageSave}
            className="pt-5 border-t border-zinc-800 space-y-4"
          >
            <h2 className="text-sm font-black uppercase text-red-400">
              Update Vehicle Specs & Profile Photo (Class Updates Automatically)
            </h2>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Profile Photo</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setAvatarFile(e.target.files?.[0] || null)}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-zinc-300"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Phone Number</label>
                <input
                  type="tel"
                  value={garageForm.phone}
                  onChange={(e) => setGarageForm({ ...garageForm, phone: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-zinc-400 mb-1">Race Car Photo</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setCarPhotoFile(f);
                    if (f) setCarPhotoPreview(URL.createObjectURL(f));
                  }}
                  className="w-full text-xs text-zinc-400 bg-zinc-950 border border-zinc-700 rounded-lg p-2"
                />
                {carPhotoPreview && (
                  <img src={carPhotoPreview} alt="Car Preview" className="mt-2 w-32 h-20 rounded-lg object-cover border border-zinc-700" />
                )}
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Car Make *</label>
                <input
                  required
                  type="text"
                  value={garageForm.car_make}
                  onChange={(e) => setGarageForm({ ...garageForm, car_make: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Car Model *</label>
                <input
                  required
                  type="text"
                  value={garageForm.car_model}
                  onChange={(e) => setGarageForm({ ...garageForm, car_model: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Year</label>
                <input
                  type="number"
                  value={garageForm.car_year}
                  onChange={(e) => setGarageForm({ ...garageForm, car_year: Number(e.target.value) })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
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
                  value={garageForm.engine_cc}
                  onChange={(e) => setGarageForm({ ...garageForm, engine_cc: Number(e.target.value) })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Drivetrain *</label>
                <select
                  value={garageForm.drivetrain}
                  onChange={(e) => setGarageForm({ ...garageForm, drivetrain: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="FWD">FWD (Front-Wheel Drive)</option>
                  <option value="RWD">RWD (Rear-Wheel Drive)</option>
                  <option value="AWD">AWD (All-Wheel Drive)</option>
                </select>
              </div>
              <label className="flex items-center gap-2 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={garageForm.has_turbo_supercharger}
                  onChange={(e) =>
                    setGarageForm({ ...garageForm, has_turbo_supercharger: e.target.checked })
                  }
                  className="accent-red-600 w-4 h-4"
                />
                <span className="text-xs font-semibold">Turbo / Supercharged</span>
              </label>
            </div>

            <button
              disabled={savingGarage}
              type="submit"
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-black uppercase tracking-wider transition"
            >
              {savingGarage ? 'Saving Changes...' : 'Save Garage & Profile'}
            </button>
          </form>
        )}
      </div>

      <InCarDragyMeter driverProfile={driverProfile} onRunSaved={() => sessionUser && loadDriverData(sessionUser)} />

      {driverProfile?.car_photo_url && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
          <img
            src={driverProfile.car_photo_url}
            alt={`#${driverProfile.permanent_number} ${driverProfile.car_make} ${driverProfile.car_model}`}
            className="w-full max-h-64 object-cover"
          />
        </div>
      )}

      {driverProfile?.car_photo_url && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
          <img
            src={driverProfile.car_photo_url}
            alt={`#${driverProfile.permanent_number} ${driverProfile.car_make} ${driverProfile.car_model}`}
            className="w-full max-h-64 object-cover"
          />
        </div>
      )}

      {/* Personal Career Progress KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Personal Best ET</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-emerald-400 mt-1">
            {personalBestMs ? `${(personalBestMs / 1000).toFixed(3)}s` : '—'}
          </p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Top Trap Speed</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-white mt-1">
            {topSpeedKmh ? `${topSpeedKmh} km/h` : '—'}
          </p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Best Reaction Time</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-amber-400 mt-1">
            {bestReactionMs !== null && bestReactionMs < 9999
              ? `${(bestReactionMs / 1000).toFixed(3)}s`
              : '—'}
          </p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Events / Total Runs</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-red-400 mt-1">
            {myEvents.length} / {myRuns.length}
          </p>
        </div>
      </div>

      {/* Event Filter & Head-to-Head Comparison */}
      {myEvents.length === 0 ? (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-10 text-center text-zinc-400 text-sm">
          You have no recorded track runs yet. Once you complete a pass, your event history and head-to-head comparisons will appear here.
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-black uppercase">Event Results & Head-to-Head Analysis</h2>
              <p className="text-xs text-zinc-400">
                Showing only events where #{driverProfile.permanent_number} {driverProfile.full_name} competed
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold uppercase text-zinc-400">Select Your Event:</label>
              <select
                value={selectedEventDate}
                onChange={(e) => setSelectedEventDate(e.target.value)}
                className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono font-bold"
              >
                {myEvents.map(([date, name]) => (
                  <option key={date} value={date}>
                    {date} — {name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
              <div>
                <span className="text-xs font-black uppercase tracking-wider text-red-500">
                  Head-to-Head Event Comparison
                </span>
                <h3 className="text-xl font-black uppercase mt-0.5">
                  Compare Against Another Driver at {selectedEventDate}
                </h3>
              </div>

              {rivalsAtEvent.length > 0 ? (
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold uppercase text-zinc-400">Compare vs:</label>
                  <select
                    value={rivalEntryId}
                    onChange={(e) => setRivalEntryId(e.target.value)}
                    className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold"
                  >
                    {rivalsAtEvent.map((rival: any) => (
                      <option key={rival.entry_id} value={rival.entry_id}>
                        #{rival.permanent_number} {rival.full_name} ({rival.vehicle} • {rival.class_name})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <span className="text-xs text-zinc-500">
                  No other drivers recorded runs at this event yet.
                </span>
              )}
            </div>

            {selectedRival ? (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                  <div className="bg-zinc-950 border border-red-600/60 rounded-2xl p-4 flex items-center gap-3">
                    <DriverAvatar
                      src={driverProfile.avatar_url}
                      name={driverProfile.full_name}
                      className="w-14 h-14 rounded-full"
                    />
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase text-red-400">
                        YOU • #{driverProfile.permanent_number}
                      </span>
                      <p className="font-bold truncate">{driverProfile.full_name}</p>
                      <p className="text-xs text-zinc-400 truncate">
                        {driverProfile.car_make} {driverProfile.car_model} ({driverProfile.drivetrain})
                      </p>
                    </div>
                  </div>

                  <div className="text-center bg-zinc-950 border border-zinc-800 rounded-2xl p-4">
                    <p className="text-[11px] font-bold uppercase text-zinc-400">Best ET Differential</p>
                    {etDeltaSeconds !== null ? (
                      <>
                        <p
                          className={`text-2xl font-mono font-black mt-1 ${
                            etDeltaSeconds < 0
                              ? 'text-emerald-400'
                              : etDeltaSeconds > 0
                              ? 'text-red-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {etDeltaSeconds === 0
                            ? 'DEAD EVEN (0.000s)'
                            : `${etDeltaSeconds > 0 ? '+' : ''}${etDeltaSeconds.toFixed(3)}s`}
                        </p>
                        <p className="text-[11px] font-semibold text-zinc-400 mt-0.5">
                          {etDeltaSeconds < 0
                            ? `You were ${Math.abs(etDeltaSeconds).toFixed(3)}s FASTER`
                            : etDeltaSeconds > 0
                            ? `Rival was ${etDeltaSeconds.toFixed(3)}s faster`
                            : 'Identical best time'}
                        </p>
                      </>
                    ) : (
                      <p className="text-sm text-zinc-500 mt-1">Need valid runs from both drivers</p>
                    )}
                  </div>

                  <div className="bg-zinc-950 border border-zinc-700 rounded-2xl p-4 flex items-center gap-3">
                    <DriverAvatar
                      src={selectedRival.avatar_url}
                      name={selectedRival.full_name}
                      className="w-14 h-14 rounded-full"
                    />
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase text-amber-400">
                        RIVAL • #{selectedRival.permanent_number}
                      </span>
                      <p className="font-bold truncate">{selectedRival.full_name}</p>
                      <p className="text-xs text-zinc-400 truncate">
                        {selectedRival.vehicle} ({selectedRival.drivetrain})
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-zinc-900 text-zinc-400 uppercase text-xs">
                      <tr>
                        <th className="py-2.5 px-2.5 sm:px-4 text-left">Metric</th>
                        <th className="py-2.5 px-2.5 sm:px-4 text-right text-red-400">
                          #{driverProfile.permanent_number} (You)
                        </th>
                        <th className="py-2.5 px-2.5 sm:px-4 text-right text-amber-400">
                          #{selectedRival.permanent_number} (Rival)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800 font-mono">
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Best Elapsed Time</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold text-emerald-400">
                          {myEventBestMs ? `${(myEventBestMs / 1000).toFixed(3)}s` : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold">
                          {rivalEventBestMs ? `${(rivalEventBestMs / 1000).toFixed(3)}s` : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Top Trap Speed</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold">
                          {myEventTopSpeed ? `${myEventTopSpeed} km/h` : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold">
                          {rivalEventTopSpeed ? `${rivalEventTopSpeed} km/h` : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Best Reaction Time</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">
                          {myEventBestRt !== null && myEventBestRt < 9999
                            ? `${(myEventBestRt / 1000).toFixed(3)}s`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">
                          {rivalEventBestRt !== null && rivalEventBestRt < 9999
                            ? `${(rivalEventBestRt / 1000).toFixed(3)}s`
                            : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Valid Passes</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">{myValidAtEvent.length}</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">{rivalValidRuns.length}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="text-base font-black uppercase">
                Your Run Progression — {selectedEventDate}
              </h3>
              <span className="text-xs text-zinc-400">
                {myRunsAtSelectedEvent.length} pass(es) recorded
              </span>
            </div>
            <div className="overflow-x-auto w-full"><table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-zinc-950 text-zinc-400 uppercase text-xs">
                <tr>
                  <th className="py-2.5 px-2.5 sm:px-4">Pass #</th>
                  <th className="py-2.5 px-2.5 sm:px-4">Reaction</th>
                  <th className="py-2.5 px-2.5 sm:px-4">Trap Speed</th>
                  <th className="py-2.5 px-2.5 sm:px-4">Status</th>
                  <th className="py-2.5 px-2.5 sm:px-4 text-right">Final Time</th>
                    <th className="py-2.5 px-2.5 sm:px-4 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {[...myRunsAtSelectedEvent].reverse().map((run, idx) => (
                  <tr key={run.id}>
                    <td className="py-2.5 px-2.5 sm:px-4 font-bold">Pass {idx + 1}</td>
                    <td className="py-2.5 px-2.5 sm:px-4 font-mono text-zinc-400">
                      {(run.reaction_time_ms / 1000).toFixed(3)}s
                    </td>
                    <td className="py-2.5 px-2.5 sm:px-4 font-mono text-zinc-300">
                      {run.trap_speed_kmh ? `${run.trap_speed_kmh} km/h` : '—'}
                        {run.slope_percent !== null && run.slope_percent !== undefined && (
                          <span className={`block text-[10px] font-mono ${Number(run.slope_percent) <= -2.0 ? "text-red-400 font-bold" : "text-zinc-400"}`}>
                            Slope: {Number(run.slope_percent) > 0 ? "+" : ""}{Number(run.slope_percent).toFixed(2)}%
                          </span>
                        )}
                    </td>
                    <td className="py-2.5 px-2.5 sm:px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-black uppercase ${
                          run.is_valid
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : 'bg-red-500/20 text-red-400'
                        }`}
                      >
                        {run.status_note || (run.is_valid ? 'OK' : 'INVALID')}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 sm:px-4 text-right font-mono font-bold text-emerald-400">
                      {(run.final_time_ms / 1000).toFixed(3)}s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </div>
      )}
    </div>
  );
}const compressImageFile = (file: File, maxDim: number): Promise<string> =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const img = new Image();
            img.onload = () => {
              const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
              const c = document.createElement("canvas");
              c.width = Math.round(img.width * scale);
              c.height = Math.round(img.height * scale);
              const ctx = c.getContext("2d");
              if (ctx) ctx.drawImage(img, 0, 0, c.width, c.height);
              resolve(c.toDataURL("image/jpeg", 0.78));
            };
            img.src = reader.result as string;
          };
          reader.readAsDataURL(file);
        });

      let finalAvatarUrl = driverProfile.avatar_url;
      if (avatarFile) {
        const ext = avatarFile.name.split(".").pop() || "jpg";
        const fileName = `driver-${driverProfile.id}-${Date.now()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("driver-avatars")
          .upload(fileName, avatarFile, { upsert: true });

        if (!uploadError) {
          const { data: pub } = supabase.storage.from("driver-avatars").getPublicUrl(fileName);
          finalAvatarUrl = pub.publicUrl;
        } else {
          finalAvatarUrl = await compressImageFile(avatarFile, 480);
        }
      }

      let finalCarPhotoUrl = driverProfile.car_photo_url || null;
      if (carPhotoFile) {
        const ext = carPhotoFile.name.split(".").pop() || "jpg";
        const carFileName = `car-${driverProfile.id}-${Date.now()}.${ext}`;
        const { error: carUploadError } = await supabase.storage
          .from("driver-avatars")
          .upload(carFileName, carPhotoFile, { upsert: true });

        if (!carUploadError) {
          const { data: pubCar } = supabase.storage.from("driver-avatars").getPublicUrl(carFileName);
          finalCarPhotoUrl = pubCar.publicUrl;
        } else {
          finalCarPhotoUrl = await compressImageFile(carPhotoFile, 800);
        }
      }

      const { data: updated, error: updateError } = await supabase
        .from('race_entries')
        .update({
          phone: garageForm.phone,
          car_make: garageForm.car_make,
          car_model: garageForm.car_model,
          car_year: Number(garageForm.car_year),
          engine_cc: Number(garageForm.engine_cc),
          drivetrain: garageForm.drivetrain,
          has_turbo_supercharger: garageForm.has_turbo_supercharger,
          avatar_url: avatarUrl,
        })
        .eq('id', driverProfile.id)
        .select('*, racing_classes(name)')
        .single();

      if (updateError) throw updateError;

      setDriverProfile(updated);
      setAvatarFile(null);
      setGarageMsg(
        `Garage updated! Assigned class: ${updated.racing_classes?.name || 'Open Class'}`
      );
      setEditingGarage(false);
    } catch (err: any) {
      alert(err.message || 'Could not save garage updates');
    } finally {
      setSavingGarage(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
  };

  if (loadingPortal) {
    return (
      <div className="max-w-md mx-auto mt-16 text-center text-zinc-400 font-semibold">
        Loading Driver Portal...
      </div>
    );
  }

  // Password Recovery Screen (After clicking email reset link)
  if (authMode === 'recovery') {
    return (
      <div className="max-w-md mx-auto mt-8 bg-zinc-900 border border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-1">
          <span className="text-xs font-black uppercase tracking-widest text-amber-400">
            ZAP Racers Portal
          </span>
          <h1 className="text-2xl font-black uppercase">Set New Password</h1>
          <p className="text-xs text-zinc-400">Enter your new Driver Portal password below.</p>
        </div>

        {authError && (
          <div className="p-3 rounded-xl bg-red-950 border border-red-500 text-red-200 text-xs">
            {authError}
          </div>
        )}

        <form onSubmit={handlePasswordUpdate} className="space-y-4">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">New Password (min 6 chars) *</label>
            <input
              required
              type="password"
              minLength={6}
              placeholder="••••••"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm"
            />
          </div>
          <button
            disabled={authLoading}
            type="submit"
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-black uppercase tracking-wider transition"
          >
            {authLoading ? 'Updating...' : 'Save New Password & Enter'}
          </button>
        </form>
      </div>
    );
  }

  // Login / First-Time Setup / Forgot Password Gate
  if (!sessionUser) {
    return (
      <div className="max-w-md mx-auto mt-8 bg-zinc-900 border border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-1">
          <span className="text-xs font-black uppercase tracking-widest text-amber-400">
            ZAP Racers Portal
          </span>
          <h1 className="text-2xl font-black uppercase">
            {authMode === 'login'
              ? 'Driver Sign In'
              : authMode === 'activate'
              ? 'Activate Driver Password'
              : 'Reset Portal Password'}
          </h1>
          <p className="text-xs text-zinc-400">
            {authMode === 'forgot'
              ? 'Enter your registration email to receive a password reset link.'
              : 'Use the exact email address from your race registration to view your private telemetry & head-to-head stats.'}
          </p>
        </div>

        {authMode !== 'forgot' && (
          <div className="grid grid-cols-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
                setAuthMessage(null);
              }}
              className={`py-2 rounded-lg transition ${
                authMode === 'login' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('activate');
                setAuthError(null);
                setAuthMessage(null);
              }}
              className={`py-2 rounded-lg transition ${
                authMode === 'activate' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              First-Time Setup
            </button>
          </div>
        )}

        {authError && (
          <div className="p-3 rounded-xl bg-red-950 border border-red-500 text-red-200 text-xs">
            {authError}
          </div>
        )}

        {authMessage && (
          <div className="p-3 rounded-xl bg-emerald-950 border border-emerald-500 text-emerald-200 text-xs">
            {authMessage}
          </div>
        )}

        <form onSubmit={handleAuthSubmit} className="space-y-4">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Registration Email *</label>
            <input
              required
              type="email"
              placeholder="driver@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm"
            />
          </div>

          {authMode !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs text-zinc-400">
                  {authMode === 'login' ? 'Password *' : 'Create Portal Password (min 6 chars) *'}
                </label>
                {authMode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('forgot');
                      setAuthError(null);
                      setAuthMessage(null);
                    }}
                    className="text-xs font-semibold text-amber-400 hover:underline"
                  >
                    Forgot Password?
                  </button>
                )}
              </div>
              <input
                required
                type="password"
                minLength={6}
                placeholder="••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm"
              />
            </div>
          )}

          <button
            disabled={authLoading}
            type="submit"
            className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 font-black uppercase tracking-wider transition"
          >
            {authLoading
              ? 'Please wait...'
              : authMode === 'login'
              ? 'Enter Driver Portal'
              : authMode === 'activate'
              ? 'Set Password & Enter'
              : 'Send Password Reset Link'}
          </button>

          {authMode === 'forgot' && (
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
                setAuthMessage(null);
              }}
              className="w-full py-2 text-xs font-bold text-zinc-400 hover:text-white"
            >
              ← Back to Sign In
            </button>
          )}
        </form>

        <p className="text-center text-xs text-zinc-500">
          Haven&apos;t registered your car yet?{' '}
          <Link href="/register" className="text-red-400 underline font-semibold">
            Complete Entry Form
          </Link>
        </p>
      </div>
    );
  }

  if (!driverProfile) {
    return (
      <div className="max-w-md mx-auto mt-12 bg-zinc-900 border border-zinc-800 rounded-2xl p-8 text-center space-y-4">
        <h2 className="text-xl font-black uppercase">No Driver Profile Linked</h2>
        <p className="text-xs text-zinc-400">
          Signed in as <strong>{sessionUser.email}</strong>, but no race entry matches this email yet.
        </p>
        <div className="flex justify-center gap-3">
          <Link href="/register" className="px-4 py-2 rounded-lg bg-red-600 text-xs font-black uppercase">
            Register Car
          </Link>
          <button onClick={handleSignOut} className="px-4 py-2 rounded-lg bg-zinc-800 text-xs font-bold">
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // Personal Career Stats
  const validMyRuns = myRuns.filter((r) => r.is_valid);
  const personalBestMs =
    validMyRuns.length > 0 ? Math.min(...validMyRuns.map((r) => r.final_time_ms)) : null;
  const topSpeedKmh =
    validMyRuns.some((r) => r.trap_speed_kmh)
      ? Math.max(...validMyRuns.map((r) => Number(r.trap_speed_kmh || 0)))
      : null;
  const bestReactionMs =
    validMyRuns.length > 0 ? Math.min(...validMyRuns.map((r) => r.reaction_time_ms || 9999)) : null;

  const myEventMap = new Map<string, string>();
  myRuns.forEach((r) => {
    if (!myEventMap.has(r.event_date)) {
      myEventMap.set(r.event_date, r.event_name || 'ZAP Race Event');
    }
  });
  const myEvents = Array.from(myEventMap.entries());

  const myRunsAtSelectedEvent = myRuns.filter((r) => r.event_date === selectedEventDate);
  const myValidAtEvent = myRunsAtSelectedEvent.filter((r) => r.is_valid);
  const myEventBestMs =
    myValidAtEvent.length > 0 ? Math.min(...myValidAtEvent.map((r) => r.final_time_ms)) : null;
  const myEventTopSpeed =
    myValidAtEvent.some((r) => r.trap_speed_kmh)
      ? Math.max(...myValidAtEvent.map((r) => Number(r.trap_speed_kmh || 0)))
      : null;
  const myEventBestRt =
    myValidAtEvent.length > 0
      ? Math.min(...myValidAtEvent.map((r) => r.reaction_time_ms || 9999))
      : null;

  const rivalMap = new Map<string, any>();
  eventAllRuns
    .filter((r) => r.entry_id !== driverProfile.id)
    .forEach((r) => {
      if (!rivalMap.has(r.entry_id)) {
        rivalMap.set(r.entry_id, {
          entry_id: r.entry_id,
          permanent_number: r.permanent_number,
          full_name: r.full_name,
          avatar_url: r.avatar_url,
          vehicle: `${r.car_make} ${r.car_model}`,
          drivetrain: r.drivetrain,
          class_name: r.class_name,
          runs: [],
        });
      }
      rivalMap.get(r.entry_id).runs.push(r);
    });
  const rivalsAtEvent = Array.from(rivalMap.values());
  const selectedRival = rivalsAtEvent.find((r) => r.entry_id === rivalEntryId) || null;

  const rivalValidRuns = selectedRival ? selectedRival.runs.filter((r: any) => r.is_valid) : [];
  const rivalEventBestMs =
    rivalValidRuns.length > 0 ? Math.min(...rivalValidRuns.map((r: any) => r.final_time_ms)) : null;
  const rivalEventTopSpeed =
    rivalValidRuns.some((r: any) => r.trap_speed_kmh)
      ? Math.max(...rivalValidRuns.map((r: any) => Number(r.trap_speed_kmh || 0)))
      : null;
  const rivalEventBestRt =
    rivalValidRuns.length > 0
      ? Math.min(...rivalValidRuns.map((r: any) => r.reaction_time_ms || 9999))
      : null;

  const etDeltaSeconds =
    myEventBestMs !== null && rivalEventBestMs !== null
      ? (myEventBestMs - rivalEventBestMs) / 1000
      : null;

  return (
    <div className="space-y-8">
      {/* Driver Profile Header + Edit Garage Toggle */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <DriverAvatar
              src={driverProfile.avatar_url}
              name={driverProfile.full_name}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border-2 border-red-600"
              textSize="text-2xl sm:text-3xl"
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-red-600 text-white text-xs font-black">
                  #{driverProfile.permanent_number}
                </span>
                <span className="text-xs font-bold uppercase text-amber-400">Private Driver Portal</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black mt-1">{driverProfile.full_name}</h1>
              <p className="text-xs sm:text-sm text-zinc-400">
                {driverProfile.car_year} {driverProfile.car_make} {driverProfile.car_model} •{' '}
                <strong className="text-zinc-200">{driverProfile.drivetrain}</strong> •{' '}
                <span className="text-red-400 font-semibold">{driverProfile.racing_classes?.name}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={() => {
                setEditingGarage(!editingGarage);
                setGarageMsg(null);
              }}
              className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-black uppercase tracking-wider transition"
            >
              {editingGarage ? 'Close Garage Editor' : 'Edit Vehicle & Photo'}
            </button>
            <button
              onClick={handleSignOut}
              className="px-4 py-2 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-600 text-xs font-bold text-zinc-300"
            >
              Sign Out
            </button>
          </div>
        </div>

        {garageMsg && (
          <div className="p-3 rounded-xl bg-emerald-950 border border-emerald-500/60 text-emerald-300 text-xs font-semibold">
            {garageMsg}
          </div>
        )}

        {/* Self-Service Vehicle & Profile Photo Editor */}
        {editingGarage && (
          <form
            onSubmit={handleGarageSave}
            className="pt-5 border-t border-zinc-800 space-y-4"
          >
            <h2 className="text-sm font-black uppercase text-red-400">
              Update Vehicle Specs & Profile Photo (Class Updates Automatically)
            </h2>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Profile Photo</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setAvatarFile(e.target.files?.[0] || null)}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-zinc-300"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Phone Number</label>
                <input
                  type="tel"
                  value={garageForm.phone}
                  onChange={(e) => setGarageForm({ ...garageForm, phone: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-zinc-400 mb-1">Race Car Photo</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setCarPhotoFile(f);
                    if (f) setCarPhotoPreview(URL.createObjectURL(f));
                  }}
                  className="w-full text-xs text-zinc-400 bg-zinc-950 border border-zinc-700 rounded-lg p-2"
                />
                {carPhotoPreview && (
                  <img src={carPhotoPreview} alt="Car Preview" className="mt-2 w-32 h-20 rounded-lg object-cover border border-zinc-700" />
                )}
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Car Make *</label>
                <input
                  required
                  type="text"
                  value={garageForm.car_make}
                  onChange={(e) => setGarageForm({ ...garageForm, car_make: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Car Model *</label>
                <input
                  required
                  type="text"
                  value={garageForm.car_model}
                  onChange={(e) => setGarageForm({ ...garageForm, car_model: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Year</label>
                <input
                  type="number"
                  value={garageForm.car_year}
                  onChange={(e) => setGarageForm({ ...garageForm, car_year: Number(e.target.value) })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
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
                  value={garageForm.engine_cc}
                  onChange={(e) => setGarageForm({ ...garageForm, engine_cc: Number(e.target.value) })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Drivetrain *</label>
                <select
                  value={garageForm.drivetrain}
                  onChange={(e) => setGarageForm({ ...garageForm, drivetrain: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="FWD">FWD (Front-Wheel Drive)</option>
                  <option value="RWD">RWD (Rear-Wheel Drive)</option>
                  <option value="AWD">AWD (All-Wheel Drive)</option>
                </select>
              </div>
              <label className="flex items-center gap-2 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={garageForm.has_turbo_supercharger}
                  onChange={(e) =>
                    setGarageForm({ ...garageForm, has_turbo_supercharger: e.target.checked })
                  }
                  className="accent-red-600 w-4 h-4"
                />
                <span className="text-xs font-semibold">Turbo / Supercharged</span>
              </label>
            </div>

            <button
              disabled={savingGarage}
              type="submit"
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-black uppercase tracking-wider transition"
            >
              {savingGarage ? 'Saving Changes...' : 'Save Garage & Profile'}
            </button>
          </form>
        )}
      </div>

      <InCarDragyMeter driverProfile={driverProfile} onRunSaved={() => sessionUser && loadDriverData(sessionUser)} />

      {driverProfile?.car_photo_url && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
          <img
            src={driverProfile.car_photo_url}
            alt={`#${driverProfile.permanent_number} ${driverProfile.car_make} ${driverProfile.car_model}`}
            className="w-full max-h-64 object-cover"
          />
        </div>
      )}

      {driverProfile?.car_photo_url && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
          <img
            src={driverProfile.car_photo_url}
            alt={`#${driverProfile.permanent_number} ${driverProfile.car_make} ${driverProfile.car_model}`}
            className="w-full max-h-64 object-cover"
          />
        </div>
      )}

      {/* Personal Career Progress KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Personal Best ET</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-emerald-400 mt-1">
            {personalBestMs ? `${(personalBestMs / 1000).toFixed(3)}s` : '—'}
          </p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Top Trap Speed</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-white mt-1">
            {topSpeedKmh ? `${topSpeedKmh} km/h` : '—'}
          </p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Best Reaction Time</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-amber-400 mt-1">
            {bestReactionMs !== null && bestReactionMs < 9999
              ? `${(bestReactionMs / 1000).toFixed(3)}s`
              : '—'}
          </p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-zinc-400">Events / Total Runs</p>
          <p className="text-2xl sm:text-3xl font-mono font-black text-red-400 mt-1">
            {myEvents.length} / {myRuns.length}
          </p>
        </div>
      </div>

      {/* Event Filter & Head-to-Head Comparison */}
      {myEvents.length === 0 ? (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-10 text-center text-zinc-400 text-sm">
          You have no recorded track runs yet. Once you complete a pass, your event history and head-to-head comparisons will appear here.
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-black uppercase">Event Results & Head-to-Head Analysis</h2>
              <p className="text-xs text-zinc-400">
                Showing only events where #{driverProfile.permanent_number} {driverProfile.full_name} competed
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold uppercase text-zinc-400">Select Your Event:</label>
              <select
                value={selectedEventDate}
                onChange={(e) => setSelectedEventDate(e.target.value)}
                className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono font-bold"
              >
                {myEvents.map(([date, name]) => (
                  <option key={date} value={date}>
                    {date} — {name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
              <div>
                <span className="text-xs font-black uppercase tracking-wider text-red-500">
                  Head-to-Head Event Comparison
                </span>
                <h3 className="text-xl font-black uppercase mt-0.5">
                  Compare Against Another Driver at {selectedEventDate}
                </h3>
              </div>

              {rivalsAtEvent.length > 0 ? (
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold uppercase text-zinc-400">Compare vs:</label>
                  <select
                    value={rivalEntryId}
                    onChange={(e) => setRivalEntryId(e.target.value)}
                    className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold"
                  >
                    {rivalsAtEvent.map((rival: any) => (
                      <option key={rival.entry_id} value={rival.entry_id}>
                        #{rival.permanent_number} {rival.full_name} ({rival.vehicle} • {rival.class_name})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <span className="text-xs text-zinc-500">
                  No other drivers recorded runs at this event yet.
                </span>
              )}
            </div>

            {selectedRival ? (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                  <div className="bg-zinc-950 border border-red-600/60 rounded-2xl p-4 flex items-center gap-3">
                    <DriverAvatar
                      src={driverProfile.avatar_url}
                      name={driverProfile.full_name}
                      className="w-14 h-14 rounded-full"
                    />
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase text-red-400">
                        YOU • #{driverProfile.permanent_number}
                      </span>
                      <p className="font-bold truncate">{driverProfile.full_name}</p>
                      <p className="text-xs text-zinc-400 truncate">
                        {driverProfile.car_make} {driverProfile.car_model} ({driverProfile.drivetrain})
                      </p>
                    </div>
                  </div>

                  <div className="text-center bg-zinc-950 border border-zinc-800 rounded-2xl p-4">
                    <p className="text-[11px] font-bold uppercase text-zinc-400">Best ET Differential</p>
                    {etDeltaSeconds !== null ? (
                      <>
                        <p
                          className={`text-2xl font-mono font-black mt-1 ${
                            etDeltaSeconds < 0
                              ? 'text-emerald-400'
                              : etDeltaSeconds > 0
                              ? 'text-red-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {etDeltaSeconds === 0
                            ? 'DEAD EVEN (0.000s)'
                            : `${etDeltaSeconds > 0 ? '+' : ''}${etDeltaSeconds.toFixed(3)}s`}
                        </p>
                        <p className="text-[11px] font-semibold text-zinc-400 mt-0.5">
                          {etDeltaSeconds < 0
                            ? `You were ${Math.abs(etDeltaSeconds).toFixed(3)}s FASTER`
                            : etDeltaSeconds > 0
                            ? `Rival was ${etDeltaSeconds.toFixed(3)}s faster`
                            : 'Identical best time'}
                        </p>
                      </>
                    ) : (
                      <p className="text-sm text-zinc-500 mt-1">Need valid runs from both drivers</p>
                    )}
                  </div>

                  <div className="bg-zinc-950 border border-zinc-700 rounded-2xl p-4 flex items-center gap-3">
                    <DriverAvatar
                      src={selectedRival.avatar_url}
                      name={selectedRival.full_name}
                      className="w-14 h-14 rounded-full"
                    />
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase text-amber-400">
                        RIVAL • #{selectedRival.permanent_number}
                      </span>
                      <p className="font-bold truncate">{selectedRival.full_name}</p>
                      <p className="text-xs text-zinc-400 truncate">
                        {selectedRival.vehicle} ({selectedRival.drivetrain})
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-zinc-900 text-zinc-400 uppercase text-xs">
                      <tr>
                        <th className="py-2.5 px-2.5 sm:px-4 text-left">Metric</th>
                        <th className="py-2.5 px-2.5 sm:px-4 text-right text-red-400">
                          #{driverProfile.permanent_number} (You)
                        </th>
                        <th className="py-2.5 px-2.5 sm:px-4 text-right text-amber-400">
                          #{selectedRival.permanent_number} (Rival)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800 font-mono">
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Best Elapsed Time</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold text-emerald-400">
                          {myEventBestMs ? `${(myEventBestMs / 1000).toFixed(3)}s` : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold">
                          {rivalEventBestMs ? `${(rivalEventBestMs / 1000).toFixed(3)}s` : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Top Trap Speed</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold">
                          {myEventTopSpeed ? `${myEventTopSpeed} km/h` : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right font-bold">
                          {rivalEventTopSpeed ? `${rivalEventTopSpeed} km/h` : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Best Reaction Time</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">
                          {myEventBestRt !== null && myEventBestRt < 9999
                            ? `${(myEventBestRt / 1000).toFixed(3)}s`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">
                          {rivalEventBestRt !== null && rivalEventBestRt < 9999
                            ? `${(rivalEventBestRt / 1000).toFixed(3)}s`
                            : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-2.5 sm:px-4 font-sans font-semibold text-zinc-300">Valid Passes</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">{myValidAtEvent.length}</td>
                        <td className="py-2.5 px-2.5 sm:px-4 text-right">{rivalValidRuns.length}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="text-base font-black uppercase">
                Your Run Progression — {selectedEventDate}
              </h3>
              <span className="text-xs text-zinc-400">
                {myRunsAtSelectedEvent.length} pass(es) recorded
              </span>
            </div>
            <div className="overflow-x-auto w-full"><table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-zinc-950 text-zinc-400 uppercase text-xs">
                <tr>
                  <th className="py-2.5 px-2.5 sm:px-4">Pass #</th>
                  <th className="py-2.5 px-2.5 sm:px-4">Reaction</th>
                  <th className="py-2.5 px-2.5 sm:px-4">Trap Speed</th>
                  <th className="py-2.5 px-2.5 sm:px-4">Status</th>
                  <th className="py-2.5 px-2.5 sm:px-4 text-right">Final Time</th>
                    <th className="py-2.5 px-2.5 sm:px-4 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {[...myRunsAtSelectedEvent].reverse().map((run, idx) => (
                  <tr key={run.id}>
                    <td className="py-2.5 px-2.5 sm:px-4 font-bold">Pass {idx + 1}</td>
                    <td className="py-2.5 px-2.5 sm:px-4 font-mono text-zinc-400">
                      {(run.reaction_time_ms / 1000).toFixed(3)}s
                    </td>
                    <td className="py-2.5 px-2.5 sm:px-4 font-mono text-zinc-300">
                      {run.trap_speed_kmh ? `${run.trap_speed_kmh} km/h` : '—'}
                        {run.slope_percent !== null && run.slope_percent !== undefined && (
                          <span className={`block text-[10px] font-mono ${Number(run.slope_percent) <= -2.0 ? "text-red-400 font-bold" : "text-zinc-400"}`}>
                            Slope: {Number(run.slope_percent) > 0 ? "+" : ""}{Number(run.slope_percent).toFixed(2)}%
                          </span>
                        )}
                    </td>
                    <td className="py-2.5 px-2.5 sm:px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-black uppercase ${
                          run.is_valid
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : 'bg-red-500/20 text-red-400'
                        }`}
                      >
                        {run.status_note || (run.is_valid ? 'OK' : 'INVALID')}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 sm:px-4 text-right font-mono font-bold text-emerald-400">
                      {(run.final_time_ms / 1000).toFixed(3)}s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </div>
      )}
    </div>
  );
}
