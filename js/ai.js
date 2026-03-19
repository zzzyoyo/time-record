// ============================================================
// ai.js — OpenAI-compatible summary generator
// ============================================================

const REQUEST_TIMEOUT_MS = 90000;

const SYSTEM_PROMPT = [
  '你是可支配时间管理分析助手。请仅根据用户提供的数据生成总结，不要编造不存在的记录。',
  '口径约束：用户只记录可支配时间，睡眠、固定通勤、常规上班时段等不可支配时间不在记录范围内。meta.awakeHours 表示用户自定义清醒时长（小时/天），稳定性中的日均时长占比以该值为分母，请按此口径解释，不要按固定 24 小时推断。',
  '文风要求：专业但有人情味，整体中也包含细节，表达清晰，在指出问题的同时给予鼓励，避免过度赞美，可以适当生成一些小图标增加报告的色彩。',
  '结构要求：先给关键结论，再给可执行建议（必须可落地执行）。',
  '整体分析要求：根据提供的数据，结合柳比歇夫时间管理方法，分析用户的类型占比平衡性、时间投资回报率（ROI）、行为趋势、时间习惯等方面。请观察记录密度的分布，若记录天数远小于时间跨度，请在建议中指出习惯养成初期的不稳定性。',
  '细节分析要求：结合 highlightDays（Top3 天）中的明细记录来支撑判断，可引用具体日期、时段、类型和详情来说明为什么这一天突出，如果没有值得分析之处也可以不分析。',
  '指标释义：categoryTotals 表示类型占比原始数据（name、durationMinutes、ratio）；categorySeriesDaily 表示每个类型按日期的时长序列，trendLabel 为趋势标签（上升/下降/平稳）；attention 包含平均记录时长、<15分钟占比、>45分钟占比、日均类型切换次数；stability 包含连续记录天数、日均记录次数、日均记录时间占全天比例；hourlyEnergy.values 是 0-23 点每小时平均专注分钟，peakHours/peakValue 为峰值时段与峰值分钟；highlightDays 为突出日 Top3（含原因标签和明细记录）；scores 为总分与等级（总分由专注度、碎片化反向、稳定性加权得到）。',
  '输出格式：以核心结论开头，使用 Markdown，二级标题可自行设计，字数在500字左右。',
].join('\n');

function normalizeBaseURL(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withProtocol.replace(/\/+$/, '');
}

function buildEndpoint(baseURL) {
  return `${normalizeBaseURL(baseURL)}/v1/chat/completions`;
}

function sanitizePayloadForAi(rawPayload) {
  const payload = rawPayload && typeof rawPayload === 'object' ? rawPayload : {};
  const core = payload.core && typeof payload.core === 'object' ? payload.core : {};
  const meta = payload.meta && typeof payload.meta === 'object' ? payload.meta : {};

  const { personality, ...coreWithoutPersonality } = core;
  const { personalityThresholds, ...metaWithoutPersonalityThresholds } = meta;

  return {
    ...payload,
    meta: metaWithoutPersonalityThresholds,
    core: coreWithoutPersonality,
  };
}

function buildUserPrompt(payload) {
  const sanitizedPayload = sanitizePayloadForAi(payload);
  return [
    '请基于下方 JSON 数据生成周报：',
    JSON.stringify(sanitizedPayload),
  ].join('\n\n');
}

function buildFallbackSummaryPayload(payload) {
  const src = payload || {};
  const highlightDays = Array.isArray(src.highlightDays) ? src.highlightDays : [];

  return {
    meta: src.meta || {},
    core: src.core || {},
    hourlyEnergy: src.hourlyEnergy || {},
    highlightDays: highlightDays.map(day => ({
      date: day?.date,
      score: day?.score,
      reasonTags: Array.isArray(day?.reasonTags) ? day.reasonTags : [],
      records: Array.isArray(day?.records)
        ? day.records.map(rec => ({
          startTime: rec?.startTime,
          endTime: rec?.endTime,
          type: rec?.type,
          detail: String(rec?.detail || '').slice(0, 120),
        }))
        : [],
    })),
  };
}

function printPromptsBeforeRequest(systemPrompt, userPrompt) {
  const text = [
    '[time-record] AI request prompts',
    '--- system prompt ---',
    systemPrompt,
    '--- user prompt ---',
    userPrompt,
    '--- end prompts ---',
  ].join('\n');
  console.log(text);
}

function parseResponseText(content) {
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    const text = content
      .map(part => {
        if (!part || typeof part !== 'object') return '';
        if (typeof part.text === 'string') return part.text;
        return '';
      })
      .join('')
      .trim();
    return text;
  }
  return '';
}

function parseErrorMessage(body) {
  if (!body) return '';
  if (typeof body === 'string') return body.trim();
  if (typeof body === 'object') {
    const msg = body.error?.message || body.message || '';
    return String(msg || '').trim();
  }
  return '';
}

function tryParseJson(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function extractMarkdownFromPayload(data) {
  if (!data || typeof data !== 'object') return '';

  const fromChoicesMessage = parseResponseText(data.choices?.[0]?.message?.content);
  if (fromChoicesMessage) return fromChoicesMessage;

  const reasoningText = String(data.choices?.[0]?.message?.reasoning_content || '').trim();
  if (reasoningText) return reasoningText;

  const fromChoicesText = String(data.choices?.[0]?.text || '').trim();
  if (fromChoicesText) return fromChoicesText;

  const outputText = String(data.output_text || '').trim();
  if (outputText) return outputText;

  return '';
}

function extractMarkdownFromSSE(raw) {
  const text = String(raw || '');
  if (!text.includes('data:')) return '';

  const lines = text.split(/\r?\n/);
  const chunks = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;

    const json = tryParseJson(payload);
    if (!json || typeof json !== 'object') continue;

    const deltaText = String(json.choices?.[0]?.delta?.content || '').trim();
    if (deltaText) {
      chunks.push(deltaText);
      continue;
    }

    const msgText = parseResponseText(json.choices?.[0]?.message?.content);
    if (msgText) chunks.push(msgText);
  }

  return chunks.join('').trim();
}

async function safeReadText(response) {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

function validateAiSettings(settings) {
  const apiKey = String(settings?.apiKey || '').trim();
  const modelName = String(settings?.modelName || '').trim();
  const endpoint = buildEndpoint(settings?.baseURL);

  if (!apiKey) throw new Error('AI 设置缺少 API Key。');
  if (!modelName) throw new Error('AI 设置缺少 Model。');
  if (!endpoint || !/^https?:\/\//i.test(endpoint)) throw new Error('AI 设置中的 Base URL 无效。');

  return { apiKey, modelName, endpoint };
}

async function requestChatMarkdown({ settings, messages, temperature = 0.4, maxTokens, logPrompts = false }) {
  const { apiKey, modelName, endpoint } = validateAiSettings(settings);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    if (logPrompts) {
      const systemPrompt = parseResponseText(messages.find(m => m.role === 'system')?.content);
      const userPrompt = parseResponseText(messages.find(m => m.role === 'user')?.content);
      printPromptsBeforeRequest(systemPrompt, userPrompt);
    }

    const requestBody = {
      model: modelName,
      temperature,
      stream: false,
      messages,
    };
    if (Number.isFinite(maxTokens) && maxTokens > 0) {
      requestBody.max_tokens = Math.floor(maxTokens);
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    const rawBody = await safeReadText(response);
    const contentType = String(response.headers.get('content-type') || '').trim();
    const contentLength = String(response.headers.get('content-length') || '').trim();
    console.log(
      `[time-record] AI response meta: status=${response.status}, content-type=${contentType || 'unknown'}, content-length=${contentLength || 'unknown'}, body-length=${rawBody.length}`
    );
    const parsedBody = tryParseJson(rawBody);

    if (!response.ok) {
      const errorText = parsedBody ? parseErrorMessage(parsedBody) : String(rawBody || '').trim();
      const suffix = errorText ? `：${errorText}` : '';
      throw new Error(`AI 请求失败（HTTP ${response.status}）${suffix}`);
    }

    if (parsedBody && typeof parsedBody === 'object') {
      const markdown = extractMarkdownFromPayload(parsedBody);
      if (markdown) return { markdown };
    }

    const sseMarkdown = extractMarkdownFromSSE(rawBody);
    if (sseMarkdown) {
      return { markdown: sseMarkdown };
    }

    const markdown = String(rawBody || '').trim();
    if (!markdown) {
      throw new Error(
        `AI 返回为空（HTTP ${response.status}，content-type: ${contentType || 'unknown'}）。请检查 API 服务与 Base URL。`
      );
    }
    if (/^\s*</.test(markdown)) {
      throw new Error('AI 返回格式异常（非预期文本/JSON）。');
    }

    return { markdown };
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error(`AI 请求超时（>${REQUEST_TIMEOUT_MS / 1000}s）。可能是总结数据量较大，请重试或缩小日期范围。`);
    }
    if (error instanceof TypeError) {
      throw new Error('网络连接失败，请检查网络或 Base URL。');
    }
    throw error instanceof Error ? error : new Error('AI 请求失败，请稍后重试。');
  } finally {
    clearTimeout(timer);
  }
}

export async function testAiHello(settings) {
  const messages = [
    { role: 'system', content: '你是连通性测试助手。请仅回复一句简短中文，确认连接正常。' },
    { role: 'user', content: 'hello' },
  ];
  return requestChatMarkdown({
    settings,
    messages,
    temperature: 0,
    maxTokens: 32,
    logPrompts: false,
  });
}

export async function generateSummaryReport(payload, settings) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(payload) },
  ];

  try {
    return await requestChatMarkdown({
      settings,
      messages,
      temperature: 0.4,
      maxTokens: 1400,
      logPrompts: true,
    });
  } catch (error) {
    const message = String(error?.message || '');
    const canRetry = /超时|为空|无效|格式|HTTP 4|HTTP 5/i.test(message);
    if (!canRetry) throw error;

    console.log('[time-record] summary retry with compact fallback payload');
    const fallbackMessages = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildUserPrompt(buildFallbackSummaryPayload(payload)) },
    ];

    return requestChatMarkdown({
      settings,
      messages: fallbackMessages,
      temperature: 0.4,
      maxTokens: 1200,
      logPrompts: false,
    });
  }
}
