'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  extractYoutubeId,
  nextLessonNumber,
  parseLessonResponse,
  prepareManualLesson,
  textFromInteraction,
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
    summary: 'Lesson summary',
    tags: ['tag one', 'tag two', 'tag three'],
    video: { url: 'https://www.youtube.com/watch?v=HJwTaPns-D0' },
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
  lesson.rules[0].diagrams[0].rows[0].parts[0].role = 'unknown';
  assert.throws(() => validateLesson(lesson), /неизвестная роль/);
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

test('prepares manual lessons by assigning the next ID and canonical video URL', () => {
  const lesson = {
    id: 'AUTO',
    number: 0,
    title: 'Lesson title',
    summary: 'Lesson summary',
    video: { url: 'https://youtu.be/HJwTaPns-D0?si=share' },
    vocabulary: Array.from({ length: 5 }, (_, index) => ({
      word: `word${index}`,
      translation: 'перевод',
      context: { en: 'An English example.', ru: 'Пример на русском.' },
    })),
  };
  const prepared = prepareManualLesson(lesson, [{ id: '005', number: 5 }]);
  assert.equal(prepared.lesson.id, '006');
  assert.equal(prepared.lesson.number, 6);
  assert.equal(prepared.lesson.video.url, 'https://www.youtube.com/watch?v=HJwTaPns-D0');
  assert.equal(lesson.id, 'AUTO');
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
