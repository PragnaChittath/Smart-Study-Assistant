// Groq OpenAI-compatible AI Client for Smart Study Assistant
import dotenv from 'dotenv';
dotenv.config();

const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_AUDIO_TRANSCRIPTIONS_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

export const DEFAULT_GROQ_PRIMARY_MODEL = 'llama-3.3-70b-versatile';
export const DEFAULT_GROQ_FALLBACK_MODELS = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
  'allam-2-7b',
];
export const DEFAULT_GROQ_VISION_MODELS = [
  'qwen/qwen3.8-27b',
  'llama-3.2-11b-vision-preview',
  'llama-3.2-90b-vision-preview',
];

// 25MB max audio file size limit for Groq Whisper API
export const MAX_AUDIO_FILE_BYTES = 25 * 1024 * 1024;

// Audio formats supported by Groq Whisper
export const SUPPORTED_AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'webm', 'ogg', 'flac', 'mp4', 'mpeg', 'mpga', 'aac'];
export const SUPPORTED_AUDIO_MIME_PREFIXES = [
  'audio/webm',
  'audio/mp3',
  'audio/mpeg',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/m4a',
  'audio/mp4',
  'audio/x-m4a',
  'audio/ogg',
  'audio/flac',
  'audio/aac',
];

/**
 * Resolves legacy Gemini or alternative model identifiers into valid Groq models.
 */
export function resolveGroqModel(modelName?: string): string {
  if (!modelName) return DEFAULT_GROQ_PRIMARY_MODEL;

  const normalized = modelName.toLowerCase();

  // If already recognized as one of the active Groq models
  if (
    normalized.includes('gpt-oss') ||
    normalized.includes('qwen') ||
    normalized.includes('allam') ||
    normalized.includes('llama') ||
    normalized.includes('mixtral') ||
    normalized.includes('gemma') ||
    normalized.includes('whisper')
  ) {
    return modelName;
  }

  // Legacy mappings for audio transcription
  if (normalized.includes('transcribe') || normalized.includes('audio')) {
    return 'whisper-large-v3';
  }

  // Legacy mappings for vision / image processing
  if (normalized.includes('vision') || normalized.includes('image')) {
    return 'qwen/qwen3.8-27b';
  }

  // Fast / lightweight model mapping -> use fast available Groq model
  if (normalized.includes('lite') || normalized.includes('instant') || normalized.includes('small')) {
    return 'openai/gpt-oss-20b';
  }

  return DEFAULT_GROQ_PRIMARY_MODEL;
}

// In-memory tracking of models temporarily experiencing quota / rate-limit exhaustion
const exhaustedModelCooldowns = new Map<string, number>();

export function markModelExhausted(model: string, cooldownDurationMs = 15 * 60 * 1000): void {
  exhaustedModelCooldowns.set(model, Date.now() + cooldownDurationMs);
}

export function isModelExhausted(model: string): boolean {
  const expiry = exhaustedModelCooldowns.get(model);
  if (!expiry) return false;
  if (Date.now() > expiry) {
    exhaustedModelCooldowns.delete(model);
    return false;
  }
  return true;
}

export function evaluateTransientFault(fault: any): boolean {
  const faultMessage = String(fault?.message || '').toLowerCase();
  const innerCauseMessage = String(fault?.cause?.message || fault?.cause?.code || '').toLowerCase();
  const errorIdentifier = String(fault?.name || '').toLowerCase();
  const numericCode = fault?.status || fault?.code || fault?.statusCode;

  const retryableHttpStatusCodes = [404, 429, 500, 502, 503, 504];
  if (typeof numericCode === 'number' && retryableHttpStatusCodes.includes(numericCode)) {
    return true;
  }

  const faultSignatures = [
    '404',
    'not found',
    '503',
    '429',
    '500',
    '502',
    '504',
    'fetch failed',
    'network',
    'econnreset',
    'etimedout',
    'enotfound',
    'socket',
    'high demand',
    'unavailable',
    'resource_exhausted',
    'quota',
    'rate limit',
    'rate_limit',
    'tokens_per_minute',
    'requests_per_minute',
    'overloaded',
    'aborterror',
  ];

  for (const sig of faultSignatures) {
    if (
      faultMessage.includes(sig) ||
      innerCauseMessage.includes(sig) ||
      errorIdentifier.includes(sig)
    ) {
      return true;
    }
  }

  return false;
}

export function isQuotaExhaustionFault(fault: any): boolean {
  const faultMessage = String(fault?.message || '').toLowerCase();
  const innerCauseMessage = String(fault?.cause?.message || fault?.cause?.code || '').toLowerCase();
  const statusStr = String(fault?.status || '').toLowerCase();
  const faultType = String(fault?.type || '').toLowerCase();

  return (
    faultMessage.includes('quota') ||
    faultMessage.includes('resource_exhausted') ||
    faultMessage.includes('rate limit') ||
    faultMessage.includes('rate_limit') ||
    faultMessage.includes('429') ||
    faultType.includes('rate_limit') ||
    faultType.includes('tokens') ||
    innerCauseMessage.includes('quota') ||
    statusStr.includes('resource_exhausted') ||
    fault?.status === 429 ||
    fault?.code === 429 ||
    fault?.code === 'rate_limit_exceeded'
  );
}

export function isModelUnavailableFault(fault: any): boolean {
  const faultMessage = String(fault?.message || '').toLowerCase();
  const faultType = String(fault?.type || '').toLowerCase();
  const code = String(fault?.code || '').toLowerCase();

  return (
    faultMessage.includes('does not exist') ||
    faultMessage.includes('do not have access') ||
    faultMessage.includes('not found') ||
    faultMessage.includes('model_not_found') ||
    faultMessage.includes('invalid_model') ||
    faultType.includes('model_not_found') ||
    code.includes('model_not_found')
  );
}

export function sanitizeUserFacingErrorMessage(err: any): string {
  const raw = String(err?.message || '');

  if (raw.includes('GROQ_API_KEY')) {
    return 'Groq API credential is not configured in server environment settings (GROQ_API_KEY).';
  }
  if (raw.includes('404') || raw.includes('not found') || raw.includes('NOT_FOUND')) {
    return 'The Groq AI engine endpoint was momentarily unavailable. The service has automatically refreshed its pipeline.';
  }
  if (raw.includes('503') || raw.includes('high demand') || raw.includes('UNAVAILABLE') || raw.includes('service_unavailable')) {
    return 'The Groq AI cluster is momentarily experiencing high server volume. Please retry in a moment.';
  }
  if (
    raw.includes('429') ||
    raw.includes('rate_limit_exceeded') ||
    raw.includes('rate limit') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('quota')
  ) {
    return 'Groq AI request limit reached. The system is transitioning to fallback capacity.';
  }
  if (raw.includes('fetch failed') || raw.includes('network') || raw.includes('ECONNRESET')) {
    return 'A transient network disruption occurred while communicating with the Groq API. Please retry.';
  }

  return raw || 'An unexpected error occurred while processing educational materials.';
}

export interface ModelInvocationSpec {
  contents: any;
  config?: any;
}

export interface InvocationResult<T = any> {
  response: any;
  resolvedModel: string;
  parsedJson?: T;
}

/**
 * Converts part structures (text, inlineData base64) into OpenAI-compatible message content.
 */
function convertPartsToContent(parts: any[]): { content: any; hasImage: boolean } {
  const hasImage = parts.some(
    (p: any) => p?.inlineData?.mimeType?.startsWith('image/') && p?.inlineData?.data
  );

  if (!hasImage) {
    const textPieces: string[] = [];
    for (const part of parts) {
      if (!part) continue;
      if (typeof part === 'string') {
        textPieces.push(part);
      } else if (typeof part.text === 'string') {
        textPieces.push(part.text);
      } else if (part.inlineData?.data) {
        try {
          const decoded = Buffer.from(part.inlineData.data, 'base64').toString('utf-8');
          textPieces.push(decoded);
        } catch {
          // Non-text binary skipped from raw text aggregation
        }
      }
    }
    return { content: textPieces.join('\n\n'), hasImage: false };
  }

  // Multimodal content array for Groq vision models (llama-3.2-11b-vision-preview / llama-3.2-90b-vision-preview)
  const contentArray: any[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (typeof part === 'string') {
      contentArray.push({ type: 'text', text: part });
    } else if (typeof part.text === 'string') {
      contentArray.push({ type: 'text', text: part.text });
    } else if (part.inlineData?.data) {
      const mime = (part.inlineData.mimeType || 'image/jpeg').toLowerCase();
      const cleanData = part.inlineData.data.replace(/^data:[^;]+;base64,/, '');
      if (mime.startsWith('image/')) {
        contentArray.push({
          type: 'image_url',
          image_url: {
            url: `data:${mime};base64,${cleanData}`,
          },
        });
      } else {
        try {
          const decoded = Buffer.from(cleanData, 'base64').toString('utf-8');
          contentArray.push({ type: 'text', text: decoded });
        } catch {
          // ignore
        }
      }
    }
  }

  return { content: contentArray, hasImage: true };
}

/**
 * Normalizes diverse prompt input shapes into OpenAI-compatible messages for Groq.
 */
export function convertToGroqMessages(
  contents: any,
  systemInstruction?: string
): { messages: Array<{ role: 'system' | 'user' | 'assistant'; content: any }>; hasImage: boolean } {
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: any }> = [];
  let containsImage = false;

  if (systemInstruction && typeof systemInstruction === 'string' && systemInstruction.trim()) {
    messages.push({
      role: 'system',
      content: systemInstruction.trim(),
    });
  }

  if (typeof contents === 'string') {
    messages.push({
      role: 'user',
      content: contents,
    });
    return { messages, hasImage: false };
  }

  if (Array.isArray(contents)) {
    for (const item of contents) {
      if (!item) continue;
      if (typeof item === 'string') {
        messages.push({ role: 'user', content: item });
      } else if (item.role) {
        const rawRole = String(item.role).toLowerCase();
        const role: 'system' | 'user' | 'assistant' =
          rawRole === 'model' || rawRole === 'assistant'
            ? 'assistant'
            : rawRole === 'system'
            ? 'system'
            : 'user';

        if (typeof item.content === 'string') {
          messages.push({ role, content: item.content });
        } else if (Array.isArray(item.parts)) {
          const { content, hasImage } = convertPartsToContent(item.parts);
          if (hasImage) containsImage = true;
          messages.push({ role, content });
        } else if (item.text) {
          messages.push({ role, content: item.text });
        }
      } else if (item.text) {
        messages.push({ role: 'user', content: item.text });
      }
    }
    return { messages, hasImage: containsImage };
  }

  if (contents && typeof contents === 'object') {
    if (Array.isArray(contents.parts)) {
      const { content, hasImage } = convertPartsToContent(contents.parts);
      messages.push({ role: 'user', content });
      return { messages, hasImage };
    }
    if (typeof contents.text === 'string') {
      messages.push({ role: 'user', content: contents.text });
      return { messages, hasImage: false };
    }
  }

  messages.push({
    role: 'user',
    content: JSON.stringify(contents),
  });
  return { messages, hasImage: false };
}

/**
 * Calls Groq's Chat Completions API with OpenAI-compatible JSON payload.
 */
async function callGroqChatCompletions(args: {
  apiKey: string;
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: any }>;
  temperature?: number;
  useJsonFormat?: boolean;
}): Promise<{ text: string; raw: any }> {
  const { apiKey, model, messages, temperature, useJsonFormat } = args;

  const payload: any = {
    model,
    messages: [...messages],
    temperature: typeof temperature === 'number' ? temperature : 0.4,
  };

  if (useJsonFormat) {
    // Ensure the word "json" appears in prompt to satisfy json_object format requirements
    const hasJsonWord = messages.some((m) =>
      typeof m.content === 'string'
        ? /json/i.test(m.content)
        : Array.isArray(m.content)
        ? m.content.some((c: any) => /json/i.test(c?.text || ''))
        : false
    );
    if (!hasJsonWord) {
      payload.messages.unshift({
        role: 'system',
        content: 'You must respond with a valid JSON object.',
      });
    }
    payload.response_format = { type: 'json_object' };
  }

  const response = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': 'SmartStudyAssistant/1.0',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => null);
    const message =
      errBody?.error?.message ||
      `Groq API request failed with status ${response.status}: ${response.statusText}`;

    const fault: any = new Error(message);
    fault.status = response.status;
    fault.code = errBody?.error?.code || response.status;
    fault.type = errBody?.error?.type;
    throw fault;
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content || '';

  return { text, raw: data };
}

/**
 * Transcribes audio base64 data using Groq's Whisper API with validation for format, file size, and language.
 */
export async function transcribeAudioBase64(
  base64Audio: string,
  mimeType = 'audio/webm',
  languageHint?: string,
  fileName?: string
): Promise<string> {
  const cleanBase64 = base64Audio.replace(/^data:[^;]+;base64,/, '');
  const byteLength = Math.floor((cleanBase64.length * 3) / 4);

  // Validate maximum audio size (25MB)
  if (byteLength > MAX_AUDIO_FILE_BYTES) {
    const sizeInMb = (byteLength / (1024 * 1024)).toFixed(1);
    throw new Error(
      `Audio recording (${sizeInMb}MB) exceeds the 25MB limit supported for Groq Whisper transcription. Please trim or compress the recording.`
    );
  }

  const normalizedMime = (mimeType || '').toLowerCase();
  const rawFileName = (fileName || '').toLowerCase();

  // Validate format
  const isSupportedMime = SUPPORTED_AUDIO_MIME_PREFIXES.some((prefix) => normalizedMime.includes(prefix));
  const isSupportedExt = SUPPORTED_AUDIO_EXTENSIONS.some((ext) => rawFileName.endsWith(`.${ext}`));

  if (!isSupportedMime && !isSupportedExt && normalizedMime !== '' && normalizedMime !== 'application/octet-stream') {
    throw new Error(
      `Unsupported audio format (${mimeType}). Supported audio formats for transcription are MP3, WAV, M4A, WEBM, OGG, and FLAC.`
    );
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY environment variable is not configured.');
  }

  // Derive target file extension
  let resolvedExtension = 'webm';
  if (normalizedMime.includes('wav') || rawFileName.endsWith('.wav')) resolvedExtension = 'wav';
  else if (normalizedMime.includes('mp3') || normalizedMime.includes('mpeg') || rawFileName.endsWith('.mp3')) resolvedExtension = 'mp3';
  else if (normalizedMime.includes('m4a') || rawFileName.endsWith('.m4a')) resolvedExtension = 'm4a';
  else if (normalizedMime.includes('ogg') || rawFileName.endsWith('.ogg')) resolvedExtension = 'ogg';
  else if (normalizedMime.includes('flac') || rawFileName.endsWith('.flac')) resolvedExtension = 'flac';

  const buffer = Buffer.from(cleanBase64, 'base64');
  const blob = new Blob([buffer], { type: mimeType || `audio/${resolvedExtension}` });

  const formData = new FormData();
  formData.append('file', blob, `recording.${resolvedExtension}`);
  formData.append('model', 'whisper-large-v3');
  formData.append('response_format', 'json');

  if (languageHint && typeof languageHint === 'string' && languageHint.length >= 2) {
    const isoCode = languageHint.trim().slice(0, 2).toLowerCase();
    formData.append('language', isoCode);
  }

  const response = await fetch(GROQ_AUDIO_TRANSCRIPTIONS_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => null);
    const message =
      errBody?.error?.message ||
      `Groq Audio API request failed with status ${response.status}: ${response.statusText}`;
    const fault: any = new Error(message);
    fault.status = response.status;
    fault.code = errBody?.error?.code || response.status;
    throw fault;
  }

  const data = await response.json();
  return data?.text?.trim() || '';
}

/**
 * Groq Engine representation providing compatibility for services that call aiEngine directly.
 */
export class GroqEngine {
  public apiKey: string;
  public models: {
    generateContent: (args: {
      model?: string;
      contents: any;
      config?: any;
    }) => Promise<{ text: string; raw: any }>;
  };

  constructor(apiKey?: string) {
    this.apiKey = apiKey || (process.env.GROQ_API_KEY || '');
    this.models = {
      generateContent: async (args: {
        model?: string;
        contents: any;
        config?: any;
      }): Promise<{ text: string; raw: any }> => {
        // Detect audio transcription requests
        const audioPart = Array.isArray(args.contents?.parts)
          ? args.contents.parts.find(
              (p: any) =>
                p?.inlineData?.mimeType?.startsWith('audio/') ||
                p?.inlineData?.mimeType?.includes('audio')
            )
          : null;

        if (audioPart && audioPart.inlineData?.data) {
          const text = await transcribeAudioBase64(
            audioPart.inlineData.data,
            audioPart.inlineData.mimeType || 'audio/webm'
          );
          return { text, raw: { text } };
        }

        const resolvedModel = resolveGroqModel(args.model);
        const { messages, hasImage } = convertToGroqMessages(
          args.contents,
          args.config?.systemInstruction
        );

        const modelToUse = hasImage ? 'qwen/qwen3.8-27b' : resolvedModel;
        return callGroqChatCompletions({
          apiKey: this.apiKey,
          model: modelToUse,
          messages,
          temperature: args.config?.temperature,
          useJsonFormat: args.config?.responseMimeType === 'application/json',
        });
      },
    };
  }
}

let cachedAiClient: GroqEngine | null = null;

export function acquireGroqEngine(): GroqEngine {
  if (cachedAiClient) {
    return cachedAiClient;
  }

  const secretToken = process.env.GROQ_API_KEY;
  if (!secretToken) {
    throw new Error('GROQ_API_KEY environment variable is not configured.');
  }

  cachedAiClient = new GroqEngine(secretToken);
  return cachedAiClient;
}

/**
 * Preserved export alias for backward-compatibility with services that import acquireGeminiEngine.
 */
export function acquireGeminiEngine(): GroqEngine {
  return acquireGroqEngine();
}

/**
 * Executes a resilient model call using Groq Chat Completions API with fallback cascading and robust JSON extraction.
 * Automatically chooses Groq vision models (llama-3.2-11b-vision-preview / llama-3.2-90b-vision-preview) when images are present.
 */
export async function executeResilientModelCall<T = any>(
  _engine: any,
  specProducer: (modelCode: string, useStrictSchema?: boolean) => ModelInvocationSpec,
  primaryCandidate = DEFAULT_GROQ_PRIMARY_MODEL,
  alternateCandidates = DEFAULT_GROQ_FALLBACK_MODELS
): Promise<InvocationResult<T>> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY environment variable is not configured.');
  }

  const mappedPrimary = resolveGroqModel(primaryCandidate);
  const mappedAlternates = (alternateCandidates || []).map(resolveGroqModel);

  // Probe the first spec to check if multimodal images are present
  const probeSpec = specProducer(mappedPrimary, true);
  const probeResult = convertToGroqMessages(probeSpec.contents, probeSpec.config?.systemInstruction);
  const isMultimodalImage = probeResult.hasImage;

  // Build model pipeline based on whether request has visual image inputs
  let rawPipeline: string[];
  if (isMultimodalImage) {
    rawPipeline = Array.from(new Set([...DEFAULT_GROQ_VISION_MODELS]));
  } else {
    rawPipeline = Array.from(
      new Set([DEFAULT_GROQ_PRIMARY_MODEL, mappedPrimary, ...mappedAlternates, ...DEFAULT_GROQ_FALLBACK_MODELS])
    );
  }

  // Prioritize models that are not currently marked in quota cooldown
  const modelPipeline = [...rawPipeline].sort((a, b) => {
    const aExhausted = isModelExhausted(a) ? 1 : 0;
    const bExhausted = isModelExhausted(b) ? 1 : 0;
    return aExhausted - bExhausted;
  });

  let accumulatedFault: any = null;

  for (let targetModel of modelPipeline) {
    for (const useStrict of [true, false]) {
      try {
        const invocationSpec = specProducer(targetModel, useStrict);
        const configToUse = { ...(invocationSpec.config || {}) };
        if (!useStrict && configToUse.responseSchema) {
          delete configToUse.responseSchema;
        }

        const { messages, hasImage } = convertToGroqMessages(
          invocationSpec.contents,
          configToUse.systemInstruction
        );

        // If multimodal image content is detected, route to a vision-capable Groq model
        if (hasImage && !targetModel.includes('vision') && !targetModel.includes('qwen')) {
          targetModel = 'qwen/qwen3.8-27b';
        }

        const useJson =
          useStrict &&
          (configToUse.responseMimeType === 'application/json' ||
            Boolean(configToUse.responseSchema));

        const modelOutput = await callGroqChatCompletions({
          apiKey,
          model: targetModel,
          messages,
          temperature: configToUse.temperature,
          useJsonFormat: useJson,
        });

        let jsonPayload: T | undefined = undefined;
        if (modelOutput.text) {
          try {
            const cleanText = modelOutput.text
              .replace(/^```json\s*/i, '')
              .replace(/^```\s*/i, '')
              .replace(/```\s*$/i, '')
              .trim();
            jsonPayload = JSON.parse(cleanText);
          } catch {
            const jsonMatch =
              modelOutput.text.match(/```json\s*([\s\S]*?)\s*```/i) ||
              modelOutput.text.match(/([\{\[][\s\S]*[\}\]])/);
            if (jsonMatch) {
              try {
                jsonPayload = JSON.parse(jsonMatch[1]);
              } catch {
                // Lenient fallback continue
              }
            }
          }
        }

        if (jsonPayload !== undefined) {
          return {
            response: modelOutput,
            resolvedModel: targetModel,
            parsedJson: jsonPayload,
          };
        }

        if (modelOutput.text) {
          return {
            response: modelOutput,
            resolvedModel: targetModel,
            parsedJson: jsonPayload,
          };
        }
      } catch (invocationError: any) {
        accumulatedFault = invocationError;

        if (isQuotaExhaustionFault(invocationError) || isModelUnavailableFault(invocationError)) {
          // Model hit rate limit or is unavailable: mark it so subsequent calls skip it
          markModelExhausted(targetModel);
          // Proceed to next model in pipeline immediately
          break;
        }

        const canRetry = evaluateTransientFault(invocationError);
        if (!canRetry) {
          // Try next model in pipeline
          break;
        }

        // Brief delay before trying next pass
        await new Promise((res) => setTimeout(res, 300));
      }
    }
  }

  throw accumulatedFault || new Error('All candidate model pipelines exhausted without completion.');
}

/**
 * Interactions / Chat call implementation for conversational tutoring using Groq Chat Completions.
 */
export async function executeInteractionCall(
  _engine: any,
  params: {
    input: any;
    systemInstruction?: string;
    temperature?: number;
    primaryModel?: string;
    fallbackModels?: string[];
  }
): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY environment variable is not configured.');
  }

  const mappedPrimary = resolveGroqModel(params.primaryModel);
  const mappedAlternates = (params.fallbackModels || []).map(resolveGroqModel);

  const rawModels = Array.from(
    new Set([DEFAULT_GROQ_PRIMARY_MODEL, mappedPrimary, ...mappedAlternates, ...DEFAULT_GROQ_FALLBACK_MODELS])
  );

  const targetModels = rawModels.sort((a, b) => {
    const aExhausted = isModelExhausted(a) ? 1 : 0;
    const bExhausted = isModelExhausted(b) ? 1 : 0;
    return aExhausted - bExhausted;
  });

  const { messages, hasImage } = convertToGroqMessages(params.input, params.systemInstruction);

  let lastError: any = null;

  for (let model of targetModels) {
    if (hasImage && !model.includes('vision') && !model.includes('qwen')) {
      model = 'qwen/qwen3.8-27b';
    }

    try {
      const output = await callGroqChatCompletions({
        apiKey,
        model,
        messages,
        temperature: params.temperature ?? 0.5,
        useJsonFormat: false,
      });

      if (output.text) {
        return output.text.trim();
      }
    } catch (err: any) {
      lastError = err;
      if (isQuotaExhaustionFault(err) || isModelUnavailableFault(err)) {
        markModelExhausted(model);
      }
    }
  }

  throw lastError || new Error('Failed to generate response across Groq interaction pipelines.');
}
