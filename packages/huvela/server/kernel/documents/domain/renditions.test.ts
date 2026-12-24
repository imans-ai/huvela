import { describe, expect, it } from 'vitest';
import { RENDITIONS, isRenditionType, typeClassRefusal } from './renditions';

describe('renditions', () => {
  it('names the original and the two images made from it', () => {
    expect(RENDITIONS).toEqual(['original', 'display', 'thumb']);
  });

  it('accepts only images a browser shows inline as a derived rendition', () => {
    expect(isRenditionType('image/webp')).toBe(true);
    expect(isRenditionType('image/jpeg')).toBe(true);
    expect(isRenditionType('application/pdf')).toBe(false);
    expect(isRenditionType('text/html')).toBe(false);
  });
});

describe('content types', () => {
  it('holds intranet attachments and library items in the internal content class', () => {
    expect(typeClassRefusal('intranet_attachment', 'internal_content')).toBeNull();
    expect(typeClassRefusal('library_item', 'internal_content')).toBeNull();
    expect(typeClassRefusal('intranet_attachment', 'employment')).toBe('type_class_mismatch');
    expect(typeClassRefusal('library_item', 'directory')).toBe('type_class_mismatch');
  });

  it('leaves every other type free to carry the class it is stored with', () => {
    expect(typeClassRefusal('employment_contract', 'employment')).toBeNull();
    expect(typeClassRefusal('other', 'internal_content')).toBeNull();
  });
});
