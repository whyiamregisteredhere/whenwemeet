// Tests assert local date/time labels; pin the zone so results match on every machine and in CI (UTC).
process.env.TZ = 'America/Toronto';
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup, configure } from '@testing-library/react';

// Increase default async timeout to handle CPU pressure during parallel test execution
configure({ asyncUtilTimeout: 3000 });

afterEach(() => {
  cleanup();
});
