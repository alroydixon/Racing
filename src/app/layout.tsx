import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: 'ZAP Timing Systems | Motor Racing Timing & Live Results',
  description: 'Professional drag racing & sprint timing, optical gates, live telemetry, and driver portal.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-zinc-950 text-zinc-100 min-h-screen antialiased selection:bg-red-600 selection:text-white overflow-x-hidden">
        <header className="sticky top-0 z-50 bg-zinc-950/95 backdrop-blur border-b border-zinc-800">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-3 flex flex-col lg:flex-row items-center justify-between gap-2.5">
            <Link href="/" className="text-lg sm:text-xl font-black tracking-wider uppercase text-red-500 text-center">
              ZAP TIMING SYSTEMS
            </Link>
            <nav className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs sm:text-sm font-bold">
              <Link href="/" className="hover:text-red-400 transition">Entry Form</Link>
              <Link href="/driver" className="text-red-400 hover:text-red-300 transition">Driver Portal</Link>
              <Link href="/optical-gate" className="text-amber-400 hover:text-amber-300 transition">Optical Gate</Link>
              <Link href="/gate-monitor" className="text-sky-400 hover:text-sky-300 transition">Gate Monitor</Link>
              <Link href="/staging" className="hover:text-red-400 transition">Staging</Link>
              <Link href="/stream" className="text-emerald-400 hover:text-emerald-300 transition">Live Stream</Link>
              <Link href="/dyno" className="text-orange-400 hover:text-orange-300 transition">Hyper Dyno</Link>
              <Link href="/predictor" className="text-purple-400 hover:text-purple-300 transition">Predictor</Link>
              <Link href="/live" className="hover:text-red-400 transition">Live Results</Link>
              <Link href="/control" className="hover:text-red-400 transition">Race Control</Link>
            </nav>
          </div>
        </header>
        <main className="max-w-7xl mx-auto px-3 sm:px-6 py-5 sm:py-8">
          {children}
        </main>
      </body>
    </html>
  );
}
