import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EXTERNAL_TEMPLATES,
  normalizeExternalTemplate,
  renderExternalTemplateUrl,
  validateExternalTemplate,
} from '../externalTemplates.ts';

test('default external templates list is strictly empty', () => {
  assert.deepEqual(DEFAULT_EXTERNAL_TEMPLATES, []);
});

test('validates https-only templates and rejects http or javascript schemes', () => {
  assert.equal(
    validateExternalTemplate('Custom Lookup', 'https://example.org/app/{trackId}?b={bundleId}').valid,
    true
  );
  assert.equal(
    validateExternalTemplate('Insecure', 'http://example.org/app/{trackId}').valid,
    false
  );
  assert.equal(
    validateExternalTemplate('Script', 'javascript:alert(1)').valid,
    false
  );
  assert.equal(validateExternalTemplate('', 'https://example.org/{trackId}').valid, false);
});

test('renders trackId, bundleId, and name with URL encoding', () => {
  const url = renderExternalTemplateUrl(
    'https://lookup.example.org/item/{trackId}?pkg={bundleId}&q={name}',
    { trackId: '414478124', bundleId: 'com.example.demo', name: '测试 App/Plus' }
  );
  assert.equal(
    url,
    'https://lookup.example.org/item/414478124?pkg=com.example.demo&q=%E6%B5%8B%E8%AF%95%20App%2FPlus'
  );
  assert.equal(renderExternalTemplateUrl('http://bad.example/{trackId}', { trackId: '123' }), null);
});

test('normalizeExternalTemplate filters invalid entries', () => {
  assert.equal(normalizeExternalTemplate({ name: 'Bad', urlTemplate: 'http://x.org' }), null);
  const ok = normalizeExternalTemplate({
    id: 't1',
    name: ' Good ',
    urlTemplate: ' https://example.org/{trackId} ',
  });
  assert.deepEqual(ok, { id: 't1', name: 'Good', urlTemplate: 'https://example.org/{trackId}' });
});
