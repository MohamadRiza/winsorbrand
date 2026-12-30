'use client';

import { useState, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import Image from 'next/image';
import toast from 'react-hot-toast';
import {
  getMsUntilNextSnowfallTransition,
  isDecemberSnowfallActive,
} from '@/lib/seasonalEffects';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  isAudioPlaying?: boolean;
}

function FormattedMessageText({ content }: { content: string }) {
  const lines = content.split('\n');

  return (
    <div className="ai-formatted-text">
      {lines.map((line, lineIdx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={lineIdx} style={{ height: '6px' }} />;
        }

        const isBullet = trimmed.startsWith('* ') || trimmed.startsWith('- ') || trimmed.startsWith('• ');
        const cleanLine = isBullet ? trimmed.replace(/^[\*\-•]\s+/, '') : trimmed;

        // Split by bold (**...**) or markdown links ([label](url))
        const parts = cleanLine.split(/(\*\*.*?\*\*|\[[^\]]+\]\((?:https?:\/\/[^\s)]+|\/[a-zA-Z0-9/_?=&%-]+)\))/g);

        const renderedLine = parts.map((part, pIdx) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            const boldText = part.slice(2, -2);
            return <strong key={pIdx} style={{ color: '#1a1209', fontWeight: 600 }}>{boldText}</strong>;
          }

          const mdLinkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[a-zA-Z0-9/_?=&%-]+)\)$/);
          if (mdLinkMatch) {
            const [, label, href] = mdLinkMatch;
            const isExternal = href.startsWith('http://') || href.startsWith('https://');
            return (
              <a
                key={pIdx}
                href={href}
                {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                className="ai-chat-link"
              >
                {label}
              </a>
            );
          }

          // Split by storefront paths (including query strings), external URLs, emails, and phone numbers
          const tokenRegex = /('(?:\/(?:accessories|collections|mens|womens|sports|limited-edition|new-arrivals|gifts|cart|retailers|orders|warranty|return|our-story|contact|privacy|terms|cookies|profile)(?:\/[a-zA-Z0-9\-_]+)*(?:\?[a-zA-Z0-9_=&%-]+)?)'|\/(?:accessories|collections|mens|womens|sports|limited-edition|new-arrivals|gifts|cart|retailers|orders|warranty|return|our-story|contact|privacy|terms|cookies|profile)(?:\/[a-zA-Z0-9\-_]+)*(?:\?[a-zA-Z0-9_=&%-]+)?|https?:\/\/[^\s\)\<\>]+|support@winsorbrand\.com|winsorwatches@gmail\.com|\+94\s*\d{2}\s*\d{3}\s*\d{4}|\b(?:077|076|011|081)\s*\d{3}\s*\d{4}\b)/g;
          const subTokens = part.split(tokenRegex);

          return (
            <span key={pIdx}>
              {subTokens.map((token, tIdx) => {
                if (!token) return null;
                const cleanToken = token.replace(/^'|'$/g, '');
                if (cleanToken.startsWith('http://') || cleanToken.startsWith('https://')) {
                  const trimmedUrl = cleanToken.replace(/[.,;!?]+$/, '');
                  const trailingPunct = cleanToken.slice(trimmedUrl.length);
                  return (
                    <span key={tIdx}>
                      <a
                        href={trimmedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ai-chat-link"
                      >
                        {trimmedUrl}
                      </a>
                      {trailingPunct}
                    </span>
                  );
                }
                if (cleanToken.startsWith('/')) {
                  return (
                    <a
                      key={tIdx}
                      href={cleanToken}
                      className="ai-chat-link"
                    >
                      {token}
                    </a>
                  );
                }
                if (cleanToken.includes('@')) {
                  return (
                    <a
                      key={tIdx}
                      href={`mailto:${cleanToken}`}
                      className="ai-chat-link"
                    >
                      {token}
                    </a>
                  );
                }
                if (cleanToken.startsWith('+94') || cleanToken.startsWith('077') || cleanToken.startsWith('076') || cleanToken.startsWith('011') || cleanToken.startsWith('081')) {
                  const telDigits = cleanToken.replace(/\s+/g, '');
                  return (
                    <a
                      key={tIdx}
                      href={`tel:${telDigits}`}
                      className="ai-chat-link"
                    >
                      {token}
                    </a>
                  );
                }
                return token;
              })}
            </span>
          );
        });

        if (isBullet) {
          return (
            <div key={lineIdx} style={{ display: 'flex', gap: '6px', alignItems: 'flex-start', margin: '2px 0' }}>
              <span style={{ color: '#8b6914', fontSize: '12px', lineHeight: 1.5, flexShrink: 0 }}>•</span>
              <div style={{ flex: 1, minWidth: 0 }}>{renderedLine}</div>
            </div>
          );
        }

        return (
          <div key={lineIdx} style={{ margin: '1.5px 0' }}>
            {renderedLine}
          </div>
        );
      })}
    </div>
  );
}

export default function AIAssistant() {
  const pathname = usePathname() || '';
  const hasMobileStickyBar =
    /^\/(collections|accessories)\/[^/]+$/.test(pathname) || pathname === '/cart';
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      content: "Hello! Welcome to WINSOR. I'm WINSI, your WINSOR Watch & Accessories Assistant.\n\nHow can I help you today?\n• Find a watch\n• Explore belts, wallets & accessories\n• Check delivery\n• Warranty information\n• Returns & exchanges\n• Find a store\n• Wholesale enquiries"
    }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [currentUtterance, setCurrentUtterance] = useState<SpeechSynthesisUtterance | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isDecemberFestive, setIsDecemberFestive] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Sync Santa hat visibility with exact December snowfall schedule (Dec 1 12:01 AM -> Dec 31 11:59:59 PM)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const syncSeasonal = () => {
      const now = new Date();
      setIsDecemberFestive(isDecemberSnowfallActive(now));
      timer = setTimeout(syncSeasonal, getMsUntilNextSnowfallTransition(now));
    };
    syncSeasonal();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Auto-scroll to bottom of messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  // Close drop-up speed dial when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        isMenuOpen &&
        menuRef.current &&
        !menuRef.current.contains(event.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(event.target as Node)
      ) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isMenuOpen]);

  // Auto-focus input when chat window opens
  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  // Pre-fetch SpeechSynthesis voices on mount
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
    }
  }, []);

  // Initialize Speech Recognition
  useEffect(() => {
    const SpeechRecognitionClass = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognitionClass) {
      const rec = new SpeechRecognitionClass();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-US';

      rec.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setInput(transcript);
        toast.success('Speech recognized');
        setTimeout(() => inputRef.current?.focus(), 50);
      };

      rec.onerror = (event: any) => {
        if (event.error === 'no-speech' || event.error === 'aborted') {
          setIsListening(false);
          return;
        }

        console.error('Speech recognition error:', event.error, event);
        setIsListening(false);
        
        if (event.error === 'not-allowed') {
          toast.error('Microphone access denied. Please check browser permissions.');
          return;
        }
        toast.error('Voice input failed. Please try again.');
      };

      rec.onend = () => {
        setIsListening(false);
        setTimeout(() => inputRef.current?.focus(), 50);
      };

      recognitionRef.current = rec;
    }
  }, []);

  // Helper to select ultra-natural female/lady voice for Winsi AI (Gemini quality)
  const selectLadyVoice = (voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null => {
    if (!voices || voices.length === 0) return null;
    const enVoices = voices.filter(v => v.lang.startsWith('en'));
    const candidatePool = enVoices.length > 0 ? enVoices : voices;

    // Top priority natural/neural female voices across Chrome, Edge, Safari, iOS, Android, Windows
    const femalePriorityKeywords = [
      'google us english',
      'google uk english female',
      'google assistant',
      'microsoft aria online (natural)',
      'microsoft jenny online (natural)',
      'microsoft sonia online (natural)',
      'microsoft emma online (natural)',
      'microsoft zira',
      'samantha',
      'karen',
      'victoria',
      'fiona',
      'aria',
      'jenny',
      'zira',
      'female'
    ];

    // 1. Priority match for Natural / Neural / Google voices
    for (const kw of femalePriorityKeywords) {
      const found = candidatePool.find(v => {
        const name = v.name.toLowerCase();
        return name.includes(kw);
      });
      if (found) return found;
    }

    // 2. Fallback to any voice with 'female' in name
    const fallbackFemale = candidatePool.find(v => v.name.toLowerCase().includes('female'));
    if (fallbackFemale) return fallbackFemale;

    return candidatePool[0] || null;
  };

  // Clean Markdown formatting for clear natural voice reading
  const cleanTextForSpeech = (text: string): string => {
    return text
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/\*(.*?)\*/g, '$1')
      .replace(/#(.*?)\n/g, '$1 ')
      .replace(/\[(.*?)\]\(.*?\)/g, '$1')
      .replace(/[`~]/g, '')
      .trim();
  };

  // Handle Speech Output (Text-To-Speech)
  const speakText = (rawText: string, messageIndex: number) => {
    if (!('speechSynthesis' in window)) {
      toast.error('Speech synthesis is not supported on this browser');
      return;
    }

    // Stop currently playing voice
    if (currentUtterance) {
      window.speechSynthesis.cancel();
      setMessages(prev => prev.map((msg, i) => i === messageIndex ? { ...msg, isAudioPlaying: false } : msg));
      setCurrentUtterance(null);
      return;
    }

    const cleanSpeechText = cleanTextForSpeech(rawText);

    // Create new speech utterance
    const utterance = new SpeechSynthesisUtterance(cleanSpeechText);
    
    // Select high-quality Female / Lady Voice for Winsi AI
    const voices = window.speechSynthesis.getVoices();
    const ladyVoice = selectLadyVoice(voices);
    if (ladyVoice) {
      utterance.voice = ladyVoice;
    }
    
    utterance.rate = 0.97; // Natural, unhurried speaking pace
    utterance.pitch = 1.06; // Smooth, warm natural female frequency

    utterance.onend = () => {
      setMessages(prev => prev.map((msg, i) => i === messageIndex ? { ...msg, isAudioPlaying: false } : msg));
      setCurrentUtterance(null);
    };

    utterance.onerror = () => {
      setMessages(prev => prev.map((msg, i) => i === messageIndex ? { ...msg, isAudioPlaying: false } : msg));
      setCurrentUtterance(null);
    };

    // Update message state to show audio is playing
    setMessages(prev => prev.map((msg, idx) => idx === messageIndex ? { ...msg, isAudioPlaying: true } : msg));
    setCurrentUtterance(utterance);
    
    window.speechSynthesis.speak(utterance);
  };

  // Toggle Voice Input Listening
  const toggleListening = () => {
    if (!recognitionRef.current) {
      toast.error('Speech recognition is not supported on this browser');
      return;
    }

    if (isListening) {
      recognitionRef.current.stop();
    } else {
      setIsListening(true);
      recognitionRef.current.start();
    }
  };

  // Send User Message (from input form or quick chips)
  const sendUserMessage = async (text: string) => {
    if (!text.trim() || loading) return;

    const userMessage = text.trim();
    setInput('');
    const newMessages = [...messages, { role: 'user', content: userMessage } as Message];
    setMessages(newMessages);
    setLoading(true);

    // Keep focus on input immediately
    setTimeout(() => inputRef.current?.focus(), 10);

    try {
      const search = typeof window !== 'undefined' ? window.location.search : '';
      const currentPath = `${pathname}${search}`;
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ messages: newMessages, currentPath }),
      });

      const data = await res.json();
      if (data.success && data.text) {
        const aiMessage = data.text;
        const finalMessages = [...newMessages, { role: 'assistant', content: aiMessage } as Message];
        setMessages(finalMessages);

        // Auto-speak response if Voice Mode is active
        if (voiceEnabled) {
          speakText(aiMessage, finalMessages.length - 1);
        }
      } else {
        throw new Error(data.error || 'Failed to generate response');
      }
    } catch (err: any) {
      console.error(err);
      setMessages(prev => [
        ...prev,
        { role: 'assistant', content: 'Apologies, I encountered a connection issue. Please try again in a moment.' }
      ]);
    } finally {
      setLoading(false);
      // Re-focus text input so user can type next message without clicking!
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  // Submit Text Chat
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendUserMessage(input);
  };

  return (
    <>
      <style>{`
        /* ── WIDGET FLOATING TRIGGER BUTTON ── */
        .ai-widget-trigger {
          position: fixed;
          right: 28px;
          bottom: 28px;
          width: 56px;
          height: 56px;
          border-radius: 50%;
          background: linear-gradient(135deg, #8b6914 0%, #1a1209 100%);
          border: 2px solid #8b6914;
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.28);
          display: flex;
          align-items: center;
          justify-content: center;
          color: #fff;
          cursor: pointer;
          z-index: 9990;
          transition: all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);
        }
        .ai-widget-trigger:hover {
          transform: scale(1.08) translateY(-3px);
          box-shadow: 0 12px 35px rgba(139, 105, 20, 0.4);
        }
        .ai-widget-trigger svg {
          transition: transform 0.4s ease;
        }
        .ai-widget-trigger.open svg {
          transform: rotate(90deg) scale(0.9);
        }

        /* ── DECEMBER SANTA HAT OVERLAY (SYNCHRONIZED WITH SNOWFALL WINDOW) ── */
        .ai-santa-hat {
          position: absolute;
          top: -44%;
          left: -23%;
          width: 126%;
          max-width: none !important;
          height: auto;
          pointer-events: none;
          user-select: none;
          -webkit-user-drag: none;
          z-index: 4;
          transform: rotate(-2deg);
          transform-origin: 60% 65%;
          filter: drop-shadow(0 3px 5px rgba(0, 0, 0, 0.36));
          transition: transform 0.35s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.3s ease;
        }
        .ai-widget-trigger:hover .ai-santa-hat {
          transform: rotate(-6deg) translateY(-1px) scale(1.03);
        }
        .ai-widget-trigger.menu-active .ai-santa-hat {
          transform: rotate(-1deg) scale(0.96);
        }

        /* ── LUXURY PING RADAR ANIMATION ── */
        .ai-trigger-ping {
          position: absolute;
          inset: -3px;
          border-radius: 50%;
          border: 2px solid #8B6914;
          pointer-events: none;
          animation: wn-radar-ping 2.6s cubic-bezier(0.16, 0.8, 0.36, 1) infinite;
          opacity: 0;
          z-index: -1;
        }
        .ai-trigger-ping-subtle {
          position: absolute;
          inset: -3px;
          border-radius: 50%;
          border: 1.5px solid rgba(201, 161, 74, 0.6);
          pointer-events: none;
          animation: wn-radar-ping 2.6s cubic-bezier(0.16, 0.8, 0.36, 1) infinite;
          animation-delay: 0.9s;
          opacity: 0;
          z-index: -1;
        }

        @keyframes wn-radar-ping {
          0% {
            transform: scale(0.98);
            opacity: 0.8;
          }
          60% {
            opacity: 0.35;
          }
          100% {
            transform: scale(1.6);
            opacity: 0;
          }
        }

        /* ── CHAT PANEL WINDOW ── */
        .ai-chat-window {
          position: fixed;
          right: 20px;
          bottom: 20px;
          width: 350px;
          max-width: calc(100vw - 32px);
          height: min(490px, 72vh);
          background: rgba(250, 247, 240, 0.98);
          border: 1px solid rgba(139, 105, 20, 0.2);
          border-radius: 18px;
          box-shadow: 0 16px 48px rgba(26, 18, 9, 0.18);
          backdrop-filter: blur(20px);
          -webkit-backdrop-filter: blur(20px);
          display: flex;
          flex-direction: column;
          overflow: hidden;
          z-index: 9995;
          opacity: 0;
          transform: scale(0.95) translateY(20px);
          pointer-events: none;
          transition: all 0.4s cubic-bezier(0.25, 1, 0.5, 1);
        }
        .ai-chat-window.open {
          opacity: 1;
          transform: scale(1) translateY(0);
          pointer-events: auto;
        }

        /* ── DROP-UP SPEED DIAL CONCIERGE MENU ── */
        .wn-concierge-dropup {
          position: fixed;
          right: 28px;
          bottom: 96px;
          width: 260px;
          background: rgba(250, 247, 240, 0.98);
          border: 1px solid rgba(139, 105, 20, 0.25);
          border-radius: 18px;
          box-shadow: 0 20px 48px rgba(26, 18, 9, 0.22), 0 4px 14px rgba(139, 105, 20, 0.08);
          backdrop-filter: blur(20px);
          -webkit-backdrop-filter: blur(20px);
          padding: 8px;
          display: flex;
          flex-direction: column;
          gap: 6px;
          z-index: 9991;
          opacity: 0;
          transform: translateY(14px) scale(0.94);
          pointer-events: none;
          transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .wn-concierge-dropup.open {
          opacity: 1;
          transform: translateY(0) scale(1);
          pointer-events: auto;
        }

        .wn-concierge-item {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 12px;
          border-radius: 12px;
          text-decoration: none;
          background: transparent;
          border: 1px solid transparent;
          cursor: pointer;
          width: 100%;
          box-sizing: border-box;
          transition: all 0.2s ease;
          text-align: left;
        }
        .wn-concierge-item:hover {
          background: rgba(26, 18, 9, 0.04);
          border-color: rgba(139, 105, 20, 0.15);
          transform: translateX(-2px);
        }
        .wn-concierge-item.whatsapp-item:hover {
          background: rgba(37, 211, 102, 0.08);
          border-color: rgba(37, 211, 102, 0.3);
        }
        .wn-concierge-item.ai-item:hover {
          background: rgba(139, 105, 20, 0.08);
          border-color: rgba(139, 105, 20, 0.3);
        }

        .ai-widget-trigger.menu-active {
          background: #1a1209;
          border-color: #8b6914;
        }

        /* ── HIDE AI WIDGET BEHIND MOBILE SIDEBAR DRAWER WHEN OPEN ── */
        body.wn-mobile-menu-open .ai-widget-trigger,
        body.wn-mobile-menu-open .ai-chat-window,
        body.wn-mobile-menu-open .wn-concierge-dropup {
          z-index: 100 !important;
          opacity: 0 !important;
          pointer-events: none !important;
          transform: translateY(20px) scale(0.9) !important;
          transition: opacity 0.3s ease, transform 0.3s ease, z-index 0.3s ease !important;
        }

        .ai-widget-trigger.open {
          opacity: 0;
          pointer-events: none;
          transform: scale(0.8) translateY(15px);
        }

        /* ── HEADER ── */
        .ai-chat-header {
          background: #1a1209;
          color: #fff;
          padding: 14px 18px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-bottom: 1px solid rgba(139,105,20,0.25);
        }

        .ai-voice-toggle-btn {
          background: transparent;
          border: 1px solid rgba(255,255,255,0.15);
          border-radius: 6px;
          color: rgba(255,255,255,0.7);
          padding: 4px 8px;
          font-size: 9.5px;
          letter-spacing: 0.05em;
          text-transform: uppercase;
          cursor: pointer;
          transition: all 0.2s;
          display: flex;
          align-items: center;
          gap: 4px;
        }
        .ai-voice-toggle-btn.active {
          background: rgba(139,105,20,0.2);
          border-color: #8b6914;
          color: #c9a14a;
        }

        .ai-chat-close-btn {
          background: transparent;
          border: none;
          color: rgba(255, 255, 255, 0.6);
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 6px;
          border-radius: 50%;
          transition: all 0.2s;
        }
        .ai-chat-close-btn:hover {
          background: rgba(255, 255, 255, 0.15);
          color: #fff;
        }

        /* ── MESSAGE CONTAINER ── */
        .ai-chat-messages {
          flex: 1;
          overflow-y: auto;
          padding: 20px;
          display: flex;
          flex-direction: column;
          gap: 16px;
          scrollbar-width: thin;
        }
        .ai-msg-bubble {
          max-width: 82%;
          padding: 12px 16px;
          font-family: 'Jost', sans-serif;
          font-size: 13px;
          line-height: 1.5;
          border-radius: 14px;
          position: relative;
          overflow-wrap: anywhere;
          word-break: break-word;
        }
        .ai-msg-bubble.user {
          align-self: flex-end;
          background: #1a1209;
          color: #fff;
          border-bottom-right-radius: 2px;
        }
        .ai-msg-bubble.assistant {
          align-self: flex-start;
          background: #fff;
          color: #1a1209;
          border: 1px solid rgba(26,18,9,0.08);
          border-bottom-left-radius: 2px;
          box-shadow: 0 4px 14px rgba(26,18,9,0.04);
        }

        .ai-formatted-text {
          display: flex;
          flex-direction: column;
          gap: 3px;
          font-size: 13px;
          line-height: 1.55;
        }
        .ai-chat-link {
          color: #8b6914;
          text-decoration: underline;
          text-underline-offset: 2px;
          font-weight: 600;
          transition: color 0.2s;
          overflow-wrap: anywhere;
          word-break: break-word;
        }
        .ai-chat-link:hover {
          color: #b88e3c;
        }

        /* ── SUGGESTION QUICK CHIPS ── */
        .ai-quick-chips-container {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-top: -6px;
          margin-bottom: 4px;
          padding-left: 36px;
        }
        .ai-quick-chip {
          background: #ffffff;
          border: 1px solid rgba(139, 105, 20, 0.28);
          color: #1a1209;
          font-family: 'Jost', sans-serif;
          font-size: 11.5px;
          font-weight: 500;
          padding: 5px 12px;
          border-radius: 16px;
          cursor: pointer;
          transition: all 0.2s ease;
          box-shadow: 0 2px 6px rgba(26, 18, 9, 0.03);
          text-align: left;
        }
        .ai-quick-chip:hover {
          border-color: #8b6914;
          background: #faf7f0;
          color: #8b6914;
          transform: translateY(-1px);
          box-shadow: 0 4px 10px rgba(139, 105, 20, 0.12);
        }

        /* Speak Audio controls */
        .ai-msg-speak-btn {
          position: absolute;
          right: -24px;
          bottom: 2px;
          background: transparent;
          border: none;
          color: rgba(26,18,9,0.35);
          cursor: pointer;
          display: flex;
          align-items: center;
          padding: 4px;
          transition: color 0.2s;
        }
        .ai-msg-speak-btn:hover {
          color: #8b6914;
        }
        .ai-msg-speak-btn.playing {
          color: #8b6914;
          animation: audio-pulse 1.2s infinite ease-in-out;
        }
        @keyframes audio-pulse {
          0%, 100% { opacity: 0.6; transform: scale(0.95); }
          50% { opacity: 1; transform: scale(1.1); }
        }

        /* ── TYPING INDICATOR ── */
        .ai-typing-loader {
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 4px 8px;
        }
        .ai-typing-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: rgba(26,18,9,0.4);
          animation: typing-dot 1.2s infinite ease-in-out;
        }
        .ai-typing-dot:nth-child(2) { animation-delay: 0.2s; }
        .ai-typing-dot:nth-child(3) { animation-delay: 0.4s; }
        @keyframes typing-dot {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-4px); }
        }

        /* ── FORM INPUT ── */
        .ai-chat-input-form {
          border-top: 1px solid rgba(26, 18, 9, 0.08);
          padding: 14px;
          background: #fff;
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .ai-chat-input {
          flex: 1;
          height: 40px;
          border: 1px solid rgba(26, 18, 9, 0.12);
          border-radius: 10px;
          padding: 0 14px;
          font-family: 'Jost', sans-serif;
          font-size: 13px;
          color: #1a1209;
          outline: none;
          background: #faf7f0;
          transition: border-color 0.2s;
        }
        .ai-chat-input:focus {
          border-color: #8b6914;
          background: #fff;
        }
        .ai-mic-btn {
          width: 36px;
          height: 36px;
          border-radius: 50%;
          border: 1px solid rgba(26, 18, 9, 0.1);
          background: transparent;
          color: rgba(26, 18, 9, 0.6);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.2s;
        }
        .ai-mic-btn:hover {
          color: #8b6914;
          border-color: #8b6914;
          background: rgba(139,105,20,0.05);
        }
        .ai-mic-btn.listening {
          background: #ffebeb;
          border-color: #ff3b30;
          color: #ff3b30;
          animation: mic-pulse 1.4s infinite ease-in-out;
        }
        @keyframes mic-pulse {
          0% { box-shadow: 0 0 0 0 rgba(255, 59, 48, 0.25); }
          70% { box-shadow: 0 0 0 10px rgba(255, 59, 48, 0); }
          100% { box-shadow: 0 0 0 0 rgba(255, 59, 48, 0); }
        }

        .ai-send-btn {
          width: 36px;
          height: 36px;
          border-radius: 50%;
          border: none;
          background: #1a1209;
          color: #fff;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.2s;
        }
        .ai-send-btn:hover:not(:disabled) {
          background: #8b6914;
        }
        .ai-send-btn:disabled {
          background: rgba(26,18,9,0.15);
          color: rgba(26,18,9,0.3);
          cursor: not-allowed;
        }

        /* ── RESPONSIVE MOBILE WINDOW ── */
        @media (max-width: 580px) {
          .ai-chat-window {
            right: 0;
            left: 0;
            bottom: 0;
            width: 100vw;
            max-width: 100vw;
            height: 75dvh;
            max-height: 85dvh;
            border-radius: 22px 22px 0 0;
            border: 1px solid rgba(139, 105, 20, 0.22);
            border-bottom: none;
            box-shadow: 0 -12px 40px rgba(26, 18, 9, 0.16);
            transform: translateY(100%);
            transition: transform 0.4s cubic-bezier(0.25, 1, 0.5, 1);
            padding-bottom: env(safe-area-inset-bottom, 0px);
          }
          .ai-chat-window.open {
            transform: translateY(0);
          }
          .ai-widget-trigger {
            right: 20px;
            bottom: max(16px, env(safe-area-inset-bottom));
            width: 48px;
            height: 48px;
          }
          .wn-concierge-dropup {
            right: 20px;
            bottom: 86px;
            width: 250px;
          }
        }
        @media (max-width: 1024px) {
          .ai-widget-trigger.ai-pdp-sticky-offset {
            right: 14px;
            bottom: calc(92px + env(safe-area-inset-bottom, 0px));
            width: 48px;
            height: 48px;
          }
          .wn-concierge-dropup.ai-pdp-sticky-offset {
            right: 14px;
            bottom: calc(150px + env(safe-area-inset-bottom, 0px));
            width: 250px;
          }
        }
      `}</style>

      {/* DROP-UP CONCIERGE SPEED DIAL (WHATSAPP / AI) */}
      <div 
        ref={menuRef}
        className={`wn-concierge-dropup ${isMenuOpen && !isOpen ? 'open' : ''} ${hasMobileStickyBar ? 'ai-pdp-sticky-offset' : ''}`}
        role="dialog"
        aria-label="Winsor Concierge Options"
        aria-hidden={!isMenuOpen || isOpen}
        inert={!isMenuOpen || isOpen}
      >
        <div style={{
          padding: '6px 8px 6px',
          borderBottom: '1px solid rgba(139, 105, 20, 0.12)',
          marginBottom: '2px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}>
          <span style={{
            fontFamily: "'Jost', sans-serif",
            fontSize: '9.5px',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.14em',
            color: '#8B6914',
          }}>
            Winsor Concierge
          </span>
          <span style={{
            width: '6px',
            height: '6px',
            borderRadius: '50%',
            background: '#10b981',
            display: 'inline-block',
          }} />
        </div>

        {/* Option 1: WhatsApp Support */}
        <a
          href="https://wa.me/94770716212?text=Hello%20Winsor%20Brand%2C%20I%20would%20like%20to%20inquire%20about%20your%20luxury%20watches%20and%20accessories."
          target="_blank"
          rel="noopener noreferrer"
          className="wn-concierge-item whatsapp-item"
          onClick={() => setIsMenuOpen(false)}
        >
          <div style={{
            width: '38px',
            height: '38px',
            borderRadius: '50%',
            background: '#25D366',
            boxShadow: '0 4px 12px rgba(37, 211, 102, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            color: '#fff',
          }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="#ffffff">
              <path d="M17.472 14.382c-.301-.15-1.78-.877-2.056-.977-.276-.101-.477-.15-.678.15-.2.301-.778.977-.954 1.177-.176.2-.351.226-.652.075-.302-.15-1.272-.469-2.423-1.496-.897-.801-1.503-1.79-1.68-2.091-.176-.301-.019-.464.132-.614.136-.135.302-.351.452-.527.151-.176.201-.301.302-.502.1-.2.05-.376-.025-.526-.075-.15-.678-1.633-.929-2.235-.244-.587-.492-.507-.678-.517-.176-.01-.377-.01-.578-.01s-.527.075-.802.376c-.276.301-1.054 1.03-1.054 2.511s1.079 2.911 1.23 3.112c.151.201 2.124 3.243 5.145 4.547.719.311 1.281.497 1.719.636.722.23 1.378.197 1.898.12.579-.086 1.78-.727 2.031-1.43.251-.703.251-1.305.176-1.43-.076-.126-.276-.201-.577-.351zM12.04 21.75c-1.748 0-3.46-.46-4.96-1.33l-.356-.21-3.684.966.983-3.593-.23-.367A9.774 9.774 0 0 1 2.25 12.04C2.25 6.64 6.64 2.25 12.04 2.25c2.618 0 5.079 1.02 6.93 2.871a9.754 9.754 0 0 1 2.87 6.919c0 5.4-4.39 9.71-9.8 9.71zm0-17.75a7.95 7.95 0 0 0-7.95 7.95c0 1.54.44 3.03 1.28 4.32l.21.32-.57 2.08 2.13-.56.31.18c1.25.75 2.68 1.14 4.14 1.14 4.38 0 7.95-3.57 7.95-7.95 0-2.12-.83-4.12-2.33-5.62A7.904 7.904 0 0 0 12.04 4z"/>
            </svg>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{
              fontFamily: "'Jost', sans-serif",
              fontSize: '13px',
              fontWeight: 600,
              color: '#1a1209',
              lineHeight: 1.2,
            }}>
              WhatsApp
            </span>
            <span style={{
              fontFamily: "'Jost', sans-serif",
              fontSize: '11px',
              color: '#4b5563',
              marginTop: '2px',
            }}>
              Direct chat with specialist
            </span>
          </div>
        </a>

        {/* Option 2: AI Concierge */}
        <button
          type="button"
          className="wn-concierge-item ai-item"
          onClick={() => {
            setIsMenuOpen(false);
            setIsOpen(true);
          }}
        >
          <span style={{
            position: 'relative',
            width: '38px',
            height: '38px',
            borderRadius: '50%',
            border: '2px solid #8B6914',
            overflow: 'hidden',
            flexShrink: 0,
            boxShadow: '0 4px 12px rgba(139, 105, 20, 0.25)',
            display: 'inline-flex',
          }}>
            {(isMenuOpen || isOpen) && (
              <Image
                src="/winsi_dp.webp"
                alt="Winsi AI"
                fill
                sizes="38px"
                loading="lazy"
                style={{ objectFit: 'cover' }}
              />
            )}
            <span style={{
              position: 'absolute',
              bottom: '0px',
              right: '0px',
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: '#10b981',
              border: '1.5px solid #1a1209',
            }} />
          </span>
          <span style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{
              fontFamily: "'Jost', sans-serif",
              fontSize: '13px',
              fontWeight: 600,
              color: '#1a1209',
              lineHeight: 1.2,
            }}>
              Winsi AI Concierge
            </span>
            <span style={{
              fontFamily: "'Jost', sans-serif",
              fontSize: '11px',
              color: '#8B6914',
              marginTop: '2px',
            }}>
              Instant watch &amp; accessories help
            </span>
          </span>
        </button>
      </div>

      {/* FLOATING TRIGGER BUTTON (SHOWS WINSOR LOGO FIRST WITH PING ANIMATION) */}
      <button 
        ref={triggerRef}
        className={`ai-widget-trigger ${isOpen ? 'open' : ''} ${isMenuOpen ? 'menu-active' : ''} ${hasMobileStickyBar ? 'ai-pdp-sticky-offset' : ''}`}
        onClick={() => {
          if (isOpen) {
            if (currentUtterance) {
              window.speechSynthesis.cancel();
              setCurrentUtterance(null);
              setMessages(prev => prev.map(m => ({ ...m, isAudioPlaying: false })));
            }
            setIsOpen(false);
          } else {
            setIsMenuOpen(!isMenuOpen);
          }
        }}
        aria-label="Open Winsor Concierge Options"
        title={isMenuOpen ? "Close Menu" : "Winsor Concierge"}
      >
        {/* Luxury Gold Radar Ping Animation & Crisp Vector Status Dot (Zero Pixelation) */}
        {!isMenuOpen && !isOpen && (
          <>
            <span className="ai-trigger-ping" />
            <span className="ai-trigger-ping-subtle" />
            {/* Crisp Anti-Aliased Vector Online Dot (shifts cleanly to bottom-right while Santa hat is worn in December) */}
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              style={{
                position: 'absolute',
                ...(isDecemberFestive
                  ? { bottom: '1px', right: '1px' }
                  : { top: '3px', right: '3px' }),
                zIndex: 5,
                pointerEvents: 'none',
                filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.5))',
              }}
            >
              <circle cx="6" cy="6" r="4.5" fill="#10b981" stroke="#1a1209" strokeWidth="1.5" />
            </svg>
          </>
        )}

        {/* Festive Crimson Santa Hat — active Dec 1st 12:01 AM through Dec 31st 11:59:59 PM */}
        {isDecemberFestive && (
          <Image
            src="/santa_hat.png"
            alt=""
            width={96}
            height={96}
            sizes="96px"
            loading="lazy"
            aria-hidden="true"
            data-testid="winsi-santa-hat"
            className="ai-santa-hat"
          />
        )}

        {isMenuOpen ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        ) : (
          <img
            src="/winsor_crest.webp"
            alt="Winsor Concierge"
            style={{
              width: '28px',
              height: '24px',
              objectFit: 'contain',
              marginTop: isDecemberFestive ? '4px' : '0px',
              filter: 'brightness(0) invert(1) drop-shadow(0 2px 4px rgba(0,0,0,0.3))',
              transition: 'transform 0.3s ease'
            }}
          />
        )}
      </button>

      {/* CHAT WINDOW */}
      <div
        className={`ai-chat-window ${isOpen ? 'open' : ''}`}
        role="dialog"
        aria-label="Winsi AI Concierge"
        aria-modal={isOpen}
        aria-hidden={!isOpen}
        inert={!isOpen}
      >
        
        {/* HEADER WITH WINSI ROUND DP */}
        <div className="ai-chat-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ position: 'relative', width: '38px', height: '38px', borderRadius: '50%', border: '2px solid #8b6914', overflow: 'hidden', flexShrink: 0 }}>
              <Image 
                src="/winsi_dp.webp"
                alt="Winsi AI"
                fill
                sizes="38px"
                style={{ objectFit: 'cover' }}
              />
              <div style={{ position: 'absolute', bottom: '0px', right: '0px', width: '9px', height: '9px', borderRadius: '50%', background: '#10b981', border: '1.5px solid #1a1209' }} />
            </div>
            <div>
              <h4 style={{ margin: 0, fontFamily: "'Jost', sans-serif", fontSize: '14px', fontWeight: 600, letterSpacing: '0.05em', color: '#fff' }}>Winsi</h4>
              <span style={{ fontSize: '10px', color: 'rgba(255,255,255,0.65)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10b981', display: 'inline-block' }} />
                Winsor AI Concierge
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button 
              type="button"
              className={`ai-voice-toggle-btn ${voiceEnabled ? 'active' : ''}`}
              onClick={() => {
                setVoiceEnabled(!voiceEnabled);
                toast.success(`Voice response mode ${!voiceEnabled ? 'Enabled' : 'Disabled'}`);
              }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" />
              </svg>
              Voice Auto
            </button>
            <button
              type="button"
              className="ai-chat-close-btn"
              onClick={() => {
                if (currentUtterance) {
                  window.speechSynthesis.cancel();
                  setCurrentUtterance(null);
                  setMessages(prev => prev.map(m => ({ ...m, isAudioPlaying: false })));
                }
                setIsOpen(false);
              }}
              aria-label="Close Chat"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
        </div>

        {/* MESSAGES LIST WITH WINSI DP AVATARS */}
        <div className="ai-chat-messages">
          {messages.map((msg, idx) => (
            msg.role === 'assistant' ? (
              <div key={idx} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', maxWidth: '88%', alignSelf: 'flex-start' }}>
                <div style={{ position: 'relative', width: '28px', height: '28px', borderRadius: '50%', border: '1.5px solid #8b6914', overflow: 'hidden', flexShrink: 0, marginTop: '2px' }}>
                  <Image 
                    src="/winsi_dp.webp"
                    alt="Winsi"
                    fill
                    sizes="28px"
                    style={{ objectFit: 'cover' }}
                  />
                </div>
                <div className="ai-msg-bubble assistant" style={{ maxWidth: '100%' }}>
                  <FormattedMessageText content={msg.content} />
                  <button 
                    className={`ai-msg-speak-btn ${msg.isAudioPlaying ? 'playing' : ''}`}
                    onClick={() => speakText(msg.content, idx)}
                    title="Speak Response"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                  </button>
                </div>
              </div>
            ) : (
              <div key={idx} className="ai-msg-bubble user">
                {msg.content}
              </div>
            )
          ))}
          
          {/* Quick Suggestion Chips for First-Time Inquiry */}
          {messages.length === 1 && !loading && (
            <div className="ai-quick-chips-container">
              {[
                'Find a watch',
                'Explore accessories',
                'Check delivery',
                'Warranty information',
                'Returns & exchanges',
                'Find a store',
                'Wholesale enquiries'
              ].map((chipText, cIdx) => (
                <button
                  key={cIdx}
                  type="button"
                  className="ai-quick-chip"
                  onClick={() => sendUserMessage(chipText)}
                >
                  {chipText}
                </button>
              ))}
            </div>
          )}

          {loading && (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', alignSelf: 'flex-start' }}>
              <div style={{ position: 'relative', width: '28px', height: '28px', borderRadius: '50%', border: '1.5px solid #8b6914', overflow: 'hidden', flexShrink: 0, marginTop: '2px' }}>
                <Image 
                  src="/winsi_dp.webp"
                  alt="Winsi"
                  fill
                  sizes="28px"
                  style={{ objectFit: 'cover' }}
                />
              </div>
              <div className="ai-msg-bubble assistant" style={{ width: '60px' }}>
                <div className="ai-typing-loader">
                  <div className="ai-typing-dot" />
                  <div className="ai-typing-dot" />
                  <div className="ai-typing-dot" />
                </div>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* INPUT FORM */}
        <form onSubmit={handleSubmit} className="ai-chat-input-form">
          <button 
            type="button" 
            onClick={toggleListening}
            className={`ai-mic-btn ${isListening ? 'listening' : ''}`}
            title="Voice Input"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
          </button>
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about watches & accessories..."
            className="ai-chat-input"
          />
          <button 
            type="submit" 
            className="ai-send-btn"
            disabled={!input.trim() || loading}
            title="Send Message"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
          </button>
        </form>

      </div>
    </>
  );
}
