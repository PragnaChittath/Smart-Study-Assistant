interface GroqMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface GroqChatResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  error?: {
    message?: string;
  };
}

interface GroqEngine {
  models: {
    generateContent: (params: {
      model: string;
      contents: any;
      config?: any;
    }) => Promise<{ text?: string; rawResponse?: any }>;
  };
  interactions: {
    create: (params: {
      model: string;
      input: any;
      system_instruction?: string;
      generation_config?: {
        temperature?: number;
      };
    }) => Promise<{ output_text?: string }>;
  };
}

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';
const FALLBACK_GROQ_MODEL = 'llama-3.1-8b-instant';

let cachedGroqEngine: GroqEngine | null = null;

function getGroqApiKey(): string {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    throw new Error('GROQ_API_KEY environment variable is not configured.');
  }

  return apiKey;
}

function extractText(value: any): string {
  if (typeof value === 'string') {
    return value;
  }

  if (value == null) {
    return '';
  }

  if (Array.isArray(value)) {
    return value
      .map((item) => extractText(item))
      .filter(Boolean)
      .join('\n');
  }

  if (typeof value === 'object') {
    if (typeof value.text === 'string') {
      return value.text;
    }

    if (Array.isArray(value.parts)) {
      return value.parts
        .map((part: any) => extractText(part))
        .filter(Boolean)
        .join('\n');
    }

    if (typeof value.content === 'string') {
      return value.content;
    }
  }

  return '';
}

function convertContentsToMessages(
  contents: any,
  systemInstruction?: string
): GroqMessage[] {
  const messages: GroqMessage[] = [];

  if (systemInstruction) {
    messages.push({
      role: 'system',
      content: systemInstruction,
    });
  }

  if (typeof contents === 'string') {
    messages.push({
      role: 'user',
      content: contents,
    });

    return messages;
  }

  if (Array.isArray(contents)) {
    for (const item of contents) {
      const role =
        item?.role === 'model' || item?.role === 'assistant'
          ? 'assistant'
          : item?.role === 'system'
            ? 'system'
            : 'user';

      const content = extractText(item);

      if (content) {
        messages.push({ role, content });
      }
    }

    return messages;
  }

  const content = extractText(contents);

  if (content) {
    messages.push({
      role: 'user',
      content,
    });
  }

  return messages;
}

async function callGroq(
  model: string,
  messages: GroqMessage[],
  temperature = 0.5,
  jsonMode = false
): Promise<{ text: string; rawResponse: any }> {
  const response = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getGroqApiKey()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages,
      temperature,
      ...(jsonMode
        ? {
            response_format: {
              type: 'json_object',
            },
          }
        : {}),
    }),
  });

  const result = (await response.json()) as GroqChatResponse;

  if (!response.ok) {
    const errorMessage =
      result?.error?.message || `Groq API request failed with status ${response.status}.`;

    const error: any = new Error(errorMessage);
    error.status = response.status;
    throw error;
  }

  const text =
    result?.choices?.[0]?.message?.content?.trim() || '';

  if (!text) {
    throw new Error('Groq returned an empty response.');
  }

  return {
    text,
    rawResponse: result,
  };
}

/**
 * Groq client.
 *
 * The old acquireGeminiEngine name is retained as an alias so existing
 * imports do not immediately break during the migration.
 */
export function acquireGroqEngine(): GroqEngine {
  if (cachedGroqEngine) {
    return cachedGroqEngine;
  }

  cachedGroqEngine = {
    models: {
      generateContent: async ({ model, contents, config = {} }) => {
        const messages = convertContentsToMessages(
          contents,
          config.systemInstruction
        );

        const jsonMode =
          config.responseMimeType === 'application/json' ||
          Boolean(config.responseSchema);

        const result = await callGroq(
          model || DEFAULT_GROQ_MODEL,
          messages,
          config.temperature ?? 0.5,
          jsonMode
        );

        return {
          text: result.text,
          rawResponse: result.rawResponse,
        };
      },
    },

    interactions: {
      create: async ({
        model,
        input,
        system_instruction,
        generation_config,
      }) => {
        const messages = convertContentsToMessages(
          input,
          system_instruction
        );

        const result = await callGroq(
          model || DEFAULT_GROQ_MODEL,
          messages,
          generation_config?.temperature ?? 0.5
        );

        return {
          output_text: result.text,
        };
      },
    },
  };

  return cachedGroqEngine;
}

/**
 * Backward-compatible alias for files that still import this function.
 * It now returns the Groq client, not a Gemini client.
 */
export function acquireGeminiEngine(): GroqEngine {
  return acquireGroqEngine();
}

// In-memory tracking of models temporarily experiencing quota exhaustion.
const exhaustedModelCooldowns = new Map<string, number>();

export function markModelExhausted(
  model: string,
  cooldownDurationMs = 15 * 60 * 1000
): void {
  exhaustedModelCooldowns.set(
    model,
    Date.now() + cooldownDurationMs
  );
}

export function isModelExhausted(model: string): boolean {
  const expiry = exhaustedModelCooldowns.get(model);

  if (!expiry) {
    return false;
  }

  if (Date.now() > expiry) {
    exhaustedModelCooldowns.delete(model);
    return false;
  }

  return true;
}

export function evaluateTransientFault(fault: any): boolean {
  const faultMessage = String(fault?.message || '').toLowerCase();
  const innerCauseMessage = String(
    fault?.cause?.message || fault?.cause?.code || ''
  ).toLowerCase();

  const errorIdentifier = String(fault?.name || '').toLowerCase();

  const numericCode =
    fault?.status || fault?.code || fault?.statusCode;

  const retryableHttpStatusCodes = [
    404, 408, 429, 500, 502, 503, 504,
  ];

  if (
    typeof numericCode === 'number' &&
    retryableHttpStatusCodes.includes(numericCode)
  ) {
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
    'overloaded',
    'aborterror',
    'rate limit',
    'server error',
  ];

  return faultSignatures.some(
    (signature) =>
      faultMessage.includes(signature) ||
      innerCauseMessage.includes(signature) ||
      errorIdentifier.includes(signature)
  );
}

export function isQuotaExhaustionFault(fault: any): boolean {
  const faultMessage = String(fault?.message || '').toLowerCase();
  const innerCauseMessage = String(
    fault?.cause?.message || fault?.cause?.code || ''
  ).toLowerCase();

  return (
    faultMessage.includes('quota') ||
    faultMessage.includes('resource_exhausted') ||
    faultMessage.includes('429') ||
    faultMessage.includes('rate limit') ||
    innerCauseMessage.includes('quota') ||
    fault?.status === 429 ||
    fault?.code === 429
  );
}

export function sanitizeUserFacingErrorMessage(err: any): string {
  const raw = String(err?.message || '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('resource_exhausted')
  ) {
    return 'The AI request limit has been reached. Please try again later.';
  }

  if (
    lower.includes('503') ||
    lower.includes('high demand') ||
    lower.includes('unavailable')
  ) {
    return 'The AI service is temporarily unavailable. Please try again in a moment.';
  }

  if (
    lower.includes('fetch failed') ||
    lower.includes('network') ||
    lower.includes('econnreset')
  ) {
    return 'A temporary network error occurred while communicating with the AI service. Please retry.';
  }

  if (lower.includes('groq_api_key')) {
    return 'Groq API credentials are not configured in the server environment.';
  }

  if (lower.includes('401') || lower.includes('unauthorized')) {
    return 'The Groq API key is invalid or unauthorized. Please check the server environment settings.';
  }

  return raw || 'An unexpected error occurred while processing your request.';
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

function parseJsonResponse<T>(text: string): T | undefined {
  const cleanText = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    return JSON.parse(cleanText) as T;
  } catch {
    const jsonMatch = cleanText.match(/([\{\[][\s\S]*[\}\]])/);

    if (jsonMatch) {
      try {
        return JSON.parse(jsonMatch[1]) as T;
      } catch {
        return undefined;
      }
    }

    return undefined;
  }
}

export async function executeResilientModelCall<T = any>(
  engine: GroqEngine,
  specProducer: (
    modelCode: string,
    useStrictSchema?: boolean
  ) => ModelInvocationSpec,
  primaryCandidate = DEFAULT_GROQ_MODEL,
  alternateCandidates = [FALLBACK_GROQ_MODEL]
): Promise<InvocationResult<T>> {
  const rawPipeline = Array.from(
    new Set([primaryCandidate, ...alternateCandidates])
  );

  const modelPipeline = [...rawPipeline].sort(
    (a, b) =>
      Number(isModelExhausted(a)) -
      Number(isModelExhausted(b))
  );

  let accumulatedFault: any = null;

  for (const targetModel of modelPipeline) {
    for (const useStrict of [true, false]) {
      try {
        const invocationSpec = specProducer(
          targetModel,
          useStrict
        );

        const configToUse = {
          ...(invocationSpec.config || {}),
        };

        if (!useStrict && configToUse.responseSchema) {
          delete configToUse.responseSchema;
        }

        const modelOutput = await engine.models.generateContent({
          model: targetModel,
          contents: invocationSpec.contents,
          config: configToUse,
        });

        const responseText = modelOutput.text || '';
        const jsonPayload = parseJsonResponse<T>(responseText);

        return {
          response: modelOutput,
          resolvedModel: targetModel,
          parsedJson: jsonPayload,
        };
      } catch (invocationError: any) {
        accumulatedFault = invocationError;

        if (isQuotaExhaustionFault(invocationError)) {
          markModelExhausted(targetModel);
          break;
        }

        if (!evaluateTransientFault(invocationError)) {
          throw invocationError;
        }

        await new Promise((resolve) =>
          setTimeout(resolve, 300)
        );
      }
    }
  }

  throw (
    accumulatedFault ||
    new Error(
      'All Groq model attempts failed to generate a response.'
    )
  );
}

/**
 * Groq-based conversational and interactive tutoring.
 */
export async function executeInteractionCall(
  engine: GroqEngine,
  params: {
    input: any;
    systemInstruction?: string;
    temperature?: number;
    primaryModel?: string;
    fallbackModels?: string[];
  }
): Promise<string> {
  const rawModels = [
    params.primaryModel || DEFAULT_GROQ_MODEL,
    ...(params.fallbackModels || [FALLBACK_GROQ_MODEL]),
  ];

  const targetModels = Array.from(new Set(rawModels)).sort(
    (a, b) =>
      Number(isModelExhausted(a)) -
      Number(isModelExhausted(b))
  );

  let lastError: any = null;

  for (const model of targetModels) {
    try {
      const interaction = await engine.interactions.create({
        model,
        input: params.input,
        system_instruction: params.systemInstruction,
        generation_config: {
          temperature: params.temperature ?? 0.5,
        },
      });

      if (interaction.output_text) {
        return interaction.output_text;
      }
    } catch (error: any) {
      lastError = error;

      if (isQuotaExhaustionFault(error)) {
        markModelExhausted(model);
      }

      if (!evaluateTransientFault(error)) {
        throw error;
      }
    }
  }

  throw (
    lastError ||
    new Error(
      'Failed to generate a response using the available Groq models.'
    )
  );
}
