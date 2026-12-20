// Reads GitHub's REST API, retrying transient failures (5xx, 429, network
// errors) so a brief GitHub outage does not fail the check. Other statuses
// fail at once: they describe the request, not GitHub's health.
export async function readGitHub(url, { token, isPublic = false, fetch = globalThis.fetch, delays = [2000, 5000, 10000] } = {}) {
  const attempt = async headers => {
    for (let i = 0; ; i++) {
      let response;
      try {
        response = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
      } catch (error) {
        if (i >= delays.length) throw error;
      }
      if (response && !(response.status >= 500 || response.status === 429)) return response;
      if (i >= delays.length) return response;
      await new Promise(resolve => setTimeout(resolve, delays[i]));
    }
  };
  let response = await attempt({ Authorization: `Bearer ${token}` });
  // Public standard callers only grant contents:read. GitHub can deny the
  // token access to the public PR list even though anonymous reads work.
  if (isPublic && response.status === 403 && new URL(url).pathname.endsWith("/pulls")) {
    response = await attempt({});
  }
  if (!response.ok) throw new Error(`GitHub returned ${response.status} for ${url}`);
  return response.json();
}
