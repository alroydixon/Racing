import Link from 'next/link';

export default function HomePage() {
  const stations = [
    {
      title: '1. Single-Form Driver Entry',
      desc: 'Register driver & car specs with automatic profile photo, permanent race number, drivetrain, and class assignment.',
      href: '/register',
      badge: 'Drivers & Scrutineering',
    },
    {
      title: '2. Staging Area Display',
      desc: 'Full-screen live spotlight triggered automatically when a driver enters the staging lane.',
      href: '/staging',
      badge: 'Start Line TV / Tablet',
    },
    {
      title: '3. Race Control & Timing',
      desc: 'Send drivers to staging and record run times, reaction times, and penalties in real time.',
      href: '/control',
      badge: 'Timekeepers & Marshals',
    },
    {
      title: '4. Live Broadcast & Podiums',
      desc: 'Real-time class leaderboards and 1st–2nd–3rd podium cards updated live on every run.',
      href: '/live',
      badge: 'Spectators & Paddock',
    },
  ];

  return (
    <div className="space-y-8">
      <div className="border-l-4 border-red-600 pl-4">
        <h1 className="text-3xl sm:text-4xl font-black uppercase tracking-tight">
          ZAP Timing Systems — Race Day Hub
        </h1>
        <p className="text-zinc-400 mt-1">
          Unified registration, automated classing, live staging, and instant podium broadcasting.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {stations.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="group block p-6 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-red-500 transition"
          >
            <span className="text-xs font-bold uppercase tracking-wider text-red-400 bg-red-950/50 px-2.5 py-1 rounded">
              {s.badge}
            </span>
            <h2 className="text-xl font-bold mt-3 group-hover:text-red-400 transition">
              {s.title}
            </h2>
            <p className="text-zinc-400 text-sm mt-2">{s.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
