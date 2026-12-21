import assert from 'node:assert/strict';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createEmulatorServer } from '../dist/server.js';

/** Exercise the public MCP protocol with an inert emulator backend. */
export async function connectMockServer(t, respond = async () => ({ ok: true }), options = {}) {
  const calls = [];
  const bridge = {
    async request(action, args = {}) {
      calls.push({ action, args: structuredClone(args) });
      return respond(action, args);
    },
  };
  const server = createEmulatorServer(bridge, options);
  const client = new Client({ name: 'emulator-mcp-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  t.after(async () => {
    try {
      await client.close();
    } finally {
      await server.close();
    }
  });
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return { client, server, calls, bridge };
}

export function payload(result) {
  if (result.structuredContent !== undefined) return result.structuredContent;
  const text = result.content?.find((item) => item.type === 'text')?.text;
  assert.equal(typeof text, 'string', 'tool must return structured data or JSON text');
  return JSON.parse(text);
}

export function errorText(result) {
  return result.content
    ?.filter((item) => item.type === 'text')
    .map((item) => item.text)
    .join('\n') ?? '';
}

export async function expectToolError(client, request) {
  let result;
  try {
    result = await client.callTool(request);
  } catch (error) {
    // Unknown methods/tools may be represented as protocol errors rather than
    // ordinary tool failures, depending on the negotiated MCP revision.
    if (error?.code !== undefined && typeof error.message === 'string') return error;
    throw error;
  }
  assert.equal(result.isError, true, 'invalid tool request must fail');
  assert.ok(errorText(result).length > 0, 'tool error must explain the failure');
  return result;
}
