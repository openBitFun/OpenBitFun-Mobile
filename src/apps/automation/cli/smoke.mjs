// Runs the actual Rust agent against an isolated local streaming model fixture.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { reviewer } from '../common.mjs';

const requests = [];
let mode = 'stop';
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  requests.push({ path: req.url, key: req.headers.authorization, input: JSON.parse(Buffer.concat(chunks)) });
  const chunk = (delta, finish_reason = null) =>
    'data: ' + JSON.stringify({ id: 'test', object: 'chat.completion.chunk', model: 'test', choices: [{ index: 0, delta, finish_reason }] }) + '\n\n';
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.write(chunk({ role: 'assistant' }));
  if (mode === 'tool_calls') {
    res.write(chunk({ tool_calls: [{ index: 0, id: 'no', type: 'function',
      function: { name: 'Read', arguments: JSON.stringify({ path: 'no' }) } }] }));
  } else res.write(chunk({ content: '检查空输入。' }));
  res.end(chunk({}, mode) + 'data: [DONE]\n\n');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  const review = reviewer({
    REVIEW_URL: 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions',
    REVIEW_MODEL: 'test', REVIEW_API_KEY: 'test-key',
    BIFANG_REVIEW_BIN: process.argv[2] || 'cli/target/release/bifang-review'
  });
  assert.equal(await review('pr', { title: 'parser', files: [{ path: 'x', patch: '+ handle()' }] }), '检查空输入。');
  assert.equal(requests[0].key, 'Bearer test-key');
  assert.equal(requests[0].path, '/v1/chat/completions');
  assert.match(JSON.stringify(requests[0].input.messages), /handle\(\)/);
  assert.match(JSON.stringify(requests[0].input.messages), /行为回归/);
  assert.equal(requests[0].input.tools?.length ?? 0, 0);
  mode = 'length';
  await assert.rejects(review('issue', { title: 'truncated' }), /SDK/);
  mode = 'tool_calls';
  await assert.rejects(review('issue', { title: 'tool' }), /SDK/);
  assert.equal(requests.length, 3);
  console.log('OpenBitFun SDK smoke passed');
} finally {
  server.close();
}
