export default function TiktokDirectPreview({
  url,
  onReview,
}: {
  url: string;
  onReview: (reviewed: boolean) => void;
}) {
  return (
    <video
      src={url}
      controls
      preload="metadata"
      playsInline
      aria-label="TikTok’a gönderilecek video"
      style={{ display: "block", width: "100%", maxHeight: 240 }}
      onPlay={() => onReview(true)}
    />
  );
}
