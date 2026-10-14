// Server-Sent Events: one-way live updates to overlays and the dashboard.
// Browsers reconnect EventSource automatically, which suits OBS well.

export class Hub {
  constructor() {
    this.clients = new Set();
    this.heartbeat = setInterval(() => {
      for (const c of this.clients) c.res.write(': ping\n\n');
    }, 20000);
    this.heartbeat.unref?.();
  }

  add(req, res, meta = {}) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    const client = { res, meta };
    this.clients.add(client);
    req.on('close', () => this.clients.delete(client));
    return client;
  }

  send(client, event, data) {
    client.res.write(`event: ${event}\ndata: ${JSON.stringify(data ?? null)}\n\n`);
  }

  broadcast(event, data, filter) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data ?? null)}\n\n`;
    for (const c of this.clients) if (!filter || filter(c)) c.res.write(payload);
  }

  count(kind) {
    let n = 0;
    for (const c of this.clients) if (!kind || c.meta.client === kind) n++;
    return n;
  }

  close() {
    clearInterval(this.heartbeat);
    for (const c of this.clients) c.res.end();
    this.clients.clear();
  }
}
