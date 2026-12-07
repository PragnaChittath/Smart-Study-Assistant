export const Type = {
  OBJECT: 'OBJECT',
  STRING: 'STRING',
  ARRAY: 'ARRAY',
  INTEGER: 'INTEGER',
  NUMBER: 'NUMBER',
  BOOLEAN: 'BOOLEAN',
} as const;

import {
  acquireGroqEngine,
  executeResilientModelCall,
  transcribeAudioBase64,
  DEFAULT_GROQ_PRIMARY_MODEL,
  DEFAULT_GROQ_FALLBACK_MODELS,
} from '../aiClient.ts';
import { extractTextFromPdf } from '../utils/pdfExtractor.ts';

export const studyPlanSchemaDefinition = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Academic and engaging study set title' },
    summary: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Executive title of summary' },
        highLevelOverview: {
          type: Type.STRING,
          description: 'Comprehensive, deep pedagogical overview of the topic with clear structural paragraphs and key takeaways',
        },
        keyTakeaways: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '5 to 10 actionable core bullet points summarizing fundamental insights',
        },
        keyConcepts: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              topic: { type: Type.STRING },
              details: { type: Type.STRING },
              importance: { type: Type.STRING, description: 'high, medium, or low' },
            },
            required: ['topic', 'details'],
          },
          description: '5 to 10 deep dives into core conceptual modules',
        },
        glossary: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              term: { type: Type.STRING },
              definition: { type: Type.STRING },
              example: { type: Type.STRING },
            },
            required: ['term', 'definition'],
          },
          description: '8 to 16 fundamental academic terms and definitions',
        },
        formulasOrRules: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Key mathematical formulas, physical equations, algorithmic rules, or theorems if applicable',
        },
      },
      required: ['title', 'highLevelOverview', 'keyTakeaways', 'keyConcepts', 'glossary'],
    },
    flashcards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          front: { type: Type.STRING, description: 'Concept name or specific active recall term (e.g. "Gradient Descent", "Photosynthesis")' },
          back: { type: Type.STRING, description: 'Precise core definition and theoretical meaning' },
          explanation: { type: Type.STRING, description: 'Simple, intuitive beginner-friendly explanation of why or how this concept functions' },
          example: { type: Type.STRING, description: 'Concrete real-world example or practical scenario demonstrating this concept' },
          category: { type: Type.STRING },
          difficulty: { type: Type.STRING, description: 'easy, medium, or hard' },
        },
        required: ['front', 'back', 'explanation', 'example'],
      },
      description: '10 to 20 active-recall flashcard pairs designed for spaced repetition',
    },
    quiz: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Exactly 4 distinct plausible options',
          },
          correctAnswerIndex: {
            type: Type.INTEGER,
            description: '0-indexed integer (0, 1, 2, or 3) indicating the correct option',
          },
          explanation: { type: Type.STRING, description: 'Detailed justification of why the answer is correct' },
          hint: { type: Type.STRING, description: 'A helpful conceptual hint for the student' },
        },
        required: ['question', 'options', 'correctAnswerIndex', 'explanation'],
      },
      description: '6 to 12 multiple choice questions spanning foundational recall and critical thinking',
    },
  },
  required: ['title', 'summary', 'flashcards', 'quiz'],
};

export class StudySetSynthesisService {
  public static async synthesizeFromMaterials(payload: {
    textNotes?: string;
    encodedFiles?: Array<{ data: string; mimeType: string; name: string }>;
    targetLanguage?: string;
    config?: any;
    title?: string;
  }) {
    const chosenLang = payload.targetLanguage || payload.config?.studyLanguage || 'English';
    const detailLevel = payload.config?.detailLevel || 'standard';
    const targetFlashcardCount = payload.config?.flashcardCount || 10;
    const targetQuizCount = payload.config?.quizQuestionCount || 6;

    const partsBundle: any[] = [];
    const textSnippets: string[] = [];
    const scannedPdfErrors: string[] = [];
    const generalPdfErrors: string[] = [];

    if (payload.textNotes && payload.textNotes.trim()) {
      textSnippets.push(`<<<INSTRUCTIONAL_SOURCE_TEXT>>>\n${payload.textNotes.trim()}\n<<<END_SOURCE_TEXT>>>`);
    }

    if (payload.encodedFiles && payload.encodedFiles.length > 0) {
      for (const attachment of payload.encodedFiles) {
        const rawBase64 = (attachment.data || '').replace(/^data:[^;]+;base64,/, '');
        const mime = (attachment.mimeType || '').toLowerCase();
        const fileName = (attachment.name || '').toLowerCase();

        // 1. Text & Code files: decode UTF-8 directly
        const isTextFile =
          mime.startsWith('text/') ||
          mime.includes('json') ||
          mime.includes('csv') ||
          mime.includes('markdown') ||
          /\.(txt|md|markdown|csv|tsv|json|rtf|py|js|ts|jsx|tsx|html|css|cpp|c|java|sql)$/i.test(fileName);

        if (isTextFile && rawBase64) {
          try {
            const decodedText = Buffer.from(rawBase64, 'base64').toString('utf-8');
            textSnippets.push(`<<<ATTACHED_DOCUMENT: ${attachment.name}>>>\n${decodedText}\n<<<END_DOCUMENT>>>`);
            continue;
          } catch {
            // continue
          }
        }

        // 2. PDF Document: Extract text using PDF parser (never treat as raw UTF-8 string)
        const isPdf =
          mime === 'application/pdf' ||
          mime.includes('pdf') ||
          fileName.endsWith('.pdf');

        if (isPdf && rawBase64) {
          const pdfBuffer = Buffer.from(rawBase64, 'base64');
          const pdfResult = await extractTextFromPdf(pdfBuffer, attachment.name);

          if (pdfResult.success && pdfResult.text) {
            textSnippets.push(
              `<<<PDF_DOCUMENT: ${attachment.name} (Pages: ${pdfResult.pageCount})>>>\n${pdfResult.text}\n<<<END_DOCUMENT>>>`
            );
          } else if (pdfResult.isScanned) {
            scannedPdfErrors.push(
              pdfResult.errorMessage ||
                `The uploaded PDF "${attachment.name}" is a scanned document without embedded text. Scanned PDFs require Optical Character Recognition (OCR), which is not supported for PDFs. Please upload the pages as image files (PNG/JPG).`
            );
          } else if (pdfResult.errorMessage) {
            generalPdfErrors.push(pdfResult.errorMessage);
          }
          continue;
        }

        // 3. Audio Lecture: Transcribe with Groq Whisper API
        const isAudio =
          mime.startsWith('audio/') ||
          /\.(mp3|wav|m4a|webm|ogg|flac|aac)$/i.test(fileName);

        if (isAudio && rawBase64) {
          try {
            const audioTranscript = await transcribeAudioBase64(
              rawBase64,
              mime || 'audio/webm',
              chosenLang,
              attachment.name
            );
            if (audioTranscript && audioTranscript.trim()) {
              textSnippets.push(
                `<<<AUDIO_LECTURE_TRANSCRIPT: ${attachment.name}>>>\n${audioTranscript.trim()}\n<<<END_AUDIO_TRANSCRIPT>>>`
              );
            }
          } catch (audioErr: any) {
            console.error(`Audio transcription failed for ${attachment.name}:`, audioErr);
            throw new Error(
              `Audio transcription failed for "${attachment.name}": ${audioErr?.message || 'Error communicating with Groq Whisper'}`
            );
          }
          continue;
        }

        // 4. Multimodal Images: Pass to partsBundle for Groq Vision models (llama-3.2-11b-vision-preview)
        const isImage =
          mime.startsWith('image/') ||
          /\.(png|jpg|jpeg|webp|gif|bmp)$/i.test(fileName);

        if (isImage && rawBase64) {
          let resolvedMime = mime;
          if (fileName.endsWith('.png')) resolvedMime = 'image/png';
          else if (fileName.endsWith('.jpg') || fileName.endsWith('.jpeg')) resolvedMime = 'image/jpeg';
          else if (fileName.endsWith('.webp')) resolvedMime = 'image/webp';
          else if (fileName.endsWith('.gif')) resolvedMime = 'image/gif';
          else if (!resolvedMime || resolvedMime === 'application/octet-stream') resolvedMime = 'image/jpeg';

          partsBundle.push({
            inlineData: {
              mimeType: resolvedMime,
              data: rawBase64,
            },
          });
          continue;
        }
      }
    }

    // If only scanned PDFs were uploaded without any selectable text, audio, or images, return clear error
    if (scannedPdfErrors.length > 0 && textSnippets.length === 0 && partsBundle.length === 0) {
      throw new Error(scannedPdfErrors.join('\n\n'));
    }

    // If PDF parsing failed and no other content is present
    if (generalPdfErrors.length > 0 && textSnippets.length === 0 && partsBundle.length === 0) {
      throw new Error(generalPdfErrors.join('\n\n'));
    }

    const curriculumContext = textSnippets.join('\n\n');

    const instructionPrompt = `You are a distinguished university professor, master educator, and cognitive scientist.
Transform the provided source educational materials (notes, documents, images, audio, or slides) into an exhaustive, highly structured study master-set.

TARGET LEARNING LANGUAGE: ${chosenLang}
DETAIL SPECIFICATION: ${detailLevel}
DESIRED FLASHCARDS COUNT: ${targetFlashcardCount}
DESIRED QUIZ QUESTIONS COUNT: ${targetQuizCount}

PEDAGOGICAL DIRECTIVES:
1. Title: Create an accurate, intellectually stimulating academic title for this subject.
2. Summary: Generate a deep, well-formatted structured guide containing:
   - title: An executive title
   - highLevelOverview: Deep overview with conceptual background, significance, and mechanics.
   - keyTakeaways: 5 to 10 foundational bullet takeaways.
   - keyConcepts: 5 to 10 modules with topic, details, and importance (high/medium/low).
   - glossary: 8 to 16 fundamental academic terms with precise definitions and contextual examples.
   - formulasOrRules: Explicit list of mathematical equations, laws, algorithms, or operational theorems.
3. Flashcards: Construct ${targetFlashcardCount} active-recall flashcard pairs designed for spaced repetition. For each flashcard, provide:
   - front: The concise, clear concept or term name (e.g. "Backpropagation", "Mitochondria", "QuickSort"). Never output generic labels like "Concept #1" or "Question 1".
   - back: The rigorous academic definition.
   - explanation: A clear, beginner-friendly explanation connecting why and how this concept works.
   - example: A concrete, practical real-world application, calculation, or use-case illustrating the concept in action.
   - category: Domain module or sub-topic.
   - difficulty: 'easy', 'medium', or 'hard'.
4. Quiz: Author ${targetQuizCount} multiple choice questions (with 4 options each, 0-indexed correct option, thorough explanation, and subtle hint).
5. Language Fidelity: Output all content in ${chosenLang}. Keep standard technical terms and mathematical formulas intact.

Return ONLY a valid JSON structure conforming to the specified schema.`;

    partsBundle.push({
      text: `${curriculumContext ? curriculumContext + '\n\n' : ''}${instructionPrompt}`,
    });

    let rawResult: any = null;

    try {
      const aiEngine = acquireGroqEngine();
      const executionResult = await executeResilientModelCall(
        aiEngine,
        () => ({
          contents: { parts: partsBundle },
          config: {
            responseMimeType: 'application/json',
            responseSchema: studyPlanSchemaDefinition,
            temperature: 0.35,
          },
        }),
        DEFAULT_GROQ_PRIMARY_MODEL,
        DEFAULT_GROQ_FALLBACK_MODELS
      );
      rawResult = executionResult.parsedJson || {};
    } catch (aiError: any) {
      console.warn('Groq AI synthesis call failed or API key unconfigured, attempting offline fallback:', aiError?.message);
      if (curriculumContext && curriculumContext.trim().length > 10) {
        rawResult = StudySetSynthesisService.generateOfflineFallbackStudySet({
          title: payload.title || 'Extracted Study Material',
          rawText: curriculumContext,
          targetLanguage: chosenLang,
          flashcardCount: targetFlashcardCount,
          quizCount: targetQuizCount,
        });
      } else {
        throw aiError;
      }
    }

    // Normalize and safeguard all fields
    const normalizedTitle = rawResult.title || payload.title || 'Comprehensive Study Set';
    const rawSummary = rawResult.summary || {};

    const normalizedSummary = {
      title: rawSummary.title || normalizedTitle,
      highLevelOverview:
        typeof rawSummary === 'string'
          ? rawSummary
          : rawSummary.highLevelOverview || 'Comprehensive lecture summary and conceptual breakdown.',
      keyTakeaways: Array.isArray(rawSummary.keyTakeaways) && rawSummary.keyTakeaways.length > 0
        ? rawSummary.keyTakeaways
        : ['Key conceptual principles established in the material.'],
      keyConcepts: Array.isArray(rawSummary.keyConcepts) && rawSummary.keyConcepts.length > 0
        ? rawSummary.keyConcepts.map((c: any) => ({
            topic: c.topic || 'Core Concept',
            details: c.details || 'Detailed explanation of this foundational principle.',
            importance: c.importance || 'high',
          }))
        : [
            {
              topic: 'Foundational Overview',
              details: 'Core concepts and learning objectives covered in this subject.',
              importance: 'high' as const,
            },
          ],
      glossary: Array.isArray(rawSummary.glossary) && rawSummary.glossary.length > 0
        ? rawSummary.glossary.map((g: any) => ({
            term: g.term || 'Key Term',
            definition: g.definition || 'Definition of fundamental concept.',
            example: g.example || undefined,
          }))
        : [
            {
              term: 'Primary Concept',
              definition: 'Fundamental building block of this topic.',
              example: undefined,
            },
          ],
      formulasOrRules: Array.isArray(rawSummary.formulasOrRules) ? rawSummary.formulasOrRules : [],
    };

    const normalizedFlashcards = Array.isArray(rawResult.flashcards) && rawResult.flashcards.length > 0
      ? rawResult.flashcards.map((f: any, idx: number) => {
          const frontText = (f.front || f.concept || f.term || f.question || f.title || '').trim() || `Core Concept ${idx + 1}`;
          const backText = (f.back || f.definition || f.answer || '').trim() || (typeof f.explanation === 'string' && f.explanation.trim() ? f.explanation.trim() : `Foundational definition and breakdown of ${frontText}.`);
          const explanationText = (f.explanation || f.summary || f.details || f.context || '').trim() || `Intuitive breakdown of why ${frontText} is fundamental and how it functions in this subject.`;
          const exampleText = (f.example || f.useCase || f.illustration || f.scenario || '').trim() || `Practical application: Implementing ${frontText} in domain problem-solving.`;

          return {
            id: `card_${Date.now()}_${idx + 1}`,
            front: frontText,
            back: backText,
            explanation: explanationText,
            example: exampleText,
            category: f.category || 'Core Concepts',
            difficulty: (['easy', 'medium', 'hard'].includes(f.difficulty) ? f.difficulty : (idx % 3 === 0 ? 'hard' : idx % 2 === 0 ? 'medium' : 'easy')) as 'easy' | 'medium' | 'hard',
            mastered: false,
          };
        })
      : [
          {
            id: `card_${Date.now()}_1`,
            front: normalizedTitle,
            back: normalizedSummary.highLevelOverview.slice(0, 200),
            explanation: 'Executive conceptual breakdown and overview of this study material.',
            example: `Practical application of ${normalizedTitle} across real-world workflows.`,
            category: 'Overview',
            difficulty: 'easy' as const,
            mastered: false,
          },
        ];

    const normalizedQuiz = Array.isArray(rawResult.quiz) && rawResult.quiz.length > 0
      ? rawResult.quiz.map((q: any, idx: number) => {
          const rawOptions = Array.isArray(q.options) && q.options.length >= 2 ? q.options : ['Option A', 'Option B', 'Option C', 'Option D'];
          const correctIdx = typeof q.correctAnswerIndex === 'number' && q.correctAnswerIndex >= 0 && q.correctAnswerIndex < rawOptions.length
            ? q.correctAnswerIndex
            : 0;
          return {
            id: `q_${Date.now()}_${idx + 1}`,
            question: q.question || `Question #${idx + 1}`,
            options: rawOptions,
            correctAnswerIndex: correctIdx,
            explanation: q.explanation || 'Review the study guide overview for full context.',
            hint: q.hint || undefined,
          };
        })
      : [
          {
            id: `q_${Date.now()}_1`,
            question: `What is the primary topic of ${normalizedTitle}?`,
            options: [normalizedTitle, 'Alternative Theory', 'Historical Background', 'General Mathematics'],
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
    const aiEngine = acquireGroqEngine();
    const { studySet, targetLanguage, targetLanguageCode } = payload;

    const translationPrompt = `You are an expert bilingual academic translator and educational localization specialist.
Translate and culturally adapt the following comprehensive study set into ${targetLanguage}.

STUDY SET JSON:
${JSON.stringify(studySet, null, 2)}

REQUIREMENTS:
- Translate all titles, summary sections (highLevelOverview, keyTakeaways, keyConcepts, glossary terms and definitions), flashcard prompts/answers, quiz questions, options, hints, and explanations accurately into ${targetLanguage}.
- Keep standard technical keywords, standard mathematical equations, and variables recognizable.
- Maintain identical JSON structure matching the schema.`;

    const executionResult = await executeResilientModelCall(
      aiEngine,
      () => ({
        contents: translationPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: studyPlanSchemaDefinition,
          temperature: 0.3,
        },
      }),
      DEFAULT_GROQ_PRIMARY_MODEL,
      DEFAULT_GROQ_FALLBACK_MODELS
    );

    const rawTranslated = executionResult.parsedJson || {};
    const translatedSet = {
      ...studySet,
      title: rawTranslated.title || studySet.title,
      studyLanguage: targetLanguage,
      studyLanguageCode: targetLanguageCode || studySet.studyLanguageCode,
      summary: rawTranslated.summary || studySet.summary,
      flashcards: (rawTranslated.flashcards || studySet.flashcards || []).map((f: any, idx: number) => ({
        ...f,
        id: studySet.flashcards?.[idx]?.id || `card_tr_${Date.now()}_${idx}`,
      })),
      quiz: (rawTranslated.quiz || studySet.quiz || []).map((q: any, idx: number) => ({
        ...q,
        id: studySet.quiz?.[idx]?.id || `q_tr_${Date.now()}_${idx}`,
      })),
    };

    return translatedSet;
  }

  public static generateOfflineFallbackStudySet(params: {
    title: string;
    rawText: string;
    targetLanguage: string;
    flashcardCount: number;
    quizCount: number;
  }) {
    const { title, rawText, flashcardCount, quizCount } = params;

    // Clean document marker tags
    const cleanText = rawText
      .replace(/<<<[A-Z_]+(?::\s*[^>]+)?>>>/g, '')
      .replace(/<<<END_[A-Z_]+>>>/g, '')
      .trim();

    const lines = cleanText.split('\n').map((l) => l.trim()).filter(Boolean);
    const paragraphs = cleanText.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 20);
    const sentences = cleanText
      .split(/(?<=[.?!])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 15 && s.length < 250);

    const derivedTitle =
      title && title !== 'Comprehensive Study Set' && title !== 'Extracted Study Material'
        ? title
        : lines[0]?.slice(0, 60) || 'Synthesized Study Guide';

    // Build key takeaways from sentences or bullet points
    const takeaways: string[] = [];
    for (const line of lines) {
      if (line.startsWith('-') || line.startsWith('•') || line.startsWith('*')) {
        takeaways.push(line.replace(/^[-•*]\s*/, '').trim());
      }
    }
    if (takeaways.length < 3) {
      for (let i = 0; i < Math.min(sentences.length, 6); i++) {
        if (!takeaways.includes(sentences[i])) {
          takeaways.push(sentences[i]);
        }
      }
    }

    // Build key concepts
    const concepts = (paragraphs.length > 0 ? paragraphs.slice(0, 6) : sentences.slice(0, 6)).map((para, idx) => {
      const words = para.split(/\s+/);
      const topic = words.slice(0, 4).join(' ').replace(/[:.,]$/, '');
      return {
        topic: topic || `Core Concept ${idx + 1}`,
        details: para,
        importance: (idx < 2 ? 'high' : idx < 4 ? 'medium' : 'low') as 'high' | 'medium' | 'low',
      };
    });

    // Build glossary terms from pattern "X: Y" or "X is Y" or "X refers to Y"
    const glossary: Array<{ term: string; definition: string; example?: string }> = [];
    for (const line of lines) {
      const colonMatch = line.match(/^([A-Za-z0-9\s-]{2,30}):\s+(.+)$/);
      if (colonMatch) {
        glossary.push({
          term: colonMatch[1].trim(),
          definition: colonMatch[2].trim(),
        });
      }
      const isMatch = line.match(/^([A-Za-z0-9\s-]{2,30})\s+(?:is|refers to|means)\s+(.+)$/i);
      if (isMatch && glossary.length < 10) {
        glossary.push({
          term: isMatch[1].trim(),
          definition: isMatch[2].trim(),
        });
      }
    }
    if (glossary.length === 0) {
      concepts.slice(0, 4).forEach((c) => {
        glossary.push({
          term: c.topic,
          definition: c.details.slice(0, 150),
        });
      });
    }

    // Build flashcards with real Concept Name, Definition, Explanation, and Example
    const flashcards: any[] = [];

    // 1. Primary source: glossary terms
    for (let i = 0; i < glossary.length && flashcards.length < flashcardCount; i++) {
      const g = glossary[i];
      flashcards.push({
        id: `card_fb_${Date.now()}_${i + 1}`,
        front: g.term,
        back: g.definition,
        explanation: `Fundamental concept extracted from study materials explaining the core role of ${g.term}.`,
        example: g.example || `Real-world scenario demonstrating ${g.term} in practice.`,
        category: 'Glossary Terms',
        difficulty: (i % 3 === 0 ? 'hard' : i % 2 === 0 ? 'medium' : 'easy') as 'easy' | 'medium' | 'hard',
        mastered: false,
      });
    }

    // 2. Secondary source: key concepts
    for (let i = 0; i < concepts.length && flashcards.length < flashcardCount; i++) {
      const c = concepts[i];
      if (!flashcards.some((f) => f.front.toLowerCase() === c.topic.toLowerCase())) {
        flashcards.push({
          id: `card_fb_${Date.now()}_${flashcards.length + 1}`,
          front: c.topic,
          back: c.details.length > 200 ? c.details.slice(0, 200) + '...' : c.details,
          explanation: `Key module detailing the operational principles and theoretical framework of ${c.topic}.`,
          example: `Practical case: Applying ${c.topic} in problem formulation.`,
          category: 'Key Concepts',
          difficulty: c.importance === 'high' ? 'hard' : c.importance === 'medium' ? 'medium' : 'easy',
          mastered: false,
        });
      }
    }

    // 3. Sentences with meaningful phrases
    for (let i = 0; i < sentences.length && flashcards.length < flashcardCount; i++) {
      const s = sentences[i];
      const words = s.split(' ');
      if (words.length > 5) {
        const conceptName = words.slice(0, Math.min(4, words.length)).join(' ').replace(/[:.,]$/, '');
        flashcards.push({
          id: `card_fb_${Date.now()}_${flashcards.length + 1}`,
          front: conceptName,
          back: s,
          explanation: `Contextual insight: ${s}`,
          example: `Implementation: Utilizing ${conceptName} in domain problem solving.`,
          category: 'Key Principles',
          difficulty: (i % 3 === 0 ? 'hard' : i % 2 === 0 ? 'medium' : 'easy') as 'easy' | 'medium' | 'hard',
          mastered: false,
        });
      }
    }

    if (flashcards.length === 0) {
      flashcards.push({
        id: `card_fb_${Date.now()}_1`,
        front: derivedTitle,
        back: cleanText.slice(0, 250),
        explanation: 'Executive conceptual overview extracted directly from your study material.',
        example: `Core application of ${derivedTitle} across technical workflows.`,
        category: 'Overview',
        difficulty: 'easy',
        mastered: false,
      });
    }

    // Build quiz questions
    const quiz: any[] = [];
    for (let i = 0; i < Math.min(sentences.length, quizCount); i++) {
      const sentence = sentences[i];
      const words = sentence.split(' ');
      if (words.length >= 5) {
        const keyWord = words[Math.floor(words.length / 2)].replace(/[^a-zA-Z]/g, '');
        if (keyWord.length >= 3) {
          const blankedQuestion = sentence.replace(new RegExp(`\\b${keyWord}\\b`, 'i'), '_______');
          quiz.push({
            question: `Fill in the missing concept: "${blankedQuestion}"`,
            options: [
              keyWord,
              `Secondary variable`,
              `External condition`,
              `Alternative methodology`,
            ],
            correctAnswerIndex: 0,
            explanation: `Source text statement: "${sentence}".`,
            hint: `Review the context around ${words[0]} and related concepts.`,
          });
        }
      }
    }
    if (quiz.length === 0) {
      quiz.push({
        question: `Which concept is emphasized in ${derivedTitle}?`,
        options: [
          sentences[0]?.slice(0, 40) || 'Primary principle',
          'Unrelated factor',
          'Secondary assumption',
          'Arbitrary parameter',
        ],
        correctAnswerIndex: 0,
        explanation: 'Extracted directly from the core study notes.',
        hint: 'Review the high-level overview.',
      });
    }

    return {
      title: derivedTitle,
      summary: {
        title: `${derivedTitle} (Overview)`,
        highLevelOverview: paragraphs.slice(0, 3).join('\n\n') || cleanText.slice(0, 500),
        keyTakeaways: takeaways.length > 0 ? takeaways.slice(0, 8) : ['Master core terminology and definitions.'],
        keyConcepts: concepts.length > 0 ? concepts : [{ topic: 'Overview', details: cleanText.slice(0, 200), importance: 'high' }],
        glossary: glossary.length > 0 ? glossary : [{ term: derivedTitle, definition: cleanText.slice(0, 100) }],
        formulasOrRules: [],
      },
      flashcards,
      quiz,
    };
  }
}
