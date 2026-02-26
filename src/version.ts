import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import * as path from 'path';

const require = createRequire(import.meta.url);
const pkg = require(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'));

export const VERSION: string = pkg.version;
