// Starts the server: loads the saved rooms, lets their bots play on, and
// saves before the process stops.

import { BUILD } from './assets.ts';
import { loadRooms, rooms, saveNow, scheduleBots } from './rooms.ts';
import { server } from './server.ts';

const PORT = Number(process.env.PORT) || 3000;

loadRooms();
for (const room of rooms.values()) scheduleBots(room);
// fly stops machines with SIGINT on deploys; save before exiting
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { saveNow(); process.exit(0); });
server.listen(PORT, () => console.log(`Gem Auction ${BUILD} running on http://localhost:${PORT}`));
