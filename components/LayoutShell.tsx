'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import Navbar from '@/components/Navbar/Navbar';
import Footer from '@/components/Footer/Footer';

const AIAssistant = dynamic(() => import('@/components/AIAssistant/AIAssistant'), {
  ssr: false,
});

const DecemberSnowfall = dynamic(() => import('@/components/DecemberSnowfall'), {
  ssr: false,
});

export default function LayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const hideChrome = pathname?.startsWith('/admin') || pathname?.startsWith('/staff');

  return (
    <>
      {!hideChrome && <Navbar />}
      {!hideChrome && <DecemberSnowfall />}
      <div style={!hideChrome ? { minHeight: '100vh' } : undefined}>{children}</div>
      {!hideChrome && <Footer />}
      {!hideChrome && <AIAssistant />}
    </>
  );
}