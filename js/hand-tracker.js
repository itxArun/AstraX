class AstraHandTracker {
  constructor() {
    this.latestLandmarks = [];
    this.isProcessing = false;

    this.hands = new Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
    });

    this.hands.setOptions({
      maxNumHands: 2,
      modelComplexity: 0, // 0 = Fast 60 FPS on mobile
      minDetectionConfidence: 0.65,
      minTrackingConfidence: 0.6
    });

    this.hands.onResults((results) => {
      this.latestLandmarks = results.multiHandLandmarks || [];
    });
  }

  async processVideo(videoElement) {
    if (videoElement.readyState < 2 || this.isProcessing) return;
    this.isProcessing = true;
    try {
      await this.hands.send({ image: videoElement });
    } finally {
      this.isProcessing = false;
    }
  }

  dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  // Convert normalized MediaPipe landmarks to screen coordinates
  mapLandmarks(lmList, transform, canvasWidth, isMirrored) {
    return lmList.map((lm) => {
      let x = transform.offsetX + lm.x * transform.drawW;
      if (isMirrored) x = canvasWidth - x;
      const y = transform.offsetY + lm.y * transform.drawH;
      return { x, y };
    });
  }

  // Detect Gesture: 'POINT', 'SHIELD', 'FIST', or 'NONE'
  detectGesture(pts) {
    const wrist = pts[0];
    const indexExt = this.dist(wrist, pts[8]) > this.dist(wrist, pts[6]) * 1.15;
    const middleExt = this.dist(wrist, pts[12]) > this.dist(wrist, pts[10]) * 1.15;
    const ringExt = this.dist(wrist, pts[16]) > this.dist(wrist, pts[14]) * 1.15;
    const pinkyExt = this.dist(wrist, pts[20]) > this.dist(wrist, pts[18]) * 1.15;

    // 1. Open Palm (Saari ungliyan khuli) -> Energy Shield
    if (indexExt && middleExt && ringExt && pinkyExt) {
      return 'SHIELD';
    }

    // 2. Finger Gun (Sirf Index ungli seedhi) -> Laser Fire
    if (indexExt && !middleExt && !ringExt && !pinkyExt) {
      return 'POINT';
    }

    // 3. Closed Fist (Saari ungliyan band) -> Charge Mega Blast
    if (!indexExt && !middleExt && !ringExt && !pinkyExt) {
      return 'FIST';
    }

    return 'NONE';
  }
}
