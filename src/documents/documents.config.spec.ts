import { parseDocumentsConfig } from './documents.config.js';
describe('document configuration', () => {
  it('disables storage until a private path is configured', () => {
    expect(parseDocumentsConfig({})).toEqual({ storagePath: null });
    expect(
      parseDocumentsConfig({ DOCUMENT_STORAGE_PATH: '/private/documents' }),
    ).toEqual({ storagePath: '/private/documents' });
  });
  it('rejects relative paths with a sanitized error', () => {
    expect(() =>
      parseDocumentsConfig({ DOCUMENT_STORAGE_PATH: 'relative' }),
    ).toThrow('must be an absolute path');
  });
});
