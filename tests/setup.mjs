// Node 測試專用：讓 Node 原生 TypeScript 執行時可以解析省略副檔名的相對匯入（與 Cocos 寫法一致）
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(specifier, context, nextResolve) {
    const isRelative = specifier.startsWith('./') || specifier.startsWith('../');
    const hasExt = /\.(ts|mts|cts|js|mjs|cjs|json)$/.test(specifier);
    if (isRelative && !hasExt && context.parentURL) {
      const base = new URL(specifier, context.parentURL);
      const tsUrl = new URL(base.href + '.ts');
      if (existsSync(fileURLToPath(tsUrl))) {
        return { url: tsUrl.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});
