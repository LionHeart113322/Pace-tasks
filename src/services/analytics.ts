type AnalyticsPrimitive = string | number | boolean | null | undefined;

export type AnalyticsProperties = Record<string, AnalyticsPrimitive>;

export type AnalyticsEventPayload = {
  eventName: string;
  properties: AnalyticsProperties;
  happenedAtISO: string;
  sessionId: string;
};

type AnalyticsTransport = (payload: AnalyticsEventPayload) => void;

const sessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
let transport: AnalyticsTransport | undefined;

export function setAnalyticsTransport(nextTransport: AnalyticsTransport | undefined): void {
  transport = nextTransport;
}

export function trackEvent(eventName: string, properties: AnalyticsProperties = {}): void {
  const payload: AnalyticsEventPayload = {
    eventName,
    properties,
    happenedAtISO: new Date().toISOString(),
    sessionId,
  };

  if (transport) {
    transport(payload);
    return;
  }

  if (__DEV__) {
    // Keep local analytics visible while the app has no remote provider configured.
    console.log('[analytics]', payload);
  }
}
