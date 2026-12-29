import Image from 'next/image';
import Link from 'next/link';

export default function AccessoriesBanner() {
  return (
    <section
      aria-label="Winsor Belts and Wallets Accessories"
      className="bg-white pb-16 sm:pb-20 lg:pb-24 -mt-8 sm:-mt-10 lg:-mt-12"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <Link
          href="/accessories"
          className="group relative block w-full overflow-hidden rounded-2xl border border-[#C5A059]/30 bg-[#0D0B09] shadow-[0_22px_54px_rgba(15,12,8,0.16)] transition-all duration-500 hover:-translate-y-1 hover:border-[#DFB15B]/55 hover:shadow-[0_28px_64px_rgba(15,12,8,0.22)]"
          style={{ textDecoration: 'none' }}
        >
          {/* ── DESKTOP / TABLET HORIZONTAL SPLIT BANNER (md+) ── */}
          <div className="relative hidden md:grid md:grid-cols-[46%_54%] lg:grid-cols-[44%_56%] md:min-h-[300px] lg:min-h-[340px]">
            {/* Warm ambient glow behind text column */}
            <div
              className="pointer-events-none absolute inset-y-0 left-0 w-[56%] z-10"
              style={{
                background:
                  'radial-gradient(ellipse at 25% 50%, rgba(180, 138, 58, 0.14) 0%, rgba(13, 11, 9, 0) 68%)',
              }}
              aria-hidden="true"
            />

            {/* Left Editorial Content */}
            <div className="relative z-20 flex flex-col items-start justify-center px-10 py-10 lg:px-14 lg:py-12 text-left">
              <div className="mb-4 flex items-center gap-3">
                <Image
                  src="/white.webp"
                  alt="Winsor"
                  width={126}
                  height={40}
                  loading="lazy"
                  className="h-7 lg:h-8 w-auto object-contain opacity-95"
                />
                <span className="h-4 w-[1px] bg-[#DFB15B]/35" aria-hidden="true" />
                <span
                  className="text-[9.5px] font-semibold uppercase tracking-[0.26em] text-[#DFB15B]"
                  style={{ fontFamily: "'Jost', sans-serif" }}
                >
                  Leather Goods
                </span>
              </div>

              <h2
                className="m-0 uppercase leading-[1.06] tracking-[0.06em] font-medium"
                style={{
                  fontFamily: "'Cormorant Garamond', Georgia, serif",
                  fontSize: 'clamp(30px, 3.2vw, 44px)',
                  background: 'linear-gradient(135deg, #F3DC9B 0%, #DFB15B 52%, #B98C34 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                }}
              >
                Belts &amp; Wallets
              </h2>

              <p
                className="mt-3 mb-7 max-w-[360px] text-[13.5px] lg:text-[14.5px] font-light leading-relaxed text-white/80 tracking-[0.02em]"
                style={{ fontFamily: "'Jost', sans-serif" }}
              >
                Complete Your Style with Winsor Accessories — full-grain leather belts, slim wallets &amp; refined everyday essentials.
              </p>

              <span
                className="inline-flex items-center gap-2.5 rounded-md px-6 py-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-white transition-all duration-300 group-hover:brightness-110"
                style={{
                  fontFamily: "'Jost', sans-serif",
                  background: 'linear-gradient(135deg, #B58E41 0%, #8B6914 100%)',
                  boxShadow: '0 8px 22px rgba(139, 105, 20, 0.34)',
                }}
              >
                <span>Shop Accessories</span>
                <span className="transition-transform duration-300 group-hover:translate-x-1.5" aria-hidden="true">
                  →
                </span>
              </span>
            </div>

            {/* Right Studio Photography Stage */}
            <div className="relative min-h-[300px] lg:min-h-[340px] overflow-hidden">
              <Image
                src="/accessories_hero_v3.webp"
                alt="Winsor full-grain leather belts and wallets collection"
                fill
                loading="lazy"
                sizes="(max-width: 1280px) 58vw, 740px"
                className="object-cover object-center transition-transform duration-[1.1s] ease-out group-hover:scale-[1.05]"
              />
              {/* Seamless left blend into dark obsidian text zone */}
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(90deg, #0D0B09 0%, rgba(13, 11, 9, 0.72) 16%, rgba(13, 11, 9, 0.14) 40%, rgba(13, 11, 9, 0.08) 100%)',
                }}
                aria-hidden="true"
              />
              {/* Subtle top-right pill badge matching cards above */}
              <div className="pointer-events-none absolute top-4 right-4 rounded-full border border-white/20 bg-black/45 px-3.5 py-1 backdrop-blur-md transition-colors duration-500 group-hover:border-[#DFB15B]/60">
                <span
                  className="text-[9px] font-semibold uppercase tracking-[0.22em] text-[#F3DC9B]"
                  style={{ fontFamily: "'Jost', sans-serif" }}
                >
                  New Collection
                </span>
              </div>
            </div>
          </div>

          {/* ── MOBILE VERTICAL LUXURY CARD (< md) ── */}
          <div className="flex flex-col md:hidden">
            {/* Top Unobstructed Product Showcase */}
            <div className="relative w-full aspect-[16/10] overflow-hidden bg-[#12100E]">
              <Image
                src="/accessories_hero_v3.webp"
                alt="Winsor full-grain leather belts and wallets collection"
                fill
                loading="lazy"
                sizes="100vw"
                className="object-cover object-center"
              />
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(13, 11, 9, 0.12) 0%, rgba(13, 11, 9, 0.05) 55%, #0D0B09 100%)',
                }}
                aria-hidden="true"
              />
              <div className="pointer-events-none absolute top-3 right-3 rounded-full border border-white/20 bg-black/50 px-3 py-1 backdrop-blur-md">
                <span
                  className="text-[8.5px] font-semibold uppercase tracking-[0.2em] text-[#F3DC9B]"
                  style={{ fontFamily: "'Jost', sans-serif" }}
                >
                  New Collection
                </span>
              </div>
            </div>

            {/* Bottom Centered Copy & Full-Width CTA */}
            <div className="flex flex-col items-center px-6 pt-3 pb-7 text-center">
              <Image
                src="/white.webp"
                alt="Winsor"
                width={112}
                height={36}
                loading="lazy"
                className="mb-3 h-6 w-auto object-contain opacity-95"
              />

              <h2
                className="m-0 uppercase leading-[1.08] tracking-[0.06em] font-medium text-[28px]"
                style={{
                  fontFamily: "'Cormorant Garamond', Georgia, serif",
                  background: 'linear-gradient(135deg, #F3DC9B 0%, #DFB15B 52%, #B98C34 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                }}
              >
                Belts &amp; Wallets
              </h2>

              <p
                className="mt-2 mb-5 max-w-[300px] text-[13px] font-light leading-relaxed text-white/80"
                style={{ fontFamily: "'Jost', sans-serif" }}
              >
                Complete Your Style with Winsor Accessories
              </p>

              <span
                className="inline-flex w-full max-w-[260px] items-center justify-center gap-2 rounded-md px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-white"
                style={{
                  fontFamily: "'Jost', sans-serif",
                  background: 'linear-gradient(135deg, #B58E41 0%, #8B6914 100%)',
                  boxShadow: '0 8px 22px rgba(139, 105, 20, 0.32)',
                }}
              >
                <span>Shop Accessories</span>
                <span aria-hidden="true">→</span>
              </span>
            </div>
          </div>
        </Link>
      </div>
    </section>
  );
}
