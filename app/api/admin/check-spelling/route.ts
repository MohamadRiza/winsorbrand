// app/api/admin/check-spelling/route.ts
import { NextRequest, NextResponse } from 'next/server';

const GEMINI_SPELL_MODELS = [
  'gemini-2.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
];

function extractJsonObject(raw: string): string {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    return cleaned.slice(start, end + 1);
  }
  return cleaned;
}

export async function POST(req: NextRequest) {
  let text = '';
  try {
    const body = await req.json().catch(() => ({}));
    text = typeof body.text === 'string' ? body.text : '';

    if (!text || !text.trim()) {
      return NextResponse.json({ success: false, error: 'Text is required' }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      console.warn('GEMINI_API_KEY not configured. Spell check bypass.');
      return NextResponse.json({
        success: true,
        errorsFound: false,
        originalText: text,
        correctedText: text,
        errorDetails: 'API key not configured',
      });
    }

    const prompt = `Analyze the following text from our luxury watch store admin panel. Check for any spelling, capitalization, grammar, or minor mistyping errors.
If there are no errors, set "errorsFound" to false and keep "correctedText" identical to the input.
If there are errors, correct them and set "errorsFound" to true, and provide a brief explanation of the correction.
Do not rewrite style or change context, only correct spelling, typos, and obvious grammatical mistakes. Keep brand names like "Winsor", "Koko", "LKR", and model numbers intact.

Text to verify:
${JSON.stringify(text)}

Return ONLY a JSON object in this exact format:
{
  "originalText": "original text here",
  "correctedText": "corrected text here",
  "errorsFound": true,
  "errorDetails": "brief explanation of mistakes found"
}`;

    let responseText = '';
    let lastErrorSummary = '';

    for (const model of GEMINI_SPELL_MODELS) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(10000),
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0.1,
                maxOutputTokens: 512,
                responseMimeType: 'application/json',
              },
            }),
          }
        );

        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          lastErrorSummary = `${model} (${res.status}): ${errorData?.error?.message || 'request failed'}`;
          console.warn('[check-spelling] Candidate model failed:', lastErrorSummary);
          continue;
        }

        const data = await res.json();
        const candidate = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (candidate.trim()) {
          responseText = candidate;
          break;
        }
        lastErrorSummary = `${model}: empty candidate text`;
      } catch (err: any) {
        lastErrorSummary = `${model}: ${err?.message || 'network/timeout error'}`;
        console.warn('[check-spelling] Candidate model exception:', lastErrorSummary);
      }
    }

    if (!responseText) {
      console.error('[check-spelling] All Gemini models failed:', lastErrorSummary);
      return NextResponse.json({
        success: true,
        errorsFound: false,
        originalText: text,
        correctedText: text,
        errorDetails: 'Gemini request failed',
        warning: 'AI spelling check is offline. Please verify text manually.',
      });
    }

    try {
      const result = JSON.parse(extractJsonObject(responseText));
      const correctedText =
        typeof result.correctedText === 'string' && result.correctedText.trim()
          ? result.correctedText
          : text;
      const errorsFound =
        typeof result.errorsFound === 'boolean'
          ? result.errorsFound && correctedText.trim() !== text.trim()
          : correctedText.trim() !== text.trim();

      return NextResponse.json({
        success: true,
        errorsFound,
        originalText: text,
        correctedText,
        errorDetails: typeof result.errorDetails === 'string' ? result.errorDetails : '',
      });
    } catch (parseErr) {
      console.error('Failed to parse Gemini response:', responseText, parseErr);
      return NextResponse.json({
        success: true,
        errorsFound: false,
        originalText: text,
        correctedText: text,
        errorDetails: 'Could not parse response',
        warning: 'AI spelling check returned an invalid response. Please verify manually.',
      });
    }
  } catch (error: any) {
    console.error('Spell check API error:', error);
    return NextResponse.json({
      success: true,
      errorsFound: false,
      originalText: text,
      correctedText: text,
      errorDetails: 'Gemini request failed',
      warning: 'AI spelling check is offline. Please verify text manually.',
    });
  }
}
