// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
import { defineConfig } from 'vitest/config';
export default defineConfig({
  define: { __TEST__: 'true' },
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['e2e/**'],
    // node by default; the page tests ask for happy-dom with a @vitest-environment line
    environment: 'node',
  },
});
