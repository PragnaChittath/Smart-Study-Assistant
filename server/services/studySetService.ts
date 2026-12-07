const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'llama-3.3-70b-versatile';

function getGroqApiKey(): string {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    throw new Error('GROQ_API_KEY is missing from the server environment.');
  }

  return apiKey;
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
  temperature = 0.35
): Promise<any> {
  const response = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getGroqApiKey()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [
        {
          role: 'system',
          content: systemInstruction,
        },
        {
          role: 'user',
          content: promptText,
        },
      ],
      temperature,
      response_format: {
        type: 'json_object',
      },
    }),
  });

  const data: any = await response.json();

  if (!response.ok) {
    throw new Error(
      data?.error?.message ||
      `Groq API request failed with status ${response.status}.`
    );
  }

  const content = data?.choices?.[0]?.message?.content;

  if (!content) {
    throw new Error('Groq returned an empty response.');
  }

  return parseJsonResponse(content);
}

// Kept as a plain JSON schema export for compatibility with other imports.
// Groq JSON Object Mode uses the prompt to guide the response structure.
export const studyPlanSchemaDefinition = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    summary: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        highLevelOverview: { type: 'string' },
        keyTakeaways: {
          type: 'array',
          items: { type: 'string' },
        },
        keyConcepts: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              topic: { type: 'string' },
              details: { type: 'string' },
              importance: { type: 'string' },
            },
          },
        },
        glossary: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              term: { type: 'string' },
              definition: { type: 'string' },
              example: { type: 'string' },
            },
          },
        },
        formulasOrRules: {
          type: 'array',
          items: { type: 'string' },
        },
      },
    },
    flashcards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          front: { type: 'string' },
          back: { type: 'string' },
          category: { type: 'string' },
          difficulty: { type: 'string' },
        },
      },
    },
    quiz: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          options: {
            type: 'array',
            items: { type: 'string' },
          },
          correctAnswerIndex: { type: 'integer' },
          explanation: { type: 'string' },
          hint: { type: 'string' },
        },
      },
    },
  },
};

export class StudySetSynthesisService {
  public static async synthesizeFromMaterials(payload: {
    textNotes?: string;
    encodedFiles?: Array<{
      data: string;
      mimeType: string;
      name: string;
    }>;
    targetLanguage?: string;
    config?: any;
    title?: string;
  }) {
    const chosenLang =
      payload.targetLanguage ||
      payload.config?.studyLanguage ||
      'English';

    const detailLevel =
      payload.config?.detailLevel || 'standard';

    const targetFlashcardCount = Math.max(
      1,
      Math.min(Number(payload.config?.flashcardCount) || 10, 30)
    );

    const targetQuizCount = Math.max(
      1,
      Math.min(Number(payload.config?.quizQuestionCount) || 6, 20)
    );

    const textSnippets: string[] = [];

    if (payload.textNotes?.trim()) {
      textSnippets.push(
        `<<<INSTRUCTIONAL_SOURCE_TEXT>>>\n${payload.textNotes.trim()}\n<<<END_SOURCE_TEXT>>>`
      );
    }

    const unsupportedFiles: string[] = [];

    if (payload.encodedFiles?.length) {
      for (const attachment of payload.encodedFiles) {
        const rawBase64 = (attachment.data || '').replace(
          /^data:[^;]+;base64,/,
          ''
        );

        if (!rawBase64) {
          continue;
        }

        const mime = (attachment.mimeType || '').toLowerCase();
        const fileName = attachment.name || 'Unnamed attachment';

        const isTextFile =
          mime.startsWith('text/') ||
          mime.includes('json') ||
          mime.includes('csv') ||
          mime.includes('markdown') ||
          /\.(txt|md|markdown|csv|tsv|json|rtf|py|js|ts|jsx|tsx|html|css|cpp|c|java|sql)$/i.test(
            fileName
          );

        if (isTextFile) {
          try {
            const decodedText = Buffer.from(
              rawBase64,
              'base64'
            ).toString('utf-8');

            if (decodedText.trim()) {
              textSnippets.push(
                `<<<ATTACHED_DOCUMENT: ${fileName}>>>\n${decodedText}\n<<<END_DOCUMENT>>>`
              );
            }
          } catch {
            throw new Error(
              `Could not read the text attachment: ${fileName}`
            );
          }
        } else {
          unsupportedFiles.push(fileName);
        }
      }
    }

    if (unsupportedFiles.length > 0) {
      throw new Error(
        `These file formats are not yet supported by the current Groq text-processing version: ${unsupportedFiles.join(
          ', '
        )}. Please upload TXT, MD, CSV, JSON, or supported text/code files for now. PDF, image, and audio extraction need a separate processing step.`
      );
    }

    const curriculumContext = textSnippets.join('\n\n');

    if (!curriculumContext.trim()) {
      throw new Error(
        'Please provide study notes or at least one supported text attachment.'
      );
    }

    const systemInstruction = `You are a distinguished university professor, master educator, and cognitive scientist.
Transform educational source materials into a comprehensive, structured study set.

Return only a valid JSON object.
All generated educational content must be in ${chosenLang}.
Do not add Markdown code fences or text outside the JSON object.`;

    const promptText = `SOURCE EDUCATIONAL MATERIALS:

${curriculumContext.slice(0, 60000)}

STUDY SET REQUIREMENTS:

Target learning language: ${chosenLang}
Detail specification: ${detailLevel}
Desired flashcard count: ${targetFlashcardCount}
Desired quiz question count: ${targetQuizCount}
Suggested study set title: ${payload.title || 'Create an appropriate title'}

PEDAGOGICAL DIRECTIVES:

1. TITLE:
Create an accurate, intellectually stimulating academic title.

2. SUMMARY:
Generate a detailed and well-structured learning guide containing:
- title: An executive title.
- highLevelOverview: A comprehensive explanation of the topic, including background, significance, concepts, and mechanisms.
- keyTakeaways: 5 to 10 important learning points.
- keyConcepts: 5 to 10 concepts, each with topic, details, and importance (high, medium, or low).
- glossary: 8 to 16 important academic terms with definitions and examples.
- formulasOrRules: Important mathematical formulas, equations, laws, algorithms, or rules where applicable.

3. FLASHCARDS:
Generate exactly ${targetFlashcardCount} active-recall flashcards.
Each flashcard must contain:
- front: A clear question or concept.
- back: A detailed and understandable answer.
- category: The topic category.
- difficulty: easy, medium, or hard.

4. QUIZ:
Generate exactly ${targetQuizCount} multiple-choice questions.
Each question must contain:
- question: The question.
- options: Exactly 4 distinct options.
- correctAnswerIndex: The zero-based index of the correct option (0 to 3).
- explanation: A clear explanation of the correct answer.
- hint: A useful conceptual hint.

5. ACCURACY:
Use the supplied materials as the primary source.
Do not invent facts or unsupported formulas.
Cover different parts of the supplied material.
Keep technical terms and mathematical notation accurate.

6. LANGUAGE:
Write all explanations, questions, answers, and summaries in ${chosenLang}.
Keep standard technical terms and mathematical formulas recognizable.

Return this JSON structure:
{
  "title": "Study set title",
  "summary": {
    "title": "Summary title",
    "highLevelOverview": "Detailed overview",
    "keyTakeaways": ["Takeaway 1"],
    "keyConcepts": [
      {
        "topic": "Concept",
        "details": "Explanation",
        "importance": "high"
      }
    ],
    "glossary": [
      {
        "term": "Term",
        "definition": "Definition",
        "example": "Example"
      }
    ],
    "formulasOrRules": ["Formula or rule"]
  },
  "flashcards": [
    {
      "front": "Question",
      "back": "Answer",
      "category": "Core Concepts",
      "difficulty": "medium"
    }
  ],
  "quiz": [
    {
      "question": "Question",
      "options": ["A", "B", "C", "D"],
      "correctAnswerIndex": 0,
      "explanation": "Explanation",
      "hint": "Hint"
    }
  ]
}`;

    const rawResult = await generateGroqJson(
      systemInstruction,
      promptText,
      0.35
    );

    const normalizedTitle =
      rawResult.title ||
      payload.title ||
      'Comprehensive Study Set';

    const rawSummary = rawResult.summary || {};

    const normalizedSummary = {
      title: rawSummary.title || normalizedTitle,

      highLevelOverview:
        typeof rawSummary === 'string'
          ? rawSummary
          : rawSummary.highLevelOverview ||
            'Comprehensive lecture summary and conceptual breakdown.',

      keyTakeaways:
        Array.isArray(rawSummary.keyTakeaways) &&
        rawSummary.keyTakeaways.length > 0
          ? rawSummary.keyTakeaways
          : ['Key conceptual principles established in the material.'],

      keyConcepts:
        Array.isArray(rawSummary.keyConcepts) &&
        rawSummary.keyConcepts.length > 0
          ? rawSummary.keyConcepts.map((c: any) => ({
              topic: c.topic || 'Core Concept',
              details:
                c.details ||
                'Detailed explanation of this foundational principle.',
              importance: c.importance || 'high',
            }))
          : [
              {
                topic: 'Foundational Overview',
                details:
                  'Core concepts and learning objectives covered in this subject.',
                importance: 'high' as const,
              },
            ],

      glossary:
        Array.isArray(rawSummary.glossary) &&
        rawSummary.glossary.length > 0
          ? rawSummary.glossary.map((g: any) => ({
              term: g.term || 'Key Term',
              definition:
                g.definition || 'Definition of fundamental concept.',
              example: g.example || undefined,
            }))
          : [
              {
                term: 'Primary Concept',
                definition:
                  'Fundamental building block of this topic.',
                example: undefined,
              },
            ],

      formulasOrRules: Array.isArray(rawSummary.formulasOrRules)
        ? rawSummary.formulasOrRules
        : [],
    };

    const normalizedFlashcards =
      Array.isArray(rawResult.flashcards) &&
      rawResult.flashcards.length > 0
        ? rawResult.flashcards.map((f: any, idx: number) => ({
            id: `card_${Date.now()}_${idx + 1}`,
            front: f.front || `Concept #${idx + 1}`,
            back: f.back || `Explanation for Concept #${idx + 1}`,
            category: f.category || 'Core Concepts',
            difficulty: (
              ['easy', 'medium', 'hard'].includes(f.difficulty)
                ? f.difficulty
                : 'medium'
            ) as 'easy' | 'medium' | 'hard',
            mastered: false,
          }))
        : [
            {
              id: `card_${Date.now()}_1`,
              front: 'What is the central theme of this study set?',
              back: normalizedSummary.highLevelOverview.slice(0, 200),
              category: 'Overview',
              difficulty: 'easy' as const,
              mastered: false,
            },
          ];

    const normalizedQuiz =
      Array.isArray(rawResult.quiz) && rawResult.quiz.length > 0
        ? rawResult.quiz.map((q: any, idx: number) => {
            const rawOptions =
              Array.isArray(q.options) && q.options.length === 4
                ? q.options
                : ['Option A', 'Option B', 'Option C', 'Option D'];

            const correctIdx =
              typeof q.correctAnswerIndex === 'number' &&
              q.correctAnswerIndex >= 0 &&
              q.correctAnswerIndex < 4
                ? q.correctAnswerIndex
                : 0;

            return {
              id: `q_${Date.now()}_${idx + 1}`,
              question: q.question || `Question #${idx + 1}`,
              options: rawOptions,
              correctAnswerIndex: correctIdx,
              explanation:
                q.explanation ||
                'Review the study guide overview for full context.',
              hint: q.hint || undefined,
            };
          })
        : [
            {
              id: `q_${Date.now()}_1`,
              question: `What is the primary topic of ${normalizedTitle}?`,
              options: [
                normalizedTitle,
                'Alternative Theory',
                'Historical Background',
                'General Mathematics',
              ],
              correctAnswerIndex: 0,
              explanation: `The material centers on ${normalizedTitle}.`,
              hint: 'Look at the study set title.',
            },
          ];

    return {
      title: normalizedTitle,
      summary: normalizedSummary,
      flashcards: normalizedFlashcards,
      quiz: normalizedQuiz,
      rawTextSnippet: textSnippets.slice(0, 3).join('\n').slice(0, 3000),
    };
  }

  public static async adaptStudySetLanguage(payload: {
    studySet: any;
    targetLanguage: string;
    targetLanguageCode?: string;
  }) {
    const { studySet, targetLanguage, targetLanguageCode } = payload;

    const systemInstruction = `You are an expert bilingual academic translator and educational localization specialist.
Translate and culturally adapt educational study materials into ${targetLanguage}.
Return only a valid JSON object. Do not add Markdown or commentary.
Preserve the original educational meaning, technical accuracy, and JSON structure.`;

    const translationPrompt = `Translate the following study set into ${targetLanguage}.

STUDY SET JSON:
${JSON.stringify(studySet, null, 2)}

REQUIREMENTS:
- Translate all titles and summary sections.
- Translate highLevelOverview, keyTakeaways, keyConcepts, and glossary terms and definitions.
- Translate all flashcard prompts, answers, and categories.
- Translate all quiz questions, options, hints, and explanations.
- Keep standard technical keywords, mathematical equations, and variables recognizable.
- Do not change the correctAnswerIndex values.
- Preserve the same number and order of flashcards and quiz questions.
- Preserve the same JSON structure.
- Return only this structure:

{
  "title": "Translated title",
  "summary": {
    "title": "Translated summary title",
    "highLevelOverview": "Translated overview",
    "keyTakeaways": ["Translated takeaway"],
    "keyConcepts": [
      {
        "topic": "Translated topic",
        "details": "Translated details",
        "importance": "high"
      }
    ],
    "glossary": [
      {
        "term": "Translated term",
        "definition": "Translated definition",
        "example": "Translated example"
      }
    ],
    "formulasOrRules": ["Formula or rule"]
  },
  "flashcards": [
    {
      "front": "Translated question",
      "back": "Translated answer",
      "category": "Translated category",
      "difficulty": "medium"
    }
  ],
  "quiz": [
    {
      "question": "Translated question",
      "options": ["A", "B", "C", "D"],
      "correctAnswerIndex": 0,
      "explanation": "Translated explanation",
      "hint": "Translated hint"
    }
  ]
}`;

    const rawTranslated = await generateGroqJson(
      systemInstruction,
      translationPrompt,
      0.3
    );

    const translatedSet = {
      ...studySet,

      title: rawTranslated.title || studySet.title,

      studyLanguage: targetLanguage,

      studyLanguageCode:
        targetLanguageCode || studySet.studyLanguageCode,

      summary: rawTranslated.summary || studySet.summary,

      flashcards: (
        rawTranslated.flashcards ||
        studySet.flashcards ||
        []
      ).map((f: any, idx: number) => ({
        ...f,
        id:
          studySet.flashcards?.[idx]?.id ||
          `card_tr_${Date.now()}_${idx}`,
        mastered: studySet.flashcards?.[idx]?.mastered ?? false,
      })),

      quiz: (
        rawTranslated.quiz ||
        studySet.quiz ||
        []
      ).map((q: any, idx: number) => ({
        ...q,
        id:
          studySet.quiz?.[idx]?.id ||
          `q_tr_${Date.now()}_${idx}`,
      })),
    };

    return translatedSet;
  }
}
