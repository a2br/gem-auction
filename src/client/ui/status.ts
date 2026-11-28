// The connection status bar ("Reconnecting…"), shown while it has something to say.

let netStatus = '';
const $netbar = document.createElement('div');
$netbar.className = 'netbar hidden';
document.body.appendChild($netbar);
export function setStatus(s: string) {
  netStatus = s;
  $netbar.textContent = s;
  $netbar.classList.toggle('hidden', !s);
}
export const statusText = () => netStatus;
