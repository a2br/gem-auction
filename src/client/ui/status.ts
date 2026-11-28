// The connection status bar ("Reconnecting…"), shown while it has something to say.

import { announce } from './announce.ts';

let netStatus = '';
const $netbar = document.createElement('div');
$netbar.className = 'netbar hidden';
document.body.appendChild($netbar);
export function setStatus(s: string) {
  // (back from a lost connection: say so, as the bar just goes away)
  if (s !== netStatus) announce(s || (/^Reconnect/.test(netStatus) ? 'Connected again.' : ''));
  netStatus = s;
  $netbar.textContent = s;
  $netbar.classList.toggle('hidden', !s);
}
export const statusText = () => netStatus;
