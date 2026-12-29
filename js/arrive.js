// Home arrives in parts, one after another. library.js draws the books and timepage.js the rest, so both share one clock.
import { arrival } from '../lib/shared-ui/js/index.js';

export const arrive = arrival();
export const RISE = [{ opacity: 0, transform: 'translateY(22px) scale(.985)' }, { opacity: 1, transform: 'none' }];
