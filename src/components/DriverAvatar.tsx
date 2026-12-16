export function DriverAvatar({
  src,
  name,
  className = 'w-12 h-12',
  textSize = 'text-base',
}: {
  src?: string | null;
  name: string;
  className?: string;
  textSize?: string;
}) {
  const isRealPhoto = src && src.startsWith('http') && !src.includes('ui-avatars.com');

  const initials = (name || 'DR')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  if (isRealPhoto) {
    return (
      <img
        src={src}
        alt={name}
        className={`${className} object-cover bg-zinc-800 shrink-0`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`${className} bg-red-600 text-white font-black flex items-center justify-center select-none shrink-0 ${textSize}`}
    >
      {initials || 'DR'}
    </div>
  );
}
