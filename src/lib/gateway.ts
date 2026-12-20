const HEALTH_TIMEOUT_MS = 1800;

let gatewayBasePromise: Promise<string | null> | null = null;

async function probeGatewayBase(): Promise<string | null> {
  const configured = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/+$/, '');
  if (configured) {
    return configured;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch('./api/health', {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      return null;
    }
    const payload = (await res.json()) as { status?: unknown } | null;
    if (payload && typeof payload === 'object' && payload.status === 'ok') {
      return '';
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function detectGatewayBase(): Promise<string | null> {
  if (!gatewayBasePromise) {
    gatewayBasePromise = probeGatewayBase();
  }
  return gatewayBasePromise;
}

export async function buildGatewayProxyUrl(targetUrl: string): Promise<string | null> {
  const base = await detectGatewayBase();
  if (base === null) {
    return null;
  }
  return `${base}/api/proxy?url=${encodeURIComponent(targetUrl)}`;
}

export async function getGitHubApiBase(): Promise<{ baseUrl: string; usingGateway: boolean }> {
  const base = await detectGatewayBase();
  if (base !== null) {
    return { baseUrl: `${base}/api/github`, usingGateway: true };
  }
  return { baseUrl: 'https://api.github.com', usingGateway: false };
}
