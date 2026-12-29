'use client';

import { useState, FormEvent, useEffect, useRef, Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Toaster, toast } from 'react-hot-toast';
import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile';
import WinsorLoader from '@/components/WinsorLoader';

function StaffLoginContent() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileInstance | null>(null);

  // Session duration popup states
  const [showSessionModal, setShowSessionModal] = useState(false);
  const [loginToken, setLoginToken] = useState<string | null>(null);
  const [sessionDuration, setSessionDuration] = useState('15m');

  const router = useRouter();
  const searchParams = useSearchParams();
  const rawRedirect = searchParams.get('redirect')?.trim() || '';
  const redirectTo =
    rawRedirect.startsWith('/admin') && !rawRedirect.startsWith('//') && !rawRedirect.includes('\\')
      ? rawRedirect
      : '/admin/dashboard';

  // 3D Parallax Mouse Tracking State
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [tiltStyle, setTiltStyle] = useState<React.CSSProperties>({});

  const handleGlobalMouseMove = (e: React.MouseEvent) => {
    if (!containerRef.current) return;
    const { clientX, clientY } = e;
    const { innerWidth, innerHeight } = window;
    
    // Normalize coordinates from -0.5 to 0.5
    const x = (clientX / innerWidth) - 0.5;
    const y = (clientY / innerHeight) - 0.5;
    
    setMousePos({ x, y });
  };

  const handleCardMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    const card = cardRef.current;
    const rect = card.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;
    
    // Rotation angles (max 10 degrees tilt)
    const rotateX = -(y / (rect.height / 2)) * 10;
    const rotateY = (x / (rect.width / 2)) * 10;
    
    // Shift card shadow slightly in opposite direction of tilt for 3D depth
    const shadowX = -(x / (rect.width / 2)) * 15;
    const shadowY = -(y / (rect.height / 2)) * 15;
    
    setTiltStyle({
      transform: `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale3d(1.015, 1.015, 1.015)`,
      boxShadow: `${shadowX}px ${shadowY}px 40px -15px rgba(26,18,9,0.3), 0 25px 70px -20px rgba(26,18,9,0.25)`,
      transition: 'transform 0.05s ease, box-shadow 0.05s ease',
    });
  };

  const handleCardMouseLeave = () => {
    setTiltStyle({
      transform: 'perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)',
      boxShadow: '0 20px 60px -20px rgba(26,18,9,0.25)',
      transition: 'transform 0.5s ease-out, box-shadow 0.5s ease-out',
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!turnstileToken) {
      toast.error('Please complete the security check');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/staff/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, turnstileToken }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data?.error || data?.message || 'Invalid credentials');
        turnstileRef.current?.reset();
        setTurnstileToken(null);
        return;
      }

      if (data.verified && data.loginToken) {
        setLoginToken(data.loginToken);
        setShowSessionModal(true);
      } else {
        toast.success('Welcome back, staff member');
        router.push(redirectTo);
      }
    } catch {
      toast.error('Something went wrong. Please try again.');
      turnstileRef.current?.reset();
      setTurnstileToken(null);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!loginToken) return;
    setLoading(true);
    try {
      const res = await fetch('/api/staff/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginToken, sessionDuration }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data?.error || data?.message || 'Session setup failed');
        setShowSessionModal(false);
        setLoginToken(null);
        turnstileRef.current?.reset();
        setTurnstileToken(null);
        return;
      }
      toast.success('Welcome back, staff member');
      router.push(redirectTo);
    } catch {
      toast.error('Could not start session. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div 
      ref={containerRef}
      onMouseMove={handleGlobalMouseMove}
      className="min-h-screen w-full flex bg-[#f7f4ee] overflow-hidden select-none animate-fadeIn relative"
      style={{ fontFamily: "'Jost', sans-serif" }}
    >
      {/* Top Floating Back to Home button */}
      <Link
        href="/"
        className="fixed top-5 left-5 sm:top-6 sm:left-6 z-30 inline-flex items-center gap-2 px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-full bg-white/85 hover:bg-white text-[#1a1209] hover:text-[#8B6914] border border-[#1a1209]/10 hover:border-[#8B6914]/40 shadow-sm hover:shadow text-[11px] sm:text-xs font-medium tracking-wider uppercase transition-all duration-200 backdrop-blur-md group"
        title="Back to Home"
      >
        <svg 
          className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-0.5 text-[#8B6914]" 
          fill="none" 
          stroke="currentColor" 
          strokeWidth="2" 
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
        </svg>
        <span>Back to Home</span>
      </Link>

      {/* Luxury Marble background texture */}
      <div 
        className="fixed inset-0 pointer-events-none z-0" 
        style={{ 
          backgroundImage: 'url(/hero_bg_marble.jpg)', 
          backgroundSize: 'cover', 
          backgroundPosition: 'center', 
          backgroundAttachment: 'fixed',
          opacity: 0.95,
        }} 
      />
      <div 
        className="fixed inset-0 pointer-events-none z-0" 
        style={{ 
          backgroundColor: 'rgba(250, 247, 240, 0.93)',
        }} 
      />

      {/* LEFT — Brand image panel with 3D Parallax */}
      <div className="hidden lg:flex relative w-1/2 overflow-hidden">
        {/* Background image (moves opposite to cursor) */}
        <div 
          className="absolute inset-0 w-full h-full"
          style={{
            transform: `scale(1.1) translate(${mousePos.x * -20}px, ${mousePos.y * -20}px)`,
            transition: 'transform 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
          }}
        >
          <Image
            src="/discover-store.jpg"
            alt="Winsor luxury boutique"
            fill
            priority
            className="object-cover"
          />
        </div>
        {/* Dark gradient overlay for readability */}
        <div className="absolute inset-0 bg-gradient-to-br from-black/85 via-black/60 to-black/90 z-0" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(201,161,74,0.2),transparent_55%)] z-0" />

        {/* Content overlay (moves in direction of cursor to create 3D depth) */}
        <div 
          className="relative z-10 flex flex-col justify-between w-full p-12 xl:p-16 text-white"
          style={{
            transform: `translate(${mousePos.x * 15}px, ${mousePos.y * 15}px)`,
            transition: 'transform 0.2s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
          }}
        >
          {/* Top — logo */}
          <div className="flex items-center gap-3">
            <Image
              src="/yellow.webp"
              alt="Winsor"
              width={140}
              height={44}
              className="h-10 w-auto object-contain"
              priority
            />
          </div>

          {/* Middle — tagline */}
          <div className="max-w-md">
            <div className="h-px w-12 bg-[#c9a14a] mb-6" />
            <h2 className="font-serif text-2xl xl:text-3xl leading-snug text-white/95">
              Dedicated support for <span className="italic text-[#d9b878]">operational</span> precision.
            </h2>
            <p className="mt-5 text-sm text-white/65 leading-relaxed max-w-sm">
              Access features granted by your administrator. Maintain active stock operations, assist customer transactions, and optimize store systems.
            </p>
          </div>

          {/* Bottom */}
          <p className="text-[11px] tracking-[0.35em] text-white/50 uppercase">
            © 2026 Winsor — Authorized Staff Access
          </p>
        </div>
      </div>

      {/* RIGHT — Login form with 3D Card Tilt */}
      <div className="flex-1 flex items-center justify-center px-6 py-12 lg:px-16 z-10">
        <div className="w-full max-w-md relative" style={{ perspective: '1000px' }}>
          
          {/* Ambient background glow that shifts with the mouse */}
          <div 
            className="absolute -inset-4 bg-gradient-to-r from-[#c9a14a]/10 to-[#8B6914]/10 rounded-2xl blur-2xl opacity-70 pointer-events-none transition-transform duration-300"
            style={{
              transform: `translate(${mousePos.x * 12}px, ${mousePos.y * 12}px)`,
            }}
          />

          {/* Logo + Staff Portal (floating) */}
          <div 
            className="flex flex-col items-center mb-8"
            style={{
              transform: `translate(${mousePos.x * 8}px, ${mousePos.y * 8}px)`,
              transition: 'transform 0.15s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
            }}
          >
            <Link href="/" title="Winsor Luxury Timepieces" className="transition-transform hover:scale-105 duration-200 inline-block">
              <Image
                src="/yellow.webp"
                alt="Winsor"
                width={180}
                height={56}
                priority
                className="h-12 sm:h-14 w-auto object-contain"
              />
            </Link>
            <div className="flex items-center gap-3 mt-4">
              <span className="h-px w-8 bg-[#c9a14a]" />
              <span className="text-[11px] tracking-[0.4em] uppercase text-[#8B6914] font-medium">
                Staff Portal
              </span>
              <span className="h-px w-8 bg-[#c9a14a]" />
            </div>
          </div>

          {/* 3D Tilt Card */}
          <div 
            ref={cardRef}
            onMouseMove={handleCardMouseMove}
            onMouseLeave={handleCardMouseLeave}
            style={{
              ...tiltStyle,
              transformStyle: 'preserve-3d',
            }}
            className="bg-white border border-[#1a1209]/10 rounded-2xl p-8 sm:p-10 shadow-[0_20px_60px_-20px_rgba(26,18,9,0.25)] relative overflow-hidden"
          >
            <div className="mb-7" style={{ transform: 'translateZ(30px)' }}>
              <h1 className="font-serif text-2xl text-[#1a1209]">Sign in as staff</h1>
              <p className="text-sm text-[#1a1209]/55 mt-1">Enter your staff credentials to continue</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5" style={{ transform: 'translateZ(20px)' }}>
              {/* Username */}
              <div>
                <label className="block text-[11px] font-semibold tracking-[0.3em] uppercase text-[#1a1209]/70 mb-2">
                  Username
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  autoComplete="username"
                  className="w-full px-4 py-3 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-lg text-[#1a1209] placeholder-[#1a1209]/30 focus:outline-none focus:border-[#8B6914] focus:ring-2 focus:ring-[#8B6914]/20 transition"
                  placeholder="staff_member"
                />
              </div>

              {/* Password */}
              <div>
                <label className="block text-[11px] font-semibold tracking-[0.3em] uppercase text-[#1a1209]/70 mb-2">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    className="w-full px-4 py-3 pr-16 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-lg text-[#1a1209] placeholder-[#1a1209]/30 focus:outline-none focus:border-[#8B6914] focus:ring-2 focus:ring-[#8B6914]/20 transition"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8B6914] hover:text-[#1a1209] transition focus:outline-none"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88" />
                      </svg>
                    ) : (
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              {/* Turnstile */}
              <div className="flex justify-center pt-1">
                <Turnstile
                  ref={turnstileRef}
                  siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY!}
                  onSuccess={(token) => setTurnstileToken(token)}
                  onError={() => setTurnstileToken(null)}
                  onExpire={() => setTurnstileToken(null)}
                  options={{ theme: 'light', size: 'flexible' }}
                />
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={Boolean(loading || !turnstileToken)}
                className="w-full py-3.5 bg-gradient-to-r from-[#1a1209] to-[#2a1d10] hover:from-[#2a1d10] hover:to-[#3a2815] text-white text-sm font-semibold tracking-[0.3em] uppercase rounded-lg shadow-lg shadow-[#1a1209]/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" />
                      <path d="M4 12a8 8 0 018-8" stroke="currentColor" strokeWidth="3" className="opacity-75" />
                    </svg>
                    Signing in…
                  </>
                ) : (
                  'Sign In'
                )}
              </button>

              {/* Security notice */}
              <div className="pt-4 border-t border-[#1a1209]/10 flex items-center justify-center gap-2 text-[11px] text-[#1a1209]/50">
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 118 0v4" />
                </svg>
                Secure connection · 15 min session · Cloudflare protected
              </div>
            </form>
          </div>

          <div 
            className="mt-6 flex flex-col items-center gap-3.5"
            style={{
              transform: `translate(${mousePos.x * 6}px, ${mousePos.y * 6}px)`,
              transition: 'transform 0.15s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
            }}
          >
            <p className="text-center text-xs text-[#1a1209]/45">
              Temporary accounts expire in 3 days by default. Contact admin to renew access.
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full border border-[#8B6914]/25 bg-white/70 hover:bg-white text-[#1a1209]/80 hover:text-[#8B6914] text-[11px] font-semibold tracking-[0.14em] uppercase transition-all duration-200 shadow-sm hover:shadow backdrop-blur-sm group"
            >
              <svg 
                className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-1 text-[#8B6914]" 
                fill="none" 
                stroke="currentColor" 
                strokeWidth="2" 
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
              </svg>
              <span>Back to Home</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Session Selection Modal Overlay */}
      {showSessionModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(26, 18, 9, 0.75)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px',
        }}>
          <div style={{
            width: '100%',
            maxWidth: '420px',
            backgroundColor: '#ffffff',
            border: '1px solid rgba(139, 105, 20, 0.25)',
            borderRadius: '16px',
            padding: '32px',
            boxShadow: '0 24px 50px rgba(0, 0, 0, 0.35)',
            textAlign: 'center',
            fontFamily: "'Jost', sans-serif",
            animation: 'scaleUp 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) both',
          }}>
            {/* Clock icon */}
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              backgroundColor: 'rgba(139, 105, 20, 0.08)',
              border: '2px solid #8B6914',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#8B6914',
              margin: '0 auto 20px',
            }}>
              <svg className="w-7 h-7 text-[#8B6914]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>

            <h3 style={{
              fontFamily: "'Cormorant Garamond', serif",
              fontSize: '24px',
              fontWeight: 600,
              color: '#1a1209',
              margin: '0 0 6px',
            }}>
              Session Duration
            </h3>
            <p style={{
              fontSize: '13.5px',
              color: 'rgba(26, 18, 9, 0.6)',
              lineHeight: 1.5,
              margin: '0 0 24px',
            }}>
              Please select how long your staff session should remain active before automatic logout.
            </p>

            <form onSubmit={handleConfirmSession} className="space-y-5">
              <div style={{ textAlign: 'left' }}>
                <label style={{
                  display: 'block',
                  fontSize: '11px',
                  fontWeight: 600,
                  letterSpacing: '0.15em',
                  textTransform: 'uppercase',
                  color: 'rgba(26,18,9,0.7)',
                  marginBottom: '8px',
                }}>
                  Duration Limit
                </label>
                <select
                  value={sessionDuration}
                  onChange={(e) => setSessionDuration(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    backgroundColor: '#fbf9f4',
                    border: '1px solid rgba(26,18,9,0.15)',
                    borderRadius: '8px',
                    color: '#1a1209',
                    fontSize: '14px',
                    outline: 'none',
                    cursor: 'pointer',
                    fontFamily: "'Jost', sans-serif",
                  }}
                >
                  <option value="15m">15 Minutes (Recommended)</option>
                  <option value="30m">30 Minutes</option>
                  <option value="1h">1 Hour</option>
                  <option value="2h">2 Hours</option>
                  <option value="4h">4 Hours</option>
                  <option value="8h">8 Hours</option>
                  <option value="12h">12 Hours</option>
                  <option value="24h">1 Day (24 Hours - Maximum Limit)</option>
                </select>
              </div>

              <div style={{ display: 'flex', gap: '12px', marginTop: '28px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setShowSessionModal(false);
                    setLoginToken(null);
                    setTurnstileToken(null);
                    turnstileRef.current?.reset();
                  }}
                  style={{
                    flex: 1,
                    padding: '12px',
                    backgroundColor: 'transparent',
                    border: '1px solid rgba(26, 18, 9, 0.25)',
                    borderRadius: '8px',
                    color: 'rgba(26, 18, 9, 0.7)',
                    fontSize: '13px',
                    fontWeight: 500,
                    cursor: 'pointer',
                    fontFamily: "'Jost', sans-serif",
                    transition: 'all 0.2s',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    flex: 1,
                    padding: '12px',
                    backgroundColor: '#8B6914',
                    border: 'none',
                    borderRadius: '8px',
                    color: '#ffffff',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    fontFamily: "'Jost', sans-serif",
                    transition: 'background-color 0.2s',
                    boxShadow: '0 4px 12px rgba(139, 105, 20, 0.25)',
                  }}
                >
                  {loading ? 'Starting...' : 'Start Session'}
                </button>
              </div>
            </form>
          </div>
          <style>{`
            @keyframes scaleUp {
              from { opacity: 0; transform: scale(0.95); }
              to { opacity: 1; transform: scale(1); }
            }
          `}</style>
        </div>
      )}
    </div>
  );
}

export default function StaffLogin() {
  return (
    <Suspense fallback={<WinsorLoader fullScreen size="lg" label="Opening Staff Portal…" />}>
      <StaffLoginContent />
    </Suspense>
  );
}
