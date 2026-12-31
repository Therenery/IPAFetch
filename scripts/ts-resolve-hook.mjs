import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

/**
 * 零依赖 Node 原生 TS 相对导入解析钩子：
 * 允许 `node --experimental-strip-types --test` 直接加载省略 `.ts` 后缀的 src/ 模块。
 */
registerHooks({
  resolve(specifier, context, nextResolve) {
    const isRelative =
      specifier.startsWith('./') || specifier.startsWith('../');
    if (
      isRelative &&
      context.parentURL &&
      context.parentURL.startsWith('file://') &&
      !path.extname(specifier)
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const candidateTs = path.resolve(parentDir, `${specifier}.ts`);
      if (existsSync(candidateTs)) {
        return {
          url: pathToFileURL(candidateTs).href,
          shortCircuit: true,
        };
      }
      const candidateIndexTs = path.resolve(parentDir, specifier, 'index.ts');
      if (existsSync(candidateIndexTs)) {
        return {
          url: pathToFileURL(candidateIndexTs).href,
          shortCircuit: true,
        };
      }
    }
    return nextResolve(specifier, context);
  },
});
