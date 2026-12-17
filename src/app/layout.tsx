import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: 'ZAP Timing Systems | Motor Racing Timing & Live Results',
  description: 'Unified driver registration, staging display, driver portal, and live class podiums',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-zinc-950 text-zinc-100 min-h-screen antialiased">
        <nav className="border-b border-zinc-800 bg-zinc-900/95 backdrop-blur sticky top-0 z-50">
          <div className="max-w-7xl mx-auto px-4 py-3 sm:h-16 sm:py-0 flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <Link
              href="/"
              className="font-black tracking-wider text-lg sm:text-xl text-red-500 whitespace-nowrap"
            >
              ZAP <span className="text-white">TIMING SYSTEMS</span>
            </Link>
            <div className="w-full sm:w-auto flex items-center justify-between sm:justify-end gap-3 sm:gap-5 text-xs sm:text-sm font-bold whitespace-nowrap overflow-x-auto">
              <Link href="/register" className="hover:text-red-400 transition">Entry Form</Link>
              <Link href="/driver" className="text-amber-400 hover:text-amber-300 transition">Driver Portal</Link>
              <Link href="/optical-gate" className="text-amber-400 hover:text-amber-300 transition">Optical Gate</Link>
              <Link href="/gate-monitor" className="text-sky-400 hover:text-sky-300 transition">Gate Monitor</Link>
              <Link href="/staging" className="hover:text-red-400 transition">Staging</Link>
              <Link href="/control" className="hover:text-red-400 transition">Race Control</Link>
              <Link href="/stream" className="text-emerald-400 hover:text-emerald-300 transition">Live Stream</Link>
              <Link href="/live" className="text-red-400 hover:text-red-300 transition">Live Results</Link>
            </div>
          </div>
        </nav>
        <main className="max-w-7xl mx-auto px-4 py-6 sm:py-8">{children}</main>
      </body>
    </html>
  );
}
