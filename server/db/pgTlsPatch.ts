// DeutschFlow — node-postgres TLS handshake compatibility fix.
//
// Root cause (diagnosed against Render PostgreSQL's edge proxy): pg wraps the
// raw socket with tls.connect() and IMMEDIATELY attaches its protocol parser
// + emits 'sslconnect' (so the client writes its startup packet) while the
// TLS handshake is still in flight. Behind Render's Postgres proxy this
// ordering reliably breaks the connection ("Connection terminated
// unexpectedly" / silent handshake stall).
//
// Fix: take over pg's SSL upgrade step. The SSL response byte is read exactly
// like pg does (registered before TCP connect so no byte is missed), but the
// protocol parser and the 'sslconnect' event are deferred until the handshake
// has fully completed (secureConnect) — the standard, safe ordering.
// Everything else in pg is untouched; no API changes elsewhere.
import { createRequire } from 'module';
import tls from 'tls';
import net from 'net';

const require = createRequire(import.meta.url);

let applied = false;

export function applyPgTlsPatch(): void {
  if (applied) return;
  // Bun's TLS-over-upgraded-socket path is not fully compatible with this
  // patch (the handshake stalls) — bun users get stock pg behaviour with
  // fast-fail + graceful JSON fallback instead.
  const isBun = typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined';
  if (isBun) {
    applied = true;
    return;
  }
  applied = true;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ConnectionProto = (require('pg/lib/connection.js') as any).prototype;
  if (!ConnectionProto || typeof ConnectionProto.connect !== 'function') return;

  const origConnect = ConnectionProto.connect;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ConnectionProto.connect = function (port: number, host: string) {
    const self = this;
    const ssl = this.ssl;

    if (!ssl) {
      return origConnect.call(this, port, host);
    }

    // --- replicate pg's connect() without its pre-handshake listeners ---
    this._connecting = true;
    this.stream.setNoDelay(true);
    this.stream.connect(port, host);

    this.stream.once('connect', function () {
      if (self._keepAlive) {
        self.stream.setKeepAlive(true, self._keepAliveInitialDelayMillis);
      }
      self.emit('connect');
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const reportStreamError = function (error: Error & { code?: string }) {
      if (self._ending && (error.code === 'ECONNRESET' || error.code === 'EPIPE')) {
        return;
      }
      self.emit('error', error);
    };
    this.stream.on('error', reportStreamError);

    // NOTE: the SSLRequest itself is written by pg's Client on the 'connect'
    // event (client.js → con.requestSsl()) — we only intercept the response.

    this.stream.once('data', function (buffer: Buffer) {
      const responseCode = buffer.toString('utf8')[0];
      if (responseCode === 'N') {
        self.stream.end();
        return self.emit('error', new Error('The server does not support SSL connections'));
      }
      if (responseCode !== 'S') {
        self.stream.end();
        return self.emit('error', new Error('There was an error establishing an SSL connection'));
      }

      self.stream = tls.connect({
        socket: self.stream as net.Socket,
        host,
        rejectUnauthorized: false,
        servername: host,
      });
      self.stream.once('secureConnect', () => {
        // Handshake COMPLETE — only now attach the protocol parser and let the
        // client send its startup message.
        self.attachListeners(self.stream);
        self.stream.on('error', reportStreamError);
        self.emit('sslconnect');
      });
      self.stream.on('error', reportStreamError);
    });
  };
}
