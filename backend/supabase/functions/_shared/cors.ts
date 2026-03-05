type CreateCorsPolicyInput = {
  allowedOriginsEnv: string | undefined;
  allowedHeaders?: string[];
  allowedMethods?: string[];
  allowAnyOrigin?: boolean;
};

export type CorsPolicy = {
  isMisconfigured: boolean;
  isOriginAllowed: (origin: string | null) => boolean;
  buildHeaders: (origin: string | null) => Record<string, string>;
  preflightResponse: (origin: string | null) => Response;
};

function parseCsv(value: string | undefined): string[] {
  if (!value) {
    return [];
  }

  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeOrigin(origin: string): string {
  return origin.trim().toLowerCase();
}

export function createCorsPolicy(input: CreateCorsPolicyInput): CorsPolicy {
  const allowedHeaders = input.allowedHeaders ?? ['authorization', 'x-client-info', 'apikey', 'content-type'];
  const allowedMethods = input.allowedMethods ?? ['POST', 'OPTIONS'];
  const allowAnyOrigin = input.allowAnyOrigin === true;

  const rawAllowedOrigins = parseCsv(input.allowedOriginsEnv);
  const hasWildcardOrigin = rawAllowedOrigins.some((origin) => origin === '*');
  const allowedOrigins = new Set(rawAllowedOrigins.map((origin) => normalizeOrigin(origin)));

  const isOriginAllowed = (origin: string | null): boolean => {
    if (hasWildcardOrigin) {
      return false;
    }

    if (!origin || origin === 'null') {
      // Native app and server-to-server requests generally do not include Origin.
      return true;
    }

    if (allowAnyOrigin) {
      return true;
    }

    return allowedOrigins.has(normalizeOrigin(origin));
  };

  const buildHeaders = (origin: string | null): Record<string, string> => {
    const headers: Record<string, string> = {
      'Access-Control-Allow-Headers': allowedHeaders.join(', '),
      'Access-Control-Allow-Methods': allowedMethods.join(', '),
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
    };

    if (origin && origin !== 'null' && isOriginAllowed(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
    }

    return headers;
  };

  const preflightResponse = (origin: string | null): Response => {
    if (!isOriginAllowed(origin)) {
      return new Response(JSON.stringify({ error: 'Origin not allowed by CORS policy.' }), {
        status: 403,
        headers: {
          ...buildHeaders(null),
          'Content-Type': 'application/json',
        },
      });
    }

    return new Response('ok', { headers: buildHeaders(origin) });
  };

  return {
    isMisconfigured: hasWildcardOrigin,
    isOriginAllowed,
    buildHeaders,
    preflightResponse,
  };
}
