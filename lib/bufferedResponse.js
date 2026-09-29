// Hold API bodies AND cookies until the surrounding database commit succeeds.
function bufferedResponse(real) {
  const headers = new Map();
  let body, ended = false;
  return {
    statusCode: 200,
    setHeader(name, value) { headers.set(name, value); },
    writeHead(status, values = {}) { this.statusCode = status; for (const [k, v] of Object.entries(values)) this.setHeader(k, v); },
    end(value = '') {
      if (ended) throw new Error('API response ended twice');
      body = value; ended = true;
      if (Buffer.byteLength(value) > (process.env.VERCEL === '1' ? 4 * 1024 * 1024 : 48 * 1024 * 1024)) {
        body = JSON.stringify({ error: 'Response exceeds the download limit. Narrow the report filters or use a database export for backups.' });
        this.statusCode = 413;
        this.setHeader('Content-Type', 'application/json');
      }
    },
    on(event, handler) { real.on(event, handler); },
    abortOnServerError() {
      if (this.statusCode >= 500) throw Object.assign(new Error('API operation failed'), { responseAborted: true });
    },
    flush() {
      if (!ended) throw new Error('API did not produce a response');
      for (const [name, value] of headers) real.setHeader(name, value);
      real.writeHead(this.statusCode);
      real.end(body);
    },
  };
}
module.exports = { bufferedResponse };
