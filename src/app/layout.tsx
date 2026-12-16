import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: 'ZAP Timing Systems | Motor Racing Timing & Live Results',
  description: 'Unified driver registration, staging display, and live class podiums',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-zinc-950 text-zinc-100 min-h-screen antialiased">
        <nav className="border-b border-zinc-800 bg-zinc-900/90 backdrop-blur sticky top-0 z-50">
          <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
            <Link href="/" className="font-black tracking-wider text-xl text-red-500">
              ZAP <span className="text-white">TIMING SYSTEMS</span>
            </Link>
            <div className="flex gap-2 sm:gap-6 text-sm font-semibold">
              <Link href="/register" className="hover:text-red-400 transition">Entry Form</Link>
              <Link href="/staging" className="hover:text-red-400 transition">Staging Screen</Link>
              <Link href="/control" className="hover:text-red-400 transition">Race Control</Link>
              <Link href="/live" className="text-red-400 hover:text-red-300 transition">Live Results</Link>
            </div>
          </div>
        </nav>
        <main className="max-w-7xl mx-auto px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
