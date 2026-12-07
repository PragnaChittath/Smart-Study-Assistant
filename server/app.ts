import './utils/domPolyfill.ts';
import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import { sanitizeUserFacingErrorMessage } from './aiClient.ts';
import { StudySetSynthesisService } from './services/studySetService.ts';
import { ComparativeMatrixService } from './services/comparisonService.ts';
import { InteractiveTutorService } from './services/tutorService.ts';
import { AdaptiveQuizService } from './services/quizService.ts';
import { AudioPodcastService } from './services/podcastService.ts';
import { ConceptDiagramService } from './services/mindmapService.ts';
import { VivaInterviewOrchestrator } from './services/vivaService.ts';

const app = express();

// Permissive CORS middleware to ensure seamless communication on Vercel preview & production domains
app.use((_req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  if (_req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

app.use(express.json({ limit: '60mb' }));
app.use(express.urlencoded({ extended: true, limit: '60mb' }));

// Dedicated API router for all endpoints
const apiRouter = express.Router();

// 1. Health Check Probe
apiRouter.get('/health', (_req, res) => {
  res.json({
    status: 'online',
    timestamp: new Date().toISOString(),
    service: 'Smart Study Assistant Core Engine',
    hasGroqKey: Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim()),
    deployment: process.env.VERCEL ? 'vercel-serverless' : 'standalone-node',
  });
});

// 2. Process Study Notes & Multi-modal Files (Text, PDF, Images, Audio)
apiRouter.post('/process-notes', async (req, res) => {
  try {
    const { text, file, files, config, title, studyLanguage } = req.body;

    const fileList = Array.isArray(files) && files.length > 0
      ? files
      : file && file.data
      ? [{ name: 'Uploaded Document', mimeType: file.mimeType || 'application/pdf', data: file.data }]
      : [];

    const effectiveLanguage =
      studyLanguage || config?.studyLanguage || 'English';

    const synthesizedSet = await StudySetSynthesisService.synthesizeFromMaterials({
      textNotes: text,
      encodedFiles: fileList,
      targetLanguage: effectiveLanguage,
      config,
      title,
    });

    res.json({
      success: true,
      data: synthesizedSet,
      studySet: synthesizedSet,
      ...synthesizedSet,
    });
  } catch (error: any) {
    console.error('[API Error] /api/process-notes:', error);
    res.status(500).json({
      success: false,
      error: sanitizeUserFacingErrorMessage(error),
    });
  }
});

// 3. Translate Study Set
apiRouter.post('/translate-study-set', async (req, res) => {
  try {
    const { studySet, targetLanguage, targetLanguageCode } = req.body;
    if (!studySet) {
      return res.status(400).json({ success: false, error: 'No study set provided for translation.' });
    }

    const translatedSet = await StudySetSynthesisService.adaptStudySetLanguage({
      studySet,
      targetLanguage: targetLanguage || 'English',
      targetLanguageCode,
    });

    res.json({
      success: true,
      studySet: translatedSet,
    });
  } catch (error: any) {
    console.error('[API Error] /api/translate-study-set:', error);
    res.status(500).json({
      success: false,
      error: sanitizeUserFacingErrorMessage(error),
    });
  }
});

// 4. Compare Documents & Images
apiRouter.post('/compare-documents', async (req, res) => {
  try {
    const { studyContext, focus } = req.body;
    const comparisonResult = await ComparativeMatrixService.executeComparison({
      studyContext,
      focus,
    });

    res.json({
      success: true,
      comparison: comparisonResult,
    });
  } catch (error: any) {
    console.error('[API Error] /api/compare-documents:', error);
    res.status(500).json({
      success: false,
      error: sanitizeUserFacingErrorMessage(error),
    });
  }
});

// 5. Interactive AI Tutor Chat
apiRouter.post('/chat', async (req, res) => {
  try {
    const {
      message,
      messages,
      studyContext,
      history,
      audio,
      tutorLanguage,
      studyLanguage,
      studyLanguageCode,
      inputLanguage,
      inputLanguageCode,
      outputLanguage,
      outputLanguageCode,
    } = req.body;

    const replyText = await InteractiveTutorService.answerStudentQuery({
      message,
      messages,
      studyContext,
      history,
      audio,
      tutorLanguage,
      studyLanguage,
      studyLanguageCode,
      inputLanguage,
      inputLanguageCode,
      outputLanguage,
      outputLanguageCode,
    });

    res.json({
      success: true,
      reply: replyText,
      text: replyText,
    });
  } catch (error: any) {
    console.error('[API Error] /api/chat:', error);
    res.status(500).json({
      success: false,
      reply: sanitizeUserFacingErrorMessage(error),
      error: sanitizeUserFacingErrorMessage(error),
    });
  }
});

// 6. Adaptive Extra Quiz Generator
apiRouter.post('/generate-extra-quiz', async (req, res) => {
  try {
    const { studyContext, count, studyLanguage } = req.body;
    const generatedQuestions = await AdaptiveQuizService.generateAdditionalQuestions({
      studyContext,
      count: typeof count === 'number' ? count : 5,
      studyLanguage,
    });

    res.json({
      success: true,
      questions: generatedQuestions,
    });
  } catch (error: any) {
    console.error('[API Error] /api/generate-extra-quiz:', error);
    res.status(500).json({
      success: false,
      error: sanitizeUserFacingErrorMessage(error),
    });
  }
});

// 7. Educational Podcast Episode Generator
apiRouter.post('/generate-podcast', async (req, res) => {
  try {
    const {
      studyContext,
      host1Language,
      host1LanguageCode,
      host2Language,
      host2LanguageCode,
      targetLanguage,
    } = req.body;

    const podcastEpisode = await AudioPodcastService.generateDialogueEpisode({
      studyContext,
      host1Language,
      host1LanguageCode,
      host2Language,
      host2LanguageCode,
      targetLanguage,
    });

    res.json({
      success: true,
      podcast: podcastEpisode,
    });
  } catch (error: any) {
    console.error('[API Error] /api/generate-podcast:', error);
    res.status(500).json({
      success: false,
      error: sanitizeUserFacingErrorMessage(error),
    });
  }
});

// 8. Concept Mind Map Flowchart Generator
apiRouter.post('/generate-mindmap', async (req, res) => {
  try {
    const { studyContext, layoutStyle } = req.body;
    const mindMapOutput = await ConceptDiagramService.synthesizeDiagram({
      studyContext,
      layoutStyle,
    });

    res.json({
      success: true,
      mindMap: mindMapOutput,
    });
  } catch (error: any) {
    console.error('[API Error] /api/generate-mindmap:', error);
    res.status(500).json({
      success: false,
      error: sanitizeUserFacingErrorMessage(error),
    });
  }
});

// 9. Viva Interview: Generate Next Question
const handleVivaNextQuestion = async (req: express.Request, res: express.Response) => {
  try {
    const { setup, currentTurnIndex, previousTurns, sourceContext } = req.body;
    const nextQuestion = await VivaInterviewOrchestrator.generateNextQuestion({
      setup,
      currentTurnIndex: currentTurnIndex || 0,
      previousTurns: previousTurns || [],
      sourceContext,
    });

    res.json({
      success: true,
      question: nextQuestion,
    });
  } catch (error: any) {
    console.error('[API Error] /api/viva/next-question:', error);
    res.status(500).json({
      success: false,
      error: sanitizeUserFacingErrorMessage(error),
    });
  }
};
apiRouter.post('/viva/next-question', handleVivaNextQuestion);
apiRouter.post('/viva/generate-next-question', handleVivaNextQuestion);

// 10. Viva Interview: Candidate Speech Transcription
const handleVivaTranscribe = async (req: express.Request, res: express.Response) => {
  try {
    const { audioData, mimeType, languageName, languageCode } = req.body;
    if (!audioData) {
      return res.status(400).json({ success: false, error: 'No audio waveform payload provided.' });
    }

    const transcriptResult = await VivaInterviewOrchestrator.transcribeCandidateSpeech({
      audioData,
      mimeType,
      languageName,
      languageCode,
    });

    res.json({
      success: true,
      transcript: transcriptResult,
    });
  } catch (error: any) {
    console.error('[API Error] /api/viva/transcribe-audio:', error);
    res.status(500).json({
      success: false,
      error: sanitizeUserFacingErrorMessage(error),
    });
  }
};
apiRouter.post('/viva/transcribe-audio', handleVivaTranscribe);
apiRouter.post('/viva/transcribe-answer', handleVivaTranscribe);

// 11. Viva Interview: Performance Evaluation Report
apiRouter.post('/viva/generate-report', async (req, res) => {
  try {
    const { setup, turns, durationSeconds, sourceContext } = req.body;
    const finalReport = await VivaInterviewOrchestrator.evaluateSessionAndGenerateReport({
      setup,
      turns: turns || [],
      durationSeconds: durationSeconds || 0,
      sourceContext,
    });

    res.json({
      success: true,
      report: finalReport,
    });
  } catch (error: any) {
    console.error('[API Error] /api/viva/generate-report:', error);
    res.status(500).json({
      success: false,
      error: sanitizeUserFacingErrorMessage(error),
    });
  }
});

// Explicit JSON 404 handler for unmatched routes inside apiRouter
apiRouter.all('*', (req, res) => {
  res.status(404).json({
    success: false,
    error: `API route ${req.method} ${req.originalUrl} not found on server.`,
  });
});

// Mount apiRouter under /api prefix (for standard calls like /api/process-notes)
app.use('/api', apiRouter);

// Fallback mount for Vercel environments where serverless rewrites might strip the /api prefix
app.use((req, res, next) => {
  if (req.url.startsWith('/api')) {
    return next();
  }
  const knownPrefixes = [
    '/health',
    '/process-notes',
    '/translate-study-set',
    '/compare-documents',
    '/chat',
    '/generate-extra-quiz',
    '/generate-podcast',
    '/generate-mindmap',
    '/viva',
  ];
  if (knownPrefixes.some((p) => req.url.startsWith(p))) {
    return apiRouter(req, res, next);
  }
  next();
});

export { app, apiRouter };
export default app;
