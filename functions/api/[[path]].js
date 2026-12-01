// Fallback for /api/* paths with no Function. Without this, Pages serves the SPA's
// index.html with status 200, which clients misread as a successful API response
// (e.g. an HTML "results.png" download or a never-ending EventSource reconnect).
export function onRequest() {
  return new Response(JSON.stringify({ error: 'Not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
