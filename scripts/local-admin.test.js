'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  extractYoutubeId,
  LESSON_RESPONSE_SCHEMA,
  nextLessonNumber,
  parseLessonResponse,
  textFromInteraction,
  validateTranscriptRequest,
  validateLesson,
  waitForInteraction,
} = require('./local-admin.js');

test('extracts IDs from regular, short, and pasted markdown YouTube links', () => {
  assert.equal(extractYoutubeId('https://www.youtube.com/watch?v=HJwTaPns-D0'), 'HJwTaPns-D0');
  assert.equal(extractYoutubeId('https://youtu.be/HJwTaPns-D0?si=share'), 'HJwTaPns-D0');
  assert.equal(
    extractYoutubeId('[https://youtu.be/HJwTaPns-D0](https://youtu.be/HJwTaPns-D0)'),
    'HJwTaPns-D0'
  );
  assert.throws(() => extractYoutubeId('https://example.com/video'), /YouTube/);
});

test('chooses a lesson number after existing IDs and numbers', () => {
  assert.equal(nextLessonNumber([{ id: '001', number: 1 }, { id: '004', number: 3 }]), 5);
});

test('validates required vocabulary context and grammar diagram roles', () => {
  const lesson = {
    id: '002',
    number: 2,
    title: 'Lesson title',
    tags: ['tag one', 'tag two', 'tag three'],
    vocabulary: Array.from({ length: 5 }, (_, index) => ({
      word: `word${index}`,
      translation: 'перевод',
      context: { en: 'An English example.', ru: 'Пример на русском.' },
    })),
    rules: [{
      title: 'A rule',
      diagrams: [{
        type: 'formula',
        rows: [{ parts: [{ text: 'Subject', role: 'subject' }, { text: 'Verb', role: 'verb' }] }],
      }],
    }],
  };
  assert.equal(validateLesson(lesson), lesson);
  lesson.video = { url: 'https://www.youtube.com/watch?v=HJwTaPns-D0' };
  assert.throws(() => validateLesson(lesson), /Неизвестное поле урока: video/);
  delete lesson.video;
  lesson.rules[0].diagrams[0].rows[0].parts[0].role = 'unknown';
  assert.throws(() => validateLesson(lesson), /неизвестная роль/);
});

test('describes lesson constraints in the Gemini structured-output schema', () => {
  assert.deepEqual(LESSON_RESPONSE_SCHEMA.required, ['id', 'number', 'title', 'vocabulary']);
  assert.equal('video' in LESSON_RESPONSE_SCHEMA.properties, false);
  assert.equal('summary' in LESSON_RESPONSE_SCHEMA.properties, false);
  assert.equal(LESSON_RESPONSE_SCHEMA.properties.vocabulary.minItems, 5);
  assert.equal(LESSON_RESPONSE_SCHEMA.properties.vocabulary.maxItems, 10);
  assert.equal(
    'wrong' in LESSON_RESPONSE_SCHEMA.properties.exceptions.items.properties,
    false
  );
  const formulaSchema = LESSON_RESPONSE_SCHEMA.properties.rules.items.properties.diagrams.items.anyOf[0];
  assert.deepEqual(formulaSchema.required, ['type', 'rows']);
  assert.deepEqual(formulaSchema.properties.rows.items.properties.parts.items.properties.role.enum, [
    'subject', 'aux', 'verb', 'object', 'modifier', 'particle', 'condition', 'result', 'other',
  ]);
});

test('allows correct exception forms but rejects incorrect variants', () => {
  const lesson = {
    id: '002',
    number: 2,
    title: 'Lesson title',
    vocabulary: Array.from({ length: 5 }, (_, index) => ({
      word: `word${index}`,
      translation: 'перевод',
      context: { en: 'An English example.', ru: 'Пример на русском.' },
    })),
    exceptions: [{ title: 'Irregular form', right: 'I **were** ready.' }],
  };
  assert.equal(validateLesson(lesson), lesson);
  lesson.exceptions[0].wrong = 'I was ready.';
  assert.throws(() => validateLesson(lesson), /неправильные варианты не сохраняются/);
});

test('reads only the final model output from an agentic interaction', () => {
  const response = {
    steps: [
      { type: 'processing_result', content: [{ type: 'text', text: 'intermediate processing output' }] },
      { type: 'model_output', content: [{ type: 'text', text: '{"title":"draft"}' }] },
      { type: 'processing_call', content: [{ type: 'text', text: 'another intermediate output' }] },
      { type: 'model_output', content: [{ type: 'text', text: '{"title":"final"}' }] },
    ],
  };
  assert.equal(textFromInteraction(response), '{"title":"final"}');
});

test('parses JSON wrapped in a JSON code fence and reports parse details', () => {
  assert.deepEqual(parseLessonResponse('```json\n{"title":"Lesson"}\n```'), { title: 'Lesson' });
  assert.throws(() => parseLessonResponse('{"title":'), /невалидный JSON.*Unexpected/);
});

test('validates transcript input before creating a Gemini job', () => {
  assert.equal(validateTranscriptRequest('https://youtu.be/HJwTaPns-D0', 'Transcript text.'), undefined);
  assert.throws(() => validateTranscriptRequest('', 'Transcript text.'), /ссылку на YouTube/);
  assert.throws(() => validateTranscriptRequest('https://youtu.be/HJwTaPns-D0', '  '), /транскрипт видео/);
  assert.throws(
    () => validateTranscriptRequest('https://youtu.be/HJwTaPns-D0', 'x'.repeat(1000001)),
    /слишком длинный/
  );
});

test('polls a background Gemini interaction until it completes', async () => {
  const originalFetch = global.fetch;
  const requests = [];
  const progressUpdates = [];
  global.fetch = async (url) => {
    requests.push(url);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: 'interaction-1',
        status: 'completed',
        output_text: '{}',
        steps: [
          { type: 'processing_call' },
          { type: 'processing_result' },
        ],
      }),
    };
  };
  try {
    const result = await waitForInteraction(
      { id: 'interaction-1', status: 'in_progress' },
      {
        pollIntervalMs: 0,
        onProgress: (phase, message, progress) => progressUpdates.push({ phase, message, progress }),
      }
    );
    assert.equal(result.output_text, '{}');
    assert.equal(requests.length, 1);
    assert.match(requests[0], /\/interactions\/interaction-1$/);
    assert.equal(progressUpdates[0].phase, 'analyzing');
    assert.equal(progressUpdates[0].progress.processed, 1);
    assert.match(progressUpdates[0].message, /обработано фрагментов: 1/);
  } finally {
    global.fetch = originalFetch;
  }
});

test('labels transcript polling as text processing, not video analysis', async () => {
  const originalFetch = global.fetch;
  const progressUpdates = [];
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ id: 'interaction-transcript', status: 'completed', output_text: '{}' }),
  });
  try {
    await waitForInteraction(
      { id: 'interaction-transcript', status: 'in_progress' },
      {
        pollIntervalMs: 0,
        activityLabel: 'транскрипт',
        showVideoProgress: false,
        onProgress: (phase, message, progress) => progressUpdates.push({ phase, message, progress }),
      }
    );
    assert.match(progressUpdates[0].message, /обрабатывает транскрипт/);
    assert.equal(progressUpdates[0].progress, null);
  } finally {
    global.fetch = originalFetch;
  }
});

test('retries temporary interaction-status failures without restarting generation', async () => {
  const originalFetch = global.fetch;
  const requests = [];
  const progressUpdates = [];
  global.fetch = async (url) => {
    requests.push(url);
    if (requests.length === 1) throw new TypeError('Temporary network failure');
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: 'interaction-retry', status: 'completed', output_text: '{}' }),
    };
  };
  try {
    const result = await waitForInteraction(
      { id: 'interaction-retry', status: 'in_progress' },
      {
        pollIntervalMs: 0,
        retryDelayMs: 0,
        onProgress: (phase, message) => progressUpdates.push({ phase, message }),
      }
    );
    assert.equal(result.status, 'completed');
    assert.equal(requests.length, 2);
    assert.match(progressUpdates[0].message, /Временная ошибка проверки/);
  } finally {
    global.fetch = originalFetch;
  }
});

test('reports background interaction failures instead of treating them as success', async () => {
  await assert.rejects(
    waitForInteraction({
      id: 'interaction-2',
      status: 'failed',
      errors: [{ code: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' }],
    }),
    /Quota exceeded/
  );
});
