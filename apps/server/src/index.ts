import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  createInitialSimState,
  DEFAULT_GAME_CONFIG,
  hashSimState,
  stepSimulation,
  type ServerToClientMessage,
} from '@caumay/sim';
import { ServerAuthStore } from './authStore.js';
import { RoomManager } from './roomManager.js';

export interface ServerInstance {
  readonly httpServer: http.Server;
  readonly wss: WebSocketServer;
  readonly roomManager: RoomManager;
  listen(port?: number): Promise<number>;
  close(): Promise<void>;
}

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

function resolveClientDistDir(): string | null {
  const candidates = [
    process.env.CLIENT_DIST_DIR,
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist'),
    path.resolve(process.cwd(), 'apps/client/dist'),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return null;
}

function readRequestJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total <= 8192) {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
        resolve(
          typeof parsed === 'object' && parsed !== null
            ? (parsed as Record<string, unknown>)
            : null,
        );
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

export function runSimSanityCheck(): { readonly tick: number; readonly hash: string } {
  const initial = createInitialSimState({ seed: 1, mode: '1v1' });
  const stepped = stepSimulation(initial, {});
  return {
    tick: stepped.state.tick,
    hash: hashSimState(stepped.state),
  };
}

export interface CreateServerOptions {
  readonly autoStartLoops?: boolean | undefined;
}

export function createServer(options: CreateServerOptions = {}): ServerInstance {
  const sanity = runSimSanityCheck();
  const authStore = new ServerAuthStore();
  const clientDistDir = resolveClientDistDir();
  const roomManager = new RoomManager({
    config: DEFAULT_GAME_CONFIG,
    autoStartLoops: options.autoStartLoops ?? true,
  });

  const httpServer = http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const reqPath = (req.url ?? '/').split('?')[0] ?? '/';

    if (req.method === 'GET' && reqPath === '/health') {
      const stats = roomManager.getStats();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          simVersion: '0.1.0',
          tickRateHz: DEFAULT_GAME_CONFIG.physics.tickRateHz,
          snapshotRateHz: DEFAULT_GAME_CONFIG.netcode.snapshotRateHz,
          activeRooms: stats.activeRooms,
          connectedClients: stats.connectedClients,
          staticHosting: clientDistDir !== null,
          sanityTick: sanity.tick,
          sanityHash: sanity.hash,
        }),
      );
      return;
    }

    if (
      req.method === 'POST' &&
      (reqPath === '/api/auth/register' || reqPath === '/api/auth/login')
    ) {
      const body = await readRequestJson(req);
      const username = typeof body?.username === 'string' ? body.username : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      const result =
        reqPath === '/api/auth/register'
          ? authStore.register(username, password)
          : authStore.login(username, password);
      if (!result.ok) {
        res.writeHead(result.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: result.error }));
        return;
      }
      res.writeHead(reqPath === '/api/auth/register' ? 201 : 200, {
        'Content-Type': 'application/json',
      });
      res.end(JSON.stringify(result.user));
      return;
    }

    if (req.method === 'GET' && clientDistDir) {
      const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      const normalized = path.normalize(rel);
      const candidate = path.resolve(clientDistDir, normalized);
      if (
        candidate.startsWith(clientDistDir) &&
        fs.existsSync(candidate) &&
        fs.statSync(candidate).isFile()
      ) {
        const ext = path.extname(candidate).toLowerCase();
        const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': mime });
        fs.createReadStream(candidate).pipe(res);
        return;
      }
      if (!path.extname(normalized)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        fs.createReadStream(path.join(clientDistDir, 'index.html')).pipe(res);
        return;
      }
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });

  const wss = new WebSocketServer({ server: httpServer });
  wss.on('connection', (socket) => {
    roomManager.registerClient(socket);
    const hello: ServerToClientMessage = {
      type: 'hello',
      tickRateHz: DEFAULT_GAME_CONFIG.physics.tickRateHz,
      snapshotRateHz: DEFAULT_GAME_CONFIG.netcode.snapshotRateHz,
    };
    socket.send(JSON.stringify(hello));

    socket.on('message', (data) => {
      const rawText = typeof data === 'string' ? data : data.toString('utf8');
      roomManager.handleMessage(socket, rawText);
    });

    socket.on('close', () => {
      roomManager.handleDisconnect(socket);
    });
  });

  return {
    httpServer,
    wss,
    roomManager,
    listen(port = Number(process.env.PORT ?? 2567)): Promise<number> {
      return new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, () => {
          const address = httpServer.address();
          const boundPort = typeof address === 'object' && address ? address.port : port;
          resolve(boundPort);
        });
      });
    },
    close(): Promise<void> {
      roomManager.disposeAll();
      for (const client of wss.clients) {
        client.terminate();
      }
      return new Promise((resolve, reject) => {
        wss.close((wsErr) => {
          if (wsErr) {
            reject(wsErr);
            return;
          }
          httpServer.close((httpErr) => {
            if (httpErr) {
              reject(httpErr);
              return;
            }
            resolve();
          });
        });
      });
    },
  };
}

const isDirectEntry =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectEntry) {
  const server = createServer();
  void server.listen().then((port) => {
    console.log(
      `[caumay-server] listening on http://localhost:${port} (sim tickRate=${DEFAULT_GAME_CONFIG.physics.tickRateHz}Hz)`,
    );
  });
}
