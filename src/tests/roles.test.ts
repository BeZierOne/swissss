import { describe, expect, it } from 'vitest';
import { ContentRoleSchema } from '../core/schema';
import {
  ROLE_LABELS_RU,
  ROLE_LAYER_PREFIX_RU,
  TEXT_STYLE_ROLES,
  createDefaultTypeStyles,
} from '../core/roles';

describe('roles', () => {
  it('покрывает роли из ТЗ и расширения заказчика', () => {
    const expected = [
      'kicker',
      'heading',
      'subheading',
      'lead',
      'body',
      'image',
      'caption',
      'quote',
      'fact',
      'credit',
      'footnote',
      'runningHeader',
      'folio',
    ];
    for (const role of expected) {
      expect(ContentRoleSchema.safeParse(role).success).toBe(true);
      expect(ROLE_LABELS_RU[role as keyof typeof ROLE_LABELS_RU]).toBeTruthy();
      expect(ROLE_LAYER_PREFIX_RU[role as keyof typeof ROLE_LAYER_PREFIX_RU]).toBeTruthy();
    }
  });

  it('задаёт стиль для каждой текстовой роли', () => {
    const styles = createDefaultTypeStyles();
    for (const role of TEXT_STYLE_ROLES) {
      expect(styles[role].family).toBe('PT Sans');
      expect(styles[role].lineHeight).toBeGreaterThanOrEqual(styles[role].size);
    }
  });
});
