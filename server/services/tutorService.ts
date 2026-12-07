const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_TRANSCRIPTION_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

const GROQ_CHAT_MODEL = 'llama-3.3-70b-versatile';
const GROQ_TRANSCRIPTION_MODEL = 'whisper-large-v3';

export interface TutorChatPayload {
  message?: string;
  messages?: Array<{ text: string; sender: string }>;
  studyContext?: any;
  history?: Array<{
    role: 'user' | 'model';
    parts: Array<{ text: string }>;
  }>;
  audio?: {
    mimeType: string;
    data: string;
    duration?: number;
  };
  tutorLanguage?: {
    code: string;
    name: string;
    scriptType?: 'native' | 'romanized' | 'both';
  };
  studyLanguage?: string;
  studyLanguageCode?: string;
  inputLanguage?: string;
  inputLanguageCode?: string;
  outputLanguage?: string;
  outputLanguageCode?: string;
}

function getGroqApiKey(): string {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    throw new Error('GROQ_API_KEY is missing from the server environment.');
  }

  return apiKey;
}

async function transcribeTutorAudio(
  audio: { mimeType: string; data: string },
  languageName?: string,
  languageCode?: string
): Promise<string> {
  const cleanBase64 = audio.data.replace(
    /^data:[^;]+;base64,/,
    ''
  );

  if (!cleanBase64) {
    throw new Error('No audio data was provided.');
  }

  const audioBuffer = Buffer.from(cleanBase64, 'base64');

  if (!audioBuffer.length) {
    throw new Error('The provided audio data is empty or invalid.');
  }

  if (audioBuffer.length > 25 * 1024 * 1024) {
    throw new Error('Audio file is too large. Please record a shorter question.');
  }

  const mimeType = audio.mimeType || 'audio/webm';

  const extension =
    mimeType.includes('wav') ? 'wav' :
    mimeType.includes('mpeg') || mimeType.includes('mp3') ? 'mp3' :
    mimeType.includes('mp4') || mimeType.includes('m4a') ? 'm4a' :
    mimeType.includes('ogg') ? 'ogg' :
    mimeType.includes('flac') ? 'flac' :
    'webm';

  const formData = new FormData();

  const audioBlob = new Blob(
    [Uint8Array.from(audioBuffer)],
    { type: mimeType }
  );

  formData.append('file', audioBlob, `tutor-question.${extension}`);
  formData.append('model', GROQ_TRANSCRIPTION_MODEL);
  formData.append('response_format', 'json');

  formData.append(
    'prompt',
    `Transcribe the student's academic question accurately. Preserve technical and subject-specific terminology. ${
      languageName ? `The student is speaking ${languageName}.` : ''
    }`
  );

  const language = languageCode?.split('-')[0]?.toLowerCase();

  if (language && /^[a-z]{2}$/.test(language)) {
    formData.append('language', language);
  }

  const response = await fetch(GROQ_TRANSCRIPTION_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getGroqApiKey()}`,
    },
    body: formData,
  });

  const data: any = await response.json();

  if (!response.ok) {
    throw new Error(
      data?.error?.message ||
      `Groq audio transcription failed with status ${response.status}.`
    );
  }

  const transcript = data?.text?.trim();

  if (!transcript) {
    throw new Error('Could not detect speech in the audio.');
  }

  return transcript;
}

export class InteractiveTutorService {
  public static async answerStudentQuery(
    payload: TutorChatPayload
  ): Promise<string> {
    const {
      message,
      messages,
      studyContext,
      history,
      audio,
      tutorLanguage,
      studyLanguage,
      outputLanguage,
      inputLanguage,
      inputLanguageCode,
    } = payload;

    const targetLangName =
      outputLanguage ||
      studyLanguage ||
      tutorLanguage?.name ||
      'English';

    const scriptPreference =
      tutorLanguage?.scriptType || 'both';

    const subject =
      studyContext?.title || 'Academic Notes';

    const summary =
      typeof studyContext?.summary === 'string'
        ? studyContext.summary
        : studyContext?.summary?.highLevelOverview || '';

    const keyConcepts = JSON.stringify(
      studyContext?.summary?.keyConcepts || []
    ).slice(0, 2000);

    const glossary = JSON.stringify(
      studyContext?.summary?.glossary ||
      studyContext?.keyTerms ||
      []
    ).slice(0, 1500);

    const systemInstruction = `You are Socrates and Richard Feynman combined: an exceptionally warm, encouraging, pedagogical, and knowledgeable AI Academic Tutor.

Your goal is to guide students toward deep understanding using the Feynman technique, intuitive analogies, step-by-step explanations, and active recall questions.

STUDY CONTEXT:
- Subject: ${subject}
- High-level Overview: ${summary.slice(0, 3000)}
- Key Concepts: ${keyConcepts}
- Glossary: ${glossary}

PEDAGOGICAL GUIDELINES:

1. Ground your answers in the provided study context while explaining the underlying mechanisms clearly.
2. Use simple explanations, relatable real-world examples, and step-by-step breakdowns.
3. Answer the student's question directly and warmly.
4. Respond in ${targetLangName}.
5. If speaking in an Indian regional language or another non-Latin script, follow this script preference: "${scriptPreference}".
6. If scriptPreference is "romanized", use Romanized transliteration.
7. If scriptPreference is "native", use the native script.
8. If scriptPreference is "both", provide both native script and clear Romanized transliteration where appropriate.
9. Do not invent information that is not supported by the source material. If something is unclear, explain the limitation.
10. Conclude with a gentle check-for-understanding question to encourage active recall.

Use clear formatting and avoid unnecessary complexity.`;

    const chatMessages: Array<{
      role: 'user' | 'assistant';
      content: string;
    }> = [];

    // Add previous conversation history.
    if (Array.isArray(history) && history.length > 0) {
      for (const item of history.slice(-6)) {
        const content = item.parts?.[0]?.text || '';

        if (!content.trim()) {
          continue;
        }

        chatMessages.push({
          role: item.role === 'user' ? 'user' : 'assistant',
          content,
        });
      }
    } else if (Array.isArray(messages) && messages.length > 1) {
      for (const msg of messages.slice(-7, -1)) {
        if (!msg.text?.trim()) {
          continue;
        }

        chatMessages.push({
          role: msg.sender === 'user' ? 'user' : 'assistant',
          content: msg.text,
        });
      }
    }

    // Determine the current user question.
    let latestQueryText =
      message ||
      (
        Array.isArray(messages) && messages.length > 0
          ? messages[messages.length - 1]?.text
          : ''
      ) ||
      '';

    // If audio is provided, transcribe it before sending it to chat.
    if (audio?.data) {
      const transcript = await transcribeTutorAudio(
        audio,
        inputLanguage,
        inputLanguageCode
      );

      latestQueryText = latestQueryText.trim()
        ? `${latestQueryText}\n\nTranscribed voice question: ${transcript}`
        : transcript;
    }

    if (!latestQueryText.trim()) {
      latestQueryText = 'Please explain this topic.';
    }

    chatMessages.push({
      role: 'user',
      content: latestQueryText,
    });

    const response = await fetch(GROQ_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${getGroqApiKey()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: GROQ_CHAT_MODEL,
        messages: [
          {
            role: 'system',
            content: systemInstruction,
          },
          ...chatMessages,
        ],
        temperature: 0.5,
        max_tokens: 2048,
      }),
    });

    const data: any = await response.json();

    if (!response.ok) {
      throw new Error(
        data?.error?.message ||
        `Groq tutor request failed with status ${response.status}.`
      );
    }

    const reply = data?.choices?.[0]?.message?.content?.trim();

    return reply ||
      'I am ready to help you explore this topic further.';
  }
}
