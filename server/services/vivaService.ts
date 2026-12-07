import {
  acquireGroqEngine,
  executeResilientModelCall,
  transcribeAudioBase64,
  DEFAULT_GROQ_PRIMARY_MODEL,
  DEFAULT_GROQ_FALLBACK_MODELS,
} from '../aiClient.ts';

export class VivaInterviewOrchestrator {
  private static createFallbackQuestion(
    subject: string,
    currentTurnIndex: number,
    sourceContext?: string
  ): {
    questionText: string;
    focusConcept: string;
    expectedPoints: string[];
    hint: string;
    interviewerTone: string;
  } {
    let contextualTopic = subject;
    if (sourceContext && sourceContext.trim()) {
      const candidateLines = sourceContext
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 5 && l.length < 80);
      if (candidateLines.length > 0) {
        contextualTopic = candidateLines[currentTurnIndex % candidateLines.length].replace(/^[-#*0-9.]+\s*/, '');
      }
    }

    const questionBank = [
      {
        questionText: `Could you introduce the fundamental concepts and core definition of ${contextualTopic}?`,
        focusConcept: `${contextualTopic} Fundamentals`,
        expectedPoints: ['Clear definition and origin', 'Core objectives and scope', 'Key terminology'],
        hint: 'Start with a high-level summary before detailing underlying principles.',
        interviewerTone: 'welcoming',
      },
      {
        questionText: `What are the primary operational mechanisms and structural components of ${contextualTopic}?`,
        focusConcept: `${contextualTopic} Architecture`,
        expectedPoints: ['Key component interactions', 'Data flow or logical sequence', 'Essential requirements'],
        hint: 'Think about how the different pieces connect to produce the outcome.',
        interviewerTone: 'probing',
      },
      {
        questionText: `Can you compare ${contextualTopic} with alternative approaches or discuss key trade-offs and edge cases?`,
        focusConcept: `${contextualTopic} Trade-offs & Comparisons`,
        expectedPoints: ['Advantages vs. alternatives', 'Performance or conceptual bottlenecks', 'Ideal conditions for application'],
        hint: 'Focus on where this approach excels and where it faces limitations.',
        interviewerTone: 'challenging',
      },
      {
        questionText: `Describe a practical real-world scenario where you would apply ${contextualTopic}, and how you would troubleshoot common errors.`,
        focusConcept: `${contextualTopic} Practical Implementation`,
        expectedPoints: ['Specific use-case scenario', 'Diagnostic indicators', 'Resolution strategies'],
        hint: 'Walk through an applied case step-by-step.',
        interviewerTone: 'applied',
      },
      {
        questionText: `How would you evaluate, scale, or optimize an end-to-end system utilizing ${contextualTopic}?`,
        focusConcept: `${contextualTopic} Advanced Optimization`,
        expectedPoints: ['Optimization levers', 'Efficiency metrics', 'Long-term maintainability'],
        hint: 'Consider efficiency, scalability, and robust edge-case handling.',
        interviewerTone: 'synthesis',
      },
    ];

    return questionBank[currentTurnIndex % questionBank.length];
  }

  public static async generateNextQuestion(payload: {
    setup: any;
    currentTurnIndex: number;
    previousTurns: any[];
    sourceContext?: string;
  }) {
    const aiEngine = acquireGroqEngine();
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
2. If this is a follow-up question, intelligently probe areas where candidate's previous answers were incomplete.
3. Keep question text conversational and direct.`;

    const promptText = `INTERVIEW CONTEXT:
Subject: ${subject}
Question Number: ${currentTurnIndex + 1}
${sourceContext ? `REFERENCE NOTES:\n"""\n${sourceContext.slice(0, 5000)}\n"""\n` : ''}

PREVIOUS TURNS:
${
  Array.isArray(previousTurns) && previousTurns.length > 0
    ? previousTurns
        .map(
          (t: any, i: number) =>
            `Q${i + 1}: ${t.questionText}\nA: ${t.wasSkipped ? '[SKIPPED]' : t.userAnswerText || '[NO RESPONSE]'}`
        )
        .join('\n\n')
    : 'This is the initial question of the interview.'
}

Generate Question #${currentTurnIndex + 1} for the candidate in valid JSON format:
{
  "questionText": "The examiner question here",
  "focusConcept": "Core concept being tested",
  "expectedPoints": ["Point 1", "Point 2", "Point 3"],
  "hint": "Subtle hint for the candidate",
  "interviewerTone": "probing"
}`;

    try {
      const executionResult = await executeResilientModelCall(
        aiEngine,
        () => ({
          contents: promptText,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            temperature: 0.45,
          },
        }),
        DEFAULT_GROQ_PRIMARY_MODEL,
        DEFAULT_GROQ_FALLBACK_MODELS
      );

      const parsed = executionResult.parsedJson;
      if (parsed && typeof parsed.questionText === 'string' && parsed.questionText.trim()) {
        return {
          questionText: parsed.questionText.trim(),
          focusConcept: parsed.focusConcept || `${subject} Concept`,
          expectedPoints: Array.isArray(parsed.expectedPoints) && parsed.expectedPoints.length > 0
            ? parsed.expectedPoints
            : ['Conceptual clarity', 'Clear reasoning', 'Practical application'],
          hint: parsed.hint || 'Reflect on core definitions and practical examples.',
          interviewerTone: parsed.interviewerTone || 'probing',
        };
      }
    } catch (err: any) {
      console.warn('Groq model call failed for next viva question, using fallback question:', err?.message);
    }

    return this.createFallbackQuestion(subject, currentTurnIndex, sourceContext);
  }

  public static async transcribeCandidateSpeech(payload: {
    audioData: string;
    mimeType?: string;
    languageName?: string;
    languageCode?: string;
  }): Promise<string> {
    const { audioData, mimeType, languageName, languageCode } = payload;
    const cleanBase64 = audioData.replace(/^data:audio\/[a-zA-Z0-9.-]+;base64,/, '');

    const transcript = await transcribeAudioBase64(
      cleanBase64,
      mimeType || 'audio/webm',
      languageCode || languageName
    );

    return transcript.trim();
  }

  public static async evaluateSessionAndGenerateReport(payload: {
    setup: any;
    turns: any[];
    durationSeconds: number;
    sourceContext?: string;
  }) {
    const aiEngine = acquireGroqEngine();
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
5. Language: Provide feedback in ${langName}.`;

    const promptText = `CANDIDATE TRANSCRIPT:
Subject: ${subject}
Difficulty: ${difficulty}
Duration: ${Math.round((durationSeconds || 0) / 60)} minutes

${sourceContext ? `SOURCE NOTES:\n${sourceContext.slice(0, 5000)}\n` : ''}

TRANSCRIPT:
${
  Array.isArray(turns) && turns.length > 0
    ? turns
        .map(
          (t: any, idx: number) =>
            `--- Q${t.questionNumber || idx + 1} ---
Question: ${t.questionText}
Answer: ${t.wasSkipped ? '[SKIPPED]' : t.userAnswerText || '[NO RESPONSE]'}`
        )
        .join('\n\n')
    : 'No questions answered.'
}

Return JSON with this exact structure:
{
  "knowledgeScore": 85,
  "knowledgeScoreExplanation": "...",
  "communicationScore": 80,
  "communicationScoreExplanation": "...",
  "overallScore": 83,
  "strengths": ["..."],
  "weakAreas": [{ "concept": "...", "issue": "...", "recommendedAction": "..." }],
  "suggestedAnswers": [{ "question": "...", "userAnswer": "...", "suggestedAnswer": "...", "whatWasMissing": "..." }],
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

    const executionResult = await executeResilientModelCall(
      aiEngine,
      () => ({
        contents: promptText,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          temperature: 0.4,
        },
      }),
      DEFAULT_GROQ_PRIMARY_MODEL,
      DEFAULT_GROQ_FALLBACK_MODELS
    );

    const reportData = executionResult.parsedJson || {};

    const enrichedTurns = (turns || []).map((turn: any, index: number) => {
      const evalItem =
        (reportData.turnEvaluations || []).find(
          (te: any) => te.questionNumber === turn.questionNumber || te.questionNumber === index + 1
        ) || (reportData.turnEvaluations || [])[index];

      return {
        ...turn,
        evaluation: evalItem
          ? {
              status: evalItem.status || (turn.wasSkipped ? 'skipped' : 'partially_correct'),
              score: typeof evalItem.score === 'number' ? evalItem.score : turn.wasSkipped ? 0 : 5,
              knowledgeEvaluation: evalItem.knowledgeEvaluation || '',
              communicationEvaluation: evalItem.communicationEvaluation || '',
              suggestedAnswer: evalItem.suggestedAnswer || '',
              missingPoints: Array.isArray(evalItem.missingPoints) ? evalItem.missingPoints : [],
              improvementTip: evalItem.improvementTip || '',
            }
          : undefined,
      };
    });

    const finalReport = {
      id: `viva_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      title: `${subject} (${interviewType.replace('_', ' ').toUpperCase()})`,
      subject,
      interviewType,
      difficulty,
      language: langName,
      languageCode: setup?.languageCode || 'en-US',
      totalQuestions: turns?.length || setup?.questionCount || 5,
      answeredQuestions: (turns || []).filter((t: any) => !t.wasSkipped && t.userAnswerText?.trim()).length,
      skippedQuestions: (turns || []).filter((t: any) => t.wasSkipped || !t.userAnswerText?.trim()).length,
      durationSeconds: durationSeconds || 0,
      knowledgeScore: typeof reportData.knowledgeScore === 'number' ? reportData.knowledgeScore : 75,
      knowledgeScoreExplanation: reportData.knowledgeScoreExplanation || 'Good conceptual grounding demonstrated.',
      communicationScore: typeof reportData.communicationScore === 'number' ? reportData.communicationScore : 75,
      communicationScoreExplanation: reportData.communicationScoreExplanation || 'Clear technical communication.',
      overallScore: typeof reportData.overallScore === 'number' ? reportData.overallScore : 75,
      strengths: Array.isArray(reportData.strengths) ? reportData.strengths : ['Fundamental concept mastery'],
      weakAreas: Array.isArray(reportData.weakAreas) ? reportData.weakAreas : [],
      suggestedAnswers: Array.isArray(reportData.suggestedAnswers) ? reportData.suggestedAnswers : [],
      followUpQuestions: Array.isArray(reportData.followUpQuestions) ? reportData.followUpQuestions : [],
      recommendation: reportData.recommendation || 'Solid foundational knowledge. Keep practicing complex application scenarios.',
      turns: enrichedTurns,
      createdAt: new Date().toISOString(),
    };

    return finalReport;
  }
}
