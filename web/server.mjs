import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { SessionShelf } from './session.mjs';
import { dispatch, jsonReply, ownRequest, reply, requestObject, resourcePath } from './transport.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/workbench.css', ['workbench.css', 'text/css']],
  ['/client.mjs', ['client.mjs', 'text/javascript']],
  ['/capture.mjs', ['capture.mjs', 'text/javascript']],
  ['/render.mjs', ['render.mjs', 'text/javascript']],
  ['/selection.mjs', ['selection.mjs', 'text/javascript']],
]);

async function staticResources() {
  const results = new Map();
  for (const [route, [file, type]] of assets) {
    const data = await readFile(new URL(file, import.meta.url));
    results.set(route, { type: type + '; charset=utf-8', data });
  }
  return results;
}

export async function serveWorkspace(workspace, port = 0) {
  const pages = await staticResources();
  const sessions = new SessionShelf(workspace);
  const bundlePath = resourcePath(workspace);
  let origin;
  const server = http.createServer(async (request, response) => {
    try {
      if (!ownRequest(request, origin)) {
        jsonReply(response, 403, { error: 'use the local workbench origin' });
        return;
      }
      const url = new URL(request.url, origin);
      if (request.method === 'GET') {
        const page = pages.get(url.pathname);
        if (page) {
          reply(response, 200, page.type, page.data);
          return;
        }
        if (url.pathname === bundlePath) {
          reply(response, 200, 'text/javascript; charset=utf-8', workspace.bundle, {
            SourceMap: bundlePath + '.map',
          });
          return;
        }
        if (url.pathname === bundlePath + '.map') {
          jsonReply(response, 200, workspace.rawMap);
          return;
        }
        if (url.pathname === '/favicon.ico') {
          response.writeHead(204);
          response.end();
          return;
        }
      }
      if (request.method === 'POST' && url.pathname.startsWith('/api/')) {
        const operation = url.pathname.slice('/api/'.length);
        const body = await requestObject(request);
        if (operation === 'open') {
          const session = sessions.allocate(origin + bundlePath);
          jsonReply(response, 201, session.open());
          return;
        }
        const session = sessions.require(request.headers['x-atlas-session']);
        jsonReply(response, 200, dispatch(session, operation, body));
        return;
      }
      jsonReply(response, 404, { error: 'unknown local resource' });
    } catch (error) {
      if (!response.headersSent) {
        jsonReply(response, 400, { error: error.message });
      } else {
        response.end();
      }
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      origin = 'http://127.0.0.1:' + server.address().port;
      server.off('error', reject);
      resolve();
    });
  });
  return {
    origin,
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}
