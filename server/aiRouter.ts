import fs from 'node:fs';
import path from 'node:path';
import { Router, Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { getSanitizedEnvStatus } from './envManager';
import { logBus, resolveSafeFileInsideProject } from './execEngine';
import { getProjectById, upsertProject } from './pocketbaseClient';
import { injectTug777Branding } from './brandInjector';

export const aiRouter = Router();

function getConfiguredGeminiModel(requestedModel?: string): string {
  const fromEnv = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
  const candidate = requestedModel?.trim();
  if (candidate && candidate !== 'custom') {
    return candidate;
  }
  return fromEnv;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw Object.assign(new Error('GEMINI_API_KEY no configurada en el servidor.'), {
      statusCode: 503,
      code: 'GEMINI_KEY_MISSING',
    });
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            Object.assign(new Error(timeoutMessage), {
              statusCode: 504,
              code: 'AI_TIMEOUT',
            }),
          );
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function callCustomEndpoint(prompt: string, systemInstruction: string): Promise<string> {
  const env = getSanitizedEnvStatus();
  if (!env.CUSTOM_AI_ENDPOINT) {
    throw Object.assign(new Error('CUSTOM_AI_ENDPOINT no configurado en .env.'), {
      statusCode: 503,
      code: 'CUSTOM_ENDPOINT_MISSING',
    });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(env.CUSTOM_AI_ENDPOINT);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('Protocolo inválido');
    }
  } catch {
    throw Object.assign(new Error('CUSTOM_AI_ENDPOINT debe ser una URL HTTP/HTTPS válida.'), {
      statusCode: 400,
      code: 'INVALID_CUSTOM_ENDPOINT',
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const resp = await fetch(parsedUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.CUSTOM_AI_MODEL || 'warcore-local-v1',
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: prompt },
        ],
        stream: false,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      throw Object.assign(
        new Error(`Endpoint personalizado devolvió HTTP ${resp.status}: ${errBody.slice(0, 180)}`),
        { statusCode: resp.status, code: 'CUSTOM_ENDPOINT_ERROR' },
      );
    }

    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      response?: string;
      text?: string;
    };
    const content = data.choices?.[0]?.message?.content || data.response || data.text || '';
    if (!content.trim()) {
      throw Object.assign(new Error('El endpoint personalizado devolvió una respuesta vacía.'), {
        statusCode: 502,
        code: 'EMPTY_AI_RESPONSE',
      });
    }
    return content;
  } catch (err) {
    clearTimeout(timeout);
    if ((err as Error).name === 'AbortError') {
      throw Object.assign(new Error('Timeout (45s) esperando respuesta del modelo personalizado.'), {
        statusCode: 504,
        code: 'AI_TIMEOUT',
      });
    }
    throw err;
  }
}

function classifyGeminiError(err: unknown): { status: number; code: string; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const statusMatch = msg.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
  const status =
    (err as { statusCode?: number; status?: number })?.statusCode ||
    (err as { status?: number })?.status ||
    (statusMatch ? Number(statusMatch[1]) : 500);

  if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      message: 'Cuota de Gemini API agotada (429). Revisa tu límite o cambia al endpoint personalizado.',
    };
  }
  if (status === 404 || msg.includes('NOT_FOUND')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: `Modelo Gemini no encontrado o no habilitado (${getConfiguredGeminiModel()}). Revisa GEMINI_MODEL en .env.`,
    };
  }
  if (status === 401 || status === 403 || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      code: 'API_KEY_INVALID',
      message: 'Llave GEMINI_API_KEY inválida o sin permisos en el servidor.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    code: (err as { code?: string })?.code || 'AI_ROUTER_ERROR',
    message: msg,
  };
}

aiRouter.get('/status', (_req: Request, res: Response) => {
  const env = getSanitizedEnvStatus();
  res.json({
    ok: true,
    routes: ['/v1/ai/generate', '/v1/ai/scaffold'],
    providers: {
      gemini: {
        configured: env.hasGeminiKey,
        defaultModel: env.GEMINI_MODEL,
      },
      custom: {
        configured: Boolean(env.CUSTOM_AI_ENDPOINT),
        endpoint: env.CUSTOM_AI_ENDPOINT,
        model: env.CUSTOM_AI_MODEL,
      },
    },
  });
});

aiRouter.post('/generate', async (req: Request, res: Response) => {
  const { prompt, provider = 'gemini', model, projectId } = req.body as {
    prompt?: string;
    provider?: 'gemini' | 'custom';
    model?: string;
    projectId?: string;
  };

  if (!prompt || !prompt.trim()) {
    res.status(400).json({ ok: false, code: 'EMPTY_PROMPT', error: 'El prompt no puede estar vacío.' });
    return;
  }

  const systemInstruction =
    'Eres el Orquestador de Código de TUG777 Platform Apps. Responde con arquitectura clara y código limpio en español o TypeScript/HTML listo para producción.';

  try {
    let text = '';
    const usedProvider = provider;
    let usedModel = getConfiguredGeminiModel(model);

    if (provider === 'custom') {
      usedModel = getSanitizedEnvStatus().CUSTOM_AI_MODEL || 'warcore-local-v1';
      text = await callCustomEndpoint(prompt, systemInstruction);
    } else {
      const ai = getGeminiClient();
      const response = await withTimeout(
        ai.models.generateContent({
          model: usedModel,
          contents: prompt,
          config: { systemInstruction },
        }),
        60000,
        `Timeout (60s) esperando respuesta de Gemini (${usedModel}).`,
      );
      text = response.text || '';
      if (!text.trim()) {
        throw Object.assign(new Error('Gemini devolvió una respuesta vacía.'), {
          statusCode: 502,
          code: 'EMPTY_AI_RESPONSE',
        });
      }
    }

    if (projectId) {
      logBus.push(projectId, 'success', `Router /v1/ai (${usedProvider}:${usedModel}) completó generación.`);
    }

    res.json({
      ok: true,
      provider: usedProvider,
      model: usedModel,
      output: text,
    });
  } catch (err) {
    const info = classifyGeminiError(err);
    if (projectId) {
      logBus.push(projectId, 'error', `Router /v1/ai error [${info.code}]: ${info.message}`);
    }
    res.status(info.status).json({
      ok: false,
      code: info.code,
      error: info.message,
    });
  }
});

aiRouter.post('/scaffold', async (req: Request, res: Response) => {
  const { projectId, instruction, provider = 'gemini', model } = req.body as {
    projectId?: string;
    instruction?: string;
    provider?: 'gemini' | 'custom';
    model?: string;
  };

  if (!projectId || !instruction?.trim()) {
    res.status(400).json({
      ok: false,
      code: 'INVALID_REQUEST',
      error: 'Se requiere projectId e instrucción para modificar o generar archivos.',
    });
    return;
  }

  const project = await getProjectById(projectId);
  if (!project) {
    res.status(404).json({ ok: false, code: 'PROJECT_NOT_FOUND', error: 'Proyecto no encontrado.' });
    return;
  }

  const targetModel =
    provider === 'custom'
      ? getSanitizedEnvStatus().CUSTOM_AI_MODEL || 'warcore-local-v1'
      : getConfiguredGeminiModel(model);

  logBus.push(project.id, 'info', `Orquestador /v1/ai (${provider}:${targetModel}) procesando instrucción para ${project.name}...`);

  try {
    let generatedFiles: Array<{ path: string; content: string }> = [];
    let summary = '';

    if (provider === 'custom') {
      const raw = await callCustomEndpoint(
        `Proyecto: ${project.name} (${project.platform}, paquete ${project.packageId}).\nInstrucción: ${instruction}\nDevuelve SOLO JSON válido con formato: {"summary":"...","files":[{"path":"index.html","content":"..."}]}`,
        'Genera archivos web/móviles completos en JSON estricto sin markdown.',
      );
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned) as {
        summary?: string;
        files?: Array<{ path: string; content: string }>;
      };
      summary = parsed.summary || 'Archivos generados por endpoint personalizado.';
      generatedFiles = Array.isArray(parsed.files) ? parsed.files : [];
    } else {
      const ai = getGeminiClient();
      const response = await withTimeout(
        ai.models.generateContent({
          model: targetModel,
          contents: `Proyecto: ${project.name} (Plataforma: ${project.platform}, Package ID: ${project.packageId}).\nInstrucción del operador: ${instruction}\n\nGenera o actualiza los archivos necesarios dentro del proyecto (ej. index.html, src/app.js, styles.css). El diseño debe ser funcional, moderno, responsivo y listo para empaquetado web/Capacitor.`,
          config: {
            systemInstruction:
              'Eres el ingeniero principal de TUG777 Platform Apps. Devuelve código completo, válido y autocontenido en las rutas solicitadas sin placeholders.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING, description: 'Resumen breve en español de los cambios.' },
                files: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      path: { type: Type.STRING, description: 'Ruta relativa dentro del proyecto, ej. index.html' },
                      content: { type: Type.STRING, description: 'Contenido completo del archivo' },
                    },
                  },
                },
              },
            },
          },
        }),
        60000,
        `Timeout (60s) esperando respuesta de Gemini (${targetModel}).`,
      );
      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        summary?: string;
        files?: Array<{ path: string; content: string }>;
      };
      summary = parsed.summary || 'Código generado correctamente.';
      generatedFiles = Array.isArray(parsed.files) ? parsed.files : [];
    }

    if (generatedFiles.length === 0) {
      res.status(502).json({
        ok: false,
        code: 'NO_FILES_GENERATED',
        error: 'El modelo no devolvió archivos estructurados.',
      });
      return;
    }

    const writtenPaths: string[] = [];
    for (const file of generatedFiles) {
      if (!file.path || typeof file.content !== 'string') continue;
      const target = resolveSafeFileInsideProject(project.workspacePath, file.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.content, 'utf-8');
      writtenPaths.push(file.path);
    }

    injectTug777Branding(project.workspacePath, {
      appName: project.name,
      slug: project.slug,
      packageId: project.packageId,
      version: project.version,
      versionCode: project.androidVersionCode,
      hubBaseUrl: project.hubBaseUrl,
      hubAppId: project.hubAppId,
    });

    project.updatedAt = new Date().toISOString();
    await upsertProject(project);

    logBus.push(
      project.id,
      'success',
      `Orquestador escribió ${writtenPaths.length} archivo(s) e inyectó sello TUG777: ${writtenPaths.join(', ')}`,
    );

    res.json({
      ok: true,
      model: targetModel,
      provider,
      summary,
      writtenFiles: writtenPaths,
    });
  } catch (err) {
    const info = classifyGeminiError(err);
    logBus.push(project.id, 'error', `Error en /v1/ai/scaffold [${info.code}]: ${info.message}`);
    res.status(info.status).json({
      ok: false,
      code: info.code,
      error: info.message,
    });
  }
});
