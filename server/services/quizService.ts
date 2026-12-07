const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';

export class AdaptiveQuizService {
  public static async generateAdditionalQuestions(payload: {
    studyContext: any;
    count?: number;
    studyLanguage?: string;
  }) {
    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
      throw new Error('GROQ_API_KEY is not configured.');
    }

    const count = Math.min(Math.max(payload.count || 5, 1), 20);
    const lang = payload.studyLanguage || 'English';

    const summaryStr =
      typeof payload.studyContext?.summary === 'string'
        ? payload.studyContext.summary
        : payload.studyContext?.summary?.highLevelOverview || '';

    const prompt = `You are a standardized test author and curriculum assessment designer.

Generate exactly ${count} fresh, rigorous, non-repetitive multiple-choice questions based on these study materials.

TOPIC: ${payload.studyContext?.title || 'Academic Concept'}

SUMMARY CONTEXT:
${String(summaryStr).slice(0, 4000)}

REQUIREMENTS:
1. Generate exactly ${count} questions.
2. Test conceptual understanding, application, and critical edge cases.
3. Each question must have exactly 4 plausible options.
4. There must be exactly one correct answer.
5. correctAnswerIndex must be zero-based (0, 1, 2, or 3).
6. Include a detailed explanation of the correct answer.
7. Include a helpful hint.
8. Write everything in ${lang}.

Return only valid JSON in this exact structure:
{
  "questions": [
    {
      "question": "Question text",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctAnswerIndex": 0,
      "explanation": "Explanation",
      "hint": "Helpful hint"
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
            content: 'You generate accurate academic quizzes. Return valid JSON only.',
          },
          {
            role: 'user',
            content: prompt,
          },
        ],
        temperature: 0.35,
        response_format: { type: 'json_object' },
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Groq quiz generation failed (${response.status}): ${errorText}`);
    }

    const result = await response.json();
    const content = result.choices?.[0]?.message?.content;

    if (!content) {
      throw new Error('Groq returned an empty quiz response.');
    }

    let parsed: any;

    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error('Groq returned invalid JSON for quiz generation.');
    }

    const questionsList = Array.isArray(parsed.questions)
      ? parsed.questions
      : [];

    if (questionsList.length === 0) {
      throw new Error('Groq did not generate any quiz questions.');
    }

    return questionsList.slice(0, count).map((q: any, idx: number) => {
      const options = Array.isArray(q.options)
        ? q.options.slice(0, 4).map((option: any) => String(option))
        : [];

      const answerIndex =
        Number.isInteger(q.correctAnswerIndex) &&
        q.correctAnswerIndex >= 0 &&
        q.correctAnswerIndex < 4
          ? q.correctAnswerIndex
          : 0;

      return {
        id: `q_extra_${Date.now()}_${idx + 1}`,
        question: String(q.question || `Question #${idx + 1}`),
        options:
          options.length === 4
            ? options
            : ['Option A', 'Option B', 'Option C', 'Option D'],
        correctAnswerIndex: answerIndex,
        explanation: String(
          q.explanation || 'Refer to the study guide for more details.'
        ),
        hint: q.hint ? String(q.hint) : undefined,
      };
    });
  }
}
