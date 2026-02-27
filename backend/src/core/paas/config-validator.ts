import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { ConfigValidationError } from '../errors.js';

// NodeNext ESM + AJV `export = X` pattern: cast to bypass construct-signature mismatch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const AjvClass = Ajv as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ajv = new AjvClass({ allErrors: true, useDefaults: true }) as {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  compile: (schema: Record<string, unknown>) => ((data: unknown) => boolean) & { errors?: any[] | null };
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(addFormats as any)(ajv);

export function validatePluginConfig(
  pluginName: string,
  schema: Record<string, unknown>,
  config: Record<string, unknown>,
): void {
  const validate = ajv.compile(schema);
  const valid = validate(config);

  if (!valid) {
    throw new ConfigValidationError(pluginName, validate.errors ?? []);
  }
}
