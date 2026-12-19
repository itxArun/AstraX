class AstraMultiplayer {
  constructor() {
    this.isConnected = false;
    this.roomCode = null;
  }

  // Step 3 mein yahan PeerJS 1v1 sync logic aayega
  sendAction(actionType, payload) {
    if (!this.isConnected) return;
    // Future 1v1 packet sync
  }
}
