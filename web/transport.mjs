const maximumBody = 512 * 1024;

export function reply(response, status, type, content, headers = {}) {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  response.writeHead(status, {
    'Content-Type': type,
    'Content-Length': bytes.byteLength,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  response.end(bytes);
}

export function jsonReply(response, status, value, headers) {
  reply(response, status, 'application/json; charset=utf-8', JSON.stringify(value), headers);
}

export async function requestObject(request) {
  const type = (request.headers['content-type'] || '').split(';')[0].trim();
  if (type !== 'application/json') {
    throw new Error('expected application/json');
  }
  let length = 0;
  const blocks = [];
  for await (const block of request) {
    length += block.length;
    if (length > maximumBody) {
      throw new Error('notebook request exceeds maximum size');
    }
    blocks.push(block);
  }
  const body = JSON.parse(Buffer.concat(blocks).toString('utf8'));
  if (!body || Array.isArray(body) || typeof body !== 'object') {
    throw new Error('request must contain an object');
  }
  return body;
}

export function resourcePath(workspace) {
  return '/owned/' + workspace.id + '/' + workspace.manifest.file;
}

export function ownRequest(request, origin) {
  if (request.headers.host !== new URL(origin).host) {
    return false;
  }
  const supplied = request.headers.origin;
  return !supplied || supplied === origin;
}

export function dispatch(session, operation, input) {
  switch (operation) {
    case 'inspect':
      return session.inspect(input);
    case 'context':
      return session.context(input);
    case 'region':
      return session.region(input.id);
    case 'collect':
      return session.observations.collect(input);
    case 'run':
      return session.observations.get(input.id);
    case 'status':
      return session.status();
    case 'issue':
      return session.handoff.issue(input, input.run);
    case 'pickup':
      return session.handoff.pickup(input.id);
    default:
      throw new Error('unknown notebook operation');
  }
}
