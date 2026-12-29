// Roda os arquivos de teste em paralelo (cada um com o seu banco descartável) e mostra a saída de cada um inteira.
import { spawn } from 'node:child_process';

const files = ['assinatura.test.mjs', 'seguranca.test.mjs', 'fase4.test.mjs', 'equipe.test.mjs'];
const codes = await Promise.all(files.map((file) => new Promise((resolve) => {
  let out = '';
  const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', file], { cwd: import.meta.dirname });
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => {
    console.log(`\n===== ${file} =====\n${out}`);
    resolve(code);
  });
})));
process.exit(codes.some((c) => c !== 0) ? 1 : 0);
