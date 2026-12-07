import React from "react";
import { Composition } from "remotion";
import { WalletCardDemo, totalFrames, FPS } from "./Video";

export const Root: React.FC = () => (
  <Composition id="WalletCardDemo" component={WalletCardDemo} durationInFrames={totalFrames} fps={FPS} width={1920} height={1080} />
);
