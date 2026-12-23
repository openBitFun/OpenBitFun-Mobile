#!/usr/bin/env node
import { accessSync, constants, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Problem, required, reviewer } from './common.mjs';

process.umask(0o077);
const usage = `bifang serve                  启动后台服务
bifang status                 检查主机、模型、通知及账号状态
bifang jobs                   查看最近任务
bifang digest                 查看最近晨报
bifang review pr|issue        从标准输入读取 JSON，生成审阅草稿
可用 node --env-file=.env cli.mjs <命令> 加载配置。`;

async function main([command, kind, ...extra]) {
  if (!command || command === '--help') return console.log(usage);
  if (extra.length || (command !== 'review' && kind)) throw new Problem(usage);
  const env = process.env;
  if (command === 'serve' || command === 'review') {
    env.BIFANG_REVIEW_BIN ||= join(import.meta.dirname, 'cli/target/release/bifang-review');
    try { accessSync(env.BIFANG_REVIEW_BIN, constants.X_OK); }
    catch { throw new Problem('找不到 SDK 审阅程序，请构建 cli/Cargo.toml 或设置 BIFANG_REVIEW_BIN'); }
    if (command === 'review') {
      if (!['pr', 'issue'].includes(kind)) throw new Problem(usage);
      const data = JSON.parse(readFileSync(0, 'utf8'));
      if (typeof data?.title !== 'string') throw new Problem('输入需要提供 title');
      return console.log(await reviewer(env)(kind, data));
    }
    const { host } = await import('./server.mjs');
    const app = host(env);
    app.server.on('error', () => {
      console.error('主机监听失败，请检查绑定地址和端口');
      process.exit(1);
    });
    return app.start();
  }
  if (!['status', 'jobs', 'digest'].includes(command)) throw new Problem(usage);
  const port = Number(env.AUTOMATION_PORT || 8787);
  const response = await fetch(`http://127.0.0.1:${port}/api/${command}`, {
    redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { Authorization: 'Bearer ' + required(env, 'AUTOMATION_ADMIN_TOKEN') }
  });
  if (!response.ok) throw new Problem('后台请求失败 HTTP ' + response.status);
  const result = await response.json();
  console.log(JSON.stringify(command === 'jobs' ? result.jobs : result, null, 2));
}

main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof Problem ? error.message : '操作失败，请检查后台进程、输入和配置');
  process.exitCode = 1;
});
