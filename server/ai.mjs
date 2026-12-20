import { Buffer } from 'node:buffer';

function diagramPrompt(theme) {
  const ink = theme === 'dark' ? '#ffffff' : '#000000';
  return `Generate an aligned diagram on a ${theme} canvas. Return only JSON {"objects":[...]}.
Use rect (left, top, width, height), circle (left, top, radius), text (left, top, text, fontSize), line (x1,y1,x2,y2), or path (path string).
Coordinates are pixels from top left. Use transparent shapes with colorful outlines, ${ink} labels and ${ink} connectors. Use hex colors. Keep under 200 objects.`;
}

async function generate(env, {mode, prompt, context, theme}, request) {
  const chat = mode === 'chat';
  const key = chat ? env.COHERE_API_KEY : env.GEMINI_API_KEY;
  if (!key) return [503, 'AI is not configured on this server.'];
  const text = 'Canvas summary: ' + context + '\nRequest: ' + prompt;
  const url = chat ? 'https://api.cohere.com/v2/chat'
    : 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(env.GEMINI_MODEL || 'gemini-3-flash-preview') + ':generateContent';
  const body = chat ? {
    model: env.COHERE_MODEL || 'command-a-03-2025',
    messages: [{ role: 'system', content: 'You are SketchSpark AI. Help with diagrams concisely.' },
      { role: 'user', content: text }],
    max_tokens: 300, temperature: 0.3,
  } : {
    systemInstruction: { parts: [{ text: diagramPrompt(theme) }] },
    contents: [{ role: 'user', parts: [{ text }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 8192, responseMimeType: 'application/json' },
  };
  const response = await request(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
    headers: { 'Content-Type': 'application/json', ...(chat
      ? { Authorization: 'Bearer ' + key } : { 'x-goog-api-key': key }) },
    body: JSON.stringify(body),
  });
  if (response.status === 429) return [429, 'Please wait before trying again.'];
  if (!response.ok) return [502, 'AI service unavailable.'];
  const data = await response.json();
  const parts = chat ? data.message?.content : data.candidates?.[0]?.content?.parts;
  const result = parts?.map(part => part.text).join('\n').trim();
  return result ? [200, result] : [502, 'Empty response from AI.'];
}

export function createAI(env, request = fetch) {
  const usage = new Map();
  let minute, total = 0;
  return async (req, res, next) => {
    if (req.url !== '/api/ai') return next();
    const send = (status, text) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ text }));
    };
    const host = req.headers.host || '';
    const origin = env.APP_ORIGIN || (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) && 'http://' + host);
    if (!origin || req.headers.origin !== origin) return send(403, 'Forbidden');
    if (req.method !== 'POST') return send(405, 'POST required');
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return send(415, 'JSON required');
    const now = Math.floor(Date.now() / 60000);
    if (minute !== now) { usage.clear(); minute = now; total = 0; }
    const ip = req.socket.remoteAddress;
    const count = usage.get(ip) || 0;
    if (count >= 10 || total >= 60) return send(429, 'Please wait before trying again.');
    usage.set(ip, count + 1);
    total++;
    let input;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 32768) return send(413, 'Request too large');
        chunks.push(chunk);
      }
      input = JSON.parse(Buffer.concat(chunks).toString());
      if (!['generate', 'chat'].includes(input.mode) || !['dark', 'light'].includes(input.theme)
        || typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 6000
        || typeof input.context !== 'string' || input.context.length > 2000) throw Error();
    } catch { return send(400, 'Invalid AI request'); }
    try { send(...await generate(env, input, request)); }
    catch { send(502, 'AI service unavailable.'); }
  };
}
