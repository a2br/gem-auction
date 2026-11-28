// What the page gets from outside its modules.

import type { Peer as PeerClass } from 'peerjs';

declare global {
  /** PeerJS, from the classic script public/vendor/peerjs.min.js (same version as the peerjs dev dependency). */
  const Peer: typeof PeerClass;

  interface Window {
    /** Set by the single-file build (docs/index.html): there is no server. */
    GEM_STATIC?: boolean;
    /** Present when the page runs inside a Claude artifact. */
    claude?: { use?: (capability: 'room') => Promise<ArtifactRoomApi> };
  }

  /** The artifact `room` capability: messages relayed between everyone who has the page open. */
  interface ArtifactRoomApi { join(name: string): Promise<ArtifactRoom> }
  interface ArtifactRoom {
    on(topic: string, handler: (msg: { data: unknown; peer: string; sameTab?: boolean }) => void): void;
    onPeers(handler: (change: { left: { peer: string }[] }) => void): void;
    emit(topic: string, data: unknown): Promise<unknown>;
    leave(): void;
  }
}
