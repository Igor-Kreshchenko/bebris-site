'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { extractYoutubeId, nextLessonNumber, validateLesson } = require('./local-admin.js');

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
