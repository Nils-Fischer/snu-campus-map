import { settleAll } from "./menus";

// Flash Lite with low thinking answered every test call. Flash often gave HTTP 503.
const MODEL = "gemini-3.5-flash-lite";
const BATCH = 60;
const PARALLEL_CALLS = 3;
const PROMPT = `You translate Korean texts from Seoul National University cafeteria menus into short, natural English for international students.
Most texts are dish names, buffet items or counter names. Some are notes: closures, reservation rules, surcharges, opening times.
- Keep Korean dish names that English speakers know (kimchi, bibimbap, tteokbokki, bulgogi, japchae, galbi, kimbap) and add a short description only when the name alone says nothing.
- Menus often shorten names (짜계볶 is jjajang egg fried rice). If you are not sure what a short name is, name its main ingredients plainly. Do not guess a different dish.
- (뚝) means served in a hot stone pot. 코너 is a counter: A코너 is "Counter A".
- Translate notes as short plain sentences. Keep times, phone numbers and building numbers as they are.
- Write English in Latin letters only, with no Korean, Chinese or Japanese characters.
- Use sentence case: capitalize only the first word and names. Write prices as ₩11,000.
- No quotes and no added notes. Return one item for each input id.`;

/** Korean texts on stored menus that have no English yet. */
const MISSING = `
  SELECT DISTINCT t.value AS ko
  FROM menus m, json_tree(m.data_json) t
  WHERE t.type = 'text' AND t.value GLOB '*[가-힣]*'
    AND t.value NOT IN (SELECT ko FROM dish_names)`;

type Candidate = { content?: { parts?: { text?: string; thought?: boolean }[] } };

async function translate(apiKey: string, texts: string[]): Promise<{ ko: string; en: string }[]> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: PROMPT }] },
        contents: [
          { role: "user", parts: [{ text: JSON.stringify(texts.map((ko, id) => ({ id, ko }))) }] },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          // Ids, not the Korean text back: the model may change spaces in the text it repeats.
          responseSchema: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: { id: { type: "INTEGER" }, en: { type: "STRING" } },
              required: ["id", "en"],
            },
          },
          temperature: 0.2,
          thinkingConfig: { thinkingLevel: "low" },
        },
      }),
    },
  );
  if (!response.ok) {
    const error = new Error(
      `Gemini HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`,
    );
    throw Object.assign(error, { busy: response.status === 429 || response.status >= 500 });
  }
  const body = await response.json<{ candidates?: Candidate[] }>();
  const text = body.candidates?.[0]?.content?.parts?.find((part) => !part.thought)?.text;
  if (!text) throw new Error("Gemini gave no text.");
  const items = JSON.parse(text) as { id: unknown; en: unknown }[];
  // Drop answers that are not plain short text. Their Korean stays and the next run asks again.
  return items.flatMap(({ id, en }) =>
    typeof id === "number" &&
    texts[id] &&
    typeof en === "string" &&
    en.trim() &&
    en.length <= 300 &&
    !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(en)
      ? [{ ko: texts[id], en: en.trim() }]
      : [],
  );
}

// The API often answers 503 "high demand" for a few seconds.
async function withRetries<T>(call: () => Promise<T>): Promise<T> {
  for (const wait of [3000, 10_000]) {
    try {
      return await call();
    } catch (error) {
      if (!(error as { busy?: boolean }).busy) throw error;
      await new Promise((resolve) => {
        setTimeout(resolve, wait);
      });
    }
  }
  return call();
}

/** Give English to the menu texts that have none. A failed call changes nothing; the next run tries again. */
export async function translateMenus(
  db: D1Database,
  apiKey: string | undefined,
  _scheduledTime: number,
): Promise<void> {
  if (!apiKey) return console.warn("GEMINI_API_KEY is not set. Menus stay in Korean.");
  const { results } = await db.prepare(MISSING).all<{ ko: string }>();
  const texts = results.map((row) => row.ko);
  const batches = Array.from({ length: Math.ceil(texts.length / BATCH) }, (_, i) =>
    texts.slice(i * BATCH, (i + 1) * BATCH),
  );
  const errors: unknown[] = [];
  await settleAll(
    batches.map((batch) => async () => {
      try {
        const pairs = await withRetries(() => translate(apiKey, batch));
        await db
          .prepare(`
          INSERT INTO dish_names (ko, en, model, translated_at)
          SELECT value ->> 'ko', value ->> 'en', ?2, ?3 FROM json_each(?1) WHERE true
          ON CONFLICT (ko) DO NOTHING`)
          .bind(JSON.stringify(pairs), MODEL, new Date().toISOString())
          .run();
      } catch (error) {
        console.warn("Menu translation failed", error);
        errors.push(error);
      }
    }),
    PARALLEL_CALLS,
  );
  if (errors.length) throw new AggregateError(errors, "Some menu texts could not be translated.");
}
