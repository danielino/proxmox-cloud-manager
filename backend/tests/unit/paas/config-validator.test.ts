import { describe, it, expect } from 'vitest';
import { validatePluginConfig } from '../../../src/core/paas/config-validator.js';
import { ConfigValidationError } from '../../../src/core/errors.js';

const schema = {
  type: 'object',
  required: ['version', 'port'],
  properties: {
    version: { type: 'string', enum: ['14', '15', '16'] },
    port: { type: 'integer', minimum: 1, maximum: 65535 },
    password: { type: 'string', minLength: 8 },
  },
  additionalProperties: false,
};

describe('validatePluginConfig', () => {
  it('passes for valid config', () => {
    expect(() =>
      validatePluginConfig('postgresql', schema, { version: '16', port: 5432, password: 'secret123' }),
    ).not.toThrow();
  });

  it('throws ConfigValidationError for missing required fields', () => {
    expect(() =>
      validatePluginConfig('postgresql', schema, { version: '16' }),
    ).toThrow(ConfigValidationError);
  });

  it('throws ConfigValidationError for invalid enum value', () => {
    expect(() =>
      validatePluginConfig('postgresql', schema, { version: '12', port: 5432 }),
    ).toThrow(ConfigValidationError);
  });

  it('throws ConfigValidationError for port out of range', () => {
    expect(() =>
      validatePluginConfig('postgresql', schema, { version: '16', port: 99999 }),
    ).toThrow(ConfigValidationError);
  });

  it('throws ConfigValidationError for additional properties', () => {
    expect(() =>
      validatePluginConfig('postgresql', schema, { version: '16', port: 5432, unknown: true }),
    ).toThrow(ConfigValidationError);
  });
});
