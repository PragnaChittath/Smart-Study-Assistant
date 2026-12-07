const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';

export class AudioPodcastService {
  public static async generateDialogueEpisode(payload: {
    studyContext: any;
    host1Language?: string;
    host1LanguageCode?: string;
    host2Language?: string;
    host2LanguageCode?: string;
    targetLanguage?: string;
  }) {
    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
      throw new Error('GROQ_API_KEY is not configured.');
    }

    const h1Lang = payload.host1Language || payload.targetLanguage || 'English';
    const h2Lang = payload.host2Language || payload.targetLanguage || 'English';
    const h1Code = payload.host1LanguageCode || 'en-US';
    const h2Code = payload.host2LanguageCode || 'en-US';

    const title = payload.studyContext?.title || 'Educational Subject';

    const summary =
      payload.studyContext?.summary?.highLevelOverview ||
      payload.studyContext?.summary ||
      '';

    const keyConcepts =
      payload.studyContext?.summary?.keyConcepts ||
      payload.studyContext?.keyTerms ||
      [];

    const prompt = `You are an award-winning educational audio producer creating a lively, high-quality dual-host podcast recap.

Create an engaging conversational dialogue explaining the following study materials.

HOST CONFIGURATION:
- Host 1: Alex, Curious Explorer. Asks intuitive questions, uses relatable analogies, and provides enthusiastic commentary. Speaks in ${h1Lang}.
- Host 2: Sam, Analytical Specialist. Explains mechanisms clearly, clarifies nuances, and debunks common mistakes. Speaks in ${h2Lang}.

TOPIC: ${title}

SUMMARY:
${String(summary).slice(0, 5000)}

KEY CONCEPTS:
${JSON.stringify(keyConcepts).slice(0, 3000)}

REQUIREMENTS:
1. Generate 14 to 26 dialogue lines.
2. Alternate between Host 1 and Host 2.
3. Alex must speak in ${h1Lang}.
4. Sam must speak in ${h2Lang}.
5. Do not include stage directions, parentheticals, or asterisks in spoken text.
6. Keep the conversation natural, energetic, and educational.
7. Explain important concepts with examples.
8. Finish with a practical recap.
9. Make the dialogue suitable for speech synthesis.

Return valid JSON only, using this structure:
{
  "episodeTitle": "Catchy Episode Title",
  "episodeTagline": "Engaging tagline",
  "durationEstimate": "4-5 mins",
  "keyTakeaways": ["Takeaway 1", "Takeaway 2", "Takeaway 3"],
  "dialogue": [
    {
      "speaker": "Host 1",
      "speakerName": "Alex",
      "text": "Spoken line",
      "tone": "inquisitive",
      "keyPoint": "Introduction"
    },
    {
      "speaker": "Host 2",
      "speakerName": "Sam",
      "text": "Spoken line",
      "tone": "analytical",
      "keyPoint": "Explanation"
    }
  ]
}`;

    const response = await fetch(GROQ_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [
          {
            role: 'system',
            content:
              'You are an expert educational podcast scriptwriter. Return valid JSON only.',
          },
          {
            role: 'user',
            content: prompt,
          },
        ],
        temperature: 0.45,
        response_format: { type: 'json_object' },
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `Groq podcast generation failed (${response.status}): ${errorText}`
      );
    }

    const result = await response.json();
    const content = result.choices?.[0]?.message?.content;

    if (!content) {
      throw new Error('Groq returned an empty podcast response.');
    }

    let raw: any;

    try {
      raw = JSON.parse(content);
    } catch {
      throw new Error('Groq returned invalid JSON for podcast generation.');
    }

    const dialogue = Array.isArray(raw.dialogue) ? raw.dialogue : [];

    const normalizedDialogue = dialogue.map((line: any, idx: number) => {
      const isH1 = idx % 2 === 0;

      return {
        id: `pod_line_${Date.now()}_${idx + 1}`,
        speaker: (isH1 ? 'Host 1' : 'Host 2') as 'Host 1' | 'Host 2',
        speakerName: isH1 ? 'Alex' : 'Sam',
        text: String(
          line.text || 'Let us explore this fascinating concept.'
        ),
        tone: line.tone || (isH1 ? 'inquisitive' : 'analytical'),
        keyPoint: line.keyPoint || undefined,
        language: isH1 ? h1Lang : h2Lang,
        languageCode: isH1 ? h1Code : h2Code,
      };
    });

    return {
      episodeTitle:
        raw.episodeTitle || `${title} in 5 Minutes`,
      episodeTagline:
        raw.episodeTagline ||
        'Dual-host interactive audio recap and deep dive.',
      durationEstimate: raw.durationEstimate || '4-5 mins',
      host1Language: h1Lang,
      host1LanguageCode: h1Code,
      host2Language: h2Lang,
      host2LanguageCode: h2Code,
      hosts: {
        host1: {
          name: 'Alex',
          role: 'Curious Explorer',
          language: h1Lang,
          languageCode: h1Code,
        },
        host2: {
          name: 'Sam',
          role: 'Analytical Specialist',
          language: h2Lang,
          languageCode: h2Code,
        },
      },
      dialogue: normalizedDialogue,
      keyTakeaways:
        Array.isArray(raw.keyTakeaways) && raw.keyTakeaways.length > 0
          ? raw.keyTakeaways
          : [
              'Core fundamentals understood',
              'Practical applications explored',
              'Exam readiness achieved',
            ],
      generatedAt: new Date().toISOString(),
    };
  }
}
