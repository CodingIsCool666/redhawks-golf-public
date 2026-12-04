import { PoseLandmarker } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_module_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url";
import modelAssetPath from "../../assets/swing/pose_landmarker_lite.task?url";
import { readPose, type SwingPose } from "../../domain/golf/swingJoints";
import { recoverStill, type FacingHint } from "../../domain/golf/swingTracking";
import { findBodyGuides, type BodyGuides } from "../../domain/golf/bodyGuides";
import { findShaft, type Shaft } from "../../domain/golf/swingClub";

export type PoseRequest = {
  image: ImageData;
  playback: boolean;
  direction?: FacingHint;
  club?: boolean;
  ms?: number;
};
export type PoseResult =
  | { state: "ready" | "failed" }
  | { state: "pose"; pose: SwingPose | null; shaft: Shaft | null }
  | { state: "guides"; guides: BodyGuides | null };

// Restrict the library's fetches inside this dedicated worker, including in
// development. The model never needs to send an image or usage statistics.
const local = new Set(
  [wasmBinaryPath, modelAssetPath].map(
    (path) => new URL(path, location.href).href,
  ),
);
const fetchAsset = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init) => {
  const request = new Request(input, init);
  if (
    request.method !== "GET" ||
    !local.has(request.url) ||
    new URL(request.url).origin !== location.origin
  )
    return Promise.reject(new Error("Only local model assets are allowed."));
  return fetchAsset(request, { redirect: "error", credentials: "omit" });
};

function respond(result: PoseResult) {
  globalThis.postMessage(result);
}

async function start() {
  // Silhouette extraction is only needed for a single, paused setup frame.
  const setup = self.name === "setup-guides";
  const model = await PoseLandmarker.createFromOptions(
    {
      wasmLoaderPath: new URL(wasmLoaderPath, location.href).href,
      wasmBinaryPath: new URL(wasmBinaryPath, location.href).href,
    },
    {
      canvas: new OffscreenCanvas(1, 1),
      baseOptions: {
        modelAssetPath: new URL(modelAssetPath, location.href).href,
        delegate: "CPU",
      },
      numPoses: 1,
      runningMode: "IMAGE",
      minPoseDetectionConfidence: 0.45,
      minPosePresenceConfidence: 0.45,
      outputSegmentationMasks: setup,
    },
  );
  // Track the same golfer across consecutive frames. An independent
  // image estimate after a seek keeps the last turn out of a new pose.
  let running: "VIDEO" | "IMAGE" = "IMAGE";
  let videoAvailable = true;
  let lastTime = 0;
  let previousMs = 0;
  async function detect({ image, playback, ms }: PoseRequest) {
    const elapsed = (ms ?? 0) - previousMs;
    previousMs = ms ?? 0;
    const mode = !setup && playback && videoAvailable ? "VIDEO" : "IMAGE";
    if (mode === "VIDEO") {
      try {
        if (running !== mode) {
          await model.setOptions({ runningMode: mode });
          running = mode;
        }
        // The motion filter needs the time between frames in the recording.
        // CPU speed and quarter-speed playback must not set its clock.
        lastTime += elapsed > 0 && elapsed <= 250 ? elapsed : 33;
        return model.detectForVideo(image, lastTime);
      } catch {
        // Keep the working still-frame detector on browsers that cannot
        // switch to video tracking. Do not retry on every decoded frame.
        videoAvailable = false;
        await model.setOptions({ runningMode: "IMAGE" });
        running = "IMAGE";
      }
    } else if (running !== mode) {
      await model.setOptions({ runningMode: mode });
      running = mode;
    }
    return model.detect(image);
  }
  function mirroredPose(image: ImageData) {
    const { width, height } = image;
    const pixels = new Uint32Array(
      image.data.buffer,
      image.data.byteOffset,
      width * height,
    );
    function reflect() {
      for (let i = 0; i < pixels.length; i += width)
        pixels.subarray(i, i + width).reverse();
    }
    reflect();
    try {
      const alternate = model.detect(image);
      try {
        return readPose(alternate.landmarks[0], alternate.worldLandmarks[0]);
      } finally {
        alternate.close();
      }
    } catch {
      // A failed optional retry leaves the original detection usable.
      return null;
    } finally {
      reflect();
    }
  }
  globalThis.onmessage = async ({ data }: MessageEvent<PoseRequest>) => {
    try {
      const result = await detect(data);
      let pose: SwingPose | null;
      try {
        pose = readPose(result.landmarks[0], result.worldLandmarks[0]);
        if (setup) {
          const mask = result.segmentationMasks?.[0];
          const guides =
            pose &&
            findBodyGuides(
              pose.screen,
              data.image.width / data.image.height,
              mask && {
                width: mask.width,
                height: mask.height,
                data: mask.getAsFloat32Array(),
              },
            );
          respond({ state: "guides", guides });
          return;
        }
      } finally {
        result.close();
      }
      if (!data.playback && pose)
        pose = recoverStill(
          pose,
          data.image.width / data.image.height,
          () => mirroredPose(data.image),
          data.direction,
        );
      respond({
        state: "pose",
        pose,
        shaft: pose && data.club ? findShaft(data.image, pose) : null,
      });
    } catch {
      respond({ state: "failed" });
    }
  };
  respond({ state: "ready" });
}
void start().catch(() => respond({ state: "failed" }));
