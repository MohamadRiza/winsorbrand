'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';

interface GenderSectionProps {
  gender: string;
  href?: string;
  title: string;
  subtitle?: string;
  description?: string;
  image: string;
  video?: string;
  isMobile: boolean;
  buttonText: string;
  buttonType?: 'outline' | 'link';
  objectPosition?: string;
  sizes?: string;
  priority?: boolean;
  quality?: number;
  useWrapperScale?: boolean;
}

function GenderSection({
  gender,
  href,
  title,
  subtitle,
  description,
  image,
  video,
  isMobile,
  buttonText,
  buttonType = 'outline',
  objectPosition = 'center',
  sizes,
  priority = false,
  quality = 90,
  useWrapperScale = true
}: GenderSectionProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [isVideoLoaded, setIsVideoLoaded] = useState(false);
  const [shouldPlayVideo, setShouldPlayVideo] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const sectionRef = useRef<HTMLAnchorElement>(null);
  const hoverTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    setShouldPlayVideo(false);
    setIsHovered(false);
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
  }, [isMobile]);

  useEffect(() => {
    if (isMobile && sectionRef.current) {
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) {
            hoverTimerRef.current = setTimeout(() => {
              setShouldPlayVideo(true);
            }, 5000);
          } else {
            if (hoverTimerRef.current) {
              clearTimeout(hoverTimerRef.current);
            }
            setShouldPlayVideo(false);
          }
        },
        { threshold: 0.5 }
      );

      observer.observe(sectionRef.current);

      return () => {
        observer.disconnect();
        if (hoverTimerRef.current) {
          clearTimeout(hoverTimerRef.current);
        }
      };
    }
  }, [isMobile]);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (videoEl) {
      if (shouldPlayVideo || (isHovered && !isMobile)) {
        videoEl.play().catch(() => { });
      } else {
        videoEl.pause();
        videoEl.currentTime = 0;
      }
    }
  }, [shouldPlayVideo, isHovered, isMobile]);

  const videoActive = Boolean(video && (shouldPlayVideo || (isHovered && !isMobile)));

  const handleMouseEnter = () => {
    if (!isMobile) {
      setIsHovered(true);
    }
  };

  const handleMouseLeave = () => {
    if (!isMobile) {
      setIsHovered(false);
    }
  };

  const handleVideoLoad = () => {
    setIsVideoLoaded(true);
  };

  const targetHref = href || (gender === 'men' ? '/mens' : gender === 'women' ? '/womens' : gender === 'gifts' ? '/gifts' : `/collections/${gender}`);

  return (
    <Link
      href={targetHref}
      ref={sectionRef}
      className="gender-section group block"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        cursor: 'pointer',
        borderRadius: '10px',
        textDecoration: 'none',
        display: 'block',
      }}
    >
      {/* Zoomable Media Container Wrapper */}
      <div
        style={{
          position: 'absolute',
          top: useWrapperScale ? '-25%' : '0',
          left: useWrapperScale ? '-25%' : '0',
          width: useWrapperScale ? '150%' : '100%',
          height: useWrapperScale ? '150%' : '100%',
          transform: useWrapperScale
            ? (isHovered ? 'scale(0.73)' : 'scale(0.68)')
            : (isHovered ? 'scale(1.04)' : 'scale(1)'),
          transition: 'transform 1.2s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
        }}
      >
        {/* Loading Image */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            opacity: isVideoLoaded && (shouldPlayVideo || isHovered) ? 0 : 1,
            transition: 'opacity 0.6s ease-in-out',
          }}
        >
          <Image
            src={image}
            alt={title}
            fill
            sizes={sizes || "(max-width: 768px) 100vw, 50vw"}
            quality={quality}
            priority={priority}
            loading={priority ? 'eager' : 'lazy'}
            style={{ objectFit: 'cover', objectPosition }}
          />
        </div>

        {/* Video — attached only when active to avoid initial mobile download */}
        {video && (
          <video
            ref={videoRef}
            src={videoActive ? video : undefined}
            muted
            loop
            playsInline
            preload="none"
            title={`${title} Showcase Video`}
            onLoadedData={handleVideoLoad}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: objectPosition,
              opacity: isVideoLoaded && videoActive ? 1 : 0,
              transition: 'opacity 0.6s ease-in-out',
            }}
          />
        )}
      </div>

      {/* Left-to-Right Shading Gradient for enhanced text readability */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: isMobile
            ? 'linear-gradient(to right, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.45) 50%, rgba(0,0,0,0.1) 100%)'
            : 'linear-gradient(to right, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.3) 45%, transparent 90%)',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />

      {/* Content */}
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: isMobile ? '6%' : '8%',
          transform: 'translateY(-50%)',
          textAlign: 'left',
          width: '88%',
          maxWidth: buttonType === 'link' ? (isMobile ? '190px' : '500px') : (isMobile ? '160px' : '420px'),
          zIndex: 2,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
        }}
      >
        {subtitle && (
          <span
            style={{
              fontFamily: "'Jost', sans-serif",
              fontSize: isMobile ? '7.5px' : '10px',
              fontWeight: 600,
              color: '#dfb15b',
              textTransform: 'uppercase',
              letterSpacing: '0.22em',
              marginBottom: isMobile ? '4px' : '10px',
              display: 'block',
            }}
          >
            {subtitle}
          </span>
        )}

        <h2
          style={{
            fontFamily: "'Cormorant Garamond', serif",
            fontSize: buttonType === 'link'
              ? (isMobile ? 'clamp(18px, 4vw, 24px)' : 'clamp(28px, 4.5vw, 42px)')
              : (isMobile ? 'clamp(12px, 3.2vw, 15px)' : 'clamp(20px, 3vw, 28px)'),
            fontWeight: 300,
            color: '#ffffff',
            marginBottom: buttonType === 'link' ? '4px' : (isMobile ? '10px' : '22px'),
            letterSpacing: '0.04em',
            lineHeight: 1.25,
          }}
        >
          {title}
        </h2>

        {description && (
          <p
            style={{
              fontFamily: "'Jost', sans-serif",
              fontSize: isMobile ? '9.5px' : '13px',
              fontWeight: 300,
              color: 'rgba(255, 255, 255, 0.75)',
              letterSpacing: '0.04em',
              marginBottom: isMobile ? '12px' : '22px',
              lineHeight: 1.4,
            }}
          >
            {description}
          </p>
        )}

        <div style={{ marginTop: '2px' }}>
          <span
            style={{
              fontFamily: "'Jost', sans-serif",
              fontSize: isMobile ? '8px' : '10.5px',
              fontWeight: 600,
              color: '#ffffff',
              textTransform: 'uppercase',
              letterSpacing: '0.18em',
              border: `1px solid ${isHovered ? '#9C7A3C' : '#8B6914'}`,
              borderRadius: '4px',
              padding: isMobile ? '6px 14px' : '11px 24px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
              background: isHovered
                ? 'linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%)'
                : 'rgba(20, 20, 20, 0.42)',
              backdropFilter: 'blur(4px)',
              boxShadow: isHovered
                ? '0 6px 20px rgba(139, 105, 20, 0.4)'
                : '0 2px 8px rgba(0, 0, 0, 0.25)',
              transform: isHovered ? 'translateY(-2px)' : 'translateY(0)',
            }}
          >
            {buttonText}
          </span>
        </div>
      </div>
    </Link>
  );
}

export default function GenderCollectionSection() {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth <= 768);
    };

    checkMobile();
    window.addEventListener('resize', checkMobile);

    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const menData = {
    image: '/winsor_man.webp',
    video: '/Winsor_men_vid.webm',
    title: "Engineered for those who never settle.",
  };

  const womenData = {
    image: '/winsor_girl_G.webp',
    video: '/Winsor_gir_vid.webm',
    title: "Timeless beauty that complements every you.",
  };

  const giftData = {
    image: '/graduation_gift_hd.webp',
    title: "The Perfect Gift",
  };

  return (
    <section
      className="wbg-section"
      style={{
        width: '100%',
        background: '#ffffff',
      }}
    >
      <style>{`
        .wbg-outer {
          display: flex;
          flex-direction: column;
          width: 100%;
          gap: 24px;
          padding: 40px 40px;
          box-sizing: border-box;
        }
        .wbg-top-row {
          display: flex;
          flex-direction: row;
          gap: 24px;
          width: 100%;
          height: 62vh;
          min-height: 460px;
          position: sticky;
          top: 90px;
          z-index: 1;
        }
        .wbg-gift-row {
          width: 100%;
          height: 38vh;
          min-height: 280px;
          position: relative;
          z-index: 2;
          background: #ffffff;
          border-radius: 10px;
          box-shadow: 0 -16px 36px rgba(20,20,20,0.06), 0 8px 24px rgba(0,0,0,0.03);
        }
        @media (max-width: 768px) {
          .wbg-outer {
            gap: 12px;
            padding: 12px;
          }
          .wbg-top-row {
            gap: 12px;
            height: 28vh;
            min-height: 180px;
            top: 76px;
          }
          .wbg-gift-row {
            height: 26vh;
            min-height: 180px;
          }
        }
      `}</style>
      <div className="wbg-outer">
        {/* Top Row: Men & Women side-by-side on both mobile and desktop */}
        <div className="wbg-top-row">
          {/* Men's Card */}
          <div
            style={{
              flex: '1',
              height: '100%',
            }}
          >
            <GenderSection
              gender="men"
              href="/mens"
              subtitle="BUILT FOR ADVENTURE"
              title={menData.title}
              image={menData.image}
              video={menData.video}
              buttonText="Explore Mens →"
              buttonType="outline"
              objectPosition="center 15%"
              sizes="(max-width: 768px) 50vw, 50vw"
              quality={80}
              isMobile={isMobile}
            />
          </div>

          {/* Women's Card */}
          <div
            style={{
              flex: '1',
              height: '100%',
            }}
          >
            <GenderSection
              gender="women"
              href="/womens"
              subtitle="DESIGNED FOR GRACE"
              title={womenData.title}
              image={womenData.image}
              video={womenData.video}
              buttonText="Explore Womens →"
              buttonType="outline"
              objectPosition="center 18%"
              sizes="(max-width: 768px) 50vw, 50vw"
              quality={80}
              isMobile={isMobile}
            />
          </div>
        </div>

        {/* Bottom Row: Full-width Gift Card */}
        <div className="wbg-gift-row">
          <GenderSection
            gender="gifts"
            href="/gifts"
            title={giftData.title}
            description="Give more than time. Give a memory."
            image={giftData.image}
            buttonText="Explore Gift Sets →"
            buttonType="outline"
            objectPosition={isMobile ? 'center 26%' : 'center 32%'}
            sizes="(max-width: 768px) 100vw, 100vw"
            quality={80}
            priority={false}
            useWrapperScale={false}
            isMobile={isMobile}
          />
        </div>
      </div>
    </section>
  );
}