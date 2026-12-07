const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_TRANSCRIPTION_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_CHAT_MODEL = 'llama-3.3-70b-versatile';
const GROQ_TRANSCRIPTION_MODEL = 'whisper-large-v3';

function getGroqApiKey(): string {
  const key = process.env.GROQ_API_KEY;
  if (!key) {
    throw new Error('GROQ_API_KEY is missing. Add it to your server environment variables.');
  }
  return key;
}

function parseJsonResponse(content: string): any {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Groq returned an invalid JSON response.');
  }
}

async function generateGroqJson(
  systemInstruction: string,
  promptText: string,
  temperature = 0.4
): Promise<any> {
  const response = await fetch(GROQ_CHAT_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getGroqApiKey()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: GROQ_CHAT_MODEL,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: promptText },
      ],
      temperature,
      response_format: { type: 'json_object' },
    }),
  });

  const data: any = await response.json();

  if (!response.ok) {
    throw new Error(
      data?.error?.message || `Groq request failed with status ${response.status}.`
    );
  }

  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('Groq returned an empty response.');
  }

  return parseJsonResponse(content);
}

export class VivaInterviewOrchestrator {
  public static async generateNextQuestion(payload: {
    setup: any;
    currentTurnIndex: number;
    previousTurns: any[];
    sourceContext?: string;
  }) {
    const { setup, currentTurnIndex, previousTurns, sourceContext } = payload;

    const subject = setup?.subject || 'Technical Subject';
    const interviewType = setup?.interviewType || 'academic_viva';
    const difficulty = setup?.difficulty || 'intermediate';
    const langName = setup?.language || 'English';

    const systemInstruction = `You are a distinguished academic examiner conducting a rigorous live ${interviewType.replace('_', ' ')} on "${subject}".
Difficulty Level: ${difficulty}.
Conduct the examination in ${langName}.

INTERVIEW GOALS:
1. Ask clear, focused questions evaluating conceptual grounding, critical reasoning, and practical application.
2. If this is a follow-up question, intelligently probe areas where the candidate's previous answers were incomplete.
3. Keep question text conversational and direct.
4. Return only valid JSON with the requested fields.`;

    const previousTurnsText =
      Array.isArray(previousTurns) && previousTurns.length > 0
        ? previousTurns
            .map(
              (t: any, i: number) =>
                `Q${i + 1}: ${t.questionText}\nA: ${
                  t.wasSkipped ? '[SKIPPED]' : t.userAnswerText || '[NO RESPONSE]'
                }`
            )
            .join('\n\n')
        : 'This is the initial question of the interview.';

    const promptText = `INTERVIEW CONTEXT:
Subject: ${subject}
Question Number: ${currentTurnIndex + 1}
${sourceContext ? `REFERENCE NOTES:\n"""\n${sourceContext.slice(0, 5000)}\n"""\n` : ''}

PREVIOUS TURNS:
${previousTurnsText}

Generate Question #${currentTurnIndex + 1} for the candidate.

Return JSON in this structure:
{
  "questionText": "The examiner question here",
  "focusConcept": "Core concept being tested",
  "expectedPoints": ["Point 1", "Point 2", "Point 3"],
  "hint": "Subtle hint for the candidate",
  "interviewerTone": "probing"
}`;

    return generateGroqJson(systemInstruction, promptText, 0.45);
  }

  public static async transcribeCandidateSpeech(payload: {
    audioData: string;
    mimeType?: string;
    languageName?: string;
    languageCode?: string;
  }): Promise<string> {
    const { audioData, mimeType, languageName, languageCode } = payload;

    const cleanBase64 = audioData.replace(
      /^data:audio\/[a-zA-Z0-9.+-]+;base64,/,
      ''
    );

    if (!cleanBase64) {
      throw new Error('No audio data was provided.');
    }

    const audioBuffer = Buffer.from(cleanBase64, 'base64');

    if (audioBuffer.length === 0) {
      throw new Error('The provided audio data is empty or invalid.');
    }

    // Groq's transcription endpoint currently accepts files up to 25 MB
    // on the free tier.
    if (audioBuffer.length > 25 * 1024 * 1024) {
      throw new Error('Audio file is too large. Please record a shorter answer (under 25 MB).');
    }

    const contentType = mimeType || 'audio/webm';

    const extension =
      contentType.includes('wav') ? 'wav' :
      contentType.includes('mpeg') || contentType.includes('mp3') ? 'mp3' :
      contentType.includes('mp4') || contentType.includes('m4a') ? 'm4a' :
      contentType.includes('ogg') ? 'ogg' :
      contentType.includes('flac') ? 'flac' :
      'webm';

    const formData = new FormData();
    const audioBlob = new Blob(
      [Uint8Array.from(audioBuffer)],
      { type: contentType }
    );

    formData.append('file', audioBlob, `candidate-answer.${extension}`);
    formData.append('model', GROQ_TRANSCRIPTION_MODEL);
    formData.append('response_format', 'json');
    formData.append(
      'prompt',
      `Transcribe an interview answer accurately. Preserve technical terminology. ${
        languageName ? `The candidate is speaking ${languageName}.` : ''
      }`
    );

    // Whisper accepts ISO-639-1 language codes, not locale codes such as en-US.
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
        `Groq transcription failed with status ${response.status}.`
      );
    }

    const transcript = data?.text?.trim();
    if (!transcript) {
      throw new Error('Groq could not detect any speech in the audio.');
    }

    return transcript;
  }

  public static async evaluateSessionAndGenerateReport(payload: {
    setup: any;
    turns: any[];
    durationSeconds: number;
    sourceContext?: string;
  }) {
    const { setup, turns, durationSeconds, sourceContext } = payload;

    const subject = setup?.subject || 'Interview';
    const interviewType = setup?.interviewType || 'academic_viva';
    const difficulty = setup?.difficulty || 'intermediate';
    const langName = setup?.language || 'English';

    const systemInstruction = `You are a senior academic evaluation panel chair assessing a completed ${interviewType.replace('_', ' ')} on "${subject}".

SCORING CRITERIA:
1. Knowledge Score (0-100): Conceptual clarity, technical rigor, accuracy, examples.
2. Communication Score (0-100): Thought structure, clarity, technical terminology. Do not penalize non-native accent; assess semantic precision.
3. Overall Score (0-100): Weighted combination (70% knowledge, 30% communication).
4. Turn Evaluations: Assess each turn with status (correct, partially_correct, incorrect, skipped), score (0-10), ideal answer, missing points, and actionable tips.
5. Language: Provide feedback in ${langName}.
6. Evaluate only the answers actually provided. Do not invent candidate responses.
7. Return only valid JSON using the requested structure.`;

    const transcript =
      Array.isArray(turns) && turns.length > 0
        ? turns
            .map(
              (t: any, idx: number) =>
                `--- Q${t.questionNumber || idx + 1} ---
Question: ${t.questionText}
Answer: ${
                  t.wasSkipped ? '[SKIPPED]' : t.userAnswerText || '[NO RESPONSE]'
                }`
            )
            .join('\n\n')
        : 'No questions answered.';

    const promptText = `CANDIDATE TRANSCRIPT:
Subject: ${subject}
Difficulty: ${difficulty}
Duration: ${Math.round((durationSeconds || 0) / 60)} minutes

${sourceContext ? `SOURCE NOTES:\n${sourceContext.slice(0, 5000)}\n` : ''}

TRANSCRIPT:
${transcript}

Return JSON with this exact structure:
{
  "knowledgeScore": 85,
  "knowledgeScoreExplanation": "...",
  "communicationScore": 80,
  "communicationScoreExplanation": "...",
  "overallScore": 83,
  "strengths": ["..."],
  "weakAreas": [
    {
      "concept": "...",
      "issue": "...",
      "recommendedAction": "..."
    }
  ],
  "suggestedAnswers": [
    {
      "question": "...",
      "userAnswer": "...",
      "suggestedAnswer": "...",
      "whatWasMissing": "..."
    }
  ],
  "followUpQuestions": ["..."],
  "recommendation": "...",
  "turnEvaluations": [
    {
      "questionNumber": 1,
      "status": "correct",
      "score": 9,
      "knowledgeEvaluation": "...",
      "communicationEvaluation": "...",
      "suggestedAnswer": "...",
      "missingPoints": ["..."],
      "improvementTip": "..."
    }
  ]
}`;

    const reportData =
      (await generateGroqJson(systemInstruction, promptText, 0.4)) || {};

    const evaluations = Array.isArray(reportData.turnEvaluations)
      ? reportData.turnEvaluations
      : [];

    const enrichedTurns = (turns || []).map((turn: any, index: number) => {
      const evalItem =
        evaluations.find(
          (te: any) =>
            te.questionNumber === turn.questionNumber ||
            te.questionNumber === index + 1
        ) || evaluations[index];

      return {
        ...turn,
        evaluation: evalItem
          ? {
              status:
                evalItem.status ||
                (turn.wasSkipped ? 'skipped' : 'partially_correct'),
              score:
                typeof evalItem.score === 'number'
                  ? evalItem.score
                  : turn.wasSkipped
                    ? 0
                    : 5,
              knowledgeEvaluation: evalItem.knowledgeEvaluation || '',
              communicationEvaluation: evalItem.communicationEvaluation || '',
              suggestedAnswer: evalItem.suggestedAnswer || '',
              missingPoints: Array.isArray(evalItem.missingPoints)
                ? evalItem.missingPoints
                : [],
              improvementTip: evalItem.improvementTip || '',
            }
          : undefined,
      };
    });

    const finalReport = {
      id: `viva_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      title: `${subject} (${interviewType.replace('_', ' ').toUpperCase()})`,
      subject,
      interviewType,
      difficulty,
      language: langName,
      languageCode: setup?.languageCode || 'en-US',
      totalQuestions: turns?.length || setup?.questionCount || 5,
      answeredQuestions: (turns || []).filter(
        (t: any) => !t.wasSkipped && t.userAnswerText?.trim()
      ).length,
      skippedQuestions: (turns || []).filter(
        (t: any) => t.wasSkipped || !t.userAnswerText?.trim()
      ).length,
      durationSeconds: durationSeconds || 0,
      knowledgeScore:
        typeof reportData.knowledgeScore === 'number'
          ? reportData.knowledgeScore
          : 75,
      knowledgeScoreExplanation:
        reportData.knowledgeScoreExplanation ||
        'Good conceptual grounding demonstrated.',
      communicationScore:
        typeof reportData.communicationScore === 'number'
          ? reportData.communicationScore
          : 75,
      communicationScoreExplanation:
        reportData.communicationScoreExplanation ||
        'Clear technical communication.',
      overallScore:
        typeof reportData.overallScore === 'number'
          ? reportData.overallScore
          : 75,
      strengths: Array.isArray(reportData.strengths)
        ? reportData.strengths
        : ['Fundamental concept mastery'],
      weakAreas: Array.isArray(reportData.weakAreas)
        ? reportData.weakAreas
        : [],
      suggestedAnswers: Array.isArray(reportData.suggestedAnswers)
        ? reportData.suggestedAnswers
        : [],
      followUpQuestions: Array.isArray(reportData.followUpQuestions)
        ? reportData.followUpQuestions
        : [],
      recommendation:
        reportData.recommendation ||
        'Solid foundational knowledge. Keep practicing complex application scenarios.',
      turns: enrichedTurns,
      createdAt: new Date().toISOString(),
    };

    return finalReport;
  }
}
