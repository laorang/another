/**
 * Remotion entry point. Bundled by @remotion/bundler with the batch directory
 * as `publicDir`, so every relative path in the RenderSpec is a staticFile().
 * Keep this file free of relative runtime imports: only `import type` from the
 * rest of the codebase (erased at build), so webpack never has to resolve .js→.ts.
 */
import React from "react";
import {
  AbsoluteFill,
  Audio,
  Composition,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  registerRoot,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { Overlay, RenderSpec, Scene } from "../spec.js";

type Props = { spec: RenderSpec };

/** All spec paths are relative to the batch directory, which is the bundle's publicDir. */
const src = (file: string) => staticFile(file);

const TEXT_SHADOW = "0 0 6px #000, 0 0 6px #000, 3px 3px 0 #000, -3px -3px 0 #000, 3px -3px 0 #000, -3px 3px 0 #000";

function cameraTransform(scene: Scene, frame: number, frames: number): string {
  const p = Math.min(1, frame / Math.max(1, frames));
  switch (scene.motion) {
    case "punch_in": {
      const snap = interpolate(frame, [0, 6], [1.25, 1], { extrapolateRight: "clamp" });
      const drift = frame > 6 ? 0.06 * ((frame - 6) / Math.max(1, frames)) : 0;
      return `scale(${snap + drift})`;
    }
    case "zoom_in":
      return `scale(${1 + 0.1 * p})`;
    case "zoom_out":
      return `scale(${1.1 - 0.1 * p})`;
    case "pan_left":
      return `scale(1.12) translateX(${interpolate(p, [0, 1], [-4.5, 4.5])}%)`;
    case "pan_right":
      return `scale(1.12) translateX(${interpolate(p, [0, 1], [4.5, -4.5])}%)`;
    default:
      return `scale(${1 + 0.02 * p})`;
  }
}

const SceneView: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frames = Math.round(scene.duration * fps);
  if (scene.kind === "video") {
    return (
      <AbsoluteFill style={{ backgroundColor: "#000" }}>
        <OffthreadVideo src={src(scene.file)} muted style={{ width: "100%", height: "100%", objectFit: "cover", filter: "blur(40px) brightness(0.85)" }} />
        <AbsoluteFill style={{ top: 330, height: 1150, left: 40, width: 1000 }}>
          <OffthreadVideo src={src(scene.file)} muted style={{ width: "100%", height: "100%", objectFit: "contain" }} />
        </AbsoluteFill>
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: "#000" }}>
      <Img src={src(scene.file)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: cameraTransform(scene, frame, frames) }} />
    </AbsoluteFill>
  );
};

const OverlayView: React.FC<{ overlay: Overlay }> = ({ overlay }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 3], [0, 1], { extrapolateRight: "clamp" });
  const boxed = overlay.style === "hook" || overlay.style === "beat" || overlay.style === "cta";
  return (
    <AbsoluteFill style={{ alignItems: "center" }}>
      <div
        style={{
          position: "absolute",
          top: overlay.box.y,
          minHeight: overlay.box.h,
          maxWidth: 840,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          opacity,
        }}
      >
        {overlay.lines.map((line, i) => (
          <span
            key={i}
            style={{
              fontFamily: "Inter, sans-serif",
              fontWeight: 800,
              fontSize: overlay.fontSize,
              lineHeight: 1.12,
              color: "#fff",
              textAlign: "center",
              padding: boxed ? "2px 18px" : 0,
              backgroundColor: boxed ? "rgba(0,0,0,0.69)" : "transparent",
              textShadow: boxed ? "none" : TEXT_SHADOW,
            }}
          >
            {line}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const Captions: React.FC<{ spec: RenderSpec }> = ({ spec }) => {
  const frame = useCurrentFrame();
  const t = frame / spec.fps;
  const page = spec.captions.find((p) => t >= p.start && t < p.end);
  if (!page) return null;
  return (
    <AbsoluteFill style={{ alignItems: "center" }}>
      <div style={{ position: "absolute", top: 1080, width: 820, textAlign: "center" }}>
        {page.words.map((w, i) => {
          const active = t >= w.start && (i === page.words.length - 1 || t < page.words[i + 1]!.start);
          return (
            <span
              key={i}
              style={{
                fontFamily: "Inter, sans-serif",
                fontWeight: 800,
                fontSize: 80,
                color: active ? "#FFE14D" : "#fff",
                textShadow: TEXT_SHADOW,
                margin: "0 10px",
              }}
            >
              {w.word.toUpperCase()}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

export const ProductAd: React.FC<Props> = ({ spec }) => {
  const { fps } = spec;
  const f = (s: number) => Math.round(s * fps);
  const voiceRanges = spec.voice.map((v) => [f(v.start), f(v.start + v.duration)] as const);
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      {spec.scenes.map((scene, i) => (
        <Sequence key={`s${i}`} from={f(scene.start)} durationInFrames={Math.max(1, f(scene.duration))}>
          <SceneView scene={scene} />
        </Sequence>
      ))}
      {spec.overlays.map((o, i) => (
        <Sequence key={`o${i}`} from={f(o.start)} durationInFrames={Math.max(1, f(o.end - o.start))}>
          <OverlayView overlay={o} />
        </Sequence>
      ))}
      <Captions spec={spec} />
      {spec.voice.map((v, i) => (
        <Sequence key={`v${i}`} from={f(v.start)}>
          <Audio src={src(v.file)} />
        </Sequence>
      ))}
      {spec.music ? (
        <Audio
          src={src(spec.music.file)}
          loop
          volume={(frame) => {
            const speaking = voiceRanges.some(([a, b]) => frame >= a && frame < b);
            const fadeOut = interpolate(frame, [f(spec.duration) - f(1.2), f(spec.duration)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
            return (speaking ? spec.music!.volume * 0.35 : spec.music!.volume) * fadeOut;
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};

const Root: React.FC = () => (
  <Composition
    id="ProductAd"
    component={ProductAd as unknown as React.FC<Record<string, unknown>>}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={30}
    defaultProps={{ spec: null } as Record<string, unknown>}
    calculateMetadata={({ props }) => {
      const spec = (props as unknown as Props).spec;
      return { durationInFrames: Math.max(1, Math.round(spec.duration * spec.fps)), fps: spec.fps, width: spec.width, height: spec.height };
    }}
  />
);

registerRoot(Root);
