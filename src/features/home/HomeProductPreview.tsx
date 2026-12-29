import React, { useRef, useState } from 'react';

export const HomeProductPreview: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const handleMouseEnter = () => {
    const video = videoRef.current;
    if (!video) return;
    video.play().then(() => setIsPlaying(true)).catch(() => {});
  };

  const handleMouseLeave = () => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    setIsPlaying(false);
  };

  return (
    <section id="home-product" className="showcase-stage" aria-label="Power BI Analyst Product Walkthrough Video">
      <div className="showcase-outer-shell">
        <div
          className="showcase-image-frame"
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
        >
          <div className="showcase-browser-bar">
            <div className="showcase-browser-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <span className="showcase-browser-title">Power BI MCP AI Analyst · Live Workflow Walkthrough</span>
            <span className="showcase-browser-badge">
              {isPlaying ? 'Playing Demo' : 'Hover to Play'}
            </span>
          </div>
          <video
            ref={videoRef}
            src="/videos/powerbi-analyst-demo.mp4"
            className="showcase-image"
            loop
            muted
            playsInline
            preload="auto"
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            aria-label="Walkthrough of asking a question in Power BI MCP AI Analyst, generating schema-grounded DAX, and rendering live charts"
          />
        </div>
      </div>
    </section>
  );
};
