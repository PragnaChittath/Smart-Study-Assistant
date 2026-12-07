import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { sanitizeUserFacingErrorMessage } from './server/aiClient.ts';
import { StudySetSynthesisService } from './server/services/studySetService.ts';
import { ComparativeMatrixService } from './server/services/comparisonService.ts';
import { InteractiveTutorService } from './server/services/tutorService.ts';
import { AdaptiveQuizService } from './server/services/quizService.ts';
import { AudioPodcastService } from './server/services/podcastService.ts';
import { ConceptDiagramService } from './server/services/mindmapService.ts';
import { VivaInterviewOrchestrator } from './server/services/vivaService.ts';

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '60mb' }));
app.use(express.urlencoded({ extended: true, limit: '60mb' }));

// Health Check Probe
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'online',
    timestamp: new Date().toISOString(),
    service: 'Smart Study Assistant Core Engine',
    hasGroqKey: Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim()),
  });
});

// Process Study Notes & Multi-modal Files
app.post('/api/process-notes', async (req, res) => {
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

// Translate Study Set
app.post('/api/translate-study-set', async (req, res) => {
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

// Compare Documents & Images
app.post('/api/compare-documents', async (req, res) => {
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

// Interactive AI Tutor Chat
app.post('/api/chat', async (req, res) => {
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

// Adaptive Extra Quiz Generator
app.post('/api/generate-extra-quiz', async (req, res) => {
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

// Educational Podcast Episode Generator
app.post('/api/generate-podcast', async (req, res) => {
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

// Concept Mind Map Flowchart Generator
app.post('/api/generate-mindmap', async (req, res) => {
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

// Viva Interview: Generate Next Question (supports both /api/viva/next-question and /api/viva/generate-next-question)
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
app.post('/api/viva/next-question', handleVivaNextQuestion);
app.post('/api/viva/generate-next-question', handleVivaNextQuestion);

// Viva Interview: Candidate Speech Transcription (supports both /api/viva/transcribe-audio and /api/viva/transcribe-answer)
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
app.post('/api/viva/transcribe-audio', handleVivaTranscribe);
app.post('/api/viva/transcribe-answer', handleVivaTranscribe);

// Viva Interview: Performance Evaluation Report
app.post('/api/viva/generate-report', async (req, res) => {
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

// Explicit JSON 404 handler for unmatched API routes
app.all('/api/*', (req, res) => {
  res.status(404).json({
    success: false,
    error: `API route ${req.method} ${req.originalUrl} not found on server.`,
  });
});

// Vite Middleware for Development / Static Hosting for Production
async function bootstrapServer() {
  const clientDistPath = path.join(process.cwd(), 'dist');
  const hasClientDist = fs.existsSync(path.join(clientDistPath, 'index.html'));

  if (process.env.NODE_ENV === 'production' && hasClientDist) {
    app.use(express.static(clientDistPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  } else {
    const viteInstance = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(viteInstance.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Smart Study Assistant Engine] Server active on port ${PORT}`);
  });
}

bootstrapServer();
