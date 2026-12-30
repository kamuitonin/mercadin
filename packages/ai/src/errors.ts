export class AiMissingApiKeyError extends Error {
  constructor(
    message = 'Gemini API key is required for AI stock extraction. Configure your BYOK key in settings.'
  ) {
    super(message);
    this.name = 'AiMissingApiKeyError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class AiProviderError extends Error {
  public readonly status?: number;
  public readonly providerBody?: string;

  constructor(message: string, options?: { status?: number; providerBody?: string; cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AiProviderError';
    this.status = options?.status;
    this.providerBody = options?.providerBody;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class AiValidationError extends Error {
  public readonly issues?: unknown;
  public readonly rawOutput?: string;

  constructor(message: string, options?: { issues?: unknown; rawOutput?: string; cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AiValidationError';
    this.issues = options?.issues;
    this.rawOutput = options?.rawOutput;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
