'use client';

import { usePathname } from 'next/navigation';
import Navbar from '@/components/Navbar/Navbar';
import Footer from '@/components/Footer/Footer';
import AIAssistant from '@/components/AIAssistant/AIAssistant';
import DecemberSnowfall from '@/components/DecemberSnowfall';

export default function LayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const hideChrome = pathname?.startsWith('/admin') || pathname?.startsWith('/staff');

  return (
    <>
      {!hideChrome && <Navbar />}
      {!hideChrome && <DecemberSnowfall />}
      {children}
      {!hideChrome && <Footer />}
      {!hideChrome && <AIAssistant />}
    </>
  );
}