const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';

export class ComparativeMatrixService {
  public static async executeComparison(payload: {
    studyContext: any;
    focus?: string;
  }) {
    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
      throw new Error('GROQ_API_KEY is not configured.');
    }

    const { studyContext, focus } = payload;

    const summaryStr =
      typeof studyContext?.summary === 'string'
        ? studyContext.summary
        : studyContext?.summary?.highLevelOverview || '';

    const sourceFiles = Array.isArray(studyContext?.sourceFiles)
      ? studyContext.sourceFiles
      : [];

    const sourceContextText = `Title: ${studyContext?.title || 'Study Material'}

Sources: ${sourceFiles.join(', ') || 'Uploaded Materials'}

Summary Excerpt:
${summaryStr}

Raw Context Excerpt:
${String(studyContext?.rawTextSnippet || '').slice(0, 10000)}`;

    const prompt = `You are a senior academic peer reviewer and comparative document analyst.

Perform a rigorous comparative analysis of the provided study materials.

${focus ? `SPECIFIC FOCUS:\n${focus}\n` : ''}

ANALYSIS REQUIREMENTS:

1. Executive Overview: Explain how the documents relate, corroborate each other, build sequentially, or present alternative methodologies.
2. Key Similarities: Identify 4 to 8 shared principles, overlapping concepts, or matching conclusions.
3. Distinct Differences: Identify 4 to 8 differences in scope, methods, derivations, or emphasis.
4. Contradictions: Identify explicit conflicting statements. Attribute each statement to its source. Do not invent contradictions if none exist.
5. Markdown Comparison Table: Include columns for Dimension / Criterion, Source A Perspective, Source B Perspective, and Synthesis / Resolution.
6. Synthesized Takeaway: Provide actionable guidance integrating the available perspectives.

IMPORTANT:
- Base conclusions only on the supplied material.
- Do not invent source names, quotations, or facts.
- If only one source is available, clearly state that a full two-source comparison is limited.
- Distinguish actual contradictions from differences in emphasis.

SOURCE MATERIALS:
${sourceContextText}

Return valid JSON only with this structure:
{
  "title": "Comparative Analysis",
  "overview": "Detailed executive synthesis",
  "comparedFiles": ["Source Document A", "Source Document B"],
  "keySimilarities": ["Similarity 1"],
  "distinctDifferences": ["Difference 1"],
  "contradictingStatements": [
    {
      "claim": "The point of dispute",
      "sourceA": {
        "sourceName": "Document 1",
        "statement": "Assertion in document 1"
      },
      "sourceB": {
        "sourceName": "Document 2",
        "statement": "Assertion in document 2"
      },
      "analysis": "Reconciliation insight"
    }
  ],
  "markdownTable": "| Dimension | Source A | Source B | Synthesis |\\n|---|---|---|---|",
  "synthesizedTakeaway": "Unified takeaway summary"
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
            content:
              'You are an academic comparative analyst. Return accurate JSON only.',
          },
          {
            role: 'user',
            content: prompt,
          },
        ],
        temperature: 0.3,
        response_format: { type: 'json_object' },
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `Groq comparison failed (${response.status}): ${errorText}`
      );
    }

    const result = await response.json();
    const content = result.choices?.[0]?.message?.content;

    if (!content) {
      throw new Error('Groq returned an empty comparison response.');
    }

    let raw: any;

    try {
      raw = JSON.parse(content);
    } catch {
      throw new Error('Groq returned invalid JSON for comparison.');
    }

    return {
      title:
        raw.title ||
        `Comparative Analysis: ${studyContext?.title || 'Documents'}`,

      overview:
        raw.overview ||
        'Detailed comparative synthesis across sources.',

      comparedFiles:
        Array.isArray(raw.comparedFiles) && raw.comparedFiles.length > 0
          ? raw.comparedFiles
          : sourceFiles.length > 0
            ? sourceFiles
            : ['Source Document A', 'Source Document B'],

      keySimilarities: Array.isArray(raw.keySimilarities)
        ? raw.keySimilarities
        : [],

      distinctDifferences: Array.isArray(raw.distinctDifferences)
        ? raw.distinctDifferences
        : [],

      contradictingStatements: Array.isArray(raw.contradictingStatements)
        ? raw.contradictingStatements
        : [],

      markdownTable:
        raw.markdownTable ||
        '| Criterion | Source A | Source B | Synthesis |\n|---|---|---|---|',

      synthesizedTakeaway:
        raw.synthesizedTakeaway ||
        'Both documents contribute complementary insights into the subject matter.',

      generatedAt: new Date().toISOString(),
    };
  }
}
